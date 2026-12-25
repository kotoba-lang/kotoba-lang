# Reproduce the measurements

One command downloads the released Amu, builds the three programs, checks their output, measures them and writes one archive with everything in it:

```sh
python3 examples/benchmarks-game/reproduce.py
```

| | |
|---|---|
| System | Linux x86-64 (glibc not needed) or macOS ARM64 |
| Needs | Python 3.9 or later. Nothing to install with pip, and no C compiler, Java or Node |
| Download | 2 MB, once |
| Time | About 35 minutes on Linux with the defaults (every upstream size, 5 runs). `--quick` takes less than a minute |
| Result | `kotoba-benchmarks-game-result/kotoba-benchmarks-game-<system>-timing.tar.gz` |

To check that the kit works on your machine without measuring anything, use `--smoke`. It takes seconds and runs on a busy host too.

## What it does

1. Checks its own files, then the downloaded release, against the SHA-256 values in [`kit.json`](kit.json).
2. Checks the host. Timing needs a load average of 1.0 or less, the `performance` CPU governor on Linux, and a container that may use at least one CPU. If a condition is not met, it stops and says what to change.
3. Starts itself again without a network. Building and running happen there, with an empty `PATH`, so Amu and the programs cannot start another tool by name.
4. Checks each program at the size with a known output. A wrong result stops the kit before anything is measured.
5. Measures. Each round runs every program and size once, in a rotating order. Every run's output is checked.
6. Writes the archive and checks it.

## Without a network

```sh
python3 examples/benchmarks-game/reproduce.py --fetch-only --cache kit-cache   # once, with a network
python3 examples/benchmarks-game/reproduce.py --offline --cache kit-cache      # from then on
```

## Check someone else's archive

```sh
python3 examples/benchmarks-game/reproduce.py --verify archive.tar.gz
```

This runs nothing from the archive. It compares the hashes, the compiler, the sources, each run's output, the number of runs, the medians and the host conditions. It cannot show that the times are true: whoever made the archive could have written them. For that, someone has to run it again.

[`example-bundle.tar.gz`](example-bundle.tar.gz) shows the format. It comes from a `--smoke` run, so its times mean nothing.

The archive holds the CPU model, system version, load and number of CPUs. It holds no host name, user name or path.

## Troubleshooting

| Message | What to do |
|---|---|
| `The load average is …` | Stop other work, wait a minute, start again |
| `The CPU governor is …` | `sudo cpupower frequency-set -g performance`. Many virtual machines have no governor, which is accepted |
| `The network cannot be cut off …` | On Ubuntu 24.04: `sudo sysctl -w kernel.apparmor_restrict_unprivileged_userns=0`. In a container: fetch first, then start it with `--network none`. `--allow-network` continues anyway, but `--verify` then refuses the archive |
| `Download failed` | Download the named file by hand into the cache folder and use `--offline` |
| `… has sha256 …, expected …` | The download is damaged or is another file. Delete it and fetch again |
| `This system is …` | There is no Amu release for it |
| `… gives a wrong result` | That is a defect. Please open an issue with the message |

Exit codes: 0 done, 1 wrong result or wrong hash, 2 something is missing, 3 the host is not fit for timing.

## What it contains

| Part | Licence | Origin |
|---|---|---|
| Amu v0.1.0-preview.2 | Apache-2.0 | [Release](https://github.com/kotoba-lang/amu/releases/tag/v0.1.0-preview.2), commit `3cf32059`. It is not signed; the SHA-256 is the only check |
| The programs and this kit | Apache-2.0 | This repository |
| Expected outputs | Apache-2.0 | A separate C program for each task, compiled once by us. The kit does not need them or a C compiler |
| Python, `unshare` or `sandbox-exec` | their own | Your system. They are not part of what is measured |

## Limits

- These are three small programs. They are not the Embench measurement, and they do not rank languages.
- The kit does not measure C. It gives Kotoba's times on your host and nothing to compare them with.
- An archive made by us is an author's run. An independent run is tracked separately.
