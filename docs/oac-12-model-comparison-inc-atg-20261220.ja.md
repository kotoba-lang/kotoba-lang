# Ontology-as-Code と Action の12モデル比較 — Inc・openai/math・ATG/ETG・Security再評価

Status: **research（:proposed）** · 2026-12-20。本稿は比較設計の調査記録であり、規範仕様、実装完了、Lean証明の再実行、性能ベンチマーク、本番適格性のいずれも主張しない。

凡例: **[事実]** はリポジトリのコードまたは引用した一次資料を読んで確認したこと、**[推論]** は設計上の判断、**`unknown` / 未検証** は再実行・計測していないこと。Lean検証スイート（Inc、`openai/math`、ETG、Family 385）とLaTeX PDFはローカルで再実行していない。12モデルの位置づけは統一スコアではなく定性的な比較である。

関連する既存 research: [KOTOBA-1011](ontology-semantic-kinetic-dynamic-research-20261205.ja.md)、[KOTOBA-1012](ontology-placement-kotoba-mithril-inc-20261205.ja.md)。本稿は両者の結論を書き換えず、比較対象と未解決論点を拡張する。

## 0. 要旨

1. **[事実]** Ontology-as-Code の実装・標準6種（Kotoba OaC、Palantir Foundry OaC、W3C OWL 2 + SHACL / SHACL-AF、LinkML、TypeDB 3.0、Fluree v3）と、関係数学・証明・計算から得た6種（Inc、Comparator、モノイダル/テンソル、Petri/CRN、余代数/ゲーム、ATG/ETG）を比較した。
2. **[推論]** Kotoba の n 項 incidence と first-class Role は、提案・承認・実行の証跡や typed-ref の説明責任では適切である。一方、資源保存、合成代数、商合同、対称性破り、証明検査、複数地点の通信下界を単一の Role 辞書で置き換えることはできない。
3. **[事実]** `lang/incidence.edn` の `:roles` は `role -> non-empty set of typed-ref` で、`:incidence/roles` は順序非依存である。これは Inc の endpoint `(i, role, sign, mult)` をそのまま含まない。一方、別契約の `lang/inc.edn` は有限 Inc モデルとして `sign`、`mult`、`approxBisim`、三項 `resonance`、`selectedMode`、`QuotientResonanceCongruent`、保存/反射を既に持つ。
4. **[事実]** Euclidean Tensor Geometry（ETG）では単位正三角形の共有ビットの spectral price は `P/2 = 1.5`、3本の二項 wire は `P = 3.0` で2倍になる。ATG の二誤差分解 `Y^{⊗n} = Z_n + G_n + L_n` は、`b_n/q_n -> 0` でも wire cost `>= n*w - o(n)` を強制する。
5. **[推論]** Security と Distributed Compute Efficiency は異なる種類の保証・制約であり、単一の数値ランキングにできない。自他非分離の観点では、同意・拒否・撤回可能性・透明性と引き換えに、監査証跡と選択の非対称性が問題になる。

## 1. 12モデル比較

