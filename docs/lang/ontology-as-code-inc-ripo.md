<!-- Generated from lang/specs/ontology-as-code-inc-ripo.kotoba (Ontology CID: bafyreihid3g7xtnv3wubb75c45i33ru56dwymvbqbylkqcdmhb23oyusji); DO NOT EDIT BY HAND. -->
# Inc & RIPO Ontology-as-Code Profile (`kotoba/oac-inc-ripo/v1`)

> Generated from canonical Kotoba S-form SSOT [`lang/specs/ontology-as-code-inc-ripo.kotoba`](../../lang/specs/ontology-as-code-inc-ripo.kotoba) via projection `:kotoba/spec-markdown` (Ontology CID: `bafyreihid3g7xtnv3wubb75c45i33ru56dwymvbqbylkqcdmhb23oyusji`). Do not edit by hand; regenerate via `bb scripts/project-ontology-docs.bb generate`.

Status: **proposed normative profile; machine-checked L0/L1 profile bounded to this repository** · Scope: **codex:kotoba-inc-ripo-oac-standard** · As of: **2026-12-20**  
Canonical key (`repo:path`): `kotoba-lang/kotoba-lang:lang/specs/ontology-as-code-inc-ripo.kotoba`  
Authority repository: `kotoba-lang/kotoba-lang`

Machine-checkable artifacts:

- Canonical Kotoba S-form specification SSOT (this document): [`lang/specs/ontology-as-code-inc-ripo.kotoba`](../../lang/specs/ontology-as-code-inc-ripo.kotoba)
- Canonical Inc/RIPO profile vocabulary: [`lang/ontology-as-code-inc-ripo.kotoba`](../../lang/ontology-as-code-inc-ripo.kotoba)
- Existing v1 OaC core vocabulary (unchanged): [`lang/ontology-as-code.kotoba`](../../lang/ontology-as-code.kotoba)
- Conformance manifest & positive/negative fixtures: [`lang/ontology-as-code-inc-ripo-conformance/manifest.kotoba`](../../lang/ontology-as-code-inc-ripo-conformance/manifest.kotoba)
- Conformance checker (hosted tooling; fail-closed L0/L1 profile checks): [`scripts/check-ontology-as-code-conformance.bb`](../../scripts/check-ontology-as-code-conformance.bb)
- Dedicated Inc/RIPO profile checker: [`scripts/check-ontology-as-code-inc-ripo.bb`](../../scripts/check-ontology-as-code-inc-ripo.bb)
- Deterministic Markdown projector & drift gate: [`scripts/project-ontology-docs.bb`](../../scripts/project-ontology-docs.bb)
- Existing Inc reference contract (unchanged): [`lang/inc.edn`](../../lang/inc.edn)
- Existing RIPO reference contract (unchanged): [`lang/ripo.edn`](../../lang/ripo.edn)
- Existing RIPO kinetic/dynamic reference contract (unchanged): [`lang/ripo-kinetic.edn`](../../lang/ripo-kinetic.edn)
- Inc/RIPO placement research note (KOTOBA-1012): [`docs/ontology-placement-kotoba-mithril-inc-20261205.ja.md`](../ontology-placement-kotoba-mithril-inc-20261205.ja.md)
- Semantic/kinetic/dynamic research note (KOTOBA-1011): [`docs/ontology-semantic-kinetic-dynamic-research-20261205.ja.md`](../ontology-semantic-kinetic-dynamic-research-20261205.ja.md)

Verified Ontology DAG-CBOR Closure:

| Module Path | Ontology Module | DAG-CBOR Bytes | Ontology CID (`:cid/ontology`) |
| --- | --- | --- | --- |
| `lang/ontology-as-code.kotoba` | `kotoba.ontology.core` | 41777 | `bafyreihqdaakfajrcywllsd46mebjywx5d6mecwp62q5or2fru4hjagsmy` |
| `lang/ontology-as-code-docs.kotoba` | `kotoba.ontology.docs` | 15530 | `bafyreicpsnvg3lrtznhph4xewpplwawheq4q5gb5dojlcrnpktszq5ikh4` |
| `lang/ontology-as-code-inc-ripo.kotoba` | `kotoba.ontology.inc-ripo` | 42720 | `bafyreiawrgq4tqktops73jrpfjm56enud56h5yextqb7e4lj562ki3re54` |
| `lang/specs/ontology-as-code-inc-ripo.kotoba` | `kotoba.spec.ontology-as-code-inc-ripo` | 26790 | `bafyreihid3g7xtnv3wubb75c45i33ru56dwymvbqbylkqcdmhb23oyusji` |

