# Kotoba・Mithril・Squint における Palantir OSDK-TS（`@osdk/client` + `tsc`）静的型検査の実証比較リサーチ

Status: **research（:proposed）** · 2026-12-07  
対象: **Kotoba（`.kotoba`） / Mithril（`mithril-lang/mithril-lang` `@ 34314cf6`） / Squint（`squint-cljs@0.16.216`）× Palantir OSDK-TS（`@osdk/client@2.96.0` + `tsc` 5.8.3）**  
関連: `KOTOBA-1011` / `KOTOBA-1012` / [`docs/ontology-placement-kotoba-mithril-inc-20261205.ja.md`](./ontology-placement-kotoba-mithril-inc-20261205.ja.md) / [`docs/adr/ADR-target-portable-canonical-form.md`](./adr/ADR-target-portable-canonical-form.md) / [`docs/oracle-cljc-dialects-20261107.md`](./oracle-cljc-dialects-20261107.md)  
公開証跡: [測定結果 JSON](./evidence/osdk-ts-kotoba-mith-squint-20261207/comparison-results.json) / [公開 SHA-256 台帳](./evidence/osdk-ts-kotoba-mith-squint-20261207/SHA256SUMS.txt)

> **証拠タグ凡例**: `[事実]` = 本検証ワークスペースにおける実測コマンド出力・一次ファイル読取結果、`[推論]` = 一次証跡に基づく設計上の帰結、`unknown` = 未検証事項。  
> **境界条件**: 本リサーチでは `mithril-lang` リポジトリに対して厳格な読み取り専用（tarball 展開による非 `.git` 検証および公開メタデータ・ファイル読取）のみを実施し、書込み・PR・Linear 更新は一切行っていない。GFTD は対象外である。

---

## §0. Executive Summary（直接回答と結論）

**問い**: `https://palantir.github.io/osdk-ts/llms.txt` が定義する `@osdk/client` + TypeScript 静的型検査（`tsc`）のモデル（`WhereClause<T>`、`Osdk.Instance<T>`、`applyAction` パラメータ型推論）を、S 式（`.kotoba` / `.mith` / `.cljs`）を起点としてそのまま活用できるか。