| # | モデル | 主プリミティブ | Action / 動態 | 強み | 明示的限界 |
|---|---|---|---|---|---|
| 1 | Kotoba OaC (`kotoba/oac/v1`) | 純粋 S 式、CID、incidence、`relation` / `action` | `perform` / `handle` の設計、`validate-only` と実行の分離 | 型・CID・effect・capability の境界を一つの静的契約に置ける | 5-way 実行時交差は契約・設計であり、全経路の実装完了ではない |
| 2 | Palantir Foundry OaC (`@osdk/maker`) | object / link / action、primary key | mutable entity の action、Functions、Scenarios | 業務語彙、権限・marking、SDK生成の実運用 | 中央 TCB、primary key による同一化、n項の再化 |
| 3 | W3C OWL 2 + SHACL / SHACL-AF | RDF triple、class、property、shape、rule | SHACL 制約検証、SHACL-AF の rules/functions | 分散 IRI、標準語彙、開世界推論と閉世界検証の分離 | n項は再化、実行時 capability と同意は外側 |
| 4 | LinkML | YAML metamodel、class / slot / type | 複数ターゲットへの schema 生成 | 可搬性、可読性、JSON Schema / RDF / code 生成 | 実行意味論・認可・分散収束は生成先ごとに外部 |
| 5 | TypeDB 3.0 (TypeQL 3.0) | PERA の entity / relation / attribute、`relates` / `plays` | SCHEMA / WRITE / READ transaction、Functions | first-class role と n 項 relation、型付きクエリ | 中央 ACID Txn、snapshot isolation、role の意味はモデル依存 |
| 6 | Fluree v3 | immutable JSON-LD/RDF ledger、commit chain | Time Travel、Branching/Merging、`f:Policy` / `f:allow`（v3.0.0-alpha2 source で確認）。現行 docs は `f:query` / `f:required` も記述 | 監査可能な履歴、policy と cryptographic provenance | commit 順序・policy 評価・署名の運用費、永久記録と「忘れられる権利」の緊張。`f:query` / `f:required` の v3 全版適用は未検証 |
| 7 | Inc (`1bb368d`) | boundary endpoint、`approxBisim`、三項 `resonance` | `selectedMode` / `glue`、`ResonantBehavioralTranslation` | 観測同一性・相互作用・商・保存/反射を分離 | 同意、運用、資源、分散合意は外側の仮定 |
| 8 | Proof-Carrying / Comparator (`openai/math`) | challenge / solution module、`permitted_axioms` | external `comparator` + `landrun` + `lean4export` | axiom dependency と proof artifact を明示できる | 運用 IAM・人間の同意・実行時隔離は扱わない。定理集合は offline |
| 9 | モノイダル圏 / 弦図式 / operad / tensor network | wire × box、`∘`、`⊗`、型付き境界 | 合成・縮約・並列配置 | polarity / multiplicity / associativity が構造に入る | 役割辞書、認可、責任、人間の手続きは持たない |
| 10 | Petri net / CRN | place、token、stoichiometric transition | 線形資源消費、弱可逆性、permanence、非同期並行 | 保存則と局所遷移の同時性を明示できる | 規範・同意・役割の監査辞書は外部 |
| 11 | Coalgebra / bisimulation / witnessed-choice game | `X -> F(X)`、観測遷移、game objective | bisimulation、mean-payoff / stochastic / parity game | 観測同値、選択、対称性破り、ゲーム目的を明示できる | 認可・人間の安全性規範は外部 |
| 12 | ATG / ETG (`openai/math` 379/382/385) | site placement、shared-index tensor、spectral price | local restriction、wire contraction、multi-place approximation | 通信・テンソル下界と複数地点の誤差耐性を定量的に扱う | 業務状態機械・同意・能力委任・DSL ではない |

## 2. n項 relation / first-class Role の再検討

### 2.1 ローカル実装の事実

- **[事実]** [`lang/incidence.edn`](../lang/incidence.edn) は `:incidence/roles` を `:participants [:non-empty-set :typed-ref]`、`:key :keyword` と定め、`:incidence/roles` を `:order-insensitive` に含める。`sign` と `mult` はこの payload にない。
- **[事実]** [`lang/ontology-as-code.kotoba`](../lang/ontology-as-code.kotoba) の `relation` 宣言は `:roles` map を持ち、`:kotoba/osdk-ts-view` の `:loss-declaration` は「n項 incidence の role symmetry を有向二項 LinkTypes へ平坦化」「不変 parent DAG の分岐を単一 head に畳む」と明記する。
- **[事実]** [`lang/inc.edn`](../lang/inc.edn) は有限モデルの endpoint に `:inc/sign #{-1 0 1}` と `:inc/mult :positive-integer` を持ち、`:boundary :endpoint-sequence-order-insensitive`、`approxBisim`、三項 `resonance`、`selectedMode`、`AssociativeResonanceSpec`、`QuotientResonanceCongruent`、`resonanceRelationDescendsExactly_iff`、`ResonantBehavioralTranslation` / `ResonantBehavioralEmbedding` を参照する。
- **[事実]** `lang/incidence.edn` の `:governance` は proposal → approval → enactment を分離し、同じ conflict key の並行を明示的 branch conflict とし、wall-clock winner を禁止する。

### 2.2 Inc の境界と観測・相互作用

**[事実]** Inc 論考の引用版 `com-junkawasaki/inc@1bb368d` では、`Endpoint` は `i`、`role`、`sign`、`mult`（`1 ≤ mult`）を持ち、`Boundary` は endpoint の list、`well_founded` は直接自己参照を禁止する。`approxBisim` は型と boundary の両方向マッチから最大不動点として定義され、商 `I / ≈` を作る。`resonance i j k` は一つの入力対に複数モードを許す三項関係で、`selectedMode` / `glue : I -> I -> Option I` は計算可能な選択である。

