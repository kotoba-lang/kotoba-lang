---
slug: /ja/blog/amu-preview-5/
title: Amu preview.5 で大きなマップとループが速くなりました
description: 単一所有のマップをその場で更新し、ループ内の小さな補助関数を展開します。10 MB テキストの top は Apple M4 で 240.5 ms、Linux x86-64 で 281.8 ms です。
date: 2026-12-29
---

Amu は、型のある小さな Lisp「Kotoba」のコンパイラです。以下の 2 本のプログラムはどちらも `v0.1.0-preview.5` で動かし、出力をそのまま載せました。

## マップをその場で更新して単語を数える

`v0.1.0-preview.4` では、大きなマップを書き換えるたびに木を写していました。`v0.1.0-preview.5` では、以前の版を使わない単一所有のマップに対し、文字列キーのダイレクトマップキャッシュ付き B+tree をその場で更新し、macOS・Linux x86-64・Linux ARM64 で 8 バイト単位の文字列比較を使います（`KOTOBA-1086`）。以前の版を残す永続マップの動作は変わりません。

```kotoba
(ns wordfreq (:command main))

(defn main [] :i64
  (let [counts (loop [m (typed-map-new [:map :string :i64])]
                 (if-let [w (read-line)]
                   (recur (assoc m w (+ 1 (get m w 0))))
                   m))]
    (doseq [k (keys counts)]
      (println k (get counts k 0)))
    0))
```

```text
$ printf 'pear\napple\npear\nfig\n' | amu run wordfreq.kotoba
apple 1
fig 1
pear 2
```

10 MB のテキスト（`docs/benchmarks/kotoba-1073-tools-20261225/data.py 10000000`、交互 24 回）で `examples/tools/top.kotoba` は、Apple M4 で 240.5 ms・76.45 MB RSS（Python 3.9: 218.0 ms・104.38 MB、別 10 MB テキストの `preview.4`: 3,132.3 ms）、AMD Ryzen AI Max+ 395 で 281.8 ms・82.41 MB RSS（Python 3.12: 172.4 ms・102.17 MB、`preview.4`: 1,478.3 ms）でした。

## ループ内の小さな補助関数を展開する

`v0.1.0-preview.5` では、ループ内で呼ばれるループのない小さな補助関数（ARM64 では単一ループで呼び出しのない補助関数も）を展開し、純粋な `and`/`or` 連鎖や範囲検査、`recur` へ渡す `if` を分岐のない選択命令へ下げ、x86-64 では展開先のローカル枠を共有します（`KOTOBA-1095`）。fuel 計測と停止時の振る舞いは変わりません。

```kotoba
(ns loopsum (:export [main]))

(defn- mix [a :i64 b :i64] :i64
  (+ (bit-and a 65535) (* b 3)))

(defn main [] :i64
  (loop [i 0 acc 0]
    (if (= i 100000)
      acc
      (recur (+ i 1) (mix acc i)))))
```

```text
$ amu run loopsum.kotoba
363536
```

## 実測値（`preview5-20261225`）

