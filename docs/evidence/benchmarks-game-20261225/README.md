# Benchmarks Game programs, 2026-12-25

Reports of `examples/benchmarks-game/check.py path/to/amu --full` (KOTOBA-121) with Amu v0.1.0-preview.2. On both systems all 12 outputs match a separate C program, and a damaged copy of each program is detected.

CPU seconds at the largest size:

| Program | Size | macOS ARM64 | Linux x86-64 |
|---|---|---|---|
| fannkuch-redux | 12 | 34.0 | 111.3 |
| n-body | 50,000,000 | 42.2 | 203.0 |
| spectral-norm | 5,500 | 5.2 | 49.9 |

| Report | `amu` SHA-256 | Machine |
|---|---|---|
| [`macos-arm64.json`](macos-arm64.json) | `dfcd5249…` | Apple Silicon Mac, 10 CPUs, shared with other work |
| [`linux-x86_64.json`](linux-x86_64.json) | `bb67058d…` | GitHub `ubuntu-24.04` runner, 4 CPUs, [run 51645879976](https://github.com/kotoba-lang/kotoba-lang/actions/runs/51645879976) |

- The authors of Kotoba made these runs. They are not results of the Benchmarks Game.
- One run per size, no warm-up, no statistics. The two machines differ, so the columns do not compare the systems.
