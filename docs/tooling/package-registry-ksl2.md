# Kotoba DefCID / KSL2 Package Registry & Supply-Chain Verifier

This guide documents Kotoba's deterministic **DefCID / KSL2 content-addressed
package registry and supply-chain verification gate** (`KOTOBA-1045`,
`KOTOBA-989`, `ADR-2608130100`). It covers the dual-verified implementation:

- **Host tooling verifier (Node 26 native TypeScript):**
  [`tools/kotoba-pkg-registry.mts`](../../tools/kotoba-pkg-registry.mts) and
  [`tools/kotoba-pkg-registry.test.mts`](../../tools/kotoba-pkg-registry.test.mts).
- **Pure-Kotoba Amu-native verifier:**
  [`native/src/kotoba/lang/pkg_lock_verifier.kotoba`](../../native/src/kotoba/lang/pkg_lock_verifier.kotoba)
  and
  [`native/test/kotoba/lang/pkg_lock_verifier_test.kotoba`](../../native/test/kotoba/lang/pkg_lock_verifier_test.kotoba),
  registered in [`native/native.json`](../../native/native.json) and executed by
  the pinned Amu selfhost compiler via
  [`scripts/native_check.py`](../../scripts/native_check.py).

## Security model and contract boundaries

Per [Package Rules](../lang/package-rules.md) and
[`lang/code-identity.edn`](../../lang/code-identity.edn), `name + semver` is
never sufficient to admit a Kotoba dependency. Every dependency in a verified
closure must satisfy five fail-closed invariants:

1. **Content-addressed DefCID & KSL2 lock binding:** every package manifest
   binds package name, strict semver (`MAJOR.MINOR.PATCH`), monotonic anti-downgrade
   `epoch`, repository identity CID (`repoRid`), canonical `defCid` (`bafyrei...`
   CIDv1 `dag-cbor` over SHA-256 multihash `0x12 0x20`), per-module SHA-256 and
   DefCID digests, and minimum compatible Amu toolchain version (`minAmuVersion`).
   The generated lockfile (`kotoba.ksl2.pkg-lock.v1`, `lockVersion: 2`) also emits
   canonical `KSL2` lines (`KSL2`, `entry`, `module`, `file`) compatible with
   [`scripts/native_lock.py`](../../scripts/native_lock.py).
2. **Byte-identical CIDv1 derivation across Node TS and pure Kotoba:** both
   [`tools/kotoba-pkg-registry.mts`](../../tools/kotoba-pkg-registry.mts) and
   [`native/src/kotoba/lang/pkg_lock_verifier.kotoba`](../../native/src/kotoba/lang/pkg_lock_verifier.kotoba)
   (via `multiformats.sha256` and `multiformats.cid`) assemble RFC 4648
   lowercase base32 CIDv1 (`b` + `varint(1)` + `varint(0x71)` + `0x12 0x20` +
   32-byte SHA-256) and assert exact parity on frozen vectors (e.g.,
   `sha256("hello")` -> `bafyreibm6jg3ux5qumhcn2b3flc3tyu6dmlb4xa7u5bf44yegnrjhc4yeq`).
3. **Diamond-dependency conflict detection:** when two branches of a dependency
   graph converge on a shared package, the resolver verifies that a single
   candidate version satisfies all incoming constraints and that every branch
   agrees on one canonical DefCID. Incompatible version ranges fail closed with
   `DIAMOND_VERSION_CONFLICT`; two distinct DefCIDs for the same canonical
   package or canonical module fail closed with `DIAMOND_DEFCID_CONFLICT` or
   `MODULE_DEFCID_CONFLICT`. Cycles fail closed with `DEPENDENCY_CYCLE_DETECTED`.
4. **Deny-by-default capability intersection (`ADR-2608130100`):** network egress
   is disabled by default (`egressEnabled: false`), ambient and wildcard
   capabilities (`*`, `:ambient/*`, `allowAmbient: true`) are unconditionally
   forbidden, and every transitive dependency receives strictly the set
   intersection of its caller's effective grant and explicit edge grant. In a
   diamond graph, a shared dependency receives the intersection across all
   incoming paths — transitive dependencies can never escalate privileges.
