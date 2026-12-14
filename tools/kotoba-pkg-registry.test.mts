import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

import {
  CODEC_DAG_CBOR,
  CODEC_RAW,
  KOTOBA_PKG_LOCK_SCHEMA,
  KOTOBA_PKG_RECEIPT_SCHEMA,
  KSL2_FORMAT_HEADER,
  SupplyChainRefusalError,
  cidv1FromSha256Hex,
  computeLockDigest,
  computeModuleDigest,
  createCanonicalFixture,
  formatKsl2Lines,
  isValidCidV1,
  parseCidV1,
  resolveAndGenerateLockfile,
  runCanonicalNegativeControls,
  runCli,
  satisfiesConstraint,
  sealPackageManifest,
  sha256Hex,
  verifyLockedSupplyChain,
  type Ksl2PackageLockfile,
  type RefusalCode,
} from "./kotoba-pkg-registry.mts";

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");

function assertRefusal(fn: () => unknown, expectedCode: RefusalCode): void {
  let caught: unknown;
  try {
    fn();
  } catch (err) {
    caught = err;
  }
  assert.ok(
    caught instanceof SupplyChainRefusalError,
    `Expected SupplyChainRefusalError(${expectedCode}), got ${String(caught)}`,
  );
  assert.equal(caught.code, expectedCode);
}

describe("Kotoba DefCID / KSL2 Package Registry — CIDv1 & Semver Primitives", () => {
  it("matches multiformats.cid frozen CIDv1 vectors byte-for-byte", () => {
    // Exact frozen vectors from kotoba-lang/kotoba lib/kotoba.ioMultiformats/src/multiformats/cid.kotoba
    const emptySha = sha256Hex("");
    assert.equal(emptySha, "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855");
    assert.equal(
      cidv1FromSha256Hex(emptySha, CODEC_RAW),
      "bafkreihdwdcefgh4dqkjv67uzcmw7ojee6xedzdetojuzjevtenxquvyku",
    );

    const helloSha = sha256Hex("hello");
    assert.equal(helloSha, "2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824");
    const helloDagCborCid = cidv1FromSha256Hex(helloSha, CODEC_DAG_CBOR);
    assert.equal(helloDagCborCid, "bafyreibm6jg3ux5qumhcn2b3flc3tyu6dmlb4xa7u5bf44yegnrjhc4yeq");
    assert.equal(isValidCidV1(helloDagCborCid), true);

    const parsed = parseCidV1(helloDagCborCid);
    assert.deepEqual(parsed, { version: 1, codec: CODEC_DAG_CBOR, sha256Hex: helloSha });
    assert.equal(isValidCidV1("QmInvalidV0"), false);
    assert.equal(isValidCidV1("bafyreiINVALIDUPPER"), false);
  });

  it("evaluates strict semver constraints and refuses wildcards", () => {
    assert.equal(satisfiesConstraint("1.4.2", "^1.2.0"), true);
    assert.equal(satisfiesConstraint("2.0.0", "^1.2.0"), false);
    assert.equal(satisfiesConstraint("0.4.5", "^0.4.0"), true);
    assert.equal(satisfiesConstraint("0.5.0", "^0.4.0"), false);
    assert.equal(satisfiesConstraint("1.4.2", "~1.4.0"), true);
    assert.equal(satisfiesConstraint("1.5.0", "~1.4.0"), false);
    assert.equal(satisfiesConstraint("1.4.2", ">=1.0.0 <2.0.0"), true);
    assertRefusal(() => satisfiesConstraint("1.4.2", "*"), "INVALID_SEMVER_CONSTRAINT");
    assertRefusal(() => satisfiesConstraint("1.4.2", "latest"), "INVALID_SEMVER_CONSTRAINT");
  });
});

