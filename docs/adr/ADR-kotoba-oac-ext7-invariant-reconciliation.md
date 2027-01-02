# ADR — Reconcile Core `kotoba/oac/v1` `invariant` with `kotoba#1532` ext7 Proposed Extension Forms

- Status: **Proposed** (`proposalOnly: true`, `grantsAuthority: false`, `Data != Authority`)
- Date: 2027-01-02
- Primary key: `kotoba-lang/kotoba-lang:docs/adr/ADR-kotoba-oac-ext7-invariant-reconciliation.md`
- ADR Registry: `lang/adr-registry.edn` (**unbound** while `Proposed`; Rule 11 binding to the next available numeric ID—currently `ADR-0002`—occurs upon ratification/merge without renaming this file)
- Tracking: Linear `KOTOBA-1151` (parent `KOTOBA-1034`, cross-ref `KOTOBA-1144`, `KOTOBA-1123`), Bot item `item:1936`
- Builds on:
  - `docs/adr/ADR-typed-mts-osdk-lowering-and-capability-kit.md` (`ADR-0001`, `lang/typed-mts-osdk.edn`, `:accepted` 2027-01-01)
  - `docs/lang/ontology-as-code.md` (`kotoba/oac/v1`, `lang/specs/ontology-as-code.kotoba`, `lang/ontology-as-code.kotoba`, `lang/ontology-as-code-docs.kotoba`)
  - `lang/pure-form.edn`, `lang/pure-form.ipldsch`, `lang/guest-grammar.edn`, `lang/form-ontology.edn`
  - Merged proposal source: `kotoba-lang/kotoba#1532` (`dc3849d8602d9ce0ea924793d9a2626e5e9f67ad`, `docs/ADR-kotoba-oac-7-extension-forms.md`, `examples/oac-ext7/`)
  - Origin vertical slice: `network-awai/network-awai-apex#741` (`KOTOBA-1144`)
- Additive draft schema & conformance suite (this PR):
  - `lang/oac-ext7-reconciled-proposed.edn`
  - `lang/oac-ext7-reconciled-proposed.ipldsch`
  - `lang/oac-ext7-reconciled-conformance/manifest.kotoba`
  - `scripts/check-oac-ext7-reconciled.bb`

> **Lifecycle notice (`owner-gates-policy` rule 8 / `KOTOBA-238`):** This ADR is strictly **`Proposed`**. It MUST NOT be promoted to `Accepted` without deterministic ontology evaluation, Rule 11 numeric ADR ID binding in `lang/adr-registry.edn`, and satisfaction of every acceptance condition below. Nothing in this ADR grants execution, network, deploy, or merge authority (`Data != Authority`).

---

## Context

`kotoba-lang/kotoba#1532` (merged `dc3849d86`) captured the 7 proposed S-Form extension forms from `network-awai/network-awai-apex#741` (`state-machine`, `invariant`, `policy-rule`, `schema-constraint`, `ast-guard`, `capability-contract`, `conformance-vector`) inside `examples/oac-ext7/` and explicitly left core language files untouched because the authoritative definitions live here in **`kotoba-lang/kotoba-lang`**.

Direct inspection of `kotoba-lang/kotoba-lang` confirms the exact facts below:

1. **Core `kotoba/oac/v1` already defines `(invariant ...)`** with a different slot shape than `kotoba#1532` ext7:
   - `lang/ontology-as-code.kotoba` (lines 809–905): **17** declarations.
   - `lang/ontology-as-code-docs.kotoba` (lines 317–353): **7** declarations.
   - Core clauses (`docs/lang/ontology-as-code.md` §3.1, §6.1): `(:layer :L0|:L1|:L2)`, `(:severity :reject)`, `(:code :oac/...)`, `(:meaning "...")`.
   - Observed validator state: `scripts/check-ontology-as-code-conformance.bb` collects `invariant` into `:invariants` and `validate-decl` currently returns `nil` (no clause validation yet); `native/src/kotoba/lang/ontology_as_code.kotoba` checks `(= head "invariant")` in `declaration-head-allowed?`.
   - `kotoba#1532` ext7 (`examples/oac-ext7/schema-proposed.edn`): `(:kind <kw>)`, `(:target-machine <sm-kw>)`, `(:severity :hard-fail)`, `(:statement "...")`.