5. **Fail-closed supply-chain negative refusals:** any tampered module bytes,
   tampered DefCID/manifest CID/lock digest, version or epoch downgrade relative
   to the previous lock floor, mutable unpinned reference (`main`, `master`,
   `HEAD`, `latest`, `refs/heads/*`, or missing DefCID pin), missing lock entry,
   or incompatible Amu toolchain version is rejected with a stable refusal code.

> **Honest scope boundary:** These verifiers enforce deterministic local and CI
> lockfile/manifest invariants over content-addressed inputs and repository pins
> ([`lang/package-registry.edn`](../../lang/package-registry.edn),
> [`native/native.json`](../../native/native.json)). Network registry hosting,
> multi-party transparency log consensus, and external publisher key rotation
> remain separate operational tracks; see [Maturity and comparison](../maturity.md).

## Refusal code summary

| Condition | Node TS refusal code | Pure-Kotoba refusal code |
|---|---|---|
| Tampered module bytes | `MODULE_BYTES_TAMPERED` | `:pkg/module-bytes-tampered` |
| DefCID / digest mismatch | `DEFCID_MISMATCH` | `:pkg/defcid-mismatch` |
| Manifest CID mismatch | `MANIFEST_CID_MISMATCH` | `:pkg/defcid-mismatch` |
| Lockfile digest tampering | `LOCK_DIGEST_MISMATCH` | `:pkg/missing-or-invalid-defcid` |
| Mutable ref (`main`/`latest`/`refs/heads/*`) | `MUTABLE_REF_FORBIDDEN` | `:pkg/mutable-ref-forbidden` |
| Missing DefCID pin | `MISSING_DEFCID_PIN` | `:pkg/missing-or-invalid-defcid` |
| Missing lock entry | `MISSING_LOCK_ENTRY` | `:pkg/missing-lock-entry` |
| Version downgrade vs lock floor | `VERSION_DOWNGRADE_REFUSED` | `:pkg/version-downgrade-refused` |
| Epoch downgrade vs lock floor | `EPOCH_DOWNGRADE_REFUSED` | `:pkg/epoch-downgrade-refused` |
| Incompatible Amu toolchain version | `AMU_TOOLCHAIN_INCOMPATIBLE` | `:pkg/amu-toolchain-incompatible` |
| Diamond incompatible version ranges | `DIAMOND_VERSION_CONFLICT` | `:pkg/diamond-defcid-conflict` |
| Diamond split-brain package DefCID | `DIAMOND_DEFCID_CONFLICT` | `:pkg/diamond-defcid-conflict` |
| Canonical module DefCID conflict | `MODULE_DEFCID_CONFLICT` | `:pkg/module-defcid-conflict` |
| Ambient authority requested | `AMBIENT_CAPABILITY_FORBIDDEN` | `:cap/ambient-authority-denied` |
| Wildcard capability requested | `WILDCARD_CAPABILITY_FORBIDDEN` | `:cap/wildcard-or-ambient-forbidden` |
| Network capability with egress off | `EGRESS_DENIED_BY_DEFAULT` | `:cap/egress-disabled-by-default` |
| Transitive capability escalation | `CAPABILITY_ESCALATION_DENIED` | `:cap/capability-escalation-denied` |

## Running the verifiers

### 1. Node 26 TypeScript CLI & unit tests

Run the deterministic dry-run receipt (resolves the built-in canonical diamond
graph, verifies all 13 fail-closed negative controls, audits
[`native/native.json`](../../native/native.json) SHA-256 pins, and emits a
canonical JSON receipt with SHA-256 and CIDv1 digest):

```text
node tools/kotoba-pkg-registry.mts --dry-run
node tools/kotoba-pkg-registry.mts --verify
node tools/kotoba-pkg-registry.mts --verify --input path/to/bundle.json
node --test tools/kotoba-pkg-registry.test.mts
```

### 2. Pure-Kotoba Amu-native verifier suite

Run the pinned Amu selfhost compiler check and execution across all native
suites (including `pkg_lock_verifier_test.kotoba`):

```text
python3 -I scripts/native_check.py --work "$(mktemp -d)"
```

## Related references

- [Package Rules](../lang/package-rules.md)
- [Tooling reference](../reference/tooling.md)
- [LSP setup and diagnostics guide](./lsp-setup.md)
- [Code identity contract](../../lang/code-identity.edn)
- [Documentation authority map](../authority-map.edn)
