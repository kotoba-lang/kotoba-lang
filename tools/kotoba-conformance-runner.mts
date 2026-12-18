#!/usr/bin/env node
// Deterministic Kotoba Wave 6 Conformance Matrix Runner (KOTOBA-1045, KOTOBA-987, KOTOBA-989).
//
// Runs positive + negative conformance suites across:
//   1. DefCID / KSL2 Package Registry (--dry-run, 13 canonical negative controls,
//      Ed25519 signed bundle + 4 signed negative controls, CARv2 pack/unpack +
//      tamper controls, CycloneDX/SLSA SBOM provenance ledger)
//   2. Canonical Formatter & Static Linter across all native/src/kotoba/lang/*.kotoba
//      plus negative lint refusal controls (KTB-L001/L003/L004/L007)
//   3. native/native.json inventory & SHA-256 pin verification (24/24 native suites)
//   4. Live Non-Blocking Capability-Scoped Async Host I/O self-test (real temp FS,
//      real ephemeral loopback HTTP, Green-Cross egress-off/SSRF/symlink-escape/
//      nursery fail-fast negative controls, ADR-0093 header redaction)
//
// Emits a deterministic DAG-CBOR + SHA-256 + CIDv1 receipt tagged with the host
// platform (`darwin-arm64` / `x86_64-linux`). Pure Node 26 native TypeScript (.mts),
// zero external npm dependencies, fail-closed on any conformance regression.
//
// Usage:
//   node tools/kotoba-conformance-runner.mts --dry-run
//   node tools/kotoba-conformance-runner.mts --verify [--input <receipt.json>]
//   node tools/kotoba-conformance-runner.mts --dry-run --platform darwin-arm64
//   node --test tools/kotoba-conformance-runner.test.mts

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import {
  CODEC_DAG_CBOR,
  SupplyChainRefusalError,
  auditNativeJsonPins,
  canonicalJson,
  cidv1FromSha256Hex,
  createCanonicalDualIsaArtifacts,
  createCanonicalFixture,
  createFederatedTrustRoot,
  generateEphemeralEd25519KeyPair,
  generateSbomLedger,
  isValidCidV1,
  isValidSha256Hex,
  packCarV2Bundle,
  packReleaseEnvelope,
  rotatePublisherKey,
  runCanonicalNegativeControls,
  runCli as runPkgRegistryCli,
  runFederatedEnvelopeNegativeControls,
  runSignedNegativeControls,
  sha256Hex,
  signPackageBundle,
  unpackCarV2Bundle,
  unpackReleaseEnvelopeCarV2,
  verifySignedBundle,
  verifySignedReleaseEnvelope,
  type SignedPackageBundle,
} from "./kotoba-pkg-registry.mts";
import { lintKotoba } from "./kotoba-fmt-lint.mts";
import { runAsyncIoSelfTest } from "./kotoba-async-io-host.mts";
import {
  SONZAI_CID_KINDS,
  SonzaiStore,
  SonzaiValidationError,
  parseOntologyModule,
  parsePureSForms,
  validateCidSlot,
  validateSonzaiValue,
} from "./sonzai-sdk.mts";
import { runCodegenCli } from "./sonzai-codegen.mts";
import { checkD6SloReadiness } from "./kotoba-d6-slo-kit.mts";

export const KOTOBA_CONFORMANCE_RECEIPT_SCHEMA = "kotoba.conformance-matrix.receipt.v1";
export const KOTOBA_DUAL_ISA_CONFORMANCE_SCHEMA = "kotoba.conformance-dual-isa.receipt.v1";

export type PlatformTag = "darwin-arm64" | "x86_64-linux" | string;

export interface ConformanceCheckRow {
  readonly id: string;
  readonly domain:
    | "pkg-registry"
    | "fmt-lint"
    | "native-inventory"
    | "async-io-host"
    | "sonzai-sdk"
    | "sonzai-codegen"
    | "d6-slo-kit";
  readonly polarity: "positive" | "negative";
  readonly ok: boolean;
  readonly detail: string;
}

export interface ConformanceReceiptBody {
  readonly schema: typeof KOTOBA_CONFORMANCE_RECEIPT_SCHEMA;
  readonly mode: "dry-run" | "verify";
  readonly platform: PlatformTag;
  readonly ok: boolean;
  readonly totals: {
    readonly totalChecks: number;
    readonly positiveChecks: number;
    readonly negativeChecks: number;
    readonly passedChecks: number;
    readonly failedChecks: number;
  };
  readonly domains: {
    readonly pkgRegistry: {
      readonly ok: boolean;
      readonly dryRunReceiptSha256: string;
      readonly dryRunReceiptCid: string;
      readonly canonicalNegativeControlsPassed: number;
      readonly canonicalNegativeControlsTotal: number;
      readonly signedNegativeControlsPassed: number;
      readonly signedNegativeControlsTotal: number;
      readonly carV2Sha256: string;
      readonly carV2Cid: string;
      readonly carV2BlockCount: number;
      readonly sbomDigestSha256: string;
      readonly sbomDigestCid: string;
      readonly dualIsaEnvelopePayloadCid: string;
      readonly federatedNegativeControlsPassed: number;
      readonly federatedNegativeControlsTotal: number;
      readonly keyRotationVerified: boolean;
    };
    readonly fmtLint: {
      readonly ok: boolean;
      readonly sourceDir: "native/src/kotoba/lang";
      readonly filesChecked: number;
      readonly errorCount: number;
      readonly warnCount: number;
      readonly negativeControlsPassed: number;
      readonly negativeControlsTotal: number;
    };
    readonly nativeInventory: {
      readonly ok: boolean;
      readonly nativeJsonPath: "native/native.json";
      readonly amuRevision: string;
      readonly amuFileCount: number;
      readonly libraryFileCount: number;
      readonly registeredTestSuites: number;
      readonly missingTestFiles: readonly string[];
      readonly allPinsValidSha256: boolean;
      readonly testsDigestSha256: string;
    };
    readonly asyncIoHost: {
      readonly ok: boolean;
      readonly selfTestReceiptSha256: string;
      readonly selfTestReceiptCid: string;
      readonly totalChecks: number;
      readonly positiveChecks: number;
      readonly negativeChecks: number;
      readonly passedChecks: number;
      readonly secretsExposed: number;
      readonly cleanupVerified: boolean;
    };
    readonly sonzaiSdk: {
      readonly ok: boolean;
      readonly sonzaiOntologyCid: string;
      readonly maturityOntologyCid: string;
      readonly cidKindsCount: number;
      readonly positiveChecksPassed: number;
      readonly negativeControlsPassed: number;
      readonly negativeControlsTotal: number;
    };
    readonly sonzaiCodegen: {
      readonly ok: boolean;
      readonly sonzaiCid: string;
      readonly maturityCid: string;
      readonly checkedPathsCount: number;
      readonly driftedPathsCount: number;
    };
    readonly d6SloKit: {
      readonly ok: boolean;
      readonly ontologyCid: string;
      readonly externalUserValidation: number;
      readonly ecosystemProductionSlo: number;
      readonly d6RequiresOwner: boolean;
      readonly sloRequiresOwner: boolean;
      readonly negativeControlsPassed: number;
      readonly negativeControlsTotal: number;
      readonly receiptCid: string;
    };
  };
  readonly checks: readonly ConformanceCheckRow[];
}

