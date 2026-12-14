# Kotoba Ontology-as-Code (OaC) Specification (`kotoba/oac/v1`)

Status: **proposed normative specification** · Scope: **KOTOBA-985** · As of: **2026-12-14**  
Authority repository: `kotoba-lang/kotoba-lang`

Machine-checkable artifacts:

- Canonical Kotoba S-form core vocabulary: [`lang/ontology-as-code.kotoba`](../../lang/ontology-as-code.kotoba)
- Canonical Kotoba S-form claims ontology (Phase 2): [`lang/claims.kotoba`](../../lang/claims.kotoba)
- Normative S-form examples: [`lang/ontology-as-code-examples.kotoba`](../../lang/ontology-as-code-examples.kotoba)
- Native Web Dereferenceability publisher & observer: [`site/native/oac_sform.kotoba`](../../site/native/oac_sform.kotoba), [`site/native/ontology_page.kotoba`](../../site/native/ontology_page.kotoba), [`site/native/ontology_build.py`](../../site/native/ontology_build.py), [`site/native/check_ontology.py`](../../site/native/check_ontology.py)
- Conformance suite manifest & fixtures: [`lang/ontology-as-code-conformance/manifest.kotoba`](../../lang/ontology-as-code-conformance/manifest.kotoba)
- Hosted S-form conformance runner: [`scripts/check-ontology-as-code-conformance.bb`](../../scripts/check-ontology-as-code-conformance.bb)
- Native Amu-checked validator & tests: [`native/src/kotoba/lang/ontology_as_code.kotoba`](../../native/src/kotoba/lang/ontology_as_code.kotoba), [`native/test/kotoba/lang/ontology_as_code_test.kotoba`](../../native/test/kotoba/lang/ontology_as_code_test.kotoba)
- Companion KOTOBA-985 derivation/projection record (legacy EDN draft): [`lang/form-ontology.edn`](../../lang/form-ontology.edn), [`docs/lang/form-ontology-and-derivation.md`](./form-ontology-and-derivation.md)

This specification defines **Kotoba Ontology-as-Code (OaC)** as a canonical **pure Kotoba S-form** vocabulary on the IPLD Data Model (`lang/pure-form.ipldsch`). It changes **no** `payload-v2` Definition CID, **no** existing `lang/*.edn` consumer, and **no** runtime authority boundary.

---

## 1. Motivation: Why Pure Kotoba S-Form Replaces `.edn` as Canonical Ontology Source

Today `kotoba-lang/kotoba-lang` drives documentation, qualification claims, and `https://kotoba-lang.org/` from roughly a dozen standalone `.edn` files (`lang/safety-claims.edn`, `lang/product-defaults.edn`, `lang/surface-status.edn`, `lang/capability-semantics.edn`, `lang/form-ontology.edn`, `site/library-taxonomy.edn`, `docs/search-index.edn`, etc.), checked by separate per-file scripts and rendered in `site/native/*.kotoba` via hardcoded SHA-256 digests, element counts, and substring slices (for example, [`site/native/home_claims.kotoba`](../../site/native/home_claims.kotoba)).

Using `.edn` as the canonical ontology source has four structural defects:

1. **No canonical IPLD Data Model contract.** EDN allows Clojure/EDN tagged literals (`#inst`, `#uuid`, arbitrary `#ns/tag`), host-dependent number parsing (ClojureScript readers round signed 64-bit integers beyond `±(2^53 - 1)` before encoding — measured in [`lang/code-identity.edn`](../../lang/code-identity.edn) and [`lang/surface-status.edn`](../../lang/surface-status.edn)), and ambiguous map-key ordering.
2. **Ad-hoc per-file schemas without cross-module referential integrity.** Claims, capabilities, qualification states, and evidence references live in disconnected maps; dangling references, unvalidated claim boundaries, and duplicate schemas are caught only by bespoke scripts.
3. **Conflation of data representation with external projections.** External interchange formats (EDN, JSON-LD, RDF/Turtle, Palantir OSDK `.mts`) each impose different assumptions (open-world OWL vs closed-world validation, mutable primary-key objects vs immutable content-addressed blocks). Treating any single external format as canonical leaks its assumptions into Kotoba's core.
4. **No dereferenceable ontology publication.** Neither `lang/*.edn` nor `https://kotoba-lang.org/ns/kotoba#` is published as dereferenceable machine-readable representations, and site generators pin brittle file hashes instead of projecting from verified schema roots.

### Normative Source vs. Derived Projections

