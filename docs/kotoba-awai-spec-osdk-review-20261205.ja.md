# Kotoba と Awai の全体仕様を OSDK で定義・比較する（2026-12-05）

Linear: [KOTOBA-1027](https://linear.app/kotobalabs/issue/KOTOBA-1027)。

この文書は、Kotoba と Awai の全体仕様の主な規則を OSDK の ontology（object・link・action）として定義し、比較と計算をした報告です。
対象は、どの文書がその規則を述べているか、どこが正本か、文書同士とコードが合っているかです。

構成は KOTOBA-1019（`docs/agents-ci-osdk-review-20261205.ja.md`）と KOTOBA-1017（`docs/amu-constraints-osdk-review-20261205.ja.md`）に合わせました。

- `ontology.mts` で型を定義する。
- `maker` で IR に compile する。
- `compute.mts` が objects を IR と照合し、比較と計算をして `computed.json` を書く。

文書と script は `docs/kotoba-awai-spec-osdk/` にあります。
これは報告です。仕様、ADR、AGENTS.md には手を入れていません。直すべき点は §6 に提案として挙げ、owner の決定に回します。

## 0. 測定の範囲

### 読んだ revision

`computed.json` の `revisions` に同じ値があります。

| repo | revision | 読んだもの |
|---|---|---|
| kotoba-lang/kotoba-lang | `b51df295`（main、2026-12-05） | `AGENTS.md`、`lang/*.edn`（64 件）、`docs/lang/README.md`、`docs/lang/semantics-ssot.md` |
| kotoba-lang/kotoba | `67b14bad`（main、2026-12-05） | `lib/kotoba.wasmWebcomponent/docs/app-environment-contract.md`、`src/kotoba-client-runtime.js` |
| network-awai/network-awai-apex | `3cdcda5c`（main、2026-12-05） | ADR 0026、ADR 0031、`docs/itonami-dapp-distribution-index.md` |
| network-awai/awai-os | `4e00e34d`（main、2026-12-05） | `AGENTS.md`、`docs/otehon/aosp-platform-decision-20261117.md`、`release.json`、`UpdatePolicy.java`、`deploy/*/wrangler.jsonc`、Store カタログ r114 |
| cloud-itonami/itonami-agent | `27077106` | `AGENTS.md` の「Two CLIs」 |
| com-junkawasaki/root | `18eaa827` | `AGENTS.md` の「CDCI」節 |
| workspace `github/AGENTS.md` | git 管理外。sha256 `c295d0ff274f8dec…` | Kotoba end-user apps、区分、CLI 分離、JVM/nbb、Otehon、Meiji の各節 |
| network-awai/app-itonami-*（64 repo） | 各 repo の `origin/HEAD`（2026-12-05 に fetch）。`objects.json` の `Product` に記録 | tree の一覧だけ |

### 再現手順

```
maker -i docs/kotoba-awai-spec-osdk/ontology.mts -o IR.json
node docs/kotoba-awai-spec-osdk/compute.mts IR.json GITHUB_ROOT
```

- `GITHUB_ROOT` は `<org>/<repo>` の clone を持つ directory です。
- `compute.mts` は、`objects.json` に固定した revision の git object だけを読みます。手元の checkout の状態には左右されません。
- repo や revision が無いときは `unknown` を返し、0 にはしません。

### 使った道具

- `@osdk/maker` 0.94.0（`workspaces/shared/osdk-command-interceptor` のもの）。
  - `ontology.mts` から `@osdk/maker` を解決できるよう、その `node_modules` を置いた作業 directory に複製して compile しました。
  - IR の sha256 は `05abb7361335659a…`。
- Node.js v26.0.0。

## 1. OSDK の型

| OSDK 型 | 件数 | 中身 |
|---|---|---|
| Object `SpecDocument` | 22 | 文書 1 件を 1 revision で。system（kotoba・awai・workspace）、kind（contract・adr・agents・index・decision・edn-spec・prose-spec・code）、文書が名乗る status |
| Object `SpecRule` | 16 | 規則 1 件。topic と、誰が決めたか |
| Object `RuleStatement` | 62 | ある文書のある行が、ある規則を述べていること。役割と、正本との関係を持つ（下の表） |
| Object `Component` | 14 | 部品。app-environment-contract の役割の分け方（static hosting、browser runtime、remote service、bot fleet、build/release、control plane）に language・os・store-host を足したもの |
| Object `Dependency` | 10 | 部品から部品への依存。出典の file:line と、依存先の状態 |
| Object `ProductClass` | 3 | JUN-1416 の区分。Itonami dapp、Awai app、どちらでもない |
| Object `Product` | 64 | `app-itonami-*` の repo。区分は tree から計算する |
| Object `CodeCheck` | 18 | 文書の主張のうち、コードで確かめられるもの。probe は path-exists・grep・blob-equal |
| Link | 7 | rule→statement、document→statement、rule→code check、document→component、component→dependency（from、to）、class→product |
| Action | 2 | `create-object-rule-statement`、`create-object-code-check`。今回は記録の型として定義しただけで、実行はしていない |

`RuleStatement` の役割（`role`）は次の 6 つです。

- `canonical`: 正本
- `summary`: 要約
- `copy`: 写し
- `origin`: 決定の出どころ
- `reference`: 参照
- `implementation`: 実装

正本との関係（`agreement`）は次の 6 つです。

- `agrees`: 一致
- `diverges`: 食い違い
- `stale`: 古い
- `omits`: 欠落
- `scope-differs`: 範囲が違う
- `unknown`: 不明

この二つは、私が文書を読んで付けた判定です。計算ではありません。
`compute.mts` が計算するのは集計と、`CodeCheck` と `Product` の結果です。

`compute.mts` は最初に次を確かめます。合わなければ止まります。

- 各 object の property が IR の ObjectType と一致すること。計算で埋める property は objects 側に置かない。
- 主キーが重複しないこと。
- link の外部キーがすべて相手の object に解決すること（240 件）。

## 2. 規則ごとの比較

`compute.mts` の出力です。

- 「正本」は、`canonical` の文書の数です。
- 「範囲」は、述べている文書の system です。
- 「ずれ」は、`agrees` 以外の記述の数です。

| id | 規則 | 記述 | 正本 | 範囲 | ずれ |
|---|---|---|---|---|---|
| R1 | app origin は静的配信のみ | 5 | 1 | awai+kotoba+workspace | 0（ただし R1-d は unknown） |
| R2 | 外部操作は共有 broker を通し、操作ごとに同意 | 5 | 1 | awai+kotoba+workspace | 0 |
| R3 | 製品は正本の broker をそのまま import か copy する | 3 | 1 | awai+kotoba+workspace | 1 |
| R4 | 信頼された host は、4 条件の下で常設の更新承認を持てる | 3 | 1 | awai+kotoba+workspace | 1 |
| R5 | 6 つの役割を分ける | 3 | 1 | awai+kotoba+workspace | 1 |
| R6 | Otehon と Native を分け、黙って fallback しない | 5 | 1 | awai+kotoba+workspace | 0 |
| R7 | Awai OS の製品基盤は AOSP。NixOS desktop 経路は deprecated | 5 | 1 | awai+workspace | 2 |
| R8 | Itonami dapp と Awai app の区分 | 3 | 1 | awai+workspace | 0 |
| R9 | hermes と itonami の CLI の分離 | 4 | 1 | awai+workspace | 1 |
| R10 | JVM・nbb・Babashka は CI で使ってよい。native には入れない | 5 | 1 | awai+kotoba+workspace | 3 |
| R11 | Hy の扱い | 2 | **2** | awai+workspace | 1 |
| R12 | 現行のコードネームは Meiji | 3 | 1 | awai+workspace | 0 |
| R13 | Cloudflare は DNS・静的配信・Tunnel・状態を持たない Worker だけ | 5 | 1 | awai | 3 |
| R14 | 登録・文書・integrity は権限を与えない | 5 | **4** | awai+kotoba | 0 |
| R15 | Kotoba と Amu の native は selfhost のみ | 3 | **2** | awai+kotoba+workspace | 0 |
| R16 | Kotoba の受理する言語面の持ち主は一つ | 3 | **3** | kotoba | 1 |

**Kotoba と Awai の重なり（`overlap`）**

R1〜R6、R10、R14、R15 の 9 件は、Kotoba 側と Awai 側の両方の文書に記述があります。
Kotoba 側だけで閉じるのは R16 の 1 件です。Awai 側（と workspace）だけで閉じるのは R7〜R9、R11〜R13 の 6 件です。

## 3. 結果

### 3.1 正本が二つ以上あるもの（`multiCanonical`: R11、R14、R15、R16）

| id | 正本 | 見立て |
|---|---|---|
| R11 | workspace `AGENTS.md:173` と ADR 0026 `:58,84` | **二つの文書が、Hy を別の範囲について決めている。** workspace は oracle の言語から Hy を外して Basilisp にした（2026-11-07）。ADR 0026 D3 は Otehon の実行経路で Hy を標準で許可し、「上の表は Hy の扱いを変えない」と書く。互いを参照していない。矛盾ではないが、読む人は範囲の違いに気づきにくい |
| R14 | `app-environment-contract.md:14`、`lang/incidence.edn:11`、`lang/component-role-model.edn:15-17`、ADR 0026 `:373` | 同じ原則（索引や文書や integrity は権限を作らない）を、層ごとに別の文書が述べている。どれも自分の層の正本で、食い違いはない。共通の上位文書は無い |
| R15 | kotoba-lang `AGENTS.md:29-80` と com-junkawasaki/root `AGENTS.md:91-103` | repo の規則と workspace 全体の CDCI 規則。内容は一致する |
| R16 | `docs/lang/README.md:136`（`lang/guest-grammar.edn` が持つ）、`docs/lang/semantics-ssot.md:3-5`（この文書と `lang/conformance` が持つ）、`lang/guest-grammar.edn:4` | **言語の意味と受理する面について、正本を名乗るものが二系統ある。** SSoT は `guest-grammar.edn` を挙げず、README は SSoT を正本として挙げない |

### 3.2 正本が git の外にあるもの（`untrackedCanonical`: R11）

R11 の oracle 言語の決定（Hy から Basilisp へ）の正本は、git 管理外の workspace `AGENTS.md:173` だけです。
revision で固定できず、PR で review できません。
他の規則は、workspace `AGENTS.md` を要約として持つだけで、正本は git の中にあります。

### 3.3 正本の宣言が無い Kotoba の spec（`lang/*.edn`）

`lang/*.edn` 64 件について、ファイルが自分の正本・日付・状態を宣言しているかを数えました。

- 宣言の判定は次の通りです。
  - `:<ns>/authority` または行頭の `:authority` があれば、正本の宣言あり。
  - `/as-of` があれば、日付あり。
  - `/status` があれば、状態あり。

| 項目 | 件数 |
|---|---|
| 正本の宣言あり | 34 |
| 日付あり | 21 |
| 状態あり | 20 |
| **どれも無い** | **22** |
| `lang/` の外から一度も参照されないもの | 0 |

どれも無い 22 件には、`incidence.edn`、`incidence-vectors.edn`、`limits.edn`、`diagnostics.edn`、`version-policy.edn`、`wasm-component-platform.edn` などが入ります。全件は `computed.json` の `langSpecs.summary.withNone` にあります。

- `incidence.edn` は版（`:kotoba.lang.incidence/version 1`）だけを持ちます。
  - 同じ incidence 系の `inc.edn`、`ripo.edn`、`ripo-kinetic.edn` は、正本・日付・状態をすべて持ちます。
- `limits.edn:139` は、一部の上限について `{:authority "lang/guest-grammar.edn"}` と委譲を書いています。ファイル全体の宣言ではないので、上の判定では数えていません。

### 3.4 Kotoba と Awai の依存関係

| 向き | 件数 |
|---|---|
| awai → kotoba | 7 |
| awai → awai | 2 |
| kotoba → kotoba | 1 |
| kotoba → awai | 0 |

依存は Awai から Kotoba への一方向だけでした。Kotoba 側の仕様で Awai の部品に依存するものは、読んだ範囲にはありません。

Awai が依存している Kotoba の部品は次の通りです。

- 正本の broker（D1、D2、D7）
- Amu selfhost（D3、D5）
- Kotoba 言語（D4）
- WNFS profile（D6）

依存先が未実装なのは D6 です。

- awai-os `AGENTS.md:194-197` は、アプリ内ストレージに AwaiFS/WNFS を使うと定めています。
- 一方、Kotoba の `lang/wnfs-compat.edn` は `:status :proposed`（as-of 2026-11-27）で、本文で「runtime qualification は主張しない」と書いています。

部品の役割は、app-environment-contract `:48` の 6 つ（static hosting、browser runtime、remote service、bot fleet、build/release、control plane）がすべて 1 件以上の部品で埋まりました。
control plane は ADR 0026 D3 の etcd だけです。

### 3.5 製品の区分（JUN-1416 の規則を tree に当てた結果）

規則（index §0、`docs/itonami-dapp-distribution-index.md:29-30`）は「repo に bot profile（`hermes/profiles/<name>/` か itonami profile）があれば Itonami dapp」です。
「itonami profile」の repo 内の置き場所は、どの文書にも書かれていません。
今回は次を itonami profile と数えました。

- `itonami/profiles/<name>/`
- `profiles/<name>/itonami.edn`

Tauri は `tauri.conf.json` の有無で見ました。

| 区分 | repo 数 |
|---|---|
| Itonami dapp | 12 |
| Awai app | 39 |
| どちらでもない | 13 |

- Itonami dapp の 12 件のうち 7 件は Tauri でもあります。
  - 規則どおり bot profile を優先して Itonami dapp にしました。
  - これらが wallet と DID と自律稼働の要件を満たすかは、tree からは分かりません（`unknown`）。
- 判定できない置き方が 1 件あります。
  - `app-itonami` の `aiueos/itonami.edn` は、profile の外にある `itonami.edn` です。
  - 同じ repo に `hermes/profiles/` があるので、区分そのものは変わりません。
- Store カタログ r114（`store/distribution/dev-20261123-r114/catalog-rev114-raw.json`）は 17 件を載せています。
  - 各項目は `id`、`name`、`publisher`、`versionCode`、`artifacts` を持ち、出典の repo を持ちません（CodeCheck C16）。
  - repo で区分する規則を、掲載中の製品に機械的に当てることはできません。

### 3.6 コードと文書の不一致（Code first）

`CodeCheck` 18 件の結果は、成り立つものが 12 件、成り立たないものが 6 件でした。`unknown` はありません。

成り立たない 6 件は次の通りです。規則に従い、コードを実態として報告します。

| id | 文書の記述 | コードの実態 |
|---|---|---|
| C4 | ADR 0026 `:527` は、broker を `nixos/otehon/shell/vendor` に固定すると書く | その path は awai-os `4e00e34d` に無い。broker の複製は `otehon/shell/vendor/kotoba-client-runtime.js` にある |
| C11 | ADR 0031 `:32,41,426` は、Durable Objects に依存せず、中継は状態を持たない Worker か利用者の node で行うと決めている（owner 2026-11-07） | awai-os `deploy/awai-link/relay/wrangler.jsonc:8` が Durable Object（`TOPIC`）を bind している。ADR 0026 `:349` もこの食い違いを記録している |
| C12 | 同上 | awai-os `deploy/awai-mailbox/wrangler.jsonc:9` が Durable Object（`TOPIC`）を bind している |
| C13 | ADR 0026 `:78` は、更新の確認記録を `docs/otehon/update-0.1.0.md` と書く | 実体は `archive/nixos/docs/otehon/update-0.1.0.md` に移っている |
| C14 | ADR 0026 `:79-81` は、`docs/otehon/media-0.1.0.md` と書く | 実体は `archive/nixos/docs/otehon/media-0.1.0.md` |
| C16 | index §0 は、repo で区分する（`:29-30`） | Store カタログに repo の項目が無い（§3.5） |

成り立つもののうち、補足が要るものは次の通りです。

**C3（正本の broker）**

- 契約 `app-environment-contract.md:26-32` は「この path は設計上の要件で、source があることの証明ではない」と書いています。
- 実際には `lib/kotoba.wasmWebcomponent/src/kotoba-client-runtime.js` は 3,141 行あり、次の処理を実装しています。
  - app origin への呼び出しを拒否する（`:663`）。
  - `each-operation` 以外の同意を拒否する（`:803`）。
- 但し書きは、現状より古い内容になっています。

**C5・C6（awai-os の broker の複製）**

複製はどちらも、正本のある revision とバイト単位で一致しました（blob の一致）。

| 複製 | 一致した正本の revision | 正本の最新からの遅れ |
|---|---|---|
| `otehon/shell/vendor/` | `d6ff50e6b`（2026-11-23） | 1 commit |
| `otehon/shell/vendor-dougaka/` | `ae0a75e39`（2026-11-17） | 13 commit |

契約の「そのまま copy する」には合っています。遅れの許容範囲を決めた文書はありません。

**C7・C8（常設の更新承認）**

- 契約 `:39-46` の常設の更新承認は、正本の broker には実装されていません（`standing` は 0 件）。
- 実装は Awai の Store host にあります。
  - `UpdatePolicy.java:121-162`
  - 拒否理由: `approval-off`、`approval-expired`、`catalog-signature`、`package-changed`、`signer-changed`、`not-newer`、`digest`、`new-permission`（`:153`）、`new-operation`（`:156`）など。
- 契約は、この承認を host が持つとしているので、配置は契約どおりです。
- 契約の 4 条件目は、更新が permission も external operation も endpoint origin も data category も増やさないことです。
  - このうち endpoint origin と data category の増加を `new-operation` が捕えるかは、`operations` の中身を読んでいないので `unknown` です。

**C9（kotoba-lang の CI）**

- kotoba-lang の workflow（`native-site-linux.yml`、`native-site-release-observation.yml`、`native-typed.yml`）に、JVM・nbb・Babashka の使用はありません。
- workspace の規則は CI でこれらを使うことを許していますが、この repo では使っていません。
  - これは `AGENTS.md:74-75` の「CDCI has only the Amu selfhost and Kotoba native gates」と一致します。

### 3.7 文書同士のずれ（`agrees` 以外の記述）

§3.6 と重ならないものを挙げます。

| 記述 | 関係 | 内容 |
|---|---|---|
| R4-b workspace `AGENTS.md:120-130` | omits | 要約は「app or bot code must not mint, persist or broaden an approval」だけを書く。正本 `app-environment-contract.md:39-46` にある、host が持つ常設の更新承認の例外が要約に無い。要約だけを読むと、Store の自動更新（`UpdatePolicy.java`）が規則違反に見える |
| R7-e workspace `AGENTS.md:196` | diverges | 「既存 Nix の install・partition・EFI・VM・鍵・fleet と回復経路を保存し」と書く。正本の AOSP 決定 `:5` は「既存 Nix は cleanup してよい」「Nix 経路は deprecated」とし、awai-os `AGENTS.md:127-146` は install 経路を `archive/nixos/` に移して「not evaluated or built here」とした。鍵・認証情報・Android データの保全は三者で一致する。食い違うのは install 経路を保存するかどうか |
| R7-c ADR 0026 `:34` | stale | D1 の表は今も「OS = NixOS」。冒頭 `:10-19` の追補が AOSP を優先すると書くが、表そのものには注記が無い |
| R9-d ADR 0026 `:601` | stale | 改定先を `kotoba-lang/itonami-agent/AGENTS.md` と書く。repo は cloud-itonami に移った（AWAI-3327）。正本は `cloud-itonami/itonami-agent/AGENTS.md:36` |
| R10-c ADR 0026 `:609` | stale | root `AGENTS.md` に入れる文として「JVM と nbb を CI に戻さない方針は同じ」と書く。2026-11-17 の撤回（root `AGENTS.md:103`）で古くなった |
| R10-d ADR 0026 `:657` | stale | 未決定事項 14「cljs のコンパイルに使う Java を CI に置くか」。2026-11-17 の撤回が答えているように読めるが、未決定のまま残っている。答えになっているかは owner の確認が要る |
| R13-c ADR 0026 `:349,659` | stale | 中継の食い違いと未決定事項 16 を未解決として残す。ADR 0031 `:426` が owner の決定（2026-11-07、Durable Objects に依存しない）を記録している |
| R5-c awai-os `AGENTS.md:13` | scope-differs | OS・Store・配布 Worker・awai.link relay が一つの repo にある。契約 `:48` の役割の分離は、repo ではなく directory で分けている |
| R16-b `semantics-ssot.md:3-5` | scope-differs | §3.1 の R16 |
| R1-d index `:103-106` | unknown | 公開記録 API（`GET /api/v1/dapps/publications`）が app origin で動く形と、静的配信のみの契約がどう両立するか。index 自身が未確認と書いている |

## 4. Awai 側に成果物を置くか

置きませんでした。成果物は kotoba-lang/kotoba-lang の `docs/kotoba-awai-spec-osdk/` だけにあります。

理由は三つです。

1. **同じものを二か所に置かない。** 今回の結果の多くは、同じ規則を述べる文書の重複と、その片方が古くなることでした（§3.1、§3.7）。同じ ontology と objects を Awai 側にも置くと、同じ問題を増やします。
2. **依存の向きに合わせる。** 依存は Awai → Kotoba の一方向です（§3.4）。比較に使う共通の型（規則・記述・部品）と前例（KOTOBA-1017、KOTOBA-1019）は Kotoba 側にあります。
3. **Awai 側の文書を書き換えない。** 書き換えは owner の決定に回すので、この PR は Awai の repo に触れません。

Awai 側から見つけやすくしたい場合は、network-awai-apex の `docs/itonami-dapp-distribution-index.md` から、この文書への 1 行のリンクを足す方法があります。これは §6 の P8 として提案に含めます。

## 5. 測れなかったもの（`unknown`）

- Itonami dapp 12 件が wallet、DID、自律稼働の要件を満たすか（§3.5）。
- Store に掲載中の 17 件が、どの repo の、どの区分の製品か（§3.5）。
- `UpdatePolicy` の `new-operation` が、endpoint origin と data category の増加を捕えるか（§3.6）。
- 公開記録 API の稼働先と、静的配信の契約との関係（R1-d）。
- 常設の更新承認（R4）を契約に入れた日付と決定者。契約の本文に日付が無い。
- 読んでいない範囲。
  - `docs/lang/` のうち README と SSoT 以外の 28 件。
  - awai-os `docs/otehon/` のうち AOSP 決定以外。
  - ADR 0026 以外の apex ADR（0031 は Durable Objects の行だけ）。
  - これらに、ここで挙げた以外のずれがあるかは `unknown` です。
- `RuleStatement` の `agreement` は、私の読みによる判定です。別の人の判定との一致率は測っていません。

## 6. 提案（owner の決定に回すもの。この PR では適用しない）

| # | 提案 | 根拠 |
|---|---|---|
| P1 | 中継と mailbox の Durable Objects について、二つのどちらかを決める。(a) ADR 0031 の決定に合わせて、状態を持たない Worker か node に移す。(b) ADR 0031 を改めて例外として認める。決めたら、ADR 0026 の未決定事項 16 と `:349` を閉じる | C11、C12、R13-c |
| P2 | ADR 0026 の古い参照を直す。`:527` は `otehon/shell/vendor` に、`:78-81` は `archive/nixos/docs/otehon/` に、`:601` は `cloud-itonami/itonami-agent` にする。`:609` は撤回済みと注記する。`:34` の表には「製品 OS は冒頭の追補で AOSP」と注記する | C4、C13、C14、R9-d、R10-c、R7-c |
| P3 | ADR 0026 の未決定事項 14（Java を CI に置くか）が、2026-11-17 の撤回で解決したかを確認して閉じる | R10-d |
| P4 | workspace `AGENTS.md` の Otehon 節（`:196`）を、awai-os の現状に合わせる。install 経路は archive に移した。cleanup は runbook に従う。鍵・認証情報・データは保全する | R7-e |
| P5 | workspace `AGENTS.md` の契約要約（`:120-130`）に、host が持つ常設の更新承認の例外を 1 行で足す | R4-b |
| P6 | Hy の扱いを二つの文書で相互に参照させる。oracle の言語（workspace）と、Otehon の実行経路（ADR 0026 D3）。あわせて、oracle 言語の正本を git の中に置くか決める | R11、§3.2 |
| P7 | Kotoba の言語面の正本を一本にするか、`semantics-ssot.md` と `docs/lang/README.md` が互いを名指しするようにする。`lang/*.edn` で正本・日付・状態の宣言が無い 22 件に宣言を足すかも決める（少なくとも `incidence.edn`） | R16、§3.3 |
| P8 | JUN-1416 の区分を機械的に当てられるようにする。「itonami profile」の repo 内の置き場所を決める。Store カタログの各項目に出典の repo を持たせる。Itonami dapp の wallet・DID の確かめ方を決める | §3.5、C16 |
| P9 | 契約 `app-environment-contract.md:26-32` の「source があることの証明ではない」という但し書きを、現状（実装あり、file:line）に合わせる。awai-os の broker の複製が正本から何 commit 遅れてよいかも決める | C3、C5、C6 |
| P10 | `app-environment-contract.md:39-46`（常設の更新承認）に、決定の日付と決定者を書く | §5 |

## 7. 成果物

| file | 中身 |
|---|---|
| `docs/kotoba-awai-spec-osdk/ontology.mts` | object 8・link 7・action 2 |
| `docs/kotoba-awai-spec-osdk/objects.json` | 出典つきの object。文書は repo・path・revision。記述は行 |
| `docs/kotoba-awai-spec-osdk/compute.mts` | IR との照合、比較、計算 |
| `docs/kotoba-awai-spec-osdk/computed.json` | 計算の結果。規則の集計、依存、コード検査、製品の区分、`lang/*.edn` の宣言 |
