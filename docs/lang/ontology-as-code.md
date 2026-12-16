<!-- Generated from lang/specs/ontology-as-code.kotoba (Ontology CID: bafyreig7ua7s2v4lxagthzeveiyvr7gkhct4tqiyixgm2mw2c46jjujxp4); DO NOT EDIT BY HAND. -->
# Kotoba Ontology-as-Code (OaC) Specification (`kotoba/oac/v1`)

> Generated from canonical Kotoba S-form SSOT [`lang/specs/ontology-as-code.kotoba`](../../lang/specs/ontology-as-code.kotoba) via projection `:kotoba/spec-markdown` (Ontology CID: `bafyreig7ua7s2v4lxagthzeveiyvr7gkhct4tqiyixgm2mw2c46jjujxp4`). Do not edit by hand; regenerate via `bb scripts/project-ontology-docs.bb generate`.

Status: **accepted normative specification** · Scope: **KOTOBA-985** · As of: **2026-12-16**  
Canonical key (`repo:path`): `kotoba-lang/kotoba-lang:lang/specs/ontology-as-code.kotoba`  
Authority repository: `kotoba-lang/kotoba-lang`

Machine-checkable artifacts:

- Canonical Kotoba S-form specification SSOT (this document): [`lang/specs/ontology-as-code.kotoba`](../../lang/specs/ontology-as-code.kotoba)
- Canonical Kotoba S-form core vocabulary: [`lang/ontology-as-code.kotoba`](../../lang/ontology-as-code.kotoba)
- Canonical Kotoba S-form documentation & ADR vocabulary: [`lang/ontology-as-code-docs.kotoba`](../../lang/ontology-as-code-docs.kotoba)
- Normative S-form examples: [`lang/ontology-as-code-examples.kotoba`](../../lang/ontology-as-code-examples.kotoba)
- Conformance suite manifest & fixtures: [`lang/ontology-as-code-conformance/manifest.kotoba`](../../lang/ontology-as-code-conformance/manifest.kotoba)
- Deterministic Markdown projector & drift gate: [`scripts/project-ontology-docs.bb`](../../scripts/project-ontology-docs.bb)
- Hosted S-form conformance runner: [`scripts/check-ontology-as-code-conformance.bb`](../../scripts/check-ontology-as-code-conformance.bb)
- Native Amu-checked validators & tests: [`native/src/kotoba/lang/ontology_as_code.kotoba`](../../native/src/kotoba/lang/ontology_as_code.kotoba), [`native/src/kotoba/lang/spec_markdown.kotoba`](../../native/src/kotoba/lang/spec_markdown.kotoba), [`native/test/kotoba/lang/ontology_as_code_test.kotoba`](../../native/test/kotoba/lang/ontology_as_code_test.kotoba), [`native/test/kotoba/lang/spec_markdown_test.kotoba`](../../native/test/kotoba/lang/spec_markdown_test.kotoba)
- Canonical Kotoba S-form site registries SSOT (Phase 4A: 8 static registries + deliberately-absent surface boundaries + search-index contract): [`lang/site-registries.kotoba`](../../lang/site-registries.kotoba)
- Awai VM / Awai OS CI plane specification (`awai-repo-ci.v1`): [`.awai/ci.json`](../../.awai/ci.json)
- Companion KOTOBA-985 derivation/projection record (legacy EDN draft): [`lang/form-ontology.edn`](../../lang/form-ontology.edn), [`docs/lang/form-ontology-and-derivation.md`](./form-ontology-and-derivation.md)

Verified Ontology DAG-CBOR Closure:

| Module Path | Ontology Module | DAG-CBOR Bytes | Ontology CID (`:cid/ontology`) |
| --- | --- | --- | --- |
| `lang/ontology-as-code.kotoba` | `kotoba.ontology.core` | 41777 | `bafyreihqdaakfajrcywllsd46mebjywx5d6mecwp62q5or2fru4hjagsmy` |
| `lang/ontology-as-code-docs.kotoba` | `kotoba.ontology.docs` | 15530 | `bafyreicpsnvg3lrtznhph4xewpplwawheq4q5gb5dojlcrnpktszq5ikh4` |
| `lang/ontology-as-code-examples.kotoba` | `kotoba.ontology.examples` | 6346 | `bafyreidh5si7kjfdw6m2g7zunsocwamyt5val7mat3ru26siqqfwx3rf5a` |
| `lang/specs/ontology-as-code.kotoba` | `kotoba.spec.ontology-as-code` | 52700 | `bafyreig7ua7s2v4lxagthzeveiyvr7gkhct4tqiyixgm2mw2c46jjujxp4` |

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
| **Generated Markdown (`.md`)** via `:kotoba/spec-markdown` | Human-readable design specifications & ADRs stamped with Ontology CID | Derived read-only projection; fail-closed CI drift checked |
| **EDN (`.edn`)** | Legacy migration input & compatibility export | Derived projection or migration input only |
| **JSON-LD 1.1 / RDF Turtle** | Semantic Web / SPARQL / SHACL interoperability view | Derived projection only; never execution IR |
| **Palantir OSDK / TypeScript (`.mts` / IR)** | Entity-centric developer & UI view with explicit loss declaration | Derived projection only (per [`ontology-placement-kotoba-mithril-inc-20261205.ja.md`](../ontology-placement-kotoba-mithril-inc-20261205.ja.md)) |
| **Static HTML / `llms.txt` / `.well-known`** | Public documentation and agent discovery on `kotoba-lang.org` | Deterministic projection from verified ontology roots |

### Relationship to Content-Addressed Incidence & Views

Kotoba's underlying relational substrate is immutable, content-addressed n-ary incidence ([`docs/lang/incidence.md`](./incidence.md)). Entity-centric OSDK views (`class`, binary `relation`, `action`) are first-class vocabulary forms in OaC so domain schemas, claims, and web/OSDK projections remain ergonomic, while every `relation` may carry explicit `:roles` mapping back to n-ary incidence and every `projection` MUST carry a `:loss-declaration` naming any distinctions collapsed by that view (for example, flattening n-ary roles or immutable DAG branches).

_Verified ontology references:_ `:kotoba/Resource`, `:kotoba/Artifact`, `:kotoba/ProjectionContract`, `:kotoba/SpecDocument`, `:kotoba/spec-markdown`, `:oac/pure-form-only`

---

## 2. Pure Kotoba S-Form Grammar & IPLD Data Model Mapping

Every canonical OaC file MUST be valid pure Kotoba S-form as pinned by [`lang/pure-form.ipldsch`](../../lang/pure-form.ipldsch) and [`lang/pure-form.edn`](../../lang/pure-form.edn).

### 2.1 Lexical Rules (L0 Purity)

- **Admitted tokens:** `( )`, `[ ]`, `{ }`, `#{ }`, UTF-8 `"string"`, signed 64-bit decimal integer, decimal float (encoded as exact 8-byte IEEE-754 big-endian under `f64`), `true`, `false`, `nil` (inside collections only; never bare top-level), symbols, keywords (`:name`, `:ns/name`), and `;` line comments.
- **Refused tokens (MUST fail closed at L0 with `:oac/non-pure-form-syntax`):** reader conditionals `#?` / `#?@`, anonymous function literals `#(...)`, discard reader macro `#_`, quote `'`, syntax-quote `` ` ``, unquote `~`, unquote-splicing `~@`, deref `@`, metadata `^`, character literals `\c`, regex literals `#"..."`, EDN tagged literals (`#inst`, `#uuid`, `#foo/bar` — any `#` NOT immediately followed by `{`), host interop syntax (`.method`, `Class.`, `new`, `..`), and ambient macros (`defmacro`).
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

_Verified ontology references:_ `:kotoba/Form`, `:kotoba/Module`, `:kotoba/Bool`, `:kotoba/I64`, `:kotoba/F64`, `:kotoba/String`, `:kotoba/Bytes`, `:kotoba/Keyword`, `:kotoba/Symbol`, `:oac/pure-form-only`

---

## 3. Core Vocabulary Specification (`kotoba/oac/v1`)

An OaC module is a single top-level `(ontology <module-symbol> <header-clauses>... <declarations>...)` form mirroring Kotoba's `(ns ...)` keyword-clause syntax from [`lang/pure-form.edn`](../../lang/pure-form.edn).

### 3.1 Closed Declaration Head Set

Only the following 20 declaration/value heads (15 core ontology heads + 5 specification/ADR heads from [`lang/ontology-as-code-docs.kotoba`](../../lang/ontology-as-code-docs.kotoba)) are admitted in `kotoba/oac/v1`. Any unrecognized declaration head (such as `defmacro`, `defn`, `.method`, `eval`, or arbitrary host calls) MUST be rejected with `:oac/unknown-declaration-head`:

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
| `(projection <kw> ...)` | Deterministic read-only view / web / OSDK / RDF / Markdown export | `:target`, `:source-classes`, `:deterministic`, `:loss-declaration`, `:meaning` |
| `(spec-document <kw> ...)` | Canonical design specification SSOT root projected via `:kotoba/spec-markdown` | `:title`, `:schema-version`, `:status`, `:authority`, `:target-path`, `:ontology-imports`, `:sections` |
| `(spec-section <kw> ...)` | Ordered normative section with verified ontology references and graph projections | `:order`, `:heading`, `:summary` |
| `(decision-record <kw> ...)` | Architectural Decision Record (ADR) governing claims and invariants | `:status`, `:context`, `:decision`, `:consequences` |
| `(non-goal <kw> ...)` | Explicit scope exclusion with rationale | `:statement`, `:rationale` |
| `(migration-phase <kw> ...)` | Verifiable incremental migration phase with exit gate | `:order`, `:title`, `:preconditions`, `:deliverables`, `:exit-gate` |

