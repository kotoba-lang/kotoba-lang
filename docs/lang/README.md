# Kotoba Language Profile

**Semantics SSoT:** [`semantics-ssot.md`](./semantics-ssot.md) — values, evaluation,
fuel, errors, capabilities, multi-backend meaning (R1 / T1.1).

**Surface matrix (T2.2):** [`surface-matrix.md`](./surface-matrix.md) — generated from
`lang/surface-status.edn` (`kbb -M:surface-matrix --check`).

**From implicit to written specification:** [`spec-promotion.md`](./spec-promotion.md) — when
behaviour that programs rely on becomes a rule, and what has to exist first.

**Fuel model (T7.2):** [`fuel-model.md`](./fuel-model.md).  
**Records (T4.4):** [`record-cookbook.md`](./record-cookbook.md).  
**Option/result (T4.3):** [`option-result-guide.md`](./option-result-guide.md).  
**String kit (T4.2):** [`string-kit.md`](./string-kit.md).
**Collections costs (T4.5):** [`collections-costs.md`](./collections-costs.md).
**Computability and safety:** [`computability-and-safety.md`](./computability-and-safety.md)
([日本語](./computability-and-safety.ja.md)) — the Turing tarpit, Rice's theorem,
effect analysis, authority enforcement, and target-specific termination limits.
**Physical model and IPLD:** [`physical-model-and-ipld.md`](./physical-model-and-ipld.md)
([日本語](./physical-model-and-ipld.ja.md)) — data movement, persistence, reuse,
verification, and logical identity versus execution layout.
**Language problem matrix:** [`language-problem-matrix.md`](./language-problem-matrix.md)
([日本語](./language-problem-matrix.ja.md)) — design assessment across 14 software
engineering problem domains and 11 major languages, separating implemented,
partial, designed, and intentionally excluded capabilities.
**Content-addressed incidence:** [`incidence.md`](./incidence.md) — immutable
role relations, organization projection, and DID/VC/UCAN/ZCAP adapter boundary.
**Ontology-as-Code (Kotoba S-form):** [`ontology-as-code.md`](./ontology-as-code.md) — canonical pure Kotoba S-form ontology vocabulary ([`lang/ontology-as-code.kotoba`](../../lang/ontology-as-code.kotoba)), CID-kind separation, bounded claims, kinetic action contracts, L0–L3 verification, and migration from `lang/*.edn` (companion KOTOBA-985 derivation draft: [`form-ontology-and-derivation.md`](./form-ontology-and-derivation.md)).

**Security, runtime and build scorecard** — [English](./security-speed-scorecard.md)
and [日本語](./security-speed-scorecard.ja.md). The scorecard records rubric scores
and the Phase 0–4 roadmap.

Kotoba source is a Kotoba/EDN subset with a capability-safe profile for
untrusted or AI-generated code. `.kotoba` is the canonical Kotoba-only source
extension; portable `.cljc` is for shared Clojure-family source where
Kotoba-specific behavior is selected with reader conditionals:

```clojure
#?(:kotoba (defn main [x] (+ x 10))
   :clj    (defn main [x] (+ x 1))
   :cljs   (defn main [x] (+ x 2)))
```

## Getting Started

**Product split.** **kotoba** is the *language*: it compiles safe Kotoba source
ahead of time to a Wasm artifact. **kototama** is the *runtime* that admits and
runs that artifact. Compiling is not executing, and neither of them is JVM
Clojure execution. The distributed Kotoba CLI is a native executable; the JVM
launcher is a development/compatibility path and is not admitted by Q9.

Start with the smallest compile-and-run path:

```sh
kotoba run -e '(+ 1 2)'
```

Then compile a source file to an artifact, and validate one under the
capability-safe profile without running it:

```sh
kotoba compile --target wasm examples/hello.kotoba -o hello.wasm
kotoba check --safe examples/policy-demo.kotoba
```

