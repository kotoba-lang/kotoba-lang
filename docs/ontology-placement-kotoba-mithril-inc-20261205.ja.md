# オントロジー性をどこに置くか — Kotoba・Mithril・Inc の対応と、OSDK の object / link / action の位置

Status: **research（:proposed）** · 2026-12-05 · KOTOBA-1012。
[ontology-semantic-kinetic-dynamic-research-20261205.ja.md](ontology-semantic-kinetic-dynamic-research-20261205.ja.md)
（KOTOBA-1011）の追補で、同書 §5.1 の推奨を一部修正する（§5）。実装・正本 spec の変更ではない。

凡例: **[事実]** はコードか一次資料で確認したこと、**[推論]** は設計上の判断。
Mithril は `mithril-lang/mithril-lang` の HEAD `6303aa7`（2026-12-05 取得）を読んだ。Inc / RIPO は
junkawasaki.com の公開論考（Inc は `com-junkawasaki/inc` `1bb368d` を引く版）を読んだ。Inc の source は
この環境から直接は読めず、Lean の検証は再実行していない。

---

## 0. 要旨

1. **違和感は正しい。** OSDK の object / link / action は、(a) 主キーを持つ個体が先にあり、
   (b) 関係は個体どうしの有向二項で、(c) ある主体が個体の状態を書き換える、という**個体先行・可変更新**の
   世界観に立つ。Inc / RIPO（関係が説明上先、個体化は境界の条件から出る結果、相互作用は三項の resonance）とも、
   IPLD（内容で同一、不変、更新は新しい root）ともずれる。ずれは 4 点に整理できる（§1）。
2. **Kotoba には既に Inc に近い関係の基盤がある。** `lang/incidence.edn` と `src/kotoba/lang/incidence.cljk` は
   「role で参加者を名指しする不変の n 項関係」を内容アドレスで持ち、parents（継承）、evidence、policies、
   proposal → approval → enactment を備える（§2）。
3. **Mithril は既に「オントロジー性を分離した層」として作られている。** RDF / OWL / SHACL / BPMN と OaK による推論を
   持ち、Kotoba の S 式 grammar・checked IR・Definition CID に下ろす。依存は Mithril → Kotoba の一方向（§3）。
4. **個体先行・単一の意志による上書き・単一の正本は、Inc / RIPO の中で特殊な場合として導ける**（§6）。
   個体 = 観測による商と連続の policy、上書き = 選択と「系列の最新」の読み方、単一の正本 = frontier から一つを選ぶ policy。
   それぞれ正確になる条件（Inc の合同条件など）を持つ。OSDK の世界観は、この **view** として扱える。
5. **推奨は中間案 C**（§4）:
   - **Kotoba = 関係の基盤**: incidence、effect / ability / handler、capability / 同意、CID。特定の存在論に依らない。
   - **Mithril = 語彙と推論**: OWL / SHACL / BPMN / DM2、OaK、どの区別を観測するか（同一化）の profile。
   - **OSDK の object / link / action = Mithril が定義する view の一つ**で、Kotoba の基盤から導かれる。
     view が正確でないときは、Inc の translation と同じく失った区別を宣言する。
6. これにより KOTOBA-1011 の `(:ontology {:object-types ...})` を Kotoba core に入れる案は撤回する。
   kinetic = `perform`、dynamic = `handle` の対応は世界観に依らないので残す（§5）。

---

## 1. OSDK の object / link / action と Inc / RIPO / IPLD のずれ

