import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

import {
  CODEC_DAG_CBOR,
  CODEC_RAW,
  KOTOBA_CARV2_SCHEMA,
  KOTOBA_FEDERATED_TRUST_ROOT_SCHEMA,
  KOTOBA_KEY_ROTATION_SCHEMA,
  KOTOBA_PKG_LOCK_SCHEMA,
  KOTOBA_PKG_RECEIPT_SCHEMA,
  KOTOBA_RELEASE_ENVELOPE_RECEIPT_SCHEMA,
  KOTOBA_RELEASE_ENVELOPE_SCHEMA,
  KOTOBA_SBOM_SCHEMA,
  KOTOBA_SIGNED_BUNDLE_SCHEMA,
  KSL2_FORMAT_HEADER,
  SupplyChainRefusalError,
  cidv1FromSha256Hex,
  computeLockDigest,
  computeModuleDigest,
  createCanonicalDualIsaArtifacts,
  createCanonicalFixture,
  createFederatedTrustRoot,
  formatKsl2Lines,
  generateEphemeralEd25519KeyPair,
  generateSbomLedger,
  isValidCidV1,
  packCarV2Bundle,
  packReleaseEnvelope,
  parseCidV1,
  resolveAndGenerateLockfile,
  revokePublisherKey,
  rotatePublisherKey,
  runCanonicalNegativeControls,
  runCli,
  runExtendedCli,
  runFederatedEnvelopeNegativeControls,
  runSignedNegativeControls,
  satisfiesConstraint,
  sealPackageManifest,
  sha256Hex,
  signPackageBundle,
  unpackCarV2Bundle,
  unpackReleaseEnvelopeCarV2,
  verifyLockedSupplyChain,
  verifySignedBundle,
  verifySignedReleaseEnvelope,
  type Ksl2PackageLockfile,
  type RefusalCode,
  type SignedPackageBundle,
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

describe("Kotoba DefCID / KSL2 Package Registry — Ed25519 Signing, CARv2 Offline Bundle & SBOM", () => {
  it("signs and verifies package bundles with real ephemeral Ed25519 keys and passes all 4 signed negative controls", () => {
    const fx = createCanonicalFixture();
    const kp = generateEphemeralEd25519KeyPair("ed25519:kotoba-ephemeral-unit");
    const signed = signPackageBundle(fx, kp.keyId, kp.privateKeyPem);
    assert.equal(signed.schema, KOTOBA_SIGNED_BUNDLE_SCHEMA);
    assert.equal(signed.algorithm, "Ed25519");
    assert.equal(signed.keyId, kp.keyId);
    assert.equal(isValidCidV1(signed.payloadCid), true);

    const verified = verifySignedBundle(signed, {
      trustedKeys: { [kp.keyId]: kp.publicKeyPem },
    });
    assert.equal(verified.ok, true);
    assert.equal(verified.keyId, kp.keyId);
    assert.equal(verified.receipt.ok, true);

    // Negative controls: tampered payload, untrusted keyId, revoked keyId, bad Ed25519 sig
    const negs = runSignedNegativeControls();
    assert.equal(negs.length, 4);
    for (const c of negs) {
      assert.equal(c.refused, true, `${c.id} must be refused`);
      assert.equal(c.matched, true, `${c.id}: expected ${c.expectedCode}, got ${c.actualCode}`);
    }

    // CLI --sign / --verify-sig round-trip with temp files (ephemeral key only, cleaned up in finally)
    const tmp = mkdtempSync(join(tmpdir(), "kotoba-ed25519-test-"));
    try {
      const privPath = join(tmp, "ephemeral.key.pem");
      const pubPath = join(tmp, "ephemeral.pub.pem");
      const signedPath = join(tmp, "signed.json");
      writeFileSync(privPath, kp.privateKeyPem, "utf8");
      writeFileSync(pubPath, kp.publicKeyPem, "utf8");

      const signRes = runExtendedCli(
        ["--sign", "--key-id", kp.keyId, "--key-file", privPath, "--out", signedPath],
        REPO_ROOT,
      );
      assert.equal(signRes.exitCode, 0);

      const verOk = runExtendedCli(["--verify-sig", "--input", signedPath, "--pubkey-file", pubPath], REPO_ROOT);
      assert.equal(verOk.exitCode, 0);

      const verRevoked = runExtendedCli(
        ["--verify-sig", "--input", signedPath, "--pubkey-file", pubPath, "--revoked", kp.keyId],
        REPO_ROOT,
      );
      assert.equal(verRevoked.exitCode, 1);
      assert.equal(
        (verRevoked.output as { refusal?: { code?: string } }).refusal?.code,
        "REVOKED_SIGNER_KEY",
      );

      // Self-contained --verify-sig mode
      const selfVer = runExtendedCli(["--verify-sig"], REPO_ROOT);
      assert.equal(selfVer.exitCode, 0);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });

  it("packs and unpacks byte-reproducible CARv2 offline bundles and refuses any tampered byte", () => {
    const fx = createCanonicalFixture();
    const pack1 = packCarV2Bundle(fx);
    const pack2 = packCarV2Bundle(fx);
    assert.equal(pack1.schema, KOTOBA_CARV2_SCHEMA);
    assert.equal(pack1.carSha256, pack2.carSha256);
    assert.equal(pack1.carCid, pack2.carCid);
    assert.equal(pack1.rootCid, pack2.rootCid);
    assert.deepEqual(pack1.bytes, pack2.bytes);
    assert.equal(pack1.blockCount, 4); // 1 root bundle + 3 verified module source blocks

    const unpacked = unpackCarV2Bundle(pack1.bytes);
    assert.equal(unpacked.ok, true);
    assert.equal(unpacked.rootCid, pack1.rootCid);
    assert.equal(unpacked.carSha256, pack1.carSha256);
    assert.equal(unpacked.blockCount, 4);

    // Pack & unpack a signed bundle inside CARv2
    const kp = generateEphemeralEd25519KeyPair("ed25519:kotoba-carv2-signer");
    const signed = signPackageBundle(fx, kp.keyId, kp.privateKeyPem);
    const signedCar = packCarV2Bundle(signed);
    const unpackedSigned = unpackCarV2Bundle(signedCar.bytes);
    assert.equal(unpackedSigned.isSigned, true);
    const verAfterCar = verifySignedBundle(unpackedSigned.bundle as SignedPackageBundle, {
      trustedKeys: { [kp.keyId]: kp.publicKeyPem },
    });
    assert.equal(verAfterCar.ok, true);

    // Tamper CARv2 pragma -> INVALID_CARV2_HEADER
    const badHeader = new Uint8Array(pack1.bytes);
    badHeader[0] = badHeader[0]! ^ 0x01;
    assertRefusal(() => unpackCarV2Bundle(badHeader), "INVALID_CARV2_HEADER");

    // Tamper final payload byte inside CARv2 -> CARV2_SECTION_TAMPERED
    const badBody = new Uint8Array(pack1.bytes);
    badBody[badBody.length - 1] = badBody[badBody.length - 1]! ^ 0xff;
    assertRefusal(() => unpackCarV2Bundle(badBody), "CARV2_SECTION_TAMPERED");

    // CLI --pack / --unpack round-trip
    const tmp = mkdtempSync(join(tmpdir(), "kotoba-carv2-cli-"));
    try {
      const carPath = join(tmp, "bundle.car");
      const outJson = join(tmp, "unpacked.json");
      const cliPack = runExtendedCli(["--pack", "--out", carPath], REPO_ROOT);
      assert.equal(cliPack.exitCode, 0);
      const cliUnpack = runExtendedCli(["--unpack", "--input", carPath, "--out", outJson], REPO_ROOT);
      assert.equal(cliUnpack.exitCode, 0);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });

  it("emits deterministic CycloneDX/SLSA-aligned capability & provenance SBOM via --audit and --sbom", () => {
    const fx = createCanonicalFixture();
    const sbom1 = generateSbomLedger(fx, { repoRoot: REPO_ROOT });
    const sbom2 = generateSbomLedger(fx, { repoRoot: REPO_ROOT });
    assert.equal(sbom1.schema, KOTOBA_SBOM_SCHEMA);
    assert.equal(sbom1.bomFormat, "CycloneDX");
    assert.equal(sbom1.specVersion, "1.5");
    assert.equal(sbom1.slsaProvenanceVersion, "https://slsa.dev/provenance/v1");
    assert.equal(sbom1.components.length, 3);
    assert.equal(sbom1.slsaSummary.capabilityEscalations, 0);
    assert.equal(sbom1.slsaSummary.hermeticPinsVerified, true);
    assert.equal(sbom1.digest.sha256, sbom2.digest.sha256);
    assert.equal(sbom1.digest.cidv1, sbom2.digest.cidv1);

    const cliAudit = runExtendedCli(["--audit"], REPO_ROOT);
    const cliSbom = runExtendedCli(["--sbom"], REPO_ROOT);
    assert.equal(cliAudit.exitCode, 0);
    assert.equal(cliSbom.exitCode, 0);
    assert.deepEqual(cliAudit.output, cliSbom.output);
  });
});

describe("Kotoba Federated Multi-Publisher Registry & Dual-ISA Signed Release Envelopes", () => {
  it("verifies 2-of-3 quorum dual-ISA (x86_64-linux + darwin-arm64) envelopes and CARv2 round-trips", () => {
    const fx = createCanonicalFixture();
    const targets = createCanonicalDualIsaArtifacts(fx.lockfile);
    assert.equal(targets.length, 2);

    const kA = generateEphemeralEd25519KeyPair("ed25519:pub-alpha:k1");
    const kB = generateEphemeralEd25519KeyPair("ed25519:pub-beta:k1");
    const kC = generateEphemeralEd25519KeyPair("ed25519:pub-gamma:k1");

    const trustRoot = createFederatedTrustRoot({
      rootEpoch: 1,
      quorumThreshold: 2,
      keys: [
        { keyId: kA.keyId, publisherId: "pub-alpha", algorithm: "Ed25519", publicKeyPem: kA.publicKeyPem, epoch: 1, status: "active" },
        { keyId: kB.keyId, publisherId: "pub-beta", algorithm: "Ed25519", publicKeyPem: kB.publicKeyPem, epoch: 1, status: "active" },
        { keyId: kC.keyId, publisherId: "pub-gamma", algorithm: "Ed25519", publicKeyPem: kC.publicKeyPem, epoch: 1, status: "active" },
      ],
    });
    assert.equal(trustRoot.schema, KOTOBA_FEDERATED_TRUST_ROOT_SCHEMA);
    assert.equal(isValidCidV1(trustRoot.rootCid), true);

    const packed1 = packReleaseEnvelope({
      bundle: fx,
      targets,
      signers: [
        { keyId: kA.keyId, publisherId: "pub-alpha", privateKey: kA.privateKeyPem },
        { keyId: kB.keyId, publisherId: "pub-beta", privateKey: kB.privateKeyPem },
      ],
    });
    const packed2 = packReleaseEnvelope({
      bundle: fx,
      targets,
      signers: [
        { keyId: kA.keyId, publisherId: "pub-alpha", privateKey: kA.privateKeyPem },
        { keyId: kB.keyId, publisherId: "pub-beta", privateKey: kB.privateKeyPem },
      ],
    });
    assert.equal(packed1.envelope.schema, KOTOBA_RELEASE_ENVELOPE_SCHEMA);
    assert.equal(packed1.envelope.payloadDagCborCid, packed2.envelope.payloadDagCborCid);
    assert.equal(packed1.carV2.carSha256, packed2.carV2.carSha256);
    assert.equal(packed1.carV2.blockCount, 3); // envelope root + 2 ISA binaries

    const unpacked = unpackReleaseEnvelopeCarV2(packed1.carV2.bytes);
    assert.equal(unpacked.ok, true);
    assert.equal(unpacked.carSha256, packed1.carV2.carSha256);

    const receipt = verifySignedReleaseEnvelope(unpacked.envelope, trustRoot, {
      artifactBytesByTarget: unpacked.artifactBytesByTarget,
    });
    assert.equal(receipt.schema, KOTOBA_RELEASE_ENVELOPE_RECEIPT_SCHEMA);
    assert.equal(receipt.ok, true);
    assert.equal(receipt.verifiedSigners, 2);
    assert.deepEqual(receipt.verifiedPublishers, ["pub-alpha", "pub-beta"]);
    assert.deepEqual(receipt.targetsVerified, ["darwin-arm64", "x86_64-linux"]);
    assert.equal(isValidCidV1(receipt.receiptDagCborCid), true);
  });

  it("enforces cryptographic key rotation proofs, revokes old keys fail-closed, and passes 9 negative controls", () => {
    const fx = createCanonicalFixture();
    const targets = createCanonicalDualIsaArtifacts(fx.lockfile);
    const kA = generateEphemeralEd25519KeyPair("ed25519:pub-alpha:k1");
    const kB = generateEphemeralEd25519KeyPair("ed25519:pub-beta:k1");
    const kC = generateEphemeralEd25519KeyPair("ed25519:pub-gamma:k1");
    const kB2 = generateEphemeralEd25519KeyPair("ed25519:pub-beta:k2");

    const rootV1 = createFederatedTrustRoot({
      rootEpoch: 1,
      quorumThreshold: 2,
      keys: [
        { keyId: kA.keyId, publisherId: "pub-alpha", algorithm: "Ed25519", publicKeyPem: kA.publicKeyPem, epoch: 1, status: "active" },
        { keyId: kB.keyId, publisherId: "pub-beta", algorithm: "Ed25519", publicKeyPem: kB.publicKeyPem, epoch: 1, status: "active" },
        { keyId: kC.keyId, publisherId: "pub-gamma", algorithm: "Ed25519", publicKeyPem: kC.publicKeyPem, epoch: 1, status: "active" },
      ],
    });

    // Wrong signing key for rotation must fail closed
    assertRefusal(
      () =>
        rotatePublisherKey(rootV1, {
          oldKeyId: kB.keyId,
          newKeyId: kB2.keyId,
          newPublicKeyPem: kB2.publicKeyPem,
          oldPrivateKey: kA.privateKeyPem,
        }),
      "KEY_ROTATION_INVALID",
    );

    const { trustRoot: rootV2, rotationReceipt } = rotatePublisherKey(rootV1, {
      oldKeyId: kB.keyId,
      newKeyId: kB2.keyId,
      newPublicKeyPem: kB2.publicKeyPem,
      revokeOldKey: true,
      oldPrivateKey: kB.privateKeyPem,
    });
    assert.equal(rotationReceipt.schema, KOTOBA_KEY_ROTATION_SCHEMA);
    assert.equal(rootV2.rootEpoch, 2);
    assert.equal(isValidCidV1(rotationReceipt.receiptCid), true);

    // Envelope signed by revoked old key fails closed under rootV2
    const oldPacked = packReleaseEnvelope({
      bundle: fx,
      targets,
      signers: [
        { keyId: kA.keyId, publisherId: "pub-alpha", privateKey: kA.privateKeyPem },
        { keyId: kB.keyId, publisherId: "pub-beta", privateKey: kB.privateKeyPem },
      ],
    });
    assertRefusal(() => verifySignedReleaseEnvelope(oldPacked.envelope, rootV2), "REVOKED_SIGNER_KEY");

    // Envelope signed by new rotated key verifies cleanly under rootV2
    const newPacked = packReleaseEnvelope({
      bundle: fx,
      targets,
      signers: [
        { keyId: kA.keyId, publisherId: "pub-alpha", privateKey: kA.privateKeyPem },
        { keyId: kB2.keyId, publisherId: "pub-beta", privateKey: kB2.privateKeyPem },
      ],
    });
    const receiptV2 = verifySignedReleaseEnvelope(newPacked.envelope, rootV2);
    assert.equal(receiptV2.ok, true);
    assert.deepEqual(receiptV2.verifiedKeyIds, [kA.keyId, kB2.keyId]);

    // Revoking active key drops quorum / marks key revoked
    const rootV3 = revokePublisherKey(rootV2, kB2.keyId);
    assertRefusal(() => verifySignedReleaseEnvelope(newPacked.envelope, rootV3), "REVOKED_SIGNER_KEY");

    // All 9 federated negative controls
    const negs = runFederatedEnvelopeNegativeControls();
    assert.equal(negs.length, 9);
    for (const c of negs) {
      assert.equal(c.refused, true, `${c.id} must be refused`);
      assert.equal(c.matched, true, `${c.id}: expected ${c.expectedCode}, got ${c.actualCode}`);
    }

    // CLI --pack-envelope & --verify-envelope CARv2 round-trip and tamper check
    const tmp = mkdtempSync(join(tmpdir(), "kotoba-fed-env-cli-"));
    try {
      const carPath = join(tmp, "release-envelope.car");
      const rootPath = join(tmp, "trust-root.json");
      const packCli = runExtendedCli(
        ["--pack-envelope", "--out", carPath, "--trust-root-out", rootPath],
        REPO_ROOT,
      );
      assert.equal(packCli.exitCode, 0);

      const verCli = runExtendedCli(
        ["--verify-envelope", "--input", carPath, "--trust-root", rootPath],
        REPO_ROOT,
      );
      assert.equal(verCli.exitCode, 0);

      // Revoking key via CLI --revoked refuses cleanly
      const verRevCli = runExtendedCli(
        ["--verify-envelope", "--input", carPath, "--trust-root", rootPath, "--revoked", "ed25519:pub-beta:k1"],
        REPO_ROOT,
      );
      assert.equal(verRevCli.exitCode, 1);

      // Self-contained --verify-envelope
      const selfEnv = runExtendedCli(["--verify-envelope"], REPO_ROOT);
      assert.equal(selfEnv.exitCode, 0);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });
});