Value constructor form: `(cid <cid-kind-kw> "<cidv1-base32>")` — constructs a kind-tagged CID reference. Bare untyped CID strings in CID-typed slots MUST be rejected or checked against the slot's declared CID kind.

### 3.1.1 Extended Columnar/Vector Datatypes & Schema-Optimization Metadata (`KOTOBA-984`)

So that Kotoba (`kotoba/oac/v1`), Kotobase selective indexing (`ADR-kotoba-ipld-layout-and-schema-optimization.md` §2.3), and Yataverse `snapshot/v2` share a single declarative SSOT without altering `payload-v2` Definition CIDs, `lang/ontology-as-code.kotoba` defines two additional canonical datatypes (`:kotoba/Decimal128`, `:kotoba/Vector`, refused in `payload-v2` DefCID like `:kotoba/F32`) and five pure-data schema-optimization metadata properties (NEVER affecting `payload-v2` DefCID or minting authority):

| Datatype / Property | Shape / Allowed Values | Contract / Default Rule | Fail-Closed L1 Rejection Code |
| --- | --- | --- | --- |
| `:kotoba/Decimal128` | `:bytes` / Arrow `decimal128` / `xsd:decimal` | Exact 16-byte signed two's-complement unscaled little-endian integer with `:precision` (`1..38`) and `:scale`; refused in `payload-v2` DefCID | — |
| `:kotoba/Vector` | `:bytes` / Arrow `fixed_size_list<float32>` | Packed IEEE-754 little-endian `float32` vector with `:dimension` and `:similarity-metric` (`#{:cosine :dot :l2}`); refused in `payload-v2` DefCID | — |
| `:index-roles` (`:kotoba/index-roles`) | Non-empty set subset of `#{:eavt :avet :vaet :aevt}` | Defaults to `#{:eavt}` (selective indexing per `KOTOBA-984` ADR §2.3) | `:oac/invalid-index-role` |
| `:key-visibility` (`:kotoba/key-visibility`) | `:ordered-plaintext` / `:opaque-unordered` | `:opaque-unordered` enforces fail-closed range refusal (`:kotobase.storage/opaque-unordered-range-refused` per `ADR-2609060000`) and MUST NOT be paired with `:avet` in `:index-roles` | `:oac/invalid-key-visibility`, `:oac/opaque-unordered-avet-range-conflict` |
| `:storage-tier` (`:kotoba/storage-tier`) | `:inline-datom` / `:columnar-arrow` / `:external-fbl` | Routes large bytes, vectors, and analytics out of small-block Datom indexes | `:oac/invalid-storage-tier` |
| `:temporal-mode` (`:kotoba/temporal-mode`) | `:tx-only` / `:bitemporal` | Declares transaction-time only vs bitemporal history tracking | `:oac/invalid-temporal-mode` |
| `:loss-declaration` (`:kotoba/loss-declaration`) | Vector of explicit loss codes / descriptions | Required on every `(projection ...)` naming distinctions collapsed when projecting to OSDK binary links, Arrow tables, JSON-LD, Turtle, or Markdown | `:oac/invalid-module-header` |

### 3.2 Declared Classes (Projected from Ontology Graph)

The table below is projected directly from `(class ...)` declarations in `lang/ontology-as-code.kotoba` and `lang/ontology-as-code-docs.kotoba`:

| Class | Extends | Implements | Identity Kind | Meaning |
| --- | --- | --- | --- | --- |
| `:kotoba/Resource` | — | — | `:kotoba/Iri` | Top resource class in the Kotoba ontology hierarchy (KOTOBA-985 AC3 root class). |
| `:kotoba/Artifact` | `:kotoba/Resource` | `:kotoba/ContentAddressed` | `:cid/source-form` | Content-addressed software, specification, or evidence artifact (superclass of ProgramVersion). |
| `:kotoba/Form` | `:kotoba/Artifact` | `:kotoba/ContentAddressed` | `:cid/source-form` | An IPLD node conforming to Form in lang/pure-form.ipldsch. Shape validity is not checked Kotoba. |
| `:kotoba/Module` | `:kotoba/Form` | `:kotoba/ContentAddressed` | `:cid/source-form` | A pure-form Module list: ns or ontology header plus exported declarations. |
| `:kotoba/ProgramVersion` | `:kotoba/Artifact` | `:kotoba/VersionedEntity` | `:cid/definition-v2` | Checked typed KIR definition projected for search and review. Identified strictly by payload-v2 DefCID. |
| `:kotoba/EvidenceLocator` | `:kotoba/Resource` | — | `:cid/evidence` | Immutable pointer combining an evidence block CID with an intra-block IPLD path. |
| `:kotoba/Review` | `:kotoba/Artifact` | `:kotoba/ContentAddressed` | `:cid/evidence` | Review or approval artifact with explicit review-scope CID so scope cannot silently widen. |
| `:kotoba/RuleSet` | `:kotoba/Artifact` | `:kotoba/ContentAddressed` | `:cid/rule-set` | Finite, versioned set of deterministic inference rules stored as IPLD data. |
| `:kotoba/Fact` | `:kotoba/Resource` | — | `:cid/data-root` | Reified statement separating :asserted projection facts from :derived rule outputs and :retracted facts. |
| `:kotoba/Derivation` | `:kotoba/Artifact` | `:kotoba/ContentAddressed` | `:cid/derivation` | Re-verifiable proof that a conclusion follows from premises under caller-pinned dataRootCid and ruleSetCid. |
| `:kotoba/InferenceStep` | `:kotoba/Resource` | — | `:kotoba/String` | Single rule application step inside a Derivation. |
| `:kotoba/SafetyClaim` | `:kotoba/Resource` | `:kotoba/BoundedClaim` | `:kotoba/Keyword` | Bounded safety claim (T1-T8 family) requiring explicit TCB, negative evidence, and residual risk. |
| `:kotoba/ProductDefault` | `:kotoba/Resource` | `:kotoba/BoundedClaim` | `:kotoba/Keyword` | Public product capability or boundary claim governed by explicit qualification state and no-absolute-claims rules. |
| `:kotoba/Capability` | `:kotoba/Resource` | — | `:kotoba/Keyword` | Typed capability contract separating static effect, intent, delegated grant, post-intersection capability, and receipt. |
| `:kotoba/ActionContract` | `:kotoba/Resource` | `:kotoba/IncidenceBacked` | `:kotoba/Keyword` | Kinetic transition contract. Declares effect bounds and required capabilities; never mints authority. |
| `:kotoba/ProjectionContract` | `:kotoba/Resource` | — | `:kotoba/Keyword` | Deterministic read-only view or web/OSDK/RDF export declaring any distinctions lost by projection. |
| `:kotoba/SpecDocument` | `:kotoba/Artifact` | `:kotoba/VersionedEntity` | `:cid/ontology` | Canonical Kotoba S-form SSOT for a design specification projected deterministically into a read-only Markdown document. |
| `:kotoba/SpecSection` | `:kotoba/Resource` | — | `:kotoba/Keyword` | Ordered normative section inside a SpecDocument whose ontology references and projected tables/examples are verified against imported .kotoba modules. |
| `:kotoba/DecisionRecord` | `:kotoba/Artifact` | `:kotoba/VersionedEntity` | `:kotoba/Keyword` | Architectural Decision Record (ADR) authored in pure Kotoba S-form with explicit context, decision, consequences, optional supersession lineage, and verified references to governed claims and invariants. |
| `:kotoba/NonGoal` | `:kotoba/Resource` | — | `:kotoba/Keyword` | Explicit scope exclusion stating what a specification intentionally does not attempt or guarantee, paired with rationale. |
| `:kotoba/MigrationPhase` | `:kotoba/Resource` | — | `:kotoba/Keyword` | Verifiable incremental migration phase with explicit preconditions, deliverables, and fail-closed exit gate. |

### 3.3 Declared Relations (Projected from Ontology Graph)

The table below is projected directly from `(relation ...)` declarations in `lang/ontology-as-code.kotoba` and `lang/ontology-as-code-docs.kotoba`:

| Relation | Domain | Range | Cardinality | Inverse | Meaning |
| --- | --- | --- | --- | --- | --- |
| `:kotoba/depends-on` | `:kotoba/ProgramVersion` | `:kotoba/ProgramVersion` | `:many-to-many` | `:kotoba/depended-on-by` | Resolved dependency edge between projected ProgramVersions derived from sealed payload-v2 dependencies. |
| `:kotoba/has-review` | `:kotoba/ProgramVersion` | `:kotoba/Review` | `:one-to-many` | `:kotoba/reviews-version` | Links a ProgramVersion to an immutable Review artifact scoped to its exact DefCID. |
| `:kotoba/superseded-by` | `:kotoba/ProgramVersion` | `:kotoba/ProgramVersion` | `:many-to-one` | `:kotoba/supersedes` | Non-destructive version lineage edge; earlier versions remain intact and rebuildable. |
| `:kotoba/derived-by` | `:kotoba/Fact` | `:kotoba/Derivation` | `:many-to-one` | `:kotoba/concludes-fact` | Links a :derived Fact to the re-verifiable Derivation record that produced it. |
| `:kotoba/has-evidence` | `:kotoba/BoundedClaim` | `:kotoba/EvidenceLocator` | `:one-to-many` | `:kotoba/evidences-claim` | Attaches immutable evidence locators (CID + IPLD path) to a safety or product claim. |
| `:kotoba/requires-capability` | `:kotoba/ActionContract` | `:kotoba/Capability` | `:many-to-many` | `:kotoba/required-by-action` | Declares capability kinds that must pass five-way host grant intersection before action execution. |
| `:kotoba/governed-by-claim` | `:kotoba/Capability` | `:kotoba/SafetyClaim` | `:many-to-many` | `:kotoba/governs-capability` | Connects a capability contract to the bounded safety claims (e.g., T2/T3/T8) that constrain it. |
| `:kotoba/has-section` | `:kotoba/SpecDocument` | `:kotoba/SpecSection` | `:one-to-many` | `:kotoba/section-of` | Ordered composition edge from a SpecDocument to its SpecSections. |
| `:kotoba/has-decision-record` | `:kotoba/SpecDocument` | `:kotoba/DecisionRecord` | `:one-to-many` | `:kotoba/decision-record-of` | Links a SpecDocument to the Architectural Decision Records governing its design. |
| `:kotoba/has-non-goal` | `:kotoba/SpecDocument` | `:kotoba/NonGoal` | `:one-to-many` | `:kotoba/non-goal-of` | Links a SpecDocument to its explicit NonGoal exclusions. |
| `:kotoba/has-migration-phase` | `:kotoba/SpecDocument` | `:kotoba/MigrationPhase` | `:one-to-many` | `:kotoba/migration-phase-of` | Links a SpecDocument to its ordered MigrationPhases. |
| `:kotoba/section-references` | `:kotoba/SpecSection` | `:kotoba/Resource` | `:many-to-many` | `:kotoba/referenced-by-section` | Verified cross-reference from a SpecSection to a declared class, relation, invariant, action, projection, datatype, or claim in imported ontologies. |
| `:kotoba/decision-governs-claim` | `:kotoba/DecisionRecord` | `:kotoba/BoundedClaim` | `:many-to-many` | `:kotoba/claim-governed-by-decision` | Links an Architectural Decision Record to bounded claims governed by the decision. |
| `:kotoba/decision-superseded-by` | `:kotoba/DecisionRecord` | `:kotoba/DecisionRecord` | `:many-to-one` | `:kotoba/decision-supersedes` | Non-destructive ADR supersession edge. |

### 3.4 Normative S-Form Examples (Projected from `lang/ontology-as-code-examples.kotoba`)

Full validated examples live in [`lang/ontology-as-code-examples.kotoba`](../../lang/ontology-as-code-examples.kotoba). Excerpt projected verbatim from the canonical S-form source:

```clojure
(claim :t3-confinement
  (:kind :safety-claim)
  (:qualification :default)
  (:statement "An ungranted capability is absent or unbound and cannot reach a provider or native handler.")
  (:owner "kotoba-lang/kotoba-lang")
  (:tcb ["policy intersection"
         "compiler import emission"
         "tender import binding"
         "host guard"])
  (:evidence
    [(evidence-locator
       (:cid (cid :cid/evidence "bafyreidurzpnqfjdxzxnzeipdebipkmkushheiu7t5mm24sba6xu6b7cwy"))
       (:path ["statement"])
       (:media-type "application/vnd.ipld.dag-cbor"))])
  (:negative-evidence
    [(evidence-locator
       (:cid (cid :cid/evidence "bafyreidurzpnqfjdxzxnzeipdebipkmkushheiu7t5mm24sba6xu6b7cwy"))
       (:path ["negative" 0])
       (:source-ref "lang/capability-conformance/negative/empty_intersection.edn"))
     (evidence-locator
       (:cid (cid :cid/evidence "bafyreia76uwfogzejxgput6u2ikgbuaes5s2ebjobighgkubnvozhgtghy"))
       (:path ["negative" 0])
       (:source-ref "lang/capability-conformance/negative/host_dispatch_expired.edn"))])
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
  (:meaning "Appends a new immutable ontology claim revision root. :validate-only performs pure L0/L1/L2 checks without committing; :validate-and-execute requires host capability intersection and emits a mandatory causal receipt."))
```

_Verified ontology references:_ `:kotoba/Resource`, `:kotoba/Artifact`, `:kotoba/ProgramVersion`, `:kotoba/Review`, `:kotoba/SafetyClaim`, `:kotoba/ProductDefault`, `:kotoba/Capability`, `:kotoba/ActionContract`, `:kotoba/ProjectionContract`, `:kotoba/SpecDocument`, `:kotoba/SpecSection`, `:kotoba/DecisionRecord`, `:kotoba/NonGoal`, `:kotoba/MigrationPhase`, `:kotoba/depends-on`, `:kotoba/has-review`, `:kotoba/has-section`, `:kotoba/has-decision-record`, `:oac/closed-declaration-heads`, `:kotoba/Decimal128`, `:kotoba/Vector`, `:kotoba/index-roles`, `:kotoba/key-visibility`, `:kotoba/storage-tier`, `:kotoba/temporal-mode`, `:kotoba/loss-declaration`, `:oac/valid-index-roles`, `:oac/valid-key-visibility`, `:oac/opaque-unordered-forbids-avet-range`, `:oac/valid-storage-tier`, `:oac/valid-temporal-mode`, `:t3-confinement`, `:action/admit-claim-revision`

---

## 4. Strict Identity Separation (Zero `payload-v2` Breaking Changes)

Kotoba enforces strict domain separation across content identifiers. One identity kind occupies one typed field; substituting any CID kind for another MUST fail closed with `:oac/cid-kind-conflation`.

### 4.1 Disjoint CID Datatypes (Projected from `lang/ontology-as-code.kotoba`)

Every typed CID datatype below is projected directly from `(datatype :cid/* ...)` in `lang/ontology-as-code.kotoba`:

| CID Datatype | Codec | Hash | Disjoint From | Meaning |
| --- | --- | --- | --- | --- |
| `:cid/source-form` | `:dag-cbor` | `:sha2-256` | `:cid/admission`, `:cid/data-root`, `:cid/definition-v2`, `:cid/derivation`, `:cid/evidence`, `:cid/ontology`, `:cid/rule-set`, `:cid/value` | CIDv1 of an IPLD block conforming to lang/pure-form.ipldsch. Addresses source shape only; never checked meaning or authority. |
| `:cid/ontology` | `:dag-cbor` | `:sha2-256` | `:cid/admission`, `:cid/data-root`, `:cid/definition-v2`, `:cid/derivation`, `:cid/evidence`, `:cid/rule-set`, `:cid/value` | CIDv1 of a canonical closed Kotoba S-form ontology module block. Addresses schema data only; never grants authority. |
| `:cid/definition-v2` | `:dag-cbor` | `:sha2-256` | `:cid/admission`, `:cid/data-root`, `:cid/derivation`, `:cid/evidence`, `:cid/ontology`, `:cid/rule-set`, `:cid/source-form`, `:cid/value` | Sealed payload-v2 Definition CID over checked typed KIR per lang/code-identity.edn. Never substituted by a source form CID. |
| `:cid/admission` | `:dag-cbor` | `:sha2-256` | `:cid/data-root`, `:cid/definition-v2`, `:cid/derivation`, `:cid/evidence`, `:cid/ontology`, `:cid/rule-set`, `:cid/source-form`, `:cid/value` | Admission CID binding definition-cid, typed-interface, effect-row, allowed-effects, fuel, and max-depth per lang/typed-eval.edn. |
| `:cid/value` | `:dag-cbor` | `:sha2-256` | `:cid/admission`, `:cid/data-root`, `:cid/definition-v2`, `:cid/derivation`, `:cid/evidence`, `:cid/ontology`, `:cid/rule-set`, `:cid/source-form` | Value CID of a canonical evaluated result value per lang/typed-eval.edn. After-the-fact evidence only. |
| `:cid/evidence` | `:dag-cbor` | `:sha2-256` | `:cid/admission`, `:cid/data-root`, `:cid/definition-v2`, `:cid/derivation`, `:cid/ontology`, `:cid/rule-set`, `:cid/source-form`, `:cid/value` | CIDv1 of an immutable evidence or review artifact block. Must be paired with an IPLD path to locate a statement. |
| `:cid/rule-set` | `:dag-cbor` | `:sha2-256` | `:cid/admission`, `:cid/data-root`, `:cid/definition-v2`, `:cid/derivation`, `:cid/evidence`, `:cid/ontology`, `:cid/source-form`, `:cid/value` | CIDv1 of a finite versioned derivation RuleSet block. |
| `:cid/data-root` | `:dag-cbor` | `:sha2-256` | `:cid/admission`, `:cid/definition-v2`, `:cid/derivation`, `:cid/evidence`, `:cid/ontology`, `:cid/rule-set`, `:cid/source-form`, `:cid/value` | CIDv1 of a deterministic projection or fact-block root. History advances by new roots, never in-place mutation. |
| `:cid/derivation` | `:dag-cbor` | `:sha2-256` | `:cid/admission`, `:cid/data-root`, `:cid/definition-v2`, `:cid/evidence`, `:cid/ontology`, `:cid/rule-set`, `:cid/source-form`, `:cid/value` | CIDv1 of a re-verifiable Derivation record (kotoba/derivation/v1). Proves rule application only, never authority. |

