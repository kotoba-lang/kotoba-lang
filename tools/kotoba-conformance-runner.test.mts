import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

import {
  KOTOBA_CONFORMANCE_RECEIPT_SCHEMA,
  detectPlatformTag,
  encodeCanonicalDagCbor,
  runCli,
  runConformanceMatrix,
  verifyConformanceReceiptDigest,
  type ConformanceReceipt,
} from "./kotoba-conformance-runner.mts";
import { isValidCidV1, isValidSha256Hex } from "./kotoba-pkg-registry.mts";

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");

describe("Kotoba Deterministic Conformance Matrix Runner", () => {
  it("normalizes host platform tags cleanly for darwin-arm64 and x86_64-linux", () => {
    assert.equal(detectPlatformTag("darwin", "arm64"), "darwin-arm64");
    assert.equal(detectPlatformTag("linux", "x64"), "x86_64-linux");
    assert.equal(detectPlatformTag("linux", "arm64"), "aarch64-linux");
  });

  it("encodes canonical DAG-CBOR deterministically regardless of JS map key insertion order", () => {
    const b1 = encodeCanonicalDagCbor({ aa: [1, -100, true, false, null], b: 2, a: "hi" });
    const b2 = encodeCanonicalDagCbor({ a: "hi", b: 2, aa: [1, -100, true, false, null] });
    assert.deepEqual(b1, b2);
    // Map(3)=0xA3, key "a" (len 1) first -> 0x61 0x61
    assert.equal(b1[0], 0xa3);
    assert.equal(b1[1], 0x61);
    assert.equal(b1[2], 0x61);
  });

  it("runs full positive + negative conformance matrix and emits byte-identical DAG-CBOR/SHA-256 receipts", async () => {
    const r1 = await runConformanceMatrix({ repoRoot: REPO_ROOT, mode: "dry-run", platform: "darwin-arm64" });
    const r2 = await runConformanceMatrix({ repoRoot: REPO_ROOT, mode: "dry-run", platform: "darwin-arm64" });
    const rLinux = await runConformanceMatrix({ repoRoot: REPO_ROOT, mode: "dry-run", platform: "x86_64-linux" });

    assert.equal(r1.schema, KOTOBA_CONFORMANCE_RECEIPT_SCHEMA);
    assert.equal(r1.ok, true);
    assert.equal(r1.totals.failedChecks, 0);
    assert.ok(r1.totals.positiveChecks >= 9);
    assert.ok(r1.totals.negativeChecks >= 10);
    assert.equal(r1.domains.pkgRegistry.ok, true);
    assert.equal(r1.domains.pkgRegistry.canonicalNegativeControlsPassed, 13);
    assert.equal(r1.domains.pkgRegistry.signedNegativeControlsPassed, 4);
    assert.equal(r1.domains.fmtLint.ok, true);
    assert.equal(r1.domains.fmtLint.errorCount, 0);
    assert.equal(r1.domains.fmtLint.warnCount, 0);
    assert.ok(r1.domains.fmtLint.filesChecked >= 24);
    assert.equal(r1.domains.nativeInventory.ok, true);
    assert.ok(r1.domains.nativeInventory.registeredTestSuites >= 24);
    assert.equal(r1.domains.nativeInventory.missingTestFiles.length, 0);
    assert.equal(r1.domains.asyncIoHost.ok, true);
    assert.equal(r1.domains.asyncIoHost.secretsExposed, 0);
    assert.equal(r1.domains.asyncIoHost.cleanupVerified, true);
    assert.ok(r1.domains.asyncIoHost.totalChecks >= 11);
    assert.equal(r1.domains.asyncIoHost.passedChecks, r1.domains.asyncIoHost.totalChecks);

    // Byte-identical DAG-CBOR & SHA-256 determinism for same platform
    assert.equal(isValidSha256Hex(r1.digest.dagCborSha256), true);
    assert.equal(isValidCidV1(r1.digest.dagCborCid), true);
    assert.equal(r1.digest.dagCborSha256, r2.digest.dagCborSha256);
    assert.equal(r1.digest.dagCborCid, r2.digest.dagCborCid);
    assert.equal(r1.digest.canonicalJsonSha256, r2.digest.canonicalJsonSha256);

    // Distinct platform tag changes the receipt digest deterministically
    assert.notEqual(r1.digest.dagCborSha256, rLinux.digest.dagCborSha256);
    assert.equal(verifyConformanceReceiptDigest(r1).ok, true);
    assert.equal(verifyConformanceReceiptDigest(rLinux).ok, true);
  });

  it("supports CLI --dry-run and --verify and fails closed on tampered receipt input", async () => {
    const dry = await runCli(["--dry-run"], REPO_ROOT);
    assert.equal(dry.exitCode, 0);
    assert.equal(dry.receipt.ok, true);

    const ver = await runCli(["--verify"], REPO_ROOT);
    assert.equal(ver.exitCode, 0);
    assert.equal(ver.receipt.ok, true);

    const tmp = mkdtempSync(join(tmpdir(), "kotoba-conf-test-"));
    try {
      const validPath = join(tmp, "valid-receipt.json");
      writeFileSync(validPath, JSON.stringify(dry.receipt, null, 2), "utf8");
      const verValid = await runCli(["--verify", "--input", validPath], REPO_ROOT);
      assert.equal(verValid.exitCode, 0);

      const tampered: ConformanceReceipt = {
        ...(dry.receipt as ConformanceReceipt),
        platform: "tampered-os",
      };
      const tamperedPath = join(tmp, "tampered-receipt.json");
      writeFileSync(tamperedPath, JSON.stringify(tampered, null, 2), "utf8");
      const verTampered = await runCli(["--verify", "--input", tamperedPath], REPO_ROOT);
      assert.equal(verTampered.exitCode, 1);
      assert.equal(verTampered.receipt.ok, false);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });
});