コミット `903132df8` で計測（`v0.1.0-preview.5` の `cac604cadad5` とコンパイラのコード生成は同一）。交互 24 回（`FULL-MANIFEST` 自己コンパイルは 5 回）。Linux は `cpu14` に固定し、SMT 兄弟 `cpu30` のアイドル率 `>= 95%` の回のみ集計。生データ・スクリプト・SHA-256: [docs/benchmarks/preview5-20261225](https://github.com/kotoba-lang/amu/tree/main/docs/benchmarks/preview5-20261225)。

| 項目 | Apple M4 | Linux x86-64（AMD Ryzen AI Max+ 395） |
| --- | ---: | ---: |
| Embench 19 本 vs Clang `-O2`（p50 / min） | 1.2935× / 1.2913× | 1.5460× / 1.5841× |
| `top`（10 MB テキスト） | 240.5 ms / 76.45 MB（Python 218.0 ms） | 281.8 ms / 82.41 MB（Python 172.4 ms） |
| `tally`（10 MB テキスト） | 95.9 ms / 11.06 MB（Python の 1.032×） | 51.5 ms / 13.81 MB（Python の 0.844×） |
| `wc`（10 MB テキスト） | 96.0 ms / 11.05 MB（Python の 1.043×） | 51.8 ms / 13.81 MB（Python の 0.851×） |
| `csvsum`（10 MB CSV） | 220.4 ms / 93.02 MB（Python の 1.564×） | 339.6 ms / 96.75 MB（Python の 3.139×） |
| 4 ファイル `refactor-suite` ビルド（`--no-cache`） | 89.03 ms（`clang -O0` 79.29、`-O2` 207.03） | 79.20 ms（`clang -O0` 89.38、`-O2` 342.06） |
| 4 ファイル `refactor-suite` ビルド（初回 / 再利用） | 108.89 ms / 6.18 ms | Linux キャッシュなし |
| 4 ファイル `refactor-suite` 実行 | 12.15 ms / 48.23 MB（Clang `-O2` の 2.806×） | 51.95 ms / 48.02 MB（Clang `-O2` の 16.336×） |
| `FULL-MANIFEST` 自己コンパイル | 3,182.13 ms（4,772,835 B） | 1,885.35 ms（8,296,336 B） |

`v0.1.0-preview.4`（Apple M4 `1.3655×`、Linux x86-64 `1.5729×`）と比べて、19 本の幾何平均は両環境で下がりました。`kotoba-lang/kotoba/lib/` の 1,897 ファイルは `preview.4` と同じ結果でした（成功 405、拒否 1,492、新規拒否 0）。

## 遅いところ、足りないところ

- Embench 19 本はすべて Clang `-O2` より遅いままです（Apple M4 で `1.010×`〜`1.812×`、Linux x86-64 で `1.013×`〜`2.584×`）。
- `preview.4` より C `-O2` 比が増えた項目: Apple M4 は `matmult-int`、`sha256-mix`、`bitcount`、`md5-mix`、`aes-mix`。Linux x86-64 は `sha256-mix`、`shellsort`、`bitcount`、`ud-modinv`、`md5-mix`、`picojpeg-dct`、`qrduino-gf`、`matmult-int`、`primecount`、`crc32`。
- 10 MB テキストの 4 ツールはすべて C（`clang -O2`）より遅く、Linux x86-64 の `tally`（`0.844×`）と `wc`（`0.851×`）以外は Python より遅いです。`csvsum` は M4 で 220.4 ms / 93.02 MB（Python の `1.564×`）、Linux で 339.6 ms / 96.75 MB（Python の `3.139×`）。
- Apple M4 の `refactor-suite` `--no-cache` ビルド（89.03 ms）と初回キャッシュ（108.89 ms）は `clang -O0`（79.29 ms）より遅いです。実行時間は両環境で `clang -O2` より遅いです（M4 `2.806×`、Linux `16.336×`）。
- Linux x86-64 にはコンパイルキャッシュがまだありません。
- `vector-assoc!` の旧名再利用検査（`kotoba-1085-refuse-2-on-1095`）は、Linux `host-entry` のノード表上限超過、`seed/` 自己ビルドでの該当、macOS 単一ファイル `amu check` でのスキップがレビューで見つかったため、`v0.1.0-preview.5` には入れていません。
- メモリはプログラム終了時か `arena-scope` でのみ返却されます（1 実行あたりテキスト上限 256 MiB）。
- フォルダ内のファイル一覧取得はまだできません（[#2040](https://github.com/kotoba-lang/amu/issues/2040)）。
- macOS では UTF-8 でない引数を渡すと説明文なしで終了します。

[インストールする](https://kotoba-lang.org/ja/install/)か、`brew upgrade amu` で更新してください。古い `kotoba` の Homebrew formula は `kotoba-lang/kotoba/amu` への移行のため deprecated になりました。