1. **`[事実]`「手書き設定ゼロでそのまま `.ts` 並みの `tsc --strict` 体験が出る既製 Lisp/CLJS 処理系」は現状存在しない。** 3 者とも、Lisp 構文の背後に存在する TypeScript 静的型境界への向き合い方が大きく異なる。
2. **`[事実]` 同一のオフライン Foundry v2 OSDK シナリオ（`ResearchTask` 検索 + `create-research-task` Action 実行）において、Baseline `.mts`・Kotoba・Mithril・Squint (plain)・Squint (JSDoc) の全 5 バリアントが実行時 100% パリティ（`matchedIds: ["task-1"]`, `createdCount: 1`, `sampleMeta.hasLinkGetter: true`, 4 リクエスト, 最終 4 行）を達成した。** しかし `tsc` による**事前型検査の成立度**には決定的な差が出た。
3. **3 方式の実測サマリ**:
   - **Kotoba（`.kotoba` -> 薄い型付き `.mts` lowering + `// @kotoba-line:<n>` 行対応表 + capability 保持）**: `[事実]` 本検証で書いた 338 行のプロトタイプ出力器（`emit-ts.mts`）により、正当コードは **`tsc --strict` で 0 エラー（`exitCode: 0`）**、意図的型誤りプローブ E1/E2/E3 を **全 3 件（4 エラー種別、元 `.kotoba` 行 `13` / `16` / `13` / `12` に 1:1 対応）** で捕捉した。`:capabilities` と `perform` も `KOTOBA_CAPABILITIES` と注釈として出力 `.mts` に保存された。ただしプロトタイプ範囲外の構文・フルの型エラー列マッピング（TypeScript SourceMap LanguageService Plugin）は未実装である。
   - **Mithril（`mithril-lang/mithril-lang` `@ 34314cf6`、`nbb bin/mithril-native-esm.cljc` + `mithril-native-declaration-program.cljc`）**: `[事実]` `@osdk/client` を npm external としてインポートし、ネイティブ ESM を生成して実行時パリティを通過した。しかし **(a)** ソース記述が汎用 Lisp ではなく 151 行の冗長な不活性 AST（`mithril/native-js-module` / `rdf/node`）であること、**(b)** 出力 `module-0.js` が `(0, fn)(...)` コンマ式ラッパと無型引数 `__mithril_esm_v2..v4` を生成するため、**正当コードでも `tsc --allowJs --checkJs --strict` が 9 エラー（`TS2695` ×6, `TS7006` ×3）、非 strict でも 6 エラー（`TS2695` ×6）で失敗**し、さらに非 strict 版 E1 ではコールバック引数型推論不足により `TS2551`（`titl` タイポ）が検出漏れした。**(c)** 宣言生成器（`mithril-native-declaration-program.cljc`）は別 AST（`osdk-demo-types.mith`）から `.d.mts` を吐く（`tsc --strict` 0 エラー）が、`native_declaration_program.cljc` は実装本体（`module-0.js`）や `node_modules/@osdk/client` の `.d.ts` と本体突合を行わない。なお出力ファイル拡張子も `.mjs` 固定であり、`.mjs` 禁止環境では `.js` へのリネーム後処理が必要になった。実際に `mithril-lang/mithril-fund` の `packages/ontology-as-code` でも、OSDK 自体は `.mts`/`.ts` で書き `.mith` を射影生成する逆向き構成を採っている。
   - **Squint（`squint-cljs@0.16.216` + `--extension .js --source-map`）**: `[事実]` 最も簡潔な 27–29 行のイディオマティックな CLJS から素直な ESM `.js` + `.js.map` を生成し、`Osdk.Instance` の非列挙プロパティ（`$primaryKey` / `$apiName` / `$link`）を `js->clj` 損失なしで扱えた。ただし **(a)** Issue `#1090`（CLJS 型タグからの JSDoc 自動出力）は未解決であり、無注釈の `demo.cljs`（plain）は `tsc --strict --checkJs` で **5 エラー（`TS7006` ×4 + `TS18048` ×1）** を出し、**(b)** `squint-cljs/core.js` に型定義が無いため `ambient` 宣言（`squint-core.d.ts`）なしでは `TS7016` が発生する。**一方、`js*` による手動 JSDoc・`squint-core.d.ts`・`js/undefined`・`some?`（TS ナローイング適合）・ネイティブ `.map` を組み合わせた `demo_jsdoc.cljs` は、正当コード `tsc --strict --checkJs` 0 エラーかつ E1/E2/E3 全 3 件捕捉を達成した。**
4. **`[推論]` Kotoba にとっての最適解**: `osdk-ts` 連携は `ADR-target-portable-canonical-form.md` の重厚な `js-browser`（定数 `main` で ~83 KB）や Mithril 式 `.mith` AST 手書きではなく、**「`.kotoba` からの薄い型付き `.mts` lowering + 行番号/SourceMap 逆写像 + `perform`/capability メタデータ保存」を本命（Track A）** とし、**Squint は `oracle-cljc-dialects-20261107.md` の位置づけどおり参考オラクル兼 JSDoc/JS-interop 比較対象**、**Mithril は `KOTOBA-1012` のとおり OSDK/RDF/OWL/SHACL 意味境界の相互運用ターゲット（射影先）** として棲み分けるのが最も合理的である。

---

## §1. 共通 OSDK-TS 検証シナリオと測定環境

### 1.1 ツール・パッケージ版数（[`comparison-results.json`](./evidence/osdk-ts-kotoba-mith-squint-20261207/comparison-results.json) 実測値）

| 項目 | バージョン / リビジョン | 備考 |
| :--- | :--- | :--- |
| Node.js | `v24.20.0` | native TypeScript (`.mts`) 実行 |
| TypeScript | `Version 5.8.3` | `tsc --noEmit` 静的検証 |
| `@osdk/client` / `@osdk/api` / `@osdk/generator` | `2.96.0` | Foundry v2 OSDK ランタイム＆生成 SDK |
| `@osdk/maker` | `0.95.0` | `shared/ontology.mts` 定義 |
| `squint-cljs` | `0.16.216` | CLJS -> native JS/ESM コンパイラ |
| `nbb` | `nbb v1.4.208` | Mithril ClojureScript CLI 実行系 |
| `mithril-lang/mithril-lang` | commit `34314cf6df4c7a9c2dfb8d2acf3d1fe13d9b1342` | 読み取り専用 tarball（`vendor-ro/mithril-src`） |