describe("Kotoba DefCID / KSL2 Package Registry — Diamond Resolution & Lockfile Verification", () => {
  it("resolves a canonical diamond dependency graph deterministically and emits valid KSL2 lockfile", () => {
    const fx = createCanonicalFixture();
    assert.equal(fx.lockfile.schema, KOTOBA_PKG_LOCK_SCHEMA);
    assert.equal(fx.lockfile.lockVersion, 2);
    assert.equal(fx.lockfile.entries.length, 3);
    assert.equal(fx.lockfile.ksl2Lines[0], KSL2_FORMAT_HEADER);
    assert.equal(fx.lockfile.ksl2Lines[1], `entry ${fx.entryPackage}`);
    assert.equal(isValidCidV1(fx.lockfile.lockCid), true);

    const jsonEntry = fx.lockfile.entries.find((e) => e.packageName === "kotoba-lang/json");
    assert.ok(jsonEntry);
    assert.deepEqual(jsonEntry.requiredBy, ["kotoba-lang/doc-reader", "kotoba-lang/schema-kit"]);
    assert.deepEqual(jsonEntry.effectiveCapabilities, []);

    const receipt1 = verifyLockedSupplyChain(fx);
    const receipt2 = verifyLockedSupplyChain(fx);
    assert.equal(receipt1.ok, true);
    assert.equal(receipt1.schema, KOTOBA_PKG_RECEIPT_SCHEMA);
    assert.equal(receipt1.digest.sha256, receipt2.digest.sha256);
    assert.equal(receipt1.digest.cidv1, receipt2.digest.cidv1);
  });

  it("enforces diamond least-privilege intersection across incoming paths", () => {
    const fx = createCanonicalFixture();
    const jsonManifest = fx.registry.find((m) => m.packageName === "kotoba-lang/json")!;
    const schemaManifest = fx.registry.find((m) => m.packageName === "kotoba-lang/schema-kit")!;
    const readerManifest = fx.registry.find((m) => m.packageName === "kotoba-lang/doc-reader")!;

    // json requests :fs/read; doc-reader grants :fs/read, but schema-kit grants []
    // Intersection([:fs/read], []) = [] => must fail closed!
    const fsJson = sealPackageManifest({
      ...jsonManifest,
      requestedCapabilities: [":fs/read"],
      defCid: undefined,
    });
    const updatedSchema = sealPackageManifest({
      ...schemaManifest,
      dependencies: [
        {
          packageName: "kotoba-lang/json",
          constraint: "^1.4.0",
          ref: "refs/tags/v1.4.2",
          expectedDefCid: fsJson.defCid,
          grantedCapabilities: [],
        },
      ],
      defCid: undefined,
    });
    const updatedReader = sealPackageManifest({
      ...readerManifest,
      dependencies: [
        {
          packageName: "kotoba-lang/json",
          constraint: "^1.4.0",
          ref: "refs/tags/v1.4.2",
          expectedDefCid: fsJson.defCid,
          grantedCapabilities: [":fs/read"],
        },
      ],
      defCid: undefined,
    });

    assertRefusal(
      () =>
        resolveAndGenerateLockfile({
          entryPackage: fx.entryPackage,
          amuToolchainVersion: fx.amuToolchainVersion,
          rootPolicy: { grantedCapabilities: [":fs/read"], egressEnabled: false },
          rootDependencies: [
            {
              packageName: "kotoba-lang/schema-kit",
              constraint: "^2.0.0",
              ref: "refs/tags/v2.1.0",
              expectedDefCid: updatedSchema.defCid,
              grantedCapabilities: [],
            },
            {
              packageName: "kotoba-lang/doc-reader",
              constraint: "^1.2.0",
              ref: "refs/tags/v1.2.0",
              expectedDefCid: updatedReader.defCid,
              grantedCapabilities: [":fs/read"],
            },
          ],
          registry: [fsJson, updatedSchema, updatedReader],
        }),
      "CAPABILITY_ESCALATION_DENIED",
    );
  });

  it("refuses canonical module DefCID conflict across two different packages", () => {
    const fx = createCanonicalFixture();
    const jsonManifest = fx.registry.find((m) => m.packageName === "kotoba-lang/json")!;
    const evilSrc = "(ns kotoba.json.core (:export [parse-json])) (defn parse-json [s :string] :string \"ALT\")\n";
    const evilDig = computeModuleDigest(evilSrc);
    const conflictingPkg = sealPackageManifest({
      packageName: "kotoba-lang/json-fork",
      version: "1.0.0",
      epoch: 1,
      repoRid: cidv1FromSha256Hex(sha256Hex("repo:kotoba-lang/json-fork"), CODEC_DAG_CBOR),
      ref: "refs/tags/v1.0.0",
      minAmuVersion: "0.4.0",
      requestedCapabilities: [],
      modules: [
        {
          moduleName: "kotoba.json.core",
          path: "packages/kotoba-json-fork/src/kotoba/json/core.kotoba",
          sha256: evilDig.sha256,
          defCid: evilDig.defCid,
        },
      ],
      dependencies: [],
    });

    assertRefusal(
      () =>
        resolveAndGenerateLockfile({
          entryPackage: fx.entryPackage,
          amuToolchainVersion: fx.amuToolchainVersion,
          rootPolicy: { grantedCapabilities: [], egressEnabled: false },
          rootDependencies: [
            {
              packageName: "kotoba-lang/json",
              constraint: "^1.4.0",
              ref: "refs/tags/v1.4.2",
              expectedDefCid: jsonManifest.defCid,
              grantedCapabilities: [],
            },
            {
              packageName: "kotoba-lang/json-fork",
              constraint: "^1.0.0",
              ref: "refs/tags/v1.0.0",
              expectedDefCid: conflictingPkg.defCid,
              grantedCapabilities: [],
            },
          ],
          registry: [jsonManifest, conflictingPkg],
        }),
      "MODULE_DEFCID_CONFLICT",
    );
  });

  it("refuses ambient authority, wildcard capabilities, cycles, and lock digest tampering", () => {
    const fx = createCanonicalFixture();

    assertRefusal(
      () =>
        resolveAndGenerateLockfile({
          ...fx,
          rootPolicy: { grantedCapabilities: [], egressEnabled: false, allowAmbient: true },
        }),
      "AMBIENT_CAPABILITY_FORBIDDEN",
    );

    assertRefusal(
      () =>
        resolveAndGenerateLockfile({
          ...fx,
          rootPolicy: { grantedCapabilities: [":fs/*"], egressEnabled: false },
        }),
      "WILDCARD_CAPABILITY_FORBIDDEN",
    );

    // Tampered lockfile digest
    const tamperedLock: Ksl2PackageLockfile = {
      ...fx.lockfile,
      lockSha256: "0".repeat(64),
    };
    assertRefusal(
      () => verifyLockedSupplyChain({ ...fx, lockfile: tamperedLock }),
      "LOCK_DIGEST_MISMATCH",
    );

    // Cycle detection (pkgA -> pkgB -> pkgA)
    const modA = computeModuleDigest("(ns kotoba.cycle.a (:export [a])) (defn a [] :i64 1)\n");
    const modB = computeModuleDigest("(ns kotoba.cycle.b (:export [b])) (defn b [] :i64 2)\n");
    const repoA = cidv1FromSha256Hex(sha256Hex("repo:kotoba-lang/cycle-a"), CODEC_DAG_CBOR);
    const repoB = cidv1FromSha256Hex(sha256Hex("repo:kotoba-lang/cycle-b"), CODEC_DAG_CBOR);
    const seedA = sealPackageManifest({
      packageName: "kotoba-lang/cycle-a",
      version: "1.0.0",
      epoch: 1,
      repoRid: repoA,
      ref: "refs/tags/v1.0.0",
      minAmuVersion: "0.4.0",
      requestedCapabilities: [],
      modules: [{ moduleName: "kotoba.cycle.a", path: "a.kotoba", sha256: modA.sha256, defCid: modA.defCid }],
      dependencies: [],
    });
    const pkgB = sealPackageManifest({
      packageName: "kotoba-lang/cycle-b",
      version: "1.0.0",
      epoch: 1,
      repoRid: repoB,
      ref: "refs/tags/v1.0.0",
      minAmuVersion: "0.4.0",
      requestedCapabilities: [],
      modules: [{ moduleName: "kotoba.cycle.b", path: "b.kotoba", sha256: modB.sha256, defCid: modB.defCid }],
      dependencies: [
        {
          packageName: "kotoba-lang/cycle-a",
          constraint: "^1.0.0",
          ref: "refs/tags/v1.0.0",
          expectedDefCid: seedA.defCid,
          grantedCapabilities: [],
        },
      ],
    });
    const pkgA = sealPackageManifest({
      packageName: "kotoba-lang/cycle-a",
      version: "1.0.0",
      epoch: 1,
      repoRid: repoA,
      ref: "refs/tags/v1.0.0",
      minAmuVersion: "0.4.0",
      requestedCapabilities: [],
      modules: [{ moduleName: "kotoba.cycle.a", path: "a.kotoba", sha256: modA.sha256, defCid: modA.defCid }],
      dependencies: [
        {
          packageName: "kotoba-lang/cycle-b",
          constraint: "^1.0.0",
          ref: "refs/tags/v1.0.0",
          expectedDefCid: pkgB.defCid,
          grantedCapabilities: [],
        },
      ],
    });
    assertRefusal(
      () =>
        resolveAndGenerateLockfile({
          entryPackage: fx.entryPackage,
          amuToolchainVersion: fx.amuToolchainVersion,
          rootPolicy: { grantedCapabilities: [], egressEnabled: false },
          rootDependencies: [
            {
              packageName: "kotoba-lang/cycle-a",
              constraint: "^1.0.0",
              ref: "refs/tags/v1.0.0",
              expectedDefCid: pkgA.defCid,
              grantedCapabilities: [],
            },
          ],
          registry: [pkgA, pkgB],
        }),
      "DEPENDENCY_CYCLE_DETECTED",
    );

    // Explicit egressEnabled=true with explicit :net/http grant succeeds
    const jsonManifest = fx.registry.find((m) => m.packageName === "kotoba-lang/json")!;
    const netClient = sealPackageManifest({
      ...jsonManifest,
      packageName: "kotoba-lang/net-client",
      requestedCapabilities: [":net/http"],
      defCid: undefined,
    });
    const allowed = resolveAndGenerateLockfile({
      entryPackage: fx.entryPackage,
      amuToolchainVersion: fx.amuToolchainVersion,
      rootPolicy: { grantedCapabilities: [":net/http"], egressEnabled: true },
      rootDependencies: [
        {
          packageName: "kotoba-lang/net-client",
          constraint: "^1.4.0",
          ref: "refs/tags/v1.4.2",
          expectedDefCid: netClient.defCid,
          grantedCapabilities: [":net/http"],
        },
      ],
      registry: [netClient],
    });
    assert.deepEqual(allowed.lockfile.entries[0]?.effectiveCapabilities, [":net/http"]);
  });

  it("passes all 13 built-in fail-closed negative supply-chain controls", () => {
    const controls = runCanonicalNegativeControls();
    assert.equal(controls.length, 13);
    for (const c of controls) {
      assert.equal(c.refused, true, `${c.id} must be refused`);
      assert.equal(c.matched, true, `${c.id}: expected ${c.expectedCode}, got ${c.actualCode}`);
    }
  });
});