2. **All other 6 ext7 heads (`state-machine`, `policy-rule`, `schema-constraint`, `ast-guard`, `capability-contract`, `conformance-vector`) have zero head collision** with `kotoba/oac/v1` (`lang/specs/ontology-as-code.kotoba` §3.1 closed 20-head set).
3. **Core `kotoba/oac/v1` conformance manifest is CID-sealed** (`scripts/check-ontology-as-code-conformance.bb` notes `site/native/ontology_page.kotoba` seals `lang/ontology-as-code-conformance/manifest.kotoba` into the v1 discovery manifest CID). Therefore, additive proposed extension profiles follow the `inc-ripo` pattern (`lang/oac-ext7-reconciled-proposed.*` + `lang/oac-ext7-reconciled-conformance/` + `scripts/check-oac-ext7-reconciled.bb`), leaving all existing core files untouched.
4. **`:restricted-mts` forbidden token SSOT already exists**:
   - `lang/typed-mts-osdk.edn` line 145: `:restricted-mts :forbidden-tokens ["globalThis" "node:" "fetch" "import("]`.
   - `lang/typed-mts-osdk.edn` line 136: `:inputs :pure-form :forbidden-heads [:while :set! :js* :eval]`.
   - `lang/typed-mts-osdk.edn` line 150: `:lowering-contract :ambient-forbidden ["globalThis" "node:fs" "node:path" "fetch" "import()"]`.
   - `kotoba-lang/amu` `tools/typed-mts/restricted.mts` line 16 mirrors `RESTRICTED_FORBIDDEN_TOKENS = ["globalThis", "node:", "fetch", "import("]`.
   - By contrast, `kotoba#1532` `examples/oac-ext7/fixtures/valid-egress-and-approval.kotoba` declares `:banned-api "fetch("`, which is narrower than `"fetch"` (it would miss aliasing such as `const f = fetch; f(...)`).
5. **Amu SourceMap contract already exists**: `lang/typed-mts-osdk.edn` lines 154–160 defines v3 SourceMap (`.mts.map`), `:input-span ":form/r span (tag, s, n, k, kids, span, data)"`, `:tsc-flags ["--noEmit" "--strict"]`, and `:diagnostic-classes [:user-source-error :generated-wrapper-error]`.
6. **`lang/pure-form.edn` and `lang/pure-form.ipldsch` require zero changes**: every ext7 form encodes as an ordinary `Call` / `Tagged` node over existing IPLD Data Model kinds with zero new reader tokens or DAG-CBOR tags.

---

## Design Decisions for All 6 Ratification Questions

All six decisions below are evaluated under the canonical criteria weights from `design-default@2026-12-18.2` (`verified-goal-throughput: 4`, `reversibility: 3`, `canonical-source-alignment: 3`, `impact-containment: 2`, `operational-simplicity: 1`, `cost-performance: 3`; non-cost max = **130**).

> **Honest measurement notice (`AWAI-18` / `JUN-1841`):** Comparative wall-time, RSS, and maintenance-cost measurements across all options do not yet exist, so `cost-performance` (`w = 3`, max contribution = `30`) is recorded strictly as **`null` (`unmeasured`)**—never coerced to `0`. Every decision below is **`proposalOnly: true`** and **`grantsAuthority: false`**. Because every non-cost gap exceeds `30`, no `0..10` `cost-performance` score can flip any winner (`costCanFlip = false`), though formal `design-decision-policy.mts` promotion still awaits either measured cost scores or owner confirmation.

### Q1 — `invariant` Head & Clause Overlap (`kotoba/oac/v1` vs `kotoba#1532` ext7)