### 1.2 共通オントロジーと実行シナリオ（`shared/ontology.mts` & `shared/mock-foundry-fetch.mts`）

`shared/ontology.mts` に `ResearchTask` ObjectType（`taskId: string` [PK], `title: string`, `status: string`, `priority: integer`, `ownerBot: string`）と `create-research-task` ActionType（`createResearchTask`）を定義し、`shared/generate-sdk.mts` により `@research/osdk-sdk`（`shared/sdk/`）を生成した。全 5 バリアントは同じインプロセス Foundry v2 モック `createMockFoundryContext()`（初期 3 行・ローカルポート非接続）上で以下の同一処理を実行する。

1. `client(ResearchTask).where({ status: { $eq: "open" }, priority: { $gte: 2 } }).fetchPage()` で対象行（`"task-1"`）を取得。
2. `client(createResearchTask).applyAction({ taskId: "task-3", title: "Verify OSDK", status: "open", priority: 3, ownerBot: "Kanji" }, { $returnEdits: true })` を実行し、追加件数 `1` とストア最終 4 行を確認。
3. `matchedIds`（`["task-1"]`）・`createdCount`（`1`）・`sampleMeta`（`{ primaryKey: "task-1", apiName: "ResearchTask", hasLinkGetter: true }`）を返却。

### 1.3 静的型検査エラー捕捉プローブ（E1 / E2 / E3）

`tsc` が実行前にどの程度 OSDK 型誤りを検知できるかを測るため、全トラックに以下の 3 プローブを用意した。

- **Probe E1（プロパティ名タイポ 2 箇所）**: `.where({ statsu: { $eq: "open" } })`（存在しない検索キー `statsu`）と結果マップ中の `item.titl`（`title` のタイポ） -> 期待 TS コード `TS2353` + `TS2551`。
- **Probe E2（検索フィルタ値型不一致）**: `.where({ priority: { $gte: "high" } })`（`integer` に対し `string` を指定） -> 期待 TS コード `TS2322`。
- **Probe E3（Action 引数型不一致）**: `applyAction({ taskId: 123, ... , priority: "high" })`（`taskId: string` に `number`、`priority: number` に `string`） -> 期待 TS コード `TS2322` ×2。

---

## §2. 4 系統の実装コード対比（実ファイル抜粋）

### 2.1 Control Baseline（`.mts`、`implementations/baseline-mts/demo.mts`、46 行 / 1,266 B）

```ts
import { createClient } from "@osdk/client";
import { $ontologyRid, createResearchTask, ResearchTask } from "@research/osdk-sdk";

export interface DemoOutput {
  matchedIds: string[];
  createdCount: number;
  sampleMeta: { primaryKey: string; apiName: string; hasLinkGetter: boolean };
}

export async function runOsdkDemo(
  baseUrl: string,
  tokenProvider: () => Promise<string>,
  fetchFn: typeof fetch,
): Promise<DemoOutput> {
  const client = createClient(baseUrl, $ontologyRid, tokenProvider, undefined, fetchFn);
  const page = await client(ResearchTask)
    .where({ status: { $eq: "open" }, priority: { $gte: 2 } })
    .fetchPage();

  const edits = await client(createResearchTask).applyAction(
    { taskId: "task-3", title: "Verify OSDK", status: "open", priority: 3, ownerBot: "Kanji" },
    { $returnEdits: true },
  );

  const first = page.data[0];
  return {
    matchedIds: page.data.map((item) => item.taskId),
    createdCount: edits && edits.type === "edits" ? edits.addedObjects.length : 0,
    sampleMeta: {
      primaryKey: first ? first.$primaryKey : "",
      apiName: first ? first.$apiName : "",
      hasLinkGetter: Boolean(first && typeof first.$link === "object"),
    },
  };
}
```

### 2.2 Track 1: Kotoba（`.kotoba` 37 行 / 1,783 B -> 生成 `.mts` 35 行 / 1,795 B）

ソース（`implementations/kotoba/demo.kotoba`）では `(:capabilities #{:osdk/read :osdk/write})` と `(perform :osdk/read ...)` / `(perform :osdk/write ...)` によりエフェクト境界を保ったまま、型付き `lam` とオブジェクト・メソッド呼出しを記述する。

