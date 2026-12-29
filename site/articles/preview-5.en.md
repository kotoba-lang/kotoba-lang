---
slug: /blog/amu-preview-5/
title: Faster large maps and loops with Amu preview.5
description: Single-owner maps update in place, small helpers inline inside loops, and 10 MB top runs in 240.5 ms on Apple M4 and 281.8 ms on Linux x86-64.
date: 2026-12-29
---

Amu is the compiler for Kotoba, a small typed Lisp. Both programs below ran with `v0.1.0-preview.5`; the output is copied.

## Counting words with maps updated in place

In `v0.1.0-preview.4`, changing a large map copied its tree on each insert. `v0.1.0-preview.5` updates a single-owner map in place using a B+tree with a direct-mapped string key cache, plus 8-byte string equality and comparison on macOS, Linux x86-64, and Linux ARM64 (`KOTOBA-1086`). Persistent maps that keep an older version continue to leave the old map unchanged.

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

On a 10 MB text (`docs/benchmarks/kotoba-1073-tools-20261225/data.py 10000000`, 24 alternating rounds), `examples/tools/top.kotoba` takes 240.5 ms and 76.45 MB RSS on an Apple M4 (Python 3.9: 218.0 ms, 104.38 MB; `preview.4` on a separate 10 MB text: 3,132.3 ms) and 281.8 ms and 82.41 MB RSS on an AMD Ryzen AI Max+ 395 (Python 3.12: 172.4 ms, 102.17 MB; `preview.4`: 1,478.3 ms).

## Small helpers inline inside loops

`v0.1.0-preview.5` inlines small loop-free helpers called inside loops (and single-loop call-free helpers on ARM64), lowers pure `and`/`or` chains, range checks, and `if` expressions feeding `recur` to branchless select instructions, and pools inlined local slots on x86-64 (`KOTOBA-1095`). Fuel accounting and stop behavior are unchanged.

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

## Measured numbers (`preview5-20261225`)

Measured on commit `903132df8` (compiler codegen unchanged in `v0.1.0-preview.5` commit `cac604cadad5`), 24 alternating rounds (5 runs for `FULL-MANIFEST` self-compile). Linux runs were pinned to `cpu14` with SMT sibling `cpu30 >= 95%` idle. Raw data, scripts, and SHA-256 sums: [docs/benchmarks/preview5-20261225](https://github.com/kotoba-lang/amu/tree/main/docs/benchmarks/preview5-20261225).

| Benchmark | Apple M4 | Linux x86-64 (AMD Ryzen AI Max+ 395) |
| --- | ---: | ---: |
| 19 Embench kernels vs Clang `-O2` (p50 / min) | 1.2935× / 1.2913× | 1.5460× / 1.5841× |
| `top` (10 MB text) | 240.5 ms / 76.45 MB (Python 218.0 ms) | 281.8 ms / 82.41 MB (Python 172.4 ms) |
| `tally` (10 MB text) | 95.9 ms / 11.06 MB (1.032× Python) | 51.5 ms / 13.81 MB (0.844× Python) |
| `wc` (10 MB text) | 96.0 ms / 11.05 MB (1.043× Python) | 51.8 ms / 13.81 MB (0.851× Python) |
| `csvsum` (10 MB CSV) | 220.4 ms / 93.02 MB (1.564× Python) | 339.6 ms / 96.75 MB (3.139× Python) |
| 4-file `refactor-suite` build (`--no-cache`) | 89.03 ms (`clang -O0` 79.29, `-O2` 207.03) | 79.20 ms (`clang -O0` 89.38, `-O2` 342.06) |
| 4-file `refactor-suite` build (cold / warm cache) | 108.89 ms / 6.18 ms | no Linux cache |
| 4-file `refactor-suite` runtime | 12.15 ms / 48.23 MB (2.806× Clang `-O2`) | 51.95 ms / 48.02 MB (16.336× Clang `-O2`) |
| `FULL-MANIFEST` self-compile | 3,182.13 ms (4,772,835 B) | 1,885.35 ms (8,296,336 B) |

Compared with `v0.1.0-preview.4` (Apple M4 `1.3655×`, Linux x86-64 `1.5729×`), geometric mean across the 19 kernels moved lower on both systems. All 1,897 files in `kotoba-lang/kotoba/lib/` matched `preview.4` (`405` ok, `1,492` refused, `0` new refusals).

## Slower or missing

- All 19 Embench kernels remain slower than Clang `-O2` (`1.010×` to `1.812×` on Apple M4, `1.013×` to `2.584×` on Linux x86-64).
- Kernels whose ratio to Clang `-O2` rose compared with `preview.4`: on Apple M4, `matmult-int`, `sha256-mix`, `bitcount`, `md5-mix`, and `aes-mix`; on Linux x86-64, `sha256-mix`, `shellsort`, `bitcount`, `ud-modinv`, `md5-mix`, `picojpeg-dct`, `qrduino-gf`, `matmult-int`, `primecount`, and `crc32`.
- All 4 CLI tools on 10 MB are slower than C (`clang -O2`), and slower than Python except `tally` and `wc` on Linux x86-64 (`0.844×`, `0.851×`). `csvsum` takes 220.4 ms / 93.02 MB on M4 (`1.564×` Python) and 339.6 ms / 96.75 MB on Linux (`3.139×` Python).
- On Apple M4, `refactor-suite` `--no-cache` build (89.03 ms) and cold cache (108.89 ms) are slower than `clang -O0` (79.29 ms). Runtime is slower than `clang -O2` on both systems (`2.806×` M4, `16.336×` Linux).
- Linux x86-64 still has no compile cache yet.
- The `vector-assoc!` old-name reuse checker (`kotoba-1085-refuse-2-on-1095`) was held out of `v0.1.0-preview.5` after review found it exceeded the Linux `host-entry` node table cap, hit self-build cases in `seed/`, and was bypassed by macOS single-file `amu check`.
- Memory is given back only when a program ends or at `arena-scope`; one run holds up to 256 MiB of text.
- A program cannot list a folder yet ([#2040](https://github.com/kotoba-lang/amu/issues/2040)).
- An argument that is not UTF-8 ends `amu` on macOS without a sentence.

[Install it](https://kotoba-lang.org/install/) or run `brew upgrade amu`. The older `kotoba` Homebrew formula is now deprecated in favor of `kotoba-lang/kotoba/amu`.
