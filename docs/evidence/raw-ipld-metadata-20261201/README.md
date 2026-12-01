# Awai raw R1, IPLD metadata and Kotoba POSIX research

2026-12-01 JST. [KOTOBA-1009](https://linear.app/kotobalabs/issue/KOTOBA-1009). Follow-up to the [10,000-file baseline](../small-file-filesystem-20261201/README.md).

## Awai raw R1 image measurement

The [pinned Awai implementation](https://github.com/network-awai/network-awai-apex/tree/4062f875832096efae121145679821743291c239/src/awai/fs/raw) ran on MacBookPro18,4 arm64, macOS 26.4, Temurin 21.0.1 and Clojure tools 1.12.5.1654. The file adapter created a new 64 MiB sparse image on native APFS (about 11 MiB allocated after the run). The same 10,000 × 1 KiB payload from the preceding benchmark was split into 20 objects, each containing 500 consecutive logical files. Both the full corpus digest and the same seeded 1,000-range sample were verified. Setup and source generation are outside the timers.

| Operation | Time |
|---|---:|
| Append and seal 20 objects, including readback and local-durable acknowledgements | 463.3 ms, one sample |
| Open a new read-only device and recover its state (raw open timer excludes file descriptor open) | 90.3 ms, one sample |
| Read and hash all 10,000 logical files, 20 object reads | 17.9 ms median |
| Read and hash 1,000 random 1 KiB ranges | 10.8 ms median |

Read medians use five observations after preflight verified both workloads. The R1 reader verifies each intersected 4 KiB block. The random offsets are 1 KiB aligned within those blocks. The 20 seals are immutable object publications; no POSIX namespace, encryption, physical-device I/O, power-loss proof, small-file update or cold-cache latency is included. The mounted APFS, CAR/Pack and raw object numbers have different interfaces and verification granularity. The raw image transport calls JVM FileChannel.force(true); reaching physical media remains unverified. See [raw samples](raw.edn).

Reproduce with the included raw.clj, the pinned Awai src directory and the Clojure tools jar on the Java classpath. Call clojure.main with the script, an unused absolute image path in a task directory and a text file with one sample index per line from Python random.Random(1008).sample(range(10000), 1000). Run the Java command under forest-storage. The successful run used the locally installed tools jar and pinned source only. An earlier Clojure CLI launch began resolving the enclosing project's Git dependencies and was stopped before measurement.

## Native mount availability

The checked [Kotoba filesystem library](https://github.com/kotoba-lang/kotoba/tree/42a3d723088152b075d580da710b6db6a05d4b0c/lib/kotoba.fs) provides IFilesystem, an in-memory adapter and adapters over existing host filesystems. The checked Awai raw adapter accepts ordinary image files and explicitly refuses device nodes. No runnable Kotoba POSIX mount entry point was found in those sources or the [current specification work](https://linear.app/kotobalabs/issue/KOTOBA-993). Mounted stat, readdir, Git, rename and fsync performance remains unavailable. The earlier POSIX comparison and the above raw read path provide separate controls for a future mount.

## IPLD metadata and indexes

[IPLD](https://ipld.io/docs/data-model/) supports structured nodes and CID links. A file revision can link a content CID and carry mtime, size, mode, ownership, xattrs or application fields according to its schema. A metadata-only update can change the revision CID while retaining the content CID. Use persistent file/object identity for operations that survive rename, and directory entries for names and hard links. Existing [Awai WNFS private-tree code](https://github.com/network-awai/awai-fs/blob/c9a29ce12597a3388aa4190ecd019ca31206c113/src/awai/wnfs/private_tree.cljc#L60) already writes created/modified metadata. Full POSIX fields and behavior are design targets here.

| Operation | Candidate access path |
|---|---|
| lookup / stat | (parent object ID, name) to object ID, then inode-style metadata at a pinned root. No payload open is required. |
| readdir | ordered range over one parent with stable offsets for the directory snapshot; use attribute batching when the mount supports it. |
| find by type, mtime or tags | ordered secondary index or Kotobase datoms, with predicates and authorization evaluated at the same basis. Selector traversal alone can still visit many nodes. |
| read | object revision to content CID and logical ranges, then a separate CID/extent location index. |
| rename / unlink | publish changed directory edges and relevant inode metadata together. Moving a directory changes parent entries without reindexing all descendant path strings. Open handles retain object identity. |
| write / truncate / fsync | commit content and inode changes coherently. Specify the acknowledged durability boundary, parent directory sync, failure recovery and invalidation before benchmarking. |

Secondary indexes must be replayable from authoritative metadata and published with a matching root/basis. A stale index can return missing or inaccessible files even if every block verifies. Private path names, attributes and indexes stay encrypted on storage and usable only within the authorized client scope. Invalidate caches on basis, actor/permissions or key epoch changes. Query speed does not establish lookup permission, and application tags do not confer POSIX rights.

### Index microbenchmark

SQLite in memory on the same Mac, Python 3.15.0, 10,000 synthetic metadata records, seven warm samples. Same exact results verified before and after creating indexes. Reproduce with python3 metadata.py.

| Operation | Table scan | Indexed |
|---|---:|---:|
| Filter by type and mtime, return 100 ordered results | 0.419 ms | 0.059 ms |
| 1,000 exact (parent, name) lookups with size projection | 236.6 ms | 1.34 ms |

The planner used a covering index for filtering and a unique directory-entry index for lookup. These compare scan vs index in SQLite and exclude durable commits, index maintenance, IPLD decoding, decryption, permission checks and kernel calls. They establish the value of a matching key layout against scanning, with no direct comparison to APFS stat speed or a prediction of Kotoba query latency. See [samples and query plans](metadata.json).

The existing [Awai query plan](https://github.com/network-awai/network-awai-apex/blob/4062f875832096efae121145679821743291c239/src/awai/fs/query_plan.cljc) projects file ranges and retrieval plans. The [Form roadmap and format views](https://github.com/network-awai/awai-format/blob/main/docs/awai-fs-format-views.md) target richer metadata and private query. The range planner currently covers byte retrieval, so generic metadata filtering and mounted POSIX claims need their own integration evidence. [AWAI-174](https://linear.app/kotobalabs/issue/AWAI-174) owns query and commit semantics.

## Next integration measurement

Use a real read-only mount first, on the same 10,000 paths and warmed and cold runs separately. Verify exact stat attributes, readdir and random paths, then compare bulk metadata query and mounted Git/ripgrep with native APFS. A writable round adds rename across directories, open-handle rename/unlink, chmod, overwrite, fsync, concurrent readers and recovery after interruption. Measure mount startup, metadata index rebuild, p50/p95, returned records, verified bytes and write amplification separately. Add raw-media runs once a qualified block-device adapter and dedicated test medium exist.

## Read-only virtual block-device comparison

The same 64 MiB R1 image was attached as a whole virtual block device on macOS with hdiutil attach -readonly -nomount. The device record confirmed virtual media, 512-byte sectors and WritableMedia=false. A research adapter opened its channel read-only and refused writes, flushes and trims. The image SHA-256 before and after matched (46c39dd2c579d72f65e077abd1c394905484e69b7b7307ff08d5dad5db9769f1). The upstream R1 verifier and fixture were unchanged.

Both readers ran in one JVM. Five warm pairs alternated file-first and virtual-device-first. Each sample verified the 10,000-file digest or the same 1,000-range digest. The operations exclude reopening, cache eviction and writes. Native site compilation was active on the host during this paired run.

| Access path | Full scan with SHA-256 | 1,000 random 1 KiB ranges with SHA-256 |
|---|---:|---:|
| Ordinary image file | 18.74 ms | 8.49 ms |
| Read-only virtual block device | 18.72 ms | 9.27 ms |

These are medians of [paired samples](virtual-read.edn). The virtual device is backed by the same APFS file. This measures delivery through a block-device interface, with no dedicated physical-media or Kotoba native mount result.

Run virtual_read.clj with the same JVM and pinned Awai sources as raw.clj. Before running, attach only the benchmark image as read-only, get the single device from hdiutil's attach plist and verify that diskutil reports virtual media and WritableMedia=false. Pass the image path, attached device and original sample index file. Check the image hash again and detach the task-owned attachment.

## Kotoba native file I/O control

The [pinned Kotoba native gate](https://github.com/kotoba-lang/kotoba/blob/42a3d723088152b075d580da710b6db6a05d4b0c/lib/kotoba.awaiFs/test/native_gate.py) ran its forest_file_io case on macOS ARM64 with the pinned Amu compiler and packager at ce982703375bedc0039b61b1a821407d228ea98a. The case recovered a verified 64 KiB block through the native file capability and checked the existing corruption, truncation, missing-block and other refusal cases. The separately built wrong-digest control returned its expected failure.

After one warmup, seven executions per binary gave median wall times of 40.55 ms for the positive suite and 40.80 ms for its wrong-digest control. These times include native process startup and the fixture suite, and are separate from individual range or mounted POSIX latency. The gate receipt flags both production and native I/O qualification as false. See the [runtime observations](native-forest-file-io.json).

Reproduce with the upstream gate's --only forest_file_io selection. Use a fresh output directory on a Mac ARM64 host. For repetitions, give each program.macho its own case directory through FD 3 and as cwd, PATH=/nonexistent and LANG=C. Check exit 0 for the positive and exit 3 for the wrong-digest control, with no stdout or stderr.

## Mounted POSIX mutation harness and native APFS control

The same host exercised a 1 KiB file with a live descriptor. Each round trip renamed the file across two directories and back, checked the old name disappeared and the new path kept the inode, and verified the open descriptor still read the original bytes. A second metric added an fsync call on each directory after each rename. Hard-link count 2 → 1 → 0 and reading through the original descriptor after unlinking both names also passed.

| Native APFS operation | Median of five samples |
|---|---:|
| 1,000 verified rename round trips | 121.65 ms |
| 100 verified rename round trips, four directory fsync calls per trip | 13.75 ms |

The harness waits for syscall return and verifies runtime semantics. Crash recovery and physical durability require separate controls. Native site compilation was active during the APFS run. See the [raw APFS observations](posix-apfs-mutations.json).

To repeat on a candidate mount, call posix_mutations.py with the mount root, a fresh scratch directory basename and --expect-fstype set to the expected filesystem type. The script requires an actual mount root by default and rejects a mismatched filesystem type before creating scratch. The APFS run explicitly opted into --host-control inside the working filesystem. A negative run with an intentionally different filesystem type stopped before writing. Kotoba mounted timings remain pending a runnable mount.