This specification defines `kotoba/oac-inc-ripo/v1` as an additive, backwards-compatible ontology profile over `kotoba/oac/v1`. It makes Inc's endpoint/boundary/resonance model and RIPO's perspectives, identities, consent, quotient/translation discipline, and branch-preserving lineage machine-checkable in pure Kotoba S-form while keeping the accepted v1 module, existing `lang/*.edn` consumers, and `payload-v2` DefCIDs unchanged.

---

## 1. Design Decision: Additive Profile Over a Breaking Rewrite or Docs-Only Approach

Three design options were compared: (A) a breaking rewrite of `kotoba/oac/v1`, (B) an additive `kotoba.ontology.inc-ripo` module and `kotoba/oac-inc-ripo/v1` profile importing `lang/ontology-as-code.kotoba`, and (C) documentation only with no vocabulary or checker. Option B is adopted.

1. Option A is rejected because it would widen the strict 20-head `kotoba/oac/v1` surface, risk existing consumers, and force unrelated changes to the accepted v1 contract.
2. Option B preserves all v1 declarations, adds a separately versioned profile module, reuses existing closed heads, and makes Inc/RIPO invariants executable in the L0/L1 conformance runner.
3. Option C is rejected because documentation alone cannot fail closed on invalid signs, self-referential boundaries, authority escalation, missing consent/refusal, unproven exact descent, or unsupported reflection claims.
4. The profile module uses existing closed heads (`datatype`, `interface`, `class`, `property`, `invariant`, `ruleset`, `projection`; its conformance fixtures also use `action` and `instance`) and an explicit profile header (`:profile "kotoba/oac-inc-ripo/v1"`). No new declaration head is introduced.

_Verified ontology references:_ `:kotoba/ActionContract`, `:kotoba/ProjectionContract`, `:oac/closed-declaration-heads`

---

## 2. Scope, Backwards Compatibility & Source Provenance

The profile is additive and owned by `kotoba-lang/kotoba-lang`. It imports the v1 core and does not modify `lang/ontology-as-code.kotoba`, `lang/ontology-as-code-docs.kotoba`, `lang/claims.kotoba`, `lang/site-registries.kotoba`, `lang/specs/ontology-as-code.kotoba`, any existing `lang/*.edn` consumer, or `payload-v2` Definition CIDs.

1. All profile modules MUST carry `(:schema-version "kotoba/oac-inc-ripo/v1")` and import `lang/ontology-as-code.kotoba`; the v1 core remains the source of its accepted 20-head schema.
2. `kotoba/oac/v1` fixtures and existing consumer checks MUST remain green without edits to their expected reasons or semantics.
3. Inc source reference: `com-junkawasaki/inc` at the checked repository revision cited by `lang/inc.edn`; the inspected Lean definitions include `Endpoint` fields `i`, `role`, `sign`, `mult`, `Sign` values `neg`/`zero`/`pos`, `mult_pos : 1 <= mult`, `resonance i j k`, `selectedMode`/`glue`, `ResonanceSpec`, `AssociativeResonanceSpec`, `QuotientResonanceCongruent`, `resonanceRelationDescendsExactly_iff`, `ResonantBehavioralTranslation`, and `ResonantBehavioralEmbedding`.
4. RIPO source reference: `com-junkawasaki/ripo` `DEFINITIONS.md`, `docs/MODEL.md`, `ontology/core.ttl`, and `osdk/ontology.oac.kotoba`; RIPO's three information perspectives, five boundary kinds, three identity facets, individuation, inheritance, consent/refusal, and non-conflation discipline are represented explicitly.
5. The Lean suites were inspected as source definitions only. They were not re-executed for this profile; no Lean proof or full native equivalence claim is made.

_Verified ontology references:_ `:kotoba/Artifact`, `:kotoba/IncidenceBacked`, `:oac/cid-kind-separation`, `:oac/referential-integrity`

---

## 3. Semantics: Incidence, Perspectives, Boundaries, Identity & Consent