| Surface | Role under `kotoba/oac/v1` | Authority Status |
| --- | --- | --- |
| **Pure Kotoba S-form (`.kotoba`)** conforming to [`lang/pure-form.ipldsch`](../../lang/pure-form.ipldsch) | Canonical human-authored & content-addressed ontology source | **Normative source of truth** |
| **DAG-CBOR block** of canonical S-form (`CIDv1`, `sha2-256`) | Content-addressed wire & storage form | **Normative byte identity (`:cid/ontology` / `:cid/source-form`)** |
| **EDN (`.edn`)** | Legacy migration input & compatibility export | Derived projection or migration input only |
| **JSON-LD 1.1 / RDF Turtle** | Semantic Web / SPARQL / SHACL interoperability view | Derived projection only; never execution IR |
| **Palantir OSDK / TypeScript (`.mts` / IR)** | Entity-centric developer & UI view with explicit loss declaration | Derived projection only (per [`ontology-placement-kotoba-mithril-inc-20261205.ja.md`](../ontology-placement-kotoba-mithril-inc-20261205.ja.md)) |
| **Static HTML / `llms.txt` / `.well-known`** | Public documentation and agent discovery on `kotoba-lang.org` | Deterministic projection from verified ontology roots |

### Relationship to Content-Addressed Incidence & Views

Kotoba's underlying relational substrate is immutable, content-addressed n-ary incidence ([`docs/lang/incidence.md`](./incidence.md)). Entity-centric OSDK views (`class`, binary `relation`, `action`) are first-class vocabulary forms in OaC so domain schemas, claims, and web/OSDK projections remain ergonomic, while every `relation` may carry explicit `:roles` mapping back to n-ary incidence and every `projection` MUST carry a `:loss-declaration` naming any distinctions collapsed by that view (for example, flattening n-ary roles or immutable DAG branches).

---

## 2. Pure Kotoba S-Form Grammar & IPLD Data Model Mapping

Every canonical OaC file MUST be valid pure Kotoba S-form as pinned by [`lang/pure-form.ipldsch`](../../lang/pure-form.ipldsch) and [`lang/pure-form.edn`](../../lang/pure-form.edn).

### 2.1 Lexical Rules (L0 Purity)

- **Admitted tokens:** `( )`, `[ ]`, `{ }`, `#{ }`, UTF-8 `"string"`, signed 64-bit decimal integer, decimal float (encoded as exact 8-byte IEEE-754 big-endian under `f64`), `true`, `false`, `nil` (inside collections only; never bare top-level), symbols, keywords (`:name`, `:ns/name`), and `;` line comments.
- **Refused tokens (MUST fail closed at L0 with `:oac/non-pure-form-syntax`):**
  - Reader conditionals `#?`, `#?@`
  - Anonymous function literals `#(...)`
  - Discard reader macro `#_`
  - Quote `'`, syntax-quote `` ` ``, unquote `~`, unquote-splicing `~@`
  - Deref `@`, metadata `^`, character literals `\c`, regex literals `#"..."`
  - EDN tagged literals (`#inst`, `#uuid`, `#foo/bar`) — any `#` NOT immediately followed by `{` (`#{...}` set literal) is refused
  - Host interop syntax (`.method`, `Class.`, `new`, `..`) and ambient macros (`defmacro`)
- Comments and whitespace are not part of the IPLD Form node and do not affect canonical bytes.

### 2.2 Exact Mapping to `lang/pure-form.ipldsch`

No new IPLD Data Model kinds or schema extensions are introduced. Every OaC S-form node maps directly onto `Form`:

| S-Form Construct | `pure-form.ipldsch` Union Member | DAG-CBOR Representation |
| --- | --- | --- |
| `(head arg1 arg2 ...)` | `Call` (`list`) | CBOR array `[Form ...]` |
| `sym` / `ns/sym` | `Tagged -> Symbol` (`map`) | `{"sym": "name"}` |
| `:kw` / `:ns/kw` | `Tagged -> Keyword` (`map`) | `{"kw": "ns/kw"}` (without leading `:`) |
| `[a b ...]` | `Tagged -> Vector` (`map`) | `{"vec": [Form ...]}` |
| `#{a b ...}` | `Tagged -> FormSet` (`map`) | `{"set": [Form ...]}` (sorted by unsigned encoded element bytes) |
| `{k1 v1 ...}` | `Tagged -> FormMap` (`map`) | `{"map": [[k, v], ...]}` (sorted by unsigned encoded key bytes) |
| `"text"`, `42`, `true` | `String`, `Int`, `Bool` | Native CBOR string / int / bool |
| `(ref "bafy...")` | `Link` (`link`) | CBOR tag 42 raw CID bytes |
| `(cid :cid/kind "bafy...")` | `Call` carrying kind + CID | `[{"sym": "cid"}, {"kw": "cid/kind"}, <Link or String>]` |

Canonical block encoding is **strict DAG-CBOR** (map keys sorted by encoded byte length then lexicographically; minimal integer heads; links as CBOR tag 42), hashed with `sha2-256` into `CIDv1` lowercase base32 (`b...`).

