---
slug: /ja/blog/amu-preview-4/
title: Amu preview.4 で小さな道具を作る
description: 標準入力とファイルを読めるようになりました。使ってよいファイルは、動かす人が決めます。Mac で Linux 用と Wasm も作れます。
date: 2026-12-25
---

Amu は、型のある小さな Lisp「Kotoba」のコンパイラです。以下のプログラムはどれも `v0.1.0-preview.4` で動かし、出力をそのまま載せました。

## 7 行で作る道具

文章の中でいちばん長い行を出します。

```kotoba
(ns longest (:command main))

(defn main [] :i64
  (loop [best ""]
    (if-let [line (read-line)]
      (recur (if (> (string-length line) (string-length best)) line best))
      (do (println best) 0))))
```

```text
$ printf 'one\nthree\ntwo\n' | amu run longest.kotoba
three
```

`(:command main)` と書くと、`main` の値が終了コードになります。`amu compile longest.kotoba -o longest` で、ほかに何も要らない約 180 KB のファイル 1 つになります。

## 使ってよいファイルは、あなたが決めます

```kotoba
(ns copy (:command main))

(defn main [] :i64
  (let [[from to] *command-line-args*]
    (spit to (slurp from))
    0))
```

```text
$ amu run copy.kotoba -- notes.txt saved.txt
program stopped: it asked to read notes.txt, which is not allowed. To allow it, start it with --allow-read notes.txt -- before its arguments
$ amu run copy.kotoba --allow-read notes.txt --allow-write saved.txt -- notes.txt saved.txt
```

コンパイルした道具にも、同じオプションを付けます。だから、毎回、動かす人が決められます。

## Mac で Linux 用と Wasm を作れます

```kotoba
(ns hello (:export [main]))

(defn main [] :i64
  (println "Hello")
  0)
```

```text
$ amu compile hello.kotoba --target x86_64-linux -o hello-linux
compiled hello-linux
$ amu compile hello.kotoba --target wasm32-wasi -o hello.wasm
compiled hello.wasm
$ wasmtime hello.wasm
Hello
0
```

Linux の Amu で作っても、1 バイトも違わないファイルになります。Linux で macOS 用を作ることと、入力を読む道具を Wasm にすることは、まだできません。

## ベクタは、写さずに大きくなります

macOS の preview.3 では、このプログラムはメモリ不足で止まりました。

```kotoba
(ns evens (:export [main]))

(defn main [] :i64
  (let [numbers (loop [i 0 v []]
                  (if (= i 1000000)
                    v
                    (recur (+ i 1) (conj v i))))]
    (count (filter even? numbers))))
```

```text
$ amu run evens.kotoba
500000
```

`vector-assoc!` は、ベクタそのものを書き換えます。同じベクタを指すほかの名前からも、変わった中身が見えます。書き換えた後は、返ってきた値だけを使ってください。コンパイラは、まだこれを検査しません。

## 速くなったところ

- 作ったプログラム: [Embench にならった 19 個の小さな計算](https://github.com/kotoba-lang/amu/tree/main/docs/benchmarks/preview4-20261226)では、Apple M4 で C の `-O2` の 1.37 倍の時間がかかります。preview.3 では 1.50 倍でした。
- 大きめのプログラムの 1 つは 15 ms、48 MiB です。preview.3 では 93 ms、950 MiB でした。C は 6 ms、2 MiB です。
- ビルド: 4 ファイルのプロジェクトを最初から作ると 116 ms です。Clang は `-O2` で 221 ms、最適化なしで 86 ms です。
- macOS の `amu run` は、前に作った小さなプログラムを 5 ms で動かします。

## 直したところ

- Linux で、環境変数が大きいときや引数が多いときに、プログラムがシグナルで終わっていました（[#2025](https://github.com/kotoba-lang/amu/issues/2025)）。
- Wasm で、再帰が深すぎて止まると、その前に出した文字が消えていました（[#2026](https://github.com/kotoba-lang/amu/issues/2026)）。
- Linux の `amu run link/../c.kotoba` は、`link` が別のフォルダを指すとき、違うファイルを読んでいました（[#2046](https://github.com/kotoba-lang/amu/issues/2046)）。

## 遅いところ、足りないところ

- Linux では、19 個の小さな計算に C の `-O2` の 1.70 倍の時間がかかります（AMD Ryzen AI Max+ 395）。
- 大きなマップの書き換えは遅いです。10 MB の文章の単語を数えるのに、M4 で 3.1 秒かかります。Python は 0.3 秒です。
- 呼び合う関数を 1,024 個入れた 1 つのファイルを作るのに 215 ms かかります。Clang の `-O2` は 75 ms です。
- 使ったメモリは、プログラムが終わるか、`arena-scope` と書いたところまで返しません。
- フォルダの中のファイル名を並べることは、まだできません。

[インストールする](https://kotoba-lang.org/ja/install/)か、`brew upgrade amu` で更新してください。
