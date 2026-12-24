# Agent rules

## Product introduction and performance evidence

Describe Kotoba as the language at the heart of a modern Lisp machine in
development: programs as data, composable forms and a system people can
understand are central to its Lisp heritage. Amu owns compilation, Kototama
the execution contract and AIUEOS the OS direction. Distinguish aspirations
such as live system modification from functionality established by code.

The 2026-10-15 Apple M4 Embench observation is 0.80× C execution time over
19 translated ports for one compiler snapshot and one sample per workload;
the measured path includes audited algorithm substitutions. It is not a
released-toolchain result, a certified score or a universal speed ranking.
Keep those limits beside the comparison and link the audit:
https://kotoba-lang.org/blog/embench-c-parity-20261015/.
Do not claim that all targets, the complete machine, or independent-user
release qualification are ready based on this observation.

## Extension discovery

Discover published Kotoba skills and MCP definitions through
https://github.com/kotoba-lang/kotoba/tree/main/lib/kotoba.kotobaRegistry and its `index.json`/`llms.txt`.
Read a pinned entry and verify its checksum before installation. The extension
catalog is separate from signed CID language package admission; runtime tools
and west pins retain their owning repository's authority. See
`docs/adr/ADR-kotoba-extension-registry-reference.md`.

## Q9 uses whole-component Kotoba / Amu selfhost only

The machine authority is `lang/q9-migration.edn`; the current owner decision
(2026-10-22) is `docs/adr/ADR-kotoba-amu-selfhost-only.md`. It supersedes the
hosted runtime permissions in the earlier whole-component Q9 contract.

- Migrate a complete namespace/deployable component: every public export and
  its transitive Kotoba source closure. A predicate, decision core or
  caller-precomputed scalar shadow is not migration progress.
- Keep native mechanisms behind explicit capability/provider imports. Do not
  shrink the component to avoid a missing language or backend feature; mark
  that migration blocked.