---

## 3. Core Vocabulary Specification (`kotoba/oac/v1`)

An OaC module is a single top-level `(ontology <module-symbol> <header-clauses>... <declarations>...)` form mirroring Kotoba's `(ns ...)` keyword-clause syntax from [`lang/pure-form.edn`](../../lang/pure-form.edn).

### 3.1 Closed Declaration Head Set

Only the following 15 declaration/value heads are admitted in `kotoba/oac/v1`. Any unrecognized declaration head (such as `defmacro`, `defn`, `.method`, `eval`, or arbitrary host calls) MUST be rejected with `:oac/unknown-declaration-head`:

| Head | Purpose | Required Clauses |
| --- | --- | --- |
| `(ontology <sym> ...)` | Module header, IRI base, imports, and body | `:version`, `:schema-version`, `:status`, `:iri-base` |
| `(datatype <kw> ...)` | Scalar, structured, IPLD/Arrow, or CID-kinded type | `:ipld-kind`, `:meaning` (+ `:cid-kind`, `:disjoint-from` for CID types) |
| `(interface <kw> ...)` | Shared structural trait / abstract contract | `:extends`, `:properties`, `:invariants`, `:meaning` |
| `(class <kw> ...)` | ObjectType / Class with identity kind & fields | `:extends`, `:implements`, `:identity-kind`, `:required`, `:optional`, `:meaning` |
| `(property <kw> ...)` | Typed attribute with domain, range, identity role | `:domain`, `:range`, `:cardinality`, `:identity-role`, `:meaning` |
| `(relation <kw> ...)` | Directed or symmetric LinkType (with optional n-ary `:roles`) | `:domain`, `:range`, `:cardinality`, `:direction`, `:meaning` |
| `(qualification-state <kw> ...)` | Claim/feature maturity disposition | `:present-tense-allowed`, `:requires-boundary`, `:meaning` |
| `(forbidden-claim <kw> ...)` | Fail-closed banned absolute claim pattern | `:patterns`, `:reason` |
| `(claim <kw> ...)` | Bounded SafetyClaim or ProductDefault | `:kind`, `:qualification`, `:statement`, `:owner`, `:tcb`, `:residual-risk` (+ `:negative-evidence` for `:safety-claim`, `:evidence` for `:product-claim`) |
| `(evidence-locator ...)` | Immutable CID + intra-block IPLD path | `:cid` (typed `(cid :cid/evidence "...")`), `:path` (vector of string/i64 segments) |
| `(instance <class-kw> <id-kw> ...)` | Typed ontology entity instance (e.g. `Capability`, `ProgramVersion`, `Review`) | Class-required properties matching declared types & CID kinds |
| `(invariant <kw> ...)` | Fail-closed static or cross-module axiom | `:layer`, `:severity`, `:code`, `:meaning` |
| `(action <kw> ...)` | Kinetic transition contract (`Data != Authority`) | `:params`, `:effect-row`, `:capabilities`, `:modes`, `:receipt-required`, `:authority-source`, `:meaning` |
| `(ruleset <kw> ...)` | Finite, versioned deterministic derivation rules | `:version`, `:deterministic`, `:rules` (`(rule <kw> (:premise [...]) (:conclusion [...]))`) |
| `(projection <kw> ...)` | Deterministic read-only view / web / OSDK / RDF export | `:target`, `:source-classes`, `:deterministic`, `:loss-declaration`, `:meaning` |

Value constructor form: `(cid <cid-kind-kw> "<cidv1-base32>")` — constructs a kind-tagged CID reference. Bare untyped CID strings in CID-typed slots MUST be rejected or checked against the slot's declared CID kind.

### 3.1.1 Extended Columnar/Vector Datatypes & Schema-Optimization Metadata (`KOTOBA-984`)

So that Kotoba (`kotoba/oac/v1`), Kotobase selective indexing (`ADR-kotoba-ipld-layout-and-schema-optimization.md` §2.3), and Yataverse `snapshot/v2` share a single declarative SSOT without altering `payload-v2` Definition CIDs, `lang/ontology-as-code.kotoba` defines two additional canonical datatypes and five pure-data schema-optimization metadata properties:

**Extended Datatypes (refused in `payload-v2` DefCID like `:kotoba/F32`):**

| Datatype | `:ipld-kind` | `:arrow-type` | `:xsd-type` | Wire / Metadata Contract |
| --- | --- | --- | --- | --- |
| `:kotoba/Decimal128` | `:bytes` | `"decimal128"` | `"xsd:decimal"` | Exact 16-byte signed two's-complement unscaled little-endian integer with `:precision` (`1..38`) and `:scale` metadata; refused in `payload-v2` DefCID. |
| `:kotoba/Vector` | `:bytes` | `"fixed_size_list<float32>"` | `"xsd:base64Binary"` | Packed IEEE-754 little-endian `float32` vector with `:dimension` and `:similarity-metric` (`#{:cosine :dot :l2}`) metadata; refused in `payload-v2` DefCID. |

