# Learn the Amu compiler step by step

**English** | [日本語](README.ja.md)

Amu compiles Kotoba (a Lisp whose programs are checked as data before code generation) into native executables, keeping effects and authority explicit. This course starts with a program that returns `42` and traces every stage from source text to native machine code.

[View Amu on GitHub](https://github.com/kotoba-lang/amu) · [Chapter 01: The first 42](01-first-program.md)

## Run the first example

Install the preview (`v0.1.0-preview.5`, SHA-256 checksums only / unsigned, not notarized) on an Apple Silicon Mac with Homebrew, then run a program that returns `42`:

```sh
brew install kotoba-lang/kotoba/amu
cat <<'EOF' > /tmp/hello.kotoba
(ns examples.w1-pure)
(defn main [] 42)
EOF
amu check /tmp/hello.kotoba
amu run /tmp/hello.kotoba
```

The commands print `ok` and `42`. For `curl` (about 2.3 MB) and Linux x86_64 static ELF64 instructions, see the [v0.1.0-preview.5 release notes](https://github.com/kotoba-lang/amu/releases/tag/v0.1.0-preview.5). See the [instructions and observations for all examples](examples/README.md).

## Current measured build and runtime numbers (Apple M4, median)

These figures come from published raw data with reproduction steps and SHA-256 hashes, not from superlative rankings. Slower conditions are shown beside faster ones.

| Condition (Apple M4, median of 24 runs) | Amu preview.5 | Apple Clang 17 | rustc 1.98 | Source (`kotoba-lang/amu`) |
|---|---|---|---|---|
| Optimized build of 4 files from scratch without cache (`refactor-suite`; `clang -O2`) | 89.0 ms | 207.0 ms | — (preview.4: 265.2 ms) | [preview5-20261225](https://github.com/kotoba-lang/amu/tree/main/docs/benchmarks/preview5-20261225) |
| Optimized build of 4 files from scratch (`refactor-suite`, preview.4 run with `rustc -O`) | 116.0 ms (preview.4) | 221.1 ms | 265.2 ms | [preview4-20261226](https://github.com/kotoba-lang/amu/tree/main/docs/benchmarks/preview4-20261226) |
| The same after a change in one file (`make` with `clang -O0`, `cargo` without optimization) | 54.4 ms (preview.4) | 53.8 ms | 108.1 ms | same |
| The same without a change (`make`, `cargo`) | 5.5 ms (preview.4) | 5.8 ms | 108.3 ms | same |
| **Slower**: 4 files from scratch without cache, Clang without optimization | 89.0 ms | 79.3 ms | — | [preview5-20261225](https://github.com/kotoba-lang/amu/tree/main/docs/benchmarks/preview5-20261225) |
| **Slower**: one file with 1,024 functions that call each other (`clang -O2`, `rustc -O`) | 215.5 ms (preview.4) | 75.2 ms | 205.9 ms | [preview4-20261226](https://github.com/kotoba-lang/amu/tree/main/docs/benchmarks/preview4-20261226) |
| **Slower**: running `refactor-suite` | 12.2 ms, 48.2 MB (2.806×) | 4.3 ms, 1.8 MB | — | [preview5-20261225](https://github.com/kotoba-lang/amu/tree/main/docs/benchmarks/preview5-20261225) |
| **Slower**: 19 small kernels modelled on Embench (against C `-O2`) | 1.2935× on Apple M4, 1.5460× on x86-64 (AMD Ryzen AI Max+ 395) | 1× | — | same |
| **Slower**: `top` on 10 MB text (24 rounds) | 240.5 ms, 76.5 MB M4 / 281.8 ms, 82.4 MB Linux | 68.8 ms M4 / 24.9 ms Linux | — (Python: 218.0 ms / 172.4 ms) | same |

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

The reference date is 6 November 2026. Amu implementation links are pinned to [`a4c16e7c`](https://github.com/kotoba-lang/amu/tree/a4c16e7c47005d2235dc48d3f69569773a1606e7), and Kototama references refer to revision `b7bbcc44` (repository is currently not publicly hosted). Relative links lead to language contracts in this repository. Pinned links keep the explanation reproducible when files later move. Check the owning contracts, manifests, and execution evidence when using a newer version.

For a broader design assessment across 14 software engineering problem domains and 11 major languages, see the [Kotoba language problem matrix](../../lang/language-problem-matrix.md).

[Back to the language documentation](../../README.md).
