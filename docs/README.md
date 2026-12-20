# Kotoba documentation

Kotoba is a capability-safe language for untrusted AI-written code.
Deny-by-default: a program can only touch what it was granted. This page is
the stable entrance to its documentation; the repository root README remains
the project overview. Hosted billed deploy is not live.

Localized GitHub start paths (one job: install and compile) live under
[docs/i18n](i18n/README.md). Those pages are machine translations;
English remains the source of record. Published site start cards for
[हिन्दी](https://kotoba-lang.org/hi/),
[தமிழ்](https://kotoba-lang.org/ta/),
[简体中文](https://kotoba-lang.org/zh-Hans/),
[العربية](https://kotoba-lang.org/ar/),
[Українська](https://kotoba-lang.org/uk/),
[Español](https://kotoba-lang.org/es/), and
[Français](https://kotoba-lang.org/fr/)
are unchanged.

## Whole-stack architecture

[Roles and dependency diagrams](stack-architecture.md),
[composition spec](../lang/stack-architecture.edn),
[Japanese presentation](presentations/kotoba-lisp-machine.ja.md), and
[refactor procedure](stack-refactor-procedure.md) describe the Lisp-machine
architecture while keeping owner contracts and qualification evidence separate.

## Choose a path

| I want to… | Start here | Then read |
|---|---|---|
| install Kotoba and run a program | [Getting started](getting-started.md) | [Tooling reference](reference/tooling.md), [LSP setup & diagnostics](tooling/lsp-setup.md), [DefCID / KSL2 package registry](tooling/package-registry-ksl2.md), [Canonical formatter & linter](tooling/formatter-linter.md), [Async capability I/O & 4-head stdlib](tooling/async-capability-io.md) |
| learn the language surface | [Language reference](reference/language.md) | [Option/result](lang/option-result-guide.md), [records](lang/record-cookbook.md) |
| learn how Amu compiles and runs Kotoba step by step | [Amu compiler course](learn/amu/README.md) · [日本語](learn/amu/README.ja.md) | [Runnable examples](learn/amu/examples/README.md), form, IPLD, Unison-inspired identity, Kototama VM, and performance |
| understand expressiveness and the limits of safety checks | [Computability and safety](lang/computability-and-safety.md) ([日本語](lang/computability-and-safety.ja.md)) | [Effect and runtime authority](lang/logic-authority.md), [fuel model](lang/fuel-model.md) |
| understand physical costs, IPLD and execution layout | [Physical model and IPLD](lang/physical-model-and-ipld.md) ([日本語](lang/physical-model-and-ipld.ja.md)) | [Value identity and handles](adr/ADR-kotoba-cid-handle-cap-runtime.md), [native execution domains](adr/ADR-native-execution-domains.md), [IPLD layout & schema optimization ADR (`KOTOBA-984`)](adr/ADR-kotoba-ipld-layout-and-schema-optimization.md) ([empirical evidence](evidence/kotoba-984-ipld-layout-comparison-20261214/README.md)) |
| compare Kotoba / Awai disk format, IPLD file format, E2EE query, and L5 OSDK/MCP research | [Disk format / filesystem research (2026-12-01)](disk-format-filesystem-research-20261201.md) | [Public research page (EN)](https://kotoba-lang.org/research/disk-format-filesystem-20261201/) · [日本語版](https://kotoba-lang.org/ja/research/disk-format-filesystem-20261201/) · [Empirical evidence E1–E4 & L5 PoC](evidence/disk-format-research-20261201/README.md) |
| compare 12 Ontology-as-Code / Action models, Inc and openai/math evidence, security and distributed-compute positioning | [OaC 12-model comparison (2026-12-20, 日本語)](oac-12-model-comparison-inc-atg-20261220.ja.md) | [Public research page (EN)](https://kotoba-lang.org/research/ontology-as-code-12-models-20261220/) · [日本語版](https://kotoba-lang.org/ja/research/ontology-as-code-12-models-20261220/) |
| compare Git/worktree disk and search, SQLite FTS5 vs awaifs-wal v2 A/B, 4-layer enforcement, and OaC integration | [Git / worktree disk research (2026-12-20, 日本語)](git-worktree-disk-oac-research-20261220.ja.md) | [Public research page (EN)](https://kotoba-lang.org/research/git-worktree-disk-oac-20261220/) · [日本語版](https://kotoba-lang.org/ja/research/git-worktree-disk-oac-20261220/) |
| read the Kotoba S-form Ontology-as-Code specification (`kotoba/oac/v1`, KOTOBA-985) | [Ontology-as-Code spec](lang/ontology-as-code.md) | [S-form core vocabulary](../lang/ontology-as-code.kotoba), [S-form examples](../lang/ontology-as-code-examples.kotoba), [Form ontology & derivation](lang/form-ontology-and-derivation.md) |
| compare OpenSandbox vs Cloudflare Sandbox and study Kotoba / Amu selfhost Fast Sandbox design (`:kotoba.fast-sandbox/v1`, KOTOBA-1041) | [Fast Sandbox research (2026-12-14, 日本語)](fast-sandbox-research-20261214.ja.md) | [Kotoba / Amu Fast Sandbox design (日本語)](kotoba-amu-fast-sandbox-design-20261214.ja.md), [S-form Fast Sandbox ontology](../lang/fast-sandbox-ontology.kotoba), [Measured evidence F0–F4 / G1–G5](evidence/fast-sandbox-20261214/README.md) |
| read the additive Inc/RIPO ontology profile (`kotoba/oac-inc-ripo/v1`, proposed) | [Inc/RIPO OaC profile](lang/ontology-as-code-inc-ripo.md) | [Profile vocabulary](../lang/ontology-as-code-inc-ripo.kotoba), [conformance suite](../lang/ontology-as-code-inc-ripo-conformance/manifest.kotoba) |
| study ontology-based design for Kotoba / AIUEOS: semantic・kinetic・dynamic, semantic compiler, WNFS semantics, S-expression mapping | [Ontology research (2026-12-05, 日本語)](ontology-semantic-kinetic-dynamic-research-20261205.ja.md) | — |
| decide where ontology belongs: Kotoba incidence vs Mithril vocabulary, OSDK object/link/action vs Inc / IPLD | [Ontology placement (2026-12-05, 日本語)](ontology-placement-kotoba-mithril-inc-20261205.ja.md) | — |
| implement a compiler or runtime | [Semantics SSoT](lang/semantics-ssot.md) | [grammar](../lang/guest-grammar.edn), [surface status](../lang/surface-status.edn), [conformance](../lang/conformance/manifest.edn) |
| evaluate readiness honestly | [Maturity and comparison](maturity.md) | [coverage evidence](lang/coverage.edn), [engineering model](system-dynamics/kotoba-lang-maturity.md), [stack maturity OSDK (日本語)](stack-maturity-osdk/README.ja.md) |
| review the 15 October 2026 Embench comparison | [Embench methodology audit](benchmarks/embench-methodology-audit-20261015.md) | [source article](https://kotoba-lang.org/blog/embench-c-parity-20261015/), [reproduction package](https://github.com/kotoba-lang/amu/tree/72e59fa97288f8fd881bd014b65a66ae35a3d03d/bench/embench/reproduce-20261015/) |
| run a reference oracle (JVM, Babashka, Basilisp) on `.cljk` sources | [Oracle staging shim](oracle-stage-cljc.md) | [`.cljc` dialect candidates](oracle-cljc-dialects-20261107.md), [JVM sample of `lib/`](oracle-lib-jvm-sample-20261107.md) |
| discover agent skills or MCP tools | [Kotoba Registry](https://github.com/kotoba-lang/kotoba-registry) | [Extension registry ownership](adr/ADR-kotoba-extension-registry-reference.md) |

Generated lookup surfaces: [CLI](generated/cli.md),
[standard library](generated/stdlib.md),
[diagnostics](generated/diagnostics.md), and
[release binding](generated/release.md). The generated references and
[`search-index.edn`](search-index.edn) come from machine authorities; run
`kbb --backend sci scripts/generate-docs-reference.cljk --check` to detect drift.

## What is normative?

Kotoba deliberately separates language meaning from implementation and
assurance. The machine-readable routing table is
[`docs/authority-map.edn`](authority-map.edn).

| Contract | Authority |
|---|---|
| language meaning | [`docs/lang/semantics-ssot.md`](lang/semantics-ssot.md) |
| admitted forms | [`lang/guest-grammar.edn`](../lang/guest-grammar.edn) |
| implemented, partial, and excluded surface | [`lang/surface-status.edn`](../lang/surface-status.edn) |
| source-file classification | [`kotoba-core-contracts/lang/profile.edn`](https://github.com/kotoba-lang/kotoba-core-contracts/blob/main/lang/profile.edn) |
| package and lock contract | [`kotoba-core-contracts/lang/package.edn`](https://github.com/kotoba-lang/kotoba-core-contracts/blob/main/lang/package.edn) |
| compiler, launcher, installation, releases | [`kotoba-lang/kotoba`](https://github.com/kotoba-lang/kotoba) |
| signed release admission | [`kotoba-lang/release`](https://github.com/kotoba-lang/release) |

An ADR explains why a decision was made. It is not automatically the current
reference. When an ADR and a machine-readable authority differ, follow the
authority and file the drift as a documentation defect.

## Documentation contract

Documentation changes must keep all of these true:

1. Every reader path above has one stable start page.
2. Normative ownership is explicit; moved contracts are not copied back.
3. Relative links in the checked document set resolve.
4. Grammar, surface, and elaboration profile versions agree.
5. Maturity claims name their axis. Contract maturity, documentation maturity,
   operational reliability, ecosystem adoption, and production SLOs are not
   interchangeable.
6. Generated references match their authorities, and a missing release/profile
   binding blocks the public default instead of selecting a convenient version.

Run the executable documentation gate:

```sh
kbb --backend sci scripts/check-docs.cljk
```