```clojure
(ns research.kotoba-osdk
  (:capabilities #{:osdk/read :osdk/write})
  (:import ["@osdk/client" [createClient]]
           ["@research/osdk-sdk" [$ontologyRid ResearchTask createResearchTask]]))

(type TokenProvider "() => Promise<string>")
(type FetchFn "typeof fetch")

(interface DemoOutput
  [matchedIds "string[]"
   createdCount number
   sampleMeta "{ primaryKey: string; apiName: string; hasLinkGetter: boolean }"])

(def runOsdkDemo
  (lam :async [baseUrl :string tokenProvider :TokenProvider fetchFn :FetchFn] "Promise<DemoOutput>"
    (let [client (createClient baseUrl $ontologyRid tokenProvider nil fetchFn)
          q (call client ResearchTask)
          filtered (. q where (obj :status (obj :$eq "open") :priority (obj :$gte 2)))
          page (await (perform :osdk/read (. filtered fetchPage)))
          edits (await (perform :osdk/write
                         (. (call client createResearchTask) applyAction
                            (obj :taskId "task-3"
                                 :title "Verify OSDK"
                                 :status "open"
                                 :priority 3
                                 :ownerBot "Kanji")
                            (obj :$returnEdits true))))
          items (.- page data)
          first (nth items 0)]
      (obj :matchedIds (. items map (lam [item] (.- item taskId)))
           :createdCount (if (and first (eq (.- edits type) "edits"))
                           (.- (.- edits addedObjects) length)
                           0)
           :sampleMeta (obj :primaryKey (if first (.- first $primaryKey) "")
                            :apiName (if first (.- first $apiName) "")
                            :hasLinkGetter (bool (and first (eq (typeof (.- first $link)) "object"))))))))
```

プロトタイプ出力器（`implementations/kotoba/emit-ts.mts`）が生成する `.mts`（`implementations/kotoba/generated/demo.mts` 抜粋）には `KOTOBA_CAPABILITIES` と `// @kotoba-line:<n>` が埋め込まれ、OSDK 汎用型（`WhereClause<ResearchTask>`, `Instance<ResearchTask, ...>`）はすべて TypeScript にそのまま推論委譲される。

```ts
export const KOTOBA_CAPABILITIES = ["osdk/read","osdk/write"] as const;
// @kotoba-line:14
export const runOsdkDemo = async (baseUrl: string, tokenProvider: TokenProvider, fetchFn: FetchFn): Promise<DemoOutput> => {
  // @kotoba-line:16
  const client = createClient(baseUrl, $ontologyRid, tokenProvider, undefined, fetchFn);
  // @kotoba-line:19
  const page = (await /* perform :osdk/read */ filtered.fetchPage());
  // @kotoba-line:20
  const edits = (await /* perform :osdk/write */ client(createResearchTask).applyAction({ ... }, { $returnEdits: true }));
  ...
```

### 2.3 Track 2: Mithril（`osdk-demo.mith` 151 行 / 8,617 B + 補助マニフェスト 3 本）

`[事実]` `mithril-lang/mithril-lang` の `bin/mithril-native-esm.cljc` は、`mithril/native-js-module` 形式の不活性 RDF/EDN ノード木を受け取る（`osdk-demo.mith` 先頭抜粋）。

```clojure
(mithril/native-js-module
 :name "research.mithrilOsdk"
 :imports ["Boolean" "createClient" "$ontologyRid" "ResearchTask" "createResearchTask"]
 :ambient_imports ["Boolean"]
 :functions []
 :exports
 [(rdf/node
   :name "runOsdkDemo"
   :value
   (mithril/native-function
    :name "runOsdkDemo"
    :params [(rdf/node :name "baseUrl" :datatype "js-value")
             (rdf/node :name "tokenProvider" :datatype "js-value")
             (rdf/node :name "fetchFn" :datatype "js-value")]
    :rest nil :async true :statements true
    :body
    (mithril/let
     :bindings
     [(rdf/node :name "client"
                :value (mithril/host-invoke
                        :function (mithril/host-import :name "createClient")
                        :args [(mithril/local :name "baseUrl")
                               (mithril/host-import :name "$ontologyRid")
                               (mithril/local :name "tokenProvider")
                               (mithril/host-unary :operator "void" :value (mithril/literal :datatype "js-value" :value 0))
                               (mithril/local :name "fetchFn")]))
      ...] ...))])
```

