# Same-Condition 4-Way Cost-Performance Benchmark (`KOTOBA-1105` / `AWAI-18`, 2026-12-29)

Owner directive recorded on Bot item 1693 (`e31895`, 2026-12-29): measure all 3 alternatives (`b-sir-lowlevel-esm`, `c-squint-cljs-compile`, `d-mithril-inert-ast`) alongside `a-thin-typed-mts-lowering` under identical host, Node, TypeScript, SDK, warmup, and measured-run conditions before deciding `design-default@2026-12-18.2` `cost-performance`.

- **Proposal-only**: `proposalOnly: true`, `grantsAuthority: false`. This benchmark and score never lift `ADR-typed-mts-osdk-lowering-and-capability-kit.md` from `Status: Proposed` or change `ADR-target-portable-canonical-form.md` (`Deferred`).
- **Scope**: Read-only local use of `mithril-lang@34314cf6` inside isolated scratch (`JUN-1836`: zero writes to any mithril/GFTD repo). Zero repo dependencies added; zero `.sh`/`.mjs` files; zero secrets (`ADR-0093`).

## 1. Environment & Pinned Inputs

| Item | Exact Value |
| --- | --- |
| Host | `darwin arm64` (`25.4.0`), Apple M1 Max (10 CPUs) |
| Node.js | `v26.0.0` |
| TypeScript (`tsc`) | `Version 5.8.3` |
| OSDK packages | `@osdk/client@2.107.0`, `@osdk/api@2.107.0`, `@osdk/generator@2.107.0`, `@osdk/maker@0.103.0` |
| `kotoba-lang/amu` | `1b18b5aa706022d624b1c965ed26c67eeb786320` (`amu-full-root.macho` SHA-256 `cd8b77cd4c7d7b4d79d1d1fb1cc4932f0b5f4f02527f1d3677f1f277f9eb5465`) |
| `squint-cljs` | `0.16.216` (isolated scratch only) |
| `nbb` | `nbb v1.4.208` |
| `mithril-lang/mithril-lang` | `34314cf6df4c7a9c2dfb8d2acf3d1fe13d9b1342` (read-only scratch copy) |
| Canonical policy | `com-junkawasaki/west-manifest@3c8c5641a6d1c8326ab42c296b49692289eb4bd9` (`docs/process-cycle/ontology/design-decision-policy.mts` SHA-256 `5ffd333ed93c052a1b97dea75e003c5c436069d9a8dab7b4f841ecc5031d56da`) |
| Runs | `warmupRuns: 2`, `measuredRuns: 7` (same session, all 4 tracks) |
| Peak RSS method | `/usr/bin/time -l` `maximum resident set size` (exact bytes on macOS, separate pass per target) |

## 2. 4-Way Measured Summary Table (4 Fixtures per Track)

| Track | Compile / Emit Median Sum (ms) | Compile Peak RSS (B) | `tsc --noEmit --strict` Median Sum (ms) | `tsc` Peak RSS Max (B) | Emitted Primary Bytes (B) | SourceMap Bytes (B) | Valid Errors | E1 / E2 / E3 Probes |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| **`a-thin-typed-mts-lowering`** (CLI batch; in-proc `0.475 ms`) | `125.574` | `90,587,136` | `2,056.789` (real SDK; offline `1,554.513`) | `246,513,664` (offline `226,000,896`) | `5,274` | `3,287` | **`0`** | **3/3** (E1 `TS2353`×2, E2 `TS2322`, E3 `TS2322`×2; remap `0.056 ms`) |
| **`b-sir-lowlevel-esm`** (`js-browser`, 4 closed SIR fixtures) | `119.499` | `19,300,352` | `2,206.553` (closed SIR `--checkJs --strict`) | `253,100,032` | `560,369` | `0` | N/A (`E1005` on OSDK; `295–297` on SIR) | **0/3** (`parity.kotoba` refused with `E1005`) |
| **`c-squint-cljs-compile` (`jsdoc+shim`)** | `166.211` | `76,742,656` | `1,898.502` (real SDK `--checkJs --strict`) | `247,070,720` | `3,562` | `4,954` | **`0`** (`TS7016` without shim) | **3/3** (E1 `TS2353`+`TS2551`, E2 `TS2322`, E3 `TS2322`×2) |
| **`c-squint-cljs-compile` (`plain`, supplementary)** | `163.277` | `75,677,696` | `2,121.672` (real SDK `--checkJs --strict`) | `241,795,072` | `2,938` | `4,043` | `5` (`TS7006`×4, `TS18048`) | 3/3 (noisy: `5/4/5` errors incl. `TS7006`×3) |
| **`d-mithril-inert-ast`** (`native-esm` via `nbb`) | `1,996.818` | `191,004,672` | `1,920.966` (real SDK `--checkJs --strict`) | `242,270,208` | `3,926` | `0` | **`9`** (`TS2695`×6, `TS7006`×3) | noisy (`9/7/8` errors incl. `TS2695`/`TS7006`) |