export interface ConformanceReceipt extends ConformanceReceiptBody {
  readonly digest: {
    readonly dagCborByteLength: number;
    readonly dagCborSha256: string;
    readonly dagCborCid: string;
    readonly canonicalJsonSha256: string;
  };
}

export interface DualIsaConformanceReceipt {
  readonly schema: typeof KOTOBA_DUAL_ISA_CONFORMANCE_SCHEMA;
  readonly mode: "dry-run" | "verify";
  readonly ok: boolean;
  readonly platforms: readonly ["darwin-arm64", "x86_64-linux"];
  readonly receipts: {
    readonly "darwin-arm64": ConformanceReceipt;
    readonly "x86_64-linux": ConformanceReceipt;
  };
  readonly digest: {
    readonly dagCborByteLength: number;
    readonly dagCborSha256: string;
    readonly dagCborCid: string;
    readonly canonicalJsonSha256: string;
  };
}

// ── Platform Normalization ──────────────────────────────────────────────────

export function detectPlatformTag(
  platform: string = process.platform,
  arch: string = process.arch,
): PlatformTag {
  if (platform === "darwin" && arch === "arm64") return "darwin-arm64";
  if (platform === "linux" && arch === "x64") return "x86_64-linux";
  if (platform === "linux" && arch === "arm64") return "aarch64-linux";
  if (platform === "darwin" && arch === "x64") return "x86_64-darwin";
  return `${arch}-${platform}`;
}

// ── Canonical RFC 8949 / IPLD DAG-CBOR Encoder (deterministic bytes) ────────

function encodeCborHead(major: number, arg: number): number[] {
  const m = major << 5;
  if (arg < 24) return [m | arg];
  if (arg < 256) return [m | 24, arg];
  if (arg < 65536) return [m | 25, (arg >>> 8) & 0xff, arg & 0xff];
  if (arg < 4294967296) {
    return [m | 26, (arg >>> 24) & 0xff, (arg >>> 16) & 0xff, (arg >>> 8) & 0xff, arg & 0xff];
  }
  const big = BigInt(arg);
  return [
    m | 27,
    Number((big >> 56n) & 0xffn),
    Number((big >> 48n) & 0xffn),
    Number((big >> 40n) & 0xffn),
    Number((big >> 32n) & 0xffn),
    Number((big >> 24n) & 0xffn),
    Number((big >> 16n) & 0xffn),
    Number((big >> 8n) & 0xffn),
    Number(big & 0xffn),
  ];
}

function compareDagCborKeys(a: string, b: string): number {
  const ba = Buffer.from(a, "utf8");
  const bb = Buffer.from(b, "utf8");
  if (ba.length !== bb.length) return ba.length - bb.length;
  return Buffer.compare(ba, bb);
}

export function encodeCanonicalDagCbor(value: unknown): Uint8Array {
  const out: number[] = [];
  const write = (v: unknown): void => {
    if (v === null) {
      out.push(0xf6);
      return;
    }
    if (typeof v === "boolean") {
      out.push(v ? 0xf5 : 0xf4);
      return;
    }
    if (typeof v === "number") {
      if (!Number.isInteger(v)) {
        throw new Error(`DAG-CBOR conformance receipt only permits integers, got ${String(v)}`);
      }
      if (v >= 0) {
        out.push(...encodeCborHead(0, v));
      } else {
        out.push(...encodeCborHead(1, -1 - v));
      }
      return;
    }
    if (typeof v === "string") {
      const bytes = Buffer.from(v, "utf8");
      out.push(...encodeCborHead(3, bytes.length));
      for (let i = 0; i < bytes.length; i++) out.push(bytes[i]!);
      return;
    }
    if (Array.isArray(v)) {
      out.push(...encodeCborHead(4, v.length));
      for (const item of v) write(item);
      return;
    }
    if (typeof v === "object") {
      const rec = v as Record<string, unknown>;
      const keys = Object.keys(rec)
        .filter((k) => rec[k] !== undefined)
        .sort(compareDagCborKeys);
      out.push(...encodeCborHead(5, keys.length));
      for (const k of keys) {
        const kb = Buffer.from(k, "utf8");
        out.push(...encodeCborHead(3, kb.length));
        for (let i = 0; i < kb.length; i++) out.push(kb[i]!);
        write(rec[k]);
      }
      return;
    }
    throw new Error(`Unsupported value in DAG-CBOR encoder: ${typeof v}`);
  };
  write(value);
  return Uint8Array.from(out);
}

export function sealConformanceReceipt(body: ConformanceReceiptBody): ConformanceReceipt {
  const dagCborBytes = encodeCanonicalDagCbor(body);
  const dagCborSha256 = sha256Hex(dagCborBytes);
  const dagCborCid = cidv1FromSha256Hex(dagCborSha256, CODEC_DAG_CBOR);
  const canonicalJsonSha256 = sha256Hex(canonicalJson(body));
  return {
    ...body,
    digest: {
      dagCborByteLength: dagCborBytes.length,
      dagCborSha256,
      dagCborCid,
      canonicalJsonSha256,
    },
  };
}

export function verifyConformanceReceiptDigest(receipt: ConformanceReceipt): {
  readonly ok: boolean;
  readonly reason?: string;
} {
  if (!receipt || receipt.schema !== KOTOBA_CONFORMANCE_RECEIPT_SCHEMA || !receipt.digest) {
    return { ok: false, reason: "Invalid conformance receipt schema or missing digest" };
  }
  const { digest, ...body } = receipt;
  const recomputed = sealConformanceReceipt(body).digest;
  if (
    digest.dagCborByteLength !== recomputed.dagCborByteLength ||
    digest.dagCborSha256 !== recomputed.dagCborSha256 ||
    digest.dagCborCid !== recomputed.dagCborCid ||
    digest.canonicalJsonSha256 !== recomputed.canonicalJsonSha256
  ) {
    return { ok: false, reason: "Conformance receipt DAG-CBOR/SHA-256 digest mismatch" };
  }
  if (!isValidSha256Hex(digest.dagCborSha256) || !isValidCidV1(digest.dagCborCid)) {
    return { ok: false, reason: "Conformance receipt digest format invalid" };
  }
  return { ok: true };
}