これに加え、ESM グラフ（`osdk-demo-esm.mith`, 21 行）と宣言用 2 ファイル（`osdk-demo-program.mith` 9 行 + `osdk-demo-types.mith` 41 行）が必要になる。生成された `dist/demo/module-0.js`（6 行 / 1,561 B）の抜粋は以下のとおりであり、`(0, fn)(...)` 形のインダイレクト呼出しラッパが無数に出現する。

```js
import {"createClient" as createClient} from "@osdk/client";
import {"$ontologyRid" as $ontologyRid,"ResearchTask" as ResearchTask,"createResearchTask" as createResearchTask} from "@research/osdk-sdk";
const __mithril_esm_v1=(0,(async function runOsdkDemo(__mithril_esm_v2,__mithril_esm_v3,__mithril_esm_v4){{const __mithril_esm_v5=(0,createClient)(__mithril_esm_v2,$ontologyRid,__mithril_esm_v3,(void 0),__mithril_esm_v4);...
```

### 2.4 Track 3: Squint（`demo.cljs` 27 行 / 1,424 B & `demo_jsdoc.cljs` 29 行 / 1,803 B）

無注釈版（`demo.cljs`）に対し、静的検査を通過させた実用版（`implementations/squint/demo_jsdoc.cljs`）は以下の工夫を必要とした。

```clojure
(ns research.squint-osdk-jsdoc
  (:require ["@osdk/client" :refer [createClient]]
            ["@research/osdk-sdk" :refer [$ontologyRid ResearchTask createResearchTask]]))

;; Issue #1090 workaround: manual JSDoc via js* so tsc --checkJs can typecheck params & return.
(js* "/**\n * @param {string} baseUrl\n * @param {() => Promise<string>} tokenProvider\n * @param {typeof fetch} fetchFn\n * @returns {Promise<{ matchedIds: string[]; createdCount: number; sampleMeta: { primaryKey: string; apiName: string; hasLinkGetter: boolean } }>}\n */")
(defn ^:async runOsdkDemo [baseUrl tokenProvider fetchFn]
  (let [client (createClient baseUrl $ontologyRid tokenProvider js/undefined fetchFn)
        page (await (-> (client ResearchTask)
                        (.where {:status {:$eq "open"}
                                 :priority {:$gte 2}})
                        (.fetchPage)))
        edits (await (.applyAction (client createResearchTask)
                                   {:taskId "task-3" :title "Verify OSDK"
                                    :status "open" :priority 3 :ownerBot "Kanji"}
                                   {:$returnEdits true}))
        items (.-data page)
        first-item (aget items 0)
        added (when (and edits (= (.-type edits) "edits"))
                (.-addedObjects edits))]
    {:matchedIds (.map items (fn [item] (.-taskId item)))
     :createdCount (if (some? added) (.-length added) 0)
     :sampleMeta {:primaryKey (if first-item (.-$primaryKey first-item) "")
                  :apiName (if first-item (.-$apiName first-item) "")
                  :hasLinkGetter (boolean (and first-item (= (js/typeof (.-$link first-item)) "object")))}}))
```

ここで重要な点は 4 つある：`[事実]`
1. `nil`（JS `null`）ではなく `js/undefined` を渡すこと（第 4 引数等の型厳格化）。
2. `(map #(.-taskId %) items)` ではなくネイティブ `.map` を使うこと（`squint_core.map` 経由だと `item` が `any` に落ちる）。
3. `(when ...)` の結果を `(if (some? added) ...)` で受けること（`squint_core.truth_` 経由だと TS の `TS18048` ナローイングが効かないが、`some?` は `!(added == null)` にコンパイルされる）。
4. `declare module "squint-cljs/core.js";` を含む ambient `.d.ts`（`squint-core.d.ts`）を添えること。

---

## §3. 実測比較表と静的診断分析（[`comparison-results.json`](./evidence/osdk-ts-kotoba-mith-squint-20261207/comparison-results.json) より）

### 3.1 定量比較表