| OSDK の要素 | OSDK の前提 [事実] | Inc / RIPO [事実] | IPLD [事実] | ずれ [推論] |
|---|---|---|---|---|
| **Object** | 主キー（`primaryKeyPropertyApiName`）を持つ持続的な個体。property を書き換えて状態が変わる | 個体は存在するが、その個体化には条件がある。境界は個体化の条件で、`IndividuationHypothesis` はモデルに相対的な候補（RIPO §9）。同一性は 3 つ（内容の同一、観測に対する同値 = bisimulation、時間を通じた連続 = policy 付きの `continues`）に分け、どれも他を自動では与えない（RIPO §3） | ブロックは内容で同一。可変な「もの」はなく、名前（IPNS、WNFS の name accumulator）が版の系列を指すだけ | 主キーは 3 つの同一性を 1 つに潰す。分裂・合流（RIPO の split / merge）を表せず、「二つの後継を一個体へ強制」しやすい |
| **Link** | 二つの object type の間の有向二項関係（多対一なら外部キー） | incidence の境界は endpoint（対象・role・sign・multiplicity）の並び。相互作用は三項 `resonance i j k` で、一つの入力対に複数のモードがあり得る。符号付き・有向・多項の関係を「黙って clique へ変換しない」（RIPO §9） | IPLD Link は bytes の参照（CID）。意味関係ではない | n 項関係は reify（中間 object）しないと書けず、role・符号・重複度が property に埋もれる |
| **Action** | 主体が object を create / modify / delete する。制約を満たせば commit | resonance は許容モード、`selectedMode` はその中の選択、時間発展は別の kernel（RIPO §4）。agent は遷移を提案し、提案・許可・実行試行・観測結果を分ける（RIPO §8） | 不変。更新は新しいブロックと parents で表し、前の版は残る | modify はその場の上書きで、継承（前の状態が後の条件になる）を消す。「選択された一つの結果」を primitive にし、許容モードの空間を捨てる |
| **Governance** | 中央 backend が policy で読み書きを絞る | 「存在論上の関係は権限を与えない」（RIPO §8） | CID は完全性で、認証・認可ではない（`lang/incidence.edn` `:security`） | 意味と権限を同じ中央に置く |

「individual 的」と感じる中身は、この表の三つに分けられる [推論]:

- **個体先行**: 関係より先に、主キーを持つ個体がある。
- **単一の意志が世界を書き換える**: action は一人の主体による上書きで、共起・共鳴として書かれない。
- **単一の正本**: 中央の backend が、個体の現在の状態と権限を一つだけ持つ。

ただし、OSDK の語彙そのものに価値がないわけではない。業務アプリや人が触る画面では、「この案件」「承認する」という
個体と動詞の語彙が便利である。問題はそれを**基盤に置くこと**で、**投影（view）**として出すぶんには問題ない。
しかもこの三つは、Inc / RIPO の中で条件付きの特殊な場合として導ける（§6）。

---

## 2. Kotoba に既にある関係の基盤 — incidence [事実]

`lang/incidence.edn`（237 行）と `src/kotoba/lang/incidence.cljk` の docstring は、incidence を
「role で参加者を名指しする不変の n 項関係。データと証拠であって、所持による権限ではない」と定める。

| incidence の要素 | 内容 | Inc / RIPO の対応 [推論] |
|---|---|---|
| `:incidence/roles` | `role keyword → 空でない typed-ref の集合`（typed-ref は `:cid` / `:did` / `:uri`） | Inc の Boundary の endpoint（対象・role）。**sign と multiplicity はない** |
| `:incidence/facts` | 記述 | RIPO の記述 `D` |
| `:incidence/parents` | 不変 DAG の辺。追記規則は「全ての parent が既知」 | 継承（前の状態が後の条件になる）。Holochain の previous action |
| `:incidence/evidence` | 証拠の参照 | `supports : V × C` |
| `:incidence/policies` | 方針 | `continues : ... × Policy` の Policy |
| identity | DAG-CBOR / CIDv1 / sha2-256。roles・parents・evidence・policies は順序に依らない。`:integrity-is-not-authority true` | 内容の同一性（3 つの同一性の 1 つ目だけ） |
| coordination | Syndicate dataspace。retraction は単調な tombstone。複製は検証済み CID 集合の和で、合意を前提にしない | 並行な履歴は分岐でき、黙って一つに潰さない |
| governance | `:organization/proposal` → `:organization/approval` → `:organization/enacted`。同じ conflict key の並行は明示的な分岐。wall-clock での勝者は禁止 | 提案・許可・実行を分ける（RIPO §8） |
| adapters | Holochain / ValueFlows / Syndicate / UCAN / ZCAP / W3C VC / DID | Inc の translation（何を保ち何を失うかを宣言する写像） |