- **Question:** How should core `kotoba/oac/v1` `(invariant ...)` (`:layer`, `:severity :reject`, `:code`, `:meaning`) be reconciled with `kotoba#1532` ext7's behavioral/temporal `(invariant ...)` (`:kind`, `:target-machine`, `:severity :hard-fail`, `:statement`)?
- **Options:**
  - **`A-distinct-transition-invariant` (Proposed Winner — `112/130` non-cost):** Keep core `kotoba/oac/v1` `(invariant ...)` single-shape and untouched. Introduce **`(transition-invariant <kw> ...)`** for state-machine/behavioral/temporal invariants (`:kind`, `:target-machine`, `:severity :hard-fail`, `:statement`, optional `:temporal-mode` in `#{:safety :step :bounded-liveness}`). Reject ext7-v0 behavioral clauses on the core `invariant` head with `:oac-ext7/invariant-core-clause-collision` and point authors to `transition-invariant`.
  - **`B-unified-union-on-invariant` (`72/130` non-cost):** Allow one polymorphic `(invariant ...)` head accepting either core clauses or behavioral clauses (or additive optional slots). Preserves PR `#741` spelling verbatim, but gives one head two unrelated shapes, weakens `lang/pure-form.edn` one-spelling-per-meaning discipline, and complicates native validation and `:kotoba/spec-markdown` table projection.
  - **`C-profile-gated-override` (`69/130` non-cost):** Override `(invariant ...)` strictly inside `kotoba/oac-ext7/v0-proposed` modules, forbidding mixing with core `kotoba/oac/v1` invariants. Blocks reusing core `:oac/*` invariants inside `decision-record :governed-invariants` or `spec-section :references` in the same module.

| Option | Throughput (w=4) | Reversibility (w=3) | Alignment (w=3) | Containment (w=2) | Simplicity (w=1) | Non-cost (of 130) | Cost-perf (w=3) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | :---: |
| **`A-distinct-transition-invariant`** | 8 | 9 | 9 | 9 | 8 | **112** | `null` (`unmeasured`) |
| `B-unified-union-on-invariant` | 6 | 6 | 5 | 5 | 5 | 72 | `null` (`unmeasured`) |
| `C-profile-gated-override` | 5 | 6 | 4 | 7 | 5 | 69 | `null` (`unmeasured`) |

- Gap: `112 - 72 = 40 > 30` (`costCanFlip = false`).
- **Migration alias note:** Ext7 v0 modules (e.g., `kotoba#1532` `examples/oac-ext7/fixtures/*.kotoba` and `network-awai-apex#741`) deterministically rewrite `(invariant <id> ...)` carrying `:target-machine` to `(transition-invariant <id> ...)`. Core `kotoba/oac/v1` invariants carrying `:layer`/`:code`/`:meaning` stay completely unchanged and can coexist in the same `(ontology ...)` module.

### Q2 — `conformance-vector` Placement (Inline vs Sibling File)

- **Question:** Should `conformance-vector` declarations live inline inside ontology `.kotoba` modules or in sibling `*-conformance.kotoba` / `*_vectors.kotoba` files?
- **Options:**
  - **`A-sibling-conformance-file` (Proposed Winner — `112/130` non-cost):** Require `conformance-vector` declarations in sibling `*-conformance.kotoba` or `*_vectors.kotoba` files (matching every existing suite in `kotoba-lang/kotoba-lang`: `lang/*-conformance/`). Adding or updating test vectors does NOT churn the ontology module's `:cid/ontology` / `:cid/source-form` CID.
  - **`B-inline-in-ontology-module` (`66/130` non-cost):** Keep vectors inline inside ontology modules. Every new test vector mutates the module block CID and inflates schema blocks.
  - **`C-dual-inline-or-sibling` (`67/130` non-cost):** Permit both placements. Doubles loader/checker branching and weakens CID stability guarantees.

| Option | Throughput (w=4) | Reversibility (w=3) | Alignment (w=3) | Containment (w=2) | Simplicity (w=1) | Non-cost (of 130) | Cost-perf (w=3) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | :---: |
| **`A-sibling-conformance-file`** | 8 | 9 | 9 | 9 | 8 | **112** | `null` (`unmeasured`) |
| `C-dual-inline-or-sibling` | 6 | 6 | 4 | 5 | 3 | 67 | `null` (`unmeasured`) |
| `B-inline-in-ontology-module` | 6 | 5 | 4 | 4 | 7 | 66 | `null` (`unmeasured`) |

- Gap: `112 - 67 = 45 > 30` (`costCanFlip = false`).

### Q3 — `policy-rule :condition` & `state-machine` / `transition-invariant` `:kind` Vocabulary

