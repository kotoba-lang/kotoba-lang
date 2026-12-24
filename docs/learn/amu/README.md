# Learn the Amu compiler step by step

**English** | [日本語](README.ja.md)

Amu compiles Kotoba (a Lisp whose programs are checked as data before code generation) into native executables and Wasm, keeping effects and authority explicit. This course starts with a program that returns `42` and traces every stage from source text to native machine code.

[View Amu on GitHub](https://github.com/kotoba-lang/amu) · [Chapter 01: The first 42](01-first-program.md)

## Run the first example

Install the preview (`v0.1.0-preview.1`, SHA-256 checksums only / unsigned, not notarized) on an Apple Silicon Mac with Homebrew, then run a program that returns `42`:

```sh
brew install kotoba-lang/kotoba/amu
cat <<'EOF' > /tmp/hello.kotoba
(ns examples.w1-pure)
(defn main [] 42)
EOF
amu check /tmp/hello.kotoba
amu run /tmp/hello.kotoba
```

The commands print `ok` and `42`. For `curl` (~2.0 MB download) and Linux x86_64 static ELF64 instructions, see the [v0.1.0-preview.1 release notes](https://github.com/kotoba-lang/amu/releases/tag/v0.1.0-preview.1). See the [instructions and observations for all examples](examples/README.md).

## Current measured build and runtime numbers (Apple M4, median)

These figures come from published raw data with reproduction steps and SHA-256 hashes, not from superlative rankings. Slower conditions are shown beside faster ones.

| Condition (Apple M4, median) | Amu | Apple Clang 17 | rustc 1.95 | Source (`kotoba-lang/amu`) |
|---|---|---|---|---|
| `compile-dev`, 1 file, 128 helpers | 35.41 ms | 52.67 ms | 78.86 ms | [native-dev-20261221](https://github.com/kotoba-lang/amu/tree/main/docs/benchmarks/native-dev-20261221) |
| `compile-dev`, 1 file, 1,024 helpers | 59.26 ms | 71.11 ms | 151.66 ms | same (24 clean builds, arithmetic only) |
| `compile-dev`, 1 file, 4,096 helpers | 142.70 ms | 156.62 ms | 463.73 ms | same |
| Optimized build, 4 modules (`refactor-suite`, Clang `-O2`) | 109.74 ms | 213.03 ms | 217.57 ms | [real-projects-post-20261221](https://github.com/kotoba-lang/amu/tree/main/docs/benchmarks/real-projects-post-20261221) |
| **Slower**: unoptimized 2 modules (`syntax-conv`, Clang `-O0`) | 109.98 ms | 65.30 ms | 97.90 ms | same |
| **Slower**: unchanged rebuild | 22–52 ms | <0.1 ms (`make`) | 8–18 ms (`cargo`) | same |
| **Slower**: runtime (`refactor-suite`, vs C `-O2`) | 20.50×, RSS 996.5 MB | 1× | — | same |
| **Slower**: 19 small kernels modelled on Embench (vs C `-O2`, 2026-12-18 release line) | 1.294368× (M1 Max), 1.659629× (x86_64) | 1× | — | [20261218 receipt](https://github.com/kotoba-lang/amu/blob/main/bench/embench/receipts/20261218-kotoba1045-r2-x86opt-embench.md) |

**Can a compiler add two constants before your code runs?** Try adding one to the largest signed 64-bit integer. [Check the Lean proof](https://github.com/kotoba-lang/amu/tree/944d8a7bff2c715f9afa721737f11f0ebabe1ed9/proofs/sir-i64-add) that folding this sum preserves the result even at overflow. The proof covers one SIR rule within a single block.

Amu checks Kotoba programs and turns them into artifacts for a selected execution target. This course starts with a program that returns `42`, then gradually adds features while following the path from source to native execution. Along the way, it connects Kotoba forms, IPLD, Unison-inspired content-addressed definitions, the Kototama VM, and performance engineering.

You need to know functions, variables, and conditionals. Each chapter introduces the compiler, Lisp, and IPLD concepts it uses, with an example, an explanation, source references, and an exercise with an answer. Like Simple, the course follows a gradual learning path; it reads the real Amu implementation rather than copying a separate compiler into each chapter.

English is the default. The language links on each page switch between the English and Japanese versions of that page. Both versions share the executable examples and recorded observations.

## Contents

| Chapter | What you learn | What you work with |
|---|---|---|
| [01 The first 42 and the big picture](01-first-program.md) | The roles of Amu, Kotoba, Kototama, and AiueOS | Returning an integer |
| [02 Source and Kotoba forms](02-forms.md) | S-expressions, syntax trees, canonical forms, reader sugar | Reading addition as a tree |
| [03 Reading and name resolution](03-reader-and-names.md) | Lexing, reading, scope, and resolved references | let and an undefined name |
| [04 Type checking and intermediate representations](04-checking-and-ir.md) | Checked KIR, the Seed tree, and SIR | Type errors and conditionals |
| [05 IPLD and content addressing](05-ipld.md) | DAG-CBOR, CIDs, blocks, and handles | Distinguishing source from definitions |
| [06 Unison-inspired definition identity](06-definition-identity.md) | Alpha normalization, dependency CIDs, recursive SCCs | Renaming and dependency updates |
| [07 Effects and authority](07-effects-and-authority.md) | Static effects, grants, invocation admission | Refusing an unsupported operation |
| [08 Machine code and executables](08-code-generation.md) | Lowering, instruction selection, registers, fixups, ABI | Loops and function calls |
| [09 The Kototama VM](09-kototama.md) | Transitions, IPLD state, admission, receipts, typed eval | Describing one execution |
| [10 Making generated code faster](10-runtime-performance.md) | Structural recognition, constants, loops, SIMD, fuel and bounds | Comparing observable behavior |
| [11 Faster builds and selfhosting](11-build-performance.md) | Compiler costs, DefCID caches, self-rebuilds | Designing reuse conditions |
| [12 Reading the implementation and running experiments](12-reading-and-experiments.md) | Source exploration, negative controls, measurements, Simple | Completing a small investigation |

## Run the first example

Use the native CLI on an Apple Silicon Mac. Read the Amu checkout's [public entry scope and instructions](https://github.com/kotoba-lang/amu/blob/a4c16e7c47005d2235dc48d3f69569773a1606e7/docs/native-public-entry.md) first. Replace `/path/to` with the actual locations.

```sh
/path/to/amu/bin/amu check /path/to/this/docs/learn/amu/examples/00-literal.kotoba
/path/to/amu/bin/amu run /path/to/this/docs/learn/amu/examples/00-literal.kotoba
```

The commands print `ok` and `42`, respectively. Linux uses its own entry, target, and format; this Mac observation does not qualify Linux or browser execution. See the [instructions and observations for all examples](examples/README.md).

**Why 42?** The first program returns a literal. In a [separate Amu example at 0061f0c](https://github.com/kotoba-lang/amu/tree/0061f0c95b4cab1474e86050056188926647f60d/proofs/sir-i64-add), the program returns `42` only if both additions behave as expected. Try predicting the second result before opening `witness.kotoba`.

- `(+ -1 1)` gives `0`.
- `(+ 9223372036854775807 1)` wraps to `-9223372036854775808` in signed 64-bit arithmetic.

The Lean proof covers one modeled rule for folding constant additions. It leaves machine-code generation outside its scope. This example uses a later revision than the course.

## Four states to distinguish

A **language or VM contract** defines the behavior an implementation must preserve. **Adopted source** identifies the composition of a particular compiler. An **experiment or candidate** is an implementation being investigated. An **execution result or measurement** is an observation for the recorded artifact, input, and host.

For example, the existence of a DefCID contract does not mean every native build uses a persistent per-definition cache. Running a small native example also does not establish the complete Kototama state, authority, and receipt contract. Each chapter keeps these distinctions beside the feature concerned.

## References and reading guide

These primary sources explain the ideas used in the course. Each chapter connects them to Kotoba's own contracts and pinned implementation; a comparison or compatibility profile needs its own implementation evidence.

| Topic | Primary source | Connection to this course |
|---|---|---|
| S-expressions and Lisp | [McCarthy's Lisp paper, 1960](https://www-formal.stanford.edu/jmc/recursive.html) | Symbolic expressions and recursive computation; chapter 2 distinguishes source syntax, frontend trees, and canonical forms. |
| IPLD | [IPLD Docs](https://ipld.io/docs/), [Data Model](https://ipld.io/docs/data-model/), [DAG-CBOR specification](https://ipld.io/specs/codecs/dag-cbor/spec/) | Values, content-addressed links, and encoding; chapter 5 separates source, definition, artifact, and value identities. |
| Unison | [The big idea](https://www.unison-lang.org/docs/the-big-idea/) | Definition identity and human-readable names; chapter 6 explains Kotoba's checked definition contract and its implementation scope. |
| Simple | [SeaOfNodes/Simple](https://github.com/SeaOfNodes/Simple) | A chapter-by-chapter compiler learning path; chapter 12 explains which progression and graph ideas are useful when reading Amu. |
| Filecoin execution models | [Filecoin Virtual Machine](https://docs.filecoin.io/core-concepts/filecoin-virtual-machine), [Filecoin EVM runtime](https://docs.filecoin.io/core-concepts/filecoin-evm-runtime) | An execution platform and a runtime layered on it; chapter 9 relates FVM/FEVM to Kototama's VM and compatibility-profile boundaries. |

## Reference baseline

The reference date is 6 November 2026. Amu implementation links are pinned to [`a4c16e7c`](https://github.com/kotoba-lang/amu/tree/a4c16e7c47005d2235dc48d3f69569773a1606e7), and Kototama links to [`b7bbcc44`](https://github.com/kotoba-lang/kototama/tree/b7bbcc44d08913fee69074ad70f92d341df2be92). Relative links lead to language contracts in this repository. Pinned links keep the explanation reproducible when files later move. Check the owning contracts, manifests, and execution evidence when using a newer version.

For a broader design assessment across 14 software engineering problem domains and 11 major languages, see the [Kotoba language problem matrix](../../lang/language-problem-matrix.md).

[Back to the language documentation](../../README.md).
