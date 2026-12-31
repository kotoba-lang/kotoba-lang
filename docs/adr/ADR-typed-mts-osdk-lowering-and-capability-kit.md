# ADR — typed .mts OSDK lowering と dual-boundary Capability Kit

- Status: Accepted
- Date: 2026-12-21
- Accepted: 2027-01-01
- ADR ID: ADR-0001
- ADR Registry: lang/adr-registry.edn
- Tracking: Linear KOTOBA-1034, KOTOBA-1102, KOTOBA-1105, KOTOBA-1122, related KOTOBA-238, AWAI-4602, KOTOBA-1012, KOTOBA-985, JUN-1841
- Primary key: kotoba-lang/kotoba-lang:docs/adr/ADR-typed-mts-osdk-lowering-and-capability-kit.md
- Builds on: ADR-target-portable-canonical-form.md, ADR-safe-capability-language.md, ADR-portable-effect-host-profile.md, ADR-wasi-0.3-wit-component-platform.md, ADR-kotoba-code-identity-and-abilities.md
- Research: docs/research/kotoba-osdk-ts-lowering-research-20261221.ja.md
- Specification: lang/typed-mts-osdk.edn

## Context

Kotoba は正準形を pure な IPLD form とし、定義の同一性を checked typed KIR 上の Definition CID に置く。2026-12-07 の比較研究は、.kotoba から薄い型付き .mts への lowering が OSDK-TS の型推論を tsc --noEmit --strict で検査でき、診断を元の行へ戻せることを実測した。AWAI-4602 は maker 0.103.0 の exact pin と 38 projections の zero IR drift を示し、同時に vite-plugin-oac の blockData と ontology の key mismatch が pinned 版と latest 版の双方で再現することを示した。

三つの scored DesignDecision がこの ADR の前提である。kotoba.target-branching は a-pure-single-canonical を 115 of 130 で選び、同一 source に target branch を持たせない。kotoba.transpile-strategy は a-thin-typed-mts-lowering を 112 of 130 で選ぶ。kotoba.capability-kit-security は c-dual-boundary-capability-kit を 118 of 130 で選ぶ。design-default@2026-12-18.2 の cost-performance は言語設計では未計測であり、missing-score として正直に記録する。スコアは proposalOnly であり、実行許可を与えない。

## Decision

### 1. Pure single S-Form input

入力は lang/pure-form.ipldsch と lang/pure-form.edn が定める pure form である。reader macro, #? 形式の target conditional, #?@ splice は入力に含めない。lam, app, ref は pure form の範囲で扱う。prototype dialect の while, set!, kit-* helper は canonical input ではない。amu 側の bounded desugar が pure form へ落とす場合だけ lowering の入力になる。

source block CID と Definition CID は別物である。form は lang/form-ontology.edn の boundary に従い、source form の CID は出典を指し、checked meaning の CID は lang/code-identity.edn の payload v2 が指す。generated .mts の CID はどちらでもない。

### 2. :typed-mts and :restricted-mts lowering contract

lowering は checked typed KIR から薄い .mts を出す。OSDK の WhereClause<T>, Osdk.Instance<T>, applyAction の型は @osdk/client と生成 SDK の .d.ts に委ね、Kotoba 側で再実装しない。import は exact に列挙し、ambient JavaScript, globalThis, Node 固有 import, fetch の直接参照, dynamic import() を生成物に入れない。出力拡張子は .mts であり、.mjs を出さない。

二つの profile を置く。:typed-mts は型検査と診断を主目的とする生成物であり、実行は host の admission を経る。:restricted-mts は :typed-mts に加えて forbidden token scan と capability declaration の同時検証を課す生成物である。どちらも Definition CID を主張しない。behavior parity を主張できるのは conformance corpus を通過した場合だけである。

ADR-target-portable-canonical-form.md は Priority Deferred のままである。本 ADR は S1 から S5 を完了したことにも、D1 から D7 を変更したことにもならない。typed-mts は D4 の非必須 tier に置き、Amu selfhost と Kotoba native gate を required route とする決定を変えない。

### 3. :form/r span to v3 SourceMap and tsc diagnostic reverse mapping

入力 form の span は :form/r の span として保持される。lowering は generated .mts の行と列から入力 .kotoba の行と列へ戻る v3 SourceMap を出す。tsc --noEmit --strict の diagnostic は generated position で受け、SourceMap で original position へ写す。写像できない diagnostic は generated-wrapper error として区別し、user source error として扱わない。

2026-12-07 の実測では、行対応表だけでも E1 の TS2353 と TS2551、E2 の TS2322、E3 の TS2322 の二件を元の行 13, 16, 13, 12 へ戻せた。本 ADR は列精度までを要求する。requirement は lang/typed-mts-osdk.edn の :source-map contract に置く。

### 4. Dual-boundary Capability Kit

compile-time boundary は exact imports と classification lattice である。各 effect descriptor は :public, :internal, :confidential, :restricted のいずれかを宣言する。宣言の欠落と、lattice で順位付けできない未知のラベルは fail-closed で拒否する。正本は lang/capability-catalog.edn であり、呼び出し側が分類を渡す形にしない。ADR-2607280100 D5 が求める宣言必須と一致する。

runtime boundary は host revalidation である。host は target, operation, quota, deadline, revocation, receipt を再検証する。delegation は dango の attenuation only であり、委譲する能力は発行元の交差を広げない。秘密は ADR-0093 に従い keystore に置き、生成物と log へ出さない。拒否は :capability/refused という名前の trap として返し、データとして返さない。環境要因の失敗とは区別する。OS, VM, Wasm の isolation は optional な強化として置き、言語境界の代わりにはしない。

## Conformance

規範は lang/typed-mts-osdk.edn に置く。positive parity は tsc strict 0 error, runtime parity, CID preserved を要求する。E1 は property typo statsu と titl に対する TS2353 と TS2551 の写像である。E2 は filter type mismatch に対する TS2322 である。E3 は action arg type mismatch に対する TS2322 の二件である。

security negative tests は S1 から S7 である。S1 undeclared capability, S2 missing or unknown classification, S3 ambient JavaScript, S4 reader macro, S5 tampered generated .mts の CID mismatch, S6 host revocation, quota, deadline, wrong target の :capability/refused, S7 write attempt against mithril-lang or non-owned scope refused である。

