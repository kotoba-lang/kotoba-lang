# Collections O-costs (pure-product / portable surface) — T4.5

**Status:** accepted documentation of **current** pair-chain bounds  
**Related:** `lang/surface-status.edn` `:collections`, fuel-model, surface-matrix

Kotoba’s portable collections are **eager (or fuel-bounded) pair-chains**, not
HAMT / vector-trie. That is intentional (deterministic, small code). Authors
must not assume amortized O(1) assoc or log-time random access.

## Cost table (implementation choice today)

| Operation / form | Representation | Typical cost | Bound |
|---|---|---|---|
| Map literal `{…}` | Sorted pair-list of pairs | Build O(n log n) sort + O(n); `get` **O(n)** | Linear lookup; untagged runtime |
| `assoc` (map) | Rebuild pair-chain | **O(n)** | Same limits as map literal |
| Vector literal `[…]` | Pair-chain | Build O(n); index via walk **O(n)** | Backend max **128** items |
| Set literal `#{…}` | Pair-chain (set semantics at lower) | Membership **O(n)** | Same family as vector |
| `map` / `filter` / `reduce` (sugar) | Fuel-bounded helpers | O(n) per pass | Helper fuel often **128** (surface-status `:primary-transform-fuel`) **and** module fuel (default 512 calls) |
| `count` / `nth` on pair-chain | Walk | **O(n)** | Fuel-bounded where applicable |
| Hetero-vector / typed-map | Sealed structured values | Projection O(1)–O(fields) | Admission node/depth limits |
| Sealed `record-new` / `record-get` | Nominal record | O(fields) construct; get O(1)–O(fields) | Prefer for multi-field APIs (T4.4) |

## Typed maps and sets in Amu (since KOTOBA-1086)

This is what the native compiler does for `[:map K V]` and `[:set T]`. n is the number of entries.

| Operation | Up to 31 entries / 32 items | Above |
|---|---|---|
| `get`, `contains?` | O(n), a short scan | O(log n) |
| `assoc`, `dissoc`, `conj`, `disj` | O(n), a copy | O(log n), about 100 words of new memory |
| `count` | O(1) | O(1) |
| `keys`, `vals`, walking all of them | O(n) | O(n) |
| `nth` on a set | O(1) | O(log n) |
| equality | O(n) | O(n), and parts that both share are skipped |

- **What an implementation must keep.** Entries are in key order at every size. Equal content is equal, however it was
  built. A changed map leaves the old one as it was. Whether a map is large is not visible, except in time and memory.
- **Written out in the source** a map has at most 31 entries and a set at most 32 items (`lang/limits.edn`). The compiler
  must refuse more and say how many there are. This is a limit of the text, not of the value.
- **A value that grows has no limit of its own.** A run still ends when its resources are used up. In Amu each changed
  map or set is new memory: a run can do 2.3 to 4.1 million `assoc` on large maps on Linux, 1.2 to 2.0 million on
  macOS, and about 0.15 to 0.5 million on Wasm.
- Some implementations still stop at one more (the reference interpreter and `kotoba-script`). They do not follow this
  yet. The page https://kotoba-lang.org/play/ does since 25 December 2026.

Measurements: `docs/benchmarks/kotoba-1086-large-maps-20261225` in kotoba-lang/amu.

## What “bounded” means

1. **Admission** — `max-list-items` 128, expression node/depth limits (`surface-status` invariants).  
2. **Transform fuel** — desugared map/filter helpers stop within helper budget (commonly 128).  
3. **Module fuel** — each **function call** costs 1 (T7.2); deep recursion exhausts 512.  
4. **No silent O(n²) API** — nested full scans in guest code are still possible if the
   author nests linear walks; the language does not rewrite them. Document and avoid.

## Pure-product guidance

| Do | Don't |
|---|---|
| Prefer records / options for public multi-field APIs | Grow large maps for hot `get` loops |
| Keep collection sizes small (≤ tens for pure oracles) | Assume Clojure persistent-hash performance |
| Use dual-backend pilot + goldens when adding surface | Add unbounded reduce without fuel talk |

## Evidence / authority

- `lang/surface-status.edn` — `:map-literal` / `:vector-literal` limits  
- `docs/lang/fuel-model.md` — call fuel vs helper fuel  
- `docs/lang/surface-matrix.md` — generated disposition table  

## Dual-backend pilot (T4.5 vector-i64)

`vector-i64` constructor + mut ops + **`reduce` / `map` / `filter` over vector-i64**
(compiler#433–#434 / ADR 0183–0184) are dual-green.

| Prefer | Notes |
|---|---|
| `(reduce + 0 v)` / `(reduce (fn [a x] …) 0 v)` / `(reduce named-binary 0 v)` | Folds; empty → init; named = arity-2 module `defn` |
| `(map (fn [x] …) v)` / `(map inc v)` / `(map named-unary v)` | Builds new vector-i64; named = arity-1 module `defn` |
| `(map (fn [x y] …) a b)` / `(map named-binary a b)` | 2-source; stops at **shortest** collection |
| `(map (fn [a b c d e] …) a b c d e)` / named equivalent | Named/inline callbacks scale through 5 sources; 3–5 vector handles share one bounded typed state value; stops at **shortest** collection |
| `(map stored-closure a …)` | Stored closure callbacks scale through 4 sources so callback + helper state remain inside the five-parameter ABI |
| `(let [singleton (fn [x] [x])] (map inc (singleton 3)))` | A lexical closure in a known vector context selects the closed `:vector-i64` result dispatcher |
| `(filter (fn [x] pred) v)` / `(filter named-pred v)` | pred used as `if` test |

Still gated: five-source stored-closure `map` and typed-map transform sugar.
`inc`/`dec` desugar to arithmetic.

## Follow-ups

- T4.5 residual: typed-map transform sugar; closure result families are closed
  for heterogeneous vectors, typed sets/maps, records, variants, options, and
  results, while bytes, linear resources, and unsupported list shapes remain
  gated by typed trap fallback representation
- T1.3 full matrix still progressive for collection fixtures