The semantic layer keeps Inc endpoints and boundaries faithful to their companion definitions while expressing RIPO's non-disjoint information perspectives and distinct boundary/identity facets as explicit profile declarations.

1. `Endpoint` requires `:i`, `:role`, `:sign`, and `:mult`; `:sign` MUST be `:neg`, `:zero`, or `:pos` (or numeric `-1`, `0`, `1` normalized at L1), and `:mult` MUST be an integer `>= 1`.
2. `Boundary` MUST be a finite endpoint multiset with no direct self-reference (`endpoint :i != boundary owner`). This is the profile's fail-closed boundary condition.
3. `lang/incidence.edn`'s non-empty set of typed-refs under `:roles` remains backwards compatible; profile annotations do not mutate the base incidence payload or reinterpret its roles without explicit `:sign`/`:mult` facts.
4. `InformationView` tags are drawn from `#{:formal :realized :meaningful}` and are deliberately non-disjoint; the checker MUST NOT treat them as mutually exclusive classes.
5. `BoundaryKind` is drawn from the five independent kinds `#{:body :perceived-self :compute :responsibility :authority}`. A boundary whose parent is `:perceived-self` or `:body` MUST NOT implicitly escalate to `:authority`; authority requires explicit `:host-grant-intersection` authority evidence.
6. `IdentityFacet` distinguishes `:content-cid`, `:bisimulation`, and `:continuity-policy`; no profile declaration or reference may conflate them.
7. `ConsentAndRefusal` requires an explicit non-empty `:consent-scope` and `:refusal-supported true`; non-separation is never a reason to omit consent or refusal.

_Verified ontology references:_ `:inc-ripo/Endpoint`, `:inc-ripo/Boundary`, `:inc-ripo/InformationView`, `:inc-ripo/BoundaryKind`, `:inc-ripo/IdentityFacet`, `:inc-ripo/ConsentAndRefusal`, `:inc-ripo/incidence-roles-backward-compatible`, `:inc-ripo/no-direct-boundary-self-reference`, `:inc-ripo/boundary-no-implicit-escalation`, `:inc-ripo/identity-facets-separate`, `:inc-ripo/consent-refusal-required`

---

## 4. Kinetics: Resonance, Selected Modes, Actions & Spirit-Boundary Security Contracts

The kinetic layer models Inc's multi-valued ternary resonance and RIPO's distinction between admissible modes, selected modes, proposals, approvals, and enactment. It also makes the six structural incompleteness concerns explicit operational contracts instead of metaphysical claims.

1. `Resonance` represents the ternary `(i, j, k)` interaction relation space and explicitly records verification status for `:associativity`, `:symmetry`, and `:unit-mode` from `#{:proven :assumed :unproven :false}`; no law may be assumed free.
2. `SelectedMode` records the chosen mode, its resonance space, and a non-empty `:witnessed-choice` for symmetry breaking or tie-breaking. It preserves the full mode space and does not turn selection into permission.
3. `IncAction` refines `kotoba/ActionContract` and MUST link to a `Resonance`, record `:witnessed-choice`, `:effect-row`, non-empty `:capabilities`, supported `:modes`, `:receipt-required true`, and `:authority-source :host-grant-intersection`, with immutable append stages `[:proposal :approval :enactment]`.
4. `ConfidentialityGate` replaces a metaphysical `private` boundary with explicit entry, time/scope window, audit, expiry, and revocation.
5. `ContainmentScope` is capability-only and must support immediate revocation/isolation; it MUST NOT permanently classify the human being.
6. `DelegationAttenuation` requires a transitive chain that only narrows authority, expiry, instant revocation, and five-way grant intersection.
7. `OpaqueDependency` requires explicit disclosure for untraceable model-weight or external dependencies; an undisclosed opaque dependency fails closed.
8. `RepentanceTransition` preserves causal history and obligations, opens a new identity epoch, and sets starting trust to `0`; it is never account deletion or laundering.

_Verified ontology references:_ `:inc-ripo/Resonance`, `:inc-ripo/SelectedMode`, `:inc-ripo/IncAction`, `:kotoba/ActionContract`, `:inc-ripo/ConfidentialityGate`, `:inc-ripo/ContainmentScope`, `:inc-ripo/DelegationAttenuation`, `:inc-ripo/OpaqueDependency`, `:inc-ripo/RepentanceTransition`, `:inc-ripo/resonance-laws-explicit`, `:inc-ripo/action-authority-boundary`, `:inc-ripo/security-contract-complete`

