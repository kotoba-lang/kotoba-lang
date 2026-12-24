# Amu コンパイラを順番に学ぶ

[English](README.md) | **日本語**

Amu は、プログラムをデータとして検査してからネイティブ実行ファイルや Wasm に変換する、Kotoba 言語のコンパイラです。この教材では、`42` を返す小さなプログラムを出発点に、ソースの読み取りから機械語までを順番に追います。

[GitHub で Amu を見る](https://github.com/kotoba-lang/amu) · [第 1 章: 最初の 42](01-first-program.ja.md)

## 最初に動かす

Apple Silicon Mac に Homebrew でプレビュー版（`v0.1.0-preview.1`、SHA-256 検証のみ・未署名・未公証）を入れ、`42` を返すプログラムを実行します:

```sh
brew install kotoba-lang/kotoba/amu
cat <<'EOF' > /tmp/hello.kotoba
(ns examples.w1-pure)
(defn main [] 42)
EOF
amu check /tmp/hello.kotoba
amu run /tmp/hello.kotoba
```

順に `ok` と `42` が出ます。`curl`（約 2.0 MB）と Linux x86_64 静的 ELF64 の手順は [v0.1.0-preview.1 Release](https://github.com/kotoba-lang/amu/releases/tag/v0.1.0-preview.1) を参照してください。[全例の観測手順と結果](examples/README.ja.md) も用意しています。

## 現行の実測値（Apple M4、中央値）

再現手順・生データ・ハッシュが公開済みのベンチマーク値のみを条件つきで掲載しています。遅い条件も同じ表に並べています。

| 条件（Apple M4、中央値） | Amu | Apple Clang 17 | rustc 1.95 | 出典（`kotoba-lang/amu`） |
|---|---|---|---|---|
| `compile-dev`、1 ファイル、128 関数 | 35.41 ms | 52.67 ms | 78.86 ms | [native-dev-20261221](https://github.com/kotoba-lang/amu/tree/main/docs/benchmarks/native-dev-20261221) |
| 同、1,024 関数 | 59.26 ms | 71.11 ms | 151.66 ms | 同上（24 回、算術だけの小さなプログラム） |
| 同、4,096 関数 | 142.70 ms | 156.62 ms | 463.73 ms | 同上 |
| 最適化ビルド、4 モジュール（`refactor-suite`、Clang `-O2`） | 109.74 ms | 213.03 ms | 217.57 ms | [real-projects-post-20261221](https://github.com/kotoba-lang/amu/tree/main/docs/benchmarks/real-projects-post-20261221) |
| **遅い**: 最適化なしの 2 モジュール（`syntax-conv`、Clang `-O0`） | 109.98 ms | 65.30 ms | 97.90 ms | 同上 |
| **遅い**: 変更なしの再ビルド | 22–52 ms | 0.1 ms 未満（`make`） | 8–18 ms（`cargo`） | 同上 |
| **遅い**: 実行速度（`refactor-suite`、C `-O2` 比） | 20.50 倍、メモリ 996.5 MB | 1 倍 | — | 同上 |
| **遅い**: Embench にならった 19 個の小さなカーネル（C `-O2` 比、12/18 配布系統） | M1 Max で 1.294368 倍、x86_64 で 1.659629 倍 | 1 倍 | — | [20261218 receipt](https://github.com/kotoba-lang/amu/blob/main/bench/embench/receipts/20261218-kotoba1045-r2-x86opt-embench.md) |

**定数を足すだけの最適化にも、証明できることがあります。** 64ビット符号付き整数の最大値に 1 を足したらどうなるでしょうか。[Lean の証明](https://github.com/kotoba-lang/amu/tree/944d8a7bff2c715f9afa721737f11f0ebabe1ed9/proofs/sir-i64-add) で、同じ基本ブロック内の定数加算を結果に置き換えても、桁あふれを含めて値が保たれることを確かめられます。証明の対象はこの SIR の規則一つです。

Amu は、Kotoba のプログラムを検査し、選んだ実行先の artifact に変換するコンパイラとプロジェクトリンカである。
この教材では、`42` を返すプログラムを少しずつ拡張しながら、ソースを読むところから機械語を実行するところまでを追う。
その途中で Kotoba form、IPLD、Unison に通じる内容アドレスによる定義の識別、Kototama VM、高速化を結び付ける。

読者は関数・変数・条件分岐を知っていればよい。コンパイラ、Lisp、IPLD の予備知識は各章で補う。
章ごとに「動かす例」「内部の仕組み」「読むソース」「小課題と解説」を置いた。
Simple のような段階的な読み方で、実際の Amu を調べる。各章で別のコンパイラ実装を複製する方式ではない。

既定の言語は英語。各ページ上部の言語リンクで、同じページの英語版と日本語版を切り替えられる。
実行例のコードと記録した観測は両言語で共有する。

## 目次

| 章 | 学ぶこと | 手を動かす対象 |
|---|---|---|
| [01 最初の 42 と全体像](01-first-program.ja.md) | Amu、Kotoba、Kototama、AiueOS の役割 | 整数を返す |
| [02 ソースと Kotoba form](02-forms.ja.md) | S 式、構文木、canonical form、reader sugar | 足し算を木として読む |
| [03 読み取りと名前解決](03-reader-and-names.ja.md) | lex、read、scope、名前を解決する理由 | let と未定義名 |
| [04 型検査と中間表現](04-checking-and-ir.ja.md) | checked KIR、Seed tree、SIR の違い | 型エラーと条件分岐 |
| [05 IPLD と内容アドレス](05-ipld.ja.md) | DAG-CBOR、CID、block、handle | ソースと定義を区別する |
| [06 Unison に通じる定義の識別](06-definition-identity.ja.md) | α 正規化、依存 CID、再帰 SCC | 名前変更と依存更新を考える |
| [07 effects と権限](07-effects-and-authority.ja.md) | 静的 effect、grant、呼出し時の admission | 未対応操作を拒否する |
| [08 機械語と実行ファイル](08-code-generation.ja.md) | lowering、命令選択、レジスタ、fixup、ABI | loop と関数呼出し |
| [09 Kototama VM](09-kototama.ja.md) | 遷移、IPLD state、admission、receipt、typed eval | 一回の実行を記述する |
| [10 生成コードの高速化](10-runtime-performance.ja.md) | 構造の認識、定数、loop、SIMD、fuel と境界検査 | 最適化前後の意味を比べる |
| [11 ビルドの高速化と selfhost](11-build-performance.ja.md) | compiler 内部の費用、DefCID cache、自己再ビルド | 再利用条件を設計する |
| [12 実装を読み検証する](12-reading-and-experiments.ja.md) | ソース探索、負の対照、測定、Simple との比較 | 小さな研究課題を完了する |

## 最初に動かす

Apple Silicon Mac の native CLI を使う。Amu の checkout で、公開入口の
[使い方と範囲](https://github.com/kotoba-lang/amu/blob/a4c16e7c47005d2235dc48d3f69569773a1606e7/docs/native-public-entry.md)
を確認してから実行する。以下の `path/to` は実際のファイルの場所に置き換える。

```sh
/path/to/amu/bin/amu check /path/to/this/docs/learn/amu/examples/00-literal.kotoba
/path/to/amu/bin/amu run /path/to/this/docs/learn/amu/examples/00-literal.kotoba
```

順に `ok` と `42` が出る。Linux の入口・target・形式は Mac と同一ではないので、
このコマンドの実行結果を Linux や browser の資格に転用しない。
[全例の観測手順と結果](examples/README.ja.md)も用意した。

**なぜ 42 が返るのか。** 最初の例は値をそのまま返す。[別の Amu の例（0061f0c）](https://github.com/kotoba-lang/amu/tree/0061f0c95b4cab1474e86050056188926647f60d/proofs/sir-i64-add) では、二つの加算がどちらも予想どおりの結果になったときだけ `42` を返す。`witness.kotoba` を開く前に、二つ目の答えを考えてみよう。

- `(+ -1 1)` は `0` になる。
- `(+ 9223372036854775807 1)` は符号付き64ビット整数の上限を超え、`-9223372036854775808` に戻る。

Lean で証明した範囲は、定数同士の加算をまとめる規則をモデル化した一例に限る。機械語の生成は範囲外だ。この例には講座の固定版より後の版を使っている。

## 学習で区別する四つの状態

**言語や VM の契約**は、実装が守るべき意味を定める。
**採用されたソース**は、特定のコンパイラの構成を示す。
**実験や候補**は、その契約を満たすか調べている途中の実装である。
**実行結果や測定**は、記録した artifact・入力・ホストに対する観測である。

例えば DefCID は言語の識別契約として存在するが、すべての native ビルドが定義単位の永続 cache を使う、という意味ではない。
また native の小例が動くことと、Kototama VM の状態・権限・receipt をすべて実装したことは別である。
各章はこの違いを、その機能を説明する箇所で示す。

## 参考資料と読み方

以下は教材で扱う考え方を確認できる一次資料である。各章では Kotoba 自身の契約と revision を固定した実装へ対応付ける。類似した役割や互換 profile を持つことと、実装の検証結果は区別する。

| テーマ | 一次資料 | この教材との関係 |
|---|---|---|
| S式と Lisp | [McCarthy の Lisp 論文、1960年](https://www-formal.stanford.edu/jmc/recursive.html) | 記号式と再帰的な計算。第2章ではソース表記・フロントエンドの木・canonical form を区別する。 |
| IPLD | [IPLD Docs](https://ipld.io/docs/)、[Data Model](https://ipld.io/docs/data-model/)、[DAG-CBOR 仕様](https://ipld.io/specs/codecs/dag-cbor/spec/) | 値・内容アドレスの link・符号化。第5章では source・definition・artifact・value の識別を区別する。 |
| Unison | [The big idea](https://www.unison-lang.org/docs/the-big-idea/) | 定義の identity と人が読む名前。第6章では Kotoba の検査済み定義の契約と実装範囲へつなげる。 |
| Simple | [SeaOfNodes/Simple](https://github.com/SeaOfNodes/Simple) | 章ごとに進む compiler 学習。第12章では Amu を読むときに参考となる学習順序と graph の考え方を説明する。 |
| Filecoin の実行モデル | [Filecoin Virtual Machine](https://docs.filecoin.io/core-concepts/filecoin-virtual-machine)、[Filecoin EVM runtime](https://docs.filecoin.io/core-concepts/filecoin-evm-runtime) | 実行基盤と、その上に載る runtime。第9章では FVM／FEVM と Kototama の VM・互換 profile の境界を対応付ける。 |

## 参照の基準

本教材の確認日は 2026年11月6日。Amu の実装参照は
[`a4c16e7c`](https://github.com/kotoba-lang/amu/tree/a4c16e7c47005d2235dc48d3f69569773a1606e7)、
Kototama は [`b7bbcc44`](https://github.com/kotoba-lang/kototama/tree/b7bbcc44d08913fee69074ad70f92d341df2be92) に固定する。
言語の契約はこのリポジトリの相対リンクで辿れる。
コードの場所が後に移っても、固定した参照で同じ説明を読み直せる。
新しい版を使うときは、所有者の正本・manifest・実行証拠を確かめる。

ソフトウェア開発の 14 課題ドメインと主要 11 言語にわたる設計評価は、[Kotoba の課題解決対応表](../../lang/language-problem-matrix.ja.md)を参照。

[言語 Docs の入口](../../README.md)へ戻る。