// ── Domain Runners ──────────────────────────────────────────────────────────

function runPkgRegistryDomain(repoRoot: string): {
  summary: ConformanceReceiptBody["domains"]["pkgRegistry"];
  checks: ConformanceCheckRow[];
} {
  const checks: ConformanceCheckRow[] = [];

  // 1. --dry-run (canonical diamond resolution + 13 negative controls + native.json pins)
  const dryRes = runPkgRegistryCli(["--dry-run"], repoRoot);
  const canonicalNegs = runCanonicalNegativeControls();
  const canonicalNegPassed = canonicalNegs.filter((c) => c.matched).length;
  checks.push({
    id: "pkg-registry.pos.dry-run",
    domain: "pkg-registry",
    polarity: "positive",
    ok: dryRes.exitCode === 0 && dryRes.receipt.ok === true,
    detail: `resolved=${dryRes.receipt.resolvedPackageCount} cid=${dryRes.receipt.digest.cidv1}`,
  });
  checks.push({
    id: "pkg-registry.neg.canonical-13-controls",
    domain: "pkg-registry",
    polarity: "negative",
    ok: canonicalNegPassed === canonicalNegs.length && canonicalNegs.length === 13,
    detail: `matched=${canonicalNegPassed}/${canonicalNegs.length}`,
  });

  // 2. Ed25519 sign + verify + 4 negative controls (ephemeral in-memory key only)
  const fx = createCanonicalFixture();
  const kp = generateEphemeralEd25519KeyPair("ed25519:kotoba-conformance-ephemeral");
  const signed = signPackageBundle(fx, kp.keyId, kp.privateKeyPem);
  const sigVerified = verifySignedBundle(signed, { trustedKeys: { [kp.keyId]: kp.publicKeyPem } });
  const signedNegs = runSignedNegativeControls();
  const signedNegPassed = signedNegs.filter((c) => c.matched).length;
  checks.push({
    id: "pkg-registry.pos.ed25519-sign-verify",
    domain: "pkg-registry",
    polarity: "positive",
    ok: sigVerified.ok === true && sigVerified.keyId === kp.keyId,
    detail: `algorithm=Ed25519 payloadCid=${sigVerified.payloadCid}`,
  });
  checks.push({
    id: "pkg-registry.neg.ed25519-4-controls",
    domain: "pkg-registry",
    polarity: "negative",
    ok: signedNegPassed === signedNegs.length && signedNegs.length === 4,
    detail: `matched=${signedNegPassed}/${signedNegs.length}`,
  });

  // 3. Deterministic CARv2 pack/unpack + signed CARv2 + tamper refusal
  const car1 = packCarV2Bundle(fx);
  const car2 = packCarV2Bundle(fx);
  const unpacked = unpackCarV2Bundle(car1.bytes);
  const signedCar = packCarV2Bundle(signed);
  const unpackedSigned = unpackCarV2Bundle(signedCar.bytes);
  const signedAfterCar = verifySignedBundle(unpackedSigned.bundle as SignedPackageBundle, {
    trustedKeys: { [kp.keyId]: kp.publicKeyPem },
  });
  const carDeterministic =
    car1.carSha256 === car2.carSha256 &&
    car1.carCid === car2.carCid &&
    unpacked.ok === true &&
    unpacked.rootCid === car1.rootCid &&
    signedAfterCar.ok === true;
  checks.push({
    id: "pkg-registry.pos.carv2-pack-unpack",
    domain: "pkg-registry",
    polarity: "positive",
    ok: carDeterministic,
    detail: `blocks=${car1.blockCount} bytes=${car1.byteLength} carCid=${car1.carCid}`,
  });

  let carTamperRefused = false;
  try {
    const tampered = new Uint8Array(car1.bytes);
    tampered[tampered.length - 1] = tampered[tampered.length - 1]! ^ 0xff;
    unpackCarV2Bundle(tampered);
  } catch (err) {
    carTamperRefused = err instanceof SupplyChainRefusalError && err.code === "CARV2_SECTION_TAMPERED";
  }
  checks.push({
    id: "pkg-registry.neg.carv2-tamper-refused",
    domain: "pkg-registry",
    polarity: "negative",
    ok: carTamperRefused,
    detail: carTamperRefused ? "refused=CARV2_SECTION_TAMPERED" : "unexpected-accept",
  });

  // 4. CycloneDX/SLSA SBOM provenance ledger determinism
  const sbom1 = generateSbomLedger(fx, { repoRoot, carSha256: car1.carSha256, carCid: car1.carCid });
  const sbom2 = generateSbomLedger(fx, { repoRoot, carSha256: car1.carSha256, carCid: car1.carCid });
  const sbomOk =
    sbom1.bomFormat === "CycloneDX" &&
    sbom1.digest.sha256 === sbom2.digest.sha256 &&
    sbom1.slsaSummary.capabilityEscalations === 0 &&
    sbom1.slsaSummary.hermeticPinsVerified === true;
  checks.push({
    id: "pkg-registry.pos.sbom-cyclonedx-slsa",
    domain: "pkg-registry",
    polarity: "positive",
    ok: sbomOk,
    detail: `components=${sbom1.components.length} sbomCid=${sbom1.digest.cidv1}`,
  });

  // 5. Federated multi-publisher 2-of-3 quorum + key rotation + dual-ISA envelope + 9 negative controls
  const dualTargets = createCanonicalDualIsaArtifacts(fx.lockfile);
  const kpAlpha = generateEphemeralEd25519KeyPair("ed25519:pub-alpha:k1");
  const kpBeta = generateEphemeralEd25519KeyPair("ed25519:pub-beta:k1");
  const kpGamma = generateEphemeralEd25519KeyPair("ed25519:pub-gamma:k1");
  const kpBeta2 = generateEphemeralEd25519KeyPair("ed25519:pub-beta:k2");

  const fedRootV1 = createFederatedTrustRoot({
    rootEpoch: 1,
    quorumThreshold: 2,
    keys: [
      { keyId: kpAlpha.keyId, publisherId: "pub-alpha", algorithm: "Ed25519", publicKeyPem: kpAlpha.publicKeyPem, epoch: 1, status: "active" },
      { keyId: kpBeta.keyId, publisherId: "pub-beta", algorithm: "Ed25519", publicKeyPem: kpBeta.publicKeyPem, epoch: 1, status: "active" },
      { keyId: kpGamma.keyId, publisherId: "pub-gamma", algorithm: "Ed25519", publicKeyPem: kpGamma.publicKeyPem, epoch: 1, status: "active" },
    ],
  });
  const packedEnv = packReleaseEnvelope({
    bundle: fx,
    targets: dualTargets,
    signers: [
      { keyId: kpAlpha.keyId, publisherId: "pub-alpha", privateKey: kpAlpha.privateKeyPem },
      { keyId: kpBeta.keyId, publisherId: "pub-beta", privateKey: kpBeta.privateKeyPem },
    ],
  });
  const unpackedEnv = unpackReleaseEnvelopeCarV2(packedEnv.carV2.bytes);
  const verifiedEnv = verifySignedReleaseEnvelope(unpackedEnv.envelope, fedRootV1, {
    artifactBytesByTarget: unpackedEnv.artifactBytesByTarget,
  });
  const rotatedFed = rotatePublisherKey(fedRootV1, {
    oldKeyId: kpBeta.keyId,
    newKeyId: kpBeta2.keyId,
    newPublicKeyPem: kpBeta2.publicKeyPem,
    revokeOldKey: true,
    oldPrivateKey: kpBeta.privateKeyPem,
  });
  const packedEnvV2 = packReleaseEnvelope({
    bundle: fx,
    targets: dualTargets,
    signers: [
      { keyId: kpAlpha.keyId, publisherId: "pub-alpha", privateKey: kpAlpha.privateKeyPem },
      { keyId: kpBeta2.keyId, publisherId: "pub-beta", privateKey: kpBeta2.privateKeyPem },
    ],
  });
  const verifiedEnvV2 = verifySignedReleaseEnvelope(packedEnvV2.envelope, rotatedFed.trustRoot, {
    artifactBytesByTarget: Object.fromEntries(dualTargets.map((t) => [t.target, t.bytes])),
  });
  const keyRotationVerified =
    verifiedEnv.ok &&
    verifiedEnvV2.ok &&
    verifiedEnv.payloadDagCborCid === verifiedEnvV2.payloadDagCborCid &&
    rotatedFed.trustRoot.rootEpoch === 2;
  checks.push({
    id: "pkg-registry.pos.federated-dual-isa-envelope-and-rotation",
    domain: "pkg-registry",
    polarity: "positive",
    ok: keyRotationVerified,
    detail: `payloadCid=${verifiedEnv.payloadDagCborCid} quorum=2/3 targets=${verifiedEnv.targetsVerified.join(",")}`,
  });

  const fedNegs = runFederatedEnvelopeNegativeControls();
  const fedNegPassed = fedNegs.filter((c) => c.matched).length;
  checks.push({
    id: "pkg-registry.neg.federated-envelope-9-controls",
    domain: "pkg-registry",
    polarity: "negative",
    ok: fedNegPassed === fedNegs.length && fedNegs.length === 9,
    detail: `matched=${fedNegPassed}/${fedNegs.length}`,
  });

  const ok = checks.every((c) => c.ok);
  return {
    summary: {
      ok,
      dryRunReceiptSha256: dryRes.receipt.digest.sha256,
      dryRunReceiptCid: dryRes.receipt.digest.cidv1,
      canonicalNegativeControlsPassed: canonicalNegPassed,
      canonicalNegativeControlsTotal: canonicalNegs.length,
      signedNegativeControlsPassed: signedNegPassed,
      signedNegativeControlsTotal: signedNegs.length,
      carV2Sha256: car1.carSha256,
      carV2Cid: car1.carCid,
      carV2BlockCount: car1.blockCount,
      sbomDigestSha256: sbom1.digest.sha256,
      sbomDigestCid: sbom1.digest.cidv1,
      dualIsaEnvelopePayloadCid: verifiedEnv.payloadDagCborCid,
      federatedNegativeControlsPassed: fedNegPassed,
      federatedNegativeControlsTotal: fedNegs.length,
      keyRotationVerified,
    },
    checks,
  };
}

