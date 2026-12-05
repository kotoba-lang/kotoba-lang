# Kotoba / AIUEOS のオントロジー基盤化 research — semantic・kinetic・dynamic の統合、semantic compiler、WNFS、S 式

Status: **research（:proposed）** · 2026-12-05 · KOTOBA-1011。設計の調査と提案であり、実装・qualification・
正本 spec の変更のいずれも意味しない。文書の変更を実装の移行と数えない。

> **追補（KOTOBA-1012）**: §5.1 の `(:ontology {:object-types ...})` を Kotoba core に入れる案は撤回し、semantic の基盤を incidence に、語彙と推論を Mithril に置く案（C）に改めた。§5.2・§5.3 は定義を改めて残す。[ontology-placement-kotoba-mithril-inc-20261205.ja.md](ontology-placement-kotoba-mithril-inc-20261205.ja.md) §5 を参照。

前提として読む既存 research: [disk-format-filesystem-research-20261201.md](disk-format-filesystem-research-20261201.md)
§8–§11（KOTOBA-1002〜1005。Foundry OSDK を L5 として読む、5 つの Identity、E4 PoC）。本書はそれを
**データ層（L5）から言語・compiler・OS の層へ広げる**もので、同書の結論を書き換えない。

凡例: **[事実]** はこの repo のコードか一次資料で確認したこと、**[推論]** は設計上の判断、
**`unknown`** は未測定。

---

## 0. 要旨

1. **メリットは「型・権限・同意・版」を 1 つの定義から出せること。** Kotoba は既に、型付き KIR の
   Definition CID、effect row の封入、分類付き capability catalog、操作ごとの同意 descriptor を持つ。
   欠けているのは、それらを束ねる **object / link / action の語彙**である。オントロジーを入れると、
   action の宣言から (a) compiler が検査する effect の上限、(b) client-runtime descriptor の
   `data-categories`、(c) AIUEOS broker の admit 条件、(d) MCP / OSDK client を同じ CID から生成できる。
   今はこれらを手で書いていて、ずれても検出されない。
2. **OSDK 型の semantic compiler は実現できる。** 生成自体は E4 PoC（Schema CID → `.kotoba` / `.mts` /
   MCP、T1–T7 通過）で示されている。本当に足りないのは compiler 側の 3 点: ontology 定義の
   受け皿（module の data section）、関係パターンの query 形（今は点読みだけ、決定 D6 待ち）、
   action の型検査（宣言した edit 以外に触れないこと）。
3. **WNFS 上のファイルも semantics にできる。** WNFS の node metadata は任意の CBOR map なので、
   object type の CID と property を載せられる。WNFS 自体には型がないため、型は Kotoba 側の
   IPLD Schema / Ontology CID が持つ。private partition では metadata ごと暗号化されるので、
   型情報を保存ノードに漏らさない。代わりに索引と検索は client 側になる（費用は E2 で一部実測済み）。
4. **S 式との対応は「三つの既存の head に三つの層を載せる」のが最も素直。**
   - semantic = **data**（module の `(:ontology ...)` section。`(:schemas ...)` の隣）
   - kinetic = **`perform`**（action type を名前付き operation / ability にする）
   - dynamic = **`handle`**（同じ action を、実行・検証のみ・scenario fork・replay の各 handler で解釈する）

   Palantir の `$validateOnly`・`$returnEdits`・Scenarios は、Kotoba ではそれぞれ別の handler になる。
   ここが「単にオントロジックにする」のではなく三つを統合できる理由である。
5. **用語の注意。** Palantir の公式区分は semantic（objects・properties・links）と kinetic（actions・
   functions・dynamic security）の **2 群**である。「dynamic layer」は公式の primitive ではない。
   本書では dynamic を「時間・分岐・解釈の差し替え」（scenario、simulation、model、automation、購読）
   と定義し直して使う。

---

## 1. 用語 — 三つの層を本書でどう定義するか

| 層 | Palantir での意味（一次資料） | 本書での定義 | Kotoba で担う既存の仕組み |
|---|---|---|---|
| **Semantic** | object types / properties / link types / interfaces。「nouns」 | 何が存在し、どう関係するか。**値と型** | `(:schemas ...)` の record、IPLD Schema、datom attribute、`kotoba.ontology` registry |
| **Kinetic** | action types / functions / dynamic security。「verbs」。action は制約を満たすときだけ commit される | 世界をどう変えてよいか。**効果と権限** | `perform` / `cap-call`、effect row、capability catalog、grant、receipt |
| **Dynamic** | 公式の層名ではない。architecture 文書が "dynamic" を形容詞として使い、scenario（Beta）・model・automation を挙げる | 同じ定義を、時間・分岐・仮定のもとでどう解釈するか。**解釈の差し替え** | `handle` / `defhandler`、world root（CID）、typed-eval、frontier / basis |

