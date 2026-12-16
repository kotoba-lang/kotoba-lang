<!-- Generated from lang/sonzai.kotoba (Ontology CID: bafyreibthn5ck2mbpaxzj4rygasdnpwvk3m3a5pbe6aekm5xt2s3ps2lf4); DO NOT EDIT BY HAND. -->
# Sonzai (`kotoba.sonzai/v1`) Ontology SDK & S-Expr Type Specification

> Generated deterministically from canonical pure Kotoba S-form SSOT [`lang/sonzai.kotoba`](../../lang/sonzai.kotoba) (Ontology CID: `bafyreibthn5ck2mbpaxzj4rygasdnpwvk3m3a5pbe6aekm5xt2s3ps2lf4`, DAG-CBOR bytes: `36519`). Do not edit by hand; regenerate via `node tools/sonzai-codegen.mts --write`.

- **Module**: `kotoba.sonzai.core` · **Schema**: `kotoba/oac/v1` · **Sonzai Version**: `kotoba.sonzai/v1`
- **Status**: `:proposed` · **As-Of**: `2026-12-16` · **Issue**: `KOTOBA-985` · **Authority**: `kotoba-lang/kotoba-lang`

## 1. Primitives & IPLD Scalars (12 Types)

| Type Tag | IPLD Kind | Arrow Type | Meaning |
| --- | --- | --- | --- |
| `:sonzai/Nil` | `:null` | `null` | Nullable unit value inside IPLD lists and map entries; bare top-level nil is refused by lang/pure-form.ipldsch. |
| `:sonzai/Bool` | `:bool` | `bool` | Boolean truth value (not an integer; bool-is-a-type-not-a-number). |
| `:sonzai/I64` | `:int` | `int64` | Exact signed 64-bit integer in [-(2^63), 2^63 - 1] encoded without IEEE-754 double rounding. |
| `:sonzai/F64` | `:f64` | `float64` | Finite IEEE-754 binary64 encoded as 8 big-endian bytes under pure-form tag f64; NaN and infinities are refused. |
| `:sonzai/F32` | `:bytes` | `float32` | Columnar IEEE-754 binary32 scalar stored as 4-byte sequence; refused in payload-v2 DefCID. |
| `:sonzai/Decimal128` | `:bytes` | `decimal128` | Exact 128-bit decimal encoded as 16-byte signed two's-complement little-endian integer; refused in payload-v2 DefCID. |
| `:sonzai/String` | `:string` | `utf8` | Valid UTF-8 text string. |
| `:sonzai/Bytes` | `:bytes` | `binary` | Finite immutable byte sequence. |
| `:sonzai/Keyword` | `:kw` | `utf8` | Canonical keyword identifier represented under pure-form tag kw without leading colon. |
| `:sonzai/Symbol` | `:sym` | `utf8` | Canonical symbol identifier represented under pure-form tag sym. |
| `:sonzai/Iri` | `:string` | `utf8` | RFC 3987 Internationalized Resource Identifier; never conflated with a CID or ambient capability. |
| `:sonzai/Iso8601Date` | `:string` | `date32` | ISO-8601 calendar date YYYY-MM-DD or UTC timestamp string for immutable provenance and validity windows. |

## 2. Disjoint Typed CID Links (10 Kinds)

| CID Kind | Codec | Multihash | Meaning |
| --- | --- | --- | --- |
| `:cid/source-form` | `:dag-cbor` | `:sha2-256` | CIDv1 of a pure Kotoba S-form block conforming to lang/pure-form.ipldsch. Addresses source shape only. |
| `:cid/ontology` | `:dag-cbor` | `:sha2-256` | CIDv1 of a canonical closed Kotoba OaC ontology module block. Addresses schema data only; never grants authority. |
| `:cid/definition-v2` | `:dag-cbor` | `:sha2-256` | Sealed payload-v2 Definition CID over checked typed KIR per lang/code-identity.edn. |
| `:cid/admission` | `:dag-cbor` | `:sha2-256` | Admission CID binding definition-cid, typed-interface, effect-row, allowed-effects, fuel, and max-depth. |
| `:cid/value` | `:dag-cbor` | `:sha2-256` | Value CID of a canonically encoded typed value or admitted ObjectType instance. |
| `:cid/evidence` | `:dag-cbor` | `:sha2-256` | CIDv1 of an immutable evidence or verification artifact block paired with an IPLD path. |
| `:cid/rule-set` | `:dag-cbor` | `:sha2-256` | CIDv1 of a finite versioned deterministic RuleSet block. |
| `:cid/data-root` | `:dag-cbor` | `:sha2-256` | CIDv1 of an immutable SonzaiStore snapshot root; branches and scenarios advance via new roots. |
| `:cid/derivation` | `:dag-cbor` | `:sha2-256` | CIDv1 of a re-verifiable pure computation or rule Derivation record. |
| `:cid/receipt` | `:dag-cbor` | `:sha2-256` | CIDv1 of an immutable Action execution receipt binding action ID, base/next data-root CIDs, intersected capabilities, and verdict. |

