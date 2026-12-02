# ADR — Kotoba FS (WNFS 0.3.0 Compatibility) and Kotoba Disk Format Specification Authority

- **Status**: Proposed (`v1` canonical specification draft, not runtime qualification)
- **Date**: 2026-11-27
- **Issue**: `KOTOBA-993` (Parent: `KOTOBA-992`; downstream slices: `KOTOBA-994`, `KOTOBA-995`, `KOTOBA-996`)
- **Supersedes / Integrates**: Draft filesystem and disk-format proposals including the [hosted-profile draft](https://github.com/kotoba-lang/kotoba/pull/1375)
- **Scope**: Canonical specification ownership, zero-fork wire/on-disk identity preservation, four-profile separation, host capability boundaries, implementation source-extension policy, and two-layer post-quantum cryptography boundaries.
- **Related**:
  - [`ADR-kotoba-semantic-bedrock-and-dependency-direction.md`](ADR-kotoba-semantic-bedrock-and-dependency-direction.md)
  - [`ADR-kotoba-cid-handle-cap-runtime.md`](ADR-kotoba-cid-handle-cap-runtime.md)
  - [`ADR-kotoba-canonical-value-codec.md`](ADR-kotoba-canonical-value-codec.md)
  - [`ADR-kotoba-lang-foundational-stdlib.md`](ADR-kotoba-lang-foundational-stdlib.md)
  - [`ADR-post-quantum-cryptography-boundaries.md`](ADR-post-quantum-cryptography-boundaries.md)
  - [`ADR-kotoba-amu-selfhost-only.md`](ADR-kotoba-amu-selfhost-only.md)
  - [`../lang/fs-and-disk-architecture.md`](../lang/fs-and-disk-architecture.md)

## Context

Kotoba spans four distinct storage and filesystem concerns that were previously split across separate libraries, native framing proposals, and downstream drafts:

1. **Host-confined OS filesystem capabilities** (`:fs/app-data` wire 35, `:fs/browse` wire 34, `:fs/browse-dir` wire 36, `:fs/transact` wire 19, FS2 framing in [`../native-filesystem-framing.md`](../native-filesystem-framing.md) and [`../native-filesystem-byte-contract.md`](../native-filesystem-byte-contract.md), and Layer 3 `kotoba.fs` protocols).
2. **Content-addressed logical filesystems** (`Kotoba FS`: logical file chunking, Prolly-tree directories and indexes, CARv1/CARv2 indexed transport, and block/ref storage ports).
3. **Encrypted private filesystems interoperable with WNFS 0.3.0** (`PrivateForest`, 16-branch HAMT, RSA-2048 name accumulator, skip-ratchet, AES-256-KWP header wrapping, and XChaCha20-Poly1305 content blocks).
4. **Physical block-device and removable-media persistence** (`Kotoba Disk Format`: hosted-file Otehon containers, raw containers R0–R2, WAL crash recovery, and Portable-USB v3 envelopes).

Without one canonical specification authority in `kotoba-lang/kotoba-lang`, wire strings, CBOR encoding rules (notably IPLD tag 42 vs restricted envelope CBOR), CID digest algorithms (`sha2-256` vs `blake3-256`), and host/crypto trust boundaries risk silently diverging across implementations.

## Decision

### 1. Single Canonical Specification Authority

`kotoba-lang/kotoba-lang` is the single canonical specification authority for **Kotoba FS** (including its **WNFS 0.3.0 compatibility profile**) and **Kotoba Disk Format** (raw containers R0–R2 and Portable-USB v3). On adoption, this ADR and its companion specifications supersede the hosted-profile draft in `kotoba-lang/kotoba#1375`. Its hosted-file contract becomes one profile of the shared family. The old ADR should be retired with a pointer to this specification after adoption, with any remaining decisions tracked by their owning issues.

Machine-readable authorities live under `lang/`:

- [`../../lang/kotoba-fs.edn`](../../lang/kotoba-fs.edn)
- [`../../lang/wnfs-compat.edn`](../../lang/wnfs-compat.edn)
- [`../../lang/disk-format.edn`](../../lang/disk-format.edn)

Human-readable specifications and the [conformance vector requirements](../lang/fs-and-disk-architecture.md#8-conformance-vector-boundaries) live under `docs/lang/`. The EDN contracts identify the schema paths each downstream corpus must exercise.

### 2. Zero Binary / CID Fork Invariant

Unifying specification ownership under `Kotoba FS` and `Kotoba Disk Format` MUST NOT fork any existing wire identifier, on-disk magic byte sequence, schema string, or cryptographic domain-separation string. Existing identifiers remain verbatim byte-for-byte. Legacy `AWVZ003\n` identifies the Zstd-3 overlay; Portable-USB v3’s outer format stays with PF1.

- Logical file format tag: `"awai.logical-file"` (`version: 1`).
- WNFS owner-root custody schema: `"awai.wnfs.owner-root.v1"`.
- WNFS 0.3.0 BLAKE3 KDF contexts: all five exact `"wnfs/1.0/..."` strings.
- Disk format magics: `AWAIDSKL`, `AWAIDSKC`, `AWAIDSKO`, `AWWL`, `AWAIDSKN`.
- Commit-request bind prefix: `"awai/v1/commit-request-bind\0"`.
- Otehon v1 hosted-file schema prefix: `"awai.otehon.*"`.

### 3. Four-Profile Separation and Three-Identity Non-Conflation

Every persisted or transported artifact belongs to exactly one of four profiles, each with its own encoding and validation rules:

1. `:logical-v1` — Logical file manifest (`awai.logical-file` v1) and chunk plan; IPLD DAG-CBOR with tag 42 links and CIDv1 (`raw` `0x55` / `dag-cbor` `0x71`, `sha2-256` `0x12`).
2. `:wnfs-pack` — WNFS 0.3.0 private forest and node blocks packed in CARv1; dual-CID read verification (`sha2-256` `0x12` and `blake3-256` `0x1e`), single externally trusted root, never indexed by a SHA-256-only CARv2 index when BLAKE3 CIDs are present.
3. `:disk-envelope` — Restricted canonical DAG-CBOR and fixed binary little-endian frames (`u32_be` length prefix exception for `commit-request-bind` only); tag 42 and all other CBOR tags are rejected as `:non-canonical` at the envelope layer while enclosed IPLD/WNFS payloads keep their own tag 42 links.
4. `:interchange-carv2` — Indexed CARv2 (`MultihashIndexSorted` `0x0401`, `data-offset = 51`) used strictly as indexed transport, never as authorization (`:carv2-role :indexed-transport-not-authority`).

Three identities MUST never be conflated (Invariant D3):

- **Logical content identity (CID)** — immutable hash of logical content or IPLD node bytes.
- **Container digest** — SHA-256 integrity envelope over a physical disk frame, pack, or WAL record.
- **Physical location** — file path, byte offset, sector LBA, slot index, or storage endpoint.

Moving or repacking identical logical blocks between containers preserves their logical CID without altering meaning (Invariant D2). Hosted-file containers and raw disk containers MUST never share container bytes or conformance corpora (Invariant D1).

### 4. Layering and Capability Boundaries

- **Pure library core (`:effects #{}`)**: Logical-file chunk planning, DAG-CBOR/CAR/Prolly encoding and verification, WNFS data-model/crypto verification over caller-supplied bytes, and Disk Format frame/WAL/accounting state machines carry zero ambient I/O effects.
- **Layer 3 host capability protocols (`kotoba.fs`)**: `Filesystem` (7 methods) and `AsyncFilesystem` (5 text-only methods) remain the host-injected capability seam for POSIX-like local file access, distinct from content-addressed `Kotoba FS` and physical `Kotoba Disk Format`.
- **Native / AIUEOS capabilities**: Sandboxed file access continues over `:fs/app-data` (wire 35), `:fs/browse` (wire 34), `:fs/browse-dir` (wire 36), and `:fs/transact` (wire 19) with FS2 framing (`docs/native-filesystem-framing.md`, `docs/native-filesystem-byte-contract.md`). Raw block devices require explicit `:block/read` / `:block/write` capabilities or a privileged storage driver route; Wire 35 MUST NOT be widened to raw `S_IFBLK` device nodes. CSPRNG randomness for keys, nonces, and WAL `requestId` requires `:entropy/draw` (wire 23) with fail-closed behavior where unsupported.
- **External root custody (`sealed-storage`)**: Owner roots (`"awai.wnfs.owner-root.v1"`) and container master keys live outside WNFS and outside unsealed packs. Container encryption keys MUST NOT wrap or replace E2EE content key hierarchies.

### 5. Source Extension Policy

Shared implementation code for Kotoba FS, WNFS compatibility, and Kotoba Disk Format MUST use `.cljc` exclusively. G3 `noCljk` prohibits `.cljk` without exception.

### 6. Two-Layer Post-Quantum Cryptography Policy

Per [`ADR-post-quantum-cryptography-boundaries.md`](ADR-post-quantum-cryptography-boundaries.md) and [`../../security/cryptographic-boundaries.edn`](../../security/cryptographic-boundaries.edn):

- **External compatibility exception**: The WNFS 0.3.0 RSA-2048 `NameAccumulator` is classified as `:external` (`pq-required false`) strictly for byte-level wire interoperability with `wnfs 0.3.0`. No client holds private RSA factors.
- **Kotoba-managed outer boundaries**: Kotoba-managed outer owner-root and sealed-storage custody, including E2EE custody and device transfer, requires the hybrid confidentiality suite `:x25519+ml-kem-768+aes-256-gcm`. Kotoba-managed signatures, approvals and manifests require `:ed25519+ml-dsa-65`. Reject downgrade at those managed boundaries. Portable-USB media keyslots use the distinct R0/PF1 wrap contract.
- **Non-inheritance of weak legacy sector encryption**: Legacy weak kernel sector ciphers (fixed/predictable IVs, unauthenticated ECB/CBC/XTS-without-integrity, or non-AEAD sector schemes) are explicitly rejected and MUST NOT be inherited by Kotoba Disk Format R3 or Portable-USB v3.

### 7. Normative vs Draft Status Boundary

This ADR and its companion specifications explicitly separate **normative** frozen profiles (`logical-v1`, `wnfs 0.3.0` compat, Otehon hosted-file v1, raw-v1 `TEST` unencrypted) from **draft / provisional** profiles (`r2-draft1`, WAL `reqs`/`bind` Candidate B+D, Local-Meta v2, Portable-USB v3 outer layout, and raw encryption R3). Raw encryption R3 remains gated behind `R0 lock -> external cryptographic review -> R3 implementation -> R3 exit -> R2 freeze`.

### 8. Hosted-Profile Integration

| Draft contract | Canonical disposition |
|---|---|
| K1 capability confinement | Retain the injected host filesystem handle, root confinement and bounded access in [Kotoba FS §5](../lang/kotoba-fs.md#5-layer-3-host-capability-compatibility-kotobafs). |
| K2 hosted file and raw block | Keep hosted Otehon and raw-device profiles distinct under D1, with interoperable logical block bytes and CIDs. |
| K3 Amu wire | Retain the existing API and native byte contract, with separate browse and app-data grants. Native acceptance stays with KOTOBA-437. |
| K4 SQLite engine | The engine consumes the granted filesystem and commit interfaces. It preserves refusal and commit/flush ordering. Native engine acceptance stays with KOTOBA-400. |
| K5 refusal vocabulary | Use the canonical `:fs/*` vocabulary for host operations, preserving fail-closed confinement across synchronous, asynchronous and native capabilities. |

The canonical repository and shared raw/hosted profile family resolve the draft’s Q2 and Q3. Q5 is resolved at this layer by normative separation of E2EE and container keys, and by external authorization and root custody. The existing KOTOBA-993 issue supersedes Q6’s proposal for an umbrella specification issue. Repository consolidation (Q1), POSIX/FUSE scope (Q4, AWAI-409), and ordering of the hosted proof with AWAI-532/534/535 (Q7) remain follow-up decisions.

## Consequences

- `lang/limits.edn` v1 (`65,536`-byte portable value limits) and `lang/code-identity.edn` (`payload-v2` DefCID) remain completely unchanged.
- Downstream conformance suites must resolve each `:spec-key-paths` entry against its EDN contract and pair each negative control with a valid baseline and a single-rule mutation.
- Downstream implementations in `kotoba-lang/kotoba`, `kotoba-lang/amu`, and `kotoba-lang/aiueos` have one stable, versioned specification authority with explicit non-fork invariants and fail-closed refusal codes.