**Declarative Schema-Optimization Metadata Properties (pure data — NEVER affecting `payload-v2` DefCID or minting authority):**

| Property | Allowed Values / Shape | Default / Rule | Fail-Closed L1 Rejection Code |
| --- | --- | --- | --- |
| `:index-roles` (`:kotoba/index-roles`) | Non-empty set subset of `#{:eavt :avet :vaet :aevt}` | Defaults to `#{:eavt}` (selective indexing per `KOTOBA-984` ADR §2.3) | `:oac/invalid-index-role` |
| `:key-visibility` (`:kotoba/key-visibility`) | `:ordered-plaintext` \| `:opaque-unordered` | `:opaque-unordered` enforces fail-closed range refusal (`:kotobase.storage/opaque-unordered-range-refused` per `ADR-2609060000`) and MUST NOT be paired with `:avet` in `:index-roles` | `:oac/invalid-key-visibility`, `:oac/opaque-unordered-avet-range-conflict` |
| `:storage-tier` (`:kotoba/storage-tier`) | `:inline-datom` \| `:columnar-arrow` \| `:external-fbl` | Routes large bytes, vectors, and analytics out of small-block Datom indexes | `:oac/invalid-storage-tier` |
| `:temporal-mode` (`:kotoba/temporal-mode`) | `:tx-only` \| `:bitemporal` | Declares transaction-time only vs bitemporal history tracking | `:oac/invalid-temporal-mode` |
| `:loss-declaration` (`:kotoba/loss-declaration`) | Vector of explicit loss codes / descriptions | Required on every `(projection ...)` naming distinctions collapsed when projecting to OSDK binary links, Arrow tables, JSON-LD, or Turtle | `:oac/invalid-module-header` |

### 3.2 Normative S-Form Example: `ProgramVersion`, `Review`, `SafetyClaim`, and `Action`

Full validated examples live in [`lang/ontology-as-code-examples.kotoba`](../../lang/ontology-as-code-examples.kotoba). Excerpt:

```clojure
(claim :t3-confinement
  (:kind :safety-claim)
  (:qualification :default)
  (:statement "An ungranted capability is absent or unbound and cannot reach a provider or native handler.")
  (:owner "kotoba-lang/kotoba-lang")
  (:tcb ["policy intersection" "compiler import emission" "tender import binding" "host guard"])
  (:negative-evidence
    [(evidence-locator
       (:cid (cid :cid/evidence "bafyreidurzpnqfjdxzxnzeipdebipkmkushheiu7t5mm24sba6xu6b7cwy"))
       (:path ["negative" 0])
       (:source-ref "lang/capability-conformance/negative/empty_intersection.edn"))])
  (:residual-risk
    ["provider and native implementations must independently validate resource scope"
     "production effective grants must forbid wildcard scope"])
  (:forbids #{:unhackable :cid-grants-authority}))

(action :action/admit-claim-revision
  (:params [[:claim-id :kotoba/Keyword]
            [:new-root :cid/data-root]
            [:reason :kotoba/String]])
  (:reads [:kotoba/SafetyClaim :kotoba/ProductDefault :kotoba/Review])
  (:writes [:kotoba/Fact])
  (:effect-row #{:graph/assert :ledger/append})
  (:capabilities #{:host/graph-assert :host/ledger-append})
  (:consistency :validated)
  (:modes #{:validate-only :validate-and-execute :scenario})
  (:receipt-required true)
  (:authority-source :host-grant-intersection)
  (:implementation-defcid (cid :cid/definition-v2 "bafyreiarrzdga4uwvk6miw6rdndih4z56xgtd4qz25tb3gxld7toolyaiu"))
  (:meaning "Appends a new immutable ontology claim revision root under host grant enforcement."))
```

---

## 4. Strict Identity Separation (Zero `payload-v2` Breaking Changes)

Kotoba enforces strict domain separation across content identifiers. One identity kind occupies one typed field; substituting any CID kind for another MUST fail closed with `:oac/cid-kind-conflation`.