足りないもの:

- role の endpoint に **sign と multiplicity** がない（Inc の Boundary とずれる）。
- **resonance**（三項・複数モード）を表す形がない。incidence は「起きた / 主張された関係」で、「許容されるモードの空間」ではない。
- **観測に対する同値**（bisimulation）と、**個体化の候補**（`IndividuationHypothesis`、`LineageAssertion`）を記録する形がない。
- `perform` / `handle`（kinetic / dynamic）と incidence の追記の結び付けがない。

---

## 3. Mithril と Kotoba の対応 [事実]

### 3.1 依存の向きと所有

- 「Mithril は Kotoba と Amu の上に乗る」（`site/lang.mithril.fund/index.html:93`）。`deps.edn:2` は
  「mithril は kotoba-lang に依存しない」とし、必要な Kotoba のコードは `vendor/` に複製している（`vendor/PROVENANCE.md`）。
- pipeline: Form ⇄ JSON-LD → RDF Dataset → typed semantic delta → executor → Kotoba HIR → Osaho の checked
  semantics と DefCID → Amu → backend（`README.md:136-143`）。
- 所有: 「Osaho が checked executable KIR と definition identity の正本。Amu が compiler / orchestrator。Mithril は
  宣言的な世界の意味と、その RDF 射影を持つ。両者は型付きの compile / call と内容の identity でだけ会う」（`README.md:145-148`）。
- 境界の原則: 「RDF をプログラム実行の IR にせず、OWL を Osaho に入れない」（`README.md:132-133`）。
  「graph の意味論は ontology から何が従うかに答え、実行 IR は checked program が何を意味するかに答える」
  （`docs/papers/ontology-as-code.md:82`）。

### 3.2 要素の対応

| 関心 | Mithril | Kotoba |
|---|---|---|
| 表面の構文 | Mithril Form（S 式、`application/vnd.mithril.form`）と JSON-LD 1.1。相互変換できる（`README.md:38-45`） | `.kotoba` / guest grammar profile 6 |
| S 式の正本 | 「Kotoba kir の S-form grammar が正本」（`docs/language/README.md:23`） | `lang/guest-grammar.edn`、`lang/pure-form.edn` |
| 語彙 | `owl/class`、`owl/object-property`、`shacl/node-shape`、`bpmn/*` など（`src/mithril/form.cljc:110-123`）。DM2 2.02 の Form ontology | `kotoba.ontology` registry（`:tender`、`:jurisdiction` の 2 型だけ） |
| 推論・検証 | OaK: OWL 2 RL、SPARQL、SHACL Core（`mithril reason`） | 型・schema 推論、effect 推論（論理推論はない） |
| データの identity | 正規化した RDF Dataset の SHA-256 と dataset CID（`README.md:1895`、`docs/language/README.md:59-76`） | incidence CID、Value CID |
| コードの identity | α 正規化した checked IR の Definition CID（callee を畳み込まないので、まだ Merkle ではない） | Definition CID（callee を `[:kotoba.definition/ref <cid>]` で畳み込む） |
| 実行 | `mithril/module` を Kotoba source に下ろす（`defn let if do` のみ、`docs/lowering-contract.md:11-27`） | Amu / Osaho |
| capability | 予定（Step C: `cap-call` / `typed-cap-call` の wrapper で、新しい source form は作らない。`docs/lowering-contract.md:46-49`） | capability catalog、grant、client-runtime descriptor |
| action の型検査 | profile ごとの閉じた catalog（例: growth は `propose-only` のみ） | effect row（capability 単位） |
| dynamic | twin の `simulated true`、BPMN token 実行、stock-and-flow（JS）。scenario / handler の抽象はない | `handle` / `defhandler`（state ability slice 1） |
| ファイル | local IPLD block store のみ。WNFS はない | awai-fs（WNFS 0.3.0 `.cljc`） |

