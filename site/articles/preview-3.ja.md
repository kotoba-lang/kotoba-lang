---
slug: /ja/blog/amu-preview-3/
title: 止まった理由を伝える Amu preview.3
description: よく使う関数が増え、プログラムは止まった理由を 1 行で示し、必要な許可は動かす前にわかります。
date: 2026-12-25
---

Amu は、型のある小さな Lisp「Kotoba」のコンパイラです。以下のプログラムはどれも `v0.1.0-preview.3` で動かし、出力をそのまま載せました。

## 最初に試す名前が使えるようになりました

`println`、`sort`、`range`、`for`、`string-split` などが加わりました。

```kotoba
(ns words (:export [main]))

(defn main [] :i64
  (let [words (string-split "pear fig apple" " ")]
    (println (string-join ", " (sort words)))
    0))
```

```text
$ amu run words.kotoba
apple, fig, pear
0
```

最後の行は `main` の値です。

## 止まった理由がわかります

```kotoba
(ns third (:export [main]))

(defn main [] :i64
  (println (nth [10 20 30] 3))
  0)
```

```text
$ amu run third.kotoba
program stopped: position outside a vector, list or string
```

これまでは、シグナルの番号しか出ませんでした。終了コードは、macOS でも Linux でも 120 になりました。

## 必要な許可が先にわかります

```kotoba
(ns page (:export [main]))

(defn main [] :i64
  (println (typed-cap-call :net/dial :string :string "example.com:443"))
  0)
```

```text
$ amu check page.kotoba
ok
:net/dial is used in page.kotoba, line 4. amu run does not grant it.
$ amu run page.kotoba
program stopped: it asked for :net/dial, which is not allowed
```

## マップと集合が大きくなれます

これまでは、マップの 32 件目でプログラムが止まりました。

```kotoba
(ns squares (:export [main]))

(defn main [] :i64
  (loop [i 0
         m (typed-map-new [:map :i64 :i64])]
    (if (= i 1000)
      (count m)
      (recur (+ i 1) (assoc m i (* i i))))))
```

```text
$ amu run squares.kotoba
1000
```

## Linux でも複数のファイルを使えます

```kotoba
(ns prices (:export [with-tax]))

(defn with-tax [yen :i64] :i64
  (quot (* yen 110) 100))
```

```kotoba
(ns shop (:require [prices :as p]) (:export [main]))

(defn main [] :i64
  (println "tea" (p/with-tax 500))
  0)
```

```text
$ amu run shop.kotoba --source-path .
tea 550
0
```

## macOS では 2 回目のビルドが速くなりました

Amu は、コンパイルした結果を保存して、次に使います。Apple M4 で 4 ファイルのプロジェクトを作ると、この仕組みなしで 118 ms、1 ファイルを変えた後は 61 ms、何も変えなければ 5 ms です。最初の 1 回は 158 ms で、かえって遅くなります。Linux には、まだこの仕組みがありません。

## 間違った答えを直しました

- EDN から読んだ集合やマップが、同じ中身でも違うと判定されていました（[#1915](https://github.com/kotoba-lang/amu/issues/1915)）。
- Linux で、整数に収まらない大きさの浮動小数点数が、間違った整数になっていました。いまは、プログラムが止まります（[#2005](https://github.com/kotoba-lang/amu/issues/2005)）。
- macOS で複数のファイルを使うと、型の違う `main` が通ってしまい、間違った数が出ていました（[#1894](https://github.com/kotoba-lang/amu/issues/1894)）。

## 遅いところ、足りないところ

- 作ったプログラムは、`-O2` の C より遅いです。[Embench にならった 19 個の小さな計算](https://github.com/kotoba-lang/amu/tree/main/docs/benchmarks/preview4-20261225-embench)では、preview.3 で作ったプログラムは、Apple M4 で 1.50 倍の時間がかかります（2026 年 12 月 25 日）。12 月 18 日の版では、AMD Ryzen AI Max+ 395 で [1.66 倍](https://github.com/kotoba-lang/amu/blob/main/bench/embench/receipts/20261218-kotoba1045-r2-x86opt-embench.md)でした。[大きめのプログラムの 1 つ](https://github.com/kotoba-lang/amu/tree/main/docs/benchmarks/real-projects-post-20261221)では 20.5 倍でした。
- 割り算の多いループは、preview.2 より遅くなりました。`primecount` は 7.5 ms から 10.5 ms になりました。修正は、次の版に入れる準備ができています。
- macOS では、`conj` がベクタ全体を写します。ループで約 16,000 個を超えると、メモリが足りなくなります。
- ソースにそのまま書くマップは 31 件までです。
- `amu run` では、ファイルも標準入力もプログラムに渡せません。
- 作れるのは、Amu を動かしているシステム用のプログラムだけです。

[インストールする](https://kotoba-lang.org/ja/install/)か、`brew upgrade amu` で更新してください。