- **Question:** Should `policy-rule :condition` and `state-machine` / `transition-invariant` `:kind` use a hardcoded global closed enum in core, profile-registry-declared keywords, or a full declarative expression AST?
- **Options:**
  - **`A-profile-registry-keywords` (Proposed Winner — `107/130` non-cost):** Each domain profile declares its own finite, versioned closed set of `:condition` and `:kind` keywords (e.g., via `:policy-conditions` / `:state-machine-kinds` / `:transition-invariant-kinds` in the profile schema), verified closed-world at L1. Avoids hardcoding `egress`/`approval` into core while deferring a full declarative expression AST until `>= 3` production vertical slices provide real requirements.
  - **`C-full-expression-ast-now` (`60/130` non-cost):** Define a general expression AST now. Premature before `>= 3` slices exist; risks unbounded evaluation or undecidable bounded model checking.
  - **`B-hardcoded-core-enum` (`51/130` non-cost):** Freeze `egress` and `approval` keywords in core. Forces core schema edits for every new domain.

| Option | Throughput (w=4) | Reversibility (w=3) | Alignment (w=3) | Containment (w=2) | Simplicity (w=1) | Non-cost (of 130) | Cost-perf (w=3) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | :---: |
| **`A-profile-registry-keywords`** | 8 | 9 | 8 | 8 | 8 | **107** | `null` (`unmeasured`) |
| `C-full-expression-ast-now` | 5 | 4 | 6 | 4 | 2 | 60 | `null` (`unmeasured`) |
| `B-hardcoded-core-enum` | 4 | 4 | 3 | 4 | 6 | 51 | `null` (`unmeasured`) |

- Gap: `107 - 60 = 47 > 30` (`costCanFlip = false`).

### Q4 — Aligning `ast-guard` with `lang/typed-mts-osdk.edn` `:restricted-mts` (Single Source of Truth)

- **Question:** How should `ast-guard` relate to `lang/typed-mts-osdk.edn` `:restricted-mts :forbidden-tokens` (`["globalThis" "node:" "fetch" "import("]`) and `kotoba-lang/amu` `tools/typed-mts/restricted.mts`?
- **Options:**
  - **`A-restricted-mts-ssot-tighten` (Proposed Winner — `116/130` non-cost):** **`lang/typed-mts-osdk.edn` `:restricted-mts :forbidden-tokens` remains the single mandatory ambient-JS baseline SSOT.** `ast-guard` is strictly **additive/monotonically tightening**: it may declare `:baseline-ref :restricted-mts` and add domain-specific banned API patterns (e.g., `"verdict-problem"`) with explicit `:replacement-capability`, and any `ast-guard` attempting to exempt/allow/override a baseline token (e.g., `"fetch"`, `"globalThis"`, `"node:"`, `"import("`) or weaken `:severity` away from `:error` fails closed with `:oac-ext7/ast-guard-weakens-restricted-mts`. Narrower patterns such as `"fetch("` may be declared only as documentation/replacement-capability refinements atop the baseline `"fetch"` ban—never as a substitute for `"fetch"`.
  - **`C-independent-separate-lists` (`56/130` non-cost):** Keep both lists independent. Invites silent drift (`"fetch"` vs `"fetch("`) and duplicated scanners.
  - **`B-replace-restricted-mts` (`35/130` non-cost):** Replace `:restricted-mts` with per-module `ast-guard` rules. Allows modules to omit ambient-JS bans—repeating the exact omission failure class observed in `KOTOBA-1128`.

| Option | Throughput (w=4) | Reversibility (w=3) | Alignment (w=3) | Containment (w=2) | Simplicity (w=1) | Non-cost (of 130) | Cost-perf (w=3) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | :---: |
| **`A-restricted-mts-ssot-tighten`** | 9 | 9 | 9 | 9 | 8 | **116** | `null` (`unmeasured`) |
| `C-independent-separate-lists` | 5 | 5 | 3 | 3 | 6 | 56 | `null` (`unmeasured`) |
| `B-replace-restricted-mts` | 3 | 3 | 2 | 2 | 4 | 35 | `null` (`unmeasured`) |

- Gap: `116 - 56 = 60 > 30` (`costCanFlip = false`).

### Q5 — `schema-constraint` Placement (Top-Level vs Property-Nested Metadata)

