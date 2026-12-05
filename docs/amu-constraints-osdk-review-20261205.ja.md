# KOTOBA-1017 で出会った amu の制約を OSDK で見直す（2026-12-05）

Jun の依頼「amu 82e89490 でぶつかった制約について見直して, osdk で比較、計算」に応える文書。
KOTOBA-1017 の native incidence 移植（#922、#926）の作業中に、amu native typed compiler の制約に出会った。
その場での報告には、誤りや言い過ぎがあった。この文書では、各制約を小さな probe program で測り直す。
測るのは pin している amu 82e89490 と、amu の最新 main 04777a0d の二つ。
結果は OSDK の ontology（object・link・action）に載せ、比較と計算は script で行う。

文書と script は `docs/amu-constraints-osdk/` にある。この文書は報告で、amu にも pin にも手を入れていない。

## 0. 測定の範囲

- **amu の CLI**: `seed/bootstrap/aarch64-macos/amu-cli.macho`。
  - 82e89490（pin。sha256 `deecbca942e01cfc…`）
  - 04777a0d（kotoba-lang/amu origin/main、2026-12-02、pin の 397 commit 後。sha256 `004246a40cdee7ca…`）
  - どちらも amu repo から `git archive` で取り出した。手元の macOS（arm64）で動かした。
- **probe**: `docs/amu-constraints-osdk/probes/` に 20 件。各 probe は lock を書いて `check` し、`check` が `ok` なら `run` する。
  - 実行は `run_probes.py`（hosted tooling。判定は amu の出力のまま）。
  - 結果は `probe-results.json`。
  - 加えて `--source-path` の 4 経路と、本物の `incidence_test` も測った。
- **時間**: `timing.txt`。同じ機械で各 7 回測った中央値。compile と package を含む wall time で、関数単体の時間ではない。
- **OSDK**:
  - `ontology.mts` を `@osdk/maker` 0.94.0 で IR に compile した。maker は `workspaces/shared/osdk-command-interceptor` のものを使った。IR の sha256 は `d3c79bdc9a4587d8…`。
  - `compute.mts` は二つのことをする。
    - object が IR の property と一致するかを確かめる。合わなければ止まる。
    - 比較と計算を行い、`computed.json` を書く。
  - 再現手順:
    ```
    maker -i docs/amu-constraints-osdk/ontology.mts -o IR.json
    node docs/amu-constraints-osdk/compute.mts IR.json
    python3 -I docs/amu-constraints-osdk/run_probes.py WORK REPO AMU_82e89490_TREE
    ```
    `run_probes.py` は probe を測り直すときに使う。

## 1. OSDK の型

KOTOBA-1019 の review（`docs/agents-ci-osdk-review-20261205.ja.md`）と同じ枠を使う。
見直しの対象は観測なので、gate や enforcement の型は作らない。

| OSDK 型 | 中身 |
|---|---|
| Object `AmuConstraint` | 制約 1 件。`kind`（limit・unlowered・diagnostic・control-flow・reader・toolchain）、amu 側の出どころ、当日の主張（`earlierClaim`）、見直した判定（`verdict`） |
| Object `ConstraintProbe` | probe 1 件を 1 revision で実行した結果。CLI の sha256、check と run の出力、制約が成り立ったか |
| Object `Workaround` | `kotoba.lang.incidence` で制約を避けている部分。場所、行数（計算）、外せる条件 |
| Link `constraintProbes` / `constraintWorkarounds` | 制約 → probe、制約 → 回避策 |
| Action `create-object-constraint-probe` | probe の記録。今回は `compute.mts` が `probe-results.json` から作る |

## 2. 比較: 制約ごとの判定と、二つの revision

「成り立った probe 数 / probe 数」は `compute.mts` の出力。