## Elaboration pipeline reflection

lang/elaboration-pipeline.edn の :vendored-consumers は resources/kotoba/lang/elaboration-pipeline.edn と ../amu/resources/kotoba/lang/elaboration-pipeline.edn を名指しする。lang/vendored-copies.edn も同じ二件を registry に置く。local vendor copy は authority と byte-match しなければならないため、本 PR で authority だけを変更すると multivector が drift する。amu 側の copy も本 PR の範囲外である。

したがって本 PR は lang/elaboration-pipeline.edn を変更しない。:typed-mts と :restricted-mts の pipeline entry, :contract-versions の扱い, :target-lowering の targets 拡張は lang/typed-mts-osdk.edn の :status :proposed として記録し、後続の vendored 同期 PR で反映する。同期 PR は authority と resources copy と amu copy を同一 commit で揃え、contract version の採番規則に従う。

## Implementation slices

本 PR は仕様と設計だけを置く。実装は後続 PR で行う。

| Slice | Owner repo | Content | Exit evidence |
| --- | --- | --- | --- |
| S-A | kotoba-lang/amu | pure form から :typed-mts lowering と v3 SourceMap 生成 | E1 から E3 の reverse mapping, negative control |
| S-B | kotoba-lang/amu | :restricted-mts の forbidden token scan と exact imports 検証 | S3, S4 の拒否 |
| S-C | kotoba-lang/kotoba | Capability Kit の compile-time classification 検証 | S1, S2 の拒否 |
| S-D | kotoba-lang/kotoba | host revalidation と :capability/refused trap | S6 の trap, receipt |
| S-E | kotoba-lang/kotoba-lang | elaboration-pipeline vendored 同期 | byte-match, grammar authority check |

## Residual risks

