# Kotoba OSDK-TS lowering 調査追加 memorandum 2026-12-21

Status: research addendum, proposed
対象: kotoba-lang/kotoba-lang, KOTOBA-1034, 関連 AWAI-4602, KOTOBA-1012, KOTOBA-985, JUN-1841
根拠 ADR: docs/adr/ADR-typed-mts-osdk-lowering-and-capability-kit.md
規範仕様: lang/typed-mts-osdk.edn

証跡タグは docs/osdk-ts-kotoba-mith-squint-research-20261207.ja.md と同じ規則を使う。事実は実ファイル読取、コマンド出力、公開 PR 本文で確認した値だけを記す。設計上の帰結は推論として分ける。未計測の費用は unknown とする。

## 0. 要旨

2026-12-07 の比較研究は、薄い型付き .mts lowering が OSDK-TS の WhereClause<T>, Osdk.Instance<T>, applyAction の型推論を tsc --noEmit --strict でそのまま検査でき、プローブ E1 から E3 を元の .kotoba 行へ対応付けることを実測した。2026-12-21 の追加調査は、その結論を AWAI-4602 の実 PR 証跡、現行 pure-form と capability-catalog、itonami-agent-sform-osdk の先行実装との差分で再確認した。

結論は三つの scored DesignDecision と一致する。対象分岐を持たない pure single canonical form を入力とし、thin typed .mts lowering と v3 SourceMap による診断逆写像を経路とし、compile-time classification lattice と runtime host revalidation を組み合わせた dual-boundary Capability Kit をセキュリティ境界とする。この三件は proposalOnly として扱う。スコアは権限を与えず、保持中の Deferred を解除しない。

## 1. スコア済み DesignDecision

正本は west-manifest の design-decision-policy.mts で、版は design-default@2026-12-18.1 である。各判断は question, scope, options, criteria weights, per-option scores, inputs digest を持つ DesignDecision として記録される。勝者は最高合計であり、同点または score の欠落は owner が決める。requiresOwner は score から決まらず、classifyGate と routeGate から決まる。

| Decision | Winner | Score | Runner-up | inputsDigest |
| --- | --- | ---: | --- | --- |
| kotoba.target-branching | a-pure-single-canonical | 115 of 130 | hybrid 88, reader-branches 47 | 67ee1345463f6c7591e080dab24f30e111a458b2cbd84178320f490aa03dedf0 |
| kotoba.transpile-strategy | a-thin-typed-mts-lowering | 112 of 130 | SIR ESM 73, Squint 67, Mithril AST 41 | ffc9c035411a4be68f9cf3fb12395737e3b2fd3b15a36fa10fb85b2fd5956cca |
| kotoba.capability-kit-security | c-dual-boundary-capability-kit | 118 of 130 | static-only 75, sandbox-only 71, ambient 41 | d56da24c67a3bd04350ee679ec3b8ecbafb9f1e94c6fe8474a413797118ebcda |

design-default@2026-12-18.2 は cost-performance の重み 3 を加える。言語設計の費用は本調査では計測していないため、この版を直接適用すると missing-score となり owner-decides になる。費用を推測して埋めない。後続の実測で比較可能な週の実績が揃った後に再評価する。

## 2. 現行 repo の一次証跡

### 2.1 pure form

lang/pure-form.ipldsch は Form union を kinded representation で定義し、Call を list, Tagged を keyed union として閉じる。schema は shape だけを固定し、being valid here is not being checked Kotoba, a form block CID is not its Definition CID と明記する。

lang/pure-form.edn は version 1, status decided-not-implemented である。reader の refused には #?, #(, #_, quote, quasiquote, unquote, syntax quote, metadata, backslash が入る。module shape は (ns NAME (:export ...) (:require ...) (:capabilities #{...}) (:schemas {...})) である。forms は lam, let, if, do, and, or, call, app, ref, handle, perform, rel, query を持つ。sugar-test は ->, inc, not=, cond などが pure spelling と同じ Definition CID を持つことを amu origin/main 1754ff26f で測定したと記録する。payload-v3 は undecided である。

