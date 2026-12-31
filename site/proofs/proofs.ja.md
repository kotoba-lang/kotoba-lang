---
slug: /ja/proofs/
title: Amu の形式証明と検査
description: Lean 4.21.0 で証明されているコンパイラの規則、コードと証明を一致させる仕組み、手書きモデルの証明、証明されていない範囲。
date: 2027-01-01
---

Amu コンパイラの一部の規則は、Lean 4.21.0 の **6 パッケージ・156 定理**（`sorry` 0 件、独自 `axiom` 0 件）で証明されています。**最初の表の規則では、1 つのスクリプトがコンパイラのコードを生成し、そのコードを Lean の定義へ翻訳します。両者が食い違うと CI が失敗します。** 定理自体は手書きです。2 つ目の表の 4 パッケージは、手書きのモデルについての証明です。

**コンパイラ全体と、生成された機械語は証明されていません。**

単一ソースから作る規則の多くは macOS（ARM64）だけで使われます。二つの定数の和の規則は、すべてのターゲットで使われます。

## 手元で確かめる

[kotoba-lang/amu](https://github.com/kotoba-lang/amu/tree/c65bee190e4af372a732443feb8e90b217c4962c/proofs) のルートで、Python 3 だけで数秒で検査できます。

```sh
python3 proofs/generate_rules.py --check
```

コンパイラのコードと Lean の定義が `proofs/constant-folding/rules.json` と一致していれば `RULES_IN_STEP` と表示されます。

変異検査（99 件。Lean なしで 55 件、Lean 4.21.0 ありで 44 件）を実行するには次を使います。

```sh
python3 proofs/test_generate_rules.py --lean lean
```

証明本体を検査するには、Lean 4.21.0（`leanprover/lean4:v4.21.0`）を入れます。

```sh
(cd proofs/constant-folding && lake build && lean -DwarningAsError=true ConstantFolding.lean)
(cd proofs/sir-i64-add && lake build && lean -DwarningAsError=true Fold.lean)
(cd proofs/sir-x86-peephole && lake build && lean -DwarningAsError=true SirX86Peephole.lean)
(cd proofs/sir-fuel-vcache && lake build && lean -DwarningAsError=true SirFuelVcache.lean)
(cd proofs/sir-inline-copy && lake build && lean -DwarningAsError=true SirInlineCopy.lean)
(cd proofs/sir-a64-mov-imm && lake build && lean -DwarningAsError=true SirA64MovImm.lean)
```

macOS の `elan` 環境でリポジトリのルートから `test_generate_rules.py` を動かすときは、`--lean "$(cd proofs/constant-folding && elan which lean)"` を渡してください。

## パッケージ別の内訳

| パッケージ | 定理数 | コンパイラのコードとの結び付き | CI で一致を検査 |
| :--- | ---: | :--- | :--- |
| [`constant-folding`](https://github.com/kotoba-lang/amu/tree/c65bee190e4af372a732443feb8e90b217c4962c/proofs/constant-folding) | 74 | `rules.json` から生成（`seed/41-a64gen.kotoba`・`seed/70-x86_64-linux.kotoba` の 22 ブロック） | はい |
| [`sir-i64-add`](https://github.com/kotoba-lang/amu/tree/c65bee190e4af372a732443feb8e90b217c4962c/proofs/sir-i64-add) | 12 | `rules.json` から生成（`seed/30-lower.kotoba` の 1 ブロック） | はい |
| [`sir-x86-peephole`](https://github.com/kotoba-lang/amu/tree/c65bee190e4af372a732443feb8e90b217c4962c/proofs/sir-x86-peephole) | 43 | `266233549` 時点で目視照合した手書きモデル | いいえ |
| [`sir-fuel-vcache`](https://github.com/kotoba-lang/amu/tree/c65bee190e4af372a732443feb8e90b217c4962c/proofs/sir-fuel-vcache) | 12 | `266233549` 時点で目視照合した手書きモデル | いいえ |
| [`sir-inline-copy`](https://github.com/kotoba-lang/amu/tree/c65bee190e4af372a732443feb8e90b217c4962c/proofs/sir-inline-copy) | 8 | `266233549` 時点で目視照合した手書きモデル | いいえ |
| [`sir-a64-mov-imm`](https://github.com/kotoba-lang/amu/tree/c65bee190e4af372a732443feb8e90b217c4962c/proofs/sir-a64-mov-imm) | 7 | `266233549` 時点で目視照合した手書きモデル（`bv_decide`・公理 `Lean.ofReduceBool` を使用） | いいえ |

合計: **6 パッケージ・156 定理**（`sorry` 0 件、独自 `axiom` 0 件）。

## 1 つの仕様ファイルから作る規則

`proofs/constant-folding/rules.json` は **23 個の生成ブロック** と [`coverage.edn`](https://github.com/kotoba-lang/amu/blob/c65bee190e4af372a732443feb8e90b217c4962c/proofs/constant-folding/coverage.edn) の **47 エントリ** を定義し、下の 12 行にまとまります。値はすべて 64 ビット整数です。「停止」とは、0 での除算および最小の符号付き 64 ビット整数を `-1` で割る除算を指します。

| 規則 | コンパイラのコード | 使われる先 | 対象外 |
| :--- | :--- | :--- | :--- |
| 二つの定数の和を値に置換。必要な結果・fuel・停止は不変 | `seed/30-lower.kotoba`、`lw-sfa-*` | 全ターゲット（macOS、Linux x86-64、Linux ARM64、`wasm32`、`wasm32-browser`、`wasm32-wasi`、`js-browser`） | 不要な値の探索、書き換えのループ |
| 二つの定数の `+` `-` `*`、and、or、xor、シフト（シフト量は下位 6 ビット） | `seed/41-a64gen.kotoba`、`gn-fold` | macOS | 定数の判定 |
| 停止しない場合の二つの定数の `quot` | `seed/41-a64gen.kotoba`、`gn-foldable`、`gn-fold` | macOS | 定数の判定 |
| `quot` を除く同じ二項演算 | `seed/70-x86_64-linux.kotoba`、`xg-bin-opt` | Linux x86-64 | 定数の判定、呼び出し側が整数演算のみ渡すこと |
| 二つの定数の比較を `1` または `0` に置換 | `seed/41-a64gen.kotoba`、`t2-foldk`、`gn-cmp-fold` | macOS | 定数の判定 |
| 定数の `not` と `bit-not` | `seed/41-a64gen.kotoba`、`t2-foldk`、`gn-op-un` | macOS | 定数の判定 |
| `x+0`、`0+x`、`x-0`、`x*1`、`1*x`、`quot x 1`、0 との or/xor、-1 との and、64 の倍数のシフト | `seed/41-a64gen.kotoba`、`t2-bin-identity` | macOS | 定数の判定、参照箇所の置換 |
| `+` `*`、and、or、xor の左右入れ替え可 | `seed/41-a64gen.kotoba`、`t2-comm?` | macOS | 入れ替え処理、旧 ARM64 書き出し部（`gn-bin-emit`）の独自一覧 |
| 2 のべき乗判定が `p` を返せば値は `2^p`（`p` は `1..62`） | `seed/41-a64gen.kotoba`、`gn-tz`、`gn-pow2` | macOS | 全件検出の保証（見落としは速度のみに影響）、除算など他の用途 |
| 小さい定数 `k` との `x + k` / `x - k`、定数シフト | `seed/41-a64gen.kotoba`、`gn-imm-kind`、`gn-bin-imm`、`t2-e-bin` | macOS | 命令ビット列、レジスタ割り当て |
| `x * 2^p` のシフト化、`x * (2^p + 1)` のシフト付き加算 | `seed/41-a64gen.kotoba`、`gn-imm-kind`、`gn-bin-imm`、`t2-e-bin` | macOS | 命令ビット列、レジスタ割り当て |
| `y + x * 2^p` と `y + (x << k)` の 1 命令化 | `seed/41-a64gen.kotoba`、`t2-prod-kind`、`t2-e-fused` | macOS | 積に他の参照が無いことの検査、出力命令ビット列 |

[`kotoba-lang/amu#2033`](https://github.com/kotoba-lang/amu/pull/2033)（`ed253c46a47c3dd9d2a39b041954a850e56b097`）でマージ済みです。

## 手書きのモデル

Lean は定理がモデル上で成り立つことを確かめます。モデルがコンパイラのコードと一致するかは CI では検査せず、コミット [`266233549`](https://github.com/kotoba-lang/amu/tree/2662335496d91cae3b477aa72bcba157e86dd800/proofs) 時点で読んで確かめました。

| 証明 | 証明した内容 | 照合したコード（`266233549`） | 制限 |
| :--- | :--- | :--- | :--- |
| [`sir-a64-mov-imm`](https://github.com/kotoba-lang/amu/tree/c65bee190e4af372a732443feb8e90b217c4962c/proofs/sir-a64-mov-imm) | ARM64 で 64 ビット定数を置く 1〜4 命令が、元の定数をレジスタに残す | [`gn-hw` 〜 `gn-mov-imm`](https://github.com/kotoba-lang/amu/blob/2662335496d91cae3b477aa72bcba157e86dd800/seed/41-a64gen.kotoba#L187-L207) | `bv_decide` を使うため Lean コンパイラ（`Lean.ofReduceBool`）を信頼。コード一致は目視のみ |
| [`sir-x86-peephole`](https://github.com/kotoba-lang/amu/tree/c65bee190e4af372a732443feb8e90b217c4962c/proofs/sir-x86-peephole) | x86-64 で短縮版の境界検査・直接比較分岐・短縮版の定数ロードが元の形式と一致する | [`xg-mov-imm`](https://github.com/kotoba-lang/amu/blob/2662335496d91cae3b477aa72bcba157e86dd800/seed/70-x86_64-linux.kotoba#L437)、[`xg-rt-vec-bounds`](https://github.com/kotoba-lang/amu/blob/2662335496d91cae3b477aa72bcba157e86dd800/seed/70-x86_64-linux.kotoba#L887)、[`xg-emit-cmp-br`](https://github.com/kotoba-lang/amu/blob/2662335496d91cae3b477aa72bcba157e86dd800/seed/70-x86_64-linux.kotoba#L1506) | 左右入れ替え、分岐前の `not`、ジャンプスレッディングは対象外 |
| [`sir-fuel-vcache`](https://github.com/kotoba-lang/amu/tree/c65bee190e4af372a732443feb8e90b217c4962c/proofs/sir-fuel-vcache) | `n` 回の fuel 検査を 1 回にまとめる等価性、レジスタ管理とメモリ管理の等価性、キャッシュ付きベクタ読取の等価性 | [`xg-emit-fuel`](https://github.com/kotoba-lang/amu/blob/2662335496d91cae3b477aa72bcba157e86dd800/seed/70-x86_64-linux.kotoba#L783)、[`xg-fn-opt`](https://github.com/kotoba-lang/amu/blob/2662335496d91cae3b477aa72bcba157e86dd800/seed/70-x86_64-linux.kotoba#L835)、[`xr-scratch`](https://github.com/kotoba-lang/amu/blob/2662335496d91cae3b477aa72bcba157e86dd800/seed/71-x86_64-runtime.kotoba#L22) | fuel 更新と他効果の順序は対象外 |
| [`sir-inline-copy`](https://github.com/kotoba-lang/amu/tree/c65bee190e4af372a732443feb8e90b217c4962c/proofs/sir-inline-copy) | インライン展開後の変数番号が衝突しないこと、`rax` から `r10` への退避で値が保たれること、4 語ずつのコピーが 1 語ずつと同じこと | [`xg-ra-init`](https://github.com/kotoba-lang/amu/blob/2662335496d91cae3b477aa72bcba157e86dd800/seed/70-x86_64-linux.kotoba#L558)、[`xg-code-run`](https://github.com/kotoba-lang/amu/blob/2662335496d91cae3b477aa72bcba157e86dd800/seed/70-x86_64-linux.kotoba#L1642) | インプレース更新、条件付き移動、レジスタ直接更新は対象外 |

## 権限リストの最終検査（コンパイル時検査。Lean 証明はまだ無い）

すべてのビルドで、完成した SIR が宣言された権限リストに無いホスト呼び出しを含んでいないかを検査します。

- `lw-last-check`（[`seed/30-lower.kotoba`](https://github.com/kotoba-lang/amu/blob/c65bee190e4af372a732443feb8e90b217c4962c/seed/30-lower.kotoba)）はモジュール内の全 `OP-CAP` 命令を調べ、`OP-RT` 内の `RT-CAP-CALL` / `RT-TYPED-CAP-CALL` を拒否します。`perform :clock/now` は `CK-I64` 付き `OP-CAP` を出すようになり、番号が命令に埋め込まれます。
- `pj-last-check`（[`seed/60-proj.kotoba`](https://github.com/kotoba-lang/amu/blob/c65bee190e4af372a732443feb8e90b217c4962c/seed/60-proj.kotoba)）はキャッシュ済みの `KSEEDO1` オブジェクトを含め、リンクされる全モジュールをプログラム全体の権限リスト・上限と照合します。
- 不一致があれば `E2189`（"This is a fault in amu, not in your program"）でビルドを止め、出力ファイルを作りません。
- [`fuzz/differential/last_check.py`](https://github.com/kotoba-lang/amu/blob/c65bee190e4af372a732443feb8e90b217c4962c/fuzz/differential/last_check.py) が CI（`differential` の `fixed-seeds (macos-code)`）で、わざと壊した 10 個のコンパイラを試験します（71 件）。

**範囲の境界:** これはコンパイル時検査と変異試験であり、**Lean の定理にはまだ結び付いていません**。また、SIR より後の機械語生成で入る誤りは見つけられません。[kotoba-lang/amu#2062](https://github.com/kotoba-lang/amu/pull/2062)（`c65bee190e4af372a732443feb8e90b217c4962c`）でマージ済みです。

## 証明していない定数畳み込み

次の手書きの最適化は定数を扱いますが、Lean の定理は無く、試験だけで確かめています。

- `seed/41-a64gen.kotoba`: `sm-fold`、`sm-cc-true?`、`gn-call-sign`、`gn-call-range`、`gn-op-brz`、`t2-u-constbrz?`、`gn-cmp-emit-i`、`t2-e-cmpflags`、`t2-aff`、`t2-step-of`、`t2-tr-node`、`t2-tr-eval`、`t2-sel-identity`、`t2-ra-val`（等式 `sub_as_add`・`add_together`・`scale_sum` のみ証明済み）、`t2-ra-not`、`t2-ra-brz`、`gn-imm-kind` / `t2-e-bin` の kind 3 と 5、不要演算の削除（`t2-dce`、`t2-e-bin`）。
- `seed/70-x86_64-linux.kotoba`: 生成ブロックより下の `xg-bin-opt`（片側が定数のシフト・小さい即値・1 の加減算・`0xffffffff` との `and`）。
- 浮動小数点演算は対象外です。macOS では `float_never_folded` が、二定数畳み込みが浮動小数点を畳み込まないことを証明しています。

## 削除した証明

2026 年 12 月に 6 本の証明を削除しました（[`kotoba-lang/amu#2017`](https://github.com/kotoba-lang/amu/pull/2017) `f335675e597e64dad9e1ab5f88af8cf8b7d5627e`、[`#2033`](https://github.com/kotoba-lang/amu/pull/2033) `ed253c46a47c3dd9d2a39b041954a850e56b097`）。

- `sir-i64-mul`、`sir-i64-sub`、`sir-shift-bitwise`、`sir-const-fold`: 証明用にだけ書いた規則であり、上の `constant-folding` の生成規則に置き換えました。
- `sir-dce-cfg`、`sir-regalloc-liveness`: 実際のコンパイラ（`t2-dce`、`xg-ra-init`）と違う方式をモデル化していました。
- 結論が前提と同じ、または左右が同じ式だけの空の定理を `sir-fuel-vcache`、`sir-inline-copy`、`sir-regalloc-liveness` から削除しました。

## 信頼している前提

- [`proofs/generate_rules.py`](https://github.com/kotoba-lang/amu/blob/c65bee190e4af372a732443feb8e90b217c4962c/proofs/generate_rules.py)。規則をコンパイラのコードとして書き、そのコードを Lean へ翻訳します。演算子表 `OPERATORS` と、関数の一部を囲む `FRAMES`・`l_rules` は前提として残ります（`--check` はブロックの前後の行を比べ、関数全体までは見ません）。
- `t2-src` と `t2-e-bin` が直接読むレジスタ欄がオペランド `x` を返すこと（テキスト一致のみ検査）。
- Lean ファイルに手書きした演算の意味と ARM64 命令の意味。
- Lean 4.21.0 と、それを動かすホストコンパイラ。

## 監査・変異検査の記録

- 証明の一覧と制限: [`proofs/README.md`](https://github.com/kotoba-lang/amu/blob/c65bee190e4af372a732443feb8e90b217c4962c/proofs/README.md)
- 規則の正本と対応表: [`rules.json`](https://github.com/kotoba-lang/amu/blob/c65bee190e4af372a732443feb8e90b217c4962c/proofs/constant-folding/rules.json) と [`coverage.edn`](https://github.com/kotoba-lang/amu/blob/c65bee190e4af372a732443feb8e90b217c4962c/proofs/constant-folding/coverage.edn)
- 変異・差分試験の記録: [`docs/evidence/constant-folding-rules-20261225/README.md`](https://github.com/kotoba-lang/amu/blob/c65bee190e4af372a732443feb8e90b217c4962c/docs/evidence/constant-folding-rules-20261225/README.md)（変異検査 99/99 想定どおり、壊したコンパイラ 76 個中 T2 有効で 68 個・無効で 6 個を検出・2 個は到達不能。`5f8a80d9e` 修正後のランダム試験は Linux x86-64 で 1,000 本・ARM64 T2 無効で 1,000 本・T2 有効で 2,500 本すべて誤り 0 件）。
- 監査時の整理 PR: [`kotoba-lang/amu#2017`](https://github.com/kotoba-lang/amu/pull/2017)（`f335675e597e64dad9e1ab5f88af8cf8b7d5627e`）。
- 関連ページ: [Amu コンパイラ講座](/ja/docs/amu/) · [Amu をインストール](/ja/install/) · [ブラウザで試す](/ja/play/)