function runFmtLintDomain(repoRoot: string): {
  summary: ConformanceReceiptBody["domains"]["fmtLint"];
  checks: ConformanceCheckRow[];
} {
  const checks: ConformanceCheckRow[] = [];
  const srcDir = join(repoRoot, "native", "src", "kotoba", "lang");
  const files = readdirSync(srcDir)
    .filter((f) => f.endsWith(".kotoba"))
    .sort()
    .map((f) => join(srcDir, f));

  let errorCount = 0;
  let warnCount = 0;
  for (const file of files) {
    const raw = readFileSync(file, "utf8");
    const res = lintKotoba(raw, {
      file: relative(repoRoot, file),
      includeFormatDrift: false,
    });
    errorCount += res.errorCount;
    warnCount += res.warnCount;
  }

  checks.push({
    id: "fmt-lint.pos.native-src-zero-errors-warns",
    domain: "fmt-lint",
    polarity: "positive",
    ok: files.length > 0 && errorCount === 0 && warnCount === 0,
    detail: `files=${files.length} errors=${errorCount} warns=${warnCount}`,
  });

  // Negative lint refusal controls (synthetic in-memory snippets)
  const negSnippets: readonly { id: string; expected: string; src: string }[] = [
    {
      id: "fmt-lint.neg.unbalanced-delimiter",
      expected: "KTB-L001",
      src: "(ns kotoba.neg.unbal)\n(defn f [x :i64] :i64 (+ x 1)\n",
    },
    {
      id: "fmt-lint.neg.ambient-capability",
      expected: "KTB-L003",
      src: "(ns kotoba.neg.amb (:capabilities [:ambient/all]))\n(defn f [] :i64 0)\n",
    },
    {
      id: "fmt-lint.neg.secret-literal",
      expected: "KTB-L004",
      src: "(ns kotoba.neg.sec)\n(defn f [] :string \"-----BEGIN PRIVATE" + " KEY-----\")\n",
    },
    {
      id: "fmt-lint.neg.legacy-script-marker",
      expected: "KTB-L007",
      src: "(ns kotoba.neg.legacy)\n(defn f [] :string \"#!/bin/sh\")\n",
    },
  ];

  let negPassed = 0;
  for (const sn of negSnippets) {
    const res = lintKotoba(sn.src, { file: `${sn.id}.kotoba`, includeFormatDrift: false });
    const caught = res.diagnostics.some((d) => d.code === sn.expected);
    if (caught) negPassed++;
    checks.push({
      id: sn.id,
      domain: "fmt-lint",
      polarity: "negative",
      ok: caught,
      detail: caught ? `detected=${sn.expected}` : `missed=${sn.expected}`,
    });
  }

  const ok = checks.every((c) => c.ok);
  return {
    summary: {
      ok,
      sourceDir: "native/src/kotoba/lang",
      filesChecked: files.length,
      errorCount,
      warnCount,
      negativeControlsPassed: negPassed,
      negativeControlsTotal: negSnippets.length,
    },
    checks,
  };
}

