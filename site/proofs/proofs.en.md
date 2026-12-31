---
slug: /proofs/
title: Formal proofs and checks in Amu
description: Which compiler rules are proved in Lean 4.21.0, how code and proofs are kept in step, which models are hand-written, and what is not proved.
date: 2027-01-01
---

Some rules of the Amu compiler are proved with Lean 4.21.0 across **6 packages and 156 theorems** (0 `sorry`, 0 custom `axiom` declarations). **For the rules in the first table, one script writes the compiler code and translates that finished code into the Lean definitions, and CI fails when they differ.** The theorems about those definitions are written by hand. The 4 packages in the second table are about models written by hand.

**The compiler as a whole and the generated machine code are not proved.**

Most of the single-source rules are used only for macOS (ARM64). The rule for the sum of two constants is used for every target.

## Check them yourself

From the root of [kotoba-lang/amu](https://github.com/kotoba-lang/amu/tree/c65bee190e4af372a732443feb8e90b217c4962c/proofs), with Python 3 (a second or less):

```sh
python3 proofs/generate_rules.py --check
```

It prints `RULES_IN_STEP` when the compiler code and the Lean definitions match `proofs/constant-folding/rules.json`.

To run the mutation suite (99 checks; 55 without Lean, 44 with Lean 4.21.0):

```sh
python3 proofs/test_generate_rules.py --lean lean
```

To check the Lean proofs themselves, install Lean 4.21.0 (`leanprover/lean4:v4.21.0`):

```sh
(cd proofs/constant-folding && lake build && lean -DwarningAsError=true ConstantFolding.lean)
(cd proofs/sir-i64-add && lake build && lean -DwarningAsError=true Fold.lean)
(cd proofs/sir-x86-peephole && lake build && lean -DwarningAsError=true SirX86Peephole.lean)
(cd proofs/sir-fuel-vcache && lake build && lean -DwarningAsError=true SirFuelVcache.lean)
(cd proofs/sir-inline-copy && lake build && lean -DwarningAsError=true SirInlineCopy.lean)
(cd proofs/sir-a64-mov-imm && lake build && lean -DwarningAsError=true SirA64MovImm.lean)
```

On macOS with `elan`, pass `$(cd proofs/constant-folding && elan which lean)` as `--lean` when running `test_generate_rules.py` from the repository root.

## Summary by package

| Package | Theorems | Link to compiler code | CI checks code matches Lean |
| :--- | ---: | :--- | :--- |
| [`constant-folding`](https://github.com/kotoba-lang/amu/tree/c65bee190e4af372a732443feb8e90b217c4962c/proofs/constant-folding) | 74 | Generated from `rules.json` (22 blocks in `seed/41-a64gen.kotoba` and `seed/70-x86_64-linux.kotoba`) | Yes |
| [`sir-i64-add`](https://github.com/kotoba-lang/amu/tree/c65bee190e4af372a732443feb8e90b217c4962c/proofs/sir-i64-add) | 12 | Generated from `rules.json` (1 block in `seed/30-lower.kotoba`) | Yes |
| [`sir-x86-peephole`](https://github.com/kotoba-lang/amu/tree/c65bee190e4af372a732443feb8e90b217c4962c/proofs/sir-x86-peephole) | 43 | Hand-written model read at `266233549` | No |
| [`sir-fuel-vcache`](https://github.com/kotoba-lang/amu/tree/c65bee190e4af372a732443feb8e90b217c4962c/proofs/sir-fuel-vcache) | 12 | Hand-written model read at `266233549` | No |
| [`sir-inline-copy`](https://github.com/kotoba-lang/amu/tree/c65bee190e4af372a732443feb8e90b217c4962c/proofs/sir-inline-copy) | 8 | Hand-written model read at `266233549` | No |
| [`sir-a64-mov-imm`](https://github.com/kotoba-lang/amu/tree/c65bee190e4af372a732443feb8e90b217c4962c/proofs/sir-a64-mov-imm) | 7 | Hand-written model read at `266233549` (uses `bv_decide`, axiom `Lean.ofReduceBool`) | No |

Total: **156 theorems** across **6 packages**, **0 `sorry`**, **0 custom `axiom` declarations**.

## Rules generated from one source

`proofs/constant-folding/rules.json` specifies **23 generated compiler blocks** and **47 entries** in [`coverage.edn`](https://github.com/kotoba-lang/amu/blob/c65bee190e4af372a732443feb8e90b217c4962c/proofs/constant-folding/coverage.edn), grouped into the 12 rows below. All values are 64-bit. "Stop" means division by zero or dividing the smallest signed 64-bit number by `-1`.

| Rule | Compiler code | Used for | Not covered |
| :--- | :--- | :--- | :--- |
| Sum of two constants replaced by its value; live results, fuel, and stops stay the same | `seed/30-lower.kotoba`, `lw-sfa-*` | Every target: macOS, Linux x86-64, Linux ARM64, `wasm32`, `wasm32-browser`, `wasm32-wasi`, `js-browser` | Search for unused values; the rewrite loop |
| `+`, `-`, `*`, and, or, xor, and shifts of two constants (shift count uses low 6 bits) | `seed/41-a64gen.kotoba`, `gn-fold` | macOS | Finding the constants |
| `quot` of two constants, never when it must stop | `seed/41-a64gen.kotoba`, `gn-foldable`, `gn-fold` | macOS | Finding the constants |
| Same binary operations without `quot` | `seed/70-x86_64-linux.kotoba`, `xg-bin-opt` | Linux x86-64 | Finding the constants; callers passing only integer ops |
| Comparisons of two constants replaced by `1` or `0` | `seed/41-a64gen.kotoba`, `t2-foldk`, `gn-cmp-fold` | macOS | Finding the constants |
| `not` and `bit-not` of a constant | `seed/41-a64gen.kotoba`, `t2-foldk`, `gn-op-un` | macOS | Finding the constant |
| `x+0`, `0+x`, `x-0`, `x*1`, `1*x`, `quot x 1`, or/xor with `0`, and with `-1`, shifts by multiples of 64 | `seed/41-a64gen.kotoba`, `t2-bin-identity` | macOS | Finding the constant; replacing uses of the result |
| Operands of `+`, `*`, and, or, xor may change places | `seed/41-a64gen.kotoba`, `t2-comm?` | macOS | Swap code; older ARM64 writer (`gn-bin-emit`) has its own list |
| Power-of-two test returning `p` implies `2^p` for `p` in `1..62` | `seed/41-a64gen.kotoba`, `gn-tz`, `gn-pow2` | macOS | Completeness (a miss costs speed, not correctness); other uses such as division |
| `x + k` and `x - k` with small `k`; shift by a constant | `seed/41-a64gen.kotoba`, `gn-imm-kind`, `gn-bin-imm`, `t2-e-bin` | macOS | Instruction bit encodings; register choice |
| `x * 2^p` as a shift; `x * (2^p + 1)` as add with shifted operand | `seed/41-a64gen.kotoba`, `gn-imm-kind`, `gn-bin-imm`, `t2-e-bin` | macOS | Instruction bit encodings; register choice |
| `y + x * 2^p` and `y + (x << k)` in one shifted-operand instruction | `seed/41-a64gen.kotoba`, `t2-prod-kind`, `t2-e-fused` | macOS | Single-use check for the product; emitted instruction bits |

Merged in [`kotoba-lang/amu#2033`](https://github.com/kotoba-lang/amu/pull/2033) (`ed253c46a47c3dd9d2a39b041954a850e56b097`).

## Models written by hand

Lean verifies that each theorem holds of its model. CI does **not** check that these models still match the compiler source; they were compared by reading at commit [`266233549`](https://github.com/kotoba-lang/amu/tree/2662335496d91cae3b477aa72bcba157e86dd800/proofs).

| Proof | Proves | Compiler code read at `266233549` | Limits |
| :--- | :--- | :--- | :--- |
| [`sir-a64-mov-imm`](https://github.com/kotoba-lang/amu/tree/c65bee190e4af372a732443feb8e90b217c4962c/proofs/sir-a64-mov-imm) | On ARM64, the 1 to 4 instructions that load a 64-bit constant leave that constant in the register | [`gn-hw` to `gn-mov-imm`](https://github.com/kotoba-lang/amu/blob/2662335496d91cae3b477aa72bcba157e86dd800/seed/41-a64gen.kotoba#L187-L207) | Uses `bv_decide`, so it trusts Lean's compiler (`Lean.ofReduceBool`). Model match checked by reading only |
| [`sir-x86-peephole`](https://github.com/kotoba-lang/amu/tree/c65bee190e4af372a732443feb8e90b217c4962c/proofs/sir-x86-peephole) | On x86-64, shorter bounds checks, direct compare-and-branch, and shorter constant loads match the long forms | [`xg-mov-imm`](https://github.com/kotoba-lang/amu/blob/2662335496d91cae3b477aa72bcba157e86dd800/seed/70-x86_64-linux.kotoba#L437), [`xg-rt-vec-bounds`](https://github.com/kotoba-lang/amu/blob/2662335496d91cae3b477aa72bcba157e86dd800/seed/70-x86_64-linux.kotoba#L887), [`xg-emit-cmp-br`](https://github.com/kotoba-lang/amu/blob/2662335496d91cae3b477aa72bcba157e86dd800/seed/70-x86_64-linux.kotoba#L1506) | Swapped operands, `not` before a branch, and jump threading are not covered |
| [`sir-fuel-vcache`](https://github.com/kotoba-lang/amu/tree/c65bee190e4af372a732443feb8e90b217c4962c/proofs/sir-fuel-vcache) | One fuel check of `n` equals `n` checks of `1`; fuel in a register equals fuel in memory; cached vector read equals uncached read | [`xg-emit-fuel`](https://github.com/kotoba-lang/amu/blob/2662335496d91cae3b477aa72bcba157e86dd800/seed/70-x86_64-linux.kotoba#L783), [`xg-fn-opt`](https://github.com/kotoba-lang/amu/blob/2662335496d91cae3b477aa72bcba157e86dd800/seed/70-x86_64-linux.kotoba#L835), [`xr-scratch`](https://github.com/kotoba-lang/amu/blob/2662335496d91cae3b477aa72bcba157e86dd800/seed/71-x86_64-runtime.kotoba#L22) | Order of fuel updates and other effects is not covered |
| [`sir-inline-copy`](https://github.com/kotoba-lang/amu/tree/c65bee190e4af372a732443feb8e90b217c4962c/proofs/sir-inline-copy) | Renumbered inlined variables do not collide; moving `rax` to `r10` preserves values; copying 4 words equals copying 1 at a time | [`xg-ra-init`](https://github.com/kotoba-lang/amu/blob/2662335496d91cae3b477aa72bcba157e86dd800/seed/70-x86_64-linux.kotoba#L558), [`xg-code-run`](https://github.com/kotoba-lang/amu/blob/2662335496d91cae3b477aa72bcba157e86dd800/seed/70-x86_64-linux.kotoba#L1642) | In-place vector update, conditional moves, and direct register updates are not covered |

## Capability last check (compile-time check, not yet a Lean proof)

Every build checks the finished SIR against the program's declared capability list before emitting an artifact:

- `lw-last-check` ([`seed/30-lower.kotoba`](https://github.com/kotoba-lang/amu/blob/c65bee190e4af372a732443feb8e90b217c4962c/seed/30-lower.kotoba)) checks every `OP-CAP` instruction in each module and rejects `RT-CAP-CALL` / `RT-TYPED-CAP-CALL` inside `OP-RT`. `perform :clock/now` now emits `OP-CAP` with `CK-I64`, so its wire number is part of the instruction.
- `pj-last-check` ([`seed/60-proj.kotoba`](https://github.com/kotoba-lang/amu/blob/c65bee190e4af372a732443feb8e90b217c4962c/seed/60-proj.kotoba)) checks every linked module (including cached `KSEEDO1` objects) against the program's printed list and limit.
- Any mismatch aborts the build with `E2189` ("This is a fault in amu, not in your program") and leaves no output file.
- [`fuzz/differential/last_check.py`](https://github.com/kotoba-lang/amu/blob/c65bee190e4af372a732443feb8e90b217c4962c/fuzz/differential/last_check.py) runs in CI (`differential` workflow, `fixed-seeds (macos-code)`) against 10 intentionally broken compilers (71 checks).

**Scope boundary:** this is a compile-time check plus mutation testing, **not** yet tied to a Lean theorem. It inspects SIR before machine-code generation, so mistakes introduced after SIR lowering are outside its scope. Merged in [kotoba-lang/amu#2062](https://github.com/kotoba-lang/amu/pull/2062) (`c65bee190e4af372a732443feb8e90b217c4962c`).

## Folding that is not proved

These hand-written optimizations also fold or simplify constants and have tests only (no Lean theorem):

- `seed/41-a64gen.kotoba`: `sm-fold`, `sm-cc-true?`, `gn-call-sign`, `gn-call-range`, `gn-op-brz`, `t2-u-constbrz?`, `gn-cmp-emit-i`, `t2-e-cmpflags`, `t2-aff`, `t2-step-of`, `t2-tr-node`, `t2-tr-eval`, `t2-sel-identity`, `t2-ra-val` (the algebraic equations `sub_as_add`, `add_together`, and `scale_sum` are proved, but not that `t2-ra-val` follows them), `t2-ra-not`, `t2-ra-brz`, kinds 3 and 5 of `gn-imm-kind` / `t2-e-bin`, and dead-operation removal (`t2-dce`, `t2-e-bin`).
- `seed/70-x86_64-linux.kotoba`: `xg-bin-opt` below the generated block (single constant operand: shift by multiple of 64, small immediate, add/sub 1, `and` with `0xffffffff`).
- Floating-point operations are not covered. On macOS, `float_never_folded` proves that the two-constant rule leaves floating-point operations alone.

## Removed proofs

Six earlier proofs were removed in December 2026 ([`kotoba-lang/amu#2017`](https://github.com/kotoba-lang/amu/pull/2017), `f335675e597e64dad9e1ab5f88af8cf8b7d5627e`, and [`#2033`](https://github.com/kotoba-lang/amu/pull/2033), `ed253c46a47c3dd9d2a39b041954a850e56b097`):

- `sir-i64-mul`, `sir-i64-sub`, `sir-shift-bitwise`, and `sir-const-fold` modeled rules written only for the proof; the generated `constant-folding` rules replace them.
- `sir-dce-cfg` and `sir-regalloc-liveness` modeled a dead-code remover and register allocator written for the proof, not the ones in the compiler (`t2-dce`, `xg-ra-init`).
- Empty theorems whose conclusion repeated an assumption or equated identical expressions were deleted from `sir-fuel-vcache`, `sir-inline-copy`, and `sir-regalloc-liveness`.

## What you have to trust

- [`proofs/generate_rules.py`](https://github.com/kotoba-lang/amu/blob/c65bee190e4af372a732443feb8e90b217c4962c/proofs/generate_rules.py). It writes each rule as compiler code and translates that code into Lean, so a wrong rule reaches the theorems. What remains assumed is the operator table `OPERATORS` and how `FRAMES` and `l_rules` wrap a partial function block (`--check` compares adjacent lines, not the whole function).
- That `t2-src` and the register field read directly by `t2-e-bin` return operand `x`; the script checks only that the text matches.
- The reference semantics and ARM64 instruction effects written by hand in the Lean files.
- Lean 4.21.0 and the host compiler that runs it.

## Audit and mutation evidence

- Full proof index and limits: [`proofs/README.md`](https://github.com/kotoba-lang/amu/blob/c65bee190e4af372a732443feb8e90b217c4962c/proofs/README.md)
- Rule source and coverage table: [`rules.json`](https://github.com/kotoba-lang/amu/blob/c65bee190e4af372a732443feb8e90b217c4962c/proofs/constant-folding/rules.json) and [`coverage.edn`](https://github.com/kotoba-lang/amu/blob/c65bee190e4af372a732443feb8e90b217c4962c/proofs/constant-folding/coverage.edn)
- Mutation and differential record: [`docs/evidence/constant-folding-rules-20261225/README.md`](https://github.com/kotoba-lang/amu/blob/c65bee190e4af372a732443feb8e90b217c4962c/docs/evidence/constant-folding-rules-20261225/README.md) (99/99 mutations as expected; 76 broken compilers: 68 caught with T2 on, 6 caught with T2 off, 2 unreachable in tested programs; 0 wrong results across 1,000 Linux x86-64, 1,000 ARM64 T2-off, and 2,500 ARM64 T2-on random programs after the `5f8a80d9e` fix).
- Earlier honesty audit: [`kotoba-lang/amu#2017`](https://github.com/kotoba-lang/amu/pull/2017) (`f335675e597e64dad9e1ab5f88af8cf8b7d5627e`).
- Related: [Amu compiler course](/docs/amu/) · [Install Amu](/install/) · [Try in browser](/play/)