**[事実]** `AssociativeResonanceSpec` は二つの括弧付けで到達可能なモード集合の同値を要求するが、三項関係の書き方だけでは自動的に成立しない。`QuotientResonanceCongruent` は三位置の代表元に対する `resonance` の同値性で、`resonanceRelationDescendsExactly_iff` は商への厳密降下がこの合同条件と必要十分であることを示す。`ResonantBehavioralTranslation` は保存を、`ResonantBehavioralEmbedding` は保存と反射を要求する。

**[推論]** したがって、`:loss-declaration` に「何を失うか」と書くだけでは、追加された相互作用（反射の失敗）や商での不整合（合同の失敗）を検証したことにならない。`lang/incidence.edn` は監査記録として有用だが、Inc の境界・商・相互作用をそのまま計算する基盤として扱うには、明示的な追加条件とテストが必要である。

### 2.3 `openai/math` からの反例と代替モデル

- **[事実]** `openai/math` の 2026-12-19 版 README は 756 manuscripts / 381 families、約42%の top-line Lean 4 formalization、`formalization.yaml` と `history.md` による改訂履歴、abridged `reasoning_traces/` を記載する。約58%は未形式化である。
- **[事実]** Family 243 は「Choiceless counting does not capture polynomial time」と「Witnessed symmetric choice is strictly stronger than choiceless polynomial time with counting」を扱い、`lean/docs/243.md` は二つの結果の形式的範囲を説明する。`lean/ComparatorChallenges/*.json` は `challenge_module`、`solution_module`、`permitted_axioms`（既定は `propext`、`Quot.sound`、`Classical.choice`）を分離し、`comparator`、`landrun`、`lean4export` で外部検証する。
- **[推論]** 無順序・choice-free の構造は、明示的な witnessed choice や対称性破りを持たないと表現力の限界に当たる。Kotoba の順序非依存な `roles` set は、選択そのものを提供しない。prose の `:tcb` は「どの axiom を許した proof artifact を検査したか」の代わりにはならない。
- **[事実]** Family 149 は弱可逆 mass-action system の boundedness / persistence / permanence を扱い、化学量論的な多重度と資源消費を token 遷移として表す。Family 107 / 379 / 382 は行列積指数・Euclidean tensor geometry・arithmetic tensor geometry を、Family 104 / 129 は mean-payoff / stochastic / parity game と two-way automata を扱う。
- **[推論]** これらは n項 Role map と並列の代替プリミティブであり、一つの Role 辞書へ押し込むと、多重度・局所遷移・目的・誤差・証明依存が見えなくなる。

### 2.4 ATG / ETG の定量的事実

**[事実]** ETG（Family 379、`preprints/Euclidean-geometry-in-the-asymptotic-spectrum-of-tensors-November-24-2026/`）の Theorem 1.1 は、有限 site 集合 `S` の shared-index tensor `Delta_S(q)` に spectral price `W(S) log2(q)` を割り当てる。`W(S)` は convex hull の normalized mean width で、単位正三角形では `P = 3`、単一の共有ビットは `P/2 = 1.5`、三本の独立 binary wire は `P = 3.0` である。

**[事実]** 同論文の「Copying a common label」（TeX label `lem:submod`）は、共有ラベルを追加地点へコピーする増分を `(delta(I ∪ {z}) - delta(I)) log q` で上界する。Theorem 1.1 と合わせると、既存の凸包内または線分上の地点へコピーしても price は増えない（`+0`）。

**[事実]** ATG（Family 382、`preprints/Arithmetic-tensor-geometry-December-11-2026/`）は `Y^{⊗n} = Z_n + G_n + L_n` を扱う。`Z_n` は wire product の tensor restriction の和、`G_n` は `2^{q_n}Z` に属する離散誤差、`L_n` は相対 Euclidean norm が0へ向かう連続誤差であり、`b_n/q_n -> 0` でも wire cost は `>= n*w - o(n)` となる。

**[事実]** `lean/OAI/LinearAlgebra/SpectralBooks/SpectralFlatLaw.lean#L98-L104` は、convex Euclidean chart と jointly convex diagonal prices の条件下で shared-label price を mean width に一致させる。Family 385 の `lean/docs/385.md` は、Lean の Beal 予想証明が別経路であり、同じ family の他の3論文の主結果をカバーしないと明記する。