Supplementary Track `b` / Track `d` facts recorded in `results.json`:
- Track `b` `sir-constant-main.kotoba`: `139,311 B` (compile peak RSS `18,677,760 B`), SHA-256 `8dab575bc300a77c5f10bb52e5e0fd4ebe655df0da4729a2eb0e3d419f71062e`.
- Track `b` direct OSDK refusal probe (`parity.kotoba`): `exitCode: 1`, no artifact emitted, stderr `E1005 unsupported reader syntax ':'`.
- Track `d` raw emitted files include `host-globals.mjs`, `index.mjs`, and `module-0.mjs` (renamed to `.js` inside scratch before `tsc`).
- Track `d` supplementary declaration emit (`mithril-native-declaration-program.cljc`, separate from 4-variant code emit sum): `463 B`, emit median `632.777 ms` (RSS `214,417,408 B`), `tsc --strict` median `312.683 ms` (RSS `189,530,112 B`, `0` errors; unverified against implementation body).
- Track `a` in-process lowering RSS (`process.resourceUsage().maxRSS * 1024`): `90,603,520 B` (`/usr/bin/time -l`: `90,849,280 B`).

## 3. Scope & Honesty Limits (`AWAI-18`)

- Monthly marginal hosting cost is `$0` (identical owned local / `gad` hardware) across all 4 options; scoring captures compute latency, `tsc` latency, output footprint, peak RSS, and verified-work/external-toolchain cost.
- Track `b` (`js-browser`) emits self-contained BigInt/DataView SIR modules (`export function instantiate(host)` only) and refuses `parity.kotoba` (`E1005`); its compile/`tsc`/size figures come from 4 closed SIR fixtures (`sir-task-filter`, `sir-task-create`, `sir-task-priority`, `sir-task-summary`), not OSDK client calls.
- Track `c` uses the steelmanned `jsdoc+shim` variant for rubric scoring (requiring external `squint-cljs`, `squint-cljs/core.js`, manual `js*` JSDoc, and `squint-core.d.ts`); `plain` is also measured and reported above.
- Track `d` requires `nbb`, emits `.mjs` (post-processed to `.js` in scratch), and fails `tsc --allowJs --checkJs --strict` with 9 errors on valid output (`TS2695`×6, `TS7006`×3).
- Single-host Apple M1 Max snapshot; cross-host Linux/`gad` measurements remain future work.

## 4. Pre-Registered Rubric (`kotoba.cost-performance-rubric.v1`)

Each of 5 axes scores `0..2` integer points (`0..10` total for `cost-performance`):
1. `compileLatencyMs` (CLI subprocess 4-fixture median sum): `2` if `<= 250 ms`, `1` if `<= 1000 ms`, `0` if `> 1000 ms`.
2. `tscStrictLatencyMs` (4-fixture `tsc --noEmit --strict` median sum): `2` if `<= 2000 ms`, `1` if `<= 4000 ms`, `0` if `> 4000 ms`.
3. `emittedPrimaryBytes` (4-fixture primary output bytes): `2` if `<= 10,000 B`, `1` if `<= 50,000 B`, `0` if `> 50,000 B`.
4. `peakRssBytes` (`/usr/bin/time -l` max across compile and `tsc`): `2` if `<= 268,435,456 B` (256 MiB), `1` if `<= 536,870,912 B` (512 MiB), `0` if `> 536,870,912 B`.
5. `verifiedWorkYieldAndToolchain`: `2` if valid `0` errors + `3/3` probes + `0` external runtime/shim/`.mjs` post-process; `1` if valid `0` errors + `3/3` probes with external runtime or manual JSDoc/shim; `0` if valid fails strict `tsc` or refuses OSDK pure-form.

| Option | Compile (ms / pt) | `tsc` (ms / pt) | Bytes (B / pt) | Peak RSS (B / pt) | Yield / pt | `cost-performance` (0..10) | Non-cost (of 130) | Total (`w_cost=3`, of 160) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `a-thin-typed-mts-lowering` | `125.574` / **2** | `2,056.789` / **1** | `5,274` / **2** | `246,513,664` / **2** | **2** | **9** | 112 | **139** |
| `c-squint-cljs-compile` (`jsdoc+shim`) | `166.211` / **2** | `1,898.502` / **2** | `3,562` / **2** | `247,070,720` / **2** | **1** | **9** | 67 | **94** |
| `b-sir-lowlevel-esm` | `119.499` / **2** | `2,206.553` / **1** | `560,369` / **0** | `253,100,032` / **2** | **0** | **5** | 73 | **88** |
| `d-mithril-inert-ast` | `1,996.818` / **0** | `1,920.966` / **2** | `3,926` / **2** | `242,270,208` / **2** | **0** | **6** | 41 | **59** |

