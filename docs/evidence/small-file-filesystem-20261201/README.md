# Development small-file filesystem comparison

2026-12-01 JST. [KOTOBA-1008](https://linear.app/kotobalabs/issue/KOTOBA-1008), run 01a2312a-be5a-7713-9b88-8cf259fe49ae, baseline repo revision cc5f89dd123ac5eee009fdab5e008f5819cba6ee.

## Native APFS baseline

MacBookPro18,4 arm64, macOS 26.4 (25E246), APFS on SSD, Git 2.50.1, Python 3.15.0. The synthetic tree has 100,000 unique, highly compressible 1 KiB files in 200 directories. The full logical corpus SHA-256 is recorded in [raw observations](apfs.json). Each read timing includes Python SHA-256. Preflight verifies all content and warms caches. Five samples per repeated action, uncontrolled OS caches and host load. Creation has one sample and includes byte generation. fsync timings overwrite the same bytes at the same paths and call POSIX fsync once per file. No power-loss claim.

| Operation | Median |
|---|---:|
| Create 100,000 files (one sample) | 8.728 s |
| Directory walk + stat all files | 322 ms |
| Read and hash all files | 6.924 s |
| Read and hash 1,000 random files | 29.1 ms |
| Git status, clean / 1,000 modified | 165 / 172 ms |
| Overwrite 1,000 files, buffered / per-file fsync | 53.0 / 76.0 ms |

The baseline captures a small-file workload at the POSIX boundary. Its full scan includes language runtime, open/read/close and hashing overhead. A faster pack reader would establish an improvement for that reader's API. Worktree tools need separate end-to-end measurements through their ordinary filesystem interface.

## Git Pack on the same APFS host

The Git Pack stores the committed original corpus. Git fsck and every measured output matched the expected content. See the [raw observations](git-pack.json).

| Operation | Median |
|---|---:|
| Pack existing Git objects (one sample) | 10.377 s |
| Read and hash all 100,000 blobs | 742 ms |
| Read and hash 1,000 random blobs | 24.5 ms |

The pack, index and reverse index total 10,979,529 bytes for the highly compressible fixture. Batch blob access was about 9.33× faster on the full scan and 1.19× faster on the random sample than POSIX open/read/hash. Git Pack timing includes a batch process and excludes precomputing path resolution. That difference, plus the different access APIs, limits interpretation as a filesystem speedup. Both routes hash returned content, and Git fsck ran once before timing.

## Reproduction

Run from this directory with fresh output paths inside the task worktree. The supplied output paths must be task-owned. The POSIX driver modifies 1,000 files in the generated tree, and the Git Pack driver reads the committed original version.

```sh
python3 posix_tree.py ../../../.agent-output/apfs-corpus --prepare --git
python3 git_pack.py ../../../.agent-output/apfs-corpus ../../../.agent-output/git-pack.git
```

The Git Pack driver validates pack integrity with Git fsck and checks the SHA-256 of every measured output. The path-to-object map is built before timing. Its pack-build timer starts from existing Git objects. Its measurements cover blob access and do not include a checkout.

## Open measurements

Awai indexed packs, Linux guest EROFS and Btrfs with a guest POSIX control, and real development commands on a representative tree. Compare single-file filesystem calls and packed batch reads with their call and durability scopes explicit.