function runNativeInventoryDomain(repoRoot: string): {
  summary: ConformanceReceiptBody["domains"]["nativeInventory"];
  checks: ConformanceCheckRow[];
} {
  const checks: ConformanceCheckRow[] = [];
  const pinAudit = auditNativeJsonPins(repoRoot);
  const nativeJsonPath = join(repoRoot, "native", "native.json");
  const raw = JSON.parse(readFileSync(nativeJsonPath, "utf8")) as {
    tests?: string[];
  };
  const tests = Array.isArray(raw.tests) ? raw.tests : [];
  const missingTestFiles: string[] = [];
  const testFileHashes: { path: string; sha256: string }[] = [];

  for (const relPath of tests) {
    const abs = join(repoRoot, relPath);
    if (!existsSync(abs)) {
      missingTestFiles.push(relPath);
    } else {
      testFileHashes.push({ path: relPath, sha256: sha256Hex(readFileSync(abs)) });
    }
  }

  const testsDigestSha256 = sha256Hex(canonicalJson(testFileHashes));

  checks.push({
    id: "native-inventory.pos.sha256-pins-valid",
    domain: "native-inventory",
    polarity: "positive",
    ok: pinAudit.allPinsValidSha256 && pinAudit.amuFileCount >= 5 && pinAudit.libraryFileCount >= 2,
    detail: `amuFiles=${pinAudit.amuFileCount} libFiles=${pinAudit.libraryFileCount} rev=${pinAudit.amuRevision.slice(0, 12)}`,
  });
  checks.push({
    id: "native-inventory.pos.registered-tests-present",
    domain: "native-inventory",
    polarity: "positive",
    ok: tests.length >= 24 && missingTestFiles.length === 0,
    detail: `registered=${tests.length} missing=${missingTestFiles.length}`,
  });

  const wave6Suites = [
    "native/test/kotoba/lang/stdlib_async_io_runtime_test.kotoba",
    "native/test/kotoba/lang/stdlib_poly_merge_reduce_test.kotoba",
    "native/test/kotoba/lang/stdlib_capability_net_http_test.kotoba",
  ];
  const wave6Present = wave6Suites.every(
    (s) => tests.includes(s) && existsSync(join(repoRoot, s)),
  );
  checks.push({
    id: "native-inventory.pos.wave6-24-suites-present",
    domain: "native-inventory",
    polarity: "positive",
    ok: wave6Present,
    detail: `wave6Suites=${wave6Suites.length} present=${wave6Present}`,
  });

  const wave7Suites = [
    "native/test/kotoba/lang/sonzai_test.kotoba",
    "native/test/kotoba/lang/stdlib_dns_tls_envelope_test.kotoba",
  ];
  const wave7Present =
    tests.length >= 26 &&
    wave7Suites.every((s) => tests.includes(s) && existsSync(join(repoRoot, s)));
  checks.push({
    id: "native-inventory.pos.wave7-26-suites-present",
    domain: "native-inventory",
    polarity: "positive",
    ok: wave7Present,
    detail: `registered=${tests.length} wave7Suites=${wave7Suites.length} present=${wave7Present}`,
  });

  // Negative control: verify tampered receipt digest detection fails closed
  const dummyTamperCheck = verifyConformanceReceiptDigest({
    schema: KOTOBA_CONFORMANCE_RECEIPT_SCHEMA,
    mode: "dry-run",
    platform: "darwin-arm64",
    ok: true,
    totals: { totalChecks: 0, positiveChecks: 0, negativeChecks: 0, passedChecks: 0, failedChecks: 0 },
    domains: {} as ConformanceReceiptBody["domains"],
    checks: [],
    digest: {
      dagCborByteLength: 0,
      dagCborSha256: "0".repeat(64),
      dagCborCid: cidv1FromSha256Hex("0".repeat(64), CODEC_DAG_CBOR),
      canonicalJsonSha256: "0".repeat(64),
    },
  });
  checks.push({
    id: "native-inventory.neg.tampered-receipt-refused",
    domain: "native-inventory",
    polarity: "negative",
    ok: dummyTamperCheck.ok === false,
    detail: dummyTamperCheck.reason ?? "unexpected-accept",
  });

  const ok = checks.every((c) => c.ok);
  return {
    summary: {
      ok,
      nativeJsonPath: "native/native.json",
      amuRevision: pinAudit.amuRevision,
      amuFileCount: pinAudit.amuFileCount,
      libraryFileCount: pinAudit.libraryFileCount,
      registeredTestSuites: tests.length,
      missingTestFiles,
      allPinsValidSha256: pinAudit.allPinsValidSha256,
      testsDigestSha256,
    },
    checks,
  };
}