- **Question:** Should `schema-constraint` stay a top-level declaration referencing a declared `(property ...)`, or fold into `(property ...)` metadata?
- **Options:**
  - **`A-top-level-targeting-property` (Proposed Winner — `108/130` non-cost):** Keep top-level `(schema-constraint <property-kw> ...)` targeting a declared property. Downstream profiles can tighten bounds (e.g., narrowing `:int-range` or `:enum`) without mutating base `(property ...)` declarations or churning the base module's `:cid/ontology` CID.
  - **`B-folded-into-property-meta` (`74/130` non-cost):** Nest constraint clauses directly inside `(property ...)`. Simpler for single-module definitions, but forces duplicating or mutating base properties when refining across profiles.
  - **`C-dual-inline-and-top-level` (`60/130` non-cost):** Support both spellings. Violates single-spelling-per-meaning (`lang/pure-form.edn`) and requires precedence rules.

| Option | Throughput (w=4) | Reversibility (w=3) | Alignment (w=3) | Containment (w=2) | Simplicity (w=1) | Non-cost (of 130) | Cost-perf (w=3) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | :---: |
| **`A-top-level-targeting-property`** | 8 | 9 | 8 | 9 | 7 | **108** | `null` (`unmeasured`) |
| `B-folded-into-property-meta` | 6 | 5 | 6 | 5 | 7 | 74 | `null` (`unmeasured`) |
| `C-dual-inline-and-top-level` | 5 | 6 | 3 | 5 | 3 | 60 | `null` (`unmeasured`) |

- Gap: `108 - 74 = 34 > 30` (`costCanFlip = false`).

### Q6 — Amu `:form/r` Span -> v3 SourceMap Integration (`KOTOBA-1034` Pillar 3)

- **Question:** How should source spans from all 7 extension forms integrate with Amu's v3 SourceMap pipeline (`lang/typed-mts-osdk.edn` `:source-map`)?
- **Options:**
  - **`A-reuse-form-r-v3-sourcemap` (Proposed Winner — `110/130` non-cost):** Reuse `lang/typed-mts-osdk.edn`'s existing `:source-map` v3 contract verbatim (`.mts.map`, `:form/r` span `(tag, s, n, k, kids, span, data)`, `tsc --noEmit --strict`, `:user-source-error` vs `:generated-wrapper-error`). Every emitted declaration derived from the 7 extension forms maps `(generatedLine, generatedCol) -> (sourceLine, sourceCol)` in `.kotoba`; unmapped segments remain `:generated-wrapper-error`.
  - **`B-custom-sidecar-span-json` (`54/130` non-cost):** Maintain a separate prototype span JSON format beside v3 SourceMap. Duplicates reverse-mapping logic and diverges from `kotoba-lang/amu` `tools/typed-mts/`.
  - **`C-defer-span-tracking` (`46/130` non-cost):** Drop spans for extension forms. Violates `KOTOBA-1034` Pillar 3 and `kotoba#1532` acceptance condition #3.

| Option | Throughput (w=4) | Reversibility (w=3) | Alignment (w=3) | Containment (w=2) | Simplicity (w=1) | Non-cost (of 130) | Cost-perf (w=3) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | :---: |
| **`A-reuse-form-r-v3-sourcemap`** | 9 | 8 | 9 | 8 | 7 | **110** | `null` (`unmeasured`) |
| `B-custom-sidecar-span-json` | 4 | 5 | 3 | 5 | 4 | 54 | `null` (`unmeasured`) |
| `C-defer-span-tracking` | 3 | 4 | 2 | 4 | 8 | 46 | `null` (`unmeasured`) |

- Gap: `110 - 54 = 56 > 30` (`costCanFlip = false`).

---

## Reconciled Extension Form Table (`kotoba/oac-ext7/v1-proposed`)

| # | Form Head | Layer | Core `kotoba/oac/v1` Collision? | Placement | Required Clauses |
| ---: | --- | --- | --- | --- | --- |
| 1 | `state-machine` | Design | None (new head) | Ontology `.kotoba` | `:kind`, `:states`, `:initial-state`, `:terminal-states` |
| 2 | `transition-invariant` | Design | None (renamed from ext7-v0 `invariant`) | Ontology `.kotoba` | `:kind`, `:target-machine`, `:severity` (`:hard-fail`), `:statement` |
| 3 | `policy-rule` | Policy | None (new head) | Ontology `.kotoba` | `:effect`, `:action`, `:condition`, `:rationale` |
| 4 | `schema-constraint` | Spec | None (new head) | Ontology `.kotoba` | `:kind` (+ range/enum/const clauses) |
| 5 | `ast-guard` | Static | None (new head; tightens `:restricted-mts`) | Ontology `.kotoba` | `:banned-api`, `:reason`, `:replacement-capability`, `:severity` (`:error`) |
| 6 | `capability-contract` | Impl boundary | None (complements `:kotoba/Capability`) | Ontology `.kotoba` | `:brand-symbol`, `:mint-function`, `:enforces-invariants`, `:raw-bypass-forbidden` (`true`) |
| 7 | `conformance-vector` | Verification | None (new head) | Sibling `*-conformance.kotoba` / `*_vectors.kotoba` | `:kind`, `:description`, `:expect-allow`, `:expected-code` |

