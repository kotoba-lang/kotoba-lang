# Benchmarks Game programs, 2026-12-25

Reports of `examples/benchmarks-game/check.py … --full` (KOTOBA-121). All 12 outputs of the three programs match a separate C program, and a damaged copy of each program is detected.

| Report | Compiler | Machine |
|---|---|---|
| [`macos-arm64.json`](macos-arm64.json) | Amu v0.1.0-preview.1, `amu` SHA-256 `6b676f15…` | macOS ARM64, 10 CPUs |

Command:

```sh
python3 examples/benchmarks-game/check.py path/to/amu --full --report macos-arm64.json
```

- The authors of Kotoba made this run. It is not a result of the Benchmarks Game.
- The Mac was shared with other work, so elapsed times are higher than on an idle machine. One run per size, no warm-up, no statistics.
- The first run of each program includes macOS checking a new executable (about 0.4 s).
- Linux x86-64 runs on a clean GitHub runner in the [`Benchmarks Game programs`](../../../.github/workflows/benchmarks-game.yml) workflow, which keeps its report as an artifact.
