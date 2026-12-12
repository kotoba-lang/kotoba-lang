# kana — 日本語の音韻と格構造から設計するオントロジー計算

Status: **research / experimental implementation** · 2026-12-12 · KOTOBA-1040

## 目的と結論

日本語の母音・子音・濁音・半濁音を、Kotoba 上の実行可能な関係計算の
表面表現として使う。音韻的な区別、自然言語の意味、計算の規則を別々に保持する。
「音素には普遍的な存在論的意味がある」とは主張しない。

提案は **子音 = 関係操作の系統、母音 = 成立モード、助詞 = 格フレームへの入口**。
今回実装したのは、か行の五モード、有限かなプロファイル、純粋評価器、
既存 incidence への命題の投影である。自然日本語の自由文パーサ、音声認識、
Palantir 接続、効果を持つ実環境への実行は含まない。

成果物:

- 実験契約: `lang/kana.edn`
- native 実装: `native/src/kotoba/lang/kana.kotoba`
- native 受入: `native/test/kotoba/lang/kana_test.kotoba`
- 入力 pin / CI 接続: `native/native.json`
- 日付付き観測: `docs/evidence/kana-20261212/`

これは既存コンポーネントを縮小して selfhost 移植済みと呼ぶものではない。
新規の限定された研究コンポーネントであり、既存 Inc/RIPO の完成を主張しない。

## 1. 研究仮説と区別

| 区分 | 内容 | 現時点の根拠 |
|---|---|---|
| 言語学的事実 | 日本語のモーラ、清濁・半濁の表記、格助詞の多義性 | [1][2][3] |
| 設計仮説 H1 | CV の二軸が操作体系の想起を助ける | 未測定 |
| 設計仮説 H2 | 格を蓄積して述語で閉じる表現が関係計算に適する | [4]からの着想、実装可能性のみ確認 |
| 実装上の観測 | 型付き束縛、照会、提案、scenario を native で評価できる | 同梱テストと実行記録 |
| 未主張 | 音素意味の普遍性、自然日本語全体の解析、学習効率の向上 | 実証なし |

## 2. 母音と子音

五段活用「書か―ない / 書き―ます / 書く / 書け―ば / 書こ―う」を記憶補助にする。
母音そのものから否定、条件、意志が決まるという分析ではない。
日本語の「書け」の仮定形と命令形、活用クラスの違いは別途の形態解析を要する。

| 母音 | モード | 実装 |
|---|---|---|
| a | 型・可能な形 | `ka(predicate, role-types)` → Signature |
| i | 未充足・接続 | `ki(signature-or-frame, bindings)` → Frame |
| u | 命題として閉じる | `ku(complete-frame)` → Proposition |
| e | 条件・検査 | `ke(frame, world)` → structural Pass + observed/unknown |
| o | 意図・提案 | `ko(frame, proposer-label)` → Proposal |

子音系統の候補は k=関係構成、s=選択、t=遷移、n=束縛、h=観測、m=集約、
y=遅延、r=合成、w=スコープ。**v0.1 の演算として実装したのは k のみ**。
他は予約された研究案で、未知の演算は拒否する。五十音の空きを架空の自然音で埋めない。

か行の仮名一文字は、制御構文の演算子位置でのみ意味を持つ。普通の単語を
一文字ずつオントロジー操作へ展開しない。「手紙」の連濁は演算 g ではない。

## 3. 濁音・半濁音と音韻プロファイル

濁点という書記記号と、音声の有声性を同一視しない。/p/ は無声の両唇破裂音で、
半濁音は「半有声」ではない。は行→ば行は単なる同調音位置の有声化ではなく、
な行・ま行の子音も通常有声である [1]。

`token` は `{kana, row, vowel, mark, morae}` を返す。row は五十音表の座標であり
IPA ではない。し・ち・つ・ふの実現を s/t/h という単一の音声に押し込まない。

対応範囲:

- 現代の基本ひらがな、が/ざ/だ/ば/ぱ行、や/ゆ/よ、わ/を。
- きゃ等の登録済み拗音は1モーラ。っ・ん・ーは独立したモーラ。
- 基本カタカナ一文字を基本ひらがなへ対応づける。
- 基本かなの結合濁点・結合半濁点を対応する合成済みかなへ対応づける。
- `derive` は登録済み清音→濁音・半濁音の書記変換のみ。無登録の変換は拒否。