## 3. S-Expression Compound & Effect Types (10 Types)

| Type Tag | IPLD Kind | Meaning |
| --- | --- | --- |
| `:sonzai/Call` | `:list` | S-expression list form (head arg1 arg2 ...) lowered as IPLD list over nullable Form elements. |
| `:sonzai/Vector` | `:vec` | Ordered homogeneous or heterogeneous S-expression vector [...] lowered under pure-form tag vec. |
| `:sonzai/FormSet` | `:set` | Closed finite unordered set #{...} canonically sorted by encoded DAG-CBOR element bytes under tag set. |
| `:sonzai/FormMap` | `:map` | Canonical key-value S-expression map {...} sorted by encoded DAG-CBOR key bytes under tag map. |
| `:sonzai/Record` | `:map` | Closed or open named-field product schema mapping keyword fields to typed S-expression schemas. |
| `:sonzai/Union` | `:union` | Finite tagged or untagged sum type admitting values conforming to at least one declared member type. |
| `:sonzai/Option` | `:union` | Algebraic optional value (:option T) distinguishing explicit :some/:none or nullable representation without silent null coercion. |
| `:sonzai/Result` | `:union` | Algebraic fallible value (:result T E) carrying typed :ok payload or typed :err error code. |
| `:sonzai/EffectRow` | `:set` | Closed finite set of semantic named effect operations sealed into Definition CID. |
| `:sonzai/CapabilitySet` | `:set` | Finite set of least-privilege capability keywords intersected with host grants before execution. |

## 4. Interfaces (3)

| Interface | Extends | Properties | Invariants | Meaning |
| --- | --- | --- | --- | --- |
| `:sonzai/TypedEntity` | `:kotoba/ContentAddressed` | `:sonzai/api-name`, `:sonzai/display-name` | `:sonzai/pure-form-only`, `:sonzai/cid-kind-separation` | Content-addressed typed ontology schema or entity carrying an explicit API name and CID. |
| `:sonzai/PureComputation` | - | `:sonzai/api-name`, `:sonzai/effect-row`, `:sonzai/authority-source` | `:sonzai/data-neq-authority` | Deterministic effect-free computation producing reproducible derivations with zero authority. |
| `:sonzai/AuditableExecution` | `:kotoba/ContentAddressed` | `:sonzai/receipt-required`, `:sonzai/authority-source`, `:sonzai/capabilities` | `:sonzai/data-neq-authority`, `:sonzai/two-phase-action-protocol` | Capability-gated state transition emitting an immutable :cid/receipt across VALIDATE_ONLY and VALIDATE_AND_EXECUTE phases. |

## 5. Ontology SDK Runtime & Computation Classes (12)