| Identity Kind | Datatype Keyword | Authority Contract | What It Addresses | Never Substituted For |
| --- | --- | --- | --- | --- |
| **Source Form CID** | `:cid/source-form` | [`lang/pure-form.ipldsch`](../../lang/pure-form.ipldsch) | Raw IPLD Form block bytes | `:cid/definition-v2`, `:cid/admission`, authority |
| **Ontology IR CID** | `:cid/ontology` | [`lang/ontology-as-code.kotoba`](../../lang/ontology-as-code.kotoba) | Canonical closed OaC S-form module | `:cid/definition-v2`, authority |
| **Definition CID (`payload-v2`)** | `:cid/definition-v2` | [`lang/code-identity.edn`](../../lang/code-identity.edn) | Checked typed KIR + profile + desugar + effect row + interface + deps | `:cid/source-form`, `:cid/admission`, authority |
| **Admission CID** | `:cid/admission` | [`lang/typed-eval.edn`](../../lang/typed-eval.edn) | Checked definition bound to allowed effects, fuel, max-depth | `:cid/definition-v2`, `:cid/value`, perpetual lease |
| **Value CID** | `:cid/value` | [`lang/typed-eval.edn`](../../lang/typed-eval.edn) | Canonical evaluated result bytes (after-the-fact evidence) | `:cid/definition-v2`, `:cid/admission` |
| **Evidence CID** | `:cid/evidence` | [`lang/form-ontology.edn`](../../lang/form-ontology.edn) | Review/test/evidence block bytes (paired with `:evidence-path`) | `:cid/definition-v2`, authorization |
| **RuleSet CID** | `:cid/rule-set` | [`lang/form-ontology.edn`](../../lang/form-ontology.edn) | Finite deterministic inference rule set | `:cid/data-root`, `:cid/definition-v2` |
| **DataRoot CID** | `:cid/data-root` | [`lang/form-ontology.edn`](../../lang/form-ontology.edn) | Immutable projection/fact snapshot root | `:cid/definition-v2`, mutable handle |
| **Derivation CID** | `:cid/derivation` | [`lang/form-ontology.edn`](../../lang/form-ontology.edn) | Re-verifiable proof record (`kotoba/derivation/v1`) | Source truth, authority grant |
| **Human Alias (`:display-name`)** | `:kotoba/String` | Metadata only | Display label (e.g. `"acme/main"`) | Any CID or query join key |

**Non-breaking guarantee:** `payload-v2` Definition CID calculation in [`lang/code-identity.edn`](../../lang/code-identity.edn) and all frozen vectors in `lang/code-identity-vectors.edn` are **completely untouched** by `kotoba/oac/v1`.

### IRI Projection Rule

Keywords in the `kotoba` namespace project to `<https://kotoba-lang.org/ns/kotoba#<local-name>>`. Stable entity IRIs for content-addressed instances are derived from their immutable CID (e.g. `https://kotoba-lang.org/ns/kotoba#def/<definition-cid>`), so renaming `:display-name` never moves entity identity. Raw CIDs are IPLD Links (`tag 42`) at IPLD boundaries and typed `(cid <kind> "...")` forms in S-form source; they are never bare RDF IRIs.

---

## 5. Security, Claims & Authority Boundary (`Data ≠ Authority`)

1. **Ontology data never mints authority.** Declaring a `class`, `relation`, `claim`, `instance`, `action`, or `ruleset` — or possessing its CID, IRI, or Derivation proof — confers **zero** execution, filesystem, network, storage, secret, or ledger authority.
2. **Action execution contract.** Every `(action ...)` declaration obeys [`lang/capability-semantics.edn`](../../lang/capability-semantics.edn):
   - `:effect-row` declares the static semantic effect ceiling (named keywords only; raw numeric wire IDs are refused).
   - `:capabilities` declares the required capability kinds. If `:effect-row` is non-empty, `:capabilities` MUST be non-empty (`:oac/action-missing-capability`).
   - `:modes` MUST include `:validate-only` (pure dry-run verification with zero side effects) whenever `:validate-and-execute` is declared.
   - `:authority-source` MUST be `:host-grant-intersection` for any effectful action (or `:pure-no-authority` only when `:effect-row` and `:capabilities` are both empty). Values such as `:cid-possession`, `:ontology-membership`, `:iri-naming`, or `:ambient` MUST fail closed with `:oac/authority-mint-from-cid`.
   - `:receipt-required` MUST be `true` for every effectful action; both allowed and denied attempts emit causal receipts.
   - Effective authority at call time is always the five-way host intersection: `statically-possible ∩ requested ∩ delegated-grant ∩ local-policy ∩ runtime-available`, with production wildcards forbidden.
3. **Bounded Claims & Forbidden Absolutes.**
   - Every `(claim ...)` MUST carry a declared `:qualification` state, non-empty `:tcb`, non-empty `:residual-risk`, and required evidence locators (`:oac/claim-missing-tcb`, `:oac/claim-missing-residual-risk`, `:oac/invalid-evidence-locator`).
   - Any claim asserting a registered `(forbidden-claim ...)` keyword or matching a forbidden absolute pattern (e.g., `"unhackable"`, `"unlimited physical storage"`, `"zero copies everywhere"`, `"universal speed rank"`, `"cid grants authority"`) MUST fail closed with `:oac/forbidden-absolute-claim`.
   - Present-tense publication of claims whose qualification state has `(:present-tense-allowed false)` (such as `:direction-measured`, `:direction`, `:proposed`, `:blocked`) MUST carry their explicit qualification badge and limits.