**[推論]** n項共有を無条件に二項分解すると、三角形では共有ビットの wire cost が `1.5` から `3.0` へ2倍になる。一方、Kotoba の順序非依存な Role map は site placement・局所制約・metric・補助地点を失う。したがって「n項を常に平坦化せよ」も「Role set を唯一の普遍プリミティブとせよ」も支持されない。

## 3. Security × Distributed Compute Efficiency（定性的位置づけ）

本節は統一数値スコアではない。Security の種類と Distributed Compute Efficiency の種類を混同しない。

| モデル | Security（保証の種類） | Distributed Compute Efficiency（種類） |
|---|---|---|
| Kotoba OaC | capability intersection、CID kind 分離、Data != Authority。`:accepted` の静的 L0/L1 と、`:proposed` の 5-way 実行時交差を区別 | `lang/incidence.edn` の `verified-cid-set-union`、`consensus: false`、順序非依存 merge。`:storage-tier :columnar-arrow` は投影の設計メタデータ |
| Palantir OaC | 中央 Dynamic Security / Markings / RBAC。Foundry の中央 TCB を前提 | 中央 backend。function-backed action の batch 上限20（batched execution を除く）、OSDK `.all()` の read 上限100,000 objects。大規模処理は backend が担当 |
| W3C OWL 2 + SHACL | 語彙・制約の標準。認可・同意・実行隔離は外部 | OWL 2 DL の重い reasoning と global SHACL validation は中央・一括処理になりやすい。分散は IRI と federation で別途設計 |
| LinkML | スキーマ可搬性。認可・同意・実行隔離は外部 | 生成は build-time。実行時収束や並行性は生成先に依存 |
| TypeDB 3.0 | 中央 DB の型・権限・ACID 境界 | 中央 ACID Txn と snapshot isolation。write conflict は commit 時に拒否され得る |
| Fluree v3 | `f:Policy` / `f:allow` と署名・DID provenance（v3.0.0-alpha2 source で確認）。現行 docs の `f:query` / `f:required` は別途確認対象 | commit 順序と署名・policy 評価の overhead。Branch/Merge はあるが中央 ledger の順序を持つ |
| Inc | 存在論上の関係は権限を与えない。同意・containment は外側 | 観測同値と相互作用の理論。実行時収束エンジンではない |
| Comparator (`openai/math`) | proof-kernel / axiom / sandbox isolation。`permitted_axioms`、`landrun`、`lean4export`。運用 IAM ではない | offline theorem checking。whole-library compile と `mmap` 制約がある |
| モノイダル / tensor | 認可・同意の辞書を持たない | `∘` と `⊗` の並列合成・縮約。局所性を構造で表せる |
| Petri / CRN | token conservation のみ。規範・同意は外側 | disjoint-place transition は真の非同期並行。weak reversibility / permanence はモデル条件 |
| Coalgebra / game | 観測同値・ゲーム目的。認可・人間安全は外側 | 有限 game の求解。Family 104 は mean-payoff / stochastic / parity に quasipolynomial algorithm を示す |
| ATG / ETG | 複数地点の誤差頑健性・単調性のみ。IAM ではない | convex hull の half-perimeter / mean width × `log2 d` の通信下界。実行エンジンではない |

## 4. 自他非分離・spirit boundary からの Security 再評価

**[事実]** Jun Kawasaki の公開論考は、次の設計前提を示す。

- *Love as Self-Expansion*: 自己拡張には意識的境界が必要で、境界のない愛は境界の逆説に陥る。垂直な rooted-tree と水平な peer-to-peer mesh を区別する。
- *Spirit is Information*: 2026-10-31 の更新は、Fisher/self-boundary 構成を「実験的に確立された物理場」ではなく提案された統計モデルと明記する。
- *A Web That Never Forgets, Yet Allows Return*: §5 は「危険な能力を封じ込められるとき、人間を分類しない」とし、§6 は形而上学的な `private` を否定しつつ、告解・医療・鍵・未完成の思考・帰還のための機密性を必要とする。
- *Freedom Is Enlightenment*: §6–7 は root access が他者を一方的に定義する権利ではないとし、自他非分離が同意や拒否を不要にしないと述べる。
- *Relational Informational Process Ontology*: §1 は関係の説明上の優先、§3 は身体・知覚自己・計算・責任・権限の境界の区別、§6 は比較が同一性ではないこと、§8 は関係に沿った具体的責任を述べる。
- *A Compiler Needs Priorities*: 型・effect・authority の契約を速度より先に置き、DefCID と host の grant を分離し、人とモデルが書いたコードに同じ規則を適用する。
- *The Correct Japanese Translation of “Individual” is “Kojin”*: `Individual`（孤人）の分離前提と、関係内の硬い核としての `kojin`（個人）を区別する。

