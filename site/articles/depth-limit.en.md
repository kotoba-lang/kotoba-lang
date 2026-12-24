---
slug: /blog/depth-limit-that-never-counted/
title: The depth limit that never counted
description: One wrong argument made our compiler spend 11.5 seconds on 1,024 one-line functions. Fixing it took more than fixing the argument.
date: 2026-12-25
---

Amu is the native compiler for Kotoba, a typed Lisp. It is written in Kotoba and compiles itself. This month we timed it on a file that ought to be boring: 1,024 small functions, each calling the one before it.

```clojure
(defn- f7 [x :i64] :i64
  (bit-and (+ (* (f6 x) 3) 10) 65535))
```

On an Apple M4, Clang built the C version in 98 ms and rustc built the Rust version in 164 ms. Amu took 11,559 ms. At 4,096 functions it did not finish at all, because the generated code outgrew its buffer.

## Where the time went

Type checking took 26 ms. Extracting, packaging and signing the executable took about 50 ms more. The rest was code generation, so we ran the same 13,317 intermediate instructions through it three ways.

| Configuration | Code words before layout | Time |
| --- | ---: | ---: |
| As shipped | 622,031 | about 11.6 s |
| With call expansion turned off | 49,092 | 288 to 305 ms |
| With the whole optimizing pass turned off | 24,562 | about 378 ms |

The inliner was expanding calls inside calls inside calls, until the output was 25 times larger than it had to be. We had a limit on nesting to prevent exactly that. It was set to three.

## The bug

This is the function that decides whether to expand a call, reduced to the lines that matter.

```clojure
(defn- t2-xcall [M j g t n so d pub]
  (if (or (not (t2-callee-pre? M g n (inc d) big)) ...)
    (t2-xcall-out M j g t n pub)            ; too deep: emit a real call
    ... (t2-xinline M j g t n d pub) ...))  ; otherwise expand it here
```

The check asks about `(inc d)`, the depth the callee would be at. The expansion passes on `d`. So every nested call starts again from the same depth, the check sees 1 each time, and the limit of three is never reached.

Only one other limit was working: 65,536 attempts per function. In a chain, compiling function 1,024 expands function 1,023, which expands 1,022, and so on. When an expansion grew too large it was thrown away, and then tried again inside every enclosing copy.

This had been in the tree since at least 6 November. No test noticed, because every program still printed the right answer.

## Why the one-word fix was not enough

We passed the right depth, kept the limit at three and added some smaller budgets. Builds became fast. Then `picojpeg`, one of our runtime benchmarks, became 1.3 to 1.5% slower. Some of that runaway expansion had been useful.

So there are now five limits, counted for each function.

| Limit | Value |
| --- | ---: |
| Nesting depth | 4 |
| Expansions attempted | 256 |
| Expansions kept | 128 |
| Instructions added | 1,536 |
| Total cost | 16,384 |

When a function reaches any of them, the compiler emits an ordinary call and carries on.

We chose the values by comparing the compiled programs, not only the timings. Of 19 ported Embench programs, 18 come out byte for byte the same as before the change, `picojpeg` included. The other one, `statemate`, is 13.7% smaller and runs at the same speed: 0.9993 times the old running time, over 24 paired runs of two million iterations.

## The problem behind the problem

Two later passes needed to know where each function ends and who jumps into it. They found out by scanning the whole program again for every function. That is quadratic, and nobody had seen it behind an 11-second inliner.

The code is now indexed once. The index stores a fingerprint of the instructions it describes, so replacing one instruction with another of the same length makes it invalid. Checking only the length would have missed that.

## Results

One M4 Mac mini, a new compiler process for every build, median of 24 builds, in milliseconds.

| Program | Amu before | Amu after | Clang 17 | rustc 1.95 |
| --- | ---: | ---: | ---: | ---: |
| Chain, 128 functions | 718.69 | 153.99 | 58.25 | 77.09 |
| Chain, 1,024 | 11,558.70 | 440.78 | 98.17 | 163.93 |
| Chain, 4,096 | did not finish | 1,798.86 | 180.57 | 482.24 |
| Fan-out, 1,024 | 336.25 | 179.64 | 81.62 | 189.56 |
| Fan-out, 4,096 | 1,099.69 | 501.88 | 171.80 | 723.83 |

Clang and rustc ran with their default flags, which means without optimization. `amu compile` always optimizes. The old 1,024-function chain is a median of five builds, since each took 11 seconds. The "after" column also includes a second change from the same day: Amu checks the hash of its own binaries on every run, and now does so with the CPU's SHA-256 instructions.

The executable for the 1,024-function chain went from 2,611,968 bytes to 428,640.

## Where we still lose

On the 1,024-function chain, Clang is still 4.5 times faster than `amu compile`. At 4,096 it is ten times faster. rustc is ahead on every chain too.

For everyday editing there is `amu compile-dev`, which skips the expensive passes. In a separate run it built the 1,024-function chain in 59.26 ms, against 71.11 ms for Clang and 151.66 ms for rustc. That covers small arithmetic programs in one file. There is no such shortcut for several modules yet, so on a two-module project `amu compile` needs 110 ms where an unoptimized Clang build needs 65 ms. When both sides optimize, it goes the other way: across three small multi-module projects, Amu took 0.52 to 0.68 times as long as Clang at `-O2`.

Fast builds are also not fast programs. In one of our own test projects, the program Amu produces runs 20 times slower than the C version and uses about 1 GB of memory, because loops do not give memory back yet. That is a separate problem, and a bigger one.

## What we took from it

A limit that has never stopped anything is a comment. We had tests that inlined programs give the right answer. We had none that asked how deep the inliner went. The compiler now records the greatest depth it reached and which limits it hit in each function, so the next test can ask.

## Check it yourself

You can edit and run Kotoba directly in the browser without installing anything at [kotoba-lang.org/play/](https://kotoba-lang.org/play/).

- [The fix](https://github.com/kotoba-lang/amu/pull/1984), with the scored alternatives we rejected
- [Raw timings, harness and checksums](https://github.com/kotoba-lang/amu/tree/main/docs/benchmarks/real-projects-post-20261221) for the results table
- [The trace that found it](https://github.com/kotoba-lang/amu/tree/main/docs/benchmarks/native-dev-20261221), and the `compile-dev` measurements

The first public preview of Amu is 2 MB. On an Apple Silicon Mac:

```sh
brew install kotoba-lang/kotoba/amu
```

Homebrew 6 also needs `brew tap kotoba-lang/kotoba && brew trust kotoba-lang/kotoba` first. The [release page](https://github.com/kotoba-lang/amu/releases/tag/v0.1.0-preview.2) has the same build for `curl`, a Linux x86_64 build and the checksums. The preview is not signed or notarized. Then make a 1,024-function chain and time it:

```sh
{
  echo '(ns chain (:export [main]))'
  echo '(defn- f0 [x :i64] :i64 (+ x 1))'
  for i in $(seq 1 1023); do
    echo "(defn- f$i [x :i64] :i64 (bit-and (+ (* (f$((i-1)) x) 3) 10) 65535))"
  done
  echo '(defn main [] :i64 (f1023 1))'
} > chain.kotoba

time amu compile chain.kotoba -o chain
time amu compile-dev chain.kotoba -o chain-dev
./chain
```

`chain` prints `15016`. Your times will not match the table, which comes from an idle M4, but both builds should finish in a second or two.

If you have written an inliner, we would like to hear which limits you settled on. [Open an issue](https://github.com/kotoba-lang/amu/issues) and tell us.