制限: 一般的な Unicode NFC/NFKC 実装ではない。カタカナ拗音、半角カナ、
分解済み拗音、外来音（ゔ等）、歴史的仮名、方言音は未対応。
`morae` は最長一致の有限トークナイザであり、完全な音韻配列検証ではない。
語頭のっ/ーは拒否するが、例えば語末っの適否や長音の音価は判定しない。
「がっこう」のうを音声上の長音と解釈する辞書はなく、表記モーラを数える。
無声化、アクセント、助詞「は/へ/を」の発音、同音異義語は別の語彙・音声層で扱う。

濁音の計算的派生案（g=媒介関係、z=共同選択、d=連成遷移、b=介入観測、
p=標本観測）は未実装・未検証。清濁だけで読み書き権限や効果を変更しない。
オノマトペの音象徴 [2] は命名や学習実験への着想で、一般語の意味規則にはしない。

### 3.1 撥音「ん」の識別子 `nn`

本研究では、撥音「ん」の識別子を **`nn`** と呼ぶ。音韻論で使われる `/N/` に
対応する研究上の表記であり、な行の子音 `n`、`n + n`、促音、2モーラとは区別する。
`na` はな行と母音 a の座標だが、`nn` は a/i/u/e/o の母音スロットを持たず、
それ自体で1モーラを担う特殊モーラである。CV の直積だけでは全かなを表現できない。

```text
研究スキーマ案（実行可能な構文ではない）
Mora = Vowel(v) | CV(row, v) | MoraicNasal(nn) | Geminate | LongVowel
nn = { kana: "ん", vowel: none, morae: 1, kind: moraic-nasal }
```

促音「っ」も独立した母音を伴わないので、「ん」だけが母音を持たない例外という
分類にはしない。長音の音価は先行音・語彙に依存し、この有限表記プロファイルだけで
決まらない。撥音の実際の調音も文脈や話者によって異なり、鼻母音としての実現がある [7]。
したがって `vowel: none` は五母音スロットを持たないというモデル上の分類であり、
「音声が常に固定された鼻子音である」という主張ではない。

実装済みの `token("ん")` に相当する呼出しは `:row :special`、`:vowel :none`、
`:morae 1`、`:special :nasal` を返す。**今回の `nn` は研究上の命名であり、
ASCII入力 `"nn"` の受理、返却値への `:nn` 追加、ローマ字変換は未実装**。
通常のかな文字列のトークン化と、演算子の解釈を混同しない。

`nn` を「境界を置く」「束ねる」といった演算子に使う案は、音韻とは独立した
未実装の設計仮説である。母音がないことから恒等写像、終端、否定、実行権限を導かない。
採用には入力型、出力型、スコープ、合成則を別途定義する必要がある。

## 4. 格と述語による意味の組立て

「太郎が本を花子に渡す」は渡すという一つの多項関係として表す:

```text
transfer(sender=taro, item=book42, recipient=hanako)
```

助詞→文法格→述語の辞書→意味役割の順に解決する。「本が届く」のがは動作主ではなく、
「東京に住む」のには受け手ではない。はは主題として別に保存する [3]。
主題・焦点・量化のスコープを、引数の順序正規化の名目で消してはならない。

今回の実装は、解決済みの役割と名目的な型を入力する制御言語の中核である。
語彙辞書や自然文パーサは実装していない。省略主語や「はし」を推測して実行せず、
自由文を `evaluate` に渡すと拒否する。

## 5. 評価意味論

Signature = (predicate, role→nominal-type)

Frame = (Signature, role→{id, type})

Proposition = (Frame), Proposal = (Frame, proposer-label)

World = finite vector of caller-supplied Propositions

各公開入口は構造を再検査する。`tag` の付け替えで検査を飛ばせない。
全役割が必須で、未宣言役割、型不一致、余分なフィールド、同じ役割の再束縛を拒否する。

```text
ki(S, B) = Frame(S,B)               if B conforms to S
ki(Frame(S,B), Δ) = Frame(S,B∪Δ)    if domains disjoint and Δ conforms
ku(F) = Proposition(F)             if all roles filled
ke(F,W).truth = observed           if an equivalent proposition occurs in W
ke(F,W).truth = unknown            otherwise
ko(F,p) = Proposal(F,p)            if complete and p is nonempty
```

`ke` の structural Pass は型充足のみで、業務上の配送可能性や真理の証明ではない。
observed は呼出側が供給した snapshot に含まれることを意味し、観測の署名・信頼性は未検証。
不在から偽を推論しない。明示的否定、時制、証拠の競合を含む三値論理はまだ実装していない。

```text
interpret(validate-only, P, W) = ke(P.frame, W)
interpret(scenario, P, W) = {base=W, world=W+[ku(P.frame)], committable=false}
interpret(commit, P, W) = error(authority-adapter-unavailable)
```