---

## 6. Four-Layer Verification & Deterministic Re-Verification

OaC extends the four verification layers from [`docs/lang/form-ontology-and-derivation.md`](./form-ontology-and-derivation.md) across both schema modules and instance/derivation graphs:

| Layer | Name | What It Verifies | Guarantee | Explicitly Does NOT Prove |
| --- | --- | --- | --- | --- |
| **L0** | **Form Shape & Byte/CID Integrity** | Pure-form lexical purity (`:oac/non-pure-form-syntax`), `lang/pure-form.ipldsch` node union shape, strict DAG-CBOR canonical round-trip, `sha2-256` CIDv1 match | Bytes match addressed CID; source is valid pure Kotoba S-form | Checked Kotoba KIR, DefCID, schema consistency, authority |
| **L1** | **Schema, CID-Kind & Cross-Module Integrity** | Closed OaC declaration heads, CID-kind disjointness, cross-module symbol/keyword resolution (`:extends`, `:implements`, `:domain`, `:range`, `:qualification`, `:capabilities`), claim boundary completeness (TCB/residual risk/forbidden claims), evidence locator completeness, Action `Data != Authority` invariants | Ontology module and its closed imports are structurally sound, type-safe across CID kinds, and fail-closed on authority/claim violations | Runtime truth of claims, host grant existence, rule soundness |
| **L2** | **Deterministic Projection & Derivation Re-Verification** | Deterministic fact-set rebuild from `(dataRootCid, mapping-version, vocabulary-version)`, non-destructive revocation check (`previousRoot`), DefCID-keyed order-independent queries (AC1/AC2), and `kotoba/derivation/v1` step-by-step re-verification against **caller-pinned** `dataRootCid` and `ruleSetCid` (AC3) | Identical inputs yield identical facts/projections; derivations follow from pinned premises and rules | Rule soundness, source program correctness, reviewer authorization |
| **L3** | **Optional Program Proof Targets (Deferred)** | Future binding of the same `:cid/definition-v2` to typed KIR semantics and Lean 4 SIR/machine-code proofs (`KOTOBA-963..965`) | Deferred; only CID slot alignment is pinned here | KIR/SIR/target equivalence (not claimed) |

### Deterministic Rejection Ordering

Checkers evaluate L0 before L1, and L1 before L2, returning structured rejection codes so negative conformance fixtures assert exact failure reasons rather than generic errors:

- L0: `:oac/non-pure-form-syntax`, `:block/missing`, `:block/cid-mismatch`, `:block/not-canonical`
- L1: `:oac/invalid-module-header`, `:oac/unknown-declaration-head`, `:oac/cid-kind-conflation`, `:oac/dangling-reference`, `:oac/claim-missing-tcb`, `:oac/claim-missing-residual-risk`, `:oac/forbidden-absolute-claim`, `:oac/invalid-evidence-locator`, `:oac/authority-mint-from-cid`, `:oac/action-missing-capability`, `:oac/invalid-index-role`, `:oac/invalid-key-visibility`, `:oac/opaque-unordered-avet-range-conflict`, `:oac/invalid-storage-tier`, `:oac/invalid-temporal-mode`
- L2: `:query/*`, `:update/*`, `:derivation/*`, `:identity/form-cid-as-defcid` (preserving every code from [`lang/form-ontology.edn`](../../lang/form-ontology.edn))

---

## 7. Web & Agent Publication / Dereferenceability Contract (`https://kotoba-lang.org/`)

To make `kotoba-lang.org` a genuinely dereferenceable Ontology-as-Code authority and eliminate 404 namespace URLs and hardcoded site renderers, publication targets MUST satisfy the following contract once promoted from `:proposed` to site implementation:

### 7.1 Dereferenceable Endpoints & Content Negotiation