出典: [Ontology overview](https://palantir.com/docs/foundry/ontology/overview/)、
[Ontology system architecture](https://palantir.com/docs/foundry/architecture-center/ontology-system/)、
[Scenarios](https://www.palantir.com/docs/foundry/ontology/overview-ontology-scenario/)、
[Action types](https://www.palantir.com/docs/foundry/action-types/overview/)、
[Consistency guarantees](https://palantir.com/docs/foundry/action-types/consistency-guarantees/)。
「semantic / kinetic / dynamic の三層」を明示した Palantir の一次資料は、本調査では取得できなかった
（引用された PDF は 404）。

---

## 2. 現在地 — 既にあるもの・ないもの

### 2.1 既にあるもの [事実]

| 要素 | 場所 | オントロジーにとっての意味 |
|---|---|---|
| 宣言的な elaboration pipeline | `lang/elaboration-pipeline.edn:67-125`（reader → desugar → 名前解決 → 型・schema 推論 → effect 推論 → ability elaboration → typed KIR → Definition CID → typed-eval admission → lowering） | ontology 用の stage を **データとして足せる**。compiler に分岐を足す必要がない |
| Definition CID | `lang/code-identity.edn:22-30`。入力は `[:typed-kir :profile-version :desugar-contract-version :effect-row :interface :direct-definition-dependencies]` | action や function の識別に使える。effect row が入っているので、**触れる action を変えると CID が変わる** |
| record schema と schema identity | `src/kotoba/lang/type_system.cljk`、amu ADR 0022 / 0190（keyword + 閉じた schema graph の SHA-256、module あたり 32 個まで） | object type の property 型の土台 |
| 純 S 式 core | `lang/guest-grammar.edn:870-900`（`lam app ref perform rel query handle`）、`lang/pure-form.edn`、`lang/pure-form.ipldsch` | 三層の対応先（§5） |
| pure ability と in-language handler | `lang/state-ability.edn`（`defhandler` / `perform` / `handle ... (with h init)`、slice 1 実装済み）。ADR-2609242200 point 3 は「host ability の代わりに pure handler を入れる test」を予定している | **dynamic 層の機構そのもの**。action を host で実行する代わりに、模擬・検証用の handler で解釈できる |
| capability catalog と分類 | `lang/capability-catalog.edn`（約 45 件、各々 `:kotoba.security/classification` が `:public` 〜 `:restricted`）、`lang/capability-semantics.edn`（effect・intent・grant・capability・receipt を分離） | dynamic security / property 単位の分類の土台 |
| 操作ごとの同意 descriptor | `kotoba.app.client-runtime.v1`（正本は `kotoba-lang/kotoba` `lib/kotoba.wasmWebcomponent`。各 operation に `capability consent data-categories endpoint operation service` が必須） | action の外部呼び出しの同意面。今は `data-categories` を手で書く |
| AIUEOS の capability OS | `aiueos/90-docs/adr/0001-aiueos-phase0-capability-os.md`（"everything is a word"、broker だけが capability を渡す）、`aiueos/src/aiueos/execute.cljk:78-118`（link 時に未許可の import を拒否） | OS 資源を object、OS 操作を action として扱える土台 |
| 最小 ontology registry | `lang/compat/kotoba/ontology.kotoba`（`:tender` と `:jurisdiction`、`conforms?` は key の有無だけを見る） | 語彙の萌芽。型検査・link・action はない |
| L5 生成 PoC | `docs/disk-format-filesystem-research-20261201.md` §11.4（Schema CID → `client.kotoba` / `client.mts` / builder・consumer MCP。subset 刈り込み、Schema CID の固定、二段 ack、非単射 view の read-only を T1–T7 で確認） | semantic compiler の出力側は実証済み |
| 組織内の OSDK 実運用 | `com-junkawasaki/bot-execution-ontology`（`@osdk/maker` で 22 object / 23 link / 15 action。gate の判定は local で計算し、OSDK server は判定を緩めない）、MITHRIL-2918（`.mts` ⇄ `.mith` 双方向） | OSDK の語彙と運用の経験。ただし TypeScript 側の実装 |

### 2.2 ないもの [事実]

1. **型付きの object / link の定義。** `kotoba/schema.edn` と `aiueos/schema.edn` は `edn-datomize.cljk` が
   repo の metadata（ADR・issue・policy）から生成した Datomic attribute の一覧で、domain model ではない。
   map などの値は `pr-str` した文字列で保存されている（`aiueos/schema.edn:5-10`）。
2. **関係のパターン query。** `query` は `(kgraph-get e a)` の点読みで、grammar 自体が「この言語に
   関係パターンの形はない」と書いている（`lang/guest-grammar.edn:899-900`）。`kgraph-query` は
   scoped grant のもとでも拒否される（`:1280-1284`）。`rel` / `query` の扱いは決定 D6 待ち
   （`lang/pure-form.edn:61-62`）。
3. **名前付きで検証される action。** 業務検証と永続化の ack を 1 つの取引にまとめる言語上の形はない
   （二段 ack は E4 PoC の JS の中だけ）。
4. **Schema CID からの生成系**は PoC 段階で、compiler の stage にはなっていない。
5. **WNFS と Ayatori の接続（G3）**は未着手（`network-awai/awai-fs` に WNFS 0.3.0 の `.cljc` 実装があるだけ）。
6. user macro はない（`lang/surface-status.edn:266` `:no-guest-macros`）。`defobject` のような定義形は
   `defdesugar`（登録制の純粋な有界展開、`guest-grammar.edn:549`）か、data section で入れるしかない。

---

## 3. オントロジー基盤化のメリット（と費用）

### 3.1 メリット

| # | メリット | 根拠となる既存機構 | 今の状態との差 |
|---|---|---|---|
| M1 | **権限と同意が型から出る。** property の分類（例: `:confidential`）から descriptor の `data-categories` と同意画面の文言を生成する | capability catalog の分類、client-runtime descriptor | 今は `data-categories` を手書きしていて、実際に送るデータとの一致を誰も検査していない |
| M2 | **action が触れる範囲を compiler が証明する。** action が宣言した object type・property 以外への edit を effect 推論で拒否する | effect row が Definition CID に入っている（`code-identity.edn`） | 今の effect row は capability 単位（`:state/transact` など）で、どの object に触れるかまでは表さない |
| M3 | **ontology の版が CID で固定される。** object type・action・function がそれぞれ CID を持ち、client は Schema CID に固定される（E4 T3） | Definition CID、schema identity | Foundry は中央の版管理。Kotoba は分散のまま版を一意にできる |
| M4 | **OS が自分を記述する。** プロセス・capability・lease・ファイル・デバイスを object、spawn・grant・revoke を action とし、broker の admit を action の検証として書ける | AIUEOS の broker、`os/aiueos/contracts/*-v1.edn` | `bot-execution-ontology` が macOS 上で TypeScript でやっていることを、AIUEOS では kernel の語彙にできる |
| M5 | **AI agent の道具が型付きになる。** MCP の tool・入力 schema・権限を ontology から生成し、builder（schema を変える）と consumer（データを読む・action を呼ぶ）を分ける | E4 PoC の builder / consumer MCP（T4） | 今は agent ごとに手で道具を定義している |
| M6 | **ファイルが意味で引ける。** WNFS の node に object type を付け、「この案件に link された契約書」のような query をフォルダ階層とは別に引ける | WNFS metadata、Ayatori、datom 5-index | G3 未着手。ファイルは名前と階層でしか引けない |
| M7 | **dynamic が安く手に入る。** handler の差し替えで、同じ action を検証のみ・scenario・replay として走らせる（§5.3） | `handle` / `defhandler` | Foundry では scenario は製品機能（Beta）。Kotoba では言語機能になる |

### 3.2 費用とリスク

| # | 費用・リスク | 緩和 |
|---|---|---|
| R1 | **二つの正本。** 組織内では `.mts` を正本とする方針（MITHRIL-2918）があり、Kotoba 側に別の正本を置くと食い違う | Kotoba native では Ontology IR（CID）を正本、`.mts` を生成物にする（§4.4）。これは owner 決定が要る |
| R2 | **schema の硬直。** 閉じた型は、外部データ（open data、PLM/ERP）の取り込みで壊れやすい | `kotoba.ontology` の方針どおり「実際の connector が必要とする型だけを足す」。取り込み時は opaque に保存し、型付けは別の action にする（KOTOBA-993 の「opaque 保存と意味 query の分離」） |
| R3 | **open world と closed world の混同。** OWL は推論（open world）、Palantir の action と SHACL は検証（closed world） | Kotoba は closed world の検証を正本にし、OWL / RDF は export の projection に留める |
| R4 | **private データの検索費用。** 索引を client だけに持つため、cold の全復号が重い | E2 実測では暗号と CID 検証は全体の 18.9%、JSON decode と索引構築が約 70%。バイナリ直読、warm cache、シャード分割で下げる（research §11.5） |
| R5 | **言語の表面積が増える。** ontology 用の head を足すと grammar・desugar・backend の全てに負担が出る | 新しい special form を足さず、data section と既存の `perform` / `handle` に載せる（§5） |
| R6 | **中央集権の持ち込み。** Foundry の「backend が平文と policy を持つ」前提はそのまま使えない | governance は client 側の鍵・capability・同意で行う（research §8.3 の 3 点目） |

---

## 4. Semantic compiler — OSDK 型の生成を compiler の stage にする

### 4.1 OSDK の構造 [事実]

`@osdk/maker` の定義（`defineObject` / `defineLink` / `defineInterface` / `defineValueType` /
create・modify・delete action / `defineFunctionBackedAction`）→ ontology metadata（IR）→
`@osdk/generator` → 型付き SDK + 汎用の client runtime（`@osdk/client`）。OSDK 2.0 では生成コードと
runtime を分け、生成量は ontology の形に比例する。action 呼び出しには `$validateOnly`（検証のみ）と
`$returnEdits`（edit を返す）がある（同時指定不可）。生成されるのは、利用者に関係する ontology の
subset だけである。出典: [OSDK overview](https://palantir.com/docs/foundry/ontology-sdk/overview)、
[TypeScript OSDK migration](https://palantir.com/docs/foundry/ontology-sdk/typescript-osdk-migration/)、
[SuperRepo tutorial](https://www.palantir.com/docs/foundry/superrepo/tutorial-develop-with-a-superrepo)、
[palantir/osdk-ts](https://github.com/palantir/osdk-ts)。`@osdk/maker` は 1.0 前で API が変わり得る。

### 4.2 Kotoba での形 [推論]

```
module source ──► :closed-reader ──► :bounded-pure-desugar ──► :name-module-resolution
                                                                       │
                       (新) :ontology-resolution ◄─────────────────────┘
                            (:ontology section を Ontology IR に閉じ、Ontology CID を付ける)
                                       │
       :type-schema-inference ◄────────┘  (object type を record schema として供給)
                 │
       :interprocedural-effect-inference
                 │
       (新) :kinetic-check  (action ごとに edit 集合 ⊆ 宣言、property 分類 ⊆ grant、二段 ack の形)
                 │
       :implicit-ability-elaboration ──► :typed-hir-kir ──► :definition-cid ──► ...
                 │
       (新) :ontology-projection（target-lowering と並ぶ出力。判断を持たない生成だけ）
            ├─ client.kotoba       型付き client（Schema CID 固定、subset 刈り込み）
            ├─ client.mts          @osdk/maker 互換の定義 / OSDK 型（hosted tooling として生成）
            ├─ descriptor ops      kotoba.app.client-runtime.v1 の operations と data-categories
            ├─ MCP builder/consumer 道具と権限の分離
            ├─ datom schema        kotobase attribute（pr-str の文字列 blob をやめる）
            ├─ IPLD Schema         WNFS metadata と .awai payload の型
            └─ SHACL / OWL         外部向けの export（正本にはしない）
```

要点:

- **新しい stage は 3 つで、どれも `lang/elaboration-pipeline.edn` にデータとして足せる。** 判断を
  持つのは `:kinetic-check` だけで、`:ontology-projection` は Kotoba Lisp machine 設計の
  「境界の形（判断を持たない符号化）」と同じ扱いにする。
- **Ontology CID** は Definition CID と同じ流儀（DAG-CBOR + sha2-256、contract version を封入）で、
  Ontology IR の閉じた graph から計算する。object type・link type・action type それぞれに CID を持たせ、
  action の Definition CID は自分が参照する object type の CID を `:direct-definition-dependencies`
  経由で含む。schema を変えると、それに依存する action の CID も変わる。
- **`:kinetic-check` が M2 の実体。** 今の effect row は capability 単位（`:state/transact`）なので、
  action 単位の operation（`:action/approve-tender` など）を `lang/operations.edn` の登録制で足し、
  effect row に入れる。

### 4.3 「できるか」の判定

| 部品 | 判定 | 理由 |
|---|---|---|
| Ontology IR と CID | できる | schema identity と Definition CID の流儀をそのまま使える |
| 型付き client 生成 | できる（PoC 済み） | E4 T1–T7 |
| action の edit 範囲の検査 | できる見込み | effect 推論が fixpoint で関数を跨ぐ（`:interprocedural-effect-inference`）。operation を細かくするだけ。費用は `unknown` |
| Object Set の query | **決定待ち** | 関係パターンの形がない（D6）。§5.4 の案を owner 決定にかける |
| 二段 ack（業務検証失敗と永続化失敗の分離） | できる | E4 T5 の結果型を言語の `[:result T E]` で表せる |
| Foundry 互換 API の server | 範囲外 | Kotoba の契約は app origin に per-user API を置かない（app environment contract）。互換は client 側の型と `.mts` の projection までにする |

### 4.4 `.mts` との関係

組織の OSDK 採用（`bot-execution-ontology`、MITHRIL-2918 の `.mts` ⇄ `.mith`）と、Kotoba native の
閉包規則（新規の生 JS tooling を selfhost の範囲に足さない、native の結果を黙って他経路に戻さない）
を両立させる案:

- **Kotoba native では Ontology IR（`.kotoba` の `(:ontology ...)` と、その CID）を正本にする。**
- **`.mts` は双方向の projection にする。** `.kotoba → .mts` は `:ontology-projection` の出力。
  `.mts → .kotoba` の取り込みは hosted tooling か oracle の job として走らせ、native の gate には入れない。
- 往復の検査は「`.mts → IR → .mts` で Ontology CID が変わらない」ことにする（MITHRIL-2960 の
  unsupported 解消の考え方を借りる）。

これは R1 の owner 決定事項である（§8）。

---

## 5. S 式との対応 — semantic は data、kinetic は `perform`、dynamic は `handle`

### 5.1 Semantic: data section として書く

Kotoba には user macro がなく、`quote` も値を持たない（Data ↛ Execution、
`ADR-kotoba-syntax-layers-and-quote-position.md`）。そのため、ontology の定義は**実行されるコードではなく、
module が持つデータ**にするのが規則に合う。既にある `(:schemas {...})` の隣に置く:

```clojure
(ns procurement.ontology
  (:schemas
   {proc/Tender [:record proc/Tender [[:id :string] [:status :keyword]
                                      [:budget :i64] [:internal-cost :i64]]]})
  (:ontology
   {:object-types
    {:tender {:schema proc/Tender :key :id :title :id
              :classification {:internal-cost :confidential}}
     :jurisdiction {:schema proc/Jurisdiction :key :code}}
    :link-types
    {:tender-jurisdiction {:from :tender :to :jurisdiction :cardinality :many-to-one}}
    :interfaces
    {:dated {:properties {:published-at :i64}}}
    :action-types
    {:approve-tender {:params [[:tender [:ref :tender]] [:reason :string]]
                      :edits  {:tender #{:status}}            ; :kinetic-check が守る上限
                      :impl   approve-tender                  ; defn の名前 → Definition CID
                      :consent :each-operation}}}))
```

先例: KIF / Common Logic の CLIF（ISO/IEC 24707）、SUO-KIF / SUMO、CycL、PowerLoom の
`defconcept` / `defrelation` は、どれも S 式の ontology 言語である。semantic 側を S 式で書くことには
数十年の先例がある。Palantir の kinetic 側（検証付き action と生成）を、内容アドレスの capability 付き
ファイルシステムと組み合わせた先例は、本調査では見つからなかった。

`defobject` などの専用の head を足す案もあるが、R5 の理由で勧めない。必要なら `defdesugar` で
`(:ontology ...)` に展開する薄い糖衣に留め、「同じ Definition / Ontology CID なら糖衣」という既存の
sugar test（`lang/pure-form.edn`）で検査する。

### 5.2 Kinetic: action type を名前付き operation にする

```clojure
(defn approve-tender [t reason]
  (perform :action/approve-tender t reason))
```

- `perform` は `cap-call` と同じ権限の経路を通る（`guest-grammar.edn:899`）。action type は
  `lang/operations.edn` に登録される operation になり、effect row に `:action/approve-tender` が入る。
  これが Definition CID に封入される。
- action の実装（`:impl`）は普通の `defn` で、その中の edit は `:kinetic-check` が宣言の `:edits` と
  照合する。
- 外部への送信を伴う action は、client-runtime descriptor の operation として、property 分類から
  生成した `data-categories` と一緒に宣言される。同意は operation ごとで、ある action の同意が
  別の action を許すことはない（app environment contract のまま）。
- AIUEOS では broker の admit が action の検証になる。`spawn` / `grant` / `revoke` を action type にすると、
  受理・拒否・保留が receipt として object になり、`bot-execution-ontology` の
  admission / lease / receipt と同じ形を kernel の語彙で持てる。

### 5.3 Dynamic: `handle` で解釈を差し替える

同じ `(perform :action/approve-tender ...)` を、どの handler の下で走らせるかで意味を変える:

| handler | 意味 | Palantir での対応 |
|---|---|---|
| `commit` | 検証 → WAL → seal → ack（二段 ack） | action の適用 |
| `validate-only` | 検証だけ走らせ、edit を捨てる | `$validateOnly` |
| `return-edits` | edit を値として返し、commit しない | `$returnEdits` |
| `scenario` | 現在の world root（CID）から fork した世界に edit を積む。元の世界は変わらない | Scenarios（Beta） |
| `replay` | 記録済みの receipt 列から world を再構成する | （直接の対応なし。版の履歴に近い） |
| `simulate` | model / function を使い、仮の入力で先の状態を計算する | "running a scenario"・model |

```clojure
(handle (do (approve-tender t "budget ok")
            (assign-vendor t v))
        (with scenario world-root))   ; => [:record ... [[:value ...] [:world <fork CID>]]]
```

- これは `state-ability` slice 1 の延長である。state ability は `defhandler` / `perform` /
  `handle ... (with h init)` を実装済みで、ADR-2609242200 point 3 は「host ability の代わりに pure
  handler を入れる test」を予定している。action を host の commit でなく pure な scenario handler で
  解釈するのは、その一般化になる。
- world は既に IPLD の state root（CID）で表される（Kotoba Lisp machine 設計 §1）。scenario の fork は
  root の複製ではなく、新しい root を作るだけで済む。
- effect row の規則（handler を入れた関数の row からは、その ability が消える）により、
  「scenario の中でしか走らない関数」は commit の権限を持たないことを型で示せる。
- 制約: state ability は one-shot・tail-resumptive で、`throw` / `try` との併用など拒否される形がある
  （`lang/guest-grammar.edn` の `:state-ability` の `:note`）。scenario handler にも同じ制約がかかる。multi-shot（分岐の探索）は
  範囲外で、必要になったら別の決定にする。

### 5.4 Query: Object Set を data として書く

今の `query` は点読みだけで、`kgraph-query` は拒否される。Object Set の query は D6 の決定で入れる
必要がある。案:

```clojure
(perform :ontology/q
  {:find [?t] :where [[?t :tender/status :open]
                      [?t :tender-jurisdiction ?j]
                      [?j :jurisdiction/code "JPN"]]})
```

- query を**データとして渡し、`perform` で実行する**。新しい special form を足さず、権限は operation の
  経路にそのまま乗る。
- 実行は Kotobase / Ayatori の Datalog に任せる。private データは client の索引で走らせる。
- 型付き client（生成物）は、この形をラップした関数（`tenders-open-in` など）として出す。

### 5.5 対応表

| Palantir / OSDK | Kotoba の S 式 | 状態 |
|---|---|---|
| object type / property | `(:ontology {:object-types ...})` + `(:schemas ...)` の record | schema はあり、ontology section は提案 |
| link type | `:link-types` + datom の参照 | 提案 |
| interface | `:interfaces`（property 契約） | 提案 |
| value type | schema の制約付き型 | `unknown` |
| action type | `lang/operations.edn` の operation + `(perform :action/x ...)` | `perform` はあり、action operation は提案 |
| function | `defn`（Definition CID） | あり |
| function-backed action | `:impl` に defn を指す | 提案 |
| Object Set query | `(perform :ontology/q {...})` | D6 待ち |
| `$validateOnly` / `$returnEdits` / Scenario | `handle` + handler | handle はあり（state slice 1） |
| dynamic security / marking | property 分類 + capability + 同意 | 分類と同意はある。property 単位の結合は提案 |
| OSDK 生成 | `:ontology-projection` | PoC 済み（E4） |
| subscription | signed commit / frontier の通知 | 未接続 |
| writeback webhook | 外部 operation（descriptor の同意を伴う） | 契約はある |

---

## 6. WNFS — ファイルを semantics にする

### 6.1 WNFS が持っているもの [事実]

- public node は DAG-CBOR で、`version`・`previous`（前の版の CID）・`metadata` を持つ。`metadata` は
  「任意の key と value を持つ CBOR map でなければならない」（`Record<string, DagCbor>`）。
- private partition は次数 16 の HAMT による flat な forest。key は 2048-bit RSA の name accumulator、
  value は暗号化 block の CID。skip ratchet で版ごとの鍵を出し、temporal key はある版以降を、snapshot key は
  1 つの版だけを開く。private の metadata も public と同じ構造で、暗号化される。
- UCAN は WNFS spec にはない（Fission の Webnative / ODD SDK 側にあった）。
- `rs-wnfs` は README で「活発に開発されていない」と書いている。Kotoba / Awai は `network-awai/awai-fs` の
  WNFS 0.3.0 `.cljc` 実装を持つ。

出典: [wnfs-wg/spec](https://github.com/wnfs-wg/spec)、
[public-wnfs.md](https://github.com/wnfs-wg/spec/blob/main/spec/public-wnfs.md)、
[private-wnfs.md](https://github.com/wnfs-wg/spec/blob/main/spec/private-wnfs.md)、
[rs-wnfs](https://github.com/wnfs-wg/rs-wnfs)。

### 6.2 載せ方 [推論]

```
WNFS node metadata (DAG-CBOR map)
  "kotoba/ontology"   : <Ontology CID>           ; どの ontology の版か
  "kotoba/object-type": "tender"                  ; object type（Ontology CID の中で一意）
  "kotoba/object-key" : "T-2026-0042"             ; primary key（file ID とは別）
  "kotoba/properties" : <CID of typed IPLD block> ; IPLD Schema で型付けされた property
  "kotoba/links"      : [{"type": "tender-jurisdiction", "to": <object-key or CID>}]
content: .awai（typed IPLD payload）か opaque な bytes
```

- **型は WNFS ではなく Ontology CID が持つ。** WNFS は運ぶだけで、検証は Kotoba 側で行う。
- **5 つの Identity を混ぜない**（research §9.1）。object の primary key は file ID でも block CID でもない。
  同じ object が複数のファイルに現れ得るし、ファイルの改名で object は変わらない。
- **書き込みは action を通す。** ファイルを直接書き換えると型検査と同意を迂回するので、
  semantic な property の変更は action にし、WNFS への書き込みはその commit の結果にする。
  型を持たないファイルの保存・転送は従来どおり opaque に許し、型付けは別の action にする。
- **private では型情報も暗号化される。** 保存ノードは「どの ontology の何という object か」を知らない。
  その代わり、索引と query は client 側になる（R4）。
- **意味のディレクトリ。** Gifford らの Semantic File System（SOSP 1991）は、ディレクトリ名を query として
  読む仮想ディレクトリを持っていた。同じ考えで、Object Set の query を読み取り専用の view として mount し
  （`/tenders/status=open/jurisdiction=JPN/`）、書き込みは view が単射のときだけ action に変換する。
  非単射の view への書き込みは E4 T6 と同じく `read-only:non-injective-view` で拒否する。
- AIUEOS では、Plan 9 の process ごとの namespace の考え方で、process が受け取った capability に応じた
  view だけを mount させられる。

### 6.3 先例と新しさ

RDF を IPLD に正規化する試み（enola rdf2ipfs、iprd）や IPLD Schema はあるが、WNFS の metadata に型付きの
ontology を載せた公開例は見つからなかった。Datomic（datom と時間）、Unison（定義の hash）、
object capability（E、Spritely Goblins / OCapN）、Solid pod（RDF container と ACL）はそれぞれ部品の先例で、
これらを 1 つの言語・OS・ファイルシステムに束ねる点が新しい。

---

## 7. 統合像

```mermaid
flowchart TB
  subgraph SRC["module source（.kotoba）"]
    ONT["(:ontology ...) — semantic"]
    FN["defn + (perform :action/x ...) — kinetic"]
    H["(handle ... (with h ...)) — dynamic"]
  end
  subgraph CC["Kotoba compiler（elaboration pipeline）"]
    OR[":ontology-resolution → Ontology CID"]
    KC[":kinetic-check（edit ⊆ 宣言、分類 ⊆ grant）"]
    DC[":definition-cid（effect row に action が入る）"]
    OP[":ontology-projection"]
  end
  subgraph OUT["生成物（判断を持たない）"]
    CL["client.kotoba / client.mts"]
    DS["client-runtime descriptor ops + data-categories"]
    MCP["MCP builder / consumer"]
    SCH["datom schema / IPLD Schema / SHACL"]
  end
  subgraph RT["実行"]
    BR["AIUEOS broker（action の admit）"]
    HD["handler: commit / validate-only / scenario / replay / simulate"]
    WN["WNFS（metadata に Ontology CID、private は暗号化）"]
    AY["Ayatori / Kotobase Datalog（client 側索引）"]
  end
  ONT --> OR --> KC
  FN --> KC --> DC --> OP
  OR --> OP
  OP --> CL & DS & MCP & SCH
  H --> HD
  DC --> BR --> HD --> WN
  WN --> AY
```

---

## 8. 段階案（子 issue の粒度）

各段は 1 PR で終わり、reviewer が走らせられる受入検査を持つ（`acceptance-unit` 規則）。

| 段 | 内容 | 受入検査 | 依存 |
|---|---|---|---|
| O0 | 本 research | 文書が merge される | — |
| O1 | `(:ontology ...)` section の EDN 契約（`lang/ontology.edn`）と IPLD Schema。`kotoba.ontology` registry をこの形へ移す | 正例と負例の vector で、閉じた検査（未知の key、存在しない schema への参照、link の両端）が fail-closed になる | — |
| O2 | Ontology CID の定義と vector | 同じ ontology を書式・順序を変えて書いても同じ CID になり、property 型を 1 つ変えると変わる | O1 |
| O3 | action を operation として登録し、effect row に入れる | action を 1 つ足すと、その action を呼ぶ関数の Definition CID だけが変わる | O1、`lang/operations.edn` |
| O4 | `:kinetic-check` | 宣言外の property への edit と、grant を超える分類の property の送信が、決まったメッセージで拒否される | O3 |
| O5 | `validate-only` / `scenario` handler（state ability の一般化） | scenario の中の action 列は元の world root を変えず、fork の root を返す。commit の権限を持たない関数が型で分かる | O3、ADR-2609242200 |
| O6 | `:ontology-projection` で descriptor の `data-categories` と `client.kotoba` を生成 | 生成物が決定的（2 回の SHA-256 一致）。分類 `:confidential` の property が consumer 側の生成物に現れない | O2、E4 PoC |
| O7 | `.mts` の双方向 projection（hosted tooling） | `.mts → IR → .mts` で Ontology CID が変わらない。native の gate はこの job に依存しない | O2、R1 の決定 |
| O8 | WNFS metadata の `kotoba/*` key と、action 経由の書き込み | 型付きファイルへの直接書き込みが拒否され、action 経由なら通る。private で保存側に型情報が出ない | O4、awai-fs、G3 |
| O9 | Object Set query（D6 の決定後） | 関係パターン query が client 索引で答える。費用を実測して記録する | D6、G3 |
| O10 | AIUEOS の OS object（process / capability / lease / receipt）と broker admit の action 化 | QEMU 上で、spawn の admit・拒否が receipt の object として残る | O4、AIUEOS broker |

---

## 9. owner 決定が要る点

1. **正本の位置（R1）**: Kotoba native では Ontology IR（`.kotoba` + CID）を正本にし、`.mts` を projection に
   するか。組織の「`.mts` 正本」（MITHRIL-2918）との関係をどう書くか。
2. **D6（`rel` / `query`）**: 関係パターン query を `(perform :ontology/q <data>)` の形で入れるか。
3. **action の粒度**: action type ごとに operation を登録するか（effect row が細かくなる）、
   `:ontology/apply-action` 1 つにして action 名を引数にするか。前者は M2 を型で守れるが、operation 表が育つ。
   本書は前者を勧める。
4. **dynamic の範囲**: scenario を one-shot handler に限るか、multi-shot（分岐の探索・simulation）まで広げるか。
5. **WNFS の metadata key 名**（`kotoba/*`）と、Awai Format の manifest との分担。

---

## 10. 未測定（`unknown`）

- `:kinetic-check` を入れたときの compile 時間の増分。
- action 単位の operation を増やしたときの effect row と Definition CID 計算の費用。
- scenario fork の深さに対する world root 作成の費用。
- WNFS private での型付き object の query 費用（E2 の条件を超える規模）。
- `@osdk/maker` の API 変更に対する `.mts` projection の保守費用（1.0 前）。

---

## 11. 参照

### Kotoba / Awai（この repo と周辺）

- `lang/elaboration-pipeline.edn`、`lang/code-identity.edn`、`lang/guest-grammar.edn`、`lang/pure-form.edn`、
  `lang/pure-form.ipldsch`、`lang/state-ability.edn`、`lang/operations.edn`、`lang/capability-catalog.edn`、
  `lang/capability-semantics.edn`、`lang/surface-status.edn`、`lang/compat/kotoba/ontology.kotoba`
- `docs/disk-format-filesystem-research-20261201.md` §8–§11、`docs/kotoba-lisp-machine-design.ja.md`
- `docs/adr/ADR-kotoba-content-addressed-codebase.md`、`ADR-kotoba-semantic-bedrock-and-dependency-direction.md`、
  `ADR-kotoba-syntax-layers-and-quote-position.md`、`ADR-kotoba-pure-s-expression-core-and-cljk-surface.md`
- `kotoba-lang/aiueos`: `90-docs/adr/0001-aiueos-phase0-capability-os.md`、`src/aiueos/execute.cljk`、`schema.edn`
- `kotoba-lang/kotoba` `lib/kotoba.wasmWebcomponent`（`kotoba.app.client-runtime.v1`）、app environment contract
- `com-junkawasaki/bot-execution-ontology`（`@osdk/maker` の実運用）、Linear MITHRIL-2918

### 外部一次資料（取得日 2026-12-05）

- Palantir: [Ontology overview](https://palantir.com/docs/foundry/ontology/overview/)、
  [Ontology system](https://palantir.com/docs/foundry/architecture-center/ontology-system/)、
  [Scenarios](https://www.palantir.com/docs/foundry/ontology/overview-ontology-scenario/)、
  [Action types](https://www.palantir.com/docs/foundry/action-types/overview/)、
  [Webhooks](https://palantir.com/docs/foundry/action-types/webhooks/)、
  [Consistency guarantees](https://palantir.com/docs/foundry/action-types/consistency-guarantees/)、
  [Actions on interfaces](https://palantir.com/docs/foundry/action-types/actions-on-interfaces/)、
  [OSDK overview](https://palantir.com/docs/foundry/ontology-sdk/overview)、
  [TypeScript OSDK migration](https://palantir.com/docs/foundry/ontology-sdk/typescript-osdk-migration/)、
  [SuperRepo tutorial](https://www.palantir.com/docs/foundry/superrepo/tutorial-develop-with-a-superrepo)、
  [palantir/osdk-ts](https://github.com/palantir/osdk-ts)
- WNFS: [wnfs-wg/spec](https://github.com/wnfs-wg/spec)、[wnfs-wg/rs-wnfs](https://github.com/wnfs-wg/rs-wnfs)
- Gifford, Jouvelot, Sheldon, O'Toole, "Semantic File Systems", SOSP 1991,
  [doi:10.1145/121132.121138](https://doi.org/10.1145/121132.121138)
- Common Logic: [ISO/IEC 24707:2018](https://www.iso.org/standard/66249.html)；
  [KIF](http://logic.stanford.edu/kif/dpans.html)；[SUMO](https://www.ontologyportal.org)；
  [PowerLoom](https://www.isi.edu/isd/LOOM/PowerLoom/)；[OWL 2 syntax](https://www.w3.org/TR/owl2-syntax/)；
  [SHACL](https://www.w3.org/TR/shacl/)
- [Datomic data model](https://docs.datomic.com/whatis/data-model.html)、
  [Unison](https://www.unison-lang.org/docs/the-big-idea/)、[Spritely Goblins](https://spritely.institute/goblins/)、
  [OCapN](https://ocapn.org)、[Plan 9 namespaces](https://9p.io/sys/doc/names.html)、
  [IPLD specs](https://github.com/ipld/specs)、[enola rdf2ipfs](https://docs.enola.dev/specs/rdf2ipfs/)

外部資料のうち Datomic・Unison・Goblins・Plan 9・SUMO・PowerLoom・KIF・OWL・SHACL は、本調査では
再取得していない背景知識であり、URL は各 project の正規ページである。