scenario は不変な値の分岐で、真の観測には昇格しない。内部の world を呼出側が取り出して
別途渡せることもあり、`committable=false` は暗号学的隔離ではない。そもそもこのモジュールは
commit 経路を持たず、効果・権限・認証を生成しない。proposer-label も認証済みprincipalではない。

入力は有限データを前提とする。汎用の停止性証明、入力予算・深さ制限、DoS耐性は未認定。

## 6. 実行例

以下は **実際の API** を用いる Kotoba ソース断片である。先行チャットの
`(か 配送 :役割 ...)` は提案構文であり、今回の reader には追加していない。

```clojure
(ns example.kana (:require [kotoba.lang.kana :as kana]))
(defn main [] :i64
  (let [s (kana/evaluate
            (document-edn-read "[:か :transfer {:sender :person}]"))
        f (kana/ki s
            (document-edn-read "{:sender {:id \"urn:person:taro\" :type :person}}"))
        p (kana/ko f "taro")
        result (kana/interpret :scenario p (document-vector))]
    (document-count
      (option-value-of [:option :document]
        (document-get result (document-keyword :world)) (document-vector)))))
;; => 1 (scenario 内の命題数。配送などの外部処理は起こらない)
```

`evaluate` は `[:ka predicate roles]` 等の vector 値と日本語 keyword alias を受け取る。
再帰的な eval、マクロ、コード文字列実行ではない。結果を次の式へ渡すには通常の Kotoba let を使う。

## 7. Inc/RIPO と Ontology-as-code

Palantir OaC はコードで定義した object/interface/action 等をOntologyの要素へ反映する [5]。
kana では単一のコード定義から型、照会、提案、viewを導くことを目指す。
Foundryへのデプロイ・SDK生成・同期は今回の成果には含まれない。

既存 Kotoba の incidence は role 付き不変 n 項関係であり、RIPO kinetic は
proposal/admission/enactment を区別する [6]。kana はこれを置換しない。

`lower-proposition(p, parents, evidence, policies)` は `:kana/statement` incidence を返す。
role ごとの参加者は singleton の typed URI ref、predicate と名目的なrole型は facts に保持する。
modality は `:asserted` で、実行完了や実際の観測を意味しない。

- `id` が URI として解決していなければ `unresolved-identity`。表示名からURIを創作しない。
- parents/evidence/policies は呼出側が明示し、既存 `incidence-error` で構造を検査する。
- CID発行、既知parent検査、署名、admission、永続化は既存基盤側の仕事。
- 真偽や権限を lower が与えることはない。RIPO handler への実接続は未実装。

## 8. 記事の topology と計算の対応

[4] の「格を蓄積して文末述語で閉じる」という fold 的な構成を着想として採る。
実行順序は依存関係と効果に従い、SOV だから右から左に実行するとはしない。

通常の有限グラフの1次Betti数は β1=|E|−|V|+β0。
依存木は非射影であっても β1=0。辺の交差は線形配置の性質であり閉路ではない。
記事の「非射影構造からβ1>0」の説明は、別のグラフ/複体構成の定義なしには使えない。
原記事や既存正本は変更していない。

kanaで別々に扱う指標:

- 表層: 語順、交差数、依存距離。
- 意味: 多項関係、参照の閉路、役割。
- 計算: 依存DAG、効果、履歴。

今回、自然言語コーパス上の測定や言語間比較は実施していない。

### 8.1 「現実／実現」の順序を計算として読む条件

表記モーラを研究上の座標で書くと、次のようになる。`zi` は「じ」、`tu` は「つ」の
五十音座標であり、IPAや通常のヘボン式綴りではない。どちらも4モーラである。

```text
げんじつ = ge · nn · zi · tu
じつげん = zi · tu · ge · nn
```

ここでは「げん」という2モーラのまとまりと「じつ」という2モーラのまとまりが
入れ替わる。一文字ずつの逆順ではない。自然語の「現実」「実現」の意味を、この
音列だけから合成できるとはしない。語彙・形態素の意味は別の辞書層に属する。

以下は、g=媒介関係、z=共同選択、t=遷移という予約案を使った**型付き計算の提案**である。
現在の評価器が実行できるのは k 系統のみであり、GE/ZI/TU/NN は公開APIではない。

```text
GE : RelationCandidate × World × ObservationContext → Inspection
ZI : Inspection × SelectionPolicy → Frame<Observed>
TU : CompleteFrame<m> → Closed<m>

Closed<Observed> = Claim
Closed<Intended> = Proposal
```

「現実」に対応させる観測経路の例は、外界の候補を検査し、観測から役割を選んで
束縛し、全役割が埋まった場合に命題へ閉じることである。

