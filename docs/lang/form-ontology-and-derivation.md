# Form ontology mapping and derivation proof (KOTOBA-985 design draft)

Status: **proposed design record, not implemented**. This note fixes the
boundary the issue asks for and gives a conformance record that can be checked
once a projection and derivation verifier exist. It changes no Definition CID,
no payload version and no runtime authority.

Machine-readable draft (legacy EDN): `lang/form-ontology.edn`.
Canonical Kotoba S-form Ontology-as-Code specification and vocabulary: [`docs/lang/ontology-as-code.md`](./ontology-as-code.md) and [`lang/ontology-as-code.kotoba`](../../lang/ontology-as-code.kotoba).
Conformance record: `lang/form-ontology-conformance/manifest.edn`.
Block store: `lang/form-ontology-conformance/blocks.edn`, generated from
`blocks-source.edn`.
Executable check (hosted Babashka tooling, not a native gate):
`bb scripts/check-form-ontology-conformance.bb check`.

## Boundary being preserved

Two identities are already decided elsewhere and must not be merged:

- `lang/pure-form.ipldsch` + `lang/pure-form.edn`: the **source Form** shape on
  IPLD. A block CID addresses bytes; a path inside a block addresses a node.
  Shape validity is not checked Kotoba.
- `lang/code-identity.edn` payload-v2: the **checked typed KIR** Definition
  CID. It is minted only after admission and seals interface, effects and
  dependencies.

The ontology maps both, but keeps them in separate fields:
`:source-block-cid` is evidence, `:definition-cid` is checked identity. A form
block CID used where a Definition CID is required is a reject case
(`negative/form_cid_as_defcid.edn`).

## What the ontology is for

KOTOBA-985 asks for existing Kotoba Form/IPLD data to be projected into an
ontology that Kotobase/Awai can search, with derivations that can be
re-verified from the original data and rules. The first subject is program
versions, dependencies and review evidence.

The draft vocabulary therefore has a small set of classes:

- `kotoba:Form` / `kotoba:Module` — IPLD source nodes, versioned by block CID.
- `kotoba:ProgramVersion` — a checked definition projected for search,
  versioned by Definition CID, carrying optional source-form evidence.
- `kotoba:Review` — a review artifact, versioned by evidence CID plus path.
- `kotoba:RuleSet`, `kotoba:Fact`, `kotoba:Derivation`, `kotoba:InferenceStep`
  — the re-verifiable derivation layer.

Names and namespaces are metadata (`:display-name`). Identity is the CID; the
stable IRI is derived from the immutable CID so a rename does not move the
entity.

## Projection rules (deterministic)

`kotoba/form-ontology/v1` is a pure function of
`(dataRootCid, mapping-version, vocabulary-version)`:

1. Walk the IPLD blocks reachable from `dataRootCid` under the same
   selector/budget rules as other IPLD reads. Emit `Form` facts with
   `inBlock`, `blockPath`, `formKind` and `formTag`. A `Link` is a CID value,
   never dereferenced as a Definition CID by this layer.
2. For each admitted checked definition, emit one `ProgramVersion` with
   `definitionCid` (payload-v2), `sourceBlockCid`/`sourceKind` when the source
   was a pure form, `displayName`, and one `dependsOnDefinitionCid` per sealed
   payload-v2 dependency — even if the dependency is not yet projected.
3. For each admitted review artifact, emit a `Review` with `evidenceCid`,
   `evidencePath` and `reviewScope`, and link the `ProgramVersion` with
   `reviewedBy`/`hasReview`.
4. Rule output is emitted as `Fact` with `factKind :derived` and `derivedBy`.
   Source projection facts are `:asserted`. A fact is never marked derived
   without a `Derivation` record.

Rebuild is from the root closure, not from a previous projection. A later root
that adds or revokes a fact produces a different fact set; the old root stays
rebuildable. That is the update/revocation story: history is new roots, not
edits.

## Derivation records

`kotoba/derivation/v1` requires `dataRootCid`, `ruleSetCid`, `conclusion`,
`premise`, `step` and `proofFormatVersion`. Each `InferenceStep` cites a
`ruleRef` inside `ruleSetCid` and the premises it consumed.

### Where the verifier's expected CIDs come from

The verifier does not take the data root or rule set from the derivation it is
checking. Before reading the proof, the caller pins:

- the **expected data root**: the root the caller is querying or has rebuilt
  (AC2), or a root fixed by a record the caller already trusts;