async function runAsyncIoHostDomain(): Promise<{
  summary: ConformanceReceiptBody["domains"]["asyncIoHost"];
  checks: ConformanceCheckRow[];
}> {
  const st = await runAsyncIoSelfTest();
  const byId = new Map(st.checks.map((c) => [c.id, c]));
  const checks: ConformanceCheckRow[] = [];

  const posChecks = st.checks.filter((c) => c.polarity === "positive");
  const posOk =
    st.ok &&
    st.secretsExposed === 0 &&
    st.cleanupVerified &&
    posChecks.length >= 3 &&
    posChecks.every((c) => c.ok);
  checks.push({
    id: "async-io-host.pos.live-self-test-receipt",
    domain: "async-io-host",
    polarity: "positive",
    ok: posOk,
    detail: `passed=${st.totals.passedChecks}/${st.totals.totalChecks} secretsExposed=${st.secretsExposed} cid=${st.digest.dagCborCid}`,
  });

  const netNegIds = [
    "async-io.neg.egress-off-default-no-socket",
    "async-io.neg.ssrf-metadata-169-254",
    "async-io.neg.ssrf-rfc1918-and-ipv6-ula",
    "async-io.neg.scheme-and-unallowed-loopback",
    "async-io.neg.forbidden-gftd-and-port-8788",
  ];
  const netNegPassed = netNegIds.filter((id) => byId.get(id)?.ok === true).length;
  checks.push({
    id: "async-io-host.neg.egress-ssrf-forbidden-controls",
    domain: "async-io-host",
    polarity: "negative",
    ok: netNegPassed === netNegIds.length,
    detail: `matched=${netNegPassed}/${netNegIds.length}`,
  });

  const fsNegIds = ["async-io.neg.fs-dotdot-traversal", "async-io.neg.fs-symlink-escape"];
  const fsNegPassed = fsNegIds.filter((id) => byId.get(id)?.ok === true).length;
  checks.push({
    id: "async-io-host.neg.fs-path-and-symlink-escape",
    domain: "async-io-host",
    polarity: "negative",
    ok: fsNegPassed === fsNegIds.length,
    detail: `matched=${fsNegPassed}/${fsNegIds.length}`,
  });

  const nurseryNegOk = byId.get("async-io.neg.nursery-fail-fast-cancels-sibling")?.ok === true;
  checks.push({
    id: "async-io-host.neg.nursery-fail-fast-cancel",
    domain: "async-io-host",
    polarity: "negative",
    ok: nurseryNegOk,
    detail: nurseryNegOk ? "aborted=1 cancelledByFailure=true" : "unexpected-nursery-result",
  });

  const dnsTlsPosOk =
    byId.get("async-io.pos.dns-loopback-lookup")?.ok === true &&
    byId.get("async-io.pos.tls-loopback-exchange")?.ok === true;
  checks.push({
    id: "async-io-host.pos.dns-and-tls-loopback",
    domain: "async-io-host",
    polarity: "positive",
    ok: dnsTlsPosOk,
    detail: `dns+tls=${dnsTlsPosOk}`,
  });

  const dnsTlsNegIds = [
    "async-io.neg.dns-egress-off-denied",
    "async-io.neg.dns-disallowed-host",
    "async-io.neg.dns-ssrf-ip-and-rebind",
    "async-io.neg.dns-loopback-without-flag",
    "async-io.neg.tls-egress-off-no-socket",
    "async-io.neg.tls-disallowed-host-and-port",
    "async-io.neg.tls-ssrf-private-and-metadata",
    "async-io.neg.tls-version-mismatch-and-min12",
    "async-io.neg.tls-untrusted-cert-and-no-disable",
    "async-io.neg.tls-timeout-and-abort",
    "async-io.neg.tls-oversized-payload",
    "async-io.neg.tls-unredacted-secret-refused",
  ];
  const dnsTlsNegPassed = dnsTlsNegIds.filter((id) => byId.get(id)?.ok === true).length;
  checks.push({
    id: "async-io-host.neg.dns-tls-12-controls",
    domain: "async-io-host",
    polarity: "negative",
    ok: dnsTlsNegPassed === dnsTlsNegIds.length,
    detail: `matched=${dnsTlsNegPassed}/${dnsTlsNegIds.length}`,
  });

  const ok = checks.every((c) => c.ok) && st.ok && st.secretsExposed === 0 && st.cleanupVerified;
  return {
    summary: {
      ok,
      selfTestReceiptSha256: st.digest.dagCborSha256,
      selfTestReceiptCid: st.digest.dagCborCid,
      totalChecks: st.totals.totalChecks,
      positiveChecks: st.totals.positiveChecks,
      negativeChecks: st.totals.negativeChecks,
      passedChecks: st.totals.passedChecks,
      secretsExposed: st.secretsExposed,
      cleanupVerified: st.cleanupVerified,
    },
    checks,
  };
}

function runSonzaiSdkDomain(repoRoot: string): {
  summary: ConformanceReceiptBody["domains"]["sonzaiSdk"];
  checks: ConformanceCheckRow[];
} {
  const checks: ConformanceCheckRow[] = [];
  const sonzaiSrc = readFileSync(join(repoRoot, "lang", "sonzai.kotoba"), "utf8");
  const maturitySrc = readFileSync(join(repoRoot, "lang", "stack-maturity-ontology.kotoba"), "utf8");
  const sonzaiMod = parseOntologyModule(sonzaiSrc, "lang/sonzai.kotoba");
  const maturityMod = parseOntologyModule(maturitySrc, "lang/stack-maturity-ontology.kotoba");

  const ontOk =
    isValidCidV1(sonzaiMod.ontologyCid) &&
    isValidCidV1(maturityMod.ontologyCid) &&
    SONZAI_CID_KINDS.length === 10;
  checks.push({
    id: "sonzai-sdk.pos.ontologies-and-10-cid-kinds",
    domain: "sonzai-sdk",
    polarity: "positive",
    ok: ontOk,
    detail: `sonzaiCid=${sonzaiMod.ontologyCid} maturityCid=${maturityMod.ontologyCid} cidKinds=${SONZAI_CID_KINDS.length}`,
  });

  const store = new SonzaiStore();
  store.registerObjectType({
    apiName: "BenchmarkSubject",
    displayName: "Benchmark Subject",
    pluralDisplayName: "Benchmark Subjects",
    primaryKey: "subjectId",
    titleProperty: "displayName",
    fields: {
      subjectId: ":sonzai/String",
      strictHardwareVerified: ":sonzai/Bool",
      hardwareGateScore: ":sonzai/I64",
      hardwareDrivers: ":sonzai/I64",
    },
    required: ["subjectId", "strictHardwareVerified", "hardwareGateScore", "hardwareDrivers"],
    closed: true,
  });
  store.registerActionType({
    apiName: "promotePhysicalHardwareGate",
    displayName: "Promote Physical Hardware Gate",
    modes: ["VALIDATE_ONLY", "VALIDATE_AND_EXECUTE"],
    authoritySource: "host-grant-intersection",
    receiptRequired: true,
    effectRow: [":maturity/promote-hardware-gate"],
    capabilities: [":host/physical-p5-promote"],
    paramSchema: {
      kind: ":sonzai/Record",
      fields: { subjectId: ":sonzai/String", strictHardwareVerified: ":sonzai/Bool", hardwareGateScore: ":sonzai/I64" },
      required: ["subjectId", "strictHardwareVerified", "hardwareGateScore"],
      closed: true,
    },
    execute: () => {},
  });

  const admitted = store.admitObject("BenchmarkSubject", {
    subjectId: "aiueos",
    strictHardwareVerified: false,
    hardwareGateScore: 0,
    hardwareDrivers: 14,
  });
  const grant = {
    actor: "owner:7735hs",
    grantSource: "host-grant-intersection" as const,
    grantedCapabilities: [":host/physical-p5-promote"],
  };
  const valRes = store.validateAction(
    "promotePhysicalHardwareGate",
    { subjectId: "aiueos", strictHardwareVerified: false, hardwareGateScore: 0 },
    grant,
  );
  const execRes = store.executeAction(
    "promotePhysicalHardwareGate",
    { subjectId: "aiueos", strictHardwareVerified: true, hardwareGateScore: 100 },
    grant,
  );
  const storeOk =
    isValidCidV1(admitted.valueCid) &&
    valRes.ok === true &&
    execRes.verdict === "executed" &&
    execRes.ambientAuthorityMinted === false &&
    isValidCidV1(execRes.receiptCid);
  checks.push({
    id: "sonzai-sdk.pos.store-admission-and-two-phase-action",
    domain: "sonzai-sdk",
    polarity: "positive",
    ok: storeOk,
    detail: `receiptCid=${execRes.receiptCid}`,
  });

  // 5 fail-closed negative controls: L0 #inst, CID-kind conflation, :ambient/all, cid-possession, KOTOBA-296
  const negSpecs: readonly { id: string; code: string; fn: () => unknown }[] = [
    {
      id: "sonzai-sdk.neg.l0-reader-tag-refused",
      code: "oac/non-pure-form-syntax",
      fn: () => parsePureSForms('(ontology bad (:t #inst "2026-12-16"))'),
    },
    {
      id: "sonzai-sdk.neg.cid-kind-conflation",
      code: "sonzai/cid-kind-conflation",
      fn: () =>
        validateCidSlot(":cid/ontology", {
          cidKind: ":cid/source-form",
          cid: maturityMod.ontologyCid,
        }),
    },
    {
      id: "sonzai-sdk.neg.ambient-capability-refused",
      code: "sonzai/authority-mint-from-cid",
      fn: () => validateSonzaiValue(":sonzai/CapabilitySet", [":ambient/all"]),
    },
    {
      id: "sonzai-sdk.neg.cid-possession-authority-refused",
      code: "sonzai/authority-mint-from-cid",
      fn: () =>
        store.executeAction(
          "promotePhysicalHardwareGate",
          { subjectId: "aiueos", strictHardwareVerified: false, hardwareGateScore: 0 },
          { actor: "rogue", grantSource: "cid-possession", grantedCapabilities: [":host/physical-p5-promote"] },
        ),
    },
    {
      id: "sonzai-sdk.neg.kotoba-296-hardware-conflation",
      code: "sonzai/kotoba-296-hardware-conflation",
      fn: () =>
        store.admitObject("BenchmarkSubject", {
          subjectId: "aiueos-bad",
          strictHardwareVerified: false,
          hardwareGateScore: 1,
          hardwareDrivers: 14,
        }),
    },
  ];

  let negPassed = 0;
  for (const spec of negSpecs) {
    let matched = false;
    let actual = "UNEXPECTED_ALLOW";
    try {
      spec.fn();
    } catch (err) {
      if (err instanceof SonzaiValidationError) {
        actual = err.code;
        matched = err.code === spec.code;
      } else {
        actual = "UNEXPECTED_ERROR";
      }
    }
    if (matched) negPassed++;
    checks.push({
      id: spec.id,
      domain: "sonzai-sdk",
      polarity: "negative",
      ok: matched,
      detail: matched ? `refused=${actual}` : `expected=${spec.code} actual=${actual}`,
    });
  }

  const positiveChecksPassed = checks.filter((c) => c.polarity === "positive" && c.ok).length;
  const ok = checks.every((c) => c.ok);
  return {
    summary: {
      ok,
      sonzaiOntologyCid: sonzaiMod.ontologyCid,
      maturityOntologyCid: maturityMod.ontologyCid,
      cidKindsCount: SONZAI_CID_KINDS.length,
      positiveChecksPassed,
      negativeControlsPassed: negPassed,
      negativeControlsTotal: negSpecs.length,
    },
    checks,
  };
}