| Class | Identity Kind | Required Properties | Meaning |
| --- | --- | --- | --- |
| `:sonzai/ObjectType` | `:kotoba/Keyword` | `:sonzai/api-name`, `:sonzai/display-name`, `:sonzai/plural-display-name`, `:sonzai/primary-key`, `:sonzai/title-property`, `:sonzai/field-schema` | Immutable ObjectType schema binding primary key, title property, and typed S-expression record fields. |
| `:sonzai/InterfaceType` | `:kotoba/Keyword` | `:sonzai/api-name`, `:sonzai/display-name`, `:sonzai/field-schema` | Polymorphic structural contract shared across multiple Sonzai ObjectTypes. |
| `:sonzai/LinkType` | `:kotoba/Keyword` | `:sonzai/api-name`, `:sonzai/source-object-type`, `:sonzai/target-object-type`, `:sonzai/cardinality`, `:sonzai/foreign-key-property` | Typed directed or incidence-backed relationship connecting two Sonzai ObjectTypes. |
| `:sonzai/ValueType` | `:kotoba/Keyword` | `:sonzai/api-name`, `:sonzai/display-name`, `:sonzai/field-schema` | Reusable constrained S-expression scalar, record, union, or CID-kinded value type definition. |
| `:sonzai/ObjectSet` | `:cid/data-root` | `:sonzai/api-name`, `:sonzai/base-data-root-cid` | Lazy immutable collection handle over admitted ObjectType instances anchored at a :cid/data-root. |
| `:sonzai/QueryOp` | `:kotoba/Keyword` | `:sonzai/api-name`, `:sonzai/query-predicate` | Pure deterministic filter, link traversal (searchAround), sort, and bound operation over an ObjectSet. |
| `:sonzai/AggregateOp` | `:kotoba/Keyword` | `:sonzai/api-name`, `:sonzai/aggregate-op`, `:sonzai/aggregate-field` | Deterministic reduction (:count, :sum, :min, :max, :weighted-bp, :geometric-mean) over an ObjectSet. |
| `:sonzai/FunctionType` | `:cid/definition-v2` | `:sonzai/api-name`, `:sonzai/effect-row`, `:sonzai/authority-source` | Pure computational function registered in SonzaiStore with empty effect row and :pure-no-authority. |
| `:sonzai/ActionType` | `:kotoba/Keyword` | `:sonzai/api-name`, `:sonzai/display-name`, `:sonzai/action-modes`, `:sonzai/authority-source`, `:sonzai/receipt-required`, `:sonzai/effect-row`, `:sonzai/capabilities` | 2-phase capability-gated state transition contract supporting VALIDATE_ONLY and VALIDATE_AND_EXECUTE. |
| `:sonzai/ExecutionReceipt` | `:cid/receipt` | `:sonzai/receipt-cid`, `:sonzai/api-name`, `:sonzai/action-verdict`, `:sonzai/base-data-root-cid`, `:sonzai/next-data-root-cid`, `:sonzai/capabilities`, `:sonzai/ambient-authority-minted` | Content-addressed immutable proof of Action validation or execution, never minting ambient authority. |
| `:sonzai/Derivation` | `:cid/derivation` | `:sonzai/derivation-cid`, `:sonzai/api-name`, `:sonzai/input-cid`, `:sonzai/output-cid` | Re-verifiable record of a pure FunctionType computation linking input and output value CIDs. |
| `:sonzai/DriverTarget` | `:cid/ontology` | `:sonzai/api-name`, `:sonzai/driver-target-kind`, `:sonzai/target-path`, `:sonzai/ontology-cid` | Active OaC codegen driver target stamping generated Design, Implementation, and Test artifacts with source Ontology CID. |

## 6. Link Relations (7)

| Relation | Domain | Range | Cardinality | Meaning |
| --- | --- | --- | --- | --- |
| `:sonzai/object-implements` | `:sonzai/ObjectType` | `:sonzai/InterfaceType` | `:many-to-many` | Binds an ObjectType to the InterfaceTypes whose fields and invariants it satisfies. |
| `:sonzai/link-connects-source` | `:sonzai/LinkType` | `:sonzai/ObjectType` | `:many-to-one` | Connects a LinkType to its source ObjectType. |
| `:sonzai/link-connects-target` | `:sonzai/LinkType` | `:sonzai/ObjectType` | `:many-to-one` | Connects a LinkType to its target ObjectType. |
| `:sonzai/object-set-of-type` | `:sonzai/ObjectSet` | `:sonzai/ObjectType` | `:many-to-one` | Typed binding between an immutable ObjectSet and its element ObjectType. |
| `:sonzai/action-emits-receipt` | `:sonzai/ActionType` | `:sonzai/ExecutionReceipt` | `:one-to-many` | Links every validated or executed ActionType invocation to its causal ExecutionReceipt. |
| `:sonzai/function-produces-derivation` | `:sonzai/FunctionType` | `:sonzai/Derivation` | `:one-to-many` | Links a pure FunctionType computation to its deterministic Derivation proof. |
| `:sonzai/driver-projects-ontology` | `:sonzai/DriverTarget` | `:kotoba/Module` | `:many-to-one` | Traces each generated Design, Implementation, or Test artifact back to its canonical OaC module. |