- the **expected rule set**: the rule set the caller's verifier configuration
  accepts;
- the accepted `proofFormatVersion` values (currently `kotoba/derivation/v1`).

The proof's `dataRootCid` and `ruleSetCid` are compared with those pins. If the
expectation were copied from the proof, a swapped root would compare equal to
itself and the check would prove nothing. In the conformance record the pins are
`manifest.edn :verifier-expectations :ac3`. The positive case and every AC3
negative name that one entry, and none of them carry their own copy. The
checker asserts the pins are the CIDs of the stored `:ac3/data-root` and
`:ac3/rule-set` blocks (`lang/form-ontology.edn :derivation :expected-inputs`).

### Re-verification

The verifier fetches both blocks by the **expected** CIDs, checks that the
sha2-256 of the bytes gives the CID, decodes the DAG-CBOR and checks that it
re-encodes to the same bytes. It then recomputes the derivation. Every premise
must be a fetched fact or the conclusion of an earlier step. Every `ruleRef`
must be an `id` in the fetched rule set. Each step must re-apply. A step cites
an earlier step's conclusion as `[:step i]`, and `i` must be smaller than its
own index.

**The submitted steps must reach the conclusion.** There must be at least one
step, and the last submitted step must conclude the Derivation's conclusion
(`:derivation :steps-reach-conclusion`). Independent saturation of the fetched
facts under the fetched rules must also contain the conclusion. It is a second
check, never a substitute: a proof whose steps do not reach the conclusion is
rejected even when the conclusion is derivable. The checks run in the fixed order of
`:derivation :rejection-order` and stop at the first failure, so each
rejection has one reason.

There are two AC3 positives. `positive/type_inheritance_derivation.edn` has one
step (x type Artifact). `positive/type_inheritance_two_step.edn` reaches x type
Resource through x type Artifact. The AC3 negatives are a positive proof with
exactly one prover-side field changed (`:mutation`, with `:base` naming the
positive). The verifier side stays the same, and each change is
rejected with its own reason:

| Case | Changed field | Reason |
| --- | --- | --- |
| `negative/swapped_data_root.edn` | `dataRootCid` → `:ac3/other-data-root` (a real stored block) | `:derivation/data-root-mismatch` |
| `negative/swapped_rule_set.edn` | `ruleSetCid` → `:ac3/other-rule-set` (a real stored block) | `:derivation/rule-set-mismatch` |
| `negative/swapped_premise.edn` | premise 1 → `ProgramVersion subClassOf Document` | `:derivation/premise-mismatch` |
| `negative/unknown_proof_format.edn` | `proofFormatVersion` → `kotoba/derivation/v2` | `:derivation/unknown-proof-format` |
| `negative/rule_outside_rule_set.edn` | step 0 `ruleRef` → `type-inheritance/v2` | `:derivation/rule-not-in-rule-set` |
| `negative/empty_steps.edn` | one-step positive, `step` → `[]` (conclusion still derivable) | `:derivation/conclusion-not-reached-by-steps` |
| `negative/missing_middle_step.edn` | two-step positive, step 0 removed; the remaining step cites `[:step 0]`, itself | `:derivation/step-premise-not-established` |

### Block store and how the CIDs were made

Every CID a case fetches is computed from bytes stored in `blocks.edn`. The
bytes are strict DAG-CBOR: map keys sorted by encoded length, then bytewise;
minimal integer heads; links as tag 42. The hash is sha2-256 and the CID is
CIDv1 in lowercase base32. `bb scripts/check-form-ontology-conformance.bb gen`
encodes `blocks-source.edn` and writes `blocks.edn`, and `check` regenerates it
and requires byte equality. On 2026-12-02 Kubo 0.41.0 cross-checked all 11 blocks
independently by two routes: `ipfs block put` on the raw bytes, and
`ipfs dag put` re-encoding the dag-json view. Both gave the same CID for every
block (`lang/form-ontology-conformance/evidence-20261201.edn`, `:revision-20261202`). Definition CIDs are
frozen payload-v2 vectors from `lang/code-identity-vectors.edn`. They are cited,
not fetched.

The first rule is deliberately small: `type-inheritance/v1`
(`?x rdf:type ?sub`, `?sub rdfs:subClassOf ?super` ⇒ `?x rdf:type ?super`),
which is the ProgramVersion ⊑ Artifact example in KOTOBA-985.