### 2.2 elaboration と code identity

lang/code-identity.edn は definition-cid が checked typed KIR の上にあり payload version 2 であることを固定する。canonical input は typed-kir, profile-version, desugar-contract-version, effect-row, interface, direct-definition-dependencies である。source formatting, package name, git ref, wasm compiler incidental output は除外される。

lang/form-ontology.edn は boundary として form-grammar の identity を source-block-cid, definition-identity の identity を definition-cid とし、one identity per field を要求する。CID of one kind is rejected where another kind is required という負例の方向を明示する。

docs/learn/amu/02-forms.md は :form/r record の tag, s, n, k, kids, span, data を述べる。span は診断位置の保持に使う。native Seed core は NODE table を使い、kotoba.form record はすべての native stage を通らないことも同文書は区別する。

### 2.3 capability catalog

lang/capability-catalog.edn は各 capability に :kotoba.security/classification を義務付ける。classification は呼び出し側が渡す値ではなく effect descriptor 上の宣言であり、欠落は compile できない。弱い順に :public, :internal, :confidential, :restricted の四段階であり、identity/sign と process/spawn は :restricted, hash/sha256 と identity/verify は :public, http/post, state/transact, llm/generate は :confidential である。invariants には effect-declares-a-classification-the-one-lattice-can-rank と host-revalidates-target-operation-quota-deadline-revocation-and-receipt が入る。

capability-conformance manifest は accept, expect-denied, expect-error, reject-binding の種別を持ち、intersection, effects, receipt, cap-shape, host-dispatch, cacao-grants, component-binding を検査する。例として negative/effects_missing.edn は :missing #{:graph-write} を期待し、host_dispatch_expired は :denied :expired を期待する。

### 2.4 target portable ADR の Deferred

ADR-target-portable-canonical-form.md は Status Accepted, Priority Deferred, owner decision 2026-11-07 である。D1 から D7 は立つ。S1 から S5 は保留であり、部分的に amu#1854 が lam, app, ref を selfhost で受けることだけが進んだ。本調査の typed-mts lowering は S1 から S5 の完了を主張しない。実行経路は Amu selfhost と Kotoba native gate を required route とし、typed-mts は生成物の検査と診断のための非必須経路として置く。

## 3. AWAI-4602 の 2026-12-21 実証

network-awai/network-awai-apex#522 は OPEN で、@osdk/maker 0.103.0 を exact pin し、38 projections で zero IR drift を報告する。検証として pnpm ontology osdk check, check pass 358 fail 0 skipped 7, osdk all, typecheck が挙がる。root osdk check は未定義であることも本文は明記する。

cloud-itonami/itonami#360 は OPEN で、blockData と ontology の IR key mismatch を記録する。pinned maker 0.95.0 と latest maker 0.103.0 は ontology, importedOntology, valueTypes, importedValueTypes を書き出し、blockData を出さない。vite-plugin-oac 0.98.0 と 0.109.0 はどちらも blockData を読み、getFullMetadataFromIr(undefined) が interfaceTypes の読取で失敗する。maker 0.103.0 output は committed ontology.json と deep-equal であり、417 object types と 335 action types を含む。blocker は plugin path のみにあり、client と generator の 2.107.0 面は未計測である。

この二件から得られる事実は、maker の IR 生成は安定している一方で vite-plugin-oac の消費側 key が上流で未修正であることである。KOTOBA-1034 の lowering 設計は ontology IR の生成器に依存せず、生成済み .mts と tsc 診断を入口にするため、この mismatch の影響を受けない。plugin を既定経路にしない判断は AWAI-4602 側の guard script と整合する。

## 4. itonami-agent-sform-osdk との差分