---

## 5. Dynamics: Handlers, Quotients, Translations & Lineage DAG

The dynamic layer maps action modes to Kotoba `perform`/`handle` interpretations, requires congruence before exact quotient descent, separates preservation from reflection with evidence, and keeps lineage branches intact.

1. `HandlerProfile` / `ActionMode` covers `:validate-only`, `:validate-and-execute`, `:return-edits`, `:scenario`, `:replay`, and `:simulate`, mapping cleanly to Kotoba `perform`/`handle` without mutating the input world value.
2. `QuotientDescent` declares its equivalence relation, descent status from `#{:exact :lossy :unproven}`, congruence status for `QuotientResonanceCongruent`, and a structured `:lost-distinctions` list. `:exact` requires congruence `:proven` and an empty loss list.
3. `TranslationContract` separates `:preserves` (`ResonantBehavioralTranslation`), `:reflects` (`ResonantBehavioralEmbedding`), `:may-add`, and `:reflection-status`. A non-empty `:reflects` claim without `:proven` or `:evidence-backed` status plus evidence fails closed.
4. `LineageDAG` preserves parents and non-destructive `:superseded-by`; concurrent branches MUST NOT be silently collapsed into one head, and `:branch-preserving` MUST be true.

_Verified ontology references:_ `:inc-ripo/HandlerProfile`, `:inc-ripo/ActionMode`, `:inc-ripo/QuotientDescent`, `:inc-ripo/TranslationContract`, `:inc-ripo/LineageDAG`, `:inc-ripo/quotient-exact-needs-proven`, `:inc-ripo/reflection-needs-evidence`, `:inc-ripo/lineage-branch-preserving`

---

## 6. Standard RuleSet & Projection Contracts

The profile supplies declarative checks for boundary non-escalation, identity separation, and descent annotations, and declares loss-explicit projections to `kotoba/oac/v1`, OSDK, JSON-LD, and Turtle.

1. `ruleset :inc-ripo/standard-checks-v1` is declarative and deterministic; the hosted L0/L1 checker enforces the corresponding boundary, identity, descent, and translation invariants fail-closed.
2. Every projection MUST name sign/multiplicity flattening, ternary resonance-to-single-action loss, DAG branch collapse, and non-reflection in its structured losses; no projection may present itself as the canonical Inc/RIPO source.

### 6.1 Declared Projection Contracts (Projected from the Profile Module)

The following projection declarations are projected directly from `lang/ontology-as-code-inc-ripo.kotoba` and retain structured `:lost-distinctions` / `:loss-declaration` fields:

| Projection | Target | Route | Media Type | Loss Declaration |
| --- | --- | --- | --- | --- |
| `:kotoba/web-ns-sform` | `:s-form` | `/ns/kotoba` | `application/vnd.kotoba.form` | Lossless (`[]`) |
| `:kotoba/web-ns-jsonld` | `:json-ld` | `/ns/kotoba.jsonld` | `application/ld+json` | Pure-form keyword/symbol distinction flattened to JSON-LD @id strings; Signed i64 values beyond 2^53-1 serialized as typed decimal strings |
| `:kotoba/web-ns-turtle` | `:turtle` | `/ns/kotoba.ttl` | `text/turtle` | Action effect-row and capability intersection semantics stay outside RDF/OWL |
| `:kotoba/well-known-manifest` | `:well-known` | `/.well-known/kotoba-ontology.json` | `application/json` | Discovery index only; canonical definitions live at the linked S-form CIDs |
| `:kotoba/site-home-claims` | `:site-html` | `/#evidence` | `text/html` | HTML presentation omits full IPLD evidence paths; links to /ns/kotoba preserve full locator |
| `:kotoba/osdk-ts-view` | `:osdk-ts` | `/ns/kotoba.osdk.json` | `application/json` | N-ary incidence role symmetry flattened to directed binary LinkTypes; Immutable parent DAG branches collapsed to single-head ObjectType view; CID integrity and host capability grant intersection remain outside TypeScript client types |
| `:kotoba/spec-markdown` | `:spec-markdown` | `docs/lang/*.md` | `text/markdown` | Markdown prose projection omits DAG-CBOR wire framing and IPLD tag-42 link structure; the canonical .kotoba S-form file and its :cid/ontology remain SSOT; Human-readable Markdown tables flatten nested S-form keyword clauses into display strings |
| `:inc-ripo/oac-v1-projection` | `:kotoba-oac-v1` | `/ns/kotoba-inc-ripo.oac.json` | `application/json` | sign/mult flattening to binary OSDK links; ternary resonance flattened to a single selected action; DAG branches collapsed into one OSDK head; non-reflection: target facts need not reflect source facts |
| `:inc-ripo/osdk-projection` | `:osdk-ts` | `/ns/kotoba-inc-ripo.osdk.json` | `application/json` | OSDK links are binary and omit role sign/multiplicity; OSDK actions expose one selected mode rather than the full resonance relation; OSDK object heads collapse DAG branches; OSDK does not reflect source Inc/RIPO facts |
| `:inc-ripo/jsonld-projection` | `:json-ld` | `/ns/kotoba-inc-ripo.jsonld` | `application/ld+json` | JSON-LD stringifies keywords and loses typed S-form distinctions; JSON-LD graph projection may flatten role/sign/mult and DAG branches; JSON-LD does not carry host capability grant intersection or reflection proofs |
| `:inc-ripo/turtle-projection` | `:turtle` | `/ns/kotoba-inc-ripo.ttl` | `text/turtle` | RDF/Turtle is open-world and cannot enforce closed OaC validation; RDF reification loses direct ternary resonance mode structure; RDF graph export omits DAG branch/merge policy and reflection evidence |
| `:inc-ripo/json-projection` | `:json` | `/ns/kotoba-inc-ripo.json` | `application/json` | Plain JSON flattens keyword/symbol/typed-CID distinctions; JSON object projection cannot preserve all ternary resonance or branch semantics without explicit reification |

_Verified ontology references:_ `:inc-ripo/standard-checks-v1`, `:inc-ripo/oac-v1-projection`, `:inc-ripo/osdk-projection`, `:inc-ripo/jsonld-projection`, `:inc-ripo/turtle-projection`, `:inc-ripo/json-projection`, `:kotoba/ProjectionContract`, `:inc-ripo/projection-declares-losses`

---

## 7. Qualification & Evidence Boundary

The profile is `:proposed` because new runtime bindings and full Lean L3 / `perform`/`handle` integration are not yet qualified. The declarative schema and L0/L1 checks are implemented and bounded to the hosted conformance runner in this repository.

1. The declarative vocabulary, pure-form grammar check, referential integrity, CID-kind separation, and profile invariants are implemented at L0/L1 in `scripts/check-ontology-as-code-conformance.bb` and its fixtures.
2. `kotoba/oac-inc-ripo/v1` remains `:proposed` until a separate native Amu/Lean/runtime qualification records fresh evidence; no present-tense runtime or proof claim is authorized by this spec.
3. Inc Lean sources were inspected for exact names and field shapes but not re-executed; RIPO's Python/SHACL/RDF experiments and Lean claims were not re-run for this profile.
4. Qualification changes must update this S-form spec and regenerate `docs/lang/ontology-as-code-inc-ripo.md`; hand edits to generated Markdown are rejected.

_Verified ontology references:_ `:inc-ripo/standard-checks-v1`, `:oac/pure-form-only`, `:oac/closed-declaration-heads`

---

## 8. Conformance Suite & Fail-Closed Checks

Positive fixtures cover a complete Semantics/Kinetics/Dynamics profile, proposal -> approval -> enactment, and a translation contract. Negative fixtures exercise each distinct rejection code, including non-pure-form syntax.

### 8.1 Verification Commands

1. **Full OaC conformance (v1 + Inc/RIPO profile, L0/L1 and drift checks):**
   ```
   bb scripts/check-ontology-as-code-conformance.bb check
   ```
2. **Deterministic spec projection and zero-drift check:**
   ```
   bb scripts/project-ontology-docs.bb check
   ```
3. **Native Amu check (if the pinned toolchain is available):**
   ```
   python3 -I scripts/native_check.py --work /tmp/kotoba-native-typed
   ```

_Verified ontology references:_ `:inc-ripo/standard-checks-v1`, `:oac/generated-doc-no-drift`

---

## 9. Non-Goals & Explicit Boundaries

The profile deliberately does not alter v1, existing EDN consumers, payload-v2 identity, or claim unexecuted Lean/runtime qualification.