**[推論]** 提案された Security Core は、意識的自己拡張、心理的安全、scoped / revocable な delegation と mandate を中心に置く。反セキュリティは、望まない外部介入・強制、病理的依存・lock-in、一方的境界侵害である。ただしこのモデル自身に次の6つの構造的未充足が残る。

1. **境界逆説（拡張と侵入）**: ある主体の「良い自己拡張」は他者には介入に見える。他者の拒否と同意を外部公理として明示しなければならない。
2. **健全な相互依存と病理的依存**: 非分離の下で依存ゼロは不可能である。exit cost、可逆性、自己定義への root access の保持で評価する必要がある。
3. **形而上学的 `private` の否定と心理的安全の逆説**: 恒久的な可視性は告解・安全・帰還を壊す。時間・範囲・監査付きの機密性ゲートを明示的に残す必要がある。
4. **敵対主体への即時 containment**: 盗まれた鍵・malware・DoS は repentance を待てない。人間を分類せず、capability を即時失効・隔離する必要がある。
5. **推移的 delegation と不透明依存**: `A -> Bot -> Sub-agent -> external model/weights` で責任が溶解する。attenuation、expiry、revocation、5-way intersection、opaque model-weight dependency の表示が必要である。
6. **非可測性と「善意の権威」への反転**: Fisher/spirit/psychological-safety の構成は暗号や Lean だけでは閉じない。「あなたの安全のため」が垂直介入へ反転し得る。評価規則自体を改訂可能に保つ（比較は同一性ではない）。

### 4.1 12モデルの定性的再配置

| モデル | 自他非分離・anti-dependency・return 下での変化 |
|---|---|
| Kotoba OaC | 監査可能な delegation と revocation に最も整合的だが、同意/拒否、opaque dependency、L2/L3 と安全バッファの未充足を残す |
| Palantir OaC | 中央依存・mutable primary key・中央 Dynamic Security のため、心理的安全と anti-lock-in の観点で大きく下がる |
| W3C OWL 2 + SHACL | 分散 IRI と標準による anti-lock-in では上がるが、同意と containment は空である |
| LinkML | 可搬性と多ターゲット生成で上がるが、同意と containment は空である |
| TypeDB 3.0 | role 付き n項関係では強いが、中央依存で下がる |
| Fluree v3 | 不変性と provenance では強いが、不変記録と心理的安全・return の間に緊張がある |
| Inc | 境界・商・保存/反射の条件を露出するため形式的モデルの中では最も整合的だが、同意・拒否・安全バッファは未充足 |
| Comparator | 隠れた axiom 依存の露出に優れるが、人間の同意・containment・return を扱わない |
| モノイダル / tensor | 合成と対称性代数に強いが、同意・責任の辞書を持たない |
| Petri / CRN | 保存と並行性に強いが、規範・同意を表さない |
| Coalgebra / game | 観測同値・選択・ゲームを扱うが、安全規範は外部である |
| ATG / ETG | 通信・テンソル費用の下界に強いが、関係的意味・同意を扱わない |

## 5. 均衡した判定と次の研究課題

**[推論]** n項 Role / incidence が適切なのは、提案・承認・実行の証跡、複数の typed-ref を同じ文脈に結ぶ監査、内容アドレスと組み合わせた責任追跡である。ここでは二項 LinkType への平坦化が role symmetry と DAG branch を失うことを `:loss-declaration` で明示できる点に価値がある。

**[推論]** 次の領域では別プリミティブが構造的に優位である。

- 資源保存・多重度・可逆性: Petri net / CRN の token と stoichiometric transition。
- 合成・並列・縮約: モノイダル圏 / string diagram / tensor network の `∘` と `⊗`。
- 商合同・観測同値・反射: Inc の `QuotientResonanceCongruent` と preservation / reflection の区別。
- 対称性破り・明示的選択: witnessed-choice / game / coalgebra の選択と目的。
- 証明検査された TCB: Comparator の `permitted_axioms` と外部 checker。
- 通信下界・複数地点の誤差: ETG の mean width と ATG の二誤差下界。