Core `kotoba/oac/v1` `(invariant <kw> (:layer :L0|:L1|:L2) (:severity :reject) (:code :oac/...) (:meaning "..."))` remains **completely unchanged** and may coexist with `(transition-invariant ...)` inside the same ontology module.

---

## Non-Breaking Boundaries

- Zero edits to `lang/pure-form.edn`, `lang/pure-form.ipldsch`, `lang/guest-grammar.edn`, `lang/form-ontology.edn`, `lang/ontology-as-code.kotoba`, `lang/ontology-as-code-docs.kotoba`, `lang/ontology-as-code-conformance/manifest.kotoba`, `lang/typed-mts-osdk.edn`, or `lang/adr-registry.edn`.
- Zero changes to `payload-v2` Definition CIDs (`lang/code-identity.edn`), elaboration contract versions, or vendored copies (`lang/vendored-copies.edn`).
- Zero new runtime dependencies (`KOTOBA-262`). Zero `.sh` or `.mjs` scripts.
- `Data != Authority`: declaring any of the 7 forms confers zero runtime, network, deploy, or merge authority.

## Acceptance Conditions for Promotion (`Proposed` -> `Accepted`)

This ADR stays **`Proposed`** until all of the following are satisfied:

1. **Ratification & Rule 11 binding**: Decisions Q1–Q6 approved via owner/ontology evaluation (`KOTOBA-238` / `design-decision-policy.mts`), and this ADR bound to the next sequential numeric ID in `lang/adr-registry.edn` (currently `ADR-0002`, zero file rename).
2. **Downstream sync**: `kotoba-lang/kotoba` `examples/oac-ext7/` (follow-up to `#1532`) adopts `transition-invariant` + sibling vector placement + `:restricted-mts` tightening, or records an explicit counter-decision.
3. **Amu v3 SourceMap round-trip**: `kotoba-lang/amu` `tools/typed-mts/` maps `tsc --noEmit --strict` diagnostics from emitted `.mts` back to exact `.kotoba` `(line, column)` spans across all 7 forms (with unmapped negative control classified `:generated-wrapper-error`).
4. **Native validator parity**: Amu-checked native validator covers the additive extension profile once promoted out of `:proposed`.
5. **Production vertical slices**: At least 3 production vertical slices pass dual lowering parity in CI.

## Sources

- `kotoba-lang/kotoba#1532` (`dc3849d8602d9ce0ea924793d9a2626e5e9f67ad`): `docs/ADR-kotoba-oac-7-extension-forms.md`, `examples/oac-ext7/schema-proposed.edn`, `examples/oac-ext7/schema-proposed.ipldsch`, `examples/oac-ext7/validate.mts`, `examples/oac-ext7/fixtures/valid-egress-and-approval.kotoba`
- `kotoba-lang/kotoba-lang`: `lang/pure-form.edn`, `lang/pure-form.ipldsch`, `lang/guest-grammar.edn`, `lang/form-ontology.edn`, `lang/ontology-as-code.kotoba`, `lang/ontology-as-code-docs.kotoba`, `lang/typed-mts-osdk.edn`, `lang/adr-registry.edn`, `docs/lang/ontology-as-code.md`, `scripts/check-ontology-as-code-conformance.bb`, `native/src/kotoba/lang/ontology_as_code.kotoba`
- `kotoba-lang/amu`: `tools/typed-mts/restricted.mts`
- `network-awai/network-awai-apex#741` (`KOTOBA-1144`)
- `com-junkawasaki/west-manifest`: `design-default@2026-12-18.2` weights (referenced via `lang/typed-mts-osdk.edn`)