The command surface is declared in [`lang/cli.edn`](../../lang/cli.edn) and
enforced against the implementation by `kotoba.cli/conformance`; that contract
is the authority when this document disagrees with it. Commands are `run`,
`compile`, `check`, `graph`, `git`, `rad`, `deploy` and `hinshitsu`.

The examples in `examples/` are intentionally small. The authoritative
compatibility examples are the conformance fixtures under `lang/conformance/`.

## Source Contract

The list below is the language profile's reader contract. The native route
admits less (owner decision 2026-11-06, JUN-579): `.kotoba` everywhere, `.cljk`
in a lone `check` and in `definition-cids`, and it refuses `.clj`, `.cljc` and
`.cljs`, which remain only as local reference oracles under a project-root
`oracle/`.

- Accepted extensions: `.kotoba`, `.cljc`, `.cljk`, `.clj`, `.cljs`.
- `.cljk` means CLJ Kotoba and selects the `:kotoba` reader/compiler target.
- `.cljc` is common source for `:clj`, `:cljs`, and `:kotoba`.
- Default reader target: `kotoba`.
- `:kotoba` branch fallback order: `:kotoba`, then `:clj`, then `:default`.
- Namespace resolution priority for target `kotoba`: `.kotoba`, `.cljc`,
  `.cljk`, `.clj`, `.cljs`.
- Namespace resolution priority for target `clj`: `.cljc`, `.clj`.
- Namespace resolution priority for target `cljs`: `.cljc`, `.cljs`.
- `.clj` and `.cljs` are single-target compatibility extensions (profile v3
  reinstates `.cljs`, previously retired in v2 — see
  `docs/lang/versioning.md`); each has its own reader-branch chain
  (`["clj" "default"]` / `["cljs" "default"]`) and neither carries
  `#?(:kotoba ...)` branches the way `.cljc` does.

`.clj` keeps Clojure semantics and `.cljs` keeps ClojureScript semantics.
`.kotoba` and `.cljk` use the Kotoba compiler subset; `.cljc` is the only
portable source surface shared by all three reader targets.

Q9 source migration is whole-component only. Extracting a predicate or
decision core while the Clojure namespace remains the executable component is
compiler evidence, not migration progress. Every migrated component must pass
the public `kotoba check` / `kotoba compile` path, the package-level
`kotoba rad build` path, and direct `amu check` / `amu compile` for every
declared target. The rule and rollback boundary are defined in
[`ADR-q9-whole-component-build-migration.md`](../adr/ADR-q9-whole-component-build-migration.md).
These gates are JVM-free: `kotoba` is the verified native executable and Amu
runs with `--jvm-free`, which rejects rather than falls back to `clojure`.

Inline expressions are also part of the compiler conformance vocabulary:
`kotoba run -e '(+ 1 2)'` wraps the expression as an exported `main`, compiles
it through the same Kotoba -> core Wasm path, and runs `main`. This is
compile-and-run sugar, not runtime `eval`; the lower-level implementation
binary keeps a compatibility `-e` path only for crate-local testing and existing
integrations.

Ahead-of-time emit and capability-safe validation are separate commands:

```sh
kotoba compile --target wasm cell.kotoba -o cell.wasm
kotoba compile --target web cell.kotoba -o cell.js   # restricted kotoba-script backend
kotoba check --safe -S src cell.kotoba
kotoba check --safe --json cell.kotoba
```

There is no `kotoba wasm` command group. `wasm` is a `--target` of `compile`,
and the capability-safe profile is `--safe` on `check` — the former `wasm
build` / `safe-policy` / `safe-build` / `selfhost-inspect` spellings are
Rust-era names with no entry in `lang/cli.edn`.

Namespace source roots are supplied with `-S` / `--source-path` or
`KOTOBA_SOURCE_PATH`; `KOTOBA_CLJ_PATH` is retained only as a compatibility
alias.