先行実装 /Volumes/Extreme SSD/workspaces/kanji/itonami-agent-sform-osdk は compiler/sform-compiler.mts 1055 行、sform-parser.mts 253 行、sourcemap.mts 165 行、remap-tsc.mts 100 行、generate-sdk.mts 120 行を持つ。sform/agent-loop.kotoba は (:capabilities ...) と (:import-kit ...) と (:import-sdk ...) を持ち、perform :osdk/write と perform :osdk/read を使う。compiler は CapabilityDef に classification public, internal, confidential, restricted を保持し、FORBIDDEN_JS_SYMBOLS に dot, js*, eval, Function を入れる。sourcemap は SourceMap v3 を VLQ で encode し、lookupOriginalPosition で generated line と column から original line と column を引く。remap-tsc は tsc --noEmit --strict --target ES2022 --module NodeNext --moduleResolution NodeNext を実行し、TS diagnostic code を original position へ写す。

evidence/SHA256SUMS.txt の照合では 25 件中 21 件が OK で、runtime/codex-tools.mts, foundry-sqlite-store.mts, model-provider.mts, osdk-kit.mts の 4 件が FAILED だった。本調査の実行時点で runtime 側は台帳後に変更されている。compiler, sform, generated, test は OK であり、lowering の中核証跡は保たれる。

canonical pure-form との差分は次のとおりである。

| 項目 | 先行実装 | canonical pure-form | 扱い |
| --- | --- | --- | --- |
| 入力 dialect | while, set!, def with string values, kit-* helpers | lam, let, if, do, app, ref の純粋形、while と set! は sugar | 先行実装をそのまま canonical としない。amu 側の desugar で吸収する |
| capability 宣言 | :capabilities set に :osdk/read 等 | ns の :capabilities と catalog の classification | classification は catalog 宣言を正本とし、source の kit 宣言は入力情報として扱う |
| CID | source-cids.json と source block CID | Definition CID は checked KIR 上、payload v2 | source block CID と Definition CID を分ける |
| SourceMap | 独自 VLQ 実装、v3 | span は :form/r に保持 | 方式は採用する。実装は amu 側で再実装し negative control を置く |
| 依存版 | maker 0.95.0, client 2.96.0 | AWAI-4602 は maker 0.103.0 exact pin | 版は repo ごとに pin し、生成物は再生成で drift を見る |

## 5. 推論と残る不確実性

薄い .mts lowering は @osdk/client の型定義を再実装せずに検査できるため、SIR ESM のように大きな runtime を挟む経路より診断精度が高い。Squint は oracle として有用だが、手動 JSDoc と shim なしでは strict 0 error を得られない実測が 2026-12-07 にある。Mithril AST は RDF と OWL の射影先として有用だが、手書き OSDK client の正本には向かない。

unknown として残る項目は次のとおりである。design-default@2026-12-18.2 の cost-performance score、本番 .kotoba から .mts への lowering の Amu 実装、v3 SourceMap の列精度、@osdk/vite-plugin-oac の将来修正、generated .mts の改ざん検出の実運用、direct Node execution bypass の脅威モデルでの位置づけ。これらは後続 PR の受入条件として lang/typed-mts-osdk.edn に置く。

## 6. 出典

- docs/osdk-ts-kotoba-mith-squint-research-20261207.ja.md と PR #943
- network-awai/network-awai-apex#522, cloud-itonami/itonami#360 の本文
- lang/pure-form.ipldsch, lang/pure-form.edn, lang/capability-catalog.edn, lang/code-identity.edn, lang/form-ontology.edn, lang/elaboration-pipeline.edn
- docs/adr/ADR-target-portable-canonical-form.md, ADR-safe-capability-language.md, ADR-portable-effect-host-profile.md, ADR-wasi-0.3-wit-component-platform.md
- /Volumes/Extreme SSD/workspaces/kanji/itonami-agent-sform-osdk の compiler, sform, runtime, test, evidence