| 指標 | Baseline `.mts` | Kotoba (`.kotoba` -> `.mts`) | Mithril (`native-esm`) | Squint (Plain) | Squint (JSDoc + `.d.ts`) |
| :--- | :---: | :---: | :---: | :---: | :---: |
| **ソース行数 / B** | 46 行 / 1,266 B | 37 行 / 1,783 B | 151+21(+50)行 / 8,617+965(+2,675) B | 27 行 / 1,424 B | 29 行 / 1,803 B (+38 B shim) |
| **出力コード行数 / B** | 46 行 / 1,266 B | 35 行 / 1,795 B | `module-0.js` 6 行 / 1,561 B + `index.js` 3 行 / 95 B | 20 行 / 1,420 B | 27 行 / 1,678 B |
| **コンパイル時間 (全バリアント計)** | `0 ms` | `282.15 ms` (4本) | `2,585.29 ms` (4本 + decl) | `226.64 ms` (8本合算) | `226.64 ms` (8本合算) |
| **実行時 OSDK パリティ** | **PASS** (`138.65 ms`初回) | **PASS** (`1.95 ms`) | **PASS** (`1.35 ms`) | **PASS** (`4.24 ms`) | **PASS** (`1.02 ms`) |
| **正当コード `tsc --strict`** | **0 err** (`exit 0`) | **0 err** (`exit 0`) | **9 err** (`TS2695`×6, `TS7006`×3) | **5 err** (`TS7006`×4, `TS18048`×1) | **0 err** (shimあり) / **1 err** (`TS7016`, shimなし) |
| **正当コード `tsc` 非 strict** | — | — | **6 err** (`TS2695`×6) | **0 err** (`exit 0`, shimあり) | — |
| **Probe E1 (`statsu` + `titl`)** | **2 err** (`TS2353`, `TS2551`) | **2 err** (`TS2353` L13, `TS2551` L16) | strict: 9err内 **2検**(`TS2353`,`TS2551`) / nonstrict: **TS2353のみ**(`TS2551`漏れ) | strict: `TS7006`×3 + **2検**(`TS2353`,`TS2551`) / nonstrict: **2検** | **2 err** (`TS2353`, `TS2551`) [shimあり] |
| **Probe E2 (`$gte: "high"`)** | **1 err** (`TS2322` `string->number`) | **1 err** (`TS2322` L13) | strict: `TS2695`×3,`TS7006`×3 + **1検**(`TS2322`) / nonstrict: `never`化 | strict: `TS7006`×3 + **1検**(`TS2322`) / nonstrict: `never`化 | **1 err** (`TS2322`) |
| **Probe E3 (`applyAction` 2誤)** | **2 err** (`TS2322`×2) | **2 err** (`TS2322`×2 L12) | strict: `TS2695`×3,`TS7006`×3 + **2検**(`TS2322`×2) | strict: `TS7006`×3 + **2検**(`TS2322`×2) | **2 err** (`TS2322`×2) |
| **宣言ファイル生成 (`.d.ts`/`.d.mts`)** | 元の `.mts` がそのまま型提供 | 出力 `.mts` がそのまま型提供 | `dist/decl/*.d.mts` 出力 (`tsc` 0 err, 但し実装本体未突合) | 自動生成なし（Issue `#1090` open） | 手動 JSDoc のみ（自動 `.d.ts` は未検証） |
| **ソース位置逆写像** | ネイティブ `.mts` 行列 | `// @kotoba-line:<n>` で 4/4 一致 | 単一長大行 `module-0.js(4,col)` 扱い | `.js` 行＋`.js.map` 別途 | `.js` 行＋`.js.map` 別途 |
| **`.mjs` 出力非混入 (ゼロ `.mjs` ルール)** | 準拠 (`.mts`) | 準拠 (`.mts`) | 要後処理 (`native_esm.cljc` が `.mjs` 固定出力) | 準拠 (`--extension .js`) | 準拠 (`--extension .js`) |

### 3.2 検証で判明したクリティカルな現象

1. **`[事実]` TypeScript が実は JS 生成物でも `@osdk/client` のジェネリクスを推論できる領域と、崩れる境界**:
   `createClient` と `ResearchTask` の `.d.ts` が `node_modules` にあるため、`tsc --allowJs --checkJs` は Mithril 出力 JS や Squint 出力 JS に対しても `WhereClause<ResearchTask>` と `createResearchTask` の型推論を発動し、`TS2353`/`TS2322` を出した。しかし **strict モードを外すと、`$gte` 条件型が `never` に崩壊し（`Type 'string' is not assignable to type 'never'`）、Mithril E1 では `item.titl`（`TS2551`）を検知できなかった**。よって OSDK の静的検証には `--strict` が不可欠である。
