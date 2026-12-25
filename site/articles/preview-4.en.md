---
slug: /blog/amu-preview-4/
title: Small tools with Amu preview.4
description: Programs read input and files, you decide which files they may use, and a Mac builds them for Linux and Wasm.
date: 2026-12-25
---

Amu is the compiler for Kotoba, a small typed Lisp. Every program below ran with `v0.1.0-preview.4`; the output is copied.

## A tool in seven lines

It prints the longest line of a text.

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

`(:command main)` makes the value of `main` the exit code. `amu compile longest.kotoba -o longest` writes one file of about 180 KB that needs nothing else.

## You decide which files it may use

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

A compiled tool takes the same options. So whoever runs it decides, each time.

## A Mac builds for Linux and Wasm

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

Amu on Linux writes the same bytes. It cannot build for macOS yet, and a tool that reads input cannot become a Wasm program yet.

## Vectors grow without copies

On macOS, this program ran out of memory with preview.3.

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

`vector-assoc!` changes a vector in place. Every name of that vector sees the change, so go on with the answer only. The compiler does not check this yet.

## Quicker

- Programs: on [19 small kernels modelled on Embench](https://github.com/kotoba-lang/amu/tree/main/docs/benchmarks/preview4-20261226), they take 1.37 times as long as C at `-O2` on an Apple M4. With preview.3 it was 1.50 times.
- One larger program takes 15 ms and 48 MiB. With preview.3 it took 93 ms and 950 MiB. C takes 6 ms and 2 MiB.
- Builds: a project of four files takes 116 ms from scratch. Clang takes 221 ms at `-O2` and 86 ms without optimization.
- On macOS, `amu run` starts a small program that it built before in 5 ms.

## Repaired

- On Linux, a large environment or many arguments ended a program with a signal ([#2025](https://github.com/kotoba-lang/amu/issues/2025)).
- In Wasm, text printed before a too deep recursion was lost ([#2026](https://github.com/kotoba-lang/amu/issues/2026)).
- On Linux, `amu run link/../c.kotoba` read the wrong file when `link` leads to another folder ([#2046](https://github.com/kotoba-lang/amu/issues/2046)).

## Slow or missing

- On Linux, the 19 kernels take 1.57 times as long as C at `-O2` (AMD Ryzen AI Max+ 395).
- Large maps are slow to change. Counting the words of a 10 MB text takes 3.1 seconds on the M4. Python takes 0.3.
- One file with 1,024 functions that call each other takes 215 ms to build. Clang at `-O2` takes 75 ms.
- A program gives memory back only when it ends, or where you write `arena-scope`.
- A program cannot list a folder.

[Install it](https://kotoba-lang.org/install/) or run `brew upgrade amu`.
