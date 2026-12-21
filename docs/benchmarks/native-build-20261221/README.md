# How long does a native Kotoba build take?

Apple M4 · macOS 26.7.3 · arm64 · 21 December 2026 UTC

From source on disk to a native executable, [Amu at 944d8a7](https://github.com/kotoba-lang/amu/tree/944d8a7bff2c715f9afa721737f11f0ebabe1ed9) took **116.8 ms** for [one helper and main](n1/base/input.kotoba.txt), compared with **62.2 ms** for [Rust](n1/base/input.rs.txt) and **38.2 ms** for [C](n1/base/input.c.txt). These are medians over 24 fresh directories per compiler. Amu took longer at all three sizes on this workload. The [1,024-helper case](n1024/base/input.kotoba.txt) shows how build latency grows with chain length.

## Time to an executable

Each cell gives **median / p95 in milliseconds**. There are 24 measurements per cell. Smaller is faster. The one-literal edit changes the output, so accidentally running the previous executable would fail the check.

| Helpers | Input | Amu | rustc 1.95.0 | Apple Clang 17.0.0 (C) |
| ---: | --- | ---: | ---: | ---: |
| 1 | clean | 116.8 / 136.6 | 62.2 / 81.1 | 38.2 / 61.6 |
| 1 | repeat | 104.5 / 134.2 | 55.4 / 81.1 | 41.6 / 62.3 |
| 1 | edit | 108.6 / 134.1 | 55.7 / 80.7 | 43.5 / 57.6 |
| 128 | clean | 711.4 / 767.0 | 74.5 / 94.5 | 45.4 / 68.1 |
| 128 | repeat | 717.0 / 763.5 | 66.1 / 93.3 | 46.8 / 69.7 |
| 128 | edit | 713.6 / 783.0 | 65.7 / 71.4 | 47.5 / 67.9 |
| 1024 | clean | 11545.4 / 11909.2 | 165.6 / 181.5 | 79.6 / 94.4 |
| 1024 | repeat | 11564.5 / 11812.2 | 167.0 / 182.1 | 69.7 / 93.9 |
| 1024 | edit | 11578.4 / 11742.0 | 167.0 / 180.8 | 67.3 / 95.2 |

- **Clean** starts in a new directory with only the source file. OS and toolchain caches are warm.
- **Repeat** runs the same command on the unchanged file after deleting the executable.
- **Edit** replaces the first helper’s constant 3 with 4 and runs the command in the same directory. Repeat and edit both request a new executable. These are direct CLI rebuilds. We did not enable incremental flags, a compiler daemon, Cargo or a build system.

The timer wraps a fresh compiler process through exit, including launch, any linking or signing it performs, and waiting for that process. Source generation, the edits, hashing, execution and cleanup are outside the timer. We ran each tool with its own defaults for optimization, runtime, linking and checking. The tools do different work to produce an executable. This measures the wait a developer sees for these commands, with no attempt to isolate the compiler backend.

## What gets built

One source file defines a chain of 1, 128 or 1,024 integer helpers plus main. Starting from 13, each helper multiplies the previous result by 3, adds a small constant and keeps the low 16 bits. No signed operation overflows. All three programs print the final integer and a newline. The chain is deliberately synthetic. These results do not predict a multi-module application, package build, a Wasm build or the runtime of the generated code.

| Helpers | Original stdout | Edited stdout | Inputs and measurements |
| ---: | ---: | ---: | --- |
| 1 | 42 | 43 | [Files](n1/) |
| 128 | 34637 | 45048 | [Files](n128/) |
| 1,024 | 49663 | 23722 | [Files](n1024/) |

After every timed build the observer checked the native arm64 Mach-O executable header, ran the output directly and required a zero exit status, exact stdout and empty stderr. It computed the reference with BigInt modulo 65,536. All **648 included builds** passed. The [audit](audit.mts) recomputes the expected answers independently and checks source hashes, phases, tool order, counts and load thresholds. Each row includes the observed time in nanoseconds, source and executable digests, byte counts and answer. Executables are not stored. Binary hashes document individual builds and may vary with the toolchain and paths.

## Reproduce

From this directory, verify the archive and recompute [the summary](summary.json) with Node 24 or later. Run these commands on a clean checkout.

```sh
shasum -a 256 -c SHA256SUMS
node audit.mts | diff -u summary.json -
```

For new measurements use an Apple Silicon Mac, Command Line Tools with SDK 26.2, Node v26.5.0, rustc 1.95.0 for aarch64-apple-darwin and a clean Amu checkout at the revision above. Use the actual rustc binary. [Tool identities and exact arguments](meta.json) include the three Amu binaries, Rust driver, Clang, OS and Node. The harness sets SDKROOT via xcrun for every tool.

```sh
git clone https://github.com/kotoba-lang/amu.git amu
git -C amu checkout --detach 944d8a7bff2c715f9afa721737f11f0ebabe1ed9
node measure.mts ./amu "$(rustup which --toolchain 1.95.0 rustc)" ./new-trial
```

The output directory must be new. [The observer](measure.mts) writes inputs, a warm-up, host checks and raw rows per size. It invokes these three commands by absolute path from separate working directories.

```sh
amu compile input.kotoba -o result
rustc --edition=2021 input.rs -o result
clang -std=c17 input.c -o result
```

## Sampling and exclusions

One warm-up triplet per tool and size primes caches and is excluded from the summary. Each round runs clean, repeat and edit for each compiler. All six compiler orders occur four times. We report the average of sorted samples 12 and 13 for the median and sample 23 for nearest-rank p95. There is no outlier removal within a block.

We sampled aggregate non-idle CPU time over approximately 1.1 seconds immediately before and after each 24-round block. The start check waits up to 16 additional windows. Both endpoints must be at most 10% busy. Endpoint sampling cannot exclude interference during a block. The first qualifying complete block per size is used. A size rejected by the CPU check is rerun in a new directory with the same command plus `--only=1`, `--only=128` or `--only=1024`. The records include excluded blocks and warm-ups. The preliminary toolchain setup and pilot are outside this experiment.

| Helpers | Attempt | Before | After | Decision |
| ---: | ---: | ---: | ---: | --- |
| 1 | [1](n1/attempt-1/) | 3.36% | 11.38% | Excluded |
| 1 | [2](n1/attempt-2/) | 6.27% | 3.17% | Included |
| 128 | [1](n128/attempt-1/) | 5.56% | 3.73% | Included |
| 1024 | [1](n1024/attempt-1/) | 3.81% | 2.55% | Included |

## What is formally verified?

A [Lean proof](https://github.com/kotoba-lang/amu/tree/944d8a7bff2c715f9afa721737f11f0ebabe1ed9/proofs/sir-i64-add) establishes that one modeled SIR optimization can replace an addition of two i64 constants with their wrapping sum while preserving the modeled behavior. In a [separate Linux x86-64 compiler self-build](https://github.com/kotoba-lang/amu/blob/944d8a7bff2c715f9afa721737f11f0ebabe1ed9/docs/evidence/sir-i64-add-selfbuild-20261213/qualification.json), the checker verified all 338 accepted applications of this rule. The proof covers a contiguous slice in a single block. It does not establish correctness of the whole compiler or generated machine code. The macOS build timings above include no Lean invocation.