- Final source is canonical `.kotoba`. CLJC/CLJS source and host adapters
  are migration inputs to port and retire; `.clj`, `.cljc` and `.cljs` may
  remain only as a local reference oracle under a project-root `oracle/`
  holding an `ORACLE.edn` (owner decision 2026-11-06, JUN-579). CLJK and EDN
  are retained as reader syntax sugar (owner decisions 2026-10-29 and
  2026-11-06, JUN-579; supersedes the 2026-10-22 "CLJK is not retained"
  wording): each sugar spelling must desugar to the same canonical Kotoba form
  and mint the same Definition CID as its pure `.kotoba` spelling. Equivalence
  is asserted by `lang/surface-equivalence-corpus.edn`, with a negative control
  per pair. Native entry so far (amu#1848): a lone `check FILE.cljk` and
  `definition-cids FILE.cljk`; compile, run, lock and project routes are
  `.kotoba` only, and `.edn` has no native entry yet.
  Dated measurement evidence under `docs/evidence/` may keep the reproduction
  scripts it was measured with, including `.clj` and `.cljs`: they are
  evidence, not source, and never enter a build, test, packaging or runtime
  closure (owner decision 2026-12-05, KOTOBA-1023 D3).
- Every target uses the qualified Amu selfhost-built Kotoba and Amu CLI for
  source checks, project builds, packaging and execution. `--jvm-free` alone
  does not qualify the compiler or exclude Node/NBB/C.
- Build, test, parity and soak closures must not depend on NBB, KBB,
  Clojure, Java/JVM, GraalVM, Node, a C compiler/loader/runtime, or wrappers
  invoking them. Record actual process traces and compiler generations.
  `package.json` scripts that call such tools are oracle routes and are named
  `oracle:*` (owner decision 2026-12-05, KOTOBA-1023 D4). `site:build:cljk`
  keeps its name as the owner-retained comparison build below. Any other case
  is listed with its reason in `native/repo-layout-exceptions.edn`. amu checks
  this rule and the `oracle/` rule above in the `native-typed` job
  (`native/src/kotoba/lang/repo_layout.kotoba`).
- Port oracle behavior to Kotoba/native or selfhost-produced Wasm, retaining
  content-addressed golden vectors and historical observations as evidence.
  Do not retain a hosted oracle as a required comparison route.
- Unsupported routes, missing native policy tooling and lock failures stay
  blocked. Do not replace missing component behavior with a smaller slice or
  silently fall back. CDCI has only the Amu selfhost and Kotoba native gates;
  both and their controller use loaderless `x86_64-linux-static` ELF.
- Kotoba and AIUEOS stay a Kotoba / Amu selfhost-only Lisp machine, language and
  compiler (owner decision 2026-11-07, AWAI-160). Apps and OS features are built
  first in `.cljc` as Otehon, which may use NixOS and other stacks, and are used
  later as an oracle for the selfhost implementation under the rules below. See
  network-awai-apex ADR 0026 D18. Otehon never enters a native route.
- Generated targets (owner decision 2026-11-07, JUN-949,
  `docs/adr/ADR-target-portable-canonical-form.md`): routes other than Amu are
  official when they pass the conformance corpus, and target toolchains may run
  generated output in a separate, non-required tier. That tier never feeds the
  compiler, its build or the required gates, and is never a fallback.
- `.kotoba` is headed to a pure form: IPLD-representable data, one spelling per
  meaning, and identity from the Definition CID rather than names. Selfhost
  admits `lam`, `app` and `ref` (amu#1854). Clojure-shaped `.kotoba` stays admitted
  until the migration is complete. That migration and the target stages are
  deferred for now (owner decision 2026-11-07, JUN-950).


## Local reference oracle (owner decision 2026-10-29, JUN-579 / JUN-588; C and Python added 2026-11-06)

The legacy cljk / JVM / nbb reference route (kotoba-sema, osaho, the nbb
`definition-cids`, `.cljk` test suites) may be run on a developer machine as a
one-off **measurement oracle**, to obtain reference values (KIR, Definition
CIDs, outputs) when porting a construct or checking cljk/edn-sugar vs pure
`.kotoba` equivalence.

- Record the exact command, tool versions, inputs and outputs as data
  (evidence, with the date); keep downloads minimal and say what was fetched.
- It never enters a gate verdict, a build, packaging or a runtime path, and
  is never a fallback or a required comparison route; a native result must
  not silently fall back to it. In CI it may run only as described in the
  CI-exception and hosted-tooling items below (oracle jobs for `.cljc`
  languages; hosted tooling for the listed languages). The CDCI ban on
  JVM/nbb (JUN-290) was withdrawn on 2026-11-17.
- A reference value is evidence of the reference's behavior. It is not proof
  that a native implementation is correct, and a mismatch is reported, not
  forced to agree.
- The oracle languages are nbb, JVM, C, Python, Basilisp, jank and Fennel (owner decision
  2026-11-06; Hy replaced by Basilisp 2026-11-07): the old reference implementations and
  prototypes in those languages. The same rules apply
  to every use, including a Workflow subagent running one on a developer machine: one-off,
  dated evidence, never in gate verdicts, builds or runtime paths. As an oracle job in CI,
  only the `.cljc` languages below are allowed; C, Python and Fennel are local-only as an
  oracle and may appear in CI only as hosted tooling (canonical: the language-by-context
  table in `com-junkawasaki/root/AGENTS.md`).
- Every language that supports `.cljc` is also an oracle language (owner decision 2026-11-07), for
  example Clojure, ClojureScript, ClojureCLR, Babashka, Squint, Cherry, ClojureDart, jank, Clojerl, Lokke
  and Phel. The unverified candidate table is `docs/oracle-cljc-dialects-20261107.md`; confirm the tool
  version, feature key and `.cljc` handling at first use and record it.
- CI exception (owner decision 2026-11-07; relaxes the "never in CI" and CDCI JVM/nbb wording above for
  oracle use only): JVM, nbb, Babashka and every other `.cljc` language above may run in CI as oracle jobs. Keep each in its own job, named
  and reported as an oracle. Native build, gates, packaging and runtime must not depend on it, and a
  native result must not silently fall back to it. Making an oracle job a required check is a separate
  owner decision; until then it is not required. The ban on JVM, nbb, Babashka and GraalVM in CI for any
  other purpose (JUN-290) was withdrawn by owner decision 2026-11-17 (see `com-junkawasaki/root/AGENTS.md`,
  CDCI section); the native-closure and no-silent-fallback conditions above still apply to those tools.
- Hosted CI tooling (owner decision 2026-11-19, JUN-974; canonical text: the language-by-context table in
  `com-junkawasaki/root/AGENTS.md`): Basilisp, the JVM family and every other `.cljc`-capable tool, C, Python
  and Fennel may run as hosted CI tooling in any job, including native-workflow check, gate-support and
  diagnostic scripts. Such a script may orchestrate or inspect but must not replace a native check; artifacts
  and gate verdicts are still produced and verified by Kotoba / Amu native tools. These tools are not part of
  the native compile, build, packaging or runtime closure, and a native result must not silently fall back to
  them. Hosted-tooling jobs are not required checks until the owner decides.
- `scripts/oracle-stage-cljc.py SRC DEST` stages a copy of a tree with `.cljk` renamed to `.cljc` (or the extension
  recorded in `cljk-origin.edn`) so the JVM, Babashka and Basilisp can read it. It is a byte stager for local one-off
  oracle runs and for the non-required oracle job `oracle-cljc.yml` (KOTOBA-354); see `docs/oracle-stage-cljc.md`.
- Policy and plan: ADR `adr-2611071200-cljk-oracle-cljc-standard` (com-junkawasaki/root `90-docs/adr/`), tracked in
  Linear JUN-579 and JUN-967 to JUN-973. cljk sources follow standard cljc; cljc itself is not customised. Moving
  the `:kotoba/*` namespace attribute-map keys to a quoted spelling (JUN-967 to JUN-969) is a plan, not yet
  implemented; until then a JVM run stops on `{:kotoba/export [...]}`.
- Before a selfhost refactor of a cljk component, take its reference values first from the JVM and
  node (nbb) oracles (owner decision 2026-11-07). Hand an oracle the source as `.cljc`; Basilisp reads
  `.cljc` with the `:lpy` feature key and does not read the `.cljk` extension. Record versions,
  inputs and outputs with the date.
- CLJK stays as a reference oracle source and is treated as CLJC-equivalent for oracle runs (owner
  decision 2026-11-07, JUN-579): `#?(:kotoba …)` selects the Kotoba branch, `#?@` is not read, and an
  oracle is handed the source as `.cljc`. The route stays `.kotoba`; native input rules are unchanged
  (CLJC/CLJS/CLJ refused natively, CLJK sugar only through the existing entries) and native `.cljc`
  acceptance is not pursued. This replaces the earlier 2026-11-07 wording that made it the target.
  Where the code disagrees, the code is the state and the disagreement is reported.

## Shared agent rule

All agents follow this contract. Old inventories, receipts and ADRs record
past state; they do not prove current native qualification or grant permission
for a production cutover or stopping existing services. Preserve unrelated WIP.

## Site transition: retain the CLJK route (owner 2026-11-05, KOTOBA-160)

The owner explicitly requested resolving native site generation and publishing
JUN-851 while retaining the current CLJK route because native validation is
still insufficient. Preserve `site/generate.cljk`, its dependencies and its
explicit build entry for independent comparison and recovery during this
transition. A local, explicitly selected CLJK comparison build is permitted;
record its command, tool versions, pinned inputs and output hashes separately.
The native path must not invoke it or fall back to it, and CLJK success must
not be reported as native qualification. This scoped site instruction does
not restore JVM/NBB in CI or change other products' native-only contracts.

## Native site delivery boundary (KOTOBA-160, 2026-11-05)

The site's default build is the explicit macOS ARM64 native builder documented
in `site/native/BUILD.md`; source/data pins and negative controls are required.
The previous Workers Builds Node/NBB automatic build/deploy trigger is removed
for the native cutover. There is no qualified Linux CI replacement yet (the
Linux workflow below generates a full candidate but is a non-required
diagnostic and never deploys); the
local native build, route/DOM observer and refusal controls cover this release,
while automated cloud rebuilding and other native targets remain unqualified.
Keep the owner's explicitly retained local `site:build:cljk` route independent.
Neither generation nor publication may silently select it as a fallback.

Site deploys (`site:deploy`, `site/native/publish_site.py`) run only on the
owner's explicit instruction (owner decision 2026-12-05, KOTOBA-1023 D6). The
global instruction to deploy after a merge when a repository has a deploy step
does not apply to this site: a merge that changes site inputs stays undeployed
until the owner asks.

## Linux site observation (KOTOBA-160, 2026-11-05)

The Linux workflow is a bounded native diagnostic: immutable static Amu ELF,
native execution/refusals and actual producer-source compilation. It neither
reinstates the retired hosted build nor claims a qualified native release
controller. Python only stages bytes and observes the native processes.

As of 2026-12-05 (KOTOBA-1019) `.github/workflows/native-site-linux.yml` runs
two matrix profiles. `release-source` observes native verdicts and refusals.
`current-source` also generates the complete Linux site candidate in a cgroup
(4 CPUs, 8 GiB, no swap) and runs the hosted check scripts `check_docs.py`,
`verify_site.py`, `compare_native_candidate.py`, `qualify_linux.py`,
`check_release_failures.py` and `qualify_cloudflare_build.py` (the 1200 s
Cloudflare budget and the stage budgets in `site/native/BUILD.md`). Neither is
a required check, and neither deploys. While `current-source` is a
diagnostic and not a required check, these hosted scripts may decide its
pass/fail. Before it becomes a required check, its verdicts move to Kotoba /
Amu native tools, as JUN-974 requires for gates (owner decision 2026-12-05,
KOTOBA-1023 D5).

Full Linux rendering, the native controller, locale/catalog and byte parity
remain explicit qualification requirements before automatic release. There
is no production deploy step, npm install or CLJK fallback in this diagnostic;
the existing local CLJK build/source/dependencies must remain intact.

CI checks on `main` (owner decision 2026-12-05, KOTOBA-1023 D1 and D2):
`site-release-observation` (`.github/workflows/native-site-release-observation.yml`)
and `native-typed` run on every pull request and are required checks.
`linux-native-observation (current-source)` stays path-filtered and not
required. Its Cloudflare 20-minute timing verdict is the separate,
non-required `cloudflare-20m-timing` job, because runner speed alone moves
it. Treating a slow runner's timing as inconclusive, and shortening
`locale_generation` itself, are tracked in JUN-1443.