2. **`[事実]` Mithril は `--strict` と両立しないコンパイラ出力と、宣言・実装の乖離を抱える**:
   `vendor-ro/mithril-src/src/mithril/native_esm.cljc` のコード生成は関数呼出しやクロージャをすべて `(0, fn)` 形式のコンマ式で出力し、`runOsdkDemo` パラメータには型を一切付けない。結果、正当なコードで **`TS2695` ×6 + `TS7006` ×3 = 9 エラー** が常時発生する。さらに `bin/mithril-native-declaration-program.cljc` は `osdk-demo-types.mith` から `.d.mts` を吐くものの、`native_declaration_program.cljc` はモジュール境界の名前整合を見るだけで**関数本体の型チェック（例：`osdk-demo-types.mith` で `fetchFn: unknown` と書いた型が本文の `createClient` 第 5 引数と整合しているか）を検証しない**。
3. **`[事実]` Squint Issue `#1090` と `truth_` ナローイング問題**:
   Squint 公式リポジトリでは CLJS メタデータ（例：`^string` 等）から JSDoc を自動出力する Issue `#1090` がオープンであり、素の `squint-cljs@0.16.216` では関数境界に `TS7006` が出る。さらに `if`/`when` が生成する `squint_core.truth_(added)` は TypeScript の control-flow narrowing に認識されず、正当コードでも `TS18048: 'edits_3.addedObjects' is possibly 'undefined'` を招いた（`some?` への書換え＋手動 JSDoc＋`squint-core.d.ts` で解消）。
4. **`[事実]` 出力拡張子の罠（`.mjs` vs `.mts`/`.js`）**:
   Mithril の `native_esm.cljc` はローカル相対 import と出力ファイル名に `.mjs` をハードコードし、`native_declaration_program.cljc` の `index.d.mts` も `export * from "./module-0.mjs";` を出力する。`bot-execution-ontology` の `.mjs` 禁止ポリシー下では実行 JS 側の後処理（`.mjs -> .js` リネームとインポート書き換え）が必須となった。一方 Kotoba は `.mts`、Squint は `--extension .js` で即応できる。

---

## §4. 既存 Kotoba / Mithril / OSDK 知見との統合評価

本実証結果と、`kotoba-lang` および `mithril-lang` 側の既存設計記録を照合すると、役割分担が極めて明確になる。

1. **`docs/ontology-placement-kotoba-mithril-inc-20261205.ja.md`（`KOTOBA-1012`）との整合**:
   同文書は「Kotoba の Core（`incidence`・`perform`/`handle`・DefCID）はそのまま Kotoba に置き、Mithril 側の OaK / OWL / SHACL / OSDK 表現は World semantics（意味境界）の相互運用面として扱う」と整理していた。今回の実装でも、**実際に `mithril-lang/mithril-fund` Monorepo の `packages/ontology-as-code` 自体が `.mts`/`.ts`（`@osdk/maker@0.94.0`・`@osdk/client@2.95.0`・`typescript@~6.0.3`）を著者正本（authored source）として `.mith` を出力生成している**（読み取り専用 `gh api` および `vendor-ro/mithril-src/docs/papers/ontology-as-code.md` で確認）ことが裏付けられた。つまり Mithril 自身でさえ、OSDK-TS クライアント開発に `.mith` AST を手書きする想定にはなっていない。
2. **`docs/adr/ADR-target-portable-canonical-form.md` & `docs/evidence/target-portable-core-20261107/README.md` との整合**:
   既存の `js-browser`（SIR 経由ポータブル正準形式）は定数 `main` の出力でも 129 関数・約 83 KB となり、S1〜S5 は保留中である。OSDK-TS（`@osdk/client` 2.96 の高階型定義をそのまま活かす用途）においては、巨大ランタイムを挟むのではなく **35 行 / 1,795 B の直截な型付き `.mts` lowering** を取る方が、型推論精度・バンドルサイズ・デバッグ性のすべてで圧倒的に有利である。