| id | 制約 | 当日の主張 | 判定 | 82e89490 | 04777a0d |
|---|---|---|---|---|---|
| AC1 | `:document` の入れ子は 8 段まで | tagged tree は約 9 段 | **訂正**: 12 段（§3） | 2/2 | 2/2 |
| AC2 | `string-byte-at` は native に lower されない（E2101） | 同じ | 確認 | 1/1 | 1/1 |
| AC3 | `document-set-at` は native に lower されない（E2101） | 同じ | 確認 | 2/2 | 2/2 |
| AC4 | 複数 module の compile で、entry の reader error（括弧の不一致など）は E6015 と出る | test module のどの compile error も E6015 になる | **絞り込み**: E6015 になるのは reader error だけ。arity error は E2103 のまま。単一 module なら reader error も E1101 で出る | 4/4 | 4/4 |
| AC5 | loop 本体で throw しうる関数を呼ぶと、`recur` が E2106 になる | 同じ | 確認 | 1/1 | 1/1 |
| AC6 | `main` まで届く throw は try で受ける必要がある（E2130） | 同じ | 確認 | 2/2 | 2/2 |
| AC7 | `run` は `--source-lock` しか受けない。`check` と `compile` は `--source-path` も受ける | `--source-path` は E6015 になるので KSL2 が要る | **訂正**: `check --source-path` は複数 module でも、incidence test でも `ok`。lock が要るのは `run` | 4/4 | 4/4 |
| AC8 | `document-sha256` と `document-print` は native で動く | どちらも lower されない | **訂正**: どちらも動く（64 文字の hex、`"a"` の印字 8 byte） | 2/2 | 2/2 |
| AC9 | `#(...)` は読めない（E1005） | 同じ | 確認 | 1/1 | 1/1 |
| AC10 | `vector-sha256` は lower されない。`document-set-contains?` と `document-vector-sort` は動く | （未調査） | 新規 | 3/3 | 3/3 |

**比較の結果**: 10 制約、22 probe のすべてが、82e89490 と 04777a0d で同じ結果になった。
最新 main に上げても、どの制約も外れない（`computed.json` の `changedBetweenRevisions` は空）。
`limits.cljk` の `:document-depth` は、04777a0d でも 8（231 行）。
本物の `incidence_test` も、両方で `check ok`・`run 0`。

時間（中央値、n=7。`timing.txt`）:

| | 82e89490 | 04777a0d |
|---|---|---|
| `incidence_test` check | 829 ms | 815 ms |
| `incidence_test` run（compile を含む） | 1080 ms | 1081 ms |
| EDN 回避策（AC3）の probe の run | 565 ms | 567 ms |
| 最小の probe（`c6-caught-throw`）の run | 293 ms | 288 ms |

二つの revision の差は ±2% 以内で、ばらつき（min–max）の幅に収まる。
EDN 回避策の probe と最小 probe の差は約 270 ms。これは EDN の印字と読み戻しを link・実行する分の代理値で、関数 1 回の費用ではない。
関数単体の時間を測る手段は、amu の CLI にない（`unknown`）。

## 3. 計算

### 3.1 AC1: なぜ tagged tree を組み立てられないか

正規化した値の容器の深さを、v1 の vector の CBOR から数えた（`compute.mts` の `taggedDepth`）。結果は **12**。
元の値の深さは 4（payload、roles、set、ref map）。

各段は、正規化で次のように深くなる:
- map は 3 段増える（`["map" …]`、entries、`[k v]`）。
- set と vector は 2 段増える。
- scalar は 1 段（`["str" "…"]`）。

roles の経路は map + map + set + map + scalar で、3+3+2+3+1 = **12**。CBOR から数えた値と一致する。
上限は 8 なので、4 段超える。

v1 の incidence では、roles は必ず「map の中の set の中の ref map」になる（`incidence-error` の `:incidence/roles`）。
そのため、どの v1 block の正規化木も 12 段以上になり、`:document` としては組み立てられない。
一方、facts が平らな map なら 3+3+1 = 7 段で収まる。#926 で最初に試した「正規化木を作ってから encode する」方法は、
facts だけの値でなら通っていた。roles を入れたところで初めて trap した。