### 3.3 コードとドキュメントの食い違い（報告）

- **`.mts` 正本の主張と実装。** Mithril の `README.md:34` は「`.mts` / OSDK が書き手の正本で、`.mith` は生成される
  相互運用の射影」とする（MITHRIL-2918 の 2026-12-02 方針）。しかし `mithril-lang/mithril-lang` には OSDK IR の読み書きも
  `.mts` の ontology source もない（`.mts` は TypeScript 宣言の fixture だけ）。round-trip の証拠も Form ⇄ JSON-LD の digest 一致である
  （`docs/papers/ontology-as-code.md:36`）。`.mts` 側の toolchain は `mithril-lang/mithril-fund` の `packages/ontology-as-code`
  にある可能性が高いが、本調査では確かめていない。
- **Mithril の一般コード層。** `mithril/module`（関数・let・if・lambda・sum type）と約 60 の `mithril/host-*` 形
  （`form.cljc:124-196`）は、汎用の型付き Lisp として Kotoba が持つ範囲と重なる。Mithril の文書自身が、これを
  Kotoba の capability wrapper へ移す legacy FFI と位置付けている（`docs/language/README.md:87-92`）。

---

## 4. 三案の比較

| | A. Kotoba 本体をオントロジックに | B. 完全分離 | **C. 関係の基盤は Kotoba、語彙と推論は Mithril（推奨）** |
|---|---|---|---|
| Kotoba が持つもの | object / link / action の語彙、Ontology CID、`:kinetic-check`（KOTOBA-1011 §4–§5） | 汎用の型付き capability Lisp だけ | incidence（関係・継承・証拠・方針）、effect / ability / handler、capability / 同意、CID |
| Mithril が持つもの | 重複する | 意味に関わること全部 | 語彙（OWL / SHACL / BPMN / DM2）、OaK の推論、観測と同一化の profile、OSDK interop profile |
| Inc / RIPO との整合 | 低い。個体先行の語彙が言語の core に入る | 中立だが、関係の基盤も言語の外に出る | 高い。core は n 項の関係と継承だけで、個体化は上の層の判断になる |
| IPLD との整合 | modify と不変の衝突を core で抱える | 中立 | incidence は既に不変・内容アドレス・parents |
| 二重検査 | Mithril と重複 | action の範囲や同意の data-categories が Kotoba の型とつながらず、OaK が実行前に再検査する | kinetic の検査は Kotoba の effect と capability、語彙の検査は Mithril と分担できる |
| 今の状態との差 | 大きい | ほぼ現状 | 現状（Mithril → Kotoba の一方向）を保ち、incidence を足場にする |
| grammar の増加 | 大きい | なし | なし（incidence は値、kinetic と dynamic は既存の `perform` / `handle`） |

C を勧める理由 [推論]:

- Inc の構成順と同じになる。Inc は carrier と構造（境界・resonance）を先に与え、その上で観測（bisimulation）と
  商（同一化）、translation を論じる。C では Kotoba が carrier と構造（incidence、CID、effect）を、Mithril が観測
  （どの区別が重要か = 語彙と SHACL）と同一化を、OSDK profile が外部系への translation を受け持つ。
- RIPO が分ける 3 つの同一性を、層ごとに置ける。内容の同一 = Kotoba の CID、観測に対する同値 = Mithril の profile、
  時間を通じた連続 = incidence の parents と policy の上に Mithril が置く判断。
- Mithril の現状の境界原則（RDF を実行 IR にせず、OWL を Osaho に入れない）と矛盾しない。

### 4.1 OSDK profile を「損失を宣言した写像」にする（view が正確でない場合。§6 も参照）

Inc の translation は、写像が何を保ち（preservation）、何を反射し（reflection）、何を足し得るかを別々に言う。
incidence → OSDK の写像に同じ規律を課す [推論]:

| incidence 側 | OSDK 側 | 失うもの |
|---|---|---|
| n 項の roles | 中間 object（reify）+ 二項 link | role の対称性、sign / multiplicity（property に落ちる） |
| parents の DAG と分岐 | 一つの主キーの object と、その現在の property | 分岐と合流。どの系列を同じ個体とするかは policy が選び、その選択は OSDK 側に残らない |
| proposal → approval → enacted | 一つの action の適用 | 許可と実行の区別、承認の証拠（OSDK 側では action log に落ちる） |
| resonance の許容モード（追加した場合） | 選ばれた一つの action | 他のモード |
| `:integrity-is-not-authority` | backend の policy | 権限の根拠（Kotoba の capability と同意は OSDK の外に残る） |

写像は保存（incidence で成り立つことが OSDK でも成り立つ）だけを約束し、反射（OSDK で成り立つことが incidence でも
成り立つ）は約束しない。OSDK 側での書き込みは、incidence 側の proposal に戻してから admission を通す。
OSDK の object を incidence の正本に直接書き戻させない。

---

## 5. KOTOBA-1011 への修正

| 1011 の箇所 | 修正 |
|---|---|
| §5.1 semantic を `(:ontology {:object-types ...})` で Kotoba に入れる | **撤回。** semantic の基盤は incidence。語彙（object type に当たるもの）は Mithril の profile |
| §5.2 kinetic = `(perform :action/x ...)` | **残す。** ただし action は「object の modify」ではなく、「proposal → admission → enactment の incidence を追記する operation」と定義する。edit 範囲の検査は「どの role・どの kind の incidence を追記できるか」の検査になる |
| §5.3 dynamic = `handle` | **残す。** RIPO §4 の「許容モード（resonance）と時間発展（kernel）を分ける」と整合する。handler が mode の選択と時間発展の解釈を受け持つ（commit / validate-only / scenario / replay / simulate） |
| §4 semantic compiler | 生成の入力を Ontology IR から「incidence の kind 定義 + Mithril の profile」に変える。OSDK `.mts` は Mithril の interop profile の出力 |
| §6 WNFS | metadata に載せるのは Ontology CID ではなく、そのファイルを参照する incidence の CID と Mithril の dataset digest。ファイルは RIPO の realized information（担体）、WNFS の name の系列は `continues` の policy に当たる |
| §8 段階案 | O1 を「incidence の roles に sign / multiplicity を足すかの決定」と「resonance を値として表すかの決定」に差し替える。O6–O7 の生成と `.mts` は Mithril 側の issue に移す |

三層の対応は次のように読み替える [推論]:

| 層 | Inc / RIPO | Kotoba（C 案） | Mithril（C 案） |
|---|---|---|---|
| semantic | 境界・incidence、観測と同一化 | incidence（n 項・不変・CID） | 語彙・SHACL・bisimulation の profile |
| kinetic | resonance（許容モード）と選択、提案・許可・実行 | `perform` → admission → incidence の追記、capability と同意 | action catalog（profile ごと）、OSDK action への写像 |
| dynamic | 時間発展の kernel、分岐する系列、継承 | `handle`（scenario / replay / simulate）、parents の DAG | twin・BPMN・system dynamics のモデル |

---

## 6. OSDK の世界観を Inc / RIPO の中の view として導く

§1 の「個体先行・単一の意志による上書き・単一の正本」は、Inc / RIPO の外にある別の世界観として扱う必要はない。
どれも Inc / RIPO の中で、**特定の条件を課した特殊な場合**として書ける。Inc 自身が、自然数の加法を
`resonance m n k ⟺ m + n = k` と書き、「値が一つに決まる演算は resonance の特殊な場合」としている。
同じ読み方で、OSDK の三つの前提を **view（関係の基盤から導く読み取り面）** として定義する [推論]。

### 6.1 三つの view