次の段階では、(1) `lang/incidence.edn` の payload を変えるか、別の `lang/inc.edn` 相当の rich model を併存させるかの決定、(2) `:loss-declaration` を preservation / reflection / congruence の検査結果へ接続する方法、(3) consent / revocation / containment を capability と監査証跡へ落とす設計、(4) opaque model dependency の表示、(5) 12モデル間の変換を共通テストベクトルで比較する方法を、KOTOBA-1011 / KOTOBA-1012 の既存方針と矛盾しない形で検討する。

## 6. 検証境界と参照

### 6.1 未検証（`unknown`）

- Inc、`openai/math`、ETG、Family 385 の Lean 検証スイートは再実行していない。
- 12モデル横断の統一 runtime / distributed benchmark は計測していない。
- Kotoba OaC の `:kinetic-check`、D6 query、L2 Derivation runtime、L3 Lean 4 linkage は proposed / partial の境界を保つ。
- 本稿の Security Core と自他非分離の解釈は提案であり、完了した証明・実装・運用記録ではない。

### 6.2 参照

- Kotoba: [`lang/incidence.edn`](../lang/incidence.edn)、[`lang/inc.edn`](../lang/inc.edn)、[`lang/ontology-as-code.kotoba`](../lang/ontology-as-code.kotoba)、[`docs/lang/ontology-as-code.md`](lang/ontology-as-code.md)、KOTOBA-1011 / KOTOBA-1012 の既存 research。
- Inc: [Inc — Constructing Mathematics from Relations](https://junkawasaki.com/en/posts/foundations-of-relational-mathematics/)、`com-junkawasaki/inc@1bb368d`（ソース参照、Lean 再実行なし）。
- `openai/math`: [repository](https://github.com/openai/math)、[CONTENTS.md](https://github.com/openai/math/blob/main/CONTENTS.md)、[lean/ComparatorChallenges](https://github.com/openai/math/tree/main/lean/ComparatorChallenges)、[lean/docs/243.md](https://github.com/openai/math/blob/main/lean/docs/243.md)、[lean/docs/379.md](https://github.com/openai/math/blob/main/lean/docs/379.md)、[lean/docs/382.md](https://github.com/openai/math/blob/main/lean/docs/382.md)、[lean/docs/385.md](https://github.com/openai/math/blob/main/lean/docs/385.md)（2026-12-19 取得、Lean 再実行なし）。
- ATG / ETG: Family 379 `preprints/Euclidean-geometry-in-the-asymptotic-spectrum-of-tensors-November-24-2026/`、Family 382 `preprints/Arithmetic-tensor-geometry-December-11-2026/`、Family 385 `preprints/Simultaneous-adelic-comparison-and-arithmetic-tensor-geometry-December-14-2026/`、`lean/OAI/LinearAlgebra/SpectralBooks/SpectralFlatLaw.lean#L98-L104`。
- Palantir OaC: [OSDK overview](https://www.palantir.com/docs/foundry/ontology-sdk/overview)、[Action types](https://www.palantir.com/docs/foundry/action-types/overview)、[Scale and property limits](https://www.palantir.com/docs/foundry/action-types/scale-property-limits/)、[OSDK limitations](https://www.palantir.com/docs/foundry/ontologies/oss-limitations/)。
- W3C: [OWL 2 Overview](https://www.w3.org/TR/owl2-overview/)、[SHACL](https://www.w3.org/TR/shacl/)、[SHACL-AF](https://www.w3.org/TR/shacl-af/)。
- LinkML: [LinkML](https://linkml.io/linkml/)、[LinkML model](https://github.com/linkml/linkml-model)。TypeDB: [TypeQL](https://typedb.com/docs/typeql-reference/functions/)、[Transactions](https://typedb.com/docs/core-concepts/typedb/transactions/)。Fluree: [Fluree DB](https://github.com/fluree/db)、[Policy model](https://github.com/fluree/db/blob/main/docs/security/policy-model.md)。
- 自他非分離: [Love as Self-Expansion](https://junkawasaki.com/en/posts/love-is-self/)、[Spirit is Information](https://junkawasaki.com/en/posts/spirit-is-information/)、[A Web That Never Forgets, Yet Allows Return](https://junkawasaki.com/en/posts/trust-is-not-a-score/)、[Freedom Is Enlightenment](https://junkawasaki.com/en/posts/foundations-of-relational-philosophy/)、[RIPO](https://junkawasaki.com/en/posts/foundations-of-relational-informational-process-ontology/)、[A Compiler Needs Priorities](https://junkawasaki.com/en/posts/why-amu-is-security-first/)、[Individual is Kojin](https://junkawasaki.com/en/posts/individual-is-kojin/)。