Those commands are implemented by the CLJC authority and the launcher in
`kotoba-lang/kotoba`, but keep the user-facing language surface under the
`kotoba` command.

Dynamic authority is modeled as explicit capability values, not as ambient host
access or plain resource strings. The profile semantics are documented in
[`capability-values.md`](capability-values.md).

Source-file classification lives in
[`kotoba-core-contracts/lang/profile.edn`](https://github.com/kotoba-lang/kotoba-core-contracts/blob/main/lang/profile.edn).
The admitted language surface is owned here by `lang/guest-grammar.edn`. The
current classification of intentional safety constraints, deliberate semantic
simplifications, partial features, and ordinary implementation gaps lives at
`lang/surface-status.edn`; its decision record is
`docs/adr/ADR-kotoba-language-surface-status.md`. In particular, map and vector
literals are partial compiler features, while set semantics and the
higher-order `map` function are not yet portable guest features. Compiler
conformance fixtures live under `lang/conformance/`.
Coverage and maturity tracking lives in `docs/lang/coverage.edn`; compatibility
rules live in `docs/lang/versioning.md`; CI-facing commands live in
`docs/lang/gates.md`.

The machine-readable CLI command contract lives at `lang/cli.edn`. It defines
the public `kotoba` command vocabulary for `run`, `check`, `graph`, `git`, `rad`,
and `deploy` so host implementations can adapt to CLJC/EDN data instead of
owning the protocol surface.

## Package References

Package and registry work is tracked separately from the language surface. The
machine-readable package contract lives in
[`kotoba-core-contracts/lang/package.edn`](https://github.com/kotoba-lang/kotoba-core-contracts/blob/main/lang/package.edn);
example authoring shapes remain in `examples/package-manifest.edn` and
`examples/kotoba.lock.edn`.

Safe Kotoba package references are content-pinned and authority-checked:

- source trees, package manifests, registry records, and built components are
  pinned by CID;
- package authority comes from repo RID plus signed records, not from CID alone;
- dependencies receive no host capability unless the caller lockfile and policy
  grant it explicitly;
- name plus semver without repo RID, signatures, and CID pins is non-conforming
  for safe execution.

The decision is recorded in `docs/adr/ADR-kotoba-package-cid-lock.md`.
Human-facing authoring rules live in `docs/lang/package-rules.md`.
Executable package-contract fixtures live in `kotoba-core-contracts/lang/package-conformance/`;
`kotoba-core-contracts/scripts/check-package-contract.bb` accepts the positive manifest/lock fixtures
and rejects version-only, unsigned, missing-CID, and over-capability negative
fixtures.

## Wire Protocol

Kotoba-owned app/resource communication uses plain JSON by default:

- media type: `application/json`, optionally `Content-Encoding: gzip`
- authoritative implementation: `kotoba-lang/transit`
- in-memory and file authoring shape: EDN
- package/storage integrity: CID, signed manifests, and lockfiles
- external OpenAPI/GraphQL/XRPC/provider protocols: explicit adapters

The decision is recorded in `docs/adr/ADR-kotoba-json-wire-protocol.md`,
superseding `docs/adr/ADR-kotoba-transit-wire-protocol.md`. Package rules
require JSON wire contract surfaces for Kotoba-internal app APIs that cross a
host or network boundary.

## Capability Values

Safe Kotoba treats resource names and authority as separate concepts. Dynamic
resource access should pass scoped capability values rather than relying on a
string that becomes authority at the host boundary. The profile-level semantics
are documented in `docs/lang/capability-values.md`.

## Self-Hosting Track

The target is for Kotoba's language and admission semantics to move into Kotoba
itself. The measure is the one `ADR-safe-capability-language` §0.1 sets — not
fewer host lines, but more slices whose **safety decision** is authored in
Kotoba.

**Read the state below before citing this section (corrected 2026-08-11).** It
previously described `kotoba-lang/kotoba:crates/kotoba-clj/selfhost/safe_analyzer.kotoba`
as implementing covered effect, minimal-policy, policy-check and admission-check
slices. That file went with the Rust crates and **no longer exists**; what
survived the removal is its classification tables, as
`kotoba-selfhost-contracts:resources/kotoba/selfhost/safe_analyzer_facts.edn`.
For a period they had no reader at all: `kotoba.selfhost.contracts` validates
seed *shape* and never classifies an op, so the CLI gates named here
(`selfhost-inspect`, `safe-policy`, `safe-build`) were checking that seeds are
well-formed, not that a Kotoba analyzer agrees with them. A fact list is not a
decision, and this section read as though it were.

Current evidence, by kind:

| Slice | Where | What it decides |
|---|---|---|
| Op classification | `kotoba-selfhost-contracts:kotoba/safe_analyzer_core.kotoba` | non-executable form / numeric result / effect op / user-call excluded — pure, `effects=#{}`, green on `:jvm-kir`, `:js`, `:wasm` |
| Effect algebra, minimal policy, policy check, admission | `kotoba-selfhost-contracts:kotoba/capability_admission_core.kotoba` | effect union / declaration check / unused-grant lint / minimal policy / effective scope / attenuation / deny ladder — pure, `effects=#{}`, green on `:jvm-kir`, `:js`, `:wasm` |
| Effect **inference** — the transition | `kotoba-selfhost-contracts:kotoba/capability_admission_core.kotoba` (`infer-step`) | `state + event -> state`; word-typed, so it qualifies on native ISA like the rest |
| Effect inference — the loop | host — a `reduce` over that step | cannot mis-classify, mis-assign or mis-union, because it does none of those |
| Seed shape | `kotoba.selfhost.contracts` (CLJ) | that a seed is well-formed. **Not** self-hosting evidence |

Both Kotoba slices keep the authority split that makes the claim checkable: the
EDN owns *which* ops are in a class, the `.kotoba` owns *what it means* to be in
one, and an authority test refuses to let either move alone. In the admission
slice that binding extends to the bit ORDER — `effect-bit` assigns bit *i* to
index *i* of `:effect-ops`, so reordering that vector is a wire change and not a
formatting change. Cite a slice here only once something equivalent binds it.

Note that "effect inference" is split across two rows rather than being one
host row. An earlier version said the traversal stayed host *until the native
gate takes collections*; that reason was measured and is wrong (ADR-2608110200).
Native has bounded vectors and a string index — what it refuses is a
caller-supplied handle crossing a kexe export, which is a safety property, and
no backend has a sequence parameter type anyway. None of it applies, because a
fold's decision content is its transition and the transition is now Kotoba.
What remains host is a `reduce`.

Both slices ship as compiled KIR that production loads without the compiler on
its classpath, and `kotoba.selfhost.analyzer` is the host traversal that calls
them — a decision nobody calls is the same nothing as a fact table nobody reads.
A fleet-ci gate runs the drift check so that stops depending on memory.

This repository tracks the path under `docs/lang/coverage.edn` `:selfhost`,
which now exists — it did not when this section first pointed at it. Maturity is
**`:m3`, not `:m4`.** The gate ran green twice on fleet nodes other than the
machine that wrote the code — `judah` at `4f8e3af` (33 tests) and `joseph` at
`5e46bdc` (34 tests / 284,730 assertions) — which is what separates a gate from
*"it passes for me"*. But both runs were `--dry-run`, so neither landed a row in
`manifest/fleet-ci.edn`, and the rule this track states is that a gate producing
no receipt is the same nothing as no gate.

The first real attempt was blocked for a reason worth keeping: the scheduled
tick died on an unrelated repo's `:min-files` floor and took the whole matrix
with it, so everything after it got no receipt — indistinguishable from *"not
scheduled yet"*. Fixed in `com-junkawasaki/root`#1959 (ADR-2608110300). Raise
this to `:m4` once a row actually appears.

`:m5` is claimed: `kotoba selfhost analyze` in `kotoba-lang/kotoba` executes
these decisions. It restates no rule — not the effect set, not the bit
assignment, not the deny order.
Remaining work is explicit: the effect-inference traversal (blocked on the
native gate taking collections, not on a decision), package lock enforcement in
safe-build, registry signature verification, repo RID validation through
kotoba-rad, capability values in the host ABI, and broader compiler semantics
self-hosting.

## Contract maturity

- `M0`: constants and docs.
- `M1`: machine-readable profile.
- `M2`: positive conformance fixtures.
- `M3`: negative conformance fixtures.
- `M4`: manifest-driven conformance runner.
- `M5`: external implementation can consume the same suite.
- `M6`: profile-version compatibility policy.

This scale measures the bounded conformance contract. It does not measure the
documentation product, implementation release, operational reliability,
ecosystem adoption, or production SLOs. See
[`docs/maturity.md`](../maturity.md) for the separated assessment.

## Layering

- `kotoba-lang`: language semantics, admitted grammar, and conformance vocabulary.
- `kotoba-core-contracts`: source classification, package, and runtime-boundary contracts.
- `kotoba-cli`: public compiler surface, declared in `lang/cli.edn`
  (`run`, `compile`, `check`, `graph`, `git`, `rad`, `deploy`, `hinshitsu`).
- `kotoba-clj`: compiler implementation crate and compatibility binary for the
  profile.
- `kotoba-runtime`: host/runtime for compiled components.
- `kotoba-datomic` and storage crates: data substrate.

The profile is kept in-repo for now. Split it into a separate repository only
when an independent compiler, runtime, or external conformance suite needs to
consume it outside this workspace.

## Foundational stdlib roadmap

The profile (source contract) is mature at `:m6`, and the **horizontal
foundational stdlib** that the vertical `*-clj` libs (`langchain`, `langgraph`,
`statechart`, `num`, …) assume is now complete: 12 foundational + 3 composite
consumer libraries, all at **v0.1.0** and **M6**, all PUBLIC and CI-green under
the `kotoba-lang` org, in the same zero-dep `.cljc` + host-injected pattern as
`dsl-core` / `statechart` / `num`:

- **Layer 1 — data**: `coll`, `spec`, `json` (P0)
- **Layer 2 — cap/effect**: `wit` (WIT bindings + capability tokens), `async`
  (CSP channels, bounded) (P0)
- **Layer 3 — I/O**: `time`, `fs`, `http`, `io` (capability-tokenized,
  host-injected) (P1)
- **Layer 4 — tooling**: `test` (property), `fmt`, `lsp` (P2)
- **Composite consumers**: `scheduler` (←async/time/coll), `store`
  (←fs/io/wit/coll), `lint` (←fmt/lsp/fs/coll)

Each lib is capability-parameterized (never direct-OS), plugs into the
existing `effects.rs` / `policy.rs` deny-by-default boundary, and carries its
own semver separate from `:kotoba.lang/profile-version` (the profile stays 1).
Per-lib M0–M6 maturity and the full catalog are tracked in
`docs/lang/coverage.edn` under `:stdlib` (track at `:m6`); the semver/compat
policy is in `docs/lang/stdlib-versioning.md`; the gate set is in
`docs/lang/stdlib-gates.md`; the decision and rationale (comparison vs Go /
Python / Rust / Deno / TS) are in
`docs/adr/ADR-kotoba-lang-foundational-stdlib.md`.

**M5 consumer provenance**: every consumable leaf lib has a confirmed
external consumer — `json` ← `http` and `langchain` (a real vertical), `spec`
← `test`, `async`/`time`/`coll` ← `scheduler`, `fs`/`io`/`wit` ← `store`,
`fmt`/`lsp` ← `lint`. `registry` is deferred to the `:packages` CID-lock
track.

**Standalone run (T6.1):** [`standalone-run.md`](./standalone-run.md).