### 3.2 回避策の大きさ

`incidence.kotoba` の行数を数えた。空行とコメントを除き、`compute.mts` が関数ごとに数えている。

| 回避策 | 制約 | 行 | 外せる条件 |
|---|---|---|---|
| W1 元の値の順序付けと直接の encode | AC1 | 101 | 上限が 12 以上になるときだけ。ただし tagged tree を作らない今の形は、それ自体として無駄が少ない |
| W2 code point から UTF-8 を組み直す | AC2 | 19 | `string-byte-at` か `string-to-utf8` が lower されたとき |
| W3 set の要素を EDN の印字と読み戻しで取る | AC3 | 6 | `document-set-at` が lower されたとき |
| W5 `canonical-error` で先に検査し、encoder の中で throw しない | AC5 | 7 | 外さない（検査の分離は、それ自体が読みやすい） |
| W6 test の `try` の wrapper | AC6 | 4 | 外さない（throw による拒否は参照実装と同じ振る舞い） |
| W7 `scripts/native_lock.py` | AC7 | 59 | `run` が `--source-path` を受けるようになったとき |

`incidence.kotoba` は 329 行。そのうち W1・W2・W3・W5 の合計は **133 行（40%）**。
amu 側の対応で外せるのは W2 と W3 の 25 行（8%）。
W1 は上限の問題というより設計の選択になっていて、上限が上がっても残してよい。

## 4. 当日の報告の訂正

KOTOBA-1017 の Linear comment と #926 の本文に、次の誤りがある:

- 「`document-sha256` と `document-print` は lower されない」は誤り（AC8）。どちらも動く。
  ただし `document-sha256` は document を hash するもので、CBOR の byte 列を hash する用途には使えない。
  そのため `multiformats.sha256` を使う判断は変わらない。
- 「`--source-path` は E6015 になる」は誤り（AC7）。lock が要るのは `run` だけ。
- 「test module の compile error は E6015 で隠れる」は言い過ぎ（AC4）。隠れるのは、複数 module の compile での reader error だけ。
  `incidence_test.kotoba` のコメントは、この PR で直した。
- 「tagged tree は約 9 段」は誤り（AC1）。正しくは 12 段。
  `incidence.kotoba` のコメントに 12 段と書き足した。

一度だけ、`--source-path` に `amu-constraints/../nc2-lib` のような `..` を含む path を渡したら ELOCK になった。
同じ場所を正規化した path で渡すと `ok` になる。条件は特定していない（`unknown`）。

## 5. 提案（amu 側。この PR では何も変えない）

amu の repository（kotoba-lang/amu）への issue の候補。出すかどうかは owner が決める。

1. `string-byte-at`（または `string-to-utf8`）と `document-set-at` を native に lower する。これで W2 と W3 の 25 行が外れる。
2. 複数 module の compile で、entry の reader error を E6015 ではなく E1101 などの元の code で出す（AC4）。今は原因の行に辿り着けない。
3. `run` に `--source-path` を足す（AC7）。lock を書く script（W7）が要らなくなる。
4. `vector-sha256` を lower する（AC10）。byte 列の hash が組み込みになる。`multiformats.sha256` と結果が一致するかは、別に確かめる必要がある。

`:document-depth` の上限 8 を上げるかどうかは osaho ADR 0025 の決定で、この文書の範囲外。
W1 は上限に依存しない形にしたので、上げなくても困らない。

## 6. 追記: set と map の等価判定が要素の順序に依存する（AC11）

slice 4（#931）の作業中に見つけた制約。probe は `probes/c11-set-equal-order/e.kotoba`。
条件ごとに重みを足し、Clojure の `=` ならすべて成り立って 255 になるように作った。

| amu | check | run |
|---|---|---|
| 82e89490（CLI sha256 `deecbca942e01cfc…`） | ok | 99 |
| 04777a0d（CLI sha256 `004246a40cdee7ca…`） | ok | 99 |