3. **`docs/oracle-cljc-dialects-20261107.md`（Dialect Reference Oracle）との整合**:
   Squint は同文書で「オラクル専用（`.cljc` 参照用）、本番 CI ゲートに入れない」と位置づけられている。今回の実験でも、Squint は素早いプロトタイプ・JS 相互運用比較（`226.64 ms` でコンパイル、29 行の簡潔さ）として非常に優秀である一方、`tsc --strict` 0 エラーを得るには手動 `(js* "/** ... */")`・`squint-core.d.ts`・イディオム制限（`.map` / `some?` / `js/undefined`）という**人間側の運用規約**に依存することが実測された。

---

## §5. Kotoba 設計への具体的提言

`[推論]` 以上より、Kotoba が Palantir OSDK-TS（`palantir.github.io/osdk-ts` / Yataverse Foundry v2 互換）を第一級に扱うためのロードマップとして以下を提案する。

1. **第一推奨（Track A）: Kotoba の薄い型付き `.mts` lowering パイプラインを正式対象化**:
   - **構文境界**: 今回のプロトタイプ（`emit-ts.mts`）が実証したとおり、`(:capabilities ...)` と `(perform ...)` を `KOTOBA_CAPABILITIES` / 効果トークンコメント（または将来のエフェクト検査パス）として保持しつつ、JS オブジェクト・`await`・`call`・型注釈だけを薄い `.mts` に射影する。`@osdk/client` の複雑なジェネリクス型定義（`WhereClause<T>`、`Osdk.Instance<T>`、`ActionValidationResponse`）を Kotoba 側で再実装せず、`tsc --noEmit --strict` にそのまま検査させる。
   - **位置逆写像**: `// @kotoba-line:<n>` に加え、v3 SourceMap (`.mts.map`) または小さな `tsc` 診断リマップ用ラッパを用意し、IDE / CLI エラーを直接 `.kotoba` の `(行, 列)` で表示できるようにする。
2. **Squint の位置づけ維持**:
   - `oracle-cljc-dialects-20261107.md` の方針を変更せず、Squint は `.cljc` オラクル・JS 生成品質のベンチマーク参照として活用する。JSDoc + `.d.ts` shim のパターンは知識として共有するが、Issue `#1090` 未解決かつ非 TS 構文のため、OSDK 主実装言語には採用しない。
3. **Mithril との相互運用線引き**:
   - `mithril/native-js-module` AST を手書き OSDK クライアント開発に使う選択肢は不採用とする（冗長・`TS2695`/`TS7006`・`.mjs` 出力・本体未検証の分離 `.d.mts`）。
   - 代わりに `KOTOBA-1012` の方向どおり、**OSDK/オントロジー定義（`.mts`）および Kotoba 仕様からの RDF/OWL/SHACL/`.mith` 射影・逆引き互換性**に注力する。

---

## §6. 再現手順と一次証跡

実験一式のルート（`run-comparison.mts` と `evidence/SHA256SUMS.txt` があるディレクトリ）で、Node.js 24 と pnpm を使用して以下を実行する。この手順はコンパイル、オフライン 5 バリアントの実行パリティ、全 `tsc` マトリクス（厳格/非厳格/shim 有無）、ゼロ `.mjs` 検査、元台帳 27 件の照合を対象とする。公開リポジトリには、下記の本文と公開証跡を収録している。

```bash
pnpm run compare
pnpm run check
shasum -a 256 -c evidence/SHA256SUMS.txt
```

- **測定結果 JSON**: [`comparison-results.json`](./evidence/osdk-ts-kotoba-mith-squint-20261207/comparison-results.json)（公開版 SHA-256: `08dbeb9258f9b30ed6655edcc42c3247a10310e1a710527e377c44d37913bf1b`）。診断内の依存ファイルは実験ルートからの相対パス。測定値は収録時の値。
- **公開 SHA-256 台帳**: [`SHA256SUMS.txt`](./evidence/osdk-ts-kotoba-mith-squint-20261207/SHA256SUMS.txt)。公開リポジトリのルートで `shasum -a 256 -c docs/evidence/osdk-ts-kotoba-mith-squint-20261207/SHA256SUMS.txt` を実行すると、公開版の本文と JSON を照合できる。
- **非ベンダ `.mjs` 残存数**: `0` 件（`hygiene.nonVendorMjsCount = 0`）