A `Derivation` proves only the stated rule application over the stated data and
rules. It does not prove the source program correct, the rules sound, the
reviewer authorized, or the definition executable.

## Verification layers

| Layer | Checks | Guarantee | Does not prove |
| --- | --- | --- | --- |
| L0 bytes/CID | block CID/digest, IPLD Schema shape for Form, declared required-field checks | bytes are the addressed bytes; forms have the pinned shape | checked Kotoba, DefCID, authority |
| L1 projection determinism | rebuild fact set from root + mapping + vocabulary | same inputs give same facts; updates/revocations visible as a new root | the mapping is the right ontology |
| L2 derivation re-verification | recompute `Derivation`; negative controls swap root/rules/premises | the stated derivation is valid for the stated inputs | rule soundness, source truth |
| L3 program proof connection | future binding to DefCID, typed KIR semantics, SIR/machine-code proofs (KOTOBA-963..965) | deferred | KIR/SIR/target equivalence |

This is the "which layer and guarantee scope" record the issue asks for. L3 is
named so the DefCID chosen here is the same one those proofs will bind; this
spec does not claim that binding yet.

## Acceptance mapping

- **AC1 program version + review query**: `positive/program_version_review_query.edn`.
  The root (`:ac1/data-root`) holds two ProgramVersions, both named `acme/main`.
  DefCID A is the `:dependencies-two` vector and has two sealed dependencies.
  DefCID B is the `:pure-const` vector and has none. Each has its own review
  evidence block, with a different CID, path and scope. A query by each DefCID
  returns only that version's dependencies and the reviews scoped to it. The
  result is the same under every entry order. Version entries and review
  entries are permuted independently, which gives 4 runs. The checker confirms
  the 4 runs feed 4 distinct inputs, including versions-only reversed and
  reviews-only reversed. The root keys versions by
  DefCID and reviews by evidence CID, so its CID does not depend on the order
  in the source. Each evidence path resolves inside its evidence block to a
  statement scoped to that DefCID. Five deliberately wrong queries are caught.
  - selecting by display name alone returns 2 rows: `:query/ambiguous-selection`
  - joining reviews by display name: `:query/foreign-review-evidence`
  - joining dependencies by display name: `:query/foreign-dependency`
  - taking the first display-name match (depends on version order): `:query/order-dependent`
  - pairing the i-th version with the i-th review (depends on review order
    relative to version order, so only independent permutations expose it):
    `:query/order-dependent`
- **AC2 deterministic rebuild and revocation**: `positive/deterministic_rebuild.edn`.
  Rebuilding the same root gives the same fact set. The update root
  `:ac2/update-root` is accepted through `:projection :update-check`. The
  expected revocation row is pinned to `[DefCID B, kotoba:validTo, 2026-11-30]`.
  The rebuilt new facts must contain it. The old facts must not contain it, no
  other DefCID may gain a `validTo`, and the update may change nothing else. A
  fact set that merely differs is not a revocation. Three stored update roots,
  each linking the old root, are rejected:
  - B only renamed: `:update/revocation-missing` (`negative/update_rename_only.edn`)
  - the `validTo` lands on A: `:update/revocation-on-other-version`
    (`negative/update_revokes_other_version.edn`)
  - B revoked and renamed: `:update/unexpected-change`
    (`negative/update_revoke_and_rename.edn`)
- **AC3 derivation re-verification**: `positive/type_inheritance_derivation.edn`
  and `positive/type_inheritance_two_step.edn`, plus the seven negatives in the
  table above, all bound to
  `:verifier-expectations :ac3`.
- **AC4 layer/guarantee record**: `lang/form-ontology.edn`
  `:verification-layers` and `:boundary`, and this note.
- **Boundary**: `negative/form_cid_as_defcid.edn`.

## Implementation scope

This issue is design + conformance record only. `lang/form-ontology.edn`
`:implementation-scope` marks the owner as **needs-owner-assignment** and lists
candidate repos (kotoba host/IPLD+datom ingest, kcp/Kotobase query surface,
network-awai-apex/Awai surface, amu typed KIR/DefCID producer). Naming the
implementer and the first slice is a separate decision; no product code changes
are part of this draft.

## Non-goals

No payload-v3, no Definition CID change, no product implementation of the
projection, query or verifier (the checker's reference algorithms make the
fixtures executable; they are hosted tooling, not the implementation), no
authority or execution admission from a CID, no full OWL reasoning or SHACL
conformance claim, no production deploy, no Linear status change.