99 = 1 + 2 + 32 + 64。成り立たなかったのは次の 4 条件:

- 4: `#{:b :a}` を読んだ set と `(document-set :a :b)` が等しい。
- 8: `#{:b :a}` を読んだ set と `#{:a :b}` を読んだ set が等しい。
- 16: `{:b 1 :a 2}` を読んだ map と、`document-map` で作った同じ map が等しい。
- 128: `#{:b :a}` を読んで印字すると `#{:a :b}` になる。

ここから分かること:

- `document-set`、`document-map`、`document-assoc` は要素を並べ替えて持つ。
- `document-edn-read` はテキストの順のまま持つ。
- `document-equal?` は持っている順に比べる。
- `document-set-contains?` は、読んだ set でも正しく答える。

#931 の時点の Linear comment と PR 本文には「map は順序に関係なく等しい」と書いたが、これは誤り。
map も set と同じく、読み込んだときの順序に依存する。
`kotoba.lang.incidence` は map を `document-equal?` で比べていないので、影響はない。
set は数と `document-set-contains?` で比べるように直した（#931）。

## 7. 起票した issue

- §5 の 1〜4: kotoba-lang/amu#1911、#1912、#1913、#1914。
- AC11: kotoba-lang/amu#1915。

## 8. 追記: `run` の 5 秒の上限が測っているもの（AC12）

2026-12-05、amu 82e89490 の macOS CLI（`seed/bootstrap/aarch64-macos/amu-cli.macho`）で確かめた。
手順と script は `docs/amu-constraints-osdk/probes/c12-run-deadline/` にある。

結論:

- 上限は、コンパイル後のプログラム（プロセス名 `amu-program`）の実行だけに掛かる。
  コンパイル、抽出、packaging、署名は含まない。
- 測っているのは壁時計の時間で、CPU 時間ではない。

根拠:

- `seed/macos-cli.kotoba`（82e89490）で、ETIME を出すのはゲストを起動する `hc-spawn 0` の結果が 124 のときだけ。
  コンパイルなどの子プロセスは `hc-spawn 1` で起動し、124 を ETIME に変えていない。
  amu の `seed/tests/macos-cli-host-timeout.kotoba` は、期限切れの子が 124 とシグナル 14（SIGALRM）で終わることを確かめている。
- 無限ループ（`loop.kotoba`）: ゲストの開始から 4.96 秒で ETIME。CPU 時間は 4.87 秒。
- 同じループを開始 0.5 秒後に SIGSTOP で止めた: CPU 時間 0.59〜0.70 秒のまま、止めている間に ETIME で終わった。
  CPU 時間の上限なら、この子は終わらない。
- コンパイル中の `amu-bootstrap compile` を 12 秒止めても終わらず、プログラムは 0 を返した。
- `incidence_test` の内訳（負荷 load1 = 3、3 回）: 全体 2.22〜2.27 秒のうち、コンパイルが約 1.5 秒、
  ゲストの実行は 0.23〜0.25 秒。

これまでの記録の訂正:

- KOTOBA-1017 に「`incidence_test` は CPU 約 2 秒、負荷の高いときは壁時計で最大 4.4 秒で、5 秒の上限に近い」と書いた。
  この数字は CLI 全体（ほとんどがコンパイル）の時間で、上限の対象ではない。
  上限に掛かるゲストの実行は約 0.25 秒で、上限まで約 20 倍の余裕がある。
- 一度だけ出た ETIME（2026-12-05 06:49、known-kind の負の対照の実行中）の原因は分からない。
  上限は壁時計なので、機械の負荷が高いと、ゲストの CPU が少なくても期限を越えうる。
  ただ、0.25 秒のゲストが 5 秒を越えるには 20 倍の遅れが要り、負荷だけで説明できるとは言えない。

module を分ける理由は、この上限からは出てこない。
上限に近づくのはゲストの実行が重くなったときで、その時はゲスト側の時間を見る。