function runSonzaiCodegenDomain(repoRoot: string): {
  summary: ConformanceReceiptBody["domains"]["sonzaiCodegen"];
  checks: ConformanceCheckRow[];
} {
  const res = runCodegenCli(["--check"], repoRoot);
  const ok =
    res.exitCode === 0 &&
    res.driftedPaths.length === 0 &&
    res.checkedPaths.length === 3 &&
    isValidCidV1(res.sonzaiCid) &&
    isValidCidV1(res.maturityCid);
  const checks: ConformanceCheckRow[] = [
    {
      id: "sonzai-codegen.pos.zero-drift-3-layers",
      domain: "sonzai-codegen",
      polarity: "positive",
      ok,
      detail: `checked=${res.checkedPaths.length} drifted=${res.driftedPaths.length} sonzaiCid=${res.sonzaiCid} maturityCid=${res.maturityCid}`,
    },
  ];
  return {
    summary: {
      ok,
      sonzaiCid: res.sonzaiCid,
      maturityCid: res.maturityCid,
      checkedPathsCount: res.checkedPaths.length,
      driftedPathsCount: res.driftedPaths.length,
    },
    checks,
  };
}

function runD6SloKitDomain(repoRoot: string): {
  summary: ConformanceReceiptBody["domains"]["d6SloKit"];
  checks: ConformanceCheckRow[];
} {
  const res = checkD6SloReadiness(repoRoot, { mode: "check-readiness" });
  const posOk =
    res.ok &&
    res.ontology.userValidationDocVerified &&
    res.maturityDataFloorPreserved &&
    res.scores.externalUserValidation === 12 &&
    res.scores.ecosystemProductionSlo === 8 &&
    res.d6Gate.requiresOwner === true &&
    res.sloGate.requiresOwner === true &&
    res.d6Gate.verifiedExternalUsers === 0;
  const negOk =
    res.negativeControlsTotal >= 10 &&
    res.negativeControlsPassed === res.negativeControlsTotal;
  const checks: ConformanceCheckRow[] = [
    {
      id: "d6-slo-kit.pos.ontology-and-honest-floor-12-8",
      domain: "d6-slo-kit",
      polarity: "positive",
      ok: posOk,
      detail: `ontCid=${res.ontology.ontologyCid} d6=${res.scores.externalUserValidation} slo=${res.scores.ecosystemProductionSlo} requiresOwner=true`,
    },
    {
      id: "d6-slo-kit.neg.synthetic-and-inflation-refused",
      domain: "d6-slo-kit",
      polarity: "negative",
      ok: negOk,
      detail: `matched=${res.negativeControlsPassed}/${res.negativeControlsTotal}`,
    },
  ];
  return {
    summary: {
      ok: posOk && negOk,
      ontologyCid: res.ontology.ontologyCid,
      externalUserValidation: res.scores.externalUserValidation,
      ecosystemProductionSlo: res.scores.ecosystemProductionSlo,
      d6RequiresOwner: res.d6Gate.requiresOwner,
      sloRequiresOwner: res.sloGate.requiresOwner,
      negativeControlsPassed: res.negativeControlsPassed,
      negativeControlsTotal: res.negativeControlsTotal,
      receiptCid: res.digest.dagCborCid,
    },
    checks,
  };
}

