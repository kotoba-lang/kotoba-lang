# Kotoba security, runtime and build scorecard

**English** | [日本語](security-speed-scorecard.ja.md)

The [language problem matrix](language-problem-matrix.md) compares the mechanisms behind these scores. This scorecard records 22 ranked entries and a hypothetical Kotoba Target from the [KOTOBA-986 roadmap](https://linear.app/kotobalabs/issue/KOTOBA-986). The ratings are rubric judgments based on the design, implementation and available evidence. They do not establish a universal speed ranking or release qualification.

## Rubric

Each indicator is scored from 0 to 10. The vectors list indicators in the order below.

- **Security (40)** — S1 memory safety and undefined behavior, S2 static capabilities and effect containment, S3 type soundness and determinism, S4 execution budgets and isolation, S5 supply-chain integrity and post-quantum cryptography. Each indicator contributes up to 8 points.
- **Runtime (30)** — R1 peak native and SIMD compute, R2 text/container/allocation efficiency, R3 cold start and binary size, R4 I/O and multicore concurrency. Each indicator contributes up to 7.5 points.
- **Build (30)** — B1 cold builds, B2 scaling and incremental/cache rebuilds, B3 development loop and resident language server. Each indicator contributes up to 10 points.

The total weights the three axes 40/30/30. The three-axis geometric mean uses the axes normalized to 100. Displayed values and rank order are retained from the supplied rubric. Independent rounding can make a sum of displayed subtotals differ from the displayed total, as with Pony and Rust. The supplied geometric means are retained as reported. Equal displayed totals retain their supplied order.

## Ranked scores

Kotoba Current leads the security axis at **34.4/40 (86.0%)**. Move and F* tie at **32.4/40**. The six Tier 1 additions (Pony, SPARK, Koka, Move, Lean 4 and F*) score **67.2–70.3** overall. The hypothetical Kotoba Target stays outside the ranking.

| Rank | Language | S1–S5 | R1–R4 | B1–B3 | Security /40 | Runtime /30 | Build /30 | Total /100 | Geometric mean |
|---|---|---|---|---|---|---|---|---|---|
| 1 | Pony | 8.5, 8.5, 8, 4.5, 5 | 8, 8, 8, 9 | 6.5, 6, 5.5 | 27.6 | 24.8 | 18 | 70.3 | 69.9 |
| 2 | SPARK | 9, 5, 9.5, 6.5, 5.5 | 9, 9, 9, 7.5 | 5.5, 5.5, 5 | 28.4 | 25.9 | 16 | 70.3 | 68.9 |
| 3 | OCaml | 8, 3.5, 8.5, 3, 4.5 | 7, 6.5, 8.5, 7.5 | 9, 8.5, 8.5 | 22 | 22.1 | 26 | 70.1 | 70.6 |
| 4 | Rust | 9, 2.5, 9, 4, 5.5 | 9.5, 9.5, 9, 9.5 | 4, 5.5, 8 | 24 | 28.1 | 17.5 | 69.6 | 69 |
| 5 | Koka | 8.5, 8, 8.5, 5.5, 4 | 7.5, 8.5, 8, 5.5 | 7, 6, 6.5 | 27.6 | 22.1 | 19.5 | 69.2 | 69.2 |
| 6 | Go | 7.5, 1.5, 4, 3, 6.5 | 6.5, 7, 8, 9 | 9.5, 9, 9 | 18 | 22.9 | 27.5 | 68.4 | 68 |
| 7 | Move | 8.5, 8, 9, 9, 6 | 5.5, 6, 6, 5 | 6.5, 6, 6.5 | 32.4 | 16.9 | 19 | 68.3 | 66.1 |
| 8 | Lean 4 | 8.5, 6.5, 9.5, 7, 5.5 | 7, 7.5, 6.5, 5.5 | 4.5, 6.5, 7.5 | 29.6 | 19.9 | 18.5 | 68 | 67.1 |
| 9 | F* | 9, 7.5, 9.5, 6.5, 8 | 8.5, 8.5, 9, 5 | 2.5, 4.5, 4.5 | 32.4 | 23.2 | 11.5 | 67.2 | 62.2 |
| 10 | Kotoba Current | 8.5, 9, 9, 8, 8.5 | 7, 5, 7.5, 3 | 6, 4.5, 3.5 | 34.4 | 16.9 | 14 | 65.3 | 60.9 |
| 11 | Zig | 4, 1.5, 5, 4, 5 | 9.5, 9.5, 9.5, 8 | 7.5, 7.5, 6.5 | 15.6 | 27.4 | 21.5 | 64.5 | 63.4 |
| 12 | Unison | 8, 7, 8.5, 5, 7 | 4, 4, 3.5, 4.5 | 6.5, 7.5, 6 | 28.4 | 12 | 20 | 60.4 | 57.4 |
| 13 | Swift | 8, 2, 8, 3, 5 | 8, 7.5, 7.5, 8 | 4.5, 4.5, 6 | 20.8 | 23.2 | 15 | 59 | 58.6 |
| 14 | Java | 7.5, 2, 5, 4, 4.5 | 7.5, 6, 3, 8.5 | 6.5, 7, 8 | 18.4 | 18.8 | 21.5 | 58.7 | 59.1 |
| 15 | C | 1, 1, 1, 3, 2 | 10, 9.5, 10, 9 | 8, 6.5, 6.5 | 6.4 | 28.9 | 21 | 56.3 | 47.6 |
| 16 | TypeScript | 7, 1.5, 6, 4, 3.5 | 5, 4.5, 5, 5.5 | 6.5, 6.5, 9 | 17.6 | 15 | 22 | 54.6 | 54.4 |
| 17 | ACL2 | 8.5, 6.5, 8.5, 7.5, 4.5 | 6, 5.5, 3, 3.5 | 2.5, 5.5, 4 | 28.4 | 13.5 | 12 | 53.9 | 50.4 |
| 18 | Scala | 7.5, 3.5, 8, 3.5, 4.5 | 7, 5.5, 2.5, 8 | 3.5, 4, 6 | 21.6 | 17.2 | 13.5 | 52.4 | 51.9 |
| 19 | C++ | 2, 1, 3, 2.5, 2 | 10, 9.5, 9.5, 9 | 2.5, 3.5, 5.5 | 8.4 | 28.5 | 11.5 | 48.4 | 42.4 |
| 20 | GP 2 | 5, 5, 5.5, 2, 2 | 7, 6.5, 8, 2 | 6.5, 3.5, 2.5 | 15.6 | 17.6 | 12.5 | 45.7 | 45.7 |
| 21 | Ruby | 7, 1, 2, 2.5, 3 | 3, 2.5, 4, 3.5 | 9.5, 7, 7 | 12.4 | 9.8 | 23.5 | 45.6 | 42.9 |
| 22 | Python | 7, 1, 3, 2.5, 3 | 1.5, 2, 4.5, 3 | 9.5, 7, 7.5 | 13.2 | 8.2 | 24 | 45.5 | 41.7 |
| Target | Kotoba Target | 9.5, 9.5, 9.5, 9, 9.5 | 9, 8.5, 9.5, 8 | 9, 9.5, 8.5 | 37.6 | 26.3 | 27 | 90.9 | 90.5 |

## Phase 0–4 roadmap

| Phase | Tracking | Rubric goal | Exit evidence |
|---|---|---|---|
| 0 | [KOTOBA-987](https://linear.app/kotobalabs/issue/KOTOBA-987) | 65.3 → 68.8 | Reach 86/86 self-hosted conformance and complete K=1–2048 on a quiet host. |
| 1 | [KOTOBA-988](https://linear.app/kotobalabs/issue/KOTOBA-988) | 68.8 → 78.3 | Persistent DefCID cache and resident incremental LSP. Demonstrate unchanged rebuilds of 60+ modules under 50 ms and edit-to-diagnostic under 100 ms. |
| 2 | [KOTOBA-989](https://linear.app/kotobalabs/issue/KOTOBA-989) | 78.3 → 86.2 | Amortize text and container operations, add capability-scoped I/O and concurrency, and measure all six native benchmark domains on a quiet host. |
| 3 | [KOTOBA-990](https://linear.app/kotobalabs/issue/KOTOBA-990) | 86.2 → 87.7 | Repeat same-algorithm Embench on release Amu at or below 1.0× C execution time. Collect the Windows, Android and iOS L1 real-device evidence for the 99% target. |
| 4 | [KOTOBA-991](https://linear.app/kotobalabs/issue/KOTOBA-991) | 87.7 → 90.9 | Enable deterministic kexe fuel by default and verify OS isolation, distributed signed exchange and the Lean 4 semantics-preservation gate. |

Credit a phase after its issue records primary measurements, a reproduction kit and conformance results.