- **`:ng/no-v1-rewrite`** — Does not rewrite, widen, or relax the accepted `kotoba/oac/v1` 20-head schema or change v1 fixture expectations.
  - **Rationale:** Existing v1 consumers and generated docs depend on the accepted core; additive versioning preserves them.
  - **Governed invariants:** `:oac/closed-declaration-heads`, `:inc-ripo/incidence-roles-backward-compatible`
- **`:ng/no-payload-v2-or-edn-change`** — Does not modify payload-v2 Definition CID calculation, existing `lang/*.edn` contracts, or generated `docs/lang/ontology-as-code.md`.
  - **Rationale:** Profile vocabulary is inert IPLD data and must not alter identity or legacy compatibility surfaces.
  - **Governed invariants:** `:oac/cid-kind-separation`, `:oac/referential-integrity`
- **`:ng/no-lean-reexecution-claim`** — Does not claim Lean suites or RIPO experiments were re-executed for this profile.
  - **Rationale:** The task inspected companion sources read-only; re-executing their toolchains is outside this profile's L0/L1 qualification.
  - **Governed invariants:** `:oac/pure-form-only`
- **`:ng/no-osp-or-authority-mint`** — Does not grant OSP, execution, filesystem, network, secret, or ledger authority from ontology declarations, selected modes, or CIDs.
  - **Rationale:** Data != Authority remains absolute; effectful actions require host-grant intersection and receipts.
  - **Governed invariants:** `:oac/cid-is-not-authority`, `:oac/action-requires-capabilities`, `:inc-ripo/action-authority-boundary`

---

## 10. Architectural Decision Records

The profile records its design options, head-set choice, and qualification boundary as S-form ADRs.

### ADR: `:adr/oac-inc-ripo-additive-profile` — Adopt Additive Inc/RIPO Profile B Over Breaking Rewrite A or Docs-Only C

- **Status:** `proposed` · **Date:** 2026-12-20 · **Canonical key:** `kotoba-lang/kotoba-lang:lang/specs/ontology-as-code-inc-ripo.kotoba#adr/oac-inc-ripo-additive-profile`
- **Governed invariants:** `:oac/closed-declaration-heads`, `:inc-ripo/action-authority-boundary`, `:inc-ripo/projection-declares-losses`

**Context:** The task required standardizing Inc and RIPO as Semantics, Kinetics, and Dynamics without breaking `kotoba/oac/v1`, existing `lang/*.edn` consumers, or payload-v2 DefCIDs. Three options were considered: (A) breaking rewrite of `kotoba/oac/v1`, (B) additive module `kotoba.ontology.inc-ripo` and profile `kotoba/oac-inc-ripo/v1` importing `lang/ontology-as-code.kotoba`, and (C) documentation-only with no vocabulary or checker.

**Decision:** Execute Option B. Keep `kotoba/oac/v1` strict and unchanged, add `lang/ontology-as-code-inc-ripo.kotoba` with `:schema-version "kotoba/oac-inc-ripo/v1"`, reuse existing closed heads, and enforce the new semantic/kinetic/dynamic invariants through the extended L0/L1 conformance runner. Record the comparison in this ADR and in `docs/lang/ontology-as-code-inc-ripo.md`.

**Consequences:**

- Positive: existing v1 modules, fixtures, consumers, and payload-v2 DefCIDs remain unchanged and green.
- Positive: Inc/RIPO semantics become machine-checkable in pure Kotoba S-form with fail-closed negative fixtures.
- Positive: projections carry explicit losses for sign/mult, ternary resonance, DAG branches, and non-reflection.
- Tradeoff: the profile is additive and currently bounded to hosted L0/L1 checks; native runtime and Lean L3 linkage remain future qualification.

### ADR: `:adr/oac-inc-ripo-head-set-and-layers` — Reuse v1 Closed Heads and Version the Inc/RIPO Profile Separately

- **Status:** `proposed` · **Date:** 2026-12-20 · **Canonical key:** `kotoba-lang/kotoba-lang:lang/specs/ontology-as-code-inc-ripo.kotoba#adr/oac-inc-ripo-head-set-and-layers`
- **Governed invariants:** `:oac/closed-declaration-heads`, `:oac/action-requires-capabilities`, `:inc-ripo/endpoint-shape`, `:inc-ripo/action-authority-boundary`