| Route | Content-Type / Negotiation | Role |
| --- | --- | --- |
| `https://kotoba-lang.org/ns/kotoba` | `Accept: application/vnd.kotoba.form` (default machine form) -> canonical `.kotoba` S-form; `Accept: application/ld+json` -> JSON-LD 1.1; `Accept: text/turtle` -> Turtle; `Accept: text/html` -> human-readable reference | Primary dereferenceable vocabulary IRI base |
| `https://kotoba-lang.org/ns/kotoba.kotoba` | `application/vnd.kotoba.form; charset=utf-8` | Direct canonical S-form download (exact bytes hashing to published Ontology CID) |
| `https://kotoba-lang.org/ns/kotoba.jsonld` | `application/ld+json; charset=utf-8` | Derived JSON-LD 1.1 context and vocabulary graph |
| `https://kotoba-lang.org/ns/kotoba.ttl` | `text/turtle; charset=utf-8` | Derived RDF/Turtle vocabulary graph |
| `https://kotoba-lang.org/.well-known/kotoba-ontology.json` | `application/json; charset=utf-8` | Discovery manifest listing `schemaVersion`, `iriBase`, `ontologyCid`, `pureFormSchemaCid`, `representations`, and `conformanceManifest` |
| `https://kotoba-lang.org/ipfs/<cid>` | `application/vnd.ipld.dag-cbor` / `application/octet-stream` | Content-addressed block retrieval (already live for package registry blocks) |

### 7.2 Eliminating Hardcoded SHA/Count/Slice Rendering in `site/native/*.kotoba`

Currently, native site modules such as [`site/native/home_claims.kotoba`](../../site/native/home_claims.kotoba) verify a single hardcoded SHA-256 of `lang/safety-claims.edn`, assert `(= count 8)`, slice `:kotoba.lang.safety-claims/as-of ` by string index, and hardcode a `cond` table mapping `:t1-memory`..`:t8-host-resource-scope`.

Under `kotoba/oac/v1`, site rendering transitions to **schema-driven projection** (`:kotoba/site-home-claims` in [`lang/ontology-as-code.kotoba`](../../lang/ontology-as-code.kotoba)):

1. The site build receives a **pinned Ontology DataRoot CID** (verified at L0/L1/L2) rather than ad-hoc raw file substrings.
2. Claim cards, product defaults, library taxonomy facets, and reference search indices are projected deterministically from typed `(claim ...)`, `(instance ...)`, and `(projection ...)` S-forms — with **zero** hardcoded item counts, **zero** `string-index-of` key slicing, and **zero** per-claim `cond` label tables.
3. Every rendered claim card links to its dereferenceable `/ns/kotoba#claim/<id>` anchor and displays its `:qualification-state`, `:tcb`, `:residual-risk`, and evidence CID locators directly from the ontology graph.
4. No authority link emitted on `kotoba-lang.org` may resolve to HTTP 404; link verification checks every published `/ns/kotoba*` and `/.well-known/kotoba-ontology.json` route as part of site qualification.

*(Per repository policy in `AGENTS.md`, site deploys remain strictly owner-initiated; this specification defines the target publication contract without altering current deployed site hashes.)*

---

## 8. Incremental Zero-Breakage Migration Plan from `lang/*.edn`

Existing `lang/*.edn` authorities and their hardcoded site SHA-256 pins MUST NOT break during migration. Migration proceeds in five verifiable phases:

| Phase | Target Authorities | Action | Parity & Rollback Gate |
| --- | --- | --- | --- |
| **Phase 0 (This Spec)** | `lang/ontology-as-code.kotoba`, `lang/ontology-as-code-examples.kotoba`, `lang/ontology-as-code-conformance/` | Establish canonical S-form vocabulary, normative spec, positive/negative fixtures, Babashka checker, and native Amu validator (`native-typed` CI). Zero changes to existing `.edn` files or `payload-v2`. | `bb scripts/check-ontology-as-code-conformance.bb`, `bb scripts/check-form-ontology-conformance.bb check`, `python3 -I scripts/native_check.py` all green. |
| **Phase 1 (Form Ontology Alignment)** | `lang/form-ontology.edn` -> `lang/form-ontology.kotoba` | Express KOTOBA-985 AC1/AC2/AC3 vocabulary, projection rules, and conformance cases in canonical S-form; derive `lang/form-ontology.edn` as a checked compatibility export while retaining existing `blocks.edn` DAG-CBOR bytes unchanged. | Dual-check: S-form projection produces byte-identical AC1/AC2/AC3 fact sets and DAG-CBOR CIDs as `check-form-ontology-conformance.bb`. |
| **Phase 2 (Claims & Product Defaults — In Progress)** | `lang/safety-claims.edn`, `lang/product-defaults.edn` | Author `lang/claims.kotoba` using `(claim ...)` and `(evidence-locator ...)`; verify semantic parity against legacy `safety-claims.edn` and `product-defaults.edn`; migrate `site/native/home_claims.kotoba` and `site/native/home_section.kotoba` (`render-defaults`) off hardcoded SHA-256, fixed counts (`8`/`10`), hardcoded `cond` badge tables, and raw substring slicing to structured OaC boundary-checked parsing. | Semantic parity test in `check-ontology-as-code-conformance.bb` proves projected claims equal legacy `safety-claims.edn` and `product-defaults.edn`; `check_home_claims.py`, `check_home_defaults.py`, and full site builds pass with byte-identical DOM. |
| **Phase 3 (Taxonomy & Surface Catalogs)** | `site/library-taxonomy.edn`, `lang/capability-semantics.edn`, `lang/surface-status.edn` | Migrate taxonomy planes/domains, capability definitions, and surface invariants into S-form ontology modules with cross-module references (`(:imports [...])`) replacing duplicated keyword sets. | Q2 capability catalog parity and `surface-matrix` generation pass with zero drift; legacy `.edn` marked derived/deprecated. |
| **Phase 4 (Web Dereferenceability — Implemented in Native Build; `.edn` Retirement Pending)** | `https://kotoba-lang.org/ns/kotoba*`, `/.well-known/kotoba-ontology.json`, `docs/search-index.edn` | Native site build (`site/native/ontology_page.kotoba` + `ontology_build.py`) publishes `/ns/kotoba/`, `/ns/kotoba.kotoba`, `/ns/kotoba/claims.kotoba`, `/ns/kotoba.jsonld`, `/ns/kotoba.ttl`, `/ns/kotoba.osdk.json`, `/.well-known/kotoba-ontology.json`, and updated `_headers`/`sitemap.xml`/`llms.txt` with natively computed DAG-CBOR CIDv1s; search index migration and hand-edited `.edn` retirement follow after Phase 3 + one full release cycle. | Zero 404 authority links; `check_ontology.py`, `verify_site.py`, `native-site-release-observation`, and `native-typed` pass. |