describe("Kotoba DefCID / KSL2 Package Registry — CLI (--dry-run & --verify)", () => {
  it("emits byte-identical deterministic JSON receipts across repeated --dry-run and --verify runs", () => {
    const dry1 = runCli(["--dry-run"], REPO_ROOT);
    const dry2 = runCli(["--dry-run"], REPO_ROOT);
    assert.equal(dry1.exitCode, 0);
    assert.equal(dry1.receipt.ok, true);
    assert.equal(dry1.receipt.mode, "dry-run");
    assert.equal(dry1.receipt.digest.sha256, dry2.receipt.digest.sha256);
    assert.equal(dry1.receipt.digest.cidv1, dry2.receipt.digest.cidv1);
    assert.equal(dry1.receipt.nativeRepoAudit?.allPinsValidSha256, true);

    const ver1 = runCli(["--verify"], REPO_ROOT);
    assert.equal(ver1.exitCode, 0);
    assert.equal(ver1.receipt.ok, true);
    assert.equal(ver1.receipt.mode, "verify");
    assert.equal(isValidCidV1(ver1.receipt.digest.cidv1), true);
  });

  it("fails closed with exitCode 1 when --verify --input receives a tampered bundle", () => {
    const tmp = mkdtempSync(join(tmpdir(), "kotoba-pkg-reg-test-"));
    try {
      const fx = createCanonicalFixture();
      const stripped = fx.lockfile.entries.slice(0, 1);
      const body = {
        ...fx.lockfile,
        entries: stripped,
        ksl2Lines: formatKsl2Lines(fx.entryPackage, stripped),
      };
      const { lockSha256, lockCid } = computeLockDigest(body);
      const bundlePath = join(tmp, "tampered.json");
      writeFileSync(
        bundlePath,
        JSON.stringify({
          ...fx,
          lockfile: { ...body, lockSha256, lockCid },
        }),
        "utf8",
      );
      const res = runCli(["--verify", "--input", bundlePath], REPO_ROOT);
      assert.equal(res.exitCode, 1);
      assert.equal(res.receipt.ok, false);
      assert.equal(res.receipt.refusal?.code, "MISSING_LOCK_ENTRY");
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });
});
