# Development small-file filesystem comparison

2026-12-01 JST. [KOTOBA-1008](https://linear.app/kotobalabs/issue/KOTOBA-1008), run 01a2312a-be5a-7713-9b88-8cf259fe49ae, baseline repo revision cc5f89dd123ac5eee009fdab5e008f5819cba6ee.

Follow-up: [Awai raw R1 image measurements, IPLD metadata indexes, and the Kotoba POSIX mount boundary](../raw-ipld-metadata-20261201/README.md).

## 10,000-file APFS and exFAT on macOS

The main comparison uses 10,000 unique 1 KiB files in 20 directories. One 1.5 GiB sparse image per filesystem, both hosted by the same Mac and using 4 KiB allocation units. The corpus SHA-256 matches between volumes. exFAT ran first and APFS second. Initial creation and initial Make each have one sample, and other entries are the median of five warm observations. The tools are POSIX Python, Git, ripgrep and GNU Make. Build outputs were on native APFS for both inputs. The Make targets concatenate their 500-file input package and verify the resulting bytes.

| Operation | APFS image | exFAT image |
|---|---:|---:|
| Create 10,000 files | 6.424 s | 12.790 s |
| Walk and stat all entries | 49.3 ms | 124.9 ms |
| Read and hash all 10,000 | 537.6 ms | 266.6 ms |
| Read and hash 1,000 random files | 47.0 ms | 26.8 ms |
| Overwrite 1,000 files, buffered | 770.2 ms | 546.8 ms |
| Overwrite 1,000 files, per-file fsync | 2.523 s | 1.198 s |
| Git status, clean / changed | 41.4 / 64.9 ms | 38.8 / 97.7 ms |
| ripgrep, list 10,000 matching files | 315.8 ms | 435.8 ms |
| Make, initial / unchanged / after one edit | 2.970 / 2.995 / 2.477 s | 2.761 / 2.185 / 3.912 s |
| AppleDouble entries under the tree | 0 | 10,020 |
| Allocated host bytes, complete sparse image | 143,659,008 B | 225,447,936 B |

In this image-backed round APFS needed about half the time to create the tree and 39% as much time to enumerate and stat it. exFAT needed about half the time for full reads and per-file fsync, while APFS finished the edit-and-Make case sooner. The two volumes ran in fixed order on a shared host. Image-layer caching and I/O scheduling are part of the measured results. Native APFS is a separate control. These data give no physical USB or cross-machine ranking. See [raw samples](macos-images-10k.json).

Reproduce using the image harness with a fresh output directory: `bash macos_images.sh posix_tree.py NEW_OUTPUT 10000`.

## 10,000-file native APFS, Git Pack and Awai Pack

Same Mac and corpus without a disk image. The native APFS development runs use the same driver as the image tests. Pack clients read original committed corpus bytes. All timed Pack outputs are verified by SHA-256. A batch uses one precomputed contiguous range per affected Awai Pack and restores the original requested order before hashing. See [raw samples](native-and-pack-10k.json).

| Operation | Native APFS | Git Pack | Awai Otehon Pack |
|---|---:|---:|---:|
| Create tree / pack existing Git objects / create 20 stores and Packs | 1.038 s | 28.7 ms | 15.590 s |
| Read and hash all 10,000 | 323.7 ms | 122.5 ms | 139.8 ms |
| Read and hash 1,000 random files, one request per object | 21.9 ms | 19.7 ms | 506.0 ms |
| Read the same 1,000, one verified span per Awai Pack | — | — | 74.3 ms |
| Overwrite 1,000 files, buffered / per-file fsync | 95.3 / 142.0 ms | — | — |
| Replace the 20 Packs touched by 1,000 edits | — | — | 19.829 s |
| Recover 20 stores with full Pack verification | — | — | 7.483 s |
| Walk + stat, clean Git status, changed Git status | 32.4 / 26.2 / 62.4 ms | — | — |
| Make, initial / unchanged / after one edit | 2.658 / 2.065 / 2.136 s | — | — |

Git Pack and Awai Pack were about 2.6× and 2.3× faster than this native APFS full read respectively. Awai range coalescing reduced the random sample from 506 to 74 ms (6.8×) and still took 3.4× the native APFS random read time. Its durable Pack replacements rewrote 10,240,000 payload bytes for 1,000 logical 1 KiB files, a ratio of 10:1 before formats and transaction metadata. The Pack workload uses independently verified snapshots of packed payloads. Ordinary Git checkout, language servers and editors still require a namespace and an interface that aggregates requests to get these benefits.

## 10,000-file ext4, Btrfs and EROFS in Linux

Same Ubuntu 24.04 arm64 Lima/VZ guest (2 vCPU, 2 GiB), Linux 6.8.0-147. Each filesystem was backed by a separate loop image in the guest. The 10,000-file corpus and readback digests match the macOS experiment. ext4 and Btrfs use default mkfs profiles and noatime. EROFS is LZ4 with compressed tail packing. Make output goes to the guest root filesystem in all cases. These are within-guest comparisons, and the Mac results use different I/O and software stacks. See [raw samples and mount options](linux-10k.json).

| Operation | ext4 | Btrfs | EROFS |
|---|---:|---:|---:|
| Walk and stat | 23.4 ms | 22.5 ms | 19.2 ms |
| Read and hash all 10,000 | 106.3 ms | 108.8 ms | 102.0 ms |
| Read and hash 1,000 random | 11.0 ms | 11.9 ms | 10.9 ms |
| Overwrite 1,000, buffered / per-file fsync | 12.5 / 936.0 ms | 37.7 / 1,081.7 ms | read-only |
| ripgrep, list 10,000 matching files | 45.3 ms | 38.4 ms | 39.9 ms |
| Make, initial / unchanged | 3.841 / 3.590 s | 3.688 / 3.619 s | 3.508 / 3.355 s |
| Edit and Make | 3.679 s | 3.642 s | read-only |

The three warm full-read times are within 7 ms of each other. On this compressible fixture EROFS produced a 1,875,968-byte image from 10,240,000 bytes of file payload. That image is suitable as a comparison for read-only dependency trees. ext4 and Btrfs retained ordinary writable paths, and this one round saw faster buffered writes on ext4.

Reproduce inside a dedicated Linux guest with btrfs-progs, erofs-utils, Python, GNU Make, Git and ripgrep installed: `bash linux_guest.sh posix_tree.py NEW_OUTPUT 10000`. The script creates and mounts task-owned images and needs sudo for loop mounts.

## Supplemental 100,000-file native APFS baseline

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

## Hosted WNFS private namespace check

Pinned [awai-fs c9a29ce](https://github.com/network-awai/awai-fs/tree/c9a29ce12597a3388aa4190ecd019ca31206c113), Node 26.0.0 and nbb 1.4.208. The driver uses the first 1,000 paths, the existing private tree writer and a directory-backed block store. One seal took 47.392 s and wrote 2,167 blocks. Opening the lazy forest took 2.639 ms. Resolving every path afresh, streaming the inline contents and hashing them took 156.132 s, with a matching corpus digest. The 1,001-path negative control produced no blocks, and a separate 10,000-path probe failed with the same tree-bound before storage. These are hosted private-namespace results, separate from packed payload I/O. See [raw observations](wnfs-small.json).

Upstream Rust WNFS provides file byte-range reads in both [its public API](https://docs.rs/wnfs/0.3.0/wnfs/public/struct.PublicFile.html#method.read_at) and [private file code](https://github.com/wnfs-wg/rs-wnfs/blob/855b771fd2dc0deb376fa5eba21c13a71cbaa72c/wnfs/src/private/file.rs#L551). The pinned Awai private [stream-file implementation](https://github.com/network-awai/awai-fs/blob/c9a29ce12597a3388aa4190ecd019ca31206c113/src/awai/wnfs/private_node.cljc#L127) consumes every external shard from the start. The current private-tree writer admits 1,000 paths per call, while its lazy forest reader is path-local. The latter can open larger forests subject to their separate construction and format limits.

To reproduce, stage the pinned awai-fs source in a fresh task-owned scratch directory, install its lockfile with npm ci --ignore-scripts, and run the included wnfs_small.cljs through that checkout's nbb with classpath src:bench. Pass a fresh store directory and 1000.

## Interpretation for a development workspace

- **Filesystem metadata and application payload are separate costs.** APFS created and enumerated the image-backed tree faster than exFAT. exFAT produced 10,020 AppleDouble files on this Mac. Its payload read and per-file fsync were faster within the image round. Native APFS fsync was much faster than either image. This supports measuring the actual stack before choosing a format.
- **Pack locality helps bulk reads.** Git and Awai both improved the native APFS full scan in this workload. Coalescing verified Awai ranges made random reads faster within Awai, and higher per-request verification cost still matters for small edits and reads. A Pack-backed POSIX view must address path lookup, directory enumeration, invalidation, and request aggregation.
- **Writable trees need a small-write strategy.** Treat immutable dependency and cache snapshots as a Pack candidate. A writable overlay or append-only delta, indexed separately and compacted later, is the design to test for source editing. The existing full Pack replacement measured here rewrites untouched contents and pays per-Pack publication costs. Comparable crash durability needs its own test.
- **Raw and native Kotoba boundaries.** The raw R1 format is an unencrypted test-class object container with a 16,384-object limit and whole-checkpoint capacity constraints. [R2 acceptance](https://github.com/network-awai/network-awai-apex/blob/main/docs/awai-disk-format-r2-acceptance.md) is a draft with an R1-based harness, and [Kotoba FS and Disk Format specification](https://linear.app/kotobalabs/issue/KOTOBA-993) is in progress. This run did not benchmark a native Kotoba mount, raw devices, cold-cache runs, actual project compiler builds or exFAT on another OS. The Make workload is a verified synthetic dependency graph.

## Awai Otehon Pack on native APFS

Babashka 1.12.218, [awai-os source dde9d91](https://github.com/network-awai/awai-os/tree/dde9d91fce93501d9e157409e21038091a3ae2dd/nixos/otehon/storage), including its checked-in Awai codec. This hosted test uses the product Pack API, with a benchmark-defined mapping of 500 files to each logical Pack and 200 independent stores. Both full and random read outputs match the generated corpus, and the full corpus digest is identical to APFS. The timed read uses recovered handles and verifies touched leaf hashes on every request. See [raw observations](awai-otehon.json).

| Operation | Median or single observation |
|---|---:|
| Create 200 bounded stores and put 200 Packs | 133.834 s |
| Recover and verify 200 stores | 67.811 s |
| Read and hash all 100,000 files, one range per Pack | 1.218 s |
| Read and hash 1,000 random files, one range per file | 447 ms |
| Publish and replace the 196 Packs affected by 1,000 edits | 199.086 s |

The warm sequential read is about 5.7× faster than the native APFS POSIX loop. The random read is about 15.4× slower. The driver requests 1 KiB at a time, with full verification of the touched 64 KiB leaf or shorter final leaf. Batching in Pack order or caching verified leaves within a stable snapshot would change this workload. Those variants need their own measurements. For writing, this API replaced 100,352,000 payload bytes in 196 independent transactions. This is 98× the size of 1,000 logical 1 KiB files, before CAR and transaction overhead. The APFS sample used in-place overwrites, so the timing does not isolate commit cost. These data describe the current bounded hosted API and layout, with no native Kotoba, raw device, WNFS namespace, POSIX bridge or power-loss claim.

To reproduce, pin the awai-os revision above, set the classpath to its storage `src`, `vendor/apex/src`, and `vendor/apex-car/src` directories, and run `bb --classpath "$classpath" awai_otehon.clj NEW_STORE 100000 5 SAMPLE_FILE`. Use one line per index from Python `random.Random(1008).sample(range(100000), 1000)`. The store argument must be a fresh task-owned directory.

## macOS image filesystem semantics

Both scratch volumes use 4 KiB allocation units on the same Mac, with the default case-insensitive APFS profile. In a 12-file smoke, exFAT had 13 AppleDouble entries for 12 files and one directory. APFS had zero. The driver includes them in the filesystem enumeration cost and excludes them from the Git input. The same macOS exFAT driver resolved a local symlink and performed replacement successfully, but returned mode 0700 for a requested mode 0600 and rounded the chosen mtime down by 3,456,789 ns. APFS returned mode 0600 and the exact mtime. Interoperability of the symlink or permissions on another OS is unmeasured. See [probe output](macos-features.json), the [Microsoft exFAT specification](https://learn.microsoft.com/en-us/windows/win32/fileio/exfat-specification), and the [Apple File System Reference](https://developer.apple.com/support/downloads/Apple-File-System-Reference.pdf).

## 10,000-file read-only subset

The 100,000-file exFAT preparation stopped when the owner changed the target to 10,000 files. The first 20 directories were complete and were independently verified after reattaching the exFAT image read-only. The same 10,000 paths on native APFS were checked against the expected prior edits. The contents have the same file sizes, and the APFS digest reflects the edits. These five-sample observations use a read-only exFAT image and a native writable APFS volume. See the [observations](exfat-readonly-prefix.json).

| Operation | exFAT image | native APFS |
|---|---:|---:|
| Directories listed and all entries stat-ed | 130.3 ms | 43.1 ms |
| Read and hash all 10,000 | 215.2 ms | 229.4 ms |
| Read and hash 1,000 randomly selected files | 20.5 ms | 20.8 ms |
| AppleDouble files inside the 20 selected directories | 10,000 | 0 |

The exFAT metadata walk included twice as many physical entries. Payload read costs were close in this warm subset. A fresh matched pair of APFS and exFAT image runs measures the write and development-tool comparisons.
