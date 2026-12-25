# Benchmarks Game programs in Kotoba

Three tasks of the [Computer Language Benchmarks Game](https://benchmarksgame-team.pages.debian.net/benchmarksgame/), written in Kotoba and built with Amu:

| Program | Exercises | Check size | Upstream sizes |
|---|---|---|---|
| [fannkuch-redux](fannkuch-redux/fannkuch_redux.kotoba) | Integers, small array | 7 | 10, 11, 12 |
| [n-body](n-body/n_body.kotoba) | Floating point | 1,000 | 500,000, 5,000,000, 50,000,000 |
| [spectral-norm](spectral-norm/spectral_norm.kotoba) | Floating point, nested loops | 100 | 500, 3,000, 5,500 |

Each program follows the algorithm of its task, uses one thread and takes the size as its only argument. No result is stored in a program.

## Build and run

Requirements: Linux x86-64 or macOS ARM64, Python 3.9 or later, and the [Amu v0.1.0-preview.2](https://github.com/kotoba-lang/amu/releases/tag/v0.1.0-preview.2) archive for your system. Check the archive against the release's `SHA256SUMS`.

One program on macOS:

```sh
amu compile examples/benchmarks-game/n-body/n_body.kotoba --runtime-profile amu-command -o n-body
./n-body 1000
```

On Linux:

```sh
amu compile examples/benchmarks-game/n-body/n_body.kotoba -o n-body
KEXE_COMMAND=1 KEXE_FUEL=off ./n-body 1000
```

`KEXE_COMMAND=1` stops the program from also printing the value `main` returns. `KEXE_FUEL=off` removes the step limit.

Expected output: `-0.169075164` and `-0.169087605`.

All three, compared with the stored outputs:

```sh
python3 examples/benchmarks-game/check.py path/to/amu                       # check sizes, seconds
python3 examples/benchmarks-game/check.py path/to/amu --full --report r.json  # upstream sizes, minutes
```

To measure with one command and get an archive that others can check, see [REPRODUCE.md](REPRODUCE.md).

The report holds the hash of the compiler, sources and programs, the host, and for each run the output, elapsed time, CPU time and peak memory. The check also compiles a copy of each program with one damaged line, which must give another output.

`programs.json` holds the expected outputs. They come from a separate C program per task. A [workflow](../../.github/workflows/benchmarks-game.yml) runs the full check on a clean Linux runner and keeps the report as an artifact. Dated reports are in [`docs/evidence/benchmarks-game-20261225`](../../docs/evidence/benchmarks-game-20261225/README.md).

## Limits

- The runs here are made by the authors of Kotoba. They are not a result of the Benchmarks Game.
- The programs show correct output and a repeatable build. They say nothing about applications, inference, energy use or the speed of the language in general.
- Numbers are kept as bit patterns in integer vectors, and one thread is used. n-body is much slower than C.
- Nine decimals are printed by rounding `x * 1e9` once. A value extremely close to a tie could differ from C's `printf` in the last digit. It does not at any size here.

## For the maintainers of the Benchmarks Game

Nothing has been sent. The project's [CONTRIBUTING.md](https://salsa.debian.org/benchmarksgame-team/benchmarksgame/-/raw/master/CONTRIBUTING.md) said on 2026-11-01 that new language implementations are unlikely to be added. The owner of Kotoba decides whether to write. If so, this is what to send:

> Kotoba is a Lisp that compiles ahead of time to a native program. We have three programs, fannkuch-redux, n-body and spectral-norm, that give the expected output at your sizes on Linux x86-64. Source, compiler archive with checksum, build command and run log: (link to this directory and to the report at a fixed commit). The compiler is an unsigned preview. Would you consider measuring them, or is the list of languages closed?