### 4.2 Non-Breaking Guarantee & IRI Projection Rule

**Non-breaking guarantee:** `payload-v2` Definition CID calculation in [`lang/code-identity.edn`](../../lang/code-identity.edn) and all frozen vectors in `lang/code-identity-vectors.edn` are **completely untouched** by `kotoba/oac/v1`. Human aliases (`:kotoba/display-name`) are metadata only and MUST never be used as entity identity or query join keys.

Keywords in the `kotoba` namespace project to `<https://kotoba-lang.org/ns/kotoba#<local-name>>`. Stable entity IRIs for content-addressed instances are derived from their immutable CID (e.g. `https://kotoba-lang.org/ns/kotoba#def/<definition-cid>`), so renaming `:display-name` never moves entity identity. Raw CIDs are IPLD Links (`tag 42`) at IPLD boundaries and typed `(cid <kind> "...")` forms in S-form source; they are never bare RDF IRIs.

_Verified ontology references:_ `:cid/source-form`, `:cid/ontology`, `:cid/definition-v2`, `:cid/admission`, `:cid/value`, `:cid/evidence`, `:cid/rule-set`, `:cid/data-root`, `:cid/derivation`, `:oac/cid-kind-separation`, `:oac/names-are-metadata-only`

---

## 5. Security, Claims & Authority Boundary (`Data ≠ Authority`)

Ontology declarations, content addresses, and derivation proofs are inert data. Authority originates exclusively from explicit five-way host capability grant intersection.

1. **Ontology data never mints authority.** Declaring a `class`, `relation`, `claim`, `instance`, `action`, `ruleset`, `spec-document`, or `decision-record` — or possessing its CID, IRI, or Derivation proof — confers **zero** execution, filesystem, network, storage, secret, or ledger authority.
2. **Action execution contract.** Every `(action ...)` declaration obeys [`lang/capability-semantics.edn`](../../lang/capability-semantics.edn): `:effect-row` declares named semantic effect keywords only (raw numeric wire IDs are refused); any non-empty `:effect-row` MUST declare a non-empty `:capabilities` set (`:oac/action-missing-capability`); `:modes` MUST include `:validate-only` whenever `:validate-and-execute` is declared; `:authority-source` MUST be `:host-grant-intersection` for effectful actions (`:pure-no-authority` only when both `:effect-row` and `:capabilities` are empty, failing closed with `:oac/authority-mint-from-cid` otherwise); `:receipt-required` MUST be `true` for every effectful action; effective authority at call time is always `statically-possible ∩ requested ∩ delegated-grant ∩ local-policy ∩ runtime-available` with production wildcards forbidden.
3. **Bounded Claims & Forbidden Absolutes.** Every `(claim ...)` MUST carry a declared `:qualification` state, non-empty `:tcb`, non-empty `:residual-risk`, and required evidence locators (`:oac/claim-missing-tcb`, `:oac/claim-missing-residual-risk`, `:oac/invalid-evidence-locator`). Any claim asserting a registered `(forbidden-claim ...)` keyword or matching a banned absolute pattern MUST fail closed with `:oac/forbidden-absolute-claim`. Claims whose qualification state has `(:present-tense-allowed false)` MUST carry explicit qualification badges and limits.

### 5.1 Qualification States (Projected from `lang/ontology-as-code.kotoba`)

Declared maturity states controlling present-tense claim publication:

| Qualification State | Present Tense Allowed | Requires Boundary | Meaning |
| --- | --- | --- | --- |
| `:default` | `true` | `true` | The boundary is active by default without an opt-in compatibility mode. |
| `:accepted` | `true` | `true` | Specification or ontology contract accepted and enforced by fail-closed conformance and CI drift gates (KOTOBA-238 / KOTOBA-985). |
| `:ready-bounded` | `true` | `true` | A bounded path is implemented and named; unsupported surfaces fail closed. |
| `:implemented-partial` | `true` | `true` | Usable on at least one qualified backend/path with recorded semantic or parity limits. |
| `:direction-measured` | `false` | `true` | Measured snapshots exist under named limits; universal present-tense claims or ranks stay withheld. |
| `:direction` | `false` | `true` | Engineering target with published gates, not an active present-tense guarantee. |
| `:proposed` | `false` | `true` | Specification or design record not yet adopted as a required implementation gate. |
| `:deprecated` | `false` | `true` | Scheduled for retirement; retained only during an explicit migration window. |
| `:blocked` | `false` | `true` | Cannot advance until a named precondition, owner decision, or missing capability closes. |

### 5.2 Forbidden Absolute Claims Registry (Projected from `lang/ontology-as-code.kotoba`)

Fail-closed banned absolute claim patterns enforced at L1:

| Forbidden Claim | Refused Patterns | Reason |
| --- | --- | --- |
| `:unlimited-physical-storage` | `"unlimited physical storage"`, `"infinite disk"`, `"infinite storage"` | Physical capacity, tenancy, retention, cost, and budgets remain explicit. |
| `:zero-copies-everywhere` | `"zero copies everywhere"`, `"zero-copy everywhere"`, `"no copies anywhere"` | Network ingress, decompression, GPU upload, and persistent updates remain named copy boundaries. |
| `:universal-speed-rank` | `"fastest language"`, `"universal speed rank"`, `"always faster than c"` | Performance observations are snapshot- and workload-scoped; quiet-host gates govern rankings. |
| `:agi-achieved` | `"agi achieved"`, `"superintelligence solved"` | Architecture provides explicit authority boundaries; it does not claim AGI exists. |
| `:unhackable` | `"unhackable"`, `"100% secure"`, `"completely immune"`, `"zero tcb"` | Compiler, runtime, provider, key-custody, and OS remain explicit TCB with residual risk. |
| `:cid-grants-authority` | `"cid grants authority"`, `"hash authorizes execution"`, `"content address is permission"` | Data != Authority: a CID proves content integrity only and never authorizes execution or access. |

_Verified ontology references:_ `:kotoba/ActionContract`, `:kotoba/Capability`, `:kotoba/SafetyClaim`, `:kotoba/ProductDefault`, `:oac/cid-is-not-authority`, `:oac/action-requires-capabilities`, `:oac/claim-requires-tcb`, `:oac/claim-requires-residual-risk`, `:oac/claim-forbids-absolutes`, `:oac/evidence-locator-complete`, `:kotoba/requires-capability`, `:kotoba/governed-by-claim`

---

## 6. Four-Layer Verification & Deterministic Re-Verification

OaC extends the four verification layers from [`docs/lang/form-ontology-and-derivation.md`](./form-ontology-and-derivation.md) across schema modules, specification SSOTs, and instance/derivation graphs:

| Layer | Name | What It Verifies | Guarantee | Explicitly Does NOT Prove |
| --- | --- | --- | --- | --- |
| **L0** | **Form Shape & Byte/CID Integrity** | Pure-form lexical purity (`:oac/non-pure-form-syntax`), `lang/pure-form.ipldsch` node union shape, strict DAG-CBOR canonical round-trip, `sha2-256` CIDv1 match | Bytes match addressed CID; source is valid pure Kotoba S-form | Checked Kotoba KIR, DefCID, schema consistency, authority |
| **L1** | **Schema, CID-Kind & Cross-Module Integrity** | Closed OaC declaration heads, CID-kind disjointness, cross-module symbol/keyword resolution (`:extends`, `:implements`, `:domain`, `:range`, `:qualification`, `:capabilities`, `:references`, `:governed-claims`, `:governed-invariants`), claim/ADR/spec completeness, evidence locators, Action `Data != Authority` invariants | Ontology module, spec SSOT, and closed imports are structurally sound, type-safe across CID kinds, and fail-closed on authority/claim/ADR violations | Runtime truth of claims, host grant existence, rule soundness |
| **L2** | **Deterministic Projection & Derivation Re-Verification** | Deterministic fact-set rebuild from `(dataRootCid, mapping-version, vocabulary-version)`, non-destructive revocation (`previousRoot`), DefCID-keyed order-independent queries (AC1/AC2), `kotoba/derivation/v1` re-verification against caller-pinned inputs (AC3), and `:kotoba/spec-markdown` byte-identical generated doc drift check (`:oac/generated-doc-drift`) | Identical inputs yield identical facts/projections/docs; derivations follow from pinned premises and rules; zero hand-edit drift | Rule soundness, source program correctness, reviewer authorization |
| **L3** | **Optional Program Proof Targets (Deferred)** | Future binding of the same `:cid/definition-v2` to typed KIR semantics and Lean 4 SIR/machine-code proofs (`KOTOBA-963..965`) | Deferred; only CID slot alignment is pinned here | KIR/SIR/target equivalence (not claimed) |