## 7. Fail-Closed Invariants (6)

| Invariant | Layer | Rejection Code | Meaning |
| --- | --- | --- | --- |
| `:sonzai/pure-form-only` | `:L0` | `:oac/non-pure-form-syntax` | All canonical Sonzai ontology sources MUST conform strictly to lang/pure-form.ipldsch and lang/pure-form.edn. |
| `:sonzai/data-neq-authority` | `:L1` | `:sonzai/authority-mint-from-cid` | Data != Authority: schema membership, display names, and CID possession NEVER mint capabilities or authorization; effectful actions require :host-grant-intersection and :receipt-required true. |
| `:sonzai/two-phase-action-protocol` | `:L1` | `:sonzai/missing-validate-only-mode` | Every ActionType supporting :validate-and-execute MUST support :validate-only dry-run and execute only after passing validation with non-empty capability intersection. |
| `:sonzai/cid-kind-separation` | `:L1` | `:sonzai/cid-kind-conflation` | All 10 typed CID kinds (:cid/source-form, :cid/ontology, :cid/definition-v2, :cid/admission, :cid/value, :cid/evidence, :cid/rule-set, :cid/data-root, :cid/derivation, :cid/receipt) are strictly disjoint and never interchangeable. |
| `:sonzai/claim-requires-tcb-and-residual-risk` | `:L1` | `:sonzai/claim-incomplete-boundary` | Every BoundedClaim or SafetyClaim admitted through Sonzai MUST carry non-empty :tcb and :residual-risk vectors and forbid absolute claims. |
| `:sonzai/kotoba-296-hardware-ceiling` | `:L1` | `:sonzai/kotoba-296-hardware-conflation` | KOTOBA-296 anti-conflation ceiling: whenever strictHardwareVerified === false, hardwareGateScore MUST be 0, hardwareValidationSignoff MUST be 0, hardwareDrivers MUST be <= 15, and physical-p5-verified MUST be false. |

## 8. Kinetic Actions & Bounded Claims

| Action | Modes | Authority Source | Receipt Required | Capabilities |
| --- | --- | --- | --- | --- |
| `:sonzai/validate-ontology` | `:validate-only`, `:replay` | `:pure-no-authority` | `false` | none |
| `:sonzai/execute-typed-action` | `:validate-only`, `:validate-and-execute` | `:host-grant-intersection` | `true` | `:host/sonzai-execute`, `:host/ledger-append` |

- **Claim `:sonzai/claim-sdk-bounded-semantics`** (`:ready-bounded`): The Sonzai (kotoba.sonzai/v1) SDK enforces pure S-form syntax, 10 disjoint CID kinds, Data != Authority 2-phase action gating, and KOTOBA-296 hardware anti-conflation fail-closed across both Amu selfhost Kotoba and TypeScript runtimes.

## 9. Normative Driver Projections (4)

| Projection | Target | Route | Loss Declaration |
| --- | --- | --- | --- |
| `:sonzai/design-markdown` | `:markdown` | `/docs/lang/sonzai-sdk.md` | Markdown tables flatten structured S-form AST clauses into human-readable sections while stamping exact :cid/ontology |
| `:sonzai/osdk-ts` | `:osdk-ts` | `/docs/stack-maturity-osdk/ontology.mts` | N-ary incidence :roles and immutable DAG branch lineage are collapsed into OSDK TypeScript interfaces; KOTOBA-296 hardware ceiling and capability grant intersection remain runtime-enforced beyond static TS types |
| `:sonzai/kotoba-types` | `:kotoba-types` | `/native/src/kotoba/lang/sonzai.kotoba` | Bounded Amu document containers (<= 32 entries) represent dynamic records via keyword-indexed :document maps |
| `:sonzai/test-suite` | `:test-suite` | `/docs/stack-maturity-osdk/generated-conformance.test.mts` | Generated test cases exercise a finite deterministic positive and fail-closed negative conformance matrix |