| view | 導き方（Inc / RIPO の語で） | view が正確になる条件 | 条件が崩れたとき |
|---|---|---|---|
| **個体 view**（Object と主キー） | 観測 `≈`（どの role・property の区別を見るか）で商を取り、その同値類に、連続の policy（`continues`、分岐規則つき）で時間方向の系列を結ぶ。主キーは「(観測, policy) のもとでの系列」の名前 | Inc の `QuotientResonanceCongruent`（三位置の合同）が成り立ち、policy の分岐規則が各時点で後継を一つに決める | 商は粗すぎる（同一視した二つが相互作用で区別される）。view は「粗い」と表示し、分裂・合流では主キーを黙って一つに付けない |
| **単一意志 view**（Action と上書き） | 許容モードの空間（resonance）から、選択（`selectedMode` / `glue`）が一つを選び、それを proposal → approval → enacted の incidence として、現在の head を parent にして追記する。「上書き」は「系列の最新だけを見る」読み方 | resonance が関数的（各入力対にモードが高々一つ）であるか、選択の規則が policy に書かれている。governance の閾値が一人の principal で満たされる | 複数モードや複数の承認者がある。view は action を「選ばれた一つ」として見せ、他のモードと承認の証拠は基盤に残す |
| **単一正本 view**（中央の現在状態） | parents の DAG の frontier から、policy が一つの head を選ぶ（単一 writer の constitution、または外部の合意 adapter による全順序。`lang/incidence.edn` の `:total-order :external-consensus-adapter`） | 同じ conflict key の分岐がないか、分岐を解く規則が policy にある | 分岐は `:explicit-branch-conflict` のまま見せる。wall-clock で勝者を決めない（incidence.edn が禁止している） |
| **二項 link view** | role がちょうど二つで、sign と multiplicity が自明な incidence | 元の関係が二項 | n 項は中間の個体（reify）として見せ、どの role を潰したかを view の定義に残す |

### 6.2 view の規則

- **view は基盤を変えない。** 基盤は incidence の DAG（不変・内容アドレス）。view は (観測, policy, 選択規則, frontier 規則) の組で、
  それ自体も CID を持つデータにできる。同じ基盤に、別の観測や policy で別の個体 view を重ねられる。
- **view の正確さは検査できる。** 個体 view では、有限で列挙されたモデルなら bisimulation を最大不動点として計算でき（RIPO §3）、
  合同条件も有限の場合は検査できる。検査の結果を view に添えて、「正確」「粗い（失った区別の一覧つき）」を区別する。
- **view からの書き込みは基盤の proposal に戻す。** view 上の「modify」は、view が単射（書き込み先が一意に決まる）のときだけ、
  基盤への proposal incidence に翻訳する。単射でない view（集計、粗い商）への書き込みは拒否する（E4 T6 の
  `read-only:non-injective-view` と同じ規則）。
- **OSDK は view の一つの書き方になる。** `@osdk/maker` の object / link / action 定義は、上の view の組を外部に書き出した形である。
  §4.1 の「損失の宣言」は、view が正確でない場合に何を失ったかの一覧に当たる。

### 6.3 C 案への効き方

- Kotoba が持つのは基盤（incidence、effect / handler、capability）と、**view を評価する仕組み**（商・選択・frontier の規則を
  データとして受け取り、基盤から読み取り面を作る）。
- Mithril が持つのは、どの観測と policy を採るかという **view の定義**（語彙・SHACL・profile）。
- OSDK の object / link / action は、Mithril が定義する view の一つで、Kotoba の基盤から導かれる。基盤の外にある別の世界観ではない。
- これにより、業務の画面には個体・動詞・現在状態の語彙を出しつつ、基盤は関係先行・不変・分岐可能のままにできる。
  個体先行の読み方が必要な場面では、その条件（合同、選択規則、frontier 規則）を明示した上で使う。

### 6.4 実装（KOTOBA-1013、2026-12-05）

この節の view と、その下の基盤・kinetic・dynamic を、純粋関数と契約 EDN として実装した。native の `.kotoba` 版は `native/src/kotoba/lang/` の `inc.kotoba`・`ripo.kotoba`・`ripo_kinetic.kotoba`（KOTOBA-1017、2026-12-25）。言語への統合（`perform` / `handle`）は含まない。

