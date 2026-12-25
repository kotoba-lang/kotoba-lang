---
slug: /blog/amu-preview-3/
title: Amu preview.3 says why a program stops
description: New names for everyday work, one clear sentence when a program stops, and a list of permissions before you run it.
date: 2026-12-25
---

Amu is the compiler for Kotoba, a small typed Lisp. Every program below ran with `v0.1.0-preview.3`; the output is copied.

## The names you try first now exist

New: `println`, `sort`, `range`, `for`, `string-split` and others.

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

The last line is the value of `main`.

## A program that stops says why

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

Before, you saw a signal number. Now the exit code is 120.

## You see the permissions first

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

## Maps and sets can grow

Before, the 32nd entry of a map stopped the program.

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

## Linux takes several files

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

## The second build is quicker on macOS

Amu reuses what it compiled. On an Apple M4, a project of four files takes 118 ms without the cache, 61 ms after a change in one file and 5 ms with no change. The first build is slower: 158 ms. Linux has no such cache yet.

## Repaired wrong answers

- Equal sets and maps from EDN compared as different ([#1915](https://github.com/kotoba-lang/amu/issues/1915)).
- On Linux, a float too large for an integer gave a wrong number. Now the program stops ([#2005](https://github.com/kotoba-lang/amu/issues/2005)).
- In macOS projects with several files, a `main` of the wrong type gave a wrong number ([#1894](https://github.com/kotoba-lang/amu/issues/1894)).

## Slow or missing

- Programs are slower than C at `-O2`. On [19 small kernels modelled on Embench](https://github.com/kotoba-lang/amu/tree/main/docs/benchmarks/preview4-20261225-embench), programs built with preview.3 take 1.50 times as long on an Apple M4 (25 December 2026). With the version of 18 December, it was [1.66 times](https://github.com/kotoba-lang/amu/blob/main/bench/embench/receipts/20261218-kotoba1045-r2-x86opt-embench.md) on an AMD Ryzen AI Max+ 395. On macOS, it was 20.5 times for [one larger program](https://github.com/kotoba-lang/amu/tree/main/docs/benchmarks/real-projects-post-20261221).
- A loop that mostly divides is slower than in preview.2: `primecount` takes 10.5 ms, before 7.5 ms. The repair is ready for the next version.
- On macOS, `conj` copies the whole vector; above about 16,000 elements, a loop runs out of memory.
- A map written out in the source holds at most 31 entries.
- `amu run` gives a program no file and no standard input.
- Amu builds only for its own system.

[Install it](https://kotoba-lang.org/install/) or run `brew upgrade amu`.