### 6.1 Fail-Closed Invariant Registry & Rejection Codes (Projected from Ontology Graph)

Checkers evaluate L0 before L1, and L1 before L2, returning structured rejection codes projected directly from `(invariant ...)` declarations in `lang/ontology-as-code.kotoba` and `lang/ontology-as-code-docs.kotoba`:

| Invariant | Layer | Rejection Code | Normative Rule |
| --- | --- | --- | --- |
| `:oac/pure-form-only` | `:L0` | `:oac/non-pure-form-syntax` | Canonical ontology source MUST conform strictly to lang/pure-form.ipldsch and lang/pure-form.edn; reader macros, EDN tags, quotes, and host interop are rejected. |
| `:oac/closed-declaration-heads` | `:L1` | `:oac/unknown-declaration-head` | Every top-level form inside (ontology ...) MUST begin with a head from the closed OaC declaration vocabulary. |
| `:oac/cid-kind-separation` | `:L1` | `:oac/cid-kind-conflation` | A CID of one kind (e.g. :cid/source-form) MUST be rejected wherever another kind (e.g. :cid/definition-v2) is required. |
| `:oac/referential-integrity` | `:L1` | `:oac/dangling-reference` | Every class supertype, interface, property domain/range, relation domain/range, qualification state, and capability reference MUST resolve within the module or its explicit imports. |
| `:oac/claim-requires-tcb` | `:L1` | `:oac/claim-missing-tcb` | Every SafetyClaim and ProductDefault MUST declare a non-empty :tcb list. |
| `:oac/claim-requires-residual-risk` | `:L1` | `:oac/claim-missing-residual-risk` | Every SafetyClaim and ProductDefault MUST declare a non-empty :residual-risk list. |
| `:oac/claim-forbids-absolutes` | `:L1` | `:oac/forbidden-absolute-claim` | No claim statement or forbidden-claim tag may assert any member of the forbidden-claim registry. |
| `:oac/evidence-locator-complete` | `:L1` | `:oac/invalid-evidence-locator` | Every evidence-locator MUST carry a valid typed CID and an explicit IPLD path vector (empty [] only for whole-block root). |
| `:oac/cid-is-not-authority` | `:L1` | `:oac/authority-mint-from-cid` | An ActionContract MUST NOT derive authority from CID possession, IRI naming, or ontology membership; effectful actions require :authority-source :host-grant-intersection and :receipt-required true. |
| `:oac/action-requires-capabilities` | `:L1` | `:oac/action-missing-capability` | An ActionContract with a non-empty :effect-row MUST declare a non-empty :capabilities set and MUST support :validate-only dry-run alongside :validate-and-execute. |
| `:oac/valid-index-roles` | `:L1` | `:oac/invalid-index-role` | When declared on a property, :index-roles MUST be a non-empty set drawn strictly from #{:eavt :avet :vaet :aevt} (default #{:eavt}). |
| `:oac/valid-key-visibility` | `:L1` | `:oac/invalid-key-visibility` | When declared on a property, :key-visibility MUST be either :ordered-plaintext or :opaque-unordered. |
| `:oac/opaque-unordered-forbids-avet-range` | `:L1` | `:oac/opaque-unordered-avet-range-conflict` | A property declaring :key-visibility :opaque-unordered MUST NOT declare ordered :avet in :index-roles (fail-closed per ADR-2609060000). |
| `:oac/valid-storage-tier` | `:L1` | `:oac/invalid-storage-tier` | When declared on a property or class, :storage-tier MUST be one of :inline-datom, :columnar-arrow, or :external-fbl. |
| `:oac/valid-temporal-mode` | `:L1` | `:oac/invalid-temporal-mode` | When declared on a property or class, :temporal-mode MUST be either :tx-only or :bitemporal. |
| `:oac/names-are-metadata-only` | `:L2` | `:oac/name-used-as-identity` | Queries and joins over content-addressed entities MUST key on typed CID, never on :display-name. |
| `:oac/derivation-pinned-inputs` | `:L2` | `:oac/derivation-unpinned-inputs` | Derivation re-verification MUST compare dataRootCid and ruleSetCid against caller-pinned expectations and verify that submitted steps reach the conclusion. |
| `:oac/spec-references-resolve` | `:L1` | `:oac/dangling-reference` | Every ontology ID referenced in a spec-document, spec-section, or decision-record (classes, relations, invariants, actions, projections, claims, sections, non-goals, migration-phases, or superseded-by ADRs) MUST resolve within the module or its explicit imports. |
| `:oac/decision-record-complete` | `:L1` | `:oac/invalid-decision-record` | Every decision-record MUST declare a valid :status (#{:proposed :accepted :superseded :deprecated :rejected}), non-empty :context string, non-empty :decision string, and non-empty :consequences string vector. |
| `:oac/spec-document-complete` | `:L1` | `:oac/invalid-spec-document` | Every spec-document MUST declare non-empty :title, :schema-version, valid :status, :authority, :target-path, :ontology-imports vector, and non-empty :sections vector. |
| `:oac/non-goal-complete` | `:L1` | `:oac/invalid-non-goal` | Every non-goal MUST declare non-empty :statement and :rationale strings. |
| `:oac/migration-phase-complete` | `:L1` | `:oac/invalid-migration-phase` | Every migration-phase MUST declare integer :order, non-empty :title, non-empty :preconditions and :deliverables vectors, and non-empty :exit-gate string. |
| `:oac/valid-adr-key` | `:L1` | `:oac/invalid-adr-key` | When declared on a spec-document or decision-record, :adr-key MUST be a canonical repo:path key (<owner>/<repo>:<path>) per KOTOBA-238 with zero whitespace. |
| `:oac/generated-doc-no-drift` | `:L2` | `:oac/generated-doc-drift` | Every Markdown target generated under :kotoba/spec-markdown MUST match the deterministic in-memory projection byte-for-byte, including the exact source Ontology DAG-CBOR CID banner and DO NOT EDIT BY HAND guard. |

_Verified ontology references:_ `:oac/pure-form-only`, `:oac/closed-declaration-heads`, `:oac/cid-kind-separation`, `:oac/referential-integrity`, `:oac/spec-references-resolve`, `:oac/decision-record-complete`, `:oac/spec-document-complete`, `:oac/generated-doc-no-drift`, `:oac/derivation-pinned-inputs`, `:kotoba/core-derivation-v1`

---

## 7. Web & Agent Publication / Dereferenceability Contract (`https://kotoba-lang.org/`)

To make `kotoba-lang.org` a genuinely dereferenceable Ontology-as-Code authority and eliminate 404 namespace URLs and hardcoded site renderers, publication targets satisfy the following accepted contract (`kotoba/oac/v1`, `:status :accepted`).

### 7.1 Declared Normative Projections (Projected from Ontology Graph)

Every normative projection contract below — including its route, media type, and explicit `:loss-declaration` — is projected directly from `(projection ...)` declarations in `lang/ontology-as-code.kotoba` and `lang/ontology-as-code-docs.kotoba`:

| Projection | Target | Route | Media Type | Loss Declaration |
| --- | --- | --- | --- | --- |
| `:kotoba/web-ns-sform` | `:s-form` | `/ns/kotoba` | `application/vnd.kotoba.form` | Lossless (`[]`) |
| `:kotoba/web-ns-jsonld` | `:json-ld` | `/ns/kotoba.jsonld` | `application/ld+json` | Pure-form keyword/symbol distinction flattened to JSON-LD @id strings; Signed i64 values beyond 2^53-1 serialized as typed decimal strings |
| `:kotoba/web-ns-turtle` | `:turtle` | `/ns/kotoba.ttl` | `text/turtle` | Action effect-row and capability intersection semantics stay outside RDF/OWL |
| `:kotoba/well-known-manifest` | `:well-known` | `/.well-known/kotoba-ontology.json` | `application/json` | Discovery index only; canonical definitions live at the linked S-form CIDs |
| `:kotoba/site-home-claims` | `:site-html` | `/#evidence` | `text/html` | HTML presentation omits full IPLD evidence paths; links to /ns/kotoba preserve full locator |
| `:kotoba/osdk-ts-view` | `:osdk-ts` | `/ns/kotoba.osdk.json` | `application/json` | N-ary incidence role symmetry flattened to directed binary LinkTypes; Immutable parent DAG branches collapsed to single-head ObjectType view; CID integrity and host capability grant intersection remain outside TypeScript client types |
| `:kotoba/spec-markdown` | `:spec-markdown` | `docs/lang/*.md` | `text/markdown` | Markdown prose projection omits DAG-CBOR wire framing and IPLD tag-42 link structure; the canonical .kotoba S-form file and its :cid/ontology remain SSOT; Human-readable Markdown tables flatten nested S-form keyword clauses into display strings |

### 7.2 Dereferenceable Endpoints & Content Negotiation

| Route | Content-Type / Negotiation | Role |
| --- | --- | --- |
| `https://kotoba-lang.org/ns/kotoba` | `Accept: application/vnd.kotoba.form` (default machine form) -> canonical `.kotoba` S-form; `Accept: application/ld+json` -> JSON-LD 1.1; `Accept: text/turtle` -> Turtle; `Accept: text/html` -> human-readable reference | Primary dereferenceable vocabulary IRI base |
| `https://kotoba-lang.org/ns/kotoba.kotoba` | `application/vnd.kotoba.form; charset=utf-8` | Direct canonical S-form download (exact bytes hashing to published Ontology CID) |
| `https://kotoba-lang.org/ns/kotoba/claims.kotoba` | `application/vnd.kotoba.form; charset=utf-8` | Canonical pure Kotoba S-form Safety Claims & Product Defaults SSOT directly consumed by site producers |
| `https://kotoba-lang.org/ns/kotoba.jsonld` | `application/ld+json; charset=utf-8` | Derived JSON-LD 1.1 context and vocabulary graph |
| `https://kotoba-lang.org/ns/kotoba.ttl` | `text/turtle; charset=utf-8` | Derived RDF/Turtle vocabulary graph |
| `https://kotoba-lang.org/ns/kotoba.osdk.json` | `application/json; charset=utf-8` | Derived Palantir OSDK metadata projection with explicit loss declaration |
| `https://kotoba-lang.org/.well-known/kotoba-ontology.json` | `application/json; charset=utf-8` | Discovery manifest listing `schemaVersion`, `iriBase`, `ontologyCid`, `claimsOntologyCid`, `representations`, and `conformanceManifest` |
| `https://kotoba-lang.org/ipfs/<cid>` | `application/vnd.ipld.dag-cbor` / `application/octet-stream` | Content-addressed block retrieval (already live for package registry blocks) |

### 7.3 Eliminating Hardcoded SHA/Count/Slice Rendering in `site/native/*.kotoba`

Previously, native site modules such as [`site/native/home_claims.kotoba`](../../site/native/home_claims.kotoba) verified a single hardcoded SHA-256 of `lang/safety-claims.edn`, asserted `(= count 8)`, sliced `:kotoba.lang.safety-claims/as-of ` by string index, and hardcoded a `cond` table mapping `:t1-memory`..`:t8-host-resource-scope`. Under `kotoba/oac/v1`, site claims and product-defaults producers (`site/native/home_claims.kotoba` and `site/native/home_section.kotoba`) now project directly from canonical pure Kotoba S-form [`lang/claims.kotoba`](../../lang/claims.kotoba) via **schema-driven projection** (`:kotoba/site-home-claims`), while legacy `lang/safety-claims.edn` and `lang/product-defaults.edn` are retained untouched as compatibility exports verified for zero semantic drift:

1. The native site build stages `lang/claims.kotoba` directly (omitting legacy `lang/safety-claims.edn` and `lang/product-defaults.edn` from native build inputs) and validates L0 pure-form syntax and L1 bounded-claim invariants fail-closed with zero hardcoded authority SHA-256 pinning (harmless trailing comments/whitespace remain invariant).
2. Safety claim cards (`:safety-claim`) and product default cards (`:product-claim`) across all 17 locales are projected deterministically from typed `(claim ...)` and `(evidence-locator ...)` S-forms — with **zero** hardcoded item counts, **zero** `string-index-of` key slicing, and **zero** per-claim `cond` label tables.
3. Every rendered claim card links to its dereferenceable `/ns/kotoba/#claim/<id>` or `/ns/kotoba/#product-default/<id>` anchor, and both homepage sections link directly to `/ns/kotoba/claims.kotoba`, keeping `:qualification`, `:tcb`, `:residual-risk`, and evidence CID locators bound to the ontology graph.
4. No authority link emitted on `kotoba-lang.org` may resolve to HTTP 404; `verify_site.py` and `check_ontology.py` verify every published `/ns/kotoba*`, `/ns/kotoba/claims.kotoba`, `/ns/kotoba/#...`, and `/.well-known/kotoba-ontology.json` route and anchor as part of site qualification.

_Verified ontology references:_ `:kotoba/web-ns-sform`, `:kotoba/web-ns-jsonld`, `:kotoba/web-ns-turtle`, `:kotoba/well-known-manifest`, `:kotoba/site-home-claims`, `:kotoba/osdk-ts-view`, `:kotoba/spec-markdown`

_(Per repository policy in `AGENTS.md`, site deploys remain strictly owner-initiated; this specification defines the target publication contract without altering current deployed site hashes.)_

---

## 8. Incremental Zero-Breakage Migration Plan from `lang/*.edn`

Existing `lang/*.edn` authorities and their hardcoded site SHA-256 pins MUST NOT break during migration. Migration proceeds in five verifiable phases projected directly from `(migration-phase ...)` declarations:

| Phase | Target Authorities | Preconditions | Deliverables | Exit Gate |
| --- | --- | --- | --- | --- |
| **Phase 0 (Core Spec & Generated Docs SSOT (This Spec))** | `lang/ontology-as-code.kotoba`, `lang/ontology-as-code-docs.kotoba`, `lang/specs/ontology-as-code.kotoba`, `lang/ontology-as-code-examples.kotoba`, `lang/ontology-as-code-conformance/` | lang/pure-form.ipldsch and lang/code-identity.edn pinned | Establish canonical S-form vocabulary, docs/ADR vocabulary, generated normative spec SSOT, positive/negative fixtures, Babashka projector/checker, and native Amu validators (native-typed CI); Zero changes to existing lang/*.edn files or payload-v2 | `bb scripts/project-ontology-docs.bb check`, `bb scripts/check-ontology-as-code-conformance.bb check`, `bb scripts/check-form-ontology-conformance.bb check`, and `python3 -I scripts/native_check.py` all green. |
| **Phase 1 (Form Ontology Alignment)** | `lang/form-ontology.edn`, `lang/form-ontology.kotoba` | Phase 0 green on main | Express KOTOBA-985 AC1/AC2/AC3 vocabulary, projection rules, and conformance cases in canonical S-form; Derive lang/form-ontology.edn as a checked compatibility export while retaining existing blocks.edn DAG-CBOR bytes unchanged | Dual-check: S-form projection produces byte-identical AC1/AC2/AC3 fact sets and DAG-CBOR CIDs as `check-form-ontology-conformance.bb`. |
| **Phase 2 (Claims & Product Defaults (Completed: Direct S-Form Cutover))** | `lang/claims.kotoba`, `lang/safety-claims.edn`, `lang/product-defaults.edn` | Phase 1 green on main | Author lang/claims.kotoba using (claim ...) and (evidence-locator ...); Verify zero-drift semantic equivalence between lang/claims.kotoba SSOT and retained legacy lang/safety-claims.edn / lang/product-defaults.edn; Cut over site/native/home_claims.kotoba and site/native/home_section.kotoba directly to lang/claims.kotoba with zero hardcoded SHA/count/slice and dereferenceable /ns/kotoba links | Semantic parity checks in check-ontology-as-code-conformance.bb and site/native/check_ontology.py prove zero drift with legacy .edn; native site build stages lang/claims.kotoba directly without legacy safety-claims.edn or product-defaults.edn. |
| **Phase 3 (Site Registries & Surface Boundaries (Phase 4A Completed))** | `lang/site-registries.kotoba`, `lang/docs-release.edn`, `lang/wasm-component-platform.edn`, `lang/typed-eval.edn`, `lang/stack-architecture.edn`, `lang/elaboration-pipeline.edn`, `lang/library-publication.edn`, `site/sponsorship.edn`, `security/cryptographic-boundaries.edn`, `lang/surface-status.edn` | Phase 2 green on main | Promote kotoba/oac/v1 from :proposed to :accepted with KOTOBA-238 repo:path primary keys; Author lang/site-registries.kotoba covering all 8 static site registries plus the 6 :deliberately-absent surface boundaries and search-index contract with automated 100% parity verification; Cut over all 6 homepage registry producers directly to lang/site-registries.kotoba with zero hardcoded SHA-256 pins; Wire OaC conformance, spec-markdown drift, research-portfolio, and native_check.py into .awai/ci.json | 100% semantic equivalence checks in check-ontology-as-code-conformance.bb and site/native/check_ontology.py pass; homepage producers pass comment/whitespace invariance and fail-closed refusal controls; full native site build and native_check.py pass with 0 drift. |
| **Phase 4 (Web Dereferenceability (Live) & Phase 4B Full .edn Retirement)** | `https://kotoba-lang.org/ns/kotoba*`, `/.well-known/kotoba-ontology.json`, `docs/search-index.edn`, `lang/surface-status.edn` | Phase 4A green on main; Phase 4B standalone consumer cutover & external generator migration | /ns/kotoba/* and /.well-known/kotoba-ontology.json live with :status :accepted; Phase 4B: cut over remaining standalone non-homepage consumers (publication_json, library_status, sponsor_main, static cryptographic-boundaries.edn) and migrate full compiler surface-status.edn and docs/search-index.edn generator; Retire hand-edited .edn sources after one full release cycle; complete L2 derivation runtime and L3 Lean 4 proof linkage (KOTOBA-963..965) | Zero 404 authority links; `native-site-release-observation`, `native-typed`, and `.awai/ci.json` pass on pure S-form roots. |

_Verified ontology references:_ `:kotoba/MigrationPhase`, `:oac/migration-phase-complete`

---

## 9. Conformance Suite & Automated Verification

The conformance suite under [`lang/ontology-as-code-conformance/`](../../lang/ontology-as-code-conformance/manifest.kotoba) exercises L0 lexical/IPLD purity, L1 schema/security/identity/spec/ADR invariants, and L2 `:kotoba/spec-markdown` zero-drift verification.

### 9.1 Conformance Fixtures (Projected from `lang/ontology-as-code-conformance/manifest.kotoba`)

- **Core positive fixtures (5):**
  - `positive/minimal_ontology_module.kotoba` — Valid minimal pure Kotoba S-form ontology module covering core declaration heads.
  - `positive/program_version_and_review.kotoba` — Valid ProgramVersion + Review + EvidenceLocator + RuleSet with strict CID-kind separation.
  - `positive/safety_and_product_claims.kotoba` — Valid SafetyClaim and ProductDefault with TCB, negative evidence, residual risk, and valid qualification states.
  - `positive/action_validate_and_execute.kotoba` — Valid kinetic ActionContract with effect row, capabilities, validate-only/validate-and-execute, receipt, and host-grant authority.
  - `positive/schema_optimization_extensions.kotoba` — Valid KOTOBA-984 schema-optimization extensions using :kotoba/Decimal128, :kotoba/Vector, :index-roles, :key-visibility, :storage-tier, :temporal-mode, and :loss-declaration.
- **Core negative fixtures (15, each asserting a distinct fail-closed rejection code):**
  - `negative/cid_kind_conflation.kotoba` -> `:oac/cid-kind-conflation` — Rejects using a :cid/source-form CID where :cid/definition-v2 is required.
  - `negative/claim_missing_tcb.kotoba` -> `:oac/claim-missing-tcb` — Rejects a SafetyClaim omitting its trusted computing base (:tcb).
  - `negative/claim_missing_residual_risk.kotoba` -> `:oac/claim-missing-residual-risk` — Rejects a ProductDefault omitting its :residual-risk boundary.
  - `negative/forbidden_absolute_claim.kotoba` -> `:oac/forbidden-absolute-claim` — Rejects a claim asserting a registered forbidden absolute claim (unhackable).
  - `negative/dangling_relation_target.kotoba` -> `:oac/dangling-reference` — Rejects a relation whose :range references an undeclared class.
  - `negative/authority_mint_from_cid.kotoba` -> `:oac/authority-mint-from-cid` — Rejects an ActionContract attempting to derive authority from CID possession.
  - `negative/non_pure_form_syntax.kotoba` -> `:oac/non-pure-form-syntax` — Rejects non-pure-form syntax (EDN tagged literal #inst / reader macro) at L0.
  - `negative/unknown_declaration_head.kotoba` -> `:oac/unknown-declaration-head` — Rejects ambient macro / unrecognized declaration head (defmacro) inside (ontology ...).
  - `negative/invalid_evidence_locator.kotoba` -> `:oac/invalid-evidence-locator` — Rejects an evidence-locator missing its IPLD :path vector.
  - `negative/action_missing_capability.kotoba` -> `:oac/action-missing-capability` — Rejects an effectful ActionContract declaring an empty :capabilities set.
  - `negative/invalid_index_role.kotoba` -> `:oac/invalid-index-role` — Rejects an unknown Datom index role outside #{:eavt :avet :vaet :aevt}.
  - `negative/opaque_unordered_avet_conflict.kotoba` -> `:oac/opaque-unordered-avet-range-conflict` — Rejects combining :key-visibility :opaque-unordered with ordered :avet in :index-roles.
  - `negative/invalid_key_visibility.kotoba` -> `:oac/invalid-key-visibility` — Rejects an unknown :key-visibility value outside #{:ordered-plaintext :opaque-unordered}.
  - `negative/invalid_storage_tier.kotoba` -> `:oac/invalid-storage-tier` — Rejects an unknown :storage-tier value outside #{:inline-datom :columnar-arrow :external-fbl}.
  - `negative/invalid_temporal_mode.kotoba` -> `:oac/invalid-temporal-mode` — Rejects an unknown :temporal-mode value outside #{:tx-only :bitemporal}.
- **Spec & ADR Markdown projection fixtures (5: 1 positive, 4 negative):**
  - `positive/spec_document_and_adr.kotoba` (accept) — Valid spec-document + spec-section + decision-record + non-goal + migration-phase referencing real ontology IDs.
  - `negative/spec_section_dangling_reference.kotoba` -> `:oac/dangling-reference` — Rejects a spec-section referencing a nonexistent invariant/action/class.
  - `negative/decision_record_missing_decision.kotoba` -> `:oac/invalid-decision-record` — Rejects a decision-record omitting required :decision and :consequences clauses.
  - `negative/decision_record_non_pure_form.kotoba` -> `:oac/non-pure-form-syntax` — Rejects a decision-record containing non-pure-form EDN syntax (#inst).
  - `negative/generated_doc_manual_drift.md` -> `:oac/generated-doc-drift` — Rejects manual edit drift on a generated Markdown projection under :kotoba/spec-markdown.

### 9.2 Verification Commands

1. **Deterministic Markdown projection & fail-closed drift gate (Babashka):**
   ```
   bb scripts/project-ontology-docs.bb check
   ```
2. **Hosted S-form OaC conformance checker (Babashka, includes spec/ADR fixtures & drift check):**
   ```
   bb scripts/check-ontology-as-code-conformance.bb check
   ```
3. **Existing KOTOBA-985 derivation/projection conformance checker:**
   ```
   bb scripts/check-form-ontology-conformance.bb check
   ```
4. **Native Amu selfhost typed validators, spec-markdown checks & repo-layout gate:**
   ```
   python3 -I scripts/native_check.py --work /tmp/kotoba-native-typed
   ```

_Verified ontology references:_ `:oac/pure-form-only`, `:oac/referential-integrity`, `:oac/spec-references-resolve`, `:oac/decision-record-complete`, `:oac/generated-doc-no-drift`, `:kotoba/spec-markdown`

---

## 10. Non-Goals & Explicit Boundaries

Every scope boundary below is declared as a normative `(non-goal ...)` entity in this SSOT so aspirations and out-of-scope guarantees remain explicit:

- **`:ng/no-payload-v2-change`** — Does not alter payload-v2 Definition CID calculation or frozen vectors in lang/code-identity.edn.
  - **Rationale:** Content identity of checked typed Kotoba KIR is sealed and strictly disjoint from source form and ontology schema CIDs (:cid/source-form, :cid/ontology).
  - **Governed invariants:** `:oac/cid-kind-separation`
- **`:ng/no-authority-minting`** — Does not grant execution, filesystem, network, secret, or ledger authority from ontology declarations, CIDs, or generated specifications.
  - **Rationale:** Data != Authority is an absolute Kotoba security boundary; authority flows exclusively through five-way host capability grant intersection.
  - **Governed invariants:** `:oac/cid-is-not-authority`, `:oac/action-requires-capabilities`
- **`:ng/no-automatic-site-deploy`** — Does not automatically trigger site:deploy or modify existing deployed site SHA-256 pins.
  - **Rationale:** Per AGENTS.md (KOTOBA-1023 D6), site deployments are strictly owner-initiated and decoupled from specification merges.
  - **Governed invariants:** `:oac/generated-doc-no-drift`
- **`:ng/no-legacy-edn-breakage`** — Does not remove or break existing lang/*.edn consumers or docs/search-index.edn during the phased transition.
  - **Rationale:** Incremental migration phases (Phase 0 through Phase 4) enforce parity gates before retiring any legacy EDN surface.
  - **Governed invariants:** `:oac/referential-integrity`

_Verified ontology references:_ `:kotoba/NonGoal`, `:oac/non-goal-complete`

---

## 11. Architectural Decision Records (ADRs)

The following Architectural Decision Records are authored as pure Kotoba S-form `(decision-record ...)` declarations and validated for completeness and ontology referential integrity:

### ADR: `:adr/oac-sform-over-edn` — Adopt Pure Kotoba S-Form on IPLD as Canonical Ontology Source over Standalone .edn

- **Status:** `accepted` · **Date:** 2026-12-14 · **Canonical key:** `kotoba-lang/kotoba-lang:lang/specs/ontology-as-code.kotoba#adr/oac-sform-over-edn`
- **Governed claims:** `:t3-confinement`, `:storage`
- **Governed invariants:** `:oac/pure-form-only`, `:oac/closed-declaration-heads`, `:oac/referential-integrity`

**Context:** kotoba-lang/kotoba-lang previously distributed claims, capabilities, surface status, and taxonomy across roughly a dozen standalone .edn files. EDN admits host-dependent reader tags (#inst, #uuid), rounds 64-bit integers beyond +/-(2^53 - 1) in JS/CLJS readers, lacks cross-file referential integrity, and forces site renderers to pin brittle SHA-256 digests and string slices.

**Decision:** Adopt pure Kotoba S-form conforming strictly to lang/pure-form.ipldsch and lang/pure-form.edn as the canonical ontology SSOT (kotoba/oac/v1), hashed as strict DAG-CBOR into :cid/ontology CIDv1 blocks. External formats (EDN, JSON-LD, RDF Turtle, OSDK TypeScript, Markdown, HTML) are derived deterministic projections carrying explicit :loss-declaration metadata.

**Consequences:**

- Positive: Zero reader-tag ambiguity, exact 64-bit integer fidelity, and comment/whitespace-invariant canonical DAG-CBOR CIDs at L0.
- Positive: Cross-module referential integrity (:oac/referential-integrity) and CID-kind separation (:oac/cid-kind-separation) are statically checked at L1.
- Tradeoff: Authors must conform strictly to pure Kotoba S-form (no Clojure reader macros or EDN tags) and run deterministic projectors to refresh derived surfaces.

### ADR: `:adr/oac-data-neq-authority` — Enforce Data != Authority on Kinetic (action ...) Declarations

- **Status:** `accepted` · **Date:** 2026-12-14 · **Canonical key:** `kotoba-lang/kotoba-lang:lang/specs/ontology-as-code.kotoba#adr/oac-data-neq-authority`
- **Governed claims:** `:t3-confinement`, `:auth`
- **Governed invariants:** `:oac/cid-is-not-authority`, `:oac/action-requires-capabilities`

**Context:** Entity-centric ontology frameworks often conflate schema declarations, object identifiers, or content hashes with execution permission. In Kotoba, content-addressed blocks and ontology graphs are freely replicable inert data and must never become ambient capabilities.

**Decision:** Every effectful (action ...) declaration in kotoba/oac/v1 MUST declare a closed semantic :effect-row, non-empty :capabilities set, :validate-only dry-run mode whenever :validate-and-execute is supported, :receipt-required true, and :authority-source :host-grant-intersection. Any attempt to derive authority from CID possession, IRI naming, or ontology membership fails closed at L1 with :oac/authority-mint-from-cid.

**Consequences:**

- Positive: Ontology schemas remain safely inspectable, shareable, and content-addressed without widening the trusted computing base.
- Positive: Dry-run validation (:validate-only) and mandatory causal receipts are guaranteed structurally across all kinetic actions.
- Tradeoff: Pure read-only or effect-free actions must explicitly declare :authority-source :pure-no-authority with empty :effect-row and :capabilities sets.

### ADR: `:adr/oac-generated-spec-markdown` — Generate Design Specifications & ADRs Deterministically from Canonical S-Form SSOT (:kotoba/spec-markdown)

- **Status:** `accepted` · **Date:** 2026-12-14 · **Canonical key:** `kotoba-lang/kotoba-lang:lang/specs/ontology-as-code.kotoba#adr/oac-generated-spec-markdown`
- **Governed claims:** `:t3-confinement`
- **Governed invariants:** `:oac/spec-references-resolve`, `:oac/decision-record-complete`, `:oac/spec-document-complete`, `:oac/generated-doc-no-drift`

**Context:** Handwritten Markdown design specifications silently drift from canonical .kotoba ontology declarations: class tables, invariant rejection codes, normative examples, and conformance fixture counts regularly go stale when ontology files evolve.

**Decision:** Model design specifications and ADRs directly in pure Kotoba S-form using spec-document, spec-section, decision-record, non-goal, and migration-phase (lang/ontology-as-code-docs.kotoba), project Markdown deterministically via :kotoba/spec-markdown stamped with the source Ontology DAG-CBOR CID and DO NOT EDIT BY HAND guard, and enforce fail-closed zero-drift verification (:oac/generated-doc-drift) in CI.

**Consequences:**

- Positive: Broken references to renamed or removed classes, relations, invariants, actions, projections, or claims fail closed at L1 (:oac/dangling-reference).
- Positive: Ontology tables, normative S-form examples, and conformance fixture summaries stay synchronized automatically with zero manual copy-paste.
- Tradeoff: Contributors edit the canonical .kotoba spec SSOT and run bb scripts/project-ontology-docs.bb generate instead of hand-editing generated Markdown files.

### ADR: `:adr/oac-v1-accepted-and-site-registries` — Promote kotoba/oac/v1 to :accepted with repo:path Keys (KOTOBA-238) and Unify Site Registries in Pure S-Form (Phase 4A)

- **Status:** `accepted` · **Date:** 2026-12-16 · **Canonical key:** `kotoba-lang/kotoba-lang:lang/specs/ontology-as-code.kotoba#adr/oac-v1-accepted-and-site-registries`
- **Governed claims:** `:t3-confinement`
- **Governed invariants:** `:oac/pure-form-only`, `:oac/valid-adr-key`, `:oac/referential-integrity`, `:oac/generated-doc-no-drift`

**Context:** Following Phase 0-3 completion (PRs #945, #951, #952, #961), kotoba/oac/v1 is live on kotoba-lang.org/ns/kotoba/ and drives homepage safety claims and product defaults directly from lang/claims.kotoba. Under KOTOBA-238 and the 2026-12-16 owner ADR governance rules, accepted specifications and ADRs must be keyed by canonical repo:path without renumbering, remaining static site registries must migrate to pure S-form SSOT with lossless parity verification, and OaC/native-typed gates must be wired into .awai/ci.json.

**Decision:** Promote kotoba/oac/v1 (:spec/ontology-as-code, core/docs/examples modules) from :proposed to :accepted with canonical repo:path :adr-key enforcement (:oac/valid-adr-key); consolidate the 8 static site registries (docs-release, wasm-component-platform, typed-eval, stack-architecture, elaboration-pipeline, library-publication, sponsorship, cryptographic-boundaries) plus the 6 :deliberately-absent surface boundaries and search-index contract into canonical lang/site-registries.kotoba with 100% lossless parity checks; cut over all 6 homepage registry producers directly to lang/site-registries.kotoba with zero hardcoded SHA-256 pins; and declare OaC conformance, spec-markdown drift, research-portfolio, and native_check.py gates in .awai/ci.json (awai-repo-ci.v1). Full 232 KB compiler surface-status.edn and generated search-index.edn retirement remain scoped to Phase 4B, while L2 derivation runtime and L3 Lean 4 linkage remain tracked under KOTOBA-985 / KOTOBA-963..965.

**Consequences:**

- Positive: kotoba/oac/v1 status is uniformly :accepted across core S-form modules, docs/lang/ontology-as-code.md, /ns/kotoba/* projections, and docs/authority-map.edn.
- Positive: Zero hardcoded SHA-256 pins remain on homepage registry renderers (typed-eval, stack-architecture, docs-release, wasm-component-platform, elaboration-pipeline, sponsorship, deliberately-absent surface boundaries); every migrated registry has automated 100% structural equivalence verification against retained legacy .edn files.
- Tradeoff: Standalone non-homepage consumers (publication_json, library_status, sponsor_main, static cryptographic-boundaries.edn) and external CLJK generators (surface-status.edn full compiler table, docs/search-index.edn) remain cleanly isolated in Phase 4B until their consumers migrate.

_Verified ontology references:_ `:kotoba/DecisionRecord`, `:oac/decision-record-complete`, `:oac/spec-references-resolve`

---

## 12. Authoring Design Specifications & ADRs as Kotoba S-Form SSOT

New design specifications and ADRs in `kotoba-lang/kotoba-lang` SHOULD be authored as pure Kotoba S-form modules under `lang/specs/` importing `lang/ontology-as-code.kotoba` and `lang/ontology-as-code-docs.kotoba`, and projected deterministically to `docs/` via `:kotoba/spec-markdown`.

1. Create a pure Kotoba S-form module under `lang/specs/<name>.kotoba` with `(:imports ["lang/ontology-as-code.kotoba" "lang/ontology-as-code-docs.kotoba" ...])` and declare a `(spec-document ...)` pointing `:target-path` at the desired `docs/.../*.md` file.
2. Model sections with `(spec-section ...)`, explicit exclusions with `(non-goal ...)`, rollout stages with `(migration-phase ...)`, and architectural decisions with `(decision-record ...)`. Reference actual ontology entity IDs in `:references`, `:governed-claims`, and `:governed-invariants`, and prefer `:project-from-ontology` blocks over hand-copied tables or S-form snippets.
3. Register the spec module in `scripts/project-ontology-docs.bb` (or pass `--spec lang/specs/<name>.kotoba`) and register the S-form file as `:machine-normative` SSOT with `:generated-projection` in `docs/authority-map.edn`.
4. Run `bb scripts/project-ontology-docs.bb generate` to emit the Markdown file with its Ontology DAG-CBOR CID banner and `DO NOT EDIT BY HAND` guard, then verify with `bb scripts/project-ontology-docs.bb check`, `bb scripts/check-ontology-as-code-conformance.bb check`, and `python3 -I scripts/native_check.py --work /tmp/kotoba-native-typed`.

_Verified ontology references:_ `:kotoba/SpecDocument`, `:kotoba/SpecSection`, `:kotoba/DecisionRecord`, `:kotoba/spec-markdown`, `:oac/generated-doc-no-drift`