| 層 | 契約 | 参照実装（oracle） | 内容 |
|---|---|---|---|
| 基盤（Inc） | `lang/inc.edn` | `oracle/src/kotoba/lang/inc.cljc` | incidence を有限 Inc モデルとして読む。approxEq、最大 bisimulation、selection の健全性、関数性、結合性、商の合同と厳密降下、写像の保存・反射 |
| semantic | `lang/ripo.edn` | `oracle/src/kotoba/lang/ripo.cljc` | RIPO の型付き関係（about / valid-at / transition / observes / supports / continues）、個体 view・二項 link view・単一正本 view、単射のときだけの write-back |
| kinetic・dynamic | `lang/ripo-kinetic.edn` | `oracle/src/kotoba/lang/ripo_kinetic.cljc` | action = resonance のモード選択（proposal → admission → enactment の 3 incidence、権限は注入した検査）、handler（commit / validate-only / return-edits / scenario / replay） |

参照実装は `oracle/` の `.cljc`（owner 指示 2026-12-05、KOTOBA-1018）。gate・build・実行経路には入らず、正本は `lang/*.edn` の契約と `.kotoba` 版。実行方法は `oracle/ORACLE.edn`。

incidence の payload と CID は変えていない。sign と multiplicity は facts の `:inc/signs` / `:inc/mults` から読む（§7 の 3 の決定待ち）。

## 7. owner 決定が要る点

1. **C 案を採るか**（Kotoba は関係の基盤、オントロジーの語彙と推論は Mithril、OSDK は Mithril の interop profile）。
2. **Mithril の正本**: MITHRIL-2918 の方針（`.mts` が書き手の正本）と、C 案（OSDK は損失のある投影）は向きが逆である。
   OSDK を Foundry との相互運用に限るなら `.mith`（Form / JSON-LD）を正本に戻す案があり、業務アプリの書き手体験を優先するなら
   `.mts` 正本のまま、Kotoba 側は incidence を正本として `.mts` を入口の一つとして扱う案がある。
3. **incidence の roles に sign と multiplicity を足すか**（Inc の Boundary に合わせる。CID の payload version が変わる）。
4. **resonance を Kotoba の値として持つか**（許容モードの空間を言語の側に置くか、Mithril / OaK の推論に任せるか）。
5. **Mithril の一般コード層**（`mithril/module`、`mithril/host-*`）を Kotoba に降ろす時期（Mithril の Step C）。
6. **view を評価する仕組みを Kotoba に置くか**（§6.3）。置かない場合は Mithril / OaK が基盤を読んで view を作る。

---

## 8. 参照

- Kotoba: `lang/incidence.edn`、`src/kotoba/lang/incidence.cljk`、`lang/guest-grammar.edn`、`lang/state-ability.edn`、
  [ontology-semantic-kinetic-dynamic-research-20261205.ja.md](ontology-semantic-kinetic-dynamic-research-20261205.ja.md)
- Mithril（`mithril-lang/mithril-lang` `6303aa7`）: `README.md`、`deps.edn`、`docs/lowering-contract.md`、
  `docs/language/README.md`、`docs/papers/ontology-as-code.md`、`src/mithril/form.cljc`、`site/lang.mithril.fund/index.html`
- Inc / RIPO（junkawasaki.com）: [Inc — Constructing Mathematics from Relations](https://junkawasaki.com/en/posts/foundations-of-relational-mathematics)、
  [Relational Informational Process Ontology](https://junkawasaki.com/en/posts/foundations-of-relational-informational-process-ontology)、
  [Toward computable RIPO](https://junkawasaki.com/en/posts/toward-computable-ripo)。Inc の source は
  `com-junkawasaki/inc` `1bb368d`（論考が引く版）
- Linear: KOTOBA-1011、KOTOBA-1012、MITHRIL-2918