// ── Public Matrix Runner & CLI ──────────────────────────────────────────────

export async function runConformanceMatrix(options: {
  readonly repoRoot: string;
  readonly mode: "dry-run" | "verify";
  readonly platform?: PlatformTag;
}): Promise<ConformanceReceipt> {
  const platform = options.platform ?? detectPlatformTag();
  const pkg = runPkgRegistryDomain(options.repoRoot);
  const lint = runFmtLintDomain(options.repoRoot);
  const inv = runNativeInventoryDomain(options.repoRoot);
  const asyncIo = await runAsyncIoHostDomain();
  const sonzaiSdk = runSonzaiSdkDomain(options.repoRoot);
  const sonzaiCodegen = runSonzaiCodegenDomain(options.repoRoot);
  const d6SloKit = runD6SloKitDomain(options.repoRoot);

  const checks: ConformanceCheckRow[] = [
    ...pkg.checks,
    ...lint.checks,
    ...inv.checks,
    ...asyncIo.checks,
    ...sonzaiSdk.checks,
    ...sonzaiCodegen.checks,
    ...d6SloKit.checks,
  ];
  const positiveChecks = checks.filter((c) => c.polarity === "positive").length;
  const negativeChecks = checks.filter((c) => c.polarity === "negative").length;
  const passedChecks = checks.filter((c) => c.ok).length;
  const failedChecks = checks.length - passedChecks;
  const ok =
    failedChecks === 0 &&
    pkg.summary.ok &&
    lint.summary.ok &&
    inv.summary.ok &&
    asyncIo.summary.ok &&
    sonzaiSdk.summary.ok &&
    sonzaiCodegen.summary.ok &&
    d6SloKit.summary.ok;

  const body: ConformanceReceiptBody = {
    schema: KOTOBA_CONFORMANCE_RECEIPT_SCHEMA,
    mode: options.mode,
    platform,
    ok,
    totals: {
      totalChecks: checks.length,
      positiveChecks,
      negativeChecks,
      passedChecks,
      failedChecks,
    },
    domains: {
      pkgRegistry: pkg.summary,
      fmtLint: lint.summary,
      nativeInventory: inv.summary,
      asyncIoHost: asyncIo.summary,
      sonzaiSdk: sonzaiSdk.summary,
      sonzaiCodegen: sonzaiCodegen.summary,
      d6SloKit: d6SloKit.summary,
    },
    checks,
  };

  return sealConformanceReceipt(body);
}

export async function runDualIsaConformanceReceipts(options: {
  readonly repoRoot: string;
  readonly mode: "dry-run" | "verify";
}): Promise<DualIsaConformanceReceipt> {
  const rDarwin = await runConformanceMatrix({
    repoRoot: options.repoRoot,
    mode: options.mode,
    platform: "darwin-arm64",
  });
  const rLinux = await runConformanceMatrix({
    repoRoot: options.repoRoot,
    mode: options.mode,
    platform: "x86_64-linux",
  });
  const ok =
    rDarwin.ok &&
    rLinux.ok &&
    verifyConformanceReceiptDigest(rDarwin).ok &&
    verifyConformanceReceiptDigest(rLinux).ok;
  const body = {
    schema: KOTOBA_DUAL_ISA_CONFORMANCE_SCHEMA,
    mode: options.mode,
    ok,
    platforms: ["darwin-arm64", "x86_64-linux"] as const,
    receipts: {
      "darwin-arm64": rDarwin,
      "x86_64-linux": rLinux,
    },
  };
  const dagCborBytes = encodeCanonicalDagCbor(body);
  const dagCborSha256 = sha256Hex(dagCborBytes);
  const dagCborCid = cidv1FromSha256Hex(dagCborSha256, CODEC_DAG_CBOR);
  const canonicalJsonSha256 = sha256Hex(canonicalJson(body));
  return {
    ...body,
    digest: {
      dagCborByteLength: dagCborBytes.length,
      dagCborSha256,
      dagCborCid,
      canonicalJsonSha256,
    },
  };
}

export async function runCli(
  argv: readonly string[],
  repoRoot: string,
): Promise<{
  readonly exitCode: number;
  readonly receipt:
    | ConformanceReceipt
    | DualIsaConformanceReceipt
    | { readonly ok: false; readonly reason: string };
}> {
  const dryRun = argv.includes("--dry-run");
  const verify = argv.includes("--verify");
  const dualIsa = argv.includes("--dual-isa");
  const platIdx = argv.indexOf("--platform");
  const platform = platIdx >= 0 ? argv[platIdx + 1] : undefined;
  const inIdx = argv.indexOf("--input");
  const inputPath = inIdx >= 0 ? argv[inIdx + 1] : undefined;

  if (!dryRun && !verify) {
    throw new Error(
      "Usage: node tools/kotoba-conformance-runner.mts (--dry-run | --verify [--input <receipt.json>]) [--platform <tag>] [--dual-isa]",
    );
  }

  if (verify && inputPath) {
    const parsed = JSON.parse(readFileSync(resolve(inputPath), "utf8")) as ConformanceReceipt;
    const digestCheck = verifyConformanceReceiptDigest(parsed);
    if (!digestCheck.ok) {
      return { exitCode: 1, receipt: { ok: false, reason: digestCheck.reason ?? "Digest verification failed" } };
    }
    if (!parsed.ok) {
      return { exitCode: 1, receipt: { ok: false, reason: "Input conformance receipt reports ok=false" } };
    }
    return { exitCode: 0, receipt: parsed };
  }

  if (dualIsa) {
    const dual = await runDualIsaConformanceReceipts({
      repoRoot,
      mode: dryRun ? "dry-run" : "verify",
    });
    return { exitCode: dual.ok ? 0 : 1, receipt: dual };
  }

  const receipt = await runConformanceMatrix({
    repoRoot,
    mode: dryRun ? "dry-run" : "verify",
    platform,
  });
  const selfCheck = verifyConformanceReceiptDigest(receipt);
  const ok = receipt.ok && selfCheck.ok;
  return { exitCode: ok ? 0 : 1, receipt };
}

const isDirectRun =
  process.argv[1] !== undefined && import.meta.url === pathToFileURL(resolve(process.argv[1])).href;

if (isDirectRun) {
  void (async () => {
    const here = dirname(fileURLToPath(import.meta.url));
    const repoRoot = resolve(here, "..");
    const { exitCode, receipt } = await runCli(process.argv.slice(2), repoRoot);
    process.stdout.write(JSON.stringify(receipt, null, 2) + "\n");
    process.exitCode = exitCode;
  })();
}