**Context:** The profile must cover Inc endpoints, ternary resonance, RIPO perspectives/boundaries/identities/consent, actions, handlers, quotients, translations, lineage, rulesets, and projections. Adding many declaration heads would widen the accepted v1 grammar and risk existing tooling.

**Decision:** Reuse existing v1 closed heads for all profile declarations and represent the profile as an explicit header/schema version `kotoba/oac-inc-ripo/v1` rather than adding new heads. Encode endpoint/class fields as properties, kinetic/dynamic contracts as classes plus ActionContract/action declarations, checks as `invariant` and `ruleset`, and views as `projection` with structured losses. Use existing `kotoba/IncidenceBacked` and `kotoba/ActionContract` as supercontracts where semantically appropriate.

**Consequences:**

- Positive: existing L0/L1 tooling and `@osdk/maker` projections can consume the profile without grammar expansion.
- Positive: the profile remains inspectable as pure IPLD data and its version is explicit.
- Tradeoff: the checker must validate profile-specific property shapes and invariants beyond generic v1 class validation.

### ADR: `:adr/oac-inc-ripo-qualification-boundary` — Keep Inc/RIPO Profile Proposed Until Native/Lean/Runtime Qualification

- **Status:** `proposed` · **Date:** 2026-12-20 · **Canonical key:** `kotoba-lang/kotoba-lang:lang/specs/ontology-as-code-inc-ripo.kotoba#adr/oac-inc-ripo-qualification-boundary`
- **Governed invariants:** `:oac/pure-form-only`, `:oac/referential-integrity`

**Context:** The repository has an existing KOTOBA-1013..1018 reference slice and the task requires a new machine-checked profile, but the Inc Lean suites and RIPO experiments were not re-executed and full native `perform`/`handle` hookup is not present.

**Decision:** Mark the profile and spec `:proposed`, label the implemented declarative schema and L0/L1 checks as implemented-bounded, and state explicitly that Lean L3 and runtime qualification remain pending. Do not promote the profile to `:accepted` based only on hosted checker success.

**Consequences:**

- Positive: qualification language stays honest and distinguishes schema checks from proof/runtime claims.
- Tradeoff: downstream consumers must treat the profile as an additive proposal until native/runtime qualification lands.

---

## 11. Incremental Migration & Adoption

Adoption proceeds through additive profile registration, fixture/checker validation, and later native/runtime qualification.

| Phase | Target Authorities | Preconditions | Deliverables | Exit Gate |
| --- | --- | --- | --- | --- |
| **Phase 0 (Additive Profile Vocabulary and Design Spec)** | `lang/ontology-as-code-inc-ripo.kotoba`, `lang/specs/ontology-as-code-inc-ripo.kotoba`, `docs/lang/ontology-as-code-inc-ripo.md` | kotoba/oac/v1 accepted core is green and unchanged; Inc/RIPO source definitions verified read-only | Pure S-form profile vocabulary importing lang/ontology-as-code.kotoba; Decision record comparing options A, B, and C; Generated Markdown spec with explicit :proposed qualification | `bb scripts/project-ontology-docs.bb check` passes with zero drift and no v1 files changed. |
| **Phase 1 (Fail-Closed L0/L1 Conformance Fixtures)** | `lang/ontology-as-code-inc-ripo-conformance/`, `scripts/check-ontology-as-code-conformance.bb`, `scripts/check-ontology-as-code-inc-ripo.bb` | Phase 0 profile module and spec validate at L0/L1 | Positive complete Semantics/Kinetics/Dynamics fixture; Positive proposal -> approval -> enactment and translation fixtures; Negative fixtures for every required invariant rejection code (2027-01-01: three codes have none yet, KOTOBA-1134) | `bb scripts/check-ontology-as-code-conformance.bb check` reports all v1 and profile fixtures pass; no negative case is accepted. |
| **Phase 2 (Native and Runtime Qualification (Future))** | `native/src/kotoba/lang/ontology_as_code.kotoba`, `oracle/ORACLE.edn` | Profile fixtures and hosted checker green; Fresh native Amu and Lean/RIPO qualification budget approved | Native Amu checks for profile invariants if required by native-typed gate; Fresh Lean L3/runtime receipts and `perform`/`handle` hookup | Only after fresh evidence may the profile status change from `:proposed` to a stronger qualification. |