Note: `a` real-SDK `tsc` (`2,056.789 ms`) crossed the pre-registered `2,000 ms` cutoff (`1` pt) while `c` (`1,898.502 ms`) and `d` (`1,920.966 ms`) stayed below it (`2` pts); thresholds were kept unchanged as pre-registered.

## 5. Canonical `evaluateDesignDecision` Verdict (`design-default@2026-12-18.2`)

Weights read verbatim from `com-junkawasaki/west-manifest@3c8c5641a6d1c8326ab42c296b49692289eb4bd9` `docs/process-cycle/ontology/design-decision-policy.mts`:
`verified-goal-throughput: 4`, `reversibility: 3`, `canonical-source-alignment: 3`, `impact-containment: 2`, `operational-simplicity: 1`, `cost-performance: 3`.

```json
{
  "decisionId": "kotoba.transpile-strategy.cost-performance",
  "criteriaSetId": "design-default@2026-12-18.2",
  "evaluatedAt": "2026-12-29T09:32:01.939Z",
  "outcome": "agent-executes",
  "ownerReason": null,
  "winner": "a-thin-typed-mts-lowering",
  "ranking": [
    "a-thin-typed-mts-lowering",
    "c-squint-cljs-compile",
    "b-sir-lowlevel-esm",
    "d-mithril-inert-ast"
  ],
  "totals": {
    "a-thin-typed-mts-lowering": 139,
    "b-sir-lowlevel-esm": 88,
    "c-squint-cljs-compile": 94,
    "d-mithril-inert-ast": 59
  },
  "requiresOwner": false,
  "autoExecute": true,
  "inputsDigest": "ea53c3689410d6b7c68b007d6de15fbb749eb754b0d889addd1b8b4fcd520f4d",
  "recomputeOk": true,
  "proposalOnly": true,
  "grantsAuthority": false
}
```

## 6. Artifact Integrity (SHA-256)

- `bench-4way.mts`: `71dd8805488e8c3ee8f7c1929fd48ec8129a5cdd3ec79c137bbd64b4dab6ff9f`
- `results.json`: `c1cbef1b371ca28ab0c711f323e01e6cf7b10e8e17d43bd28d6ab6f5f04ff712`

## 7. Reproduction

Prepare an isolated scratch directory containing:
- `$SCRATCH/amu-main`: `git archive 1b18b5aa706022d624b1c965ed26c67eeb786320 tools/typed-mts seed/bootstrap/aarch64-macos/amu-full-root.macho seed/bootstrap/aarch64-macos/root.json` from `kotoba-lang/amu` (`chmod +x` the Mach-O binary; verify SHA-256 `cd8b77cd...5465`).
- `$SCRATCH/west-manifest`: `git archive 3c8c5641a6d1c8326ab42c296b49692289eb4bd9 docs/process-cycle/ontology` from `com-junkawasaki/west-manifest`.
- `$SCRATCH/research-943` and `$SCRATCH/mithril-src-ro`: read-only copy of the 2026-12-07 comparison fixtures and `mithril-lang@34314cf6df4c7a9c2dfb8d2acf3d1fe13d9b1342`.
- `$SCRATCH/sdk-env`: exact-pinned `@osdk/api@2.107.0`, `@osdk/client@2.107.0`, `@osdk/generator@2.107.0`, `@osdk/generator-converters.ontologyir@2.107.0`, `@osdk/maker@0.103.0`, `@types/node@24.0.0`, `squint-cljs@0.16.216`, `typescript@5.8.3`, with both `@amu/task-sdk` (via `verify-real-sdk.mts`) and `@research/osdk-sdk` (compiled outside `node_modules/` then copied to `node_modules/@research/osdk-sdk`).

Then run:

```zsh
node docs/evidence/typed-mts-cost-performance-4way-20261229/bench-4way.mts \
  --amu-dir "$SCRATCH/amu-main" \
  --amu-commit "1b18b5aa706022d624b1c965ed26c67eeb786320" \
  --research-dir "$SCRATCH/research-943" \
  --mithril-src-dir "$SCRATCH/mithril-src-ro" \
  --mithril-commit "34314cf6df4c7a9c2dfb8d2acf3d1fe13d9b1342" \
  --sdk-env-dir "$SCRATCH/sdk-env" \
  --west-manifest-dir "$SCRATCH/west-manifest" \
  --west-manifest-commit "3c8c5641a6d1c8326ab42c296b49692289eb4bd9" \
  --runs 7 \
  --warmup 2 \
  --out docs/evidence/typed-mts-cost-performance-4way-20261229/results.json
```