- 生成した .mts を直接 Node で実行する経路は host admission を迂回しうる。実行は admission 済み artifact だけに限定する運用が要る。
- @osdk/* の npm supply chain は exact pin と lockfile で固定する。floating range を置かない。
- generated .mts が改ざんされると SourceMap と CID の前提が崩れる。verify は source block CID と generated hash の照合を要求する。
- @osdk/vite-plugin-oac の blockData mismatch は上流未修正である。plugin を既定経路にしない。
- cost-performance の生計測は 2026-12-27 に `kotoba-lang/amu#2051`（`bf3a44ef`、`tools/typed-mts/benchmarks/cost-performance-20261227.json` SHA-256 `f3405e6150d5ad1719a6bdd4194559e7f7284ddb6e8f06cce7ed0faeb657072f`、`proposalOnly: true`、`grantsAuthority: false`）で記録済み。2026-12-29 の `design-default@2026-12-18.2` 正本評価（`kotoba.transpile-strategy.cost-performance`、`inputsDigest` `4bd053c9521885a79e5bfadd3c1f3b9c71f7aa358a5297d4730433c4d4055440`）は代替案の比較可能な wall-time/RSS・月額コスト区間が欠測のため `outcome: "owner-decides"` / `ownerReason: "missing-score"` を返しており、自動承認や費用対効果の結論は主張できない。

## Slice Status & Acceptance Gate Audit (2026-12-27; Accepted 2027-01-01)

上記 2026-12-21 の各セクションは初版設計記録としてそのまま保持する。KOTOBA-1102 で実リポジトリと GitHub 上の merge 済み PR・`elaboration-pipeline.edn` SHA-256・KOTOBA-238 受入条件を再監査した結果を以下に記録する。**Status は `Proposed`（`lang/typed-mts-osdk.edn` の `:status :proposed`）を維持する。**

> **2027-01-01 昇格更新 (`KOTOBA-1122`)**: 上記および以下 §1〜§5 の 2026-12-27 監査本文は履歴記録としてそのまま保持する。2027-01-01 に `KOTOBA-1122` の全 3 ゲート（`kotoba#1499`, `kotoba-lang#1075`, `amu#2061`）および前提 PR（`kotoba-lang#1069`, `amu#2054`）が `MERGED` となり、正本 `evaluateAdrTransition` が `agent-autonomous-execute` / `requiresOwner: false` / `nextState: "accepted"` を返したため、`ADR-0001` を `Status: Accepted`（`:status :accepted`）へ昇格した（詳細は下記 §6）。

### 1. Merged PRs & Slice Status

| Slice / Scope | PR | Merge commit | Merged at (UTC) | Status | Verification / Notes |
| --- | --- | --- | --- | --- | --- |
| Spec / ADR baseline | [kotoba-lang/kotoba-lang#1025](https://github.com/kotoba-lang/kotoba-lang/pull/1025) | `d60d91fb38906ad81a6e13d37acdcef7b1ab4749` | 2026-12-21T08:15:42Z | Merged | `lang/typed-mts-osdk.edn` と本 ADR の初版 |
| S-A (`:typed-mts` lowering + v3 SourceMap) | [kotoba-lang/amu#1981](https://github.com/kotoba-lang/amu/pull/1981) | `e7de972b4778920f06ea9386e63af488c2c954fd` | 2026-12-21T10:14:59Z | Merged (followed by amu#2051) | `tools/typed-mts/` で `node --test` 17 pass / 0 fail（非必須 CI `typed-mts.yml`）。初版 offline stub は E1 が `TS2561` x2 を出していたが、後続の `amu#2051` で実 `@osdk/client@2.107.0` 検証と生計測を完了 |
| S-A follow-up (Real SDK E1/E2/E3 + cost-performance) | [kotoba-lang/amu#2051](https://github.com/kotoba-lang/amu/pull/2051) | `bf3a44ef3e5310c70b35a326797e072848896ba4` | 2026-12-27T12:32:13Z | Merged | `real-sdk-evidence.json`（SHA-256 `967b4a2ac42a54b1c673c01d928a4090d0953ec37d3a5c2fa0c32c939095a804`）と `osdk-real-shape-fixture.mts`（SHA-256 `4b609f796d7fc4049bcf8e6da3c6d247bfb33456cf35330d19459f2b2eb03c75`）を exact-pinned `@osdk/client@2.107.0` + `@osdk/generator@2.107.0` + `@osdk/api@2.107.0` + `tsc@5.8.3` で検証（`node --test` 21 pass / 0 fail on Node 24 & 26）: positive-parity 0 errors + runtime parity passed、E1 `["TS2353", "TS2353"]`（`11:55`, `12:33`, `user-source-error`、`WhereClause<Task>` 5-member union による仕様差。旧規範 `["TS2353", "TS2551"]`・legacy stub `["TS2561", "TS2561"]` を置換）、E2 `TS2322`（`10:42`）、E3 `TS2322` x2（`11:40`, `11:51`）、negative control `TS9999`（`generated-wrapper-error`）。併せて `cost-performance-20261227.json`（SHA-256 `f3405e6150d5ad1719a6bdd4194559e7f7284ddb6e8f06cce7ed0faeb657072f`、Apple M1 Max darwin arm64、node v26.0.0、tsc 5.8.3、2 warmup + 7 measured runs、proposal-only / `grantsAuthority: false`）を記録: 4 fixtures `1945 B -> 5274 B .mts + 3287 B .mts.map`、median 合計 lowering `0.458 ms`・offline `tsc` `846.239 ms`・real SDK `tsc` `1860.604 ms`・SourceMap reverse-map `0.047 ms`、peak RSS lowering `90,619,904 B`・offline `tsc` max `125,845,504 B`・real SDK `tsc` max `241,483,776 B` |
| Spec/ADR audit sync | [kotoba-lang/kotoba-lang#1056](https://github.com/kotoba-lang/kotoba-lang/pull/1056) | `a9bd7c88d513c27001e984cfa02797d71a54f366` | 2026-12-27T12:07:37Z | Merged | `lang/typed-mts-osdk.edn` の `:pipeline-reflection`・`:follow-up-slices` と本 ADR の 2026-12-27 監査記録を同期 |
| S-B (`:restricted-mts` scan & integrity) | [kotoba-lang/amu#1981](https://github.com/kotoba-lang/amu/pull/1981) | `e7de972b4778920f06ea9386e63af488c2c954fd` | 2026-12-21T10:14:59Z | Merged | `restricted.mts` + `integrity.mts` が S3 ambient JS、S4 reader macro / forbidden heads、S5 tampered `.mts` CID mismatch を拒否 |
| S-C & S-D (Capability Kit & host revalidation) | [kotoba-lang/kotoba#1447](https://github.com/kotoba-lang/kotoba/pull/1447) | `34abc99bae13e862c068e76fa903328a6c3ba512` | 2026-12-21T10:37:51Z | Merged | `src/kotoba/capability_kit.cljk`・`src/kotoba/host_revalidation.cljk`・`test/kotoba/capability_kit_test.cljk`（9 tests / 89 assertions）で S1/S2/S6/S7、attenuation-only delegation、環境要因失敗の分離、ADR-0093 sealed receipts を検証 |
| S-E Part 1 (authority + local copy) | [kotoba-lang/kotoba-lang#1026](https://github.com/kotoba-lang/kotoba-lang/pull/1026) | `7149b88f789166058bf8d57a5efe51895658b199` | 2026-12-21T11:05:07Z | Merged | `lang/elaboration-pipeline.edn`、`resources/kotoba/lang/elaboration-pipeline.edn`、`lang/site-registries.kotoba` を同期（contract versions 不変） |
| S-E Part 2 (`amu` vendored sync) | [kotoba-lang/amu#1982](https://github.com/kotoba-lang/amu/pull/1982) | `ee68f4733af02e04b488a1c9fa4154ff3b82aeae` | 2026-12-21T11:34:26Z | Merged | `kotoba-lang/amu` `resources/kotoba/lang/elaboration-pipeline.edn` を SHA-256 `75f28d9a...` へ byte-match 同期。`:w1-slice :tests` の `.clj` 表記は正本からのメタデータ継承（`amu` 側実ファイルは `w1_elaboration_test.cljk`、参照コードなし） |
| 4-way cost-performance benchmark (`design-default@2026-12-18.2`) | [kotoba-lang/kotoba-lang#1069](https://github.com/kotoba-lang/kotoba-lang/pull/1069) | `8cf06e23729cc84b3c220a0f187d6a0a0bab499b` | 2026-12-29T09:45:09Z | Merged | Same-session 4-way benchmark; `winner: a-thin-typed-mts-lowering` (`139/160`), `outcome: agent-executes`, `inputsDigest: ea53c3689410d6b7c68b007d6de15fbb749eb754b0d889addd1b8b4fcd520f4d` |
| Standalone lockfile + S5 admission runner (`amu`) | [kotoba-lang/amu#2054](https://github.com/kotoba-lang/amu/pull/2054) | `1ec244c0658674fa8f5933741cbac46143d61182` | 2026-12-29T09:38:07Z | Merged | Exact-pinned `tools/typed-mts/package.json` + `pnpm-lock.yaml`, S5 `GeneratedArtifactReceipt` (`amu.typed-mts-artifact.v1`), `admit`/`run-admitted` CLI |
| Gate 1: `kotoba` S-D `host_revalidation.cljk` E2E wiring | [kotoba-lang/kotoba#1499](https://github.com/kotoba-lang/kotoba/pull/1499) | `a0ca78c75e86c1c3aa1f11e71dbe5bbe4a432747` | 2026-12-31T14:31:00Z | Merged | Exact `amu#2054` parity (`exactImportsDigest` `9a6413b73a2825cab36a1631b132b755cac7cb34d0af05184a81d97d0e9dcaed`, `manifestSha256` `0a1c3d46c251055eb7f0f695fd36f6f30491cb6ff828157ca0d65e5d0101dba5`), recursive ADR-0093 `seal-receipt`, JVM (`164/781`) & `kbb`/`nbb` (`14/222`) pass, wired into `cli_slice_runner.cljk` |
| Gate 2: numeric ADR ID registry & `ADR-0001` binding | [kotoba-lang/kotoba-lang#1075](https://github.com/kotoba-lang/kotoba-lang/pull/1075) | `bb2f24771cf551f35161f112be572a3ce4a50299` | 2026-12-31T14:14:54Z | Merged | `lang/adr-registry.edn` (`ADR-0001`, zero file renames), `scripts/check-adr-registry.bb` (`15/15` self-test, wired in `oac-spec-markdown.yml`) |
| Gate 3: `amu` `typed-mts.yml` D4 CI gate qualification | [kotoba-lang/amu#2061](https://github.com/kotoba-lang/amu/pull/2061) | `b7f92b07155ea8f15db2a44de2c26f942922d683` | 2026-12-31T14:40:41Z | Merged | `tools/typed-mts/qualification-20270101.json` (SHA-256 `270d448e4c5ab384a434706dcce6235d25735471c6b4f50e6106712b28e205b1`, `verdict: qualified-d4-non-required`), `merge_group` + concurrency + zero-`grep` Node ESM guard (`ratchet-no-broad-find-grep-du` `2 -> 0`), 13 required Amu selfhost/native checks unchanged |

補足: [kotoba-lang/kotoba-lang#1037](https://github.com/kotoba-lang/kotoba-lang/pull/1037)（`29e037a2f406a514283fa98a807bc122fd83aa12`、2026-12-24T18:06:21Z）が `lang/vendored-copies.edn` を更新し PR 検査 `scripts/check-local-vendored-copies.bb` を追加した。`elaboration-pipeline.edn` に関して drift および deferral は **0 件**（`lang/vendored-copies.edn` には無関係の 4 件の deferral が残る: `grammar/guest-grammar.edn`、`kotoba` `lib/kotoba.kotobaSema/resources/kotoba/lang/capability-catalog.edn`、`amu` `resources/kotoba/lang/capability-catalog.edn`、`amu` `resources/kotoba/lang/limits.edn`）。

### 2. Cross-repo `elaboration-pipeline.edn` SHA-256 parity (read-only verified 2026-12-27)

| Repository | Path | SHA-256 | Bytes | Result |
| --- | --- | --- | ---: | --- |
| `kotoba-lang/kotoba-lang` | `lang/elaboration-pipeline.edn` | `75f28d9a2525266746cd9c845e4a946c1683e9d1a33f6f9685b85c258af90eff` | 7,851 | Authority |
| `kotoba-lang/kotoba-lang` | `resources/kotoba/lang/elaboration-pipeline.edn` | `75f28d9a2525266746cd9c845e4a946c1683e9d1a33f6f9685b85c258af90eff` | 7,851 | Match |
| `kotoba-lang/amu` | `resources/kotoba/lang/elaboration-pipeline.edn` | `75f28d9a2525266746cd9c845e4a946c1683e9d1a33f6f9685b85c258af90eff` | 7,851 | Match |
| `kotoba-lang/kotoba` | （copy なし） | — | — | Not registered in `lang/vendored-copies.edn` |

### 3. `KOTOBA-238` Deterministic ADR Acceptance Gate Audit

| Gate / Criterion | Evidence | Verdict |
| --- | --- | --- |
| Primary key (`repo:path`, Rule 11 / `:oac/valid-adr-key`) | `kotoba-lang/kotoba-lang:docs/adr/ADR-typed-mts-osdk-lowering-and-capability-kit.md`（空白なし、owned repo、リナンバリングなし） | **PASS** |
| Linear tracking key (Rule 8) | `KOTOBA-1034`, `KOTOBA-1102`（Kotoba Labs） | **PASS** |
| Numeric ADR ID binding (`evaluateAdrTransition`: `^ADR-\d{3,10}$`) | 本ファイルは slug 命名であり数値 `ADR-<digits>` を持たない。昇格時はファイルを改名せず、Rule 11 の `repo:path` 主キーに対する自動採番 registry binding または OaC `:accepted` projection を用いる | **NOTE (required at promotion)** |
| Owner-reserved topics (`ADR_OWNER_RESERVED_TOPICS`) | 該当なし（topic 自体は `requiresOwner: false`）。`kotoba.cost-performance` の生計測は `amu#2051`（`proposalOnly: true`, `grantsAuthority: false`）で記録済みだが、`design-default@2026-12-18.2` の代替案比較 scoring は未再実行（`:winner :missing-score`, `:route :owner-decides`） | **TOPIC PASS / SCORING PENDING** |
| L1 device evidence (`requiresL1DeviceEvidence: false`) | 対象外 | **PASS (N/A)** |
| Fail-closed conformance & required CI gate (`:accepted` / `unresolvedRuleConflicts === 0`) | 実 `@osdk/client@2.107.0` E1/E2/E3/positive-parity と生 `cost-performance` 計測は `amu#2051` で完了し conformance EDN へ同期済み。ただし `amu` `typed-mts.yml` は非必須 CI、S5 改ざん検証と S-C/S-D host admission の end-to-end 接続（`:direct-node-execution-bypass` 解消）および昇格時の numeric ADR ID binding が未完 | **BLOCKED** |

**判定**: `Status: Proposed`（および `lang/typed-mts-osdk.edn` の `:status :proposed`）を維持する。

### 4. Residual Risks Verification Status

| Risk ID | Current Status | Verification / Remaining Gap |
| --- | --- | --- |
| `:direct-node-execution-bypass` | Partial | `kotoba#1447` の host revalidation と `amu#1981` の restricted scan は merge 済みだが、未 admission の直接 `node` 実行を end-to-end で遮断する host admission 境界は未接続 |
| `:osdk-npm-supply-chain-pin-drift` | Partial | `network-awai/network-awai-apex#522`（2026-12-21 merged）が `@osdk/maker@0.103.0` を exact pin し、`amu` CI が `typescript@5.8.3` を `RUNNER_TEMP` に pin 済み。`amu#2051` で isolated scratch の exact-pinned `@osdk/maker@0.103.0` / `@osdk/generator@2.107.0` / `@osdk/client@2.107.0` / `@osdk/api@2.107.0` / `typescript@5.8.3` 検証と offline `osdk-real-shape-fixture.mts` を追加したが、`tools/typed-mts/` 自体に checked-in npm lockfile はまだ無い |
| `:generated-mts-tampering-without-cid-verification` | Partial | `amu#1981` `integrity.mts` が S5（source-block-CID 対 generated hash 照合）の単体拒否を実装済み。`kotoba` S-D host admission への end-to-end 接続は未完 |
| `:vite-plugin-oac-blockdata-mismatch-unfixed-upstream` | Mitigated by architecture / Open upstream | `cloud-itonami/itonami#360`（2026-12-21 merged）が再現記録と upgrade guard を置き plugin を既定経路から除外済み。本 lowering 経路は `vite-plugin-oac` を経由しない |
| `:cost-performance-comparative-scoring-pending` | **Measured (Scoring Pending)** | `amu#2051` `tools/typed-mts/benchmarks/cost-performance-20261227.json`（SHA-256 `f3405e6150d5ad1719a6bdd4194559e7f7284ddb6e8f06cce7ed0faeb657072f`、`proposalOnly: true`、`grantsAuthority: false`）が `AWAI-18` の再現可能な生計測公開を完了。`design-default@2026-12-18.2` の重みを使った代替案比較 scoring（または `:missing-score` の明示的 owner 決定）は重みを勝手に作らず未完のまま維持 |

### 5. Exact Remaining Blockers for `Proposed -> Accepted`

`kotoba-lang/amu#2051`（`bf3a44ef`）により、実 `@osdk/client@2.107.0` での `positive-parity` / E1（`["TS2353", "TS2353"]` へ同期済み）/ E2 / E3 / 列精度 v3 SourceMap 逆写像検証と、生 `cost-performance` 計測（`cost-performance-20261227.json`）は完了した。残る blocker は以下のとおり。

1. `amu#2051` の生計測を用い、正本 policy 重みを創作せずに `design-default@2026-12-18.2` の代替案比較 scoring（`JUN-1841`）を実行して記録するか、または owner が `:missing-score` の扱いを明示決定すること。
2. S5 改ざん検証（`integrity.mts`）と S-C/S-D host admission（`kotoba#1447`）を end-to-end で接続し、`:direct-node-execution-bypass` と `:generated-mts-tampering-without-cid-verification` を解消すること。
3. `KOTOBA-238` `unresolvedRuleConflicts === 0`、numeric ADR ID registry binding（ファイルを改名せず Rule 11 の `repo:path` 主キーに対する `^ADR-\d{3,10}$` binding）、および CI gate 適格化判定（`amu` `typed-mts.yml` の扱い）を完了すること。
4. 昇格後も `ADR-target-portable-canonical-form.md` の `Priority: Deferred`（D1–D7 / S1–S5 不変）、generated `.mts` が Definition CID を主張しない境界、および Amu selfhost / Kotoba native gate を required route とする契約を維持すること。

### 6. Final Promotion Audit (`Proposed -> Accepted`, 2027-01-01, KOTOBA-1122)

`KOTOBA-1122`（Gate 1–3）および前提 PR がすべて `main` に `MERGED` であることを `gh pr view` で再確認した:

- `kotoba-lang/kotoba-lang#1069` (`8cf06e23729cc84b3c220a0f187d6a0a0bab499b`, `2026-12-29T09:45:09Z`): `winner: a-thin-typed-mts-lowering` (`139/160`), `outcome: agent-executes`, `inputsDigest: ea53c3689410d6b7c68b007d6de15fbb749eb754b0d889addd1b8b4fcd520f4d`
- `kotoba-lang/amu#2054` (`1ec244c0658674fa8f5933741cbac46143d61182`, `2026-12-29T09:38:07Z`): exact-pinned `tools/typed-mts` lockfile + S5 `GeneratedArtifactReceipt` + `admit`/`run-admitted`
- Gate 1 `kotoba-lang/kotoba#1499` (`a0ca78c75e86c1c3aa1f11e71dbe5bbe4a432747`, `2026-12-31T14:31:00Z`): `host_revalidation.cljk` S5 E2E wiring（`exactImportsDigest` `9a6413b73a2825cab36a1631b132b755cac7cb34d0af05184a81d97d0e9dcaed`, `manifestSha256` `0a1c3d46c251055eb7f0f695fd36f6f30491cb6ff828157ca0d65e5d0101dba5`）
- Gate 2 `kotoba-lang/kotoba-lang#1075` (`bb2f24771cf551f35161f112be572a3ce4a50299`, `2026-12-31T14:14:54Z`): `lang/adr-registry.edn`（`ADR-0001`, 改名なし）+ `scripts/check-adr-registry.bb`
- Gate 3 `kotoba-lang/amu#2061` (`b7f92b07155ea8f15db2a44de2c26f942922d683`, `2026-12-31T14:40:41Z`): `tools/typed-mts/qualification-20270101.json`（SHA-256 `270d448e4c5ab384a434706dcce6235d25735471c6b4f50e6106712b28e205b1`, `verdict: qualified-d4-non-required`, `ratchet-no-broad-find-grep-du` `2 -> 0`）

正本 `com-junkawasaki/west-manifest@10742f70d339aeb81d89e20596077edb5068db8a`（`OWNER_GATES_VERSION = "2026-12-31.1"`, `owner-gates-policy.mts` SHA-256 `0b8519f0404cc62c74d489548a1a69fa6baf7fa0ea6a2370292f6d139e64d54d`, `rules.data.mts` SHA-256 `83bf4c7d7cc022fa8433d807b4812e48cc34404800249621c4191748ace6b994`, `engine.mts` SHA-256 `42f55ccb08c333639a8ac5d12ff2ec4c5b2adac6ff81790a1631d4ec21b09f85`）で読み取り専用実行した結果:

- Pre-transition `Proposed` ADR SHA-256: `0ee44c9bb3954f8ab805b28ba2fa16fc3d25ad4cbe45cf37a7353094e209d5a8`
- `engine.findConflicts(buildModel(rulesJson, itemsPsv))`: `167` ルール / `2` 競合（双方 `resolution: "supersedes"`）/ **`unresolvedRuleConflicts: 0`**
- `evaluateAdrRegistry` digest: `e02f59c0613ea06895a7bec1ab6b91ec9f7cf558829ad42781dc7c4003a06b36`（`decision: "agent-autonomous-execute"`, `requiresOwner: false`, `evaluatedAt: "2026-12-31T14:46:49.325Z"`）
- Verbatim `evaluateAdrTransition` receipt:

```json
{
  "schema": "owner-gate-decision.v1",
  "scope": "codex:I-1-owner-gates",
  "version": "2026-12-31.1",
  "rule": "adr-lifecycle",
  "linearKeys": [
    "KOTOBA-238"
  ],
  "decision": "agent-autonomous-execute",
  "requiresOwner": false,
  "reasons": [
    "KOTOBA-238:ontology-controlled",
    "transition:proposed->accepted"
  ],
  "details": {
    "action": "accept-adr",
    "adrId": "ADR-0001",
    "nextState": "accepted"
  },
  "evaluatedAt": "2026-12-31T14:46:49.325Z",
  "digest": "cab0a601dbb30dbe433063f4401f7d7cd5c797c5390824daaa3ea914a1e9f4be",
  "authority": "assessment-only",
  "proposalOnly": true
}
```

#### Residual Risks & Preserved Boundaries (Honest Scope)

- **Host sandbox operational boundary**: S5 artifact verification and 6-axis host admission are wired end-to-end across `amu#2054` (`run-admitted`) and `kotoba#1499` (`host_revalidation.cljk`), **but OS-level confinement against arbitrary direct `node foo.mts` invocations outside `run-admitted` remains a host sandbox boundary (`--network=none`, read-only artifact mounts, host-enforced admission)** — residual risk is not claimed to be zero.
- **D4 non-required CI classification**: `kotoba-lang/amu` `typed-mts-conformance` remains **D4 non-required** (`qualified-d4-non-required`); ruleset `26342259`'s 13 required Amu selfhost/native checks remain unchanged, and promoting `typed-mts-conformance` to a required check remains `requiresOwner: true`.
- **Unchanged normative boundaries**: `ADR-target-portable-canonical-form.md` remains `Priority: Deferred` (D1–D7 / S1–S5 unchanged); generated `.mts` never claims a `Definition CID`; this file was not renamed (Rule 11 `repo:path` primary key with numeric binding `ADR-0001`).

**判定**: `Status: Accepted`（`Accepted: 2027-01-01`、`lang/typed-mts-osdk.edn` および `lang/adr-registry.edn` の `:status :accepted`）。

## KOTOBA-1105 Gate & Scoring Audit (2026-12-29)

上記 2026-12-21 初版と 2026-12-27 監査記録はそのまま保持する。`KOTOBA-1105` として `com-junkawasaki/west-manifest@a5bd703f42b5a94e26fee66f6550eb948b8f2571` の正本評価器（`design-decision-policy.mts`、`owner-gates-policy.mts`、`engine.mts`、`rules.data.mts`）を直接実行し、`design-default@2026-12-18.2` scoring・`KOTOBA-238` numeric ADR ID binding・`unresolvedRuleConflicts` を監査した。**`Status: Proposed`（および `lang/typed-mts-osdk.edn` の `:status :proposed`）を維持する。**

### 1. Canonical `design-default@2026-12-18.2` Scoring (`kotoba.transpile-strategy.cost-performance`)

- 正本 policy pin: `com-junkawasaki/west-manifest@a5bd703f42b5a94e26fee66f6550eb948b8f2571` (`docs/process-cycle/ontology/design-decision-policy.mts`)
- 重み（創作なし）: `verified-goal-throughput: 4`, `reversibility: 3`, `canonical-source-alignment: 3`, `impact-containment: 2`, `operational-simplicity: 1`, `cost-performance: 3`
- 根拠ハッシュ: `cost-performance-20261227.json` SHA-256 `f3405e6150d5ad1719a6bdd4194559e7f7284ddb6e8f06cce7ed0faeb657072f`（`amu#2051`）、`comparison-results.json` SHA-256 `08dbeb9258f9b30ed6655edcc42c3247a10310e1a710527e377c44d37913bf1b`（`kotoba-lang#943`）

| Option | `verified-goal-throughput` (w=4) | `reversibility` (w=3) | `canonical-source-alignment` (w=3) | `impact-containment` (w=2) | `operational-simplicity` (w=1) | Non-cost subtotal | `cost-performance` (w=3) | Total | Cost / missing-data evidence |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | :---: | :---: | --- |
| `a-thin-typed-mts-lowering` | 9 | 9 | 9 | 8 | 6 | 112 | `null` | `null` | `amu#2051` 7-run wall-time/RSS 実測済み（lowering `0.458 ms`, real SDK `tsc` `1860.604 ms`, max RSS `241,483,776 B`）だが、代替案との比較可能区間・月額コスト区間が欠落のため単独スコアを創作しない |
| `b-sir-lowlevel-esm` | 5 | 6 | 7 | 6 | 2 | 73 | `null` | `null` | OSDK-TS 計測なし（`target-portable-core-20261107/README.md` は定数 `main` `83,472 B` / 129 関数と 29/86 compile のみ） |
| `c-squint-cljs-compile` | 6 | 7 | 3 | 5 | 3 | 67 | `null` | `null` | `kotoba-lang#943` の `@osdk/client@2.96.0` 単発計測（8 本合算 `226.64 ms`, runtime `1.02-4.24 ms`）のみ。`tsc` 時間・RSS・月額コストなし |
| `d-mithril-inert-ast` | 2 | 5 | 2 | 4 | 4 | 41 | `null` | `null` | `kotoba-lang#943` の `@osdk/client@2.96.0` 単発計測（4 本+decl `2,585.29 ms`, runtime `1.35 ms`）のみ。`tsc` 時間・RSS・月額コストなし |

```json
{
  "decisionId": "kotoba.transpile-strategy.cost-performance",
  "criteriaSetId": "design-default@2026-12-18.2",
  "evaluatedAt": "2026-12-29T08:54:42.401Z",
  "outcome": "owner-decides",
  "ownerReason": "missing-score",
  "winner": null,
  "requiresOwner": true,
  "autoExecute": false,
  "inputsDigest": "4bd053c9521885a79e5bfadd3c1f3b9c71f7aa358a5297d4730433c4d4055440",
  "minimalActionDecision": "requires-owner-gate",
  "minimalActionDigest": "1e241b51c8c27ab7e0be32c3c80e7f78cd1d6255bd474d17ba4cd0226a410703",
  "recomputeOk": true,
  "proposalOnly": true,
  "grantsAuthority": false
}
```

- **Analytical sensitivity note（権限付与なし）**: 非コスト合計は `112 / 73 / 67 / 41`、最小差は `112 - 73 = 39` であり、`cost-performance` の最大寄与 `3 × 10 = 30` より大きい。したがってどのような `0..10` のコストスコアでも首位は入れ替わらないが、この観察は `missing-score` / `owner-decides` を上書きしない。

### 2. `KOTOBA-238` Numeric ADR ID Binding & `unresolvedRuleConflicts` Audit

- **Primary key (Rule 11)**: `kotoba-lang/kotoba-lang:docs/adr/ADR-typed-mts-osdk-lowering-and-capability-kit.md`（**改名なし**、`:oac/valid-adr-key` 準拠）。
- **Numeric ADR ID registry 調査結果**: `docs/adr/` には全 70 ファイル（slug 命名 `ADR-*.md` 69 件 + 日付接頭辞の非 ADR `2609081105-seo-agent-entry.md` 1 件）があり、`docs/adr/README.md` や `^ADR-\d{3,10}$` を `repo:path` 主キーへ割り当てる canonical registry / OSDK `ArchitectureDecisionRecord` 表は **`kotoba-lang/kotoba-lang` に存在しない**。OaC 検査は `:kotoba/adr-key`（`repo:path`）のみを扱う。したがって架空の registry や番号を新設せず、**欠落スキーマを blocker として正直に記録**する。
- **`evaluateAdrTransition` 実測結果**: 改名前の slug ID `ADR-typed-mts-osdk-lowering-and-capability-kit`・本文 SHA-256 `166082ba2febbaaea25ca74925ca580b515094aee81eabb690e27d9d0f5ef81e`・`linearKey: "KOTOBA-1105"`・`unresolvedRuleConflicts: 0` で `accept-adr` を評価すると、`decision: "fail-closed-block"`, `reasons: ["invalid adrId (ADR-<digits>)"]`, `digest: "91288b3c2e0c2a78e6b8978892508fcce7c1c08ab4ad73518176671708259fa0"` を返す。
- **`unresolvedRuleConflicts === 0` 検証**:
  - `com-junkawasaki/west-manifest@a5bd703f` `engine.findConflicts(buildModel(rulesJson, itemsPsv))`: 全 167 ルール / 競合 2 件（解決済み）/ **`unresolved: 0` / `typed-mts` 関連競合 `0`**。
  - リポジトリ検証: `lang/typed-mts-osdk.edn` 整合性、`elaboration-pipeline.edn` SHA-256 一致、`check-local-vendored-copies.bb` drift 0、OaC/spec-markdown 適合、7 static ratchets、Golden Journeys v1 がすべて PASS。

### 3. Verdict & Exact Remaining Blockers (`Proposed -> Accepted`)

`kotoba-lang/amu` `main`（`tools/typed-mts/`・`.github/workflows/typed-mts.yml`）および `kotoba-lang/kotoba` `main`（`capability_kit.cljk`・`host_revalidation.cljk`）に 2026-12-27 以降の新規変更はなく、以下 4 件が未完のため **`Status: Proposed` / `:status :proposed` を維持**する。

1. `design-default@2026-12-18.2` `cost-performance` の `missing-score` / `owner-decides` 解消（代替案の比較可能な wall-time/RSS・月額コスト計測の追加、または `inputsDigest` `4bd053c9...` を添付した owner の一回決定）。
2. S5 改ざん検証（`integrity.mts`）と S-C/S-D host admission（`kotoba#1447`）の end-to-end 接続（`:direct-node-execution-bypass` / `:generated-mts-tampering-without-cid-verification` 解消）および `tools/typed-mts/` への checked-in lockfile 整備。
3. `kotoba-lang/kotoba-lang` における canonical numeric ADR ID registry スキーマ整備と、ファイルを改名しない `repo:path -> ^ADR-\d{3,10}$` binding（`evaluateAdrTransition` 通過）。
4. `kotoba-lang/amu` `typed-mts.yml` の CI gate 適格化判定（現在は非必須 CI）。

`ADR-target-portable-canonical-form.md` は `Priority: Deferred`（D1–D7 / S1–S5 不変）、generated `.mts` は Definition CID を主張しない境界、Amu selfhost / Kotoba native gate を required route とする決定は引き続き不変である。

### 4. Same-Condition 4-Way Benchmark & `design-default@2026-12-18.2` Re-Evaluation (2026-12-29, item 1693)

上記 §1 の `missing-score` 監査時点の記録はそのまま保持する。Bot item 1693（`e31895`, 2026-12-29）の「代替 3 案も同条件で実測してから決める」に従い、同一ホスト（Apple M1 Max darwin arm64, 10 CPUs）・`node v26.0.0`・`tsc 5.8.3`・`@osdk/client@2.107.0`・`warmupRuns: 2`・`measuredRuns: 7`・`/usr/bin/time -l` peak RSS で 4 案すべてを同一セッション内で実測し、`docs/evidence/typed-mts-cost-performance-4way-20261229/results.json`（SHA-256 `c1cbef1b371ca28ab0c711f323e01e6cf7b10e8e17d43bd28d6ab6f5f04ff712`、`bench-4way.mts` SHA-256 `71dd8805488e8c3ee8f7c1929fd48ec8129a5cdd3ec79c137bbd64b4dab6ff9f`）に収録した。

| Option | Compile / Emit (ms) | `tsc --noEmit --strict` (ms) | Primary Bytes (B) | Peak RSS Max (B) | Valid Errors | Probes | `cost-performance` (`0..10`) | Total (of 160) |
| --- | ---: | ---: | ---: | ---: | ---: | --- | ---: | ---: |
| `a-thin-typed-mts-lowering` | `125.574` (CLI; in-proc `0.475`) | `2,056.789` (real SDK; offline `1,554.513`) | `5,274` (+`3,287` map) | `246,513,664` | `0` | 3/3 | **9** (`2+1+2+2+2`) | **139** |
| `c-squint-cljs-compile` (`jsdoc+shim`) | `166.211` | `1,898.502` (plain `2,121.672`) | `3,562` (+`4,954` map) | `247,070,720` | `0` (plain `5`) | 3/3 | **9** (`2+2+2+2+1`) | **94** |
| `b-sir-lowlevel-esm` (`js-browser`, closed SIR) | `119.499` | `2,206.553` (closed SIR) | `560,369` (const `139,311`) | `253,100,032` | N/A (`E1005` on OSDK) | 0/3 | **5** (`2+1+0+2+0`) | **88** |
| `d-mithril-inert-ast` (`nbb`, read-only `34314cf6`) | `1,996.818` | `1,920.966` | `3,926` (`.mjs->.js`) | `242,270,208` | `9` (`TS2695`/`TS7006`) | noisy | **6** (`0+2+2+2+0`) | **59** |

正本 `com-junkawasaki/west-manifest@3c8c5641a6d1c8326ab42c296b49692289eb4bd9` `docs/process-cycle/ontology/design-decision-policy.mts`（SHA-256 `5ffd333ed93c052a1b97dea75e003c5c436069d9a8dab7b4f841ecc5031d56da`、`design-default@2026-12-18.2` 重み不変）の実行結果:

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

- 限界と誠実な記録（`AWAI-18`）: `b-sir-lowlevel-esm` は `parity.kotoba` を `E1005` で拒否するため閉じた SIR 4 課題で計測した。`c-squint-cljs-compile` は最良の `jsdoc+shim` 変種で採点（`plain` も記録）し、`d-mithril-inert-ast` は読み取り専用コピー上で計測した。単一ホスト（Apple M1 Max）スナップショットである。
- **判定**: `cost-performance` の `missing-score` は解消したが、残り 3 件の `KOTOBA-238` ゲート（S5 + S-C/S-D host admission E2E / `amu#2054` merge、numeric ADR ID registry スキーマと binding、`amu` `typed-mts.yml` CI gate 適格化）が未完のため、**`Status: Proposed`（および `lang/typed-mts-osdk.edn` の `:status :proposed`）を維持する**。

## KOTOBA-1122 Numeric ADR ID Registry Binding (2027-01-01)

上記 2026-12-21 初版・2026-12-27 監査記録・2026-12-29 `KOTOBA-1105` 記録はそのまま保持する。`KOTOBA-1122`（Gate 2 of 3）として、**`docs/adr/` 配下の既存ファイルを一切改名せずに** canonical numeric ADR ID registry を新設し、本 ADR を `ADR-0001` へ binding した。

- **Registry & binding**: `lang/adr-registry.edn`（`:coverage :partial`）が主キー `kotoba-lang/kotoba-lang:docs/adr/ADR-typed-mts-osdk-lowering-and-capability-kit.md` を `:number "0001"` / `:adr-id "ADR-0001"`（Rule 11 `nextAdrNumber` による次の連番は `"0002"`）へ binding する。
- **Non-ADR & legacy slug files**: `docs/adr/2609081105-seo-agent-entry.md` は `:non-adr-files` へ明示分類し、残り 68 件の slug 命名 `docs/adr/ADR-*.md` は歴史的番号を創作せず元のパスのまま未割当で保持する。
- **Validator & CI**: `scripts/check-adr-registry.bb`（`.github/workflows/oac-spec-markdown.yml` へ組込）が EDN スキーマ、実ファイル存在、`^ADR-\d{3,10}$`、`:repo-path` / `:adr-id` / `:number`（および数値正規化値）の重複禁止、`:previous-number` 不変、`:status`、Rule 11 `:next-number`、`:non-adr-files` 非重複を検証する。
- **`evaluateAdrRegistry` / `evaluateAdrTransition` 検証**: `com-junkawasaki/west-manifest@38a54b64f17a3d06203a57350ffe62d4e142e4b6` の `owner-gates-policy.mts`（`OWNER_GATES_VERSION = "2026-12-30.1"`）に対する読み取り専用 dry-run（`proposalOnly: true`, `authority: "assessment-only"`）で `invalid adrId (ADR-<digits>)` の解消を確認し、本ファイルの SHA-256 と receipt digest を `lang/typed-mts-osdk.edn` の `:kotoba-238-gate-audit :numeric-adr-id-binding` に記録する。
- **Status 維持**: Gate 1（`kotoba-lang/kotoba`）・Gate 3（`kotoba-lang/amu`）が並行進行中のため、本 PR では **`Status: Proposed`（および `lang/typed-mts-osdk.edn` / `lang/adr-registry.edn` の `:status :proposed`）を維持する**。

## Alternatives considered

SIR ESM は閉じた計算には適するが、OSDK の高階型を検査する目的では runtime が厚く診断が遠くなる。Squint は oracle として有用だが strict 0 error に手動 JSDoc が要る実測がある。Mithril AST の手書きは冗長で strict と両立しない出力になった実測がある。ambient interop は classification と exact imports を崩すため採用しない。

## Sources

- docs/research/kotoba-osdk-ts-lowering-research-20261221.ja.md
- docs/osdk-ts-kotoba-mith-squint-research-20261207.ja.md
- docs/evidence/typed-mts-cost-performance-4way-20261229/ (`bench-4way.mts`, `results.json`, `README.md`)
- lang/pure-form.ipldsch, lang/pure-form.edn, lang/capability-catalog.edn, lang/code-identity.edn, lang/form-ontology.edn, lang/adr-registry.edn, scripts/check-adr-registry.bb
- network-awai/network-awai-apex#522（merged 2026-12-21）, cloud-itonami/itonami#360（merged 2026-12-21）
- kotoba-lang/kotoba-lang#1025, kotoba-lang/kotoba-lang#1026, kotoba-lang/kotoba-lang#1037, kotoba-lang/kotoba-lang#1056, kotoba-lang/kotoba-lang#1057, kotoba-lang/kotoba-lang#1069, kotoba-lang/kotoba-lang#1075
- com-junkawasaki/west-manifest@a5bd703f42b5a94e26fee66f6550eb948b8f2571 (`docs/process-cycle/ontology/design-decision-policy.mts`, `owner-gates-policy.mts`, `engine.mts`, `rules.data.mts`, `docs/process-cycle/rules.json`, `docs/agents-audit/items.psv`)
- com-junkawasaki/west-manifest@38a54b64f17a3d06203a57350ffe62d4e142e4b6 (`docs/process-cycle/ontology/owner-gates-policy.mts`, `OWNER_GATES_VERSION = "2026-12-30.1"`)
- com-junkawasaki/west-manifest@10742f70d339aeb81d89e20596077edb5068db8a (`docs/process-cycle/ontology/owner-gates-policy.mts`, `OWNER_GATES_VERSION = "2026-12-31.1"`, `engine.mts`, `rules.data.mts`)
- kotoba-lang/amu#1981, kotoba-lang/amu#1982, kotoba-lang/amu#2051 (`tools/typed-mts/testdata/real-sdk-evidence.json`, `tools/typed-mts/testdata/osdk-real-shape-fixture.mts`, `tools/typed-mts/benchmarks/cost-performance-20261227.json`), kotoba-lang/amu#2054, kotoba-lang/amu#2061 (`tools/typed-mts/qualification-20270101.json`)
- kotoba-lang/kotoba#1447, kotoba-lang/kotoba#1499