```text
GE(candidate, world, context)
  → ZI(inspection, policy)
  → completeness check
  → TU(complete observed frame)
  → Claim
```

同じ演算を単に並べ替えても「実現」の経路にはならない。上の ZI は Inspection を
要求するため、目標だけを渡すと型が合わない。意図用の選択を別に定義する必要がある。

```text
ZI_intent : Goal × SelectionPolicy → Frame<Intended>

ZI_intent(goal, policy)
  → completeness check
  → TU(complete intended frame)
  → Proposal
  → admission
  → enactment
  → GE(result candidate, updated world, context)
  → Inspection
```

意図用の ZI は新しい型付き入口の提案であり、既存 ZI の暗黙の意味変更ではない。
TU の共通の役割はフレームを閉じることに限定し、外部効果は admission/enactment が担う。
提案の生成、実行の成功、観測による目標充足の確認はそれぞれ別である。
GE の結果が unknown や目標不充足なら、実現したとは判定できない。

両例の `nn` は音列には存在するが、上の計算経路にはまだ演算として入れていない。
これは意味を省略して実装済みと扱うためではなく、NN の型・規則が未定義だからである。
したがって、この節は単語全体のコンパイル仕様ではなく、追加定義が必要な箇所を示す研究案である。

トポロジーとしては、ラベル付きの依存辺と入力・出力型を保持する必要がある。
両方を単なる4頂点の道とすれば、ラベルを忘れたグラフは同型で、どちらも β1=0。
Betti数だけでは観測経路と目標からの実行経路を区別できない。合成順序の差を示すには、
そもそも合成が型として成立するかを検査し、その後で意味保存や非可換性を検証する。
`GE ∘ ZI ≠ ZI ∘ GE` と書くだけでは、両辺の型が成立する証明にならない。

## 9. 検証と次の研究

実行手順（プロジェクトroot、macOS ARM64、forest-storageのrun内）:

```text
python3 -I scripts/native_check.py --work .agent-output/native
```

`native/native.json` が固定する Amu とライブラリをSHA-256照合して取得し、
KSL2 source lockで全依存を固定し、Amu自身が check と run の判定を行う。
Pythonは既存のstaging/orchestrationのみ。JVM/Node oracleへのfallbackはない。
`.agent-output/native/summary.json` と同梱の観測記録で結果を確認できる。

テスト対象は五モード、部分束縛、上書き/余分な役割/型不一致、束縛順独立、
observed/unknown、scenario不変性、commit拒否、制御構文、有限音韻、incidence投影。
これらは有限例の観測であり、全入力に対する形式証明ではない。

次の研究は別の受入単位にする:

1. 自由文の前に、述語辞書と格役割の制御構文を追加し、が/に/はの負例を確かめる。
2. 音韻層に Unicode、カタカナ拗音、辞書による長音・アクセントを追加する。
3. RIPOの許容モード・admission・handlerへ提案を接続し、権限の負例を検証する。
4. CV命名と意味の明示名を比較する学習実験を行う。主要結果を「正答した関係構成の割合」、
   副次結果を「完了時間・無効操作率」とし、同じ課題・練習量・順序を揃える。
   日本語母語/非母語、プログラミング経験を分けて報告する。標本数・効果量・費用は未測定。

## 出典

[1] Ito & Mester, Japanese Phonology (1995): https://people.ucsc.edu/~mester/papers/1995_ito_mester_japanese_phonology.pdf

[2] 国立国語研究所「日本語を楽しもう！擬音語って？擬態語って？」:
https://www2.ninjal.ac.jp/Onomatope/column/nihongo_2.html

[3] Universal Dependencies, Japanese case:
https://universaldependencies.org/ja/dep/case.html

[4] Jun Kawasaki, Reading Language as Graph Topology:
https://junkawasaki.com/en/posts/language-as-graph-topology/

[5] Palantir, SuperRepo core concepts, Ontology-as-code:
https://www.palantir.com/docs/foundry/superrepo/core-concepts

[6] 本repo `lang/incidence.edn`, `lang/ripo-kinetic.edn`,
`docs/ontology-placement-kotoba-mithril-inc-20261205.ja.md`。
既存実装と契約の参照基点: `9a482b943297bbb3efe6ee7fb2017c2d9acf1f85`。

[7] 前川喜久雄ほか「日本語撥音の調音音声学的記述の精緻化：rtMRIデータによる試み」
日本音響学会講演論文集、2018年3月（予備的観察。調音の個人差等の一般化には制限あり）:
https://www2.ninjal.ac.jp/kikuo/ASJ2018Spring.pdf