---

## 9. Conformance Suite & Automated Verification

The conformance suite under [`lang/ontology-as-code-conformance/`](../../lang/ontology-as-code-conformance/manifest.kotoba) exercises both L0 lexical/IPLD purity and L1 schema/security/identity invariants:

- **Positive fixtures (5):**
  - `positive/minimal_ontology_module.kotoba` — minimal complete ontology module covering all core declaration heads
  - `positive/program_version_and_review.kotoba` — KOTOBA-985 `ProgramVersion` + `Review` + `EvidenceLocator` + `RuleSet` with strict CID separation
  - `positive/safety_and_product_claims.kotoba` — `SafetyClaim` + `ProductDefault` with TCB, negative evidence, residual risk, valid qualification states
  - `positive/action_validate_and_execute.kotoba` — kinetic `ActionContract` with effect row, capabilities, `validate-only` + `validate-and-execute`, receipt requirement, and host-grant authority
  - `positive/schema_optimization_extensions.kotoba` — `KOTOBA-984` `:kotoba/Decimal128` + `:kotoba/Vector` + `:index-roles` + `:key-visibility` + `:storage-tier` + `:temporal-mode` + `:loss-declaration`
- **Negative fixtures (15, each asserting a distinct fail-closed rejection code):**
  - `negative/cid_kind_conflation.kotoba` -> `:oac/cid-kind-conflation`
  - `negative/claim_missing_tcb.kotoba` -> `:oac/claim-missing-tcb`
  - `negative/claim_missing_residual_risk.kotoba` -> `:oac/claim-missing-residual-risk`
  - `negative/forbidden_absolute_claim.kotoba` -> `:oac/forbidden-absolute-claim`
  - `negative/dangling_relation_target.kotoba` -> `:oac/dangling-reference`
  - `negative/authority_mint_from_cid.kotoba` -> `:oac/authority-mint-from-cid`
  - `negative/non_pure_form_syntax.kotoba` -> `:oac/non-pure-form-syntax`
  - `negative/unknown_declaration_head.kotoba` -> `:oac/unknown-declaration-head`
  - `negative/invalid_evidence_locator.kotoba` -> `:oac/invalid-evidence-locator`
  - `negative/action_missing_capability.kotoba` -> `:oac/action-missing-capability`
  - `negative/invalid_index_role.kotoba` -> `:oac/invalid-index-role`
  - `negative/opaque_unordered_avet_conflict.kotoba` -> `:oac/opaque-unordered-avet-range-conflict`
  - `negative/invalid_key_visibility.kotoba` -> `:oac/invalid-key-visibility`
  - `negative/invalid_storage_tier.kotoba` -> `:oac/invalid-storage-tier`
  - `negative/invalid_temporal_mode.kotoba` -> `:oac/invalid-temporal-mode`

### Verification Commands

1. **Hosted S-form OaC conformance checker (Babashka):**
   ```
   bb scripts/check-ontology-as-code-conformance.bb check
   ```
2. **Existing KOTOBA-985 derivation/projection conformance checker:**
   ```
   bb scripts/check-form-ontology-conformance.bb check
   ```
3. **Native Amu selfhost typed validator & repo-layout gate:**
   ```
   python3 -I scripts/native_check.py --work /tmp/kotoba-native-typed
   ```
