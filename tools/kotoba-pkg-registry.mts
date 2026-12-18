#!/usr/bin/env node
// Deterministic DefCID / KSL2 Content-Addressed Package Registry & Supply-Chain Verifier
// (KOTOBA-1045, KOTOBA-989, ADR-2608130100).
//
// Pure Node 26 native TypeScript (.mts): zero external npm dependencies,
// zero ambient authority, fail-closed on every supply-chain invariant.
//
// Usage:
//   node tools/kotoba-pkg-registry.mts --dry-run
//   node tools/kotoba-pkg-registry.mts --verify [--input <bundle.json>]
//   node tools/kotoba-pkg-registry.mts --sign [--input <bundle.json>] [--key-id <id>] [--key-file <pem>] [--out <signed.json>]
//   node tools/kotoba-pkg-registry.mts --verify-sig [--input <signed.json>] [--pubkey-file <pem>] [--revoked <ids>]
//   node tools/kotoba-pkg-registry.mts --pack [--input <bundle.json>] [--out <bundle.car>]
//   node tools/kotoba-pkg-registry.mts --unpack --input <bundle.car> [--out <bundle.json>]
//   node tools/kotoba-pkg-registry.mts --audit | --sbom [--input <bundle.json>]
//   node --test tools/kotoba-pkg-registry.test.mts

import {
  createHash,
  createPrivateKey,
  createPublicKey,
  generateKeyPairSync,
  sign as cryptoSign,
  verify as cryptoVerify,
  type KeyObject,
} from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

export const KOTOBA_PKG_LOCK_SCHEMA = "kotoba.ksl2.pkg-lock.v1";
export const KOTOBA_PKG_RECEIPT_SCHEMA = "kotoba.pkg-registry.receipt.v1";
export const KOTOBA_SIGNED_BUNDLE_SCHEMA = "kotoba.pkg-bundle.signed.v1";
export const KOTOBA_CARV2_SCHEMA = "kotoba.carv2.offline-bundle.v1";
export const KOTOBA_SBOM_SCHEMA = "kotoba.sbom.cyclonedx-slsa.v1";
export const KOTOBA_FEDERATED_TRUST_ROOT_SCHEMA = "kotoba.federated-trust-root.v1";
export const KOTOBA_RELEASE_ENVELOPE_SCHEMA = "kotoba.release-envelope.dual-isa.v1";
export const KOTOBA_RELEASE_ENVELOPE_RECEIPT_SCHEMA = "kotoba.release-envelope.receipt.v1";
export const KOTOBA_KEY_ROTATION_SCHEMA = "kotoba.key-rotation.record.v1";
export const KSL2_FORMAT_HEADER = "KSL2";
export const CODEC_RAW = 0x55; // 85
export const CODEC_DAG_CBOR = 0x71; // 113

const BASE32_ALPHABET = "abcdefghijklmnopqrstuvwxyz234567";
const SHA256_HEX_RE = /^[0-9a-f]{64}$/;
const GIT_COMMIT_RE = /^[0-9a-f]{40}$/;
const SEMVER_RE = /^(\d+)\.(\d+)\.(\d+)$/;
const PKG_NAME_RE = /^[a-z0-9][a-z0-9-]*\/[a-z0-9][a-z0-9._-]*$/;
const MODULE_NAME_RE = /^[a-z][a-z0-9-]*(\.[a-z][a-z0-9-]*)*$/;
const MUTABLE_REFS = new Set([
  "main",
  "master",
  "head",
  "latest",
  "next",
  "canary",
  "nightly",
  "edge",
  "dev",
  "develop",
  "trunk",
  "default",
  "*",
]);

export type RefusalCode =
  | "INVALID_PACKAGE_NAME"
  | "INVALID_MODULE_NAME"
  | "INVALID_SEMVER"
  | "INVALID_SEMVER_CONSTRAINT"
  | "INVALID_SHA256"
  | "INVALID_CIDV1"
  | "INVALID_EPOCH"
  | "MUTABLE_REF_FORBIDDEN"
  | "MISSING_DEFCID_PIN"
  | "MANIFEST_CID_MISMATCH"
  | "DEFCID_MISMATCH"
  | "MODULE_BYTES_TAMPERED"
  | "LOCK_DIGEST_MISMATCH"
  | "MISSING_LOCK_ENTRY"
  | "AMU_TOOLCHAIN_INCOMPATIBLE"
  | "DEPENDENCY_CYCLE_DETECTED"
  | "DIAMOND_VERSION_CONFLICT"
  | "DIAMOND_DEFCID_CONFLICT"
  | "MODULE_DEFCID_CONFLICT"
  | "VERSION_DOWNGRADE_REFUSED"
  | "EPOCH_DOWNGRADE_REFUSED"
  | "AMBIENT_CAPABILITY_FORBIDDEN"
  | "WILDCARD_CAPABILITY_FORBIDDEN"
  | "EGRESS_DENIED_BY_DEFAULT"
  | "CAPABILITY_ESCALATION_DENIED"
  | "UNTRUSTED_SIGNER_KEY"
  | "REVOKED_SIGNER_KEY"
  | "INVALID_SIGNATURE"
  | "BUNDLE_PAYLOAD_TAMPERED"
  | "INVALID_CARV2_HEADER"
  | "CARV2_SECTION_TAMPERED"
  | "CARV2_ROOT_CID_MISMATCH"
  | "INSUFFICIENT_QUORUM"
  | "DUPLICATE_SIGNER_KEY"
  | "INVALID_TRUST_ROOT"
  | "KEY_ROTATION_INVALID"
  | "MISSING_DUAL_ISA_TARGET"
  | "ENVELOPE_DIGEST_MISMATCH"
  | "ENVELOPE_TARGET_TAMPERED";

export class SupplyChainRefusalError extends Error {
  readonly code: RefusalCode;
  readonly details: Readonly<Record<string, unknown>>;

  constructor(code: RefusalCode, message: string, details: Readonly<Record<string, unknown>> = {}) {
    super(`[${code}] ${message}`);
    this.name = "SupplyChainRefusalError";
    this.code = code;
    this.details = details;
  }
}

export interface SemverTuple {
  readonly major: number;
  readonly minor: number;
  readonly patch: number;
}

export interface ModuleEntry {
  readonly moduleName: string;
  readonly path: string;
  readonly sha256: string;
  readonly defCid: string;
}

export interface DependencyEdge {
  readonly packageName: string;
  readonly constraint: string;
  readonly ref: string;
  readonly expectedDefCid?: string;
  readonly grantedCapabilities?: readonly string[];
}

export interface PackageManifestBody {
  readonly packageName: string;
  readonly version: string;
  readonly epoch: number;
  readonly repoRid: string;
  readonly ref: string;
  readonly defCid: string;
  readonly minAmuVersion: string;
  readonly requestedCapabilities: readonly string[];
  readonly modules: readonly ModuleEntry[];
  readonly dependencies: readonly DependencyEdge[];
}

export interface PackageManifest extends PackageManifestBody {
  readonly manifestCid: string;
}

export interface CapabilityPolicy {
  readonly grantedCapabilities: readonly string[];
  readonly egressEnabled: boolean;
  readonly allowAmbient?: boolean;
}

export interface PackageLockEntry {
  readonly packageName: string;
  readonly version: string;
  readonly epoch: number;
  readonly repoRid: string;
  readonly ref: string;
  readonly defCid: string;
  readonly manifestCid: string;
  readonly minAmuVersion: string;
  readonly requestedCapabilities: readonly string[];
  readonly effectiveCapabilities: readonly string[];
  readonly modules: readonly ModuleEntry[];
  readonly requiredBy: readonly string[];
}

export interface Ksl2PackageLockfile {
  readonly schema: typeof KOTOBA_PKG_LOCK_SCHEMA;
  readonly lockVersion: 2;
  readonly entryPackage: string;
  readonly amuToolchainVersion: string;
  readonly entries: readonly PackageLockEntry[];
  readonly ksl2Lines: readonly string[];
  readonly lockSha256: string;
  readonly lockCid: string;
}

export interface ResolveInput {
  readonly entryPackage: string;
  readonly amuToolchainVersion: string;
  readonly rootPolicy: CapabilityPolicy;
  readonly rootDependencies: readonly DependencyEdge[];
  readonly registry: readonly PackageManifest[];
  readonly previousLock?: Ksl2PackageLockfile;
  readonly moduleBytes?: Readonly<Record<string, string>>;
}

export interface VerifyInput {
  readonly entryPackage: string;
  readonly amuToolchainVersion: string;
  readonly rootPolicy: CapabilityPolicy;
  readonly rootDependencies: readonly DependencyEdge[];
  readonly registry: readonly PackageManifest[];
  readonly lockfile: Ksl2PackageLockfile;
  readonly previousLock?: Ksl2PackageLockfile;
  readonly moduleBytes?: Readonly<Record<string, string>>;
}

export interface CapabilityAuditRow {
  readonly packageName: string;
  readonly version: string;
  readonly requested: readonly string[];
  readonly effectiveGrant: readonly string[];
  readonly escalated: boolean;
}

export interface NegativeControlResult {
  readonly id: string;
  readonly expectedCode: RefusalCode;
  readonly actualCode: RefusalCode | "UNEXPECTED_ACCEPT";
  readonly refused: boolean;
  readonly matched: boolean;
}

export interface ReceiptDigest {
  readonly sha256: string;
  readonly cidv1: string;
}

export interface VerificationReceipt {
  readonly schema: typeof KOTOBA_PKG_RECEIPT_SCHEMA;
  readonly mode: "dry-run" | "verify";
  readonly ok: boolean;
  readonly entryPackage: string;
  readonly amuToolchainVersion: string;
  readonly lockfile: Ksl2PackageLockfile | null;
  readonly resolvedPackageCount: number;
  readonly moduleCount: number;
  readonly capabilityAudit: {
    readonly policyContract: "ADR-2608130100";
    readonly egressEnabled: boolean;
    readonly ambientAuthorityAllowed: false;
    readonly escalationsDetected: number;
    readonly packages: readonly CapabilityAuditRow[];
  };
  readonly nativeRepoAudit?: {
    readonly nativeJsonPath: string;
    readonly amuRevision: string;
    readonly amuFileCount: number;
    readonly libraryFileCount: number;
    readonly registeredTestSuites: number;
    readonly allPinsValidSha256: boolean;
  };
  readonly negativeControls?: readonly NegativeControlResult[];
  readonly refusal?: {
    readonly code: RefusalCode;
    readonly message: string;
    readonly details: Readonly<Record<string, unknown>>;
  };
  readonly digest: ReceiptDigest;
}

// ── Deterministic Canonical JSON, SHA-256 & Multiformats CIDv1 ──────────────

export function canonicalJson(value: unknown): string {
  if (value === null) return "null";
  if (typeof value === "boolean") return value ? "true" : "false";
  if (typeof value === "number") {
    if (!Number.isFinite(value)) {
      throw new Error(`Non-finite number in canonical JSON: ${String(value)}`);
    }
    return JSON.stringify(value);
  }
  if (typeof value === "string") return JSON.stringify(value);
  if (Array.isArray(value)) {
    return "[" + value.map((item) => canonicalJson(item)).join(",") + "]";
  }
  if (typeof value === "object") {
    const record = value as Record<string, unknown>;
    const keys = Object.keys(record)
      .filter((k) => record[k] !== undefined)
      .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
    const parts = keys.map((k) => `${JSON.stringify(k)}:${canonicalJson(record[k])}`);
    return "{" + parts.join(",") + "}";
  }
  throw new Error(`Unsupported value in canonical JSON: ${typeof value}`);
}

export function sha256Hex(data: string | Uint8Array): string {
  return createHash("sha256").update(data).digest("hex");
}

export function isValidSha256Hex(hex: string): boolean {
  return typeof hex === "string" && SHA256_HEX_RE.test(hex);
}

function encodeVarint(n: number): number[] {
  if (!Number.isInteger(n) || n < 0) {
    throw new Error(`Invalid unsigned varint: ${n}`);
  }
  const out: number[] = [];
  let x = n;
  while (x >= 0x80) {
    out.push((x & 0x7f) | 0x80);
    x = Math.floor(x / 128);
  }
  out.push(x);
  return out;
}

function decodeVarint(bytes: Uint8Array, offset: number): { value: number; next: number } | null {
  if (offset < 0 || offset >= bytes.length) return null;
  let value = 0;
  let groups = 0;
  for (let i = offset; i < bytes.length; i++) {
    const b = bytes[i]!;
    const digit = b & 0x7f;
    value += digit * Math.pow(2, groups * 7);
    if (b < 0x80) {
      if (groups > 0 && digit === 0) return null; // non-canonical varint
      return { value, next: i + 1 };
    }
    groups++;
    if (groups > 7) return null;
  }
  return null;
}

export function encodeBase32Lower(bytes: Uint8Array): string {
  let out = "";
  let buffer = 0;
  let bits = 0;
  for (let i = 0; i < bytes.length; i++) {
    buffer = (buffer << 8) | bytes[i]!;
    bits += 8;
    while (bits >= 5) {
      bits -= 5;
      out += BASE32_ALPHABET[(buffer >>> bits) & 0x1f]!;
    }
  }
  if (bits > 0) {
    out += BASE32_ALPHABET[(buffer << (5 - bits)) & 0x1f]!;
  }
  return out;
}

export function decodeBase32Lower(text: string): Uint8Array | null {
  if (text.length === 0) return new Uint8Array(0);
  const vals: number[] = [];
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    let v = -1;
    if (c >= 97 && c <= 122) v = c - 97;
    else if (c >= 50 && c <= 55) v = c - 24;
    if (v < 0) return null;
    vals.push(v);
  }
  const remBits = (vals.length * 5) & 7;
  if (remBits >= 5) return null;
  if (remBits > 0) {
    const mask = (1 << remBits) - 1;
    if ((vals[vals.length - 1]! & mask) !== 0) return null;
  }
  const out: number[] = [];
  let buffer = 0;
  let bits = 0;
  for (const v of vals) {
    buffer = (buffer << 5) | v;
    bits += 5;
    if (bits >= 8) {
      bits -= 8;
      out.push((buffer >>> bits) & 0xff);
    }
  }
  return Uint8Array.from(out);
}

/**
 * Computes CIDv1 (multibase 'b' RFC 4648 base32lower, version 1, multicodec,
 * sha2-256 multihash 0x12 0x20 + 32-byte digest). Byte-identical to pure Kotoba
 * `multiformats.cid/cidv1`.
 */
export function cidv1FromSha256Hex(digestHex: string, codec: number = CODEC_DAG_CBOR): string {
  if (!isValidSha256Hex(digestHex)) {
    throw new SupplyChainRefusalError(
      "INVALID_SHA256",
      `Invalid lowercase 64-char SHA-256 hex digest: "${digestHex}"`,
      { digestHex },
    );
  }
  const digestBytes = Buffer.from(digestHex, "hex");
  const header = [...encodeVarint(1), ...encodeVarint(codec), 0x12, 0x20];
  const full = new Uint8Array(header.length + digestBytes.length);
  full.set(header, 0);
  full.set(digestBytes, header.length);
  return "b" + encodeBase32Lower(full);
}

export function parseCidV1(cid: string): { version: number; codec: number; sha256Hex: string } | null {
  if (typeof cid !== "string" || cid.length <= 2 || !cid.startsWith("b")) return null;
  const raw = decodeBase32Lower(cid.slice(1));
  if (!raw || raw.length < 6) return null;
  const ver = decodeVarint(raw, 0);
  if (!ver || ver.value !== 1) return null;
  const codec = decodeVarint(raw, ver.next);
  if (!codec || (codec.value !== CODEC_DAG_CBOR && codec.value !== CODEC_RAW)) return null;
  const hashCode = decodeVarint(raw, codec.next);
  if (!hashCode || hashCode.value !== 0x12) return null;
  const hashLen = decodeVarint(raw, hashCode.next);
  if (!hashLen || hashLen.value !== 32) return null;
  if (raw.length - hashLen.next !== 32) return null;
  const digest = Buffer.from(raw.subarray(hashLen.next)).toString("hex");
  return { version: ver.value, codec: codec.value, sha256Hex: digest };
}

export function isValidCidV1(cid: string): boolean {
  return parseCidV1(cid) !== null;
}

export function computeDigestEnvelope(value: unknown, codec: number = CODEC_DAG_CBOR): ReceiptDigest {
  const digest = sha256Hex(canonicalJson(value));
  return { sha256: digest, cidv1: cidv1FromSha256Hex(digest, codec) };
}

export function computeModuleDigest(sourceText: string | Uint8Array): { sha256: string; defCid: string } {
  const digest = sha256Hex(sourceText);
  return { sha256: digest, defCid: cidv1FromSha256Hex(digest, CODEC_DAG_CBOR) };
}

export function computePackageDefCid(
  packageName: string,
  version: string,
  minAmuVersion: string,
  requestedCapabilities: readonly string[],
  modules: readonly ModuleEntry[],
): { sha256: string; defCid: string } {
  const sortedModules = [...modules]
    .sort((a, b) => (a.moduleName < b.moduleName ? -1 : a.moduleName > b.moduleName ? 1 : 0))
    .map((m) => ({
      moduleName: m.moduleName,
      path: m.path,
      sha256: m.sha256,
      defCid: m.defCid,
    }));
  const sortedCaps = [...new Set(requestedCapabilities)].sort();
  const payload = {
    schema: "kotoba.defcid.package.v2",
    packageName,
    version,
    minAmuVersion,
    requestedCapabilities: sortedCaps,
    modules: sortedModules,
  };
  const digest = sha256Hex(canonicalJson(payload));
  return { sha256: digest, defCid: cidv1FromSha256Hex(digest, CODEC_DAG_CBOR) };
}

export function computePackageManifestCid(body: PackageManifestBody): { sha256: string; manifestCid: string } {
  const canonicalBody = {
    schema: "kotoba.package.manifest.v1",
    packageName: body.packageName,
    version: body.version,
    epoch: body.epoch,
    repoRid: body.repoRid,
    ref: body.ref,
    defCid: body.defCid,
    minAmuVersion: body.minAmuVersion,
    requestedCapabilities: [...new Set(body.requestedCapabilities)].sort(),
    modules: [...body.modules]
      .sort((a, b) => (a.moduleName < b.moduleName ? -1 : a.moduleName > b.moduleName ? 1 : 0))
      .map((m) => ({
        moduleName: m.moduleName,
        path: m.path,
        sha256: m.sha256,
        defCid: m.defCid,
      })),
    dependencies: [...body.dependencies]
      .sort((a, b) => (a.packageName < b.packageName ? -1 : a.packageName > b.packageName ? 1 : 0))
      .map((d) => ({
        packageName: d.packageName,
        constraint: d.constraint,
        ref: d.ref,
        expectedDefCid: d.expectedDefCid ?? null,
        grantedCapabilities: [...new Set(d.grantedCapabilities ?? [])].sort(),
      })),
  };
  const digest = sha256Hex(canonicalJson(canonicalBody));
  return { sha256: digest, manifestCid: cidv1FromSha256Hex(digest, CODEC_DAG_CBOR) };
}

export function sealPackageManifest(
  input: Omit<PackageManifestBody, "defCid"> & { defCid?: string },
): PackageManifest {
  const computedDef = computePackageDefCid(
    input.packageName,
    input.version,
    input.minAmuVersion,
    input.requestedCapabilities,
    input.modules,
  );
  const body: PackageManifestBody = {
    ...input,
    defCid: input.defCid ?? computedDef.defCid,
  };
  const { manifestCid } = computePackageManifestCid(body);
  return { ...body, manifestCid };
}

// ── Semver & Constraint Evaluation ──────────────────────────────────────────

export function parseSemver(version: string): SemverTuple {
  const m = SEMVER_RE.exec(version);
  if (!m) {
    throw new SupplyChainRefusalError(
      "INVALID_SEMVER",
      `Invalid strict semver string: "${version}"`,
      { version },
    );
  }
  return {
    major: Number.parseInt(m[1]!, 10),
    minor: Number.parseInt(m[2]!, 10),
    patch: Number.parseInt(m[3]!, 10),
  };
}

export function compareSemver(a: string, b: string): -1 | 0 | 1 {
  const va = parseSemver(a);
  const vb = parseSemver(b);
  if (va.major !== vb.major) return va.major < vb.major ? -1 : 1;
  if (va.minor !== vb.minor) return va.minor < vb.minor ? -1 : 1;
  if (va.patch !== vb.patch) return va.patch < vb.patch ? -1 : 1;
  return 0;
}

export function satisfiesConstraint(version: string, constraint: string): boolean {
  const v = parseSemver(version);
  const trimmed = constraint.trim();
  if (trimmed.length === 0 || trimmed.includes("*") || trimmed.includes("latest")) {
    throw new SupplyChainRefusalError(
      "INVALID_SEMVER_CONSTRAINT",
      `Unbounded or wildcard semver constraint is forbidden: "${constraint}"`,
      { constraint },
    );
  }
  const tokens = trimmed.split(/\s+/);
  for (const tok of tokens) {
    if (tok.startsWith("^")) {
      const base = parseSemver(tok.slice(1));
      if (compareSemver(version, tok.slice(1)) < 0) return false;
      let upper: SemverTuple;
      if (base.major > 0) {
        upper = { major: base.major + 1, minor: 0, patch: 0 };
      } else if (base.minor > 0) {
        upper = { major: 0, minor: base.minor + 1, patch: 0 };
      } else {
        upper = { major: 0, minor: 0, patch: base.patch + 1 };
      }
      if (compareSemver(version, `${upper.major}.${upper.minor}.${upper.patch}`) >= 0) return false;
    } else if (tok.startsWith("~")) {
      const base = parseSemver(tok.slice(1));
      if (compareSemver(version, tok.slice(1)) < 0) return false;
      const upper = `${base.major}.${base.minor + 1}.0`;
      if (compareSemver(version, upper) >= 0) return false;
    } else if (tok.startsWith(">=")) {
      if (compareSemver(version, tok.slice(2)) < 0) return false;
    } else if (tok.startsWith("<=")) {
      if (compareSemver(version, tok.slice(2)) > 0) return false;
    } else if (tok.startsWith(">")) {
      if (compareSemver(version, tok.slice(1)) <= 0) return false;
    } else if (tok.startsWith("<")) {
      if (compareSemver(version, tok.slice(1)) >= 0) return false;
    } else if (tok.startsWith("=")) {
      if (compareSemver(version, tok.slice(1)) !== 0) return false;
    } else if (SEMVER_RE.test(tok)) {
      if (compareSemver(version, tok) !== 0) return false;
    } else {
      throw new SupplyChainRefusalError(
        "INVALID_SEMVER_CONSTRAINT",
        `Malformed semver constraint token: "${tok}" in "${constraint}"`,
        { token: tok, constraint },
      );
    }
  }
  void v;
  return true;
}

// ── Reference Pinning & Capability Deny-by-Default Enforcement ──────────────

export function isMutableRef(ref: string): boolean {
  const norm = ref.trim();
  if (norm.length === 0) return true;
  if (MUTABLE_REFS.has(norm.toLowerCase())) return true;
  if (norm.startsWith("refs/heads/")) return true;
  if (norm.startsWith("branch:")) return true;
  if (norm.includes("latest") || norm.includes("*")) return true;
  // Allowed immutable shapes: 40-char commit SHA or pinned release tag `refs/tags/vX.Y.Z`
  if (GIT_COMMIT_RE.test(norm)) return false;
  if (/^refs\/tags\/v\d+\.\d+\.\d+$/.test(norm)) return false;
  return true;
}

export function assertPinnedRef(ref: string, defCid: string | undefined, contextName: string): void {
  if (isMutableRef(ref)) {
    throw new SupplyChainRefusalError(
      "MUTABLE_REF_FORBIDDEN",
      `Mutable or unpinned reference "${ref}" is forbidden for ${contextName}; pin an immutable commit SHA or release tag + DefCID`,
      { packageName: contextName, ref },
    );
  }
  if (!defCid || defCid.trim().length === 0) {
    throw new SupplyChainRefusalError(
      "MISSING_DEFCID_PIN",
      `Reference "${ref}" for ${contextName} lacks a mandatory DefCID pin`,
      { packageName: contextName, ref },
    );
  }
  if (!isValidCidV1(defCid)) {
    throw new SupplyChainRefusalError(
      "INVALID_CIDV1",
      `Invalid DefCID "${defCid}" for ${contextName}`,
      { packageName: contextName, defCid },
    );
  }
}

export function isNetworkCapability(cap: string): boolean {
  return (
    cap.startsWith(":net/") ||
    cap.startsWith(":http/") ||
    cap.startsWith(":host/http") ||
    cap.startsWith(":egress/")
  );
}

export function assertSafeCapabilityName(cap: string, owner: string): void {
  const c = cap.trim();
  if (c.includes("*") || c === "all" || c === ":all") {
    throw new SupplyChainRefusalError(
      "WILDCARD_CAPABILITY_FORBIDDEN",
      `Wildcard capability "${cap}" is forbidden on ${owner}`,
      { owner, capability: cap },
    );
  }
  if (c.startsWith(":ambient/") || c === ":ambient" || c === "ambient") {
    throw new SupplyChainRefusalError(
      "AMBIENT_CAPABILITY_FORBIDDEN",
      `Ambient capability "${cap}" is forbidden on ${owner}`,
      { owner, capability: cap },
    );
  }
}

export function validateCapabilityPolicy(policy: CapabilityPolicy): readonly string[] {
  if (policy.allowAmbient === true) {
    throw new SupplyChainRefusalError(
      "AMBIENT_CAPABILITY_FORBIDDEN",
      "Root capability policy cannot enable allowAmbient (ADR-2608130100 deny-by-default)",
      { allowAmbient: true },
    );
  }
  const normalized: string[] = [];
  for (const cap of policy.grantedCapabilities) {
    assertSafeCapabilityName(cap, "rootPolicy");
    if (isNetworkCapability(cap) && !policy.egressEnabled) {
      throw new SupplyChainRefusalError(
        "EGRESS_DENIED_BY_DEFAULT",
        `Network capability "${cap}" denied because egressEnabled=false (ADR-2608130100)`,
        { capability: cap, egressEnabled: false },
      );
    }
    normalized.push(cap);
  }
  return [...new Set(normalized)].sort();
}

export function computeIntersectedGrant(
  parentEffective: readonly string[],
  edgeGrant: readonly string[] | undefined,
  egressEnabled: boolean,
  parentName: string,
  childName: string,
): readonly string[] {
  const parentSet = new Set(parentEffective);
  const requestedEdgeGrant = edgeGrant ?? [];
  const intersected: string[] = [];

  for (const cap of requestedEdgeGrant) {
    assertSafeCapabilityName(cap, `${parentName} -> ${childName}`);
    if (isNetworkCapability(cap) && !egressEnabled) {
      throw new SupplyChainRefusalError(
        "EGRESS_DENIED_BY_DEFAULT",
        `Edge ${parentName} -> ${childName} cannot grant network capability "${cap}" while egressEnabled=false`,
        { parentName, childName, capability: cap },
      );
    }
    if (!parentSet.has(cap)) {
      throw new SupplyChainRefusalError(
        "CAPABILITY_ESCALATION_DENIED",
        `Edge ${parentName} -> ${childName} attempted to delegate capability "${cap}" not held by caller ${parentName}`,
        { parentName, childName, capability: cap, parentEffective },
      );
    }
    intersected.push(cap);
  }
  return [...new Set(intersected)].sort();
}

// ── Manifest Structural & Cryptographic Verification ────────────────────────

export function verifyManifestIntegrity(
  manifest: PackageManifest,
  amuToolchainVersion: string,
  moduleBytes?: Readonly<Record<string, string>>,
): void {
  if (!PKG_NAME_RE.test(manifest.packageName)) {
    throw new SupplyChainRefusalError(
      "INVALID_PACKAGE_NAME",
      `Invalid canonical package name "${manifest.packageName}"`,
      { packageName: manifest.packageName },
    );
  }
  parseSemver(manifest.version);
  parseSemver(manifest.minAmuVersion);
  if (!Number.isInteger(manifest.epoch) || manifest.epoch < 1) {
    throw new SupplyChainRefusalError(
      "INVALID_EPOCH",
      `Package ${manifest.packageName}@${manifest.version} epoch must be a positive integer, got ${String(manifest.epoch)}`,
      { packageName: manifest.packageName, epoch: manifest.epoch },
    );
  }
  if (!isValidCidV1(manifest.repoRid)) {
    throw new SupplyChainRefusalError(
      "INVALID_CIDV1",
      `Package ${manifest.packageName}@${manifest.version} has invalid repoRid CIDv1: "${manifest.repoRid}"`,
      { packageName: manifest.packageName, repoRid: manifest.repoRid },
    );
  }
  assertPinnedRef(manifest.ref, manifest.defCid, `${manifest.packageName}@${manifest.version}`);
  if (!isValidCidV1(manifest.manifestCid)) {
    throw new SupplyChainRefusalError(
      "INVALID_CIDV1",
      `Package ${manifest.packageName}@${manifest.version} has invalid manifestCid: "${manifest.manifestCid}"`,
      { packageName: manifest.packageName, manifestCid: manifest.manifestCid },
    );
  }
  if (compareSemver(amuToolchainVersion, manifest.minAmuVersion) < 0) {
    throw new SupplyChainRefusalError(
      "AMU_TOOLCHAIN_INCOMPATIBLE",
      `Package ${manifest.packageName}@${manifest.version} requires Amu >= ${manifest.minAmuVersion}, current toolchain is ${amuToolchainVersion}`,
      {
        packageName: manifest.packageName,
        version: manifest.version,
        minAmuVersion: manifest.minAmuVersion,
        amuToolchainVersion,
      },
    );
  }
  for (const cap of manifest.requestedCapabilities) {
    assertSafeCapabilityName(cap, `${manifest.packageName}@${manifest.version}`);
  }

  for (const mod of manifest.modules) {
    if (!MODULE_NAME_RE.test(mod.moduleName)) {
      throw new SupplyChainRefusalError(
        "INVALID_MODULE_NAME",
        `Invalid module name "${mod.moduleName}" in ${manifest.packageName}@${manifest.version}`,
        { packageName: manifest.packageName, moduleName: mod.moduleName },
      );
    }
    if (!isValidSha256Hex(mod.sha256)) {
      throw new SupplyChainRefusalError(
        "INVALID_SHA256",
        `Invalid module SHA-256 "${mod.sha256}" for ${mod.moduleName}`,
        { moduleName: mod.moduleName, sha256: mod.sha256 },
      );
    }
    const expectedModCid = cidv1FromSha256Hex(mod.sha256, CODEC_DAG_CBOR);
    if (mod.defCid !== expectedModCid) {
      throw new SupplyChainRefusalError(
        "DEFCID_MISMATCH",
        `Module ${mod.moduleName} defCid "${mod.defCid}" does not match sha256-derived CIDv1 "${expectedModCid}"`,
        { moduleName: mod.moduleName, declaredDefCid: mod.defCid, expectedDefCid: expectedModCid },
      );
    }
    if (moduleBytes && Object.prototype.hasOwnProperty.call(moduleBytes, mod.path)) {
      const actualSource = moduleBytes[mod.path]!;
      const actualDigest = sha256Hex(actualSource);
      if (actualDigest !== mod.sha256) {
        throw new SupplyChainRefusalError(
          "MODULE_BYTES_TAMPERED",
          `Module bytes tampered for ${mod.moduleName} (${mod.path}): expected sha256 ${mod.sha256}, got ${actualDigest}`,
          { moduleName: mod.moduleName, path: mod.path, expectedSha256: mod.sha256, actualSha256: actualDigest },
        );
      }
    }
  }

  const recomputedDef = computePackageDefCid(
    manifest.packageName,
    manifest.version,
    manifest.minAmuVersion,
    manifest.requestedCapabilities,
    manifest.modules,
  );
  if (manifest.defCid !== recomputedDef.defCid) {
    throw new SupplyChainRefusalError(
      "DEFCID_MISMATCH",
      `Package ${manifest.packageName}@${manifest.version} defCid "${manifest.defCid}" != recomputed "${recomputedDef.defCid}"`,
      { packageName: manifest.packageName, declaredDefCid: manifest.defCid, expectedDefCid: recomputedDef.defCid },
    );
  }

  const recomputedManifest = computePackageManifestCid(manifest);
  if (manifest.manifestCid !== recomputedManifest.manifestCid) {
    throw new SupplyChainRefusalError(
      "MANIFEST_CID_MISMATCH",
      `Package ${manifest.packageName}@${manifest.version} manifestCid "${manifest.manifestCid}" != recomputed "${recomputedManifest.manifestCid}"`,
      {
        packageName: manifest.packageName,
        declaredManifestCid: manifest.manifestCid,
        expectedManifestCid: recomputedManifest.manifestCid,
      },
    );
  }
}

// ── KSL2 Lockfile Formatting & Digest ───────────────────────────────────────

export function formatKsl2Lines(entryPackage: string, entries: readonly PackageLockEntry[]): readonly string[] {
  const moduleMap = new Map<string, string>();
  const fileMap = new Map<string, string>();

  for (const entry of entries) {
    for (const mod of entry.modules) {
      moduleMap.set(mod.moduleName, mod.path);
      fileMap.set(mod.path, mod.sha256);
    }
  }

  const lines: string[] = [KSL2_FORMAT_HEADER, `entry ${entryPackage}`];
  for (const modName of [...moduleMap.keys()].sort()) {
    lines.push(`module ${modName} ${moduleMap.get(modName)!}`);
  }
  for (const filePath of [...fileMap.keys()].sort()) {
    lines.push(`file ${fileMap.get(filePath)!} ${filePath}`);
  }
  return lines;
}

export function computeLockDigest(
  lockBody: Omit<Ksl2PackageLockfile, "lockSha256" | "lockCid">,
): { lockSha256: string; lockCid: string } {
  const canonicalLockBody = {
    schema: lockBody.schema,
    lockVersion: lockBody.lockVersion,
    entryPackage: lockBody.entryPackage,
    amuToolchainVersion: lockBody.amuToolchainVersion,
    entries: lockBody.entries,
    ksl2Lines: lockBody.ksl2Lines,
  };
  const digest = sha256Hex(canonicalJson(canonicalLockBody));
  return { lockSha256: digest, lockCid: cidv1FromSha256Hex(digest, CODEC_DAG_CBOR) };
}

// ── Diamond Resolver, Capability Intersection & Lock Generator ──────────────

interface IncomingRequirement {
  readonly from: string;
  readonly constraint: string;
  readonly ref: string;
  readonly expectedDefCid: string;
  readonly effectiveGrant: readonly string[];
}

export function resolveAndGenerateLockfile(input: ResolveInput): {
  lockfile: Ksl2PackageLockfile;
  capabilityAudit: readonly CapabilityAuditRow[];
} {
  parseSemver(input.amuToolchainVersion);
  const rootEffective = validateCapabilityPolicy(input.rootPolicy);

  // Index registry manifests by packageName (fail-closed on conflicting duplicate same-version DefCIDs)
  const byPkg = new Map<string, PackageManifest[]>();
  for (const m of input.registry) {
    const list = byPkg.get(m.packageName) ?? [];
    const sameVer = list.find((x) => x.version === m.version);
    if (sameVer && sameVer.defCid !== m.defCid) {
      throw new SupplyChainRefusalError(
        "DIAMOND_DEFCID_CONFLICT",
        `Registry equivocation: ${m.packageName}@${m.version} appears with two different DefCIDs`,
        { packageName: m.packageName, version: m.version, firstDefCid: sameVer.defCid, secondDefCid: m.defCid },
      );
    }
    if (!sameVer) list.push(m);
    byPkg.set(m.packageName, list);
  }

  // Deterministic fixed-point graph collection with cycle detection & diamond constraint gathering
  const requirements = new Map<string, IncomingRequirement[]>();
  const resolved = new Map<string, PackageManifest>();
  const visiting = new Set<string>();

  const recordEdge = (parentName: string, parentEffective: readonly string[], edge: DependencyEdge): void => {
    assertPinnedRef(edge.ref, edge.expectedDefCid, `${parentName} -> ${edge.packageName}`);
    const grant = computeIntersectedGrant(
      parentEffective,
      edge.grantedCapabilities,
      input.rootPolicy.egressEnabled,
      parentName,
      edge.packageName,
    );
    const reqs = requirements.get(edge.packageName) ?? [];
    reqs.push({
      from: parentName,
      constraint: edge.constraint,
      ref: edge.ref,
      expectedDefCid: edge.expectedDefCid!,
      effectiveGrant: grant,
    });
    requirements.set(edge.packageName, reqs);
  };

  const selectCandidate = (pkgName: string): PackageManifest => {
    const reqs = requirements.get(pkgName) ?? [];
    const candidates = byPkg.get(pkgName) ?? [];
    if (candidates.length === 0) {
      throw new SupplyChainRefusalError(
        "MISSING_LOCK_ENTRY",
        `Package "${pkgName}" not found in content-addressed registry`,
        { packageName: pkgName },
      );
    }

    // Check if multiple incoming edges disagree on pinned DefCID (diamond split-brain)
    const distinctPinnedDefCids = [...new Set(reqs.map((r) => r.expectedDefCid))];
    if (distinctPinnedDefCids.length > 1) {
      // Distinguish pure version conflict vs same-version DefCID equivocation
      const matchingByConstraint = candidates.filter((c) =>
        reqs.every((r) => satisfiesConstraint(c.version, r.constraint)),
      );
      if (matchingByConstraint.length === 0) {
        throw new SupplyChainRefusalError(
          "DIAMOND_VERSION_CONFLICT",
          `Incompatible diamond version constraints for "${pkgName}": ${reqs.map((r) => `${r.from}(${r.constraint})`).join(", ")}`,
          { packageName: pkgName, constraints: reqs.map((r) => ({ from: r.from, constraint: r.constraint })) },
        );
      }
      throw new SupplyChainRefusalError(
        "DIAMOND_DEFCID_CONFLICT",
        `Diamond DefCID conflict for "${pkgName}": callers pin distinct DefCIDs (${distinctPinnedDefCids.join(" vs ")})`,
        { packageName: pkgName, defCids: distinctPinnedDefCids },
      );
    }

    const matching = candidates
      .filter((c) => reqs.every((r) => satisfiesConstraint(c.version, r.constraint)))
      .sort((a, b) => compareSemver(b.version, a.version));

    if (matching.length === 0) {
      throw new SupplyChainRefusalError(
        "DIAMOND_VERSION_CONFLICT",
        `No registry version of "${pkgName}" satisfies all diamond constraints: ${reqs.map((r) => `${r.from}(${r.constraint})`).join(", ")}`,
        { packageName: pkgName, constraints: reqs.map((r) => ({ from: r.from, constraint: r.constraint })) },
      );
    }

    const pinnedDefCid = distinctPinnedDefCids[0]!;
    const chosen = matching.find((c) => c.defCid === pinnedDefCid) ?? matching[0]!;
    if (chosen.defCid !== pinnedDefCid) {
      throw new SupplyChainRefusalError(
        "DEFCID_MISMATCH",
        `Resolved ${pkgName}@${chosen.version} has DefCID "${chosen.defCid}" != caller-pinned "${pinnedDefCid}"`,
        { packageName: pkgName, version: chosen.version, resolvedDefCid: chosen.defCid, pinnedDefCid },
      );
    }

    verifyManifestIntegrity(chosen, input.amuToolchainVersion, input.moduleBytes);
    return chosen;
  };

  // Validate root edges first
  for (const edge of input.rootDependencies) {
    recordEdge(input.entryPackage, rootEffective, edge);
  }

  // Expand closure breadth-first so sibling diamond callers record all incoming
  // constraints & DefCID pins on shared dependencies before resolution, while
  // still performing exact DFS cycle detection on the dependency DAG.
  const depGraph = new Map<string, string[]>();
  const queue: string[] = [];
  const queued = new Set<string>();

  for (const edge of input.rootDependencies) {
    if (!queued.has(edge.packageName)) {
      queued.add(edge.packageName);
      queue.push(edge.packageName);
    }
  }

  while (queue.length > 0) {
    const frontier = queue.splice(0, queue.length);
    for (const pkgName of frontier) {
      const chosen = selectCandidate(pkgName);
      const already = resolved.get(pkgName);
      if (already && already.defCid !== chosen.defCid) {
        throw new SupplyChainRefusalError(
          "DIAMOND_DEFCID_CONFLICT",
          `Package "${pkgName}" resolved to two different DefCIDs during traversal`,
          { packageName: pkgName, firstDefCid: already.defCid, secondDefCid: chosen.defCid },
        );
      }
      resolved.set(pkgName, chosen);
      depGraph.set(
        pkgName,
        chosen.dependencies.map((d) => d.packageName),
      );

      const reqs = requirements.get(pkgName) ?? [];
      const effective = intersectAllGrantSets(reqs.map((r) => r.effectiveGrant));

      for (const dep of chosen.dependencies) {
        recordEdge(pkgName, effective, dep);
        if (!queued.has(dep.packageName)) {
          queued.add(dep.packageName);
          queue.push(dep.packageName);
        }
      }
    }
  }

  // Exact DFS cycle check over the resolved dependency graph
  const color = new Map<string, 0 | 1 | 2>();
  const dfsCycle = (node: string, stack: readonly string[]): void => {
    color.set(node, 1);
    for (const nxt of depGraph.get(node) ?? []) {
      const st = color.get(nxt) ?? 0;
      if (st === 1) {
        throw new SupplyChainRefusalError(
          "DEPENDENCY_CYCLE_DETECTED",
          `Dependency cycle detected: ${[...stack, node, nxt].join(" -> ")}`,
          { cycle: [...stack, node, nxt] },
        );
      }
      if (st === 0) dfsCycle(nxt, [...stack, node]);
    }
    color.set(node, 2);
  };
  for (const pkgName of [...resolved.keys()].sort()) {
    if ((color.get(pkgName) ?? 0) === 0) {
      dfsCycle(pkgName, [input.entryPackage]);
    }
  }
  void visiting;

  // Final pass after full diamond graph is collected: re-validate every package against ALL incoming requirements
  const moduleOwnerMap = new Map<string, { packageName: string; defCid: string }>();
  const lockEntries: PackageLockEntry[] = [];
  const capabilityAudit: CapabilityAuditRow[] = [];

  for (const pkgName of [...resolved.keys()].sort()) {
    const chosen = selectCandidate(pkgName);
    const reqs = requirements.get(pkgName) ?? [];

    // Strictest least-privilege intersection across every incoming diamond path
    const effectiveGrant = intersectAllGrantSets(reqs.map((r) => r.effectiveGrant));
    const effectiveSet = new Set(effectiveGrant);

    for (const reqCap of chosen.requestedCapabilities) {
      if (isNetworkCapability(reqCap) && !input.rootPolicy.egressEnabled) {
        throw new SupplyChainRefusalError(
          "EGRESS_DENIED_BY_DEFAULT",
          `Package ${chosen.packageName}@${chosen.version} requests network capability "${reqCap}" while egressEnabled=false`,
          { packageName: chosen.packageName, capability: reqCap },
        );
      }
      if (!effectiveSet.has(reqCap)) {
        throw new SupplyChainRefusalError(
          "CAPABILITY_ESCALATION_DENIED",
          `Package ${chosen.packageName}@${chosen.version} requests capability "${reqCap}" outside caller intersection [${effectiveGrant.join(", ")}]`,
          {
            packageName: chosen.packageName,
            version: chosen.version,
            escalatedCapability: reqCap,
            effectiveGrant,
            requiredBy: [...new Set(reqs.map((r) => r.from))].sort(),
          },
        );
      }
    }

    // Anti-downgrade enforcement against previous lockfile (version + monotonic epoch)
    if (input.previousLock) {
      const prev = input.previousLock.entries.find((e) => e.packageName === pkgName);
      if (prev) {
        if (compareSemver(chosen.version, prev.version) < 0) {
          throw new SupplyChainRefusalError(
            "VERSION_DOWNGRADE_REFUSED",
            `Downgrade refused for ${pkgName}: ${chosen.version} < locked floor ${prev.version}`,
            { packageName: pkgName, candidateVersion: chosen.version, previousVersion: prev.version },
          );
        }
        if (chosen.epoch < prev.epoch) {
          throw new SupplyChainRefusalError(
            "EPOCH_DOWNGRADE_REFUSED",
            `Epoch downgrade refused for ${pkgName}: epoch ${chosen.epoch} < locked epoch ${prev.epoch}`,
            { packageName: pkgName, candidateEpoch: chosen.epoch, previousEpoch: prev.epoch },
          );
        }
      }
    }

    // Canonical module uniqueness across packages (detect conflicting DefCID for same module)
    for (const mod of chosen.modules) {
      const existing = moduleOwnerMap.get(mod.moduleName);
      if (existing && existing.defCid !== mod.defCid) {
        throw new SupplyChainRefusalError(
          "MODULE_DEFCID_CONFLICT",
          `Canonical module "${mod.moduleName}" bound to two distinct DefCIDs (${existing.packageName}:${existing.defCid} vs ${chosen.packageName}:${mod.defCid})`,
          {
            moduleName: mod.moduleName,
            firstPackage: existing.packageName,
            firstDefCid: existing.defCid,
            secondPackage: chosen.packageName,
            secondDefCid: mod.defCid,
          },
        );
      }
      moduleOwnerMap.set(mod.moduleName, { packageName: chosen.packageName, defCid: mod.defCid });
    }

    const sortedModules = [...chosen.modules].sort((a, b) =>
      a.moduleName < b.moduleName ? -1 : a.moduleName > b.moduleName ? 1 : 0,
    );
    lockEntries.push({
      packageName: chosen.packageName,
      version: chosen.version,
      epoch: chosen.epoch,
      repoRid: chosen.repoRid,
      ref: chosen.ref,
      defCid: chosen.defCid,
      manifestCid: chosen.manifestCid,
      minAmuVersion: chosen.minAmuVersion,
      requestedCapabilities: [...new Set(chosen.requestedCapabilities)].sort(),
      effectiveCapabilities: effectiveGrant,
      modules: sortedModules,
      requiredBy: [...new Set(reqs.map((r) => r.from))].sort(),
    });
    capabilityAudit.push({
      packageName: chosen.packageName,
      version: chosen.version,
      requested: [...new Set(chosen.requestedCapabilities)].sort(),
      effectiveGrant,
      escalated: false,
    });
  }

  const ksl2Lines = formatKsl2Lines(input.entryPackage, lockEntries);
  const lockBody: Omit<Ksl2PackageLockfile, "lockSha256" | "lockCid"> = {
    schema: KOTOBA_PKG_LOCK_SCHEMA,
    lockVersion: 2,
    entryPackage: input.entryPackage,
    amuToolchainVersion: input.amuToolchainVersion,
    entries: lockEntries,
    ksl2Lines,
  };
  const { lockSha256, lockCid } = computeLockDigest(lockBody);
  return {
    lockfile: { ...lockBody, lockSha256, lockCid },
    capabilityAudit,
  };
}

function intersectAllGrantSets(sets: readonly (readonly string[])[]): readonly string[] {
  if (sets.length === 0) return [];
  let acc = new Set(sets[0]!);
  for (let i = 1; i < sets.length; i++) {
    const next = new Set(sets[i]!);
    acc = new Set([...acc].filter((x) => next.has(x)));
  }
  return [...acc].sort();
}

// ── Full Supply-Chain Lockfile Verification ─────────────────────────────────

export function verifyLockedSupplyChain(input: VerifyInput): VerificationReceipt {
  const { lockfile } = input;
  const { lockSha256, lockCid } = computeLockDigest({
    schema: lockfile.schema,
    lockVersion: lockfile.lockVersion,
    entryPackage: lockfile.entryPackage,
    amuToolchainVersion: lockfile.amuToolchainVersion,
    entries: lockfile.entries,
    ksl2Lines: lockfile.ksl2Lines,
  });

  if (lockfile.lockSha256 !== lockSha256 || lockfile.lockCid !== lockCid) {
    throw new SupplyChainRefusalError(
      "LOCK_DIGEST_MISMATCH",
      `Lockfile digest mismatch: declared (${lockfile.lockSha256}, ${lockfile.lockCid}) != computed (${lockSha256}, ${lockCid})`,
      {
        declaredSha256: lockfile.lockSha256,
        computedSha256: lockSha256,
        declaredCid: lockfile.lockCid,
        computedCid: lockCid,
      },
    );
  }

  // Re-resolve cleanly from manifests + policy + moduleBytes + previousLock
  const { lockfile: expectedLock, capabilityAudit } = resolveAndGenerateLockfile({
    entryPackage: input.entryPackage,
    amuToolchainVersion: input.amuToolchainVersion,
    rootPolicy: input.rootPolicy,
    rootDependencies: input.rootDependencies,
    registry: input.registry,
    previousLock: input.previousLock,
    moduleBytes: input.moduleBytes,
  });

  // Verify every required package exists in the presented lockfile with exact DefCID, version, epoch & modules
  const presentedByPkg = new Map<string, PackageLockEntry>();
  for (const entry of lockfile.entries) {
    const existing = presentedByPkg.get(entry.packageName);
    if (existing) {
      throw new SupplyChainRefusalError(
        "DIAMOND_DEFCID_CONFLICT",
        `Lockfile contains duplicate entries for canonical package "${entry.packageName}"`,
        { packageName: entry.packageName, firstDefCid: existing.defCid, secondDefCid: entry.defCid },
      );
    }
    presentedByPkg.set(entry.packageName, entry);
  }

  for (const expectedEntry of expectedLock.entries) {
    const presented = presentedByPkg.get(expectedEntry.packageName);
    if (!presented) {
      throw new SupplyChainRefusalError(
        "MISSING_LOCK_ENTRY",
        `Lockfile is missing required dependency entry for "${expectedEntry.packageName}@${expectedEntry.version}"`,
        { packageName: expectedEntry.packageName, expectedVersion: expectedEntry.version },
      );
    }
    if (presented.defCid !== expectedEntry.defCid) {
      throw new SupplyChainRefusalError(
        "DEFCID_MISMATCH",
        `Locked DefCID for "${expectedEntry.packageName}" ("${presented.defCid}") != verified manifest DefCID ("${expectedEntry.defCid}")`,
        { packageName: expectedEntry.packageName, lockedDefCid: presented.defCid, verifiedDefCid: expectedEntry.defCid },
      );
    }
    if (compareSemver(presented.version, expectedEntry.version) < 0) {
      throw new SupplyChainRefusalError(
        "VERSION_DOWNGRADE_REFUSED",
        `Locked version for "${expectedEntry.packageName}" (${presented.version}) is lower than required (${expectedEntry.version})`,
        { packageName: expectedEntry.packageName, lockedVersion: presented.version, requiredVersion: expectedEntry.version },
      );
    }
    if (presented.epoch < expectedEntry.epoch) {
      throw new SupplyChainRefusalError(
        "EPOCH_DOWNGRADE_REFUSED",
        `Locked epoch for "${expectedEntry.packageName}" (${presented.epoch}) is lower than verified epoch (${expectedEntry.epoch})`,
        { packageName: expectedEntry.packageName, lockedEpoch: presented.epoch, verifiedEpoch: expectedEntry.epoch },
      );
    }
    if (presented.manifestCid !== expectedEntry.manifestCid) {
      throw new SupplyChainRefusalError(
        "MANIFEST_CID_MISMATCH",
        `Locked manifestCid for "${expectedEntry.packageName}" does not match verified manifest`,
        { packageName: expectedEntry.packageName },
      );
    }
    for (const expectedMod of expectedEntry.modules) {
      const presentedMod = presented.modules.find((m) => m.moduleName === expectedMod.moduleName);
      if (!presentedMod) {
        throw new SupplyChainRefusalError(
          "MISSING_LOCK_ENTRY",
          `Lockfile entry for "${expectedEntry.packageName}" is missing module "${expectedMod.moduleName}"`,
          { packageName: expectedEntry.packageName, moduleName: expectedMod.moduleName },
        );
      }
      if (presentedMod.sha256 !== expectedMod.sha256 || presentedMod.defCid !== expectedMod.defCid) {
        throw new SupplyChainRefusalError(
          "DEFCID_MISMATCH",
          `Locked module "${expectedMod.moduleName}" digest mismatch`,
          { moduleName: expectedMod.moduleName, locked: presentedMod, verified: expectedMod },
        );
      }
    }
  }

  return buildReceipt({
    mode: "verify",
    ok: true,
    entryPackage: input.entryPackage,
    amuToolchainVersion: input.amuToolchainVersion,
    lockfile,
    egressEnabled: input.rootPolicy.egressEnabled,
    capabilityAudit,
  });
}

// ── Repository native/native.json Read-Only Pin Audit ───────────────────────

export function auditNativeJsonPins(repoRoot: string): {
  nativeJsonPath: string;
  amuRevision: string;
  amuFileCount: number;
  libraryFileCount: number;
  registeredTestSuites: number;
  allPinsValidSha256: boolean;
} {
  const nativeJsonPath = join(repoRoot, "native", "native.json");
  const raw = JSON.parse(readFileSync(nativeJsonPath, "utf8")) as {
    amu?: { revision?: string; files?: Record<string, string> };
    libraries?: Array<{ revision?: string; files?: Record<string, string> }>;
    tests?: string[];
  };
  const amuFiles = raw.amu?.files ?? {};
  let amuFileCount = 0;
  let allValid = true;
  for (const digest of Object.values(amuFiles)) {
    amuFileCount++;
    if (!isValidSha256Hex(digest)) allValid = false;
  }
  let libraryFileCount = 0;
  for (const lib of raw.libraries ?? []) {
    for (const digest of Object.values(lib.files ?? {})) {
      libraryFileCount++;
      if (!isValidSha256Hex(digest)) allValid = false;
    }
  }
  if (!allValid) {
    throw new SupplyChainRefusalError(
      "INVALID_SHA256",
      "native/native.json contains an invalid SHA-256 digest pin",
      { nativeJsonPath },
    );
  }
  return {
    nativeJsonPath: "native/native.json",
    amuRevision: raw.amu?.revision ?? "unknown",
    amuFileCount,
    libraryFileCount,
    registeredTestSuites: Array.isArray(raw.tests) ? raw.tests.length : 0,
    allPinsValidSha256: allValid,
  };
}

// ── Deterministic Receipt Builder ───────────────────────────────────────────

function buildReceipt(args: {
  mode: "dry-run" | "verify";
  ok: boolean;
  entryPackage: string;
  amuToolchainVersion: string;
  lockfile: Ksl2PackageLockfile | null;
  egressEnabled: boolean;
  capabilityAudit: readonly CapabilityAuditRow[];
  nativeRepoAudit?: VerificationReceipt["nativeRepoAudit"];
  negativeControls?: readonly NegativeControlResult[];
  refusal?: VerificationReceipt["refusal"];
}): VerificationReceipt {
  const moduleCount = args.lockfile
    ? args.lockfile.entries.reduce((sum, e) => sum + e.modules.length, 0)
    : 0;
  const payload = {
    schema: KOTOBA_PKG_RECEIPT_SCHEMA,
    mode: args.mode,
    ok: args.ok,
    entryPackage: args.entryPackage,
    amuToolchainVersion: args.amuToolchainVersion,
    lockfile: args.lockfile,
    resolvedPackageCount: args.lockfile ? args.lockfile.entries.length : 0,
    moduleCount,
    capabilityAudit: {
      policyContract: "ADR-2608130100" as const,
      egressEnabled: args.egressEnabled,
      ambientAuthorityAllowed: false as const,
      escalationsDetected: args.capabilityAudit.filter((c) => c.escalated).length,
      packages: args.capabilityAudit,
    },
    ...(args.nativeRepoAudit ? { nativeRepoAudit: args.nativeRepoAudit } : {}),
    ...(args.negativeControls ? { negativeControls: args.negativeControls } : {}),
    ...(args.refusal ? { refusal: args.refusal } : {}),
  };
  const digest = computeDigestEnvelope(payload, CODEC_DAG_CBOR);
  return { ...payload, digest };
}

// ── Canonical Built-in Diamond Supply-Chain Fixture & Negative Controls ─────

export function createCanonicalFixture(): {
  entryPackage: string;
  amuToolchainVersion: string;
  rootPolicy: CapabilityPolicy;
  rootDependencies: readonly DependencyEdge[];
  registry: readonly PackageManifest[];
  moduleBytes: Readonly<Record<string, string>>;
  lockfile: Ksl2PackageLockfile;
} {
  const jsonSrc = "(ns kotoba.json.core (:export [parse-json])) (defn parse-json [s :string] :string s)\n";
  const schemaSrc =
    "(ns kotoba.schema.core (:require [kotoba.json.core :as j]) (:export [check])) (defn check [s :string] :string (j/parse-json s))\n";
  const readerSrc =
    "(ns kotoba.reader.fs (:require [kotoba.json.core :as j]) (:export [load-doc])) (defn load-doc [s :string] :string (j/parse-json s))\n";

  const jsonDig = computeModuleDigest(jsonSrc);
  const schemaDig = computeModuleDigest(schemaSrc);
  const readerDig = computeModuleDigest(readerSrc);

  const repoRidJson = cidv1FromSha256Hex(sha256Hex("repo:kotoba-lang/json"), CODEC_DAG_CBOR);
  const repoRidSchema = cidv1FromSha256Hex(sha256Hex("repo:kotoba-lang/schema-kit"), CODEC_DAG_CBOR);
  const repoRidReader = cidv1FromSha256Hex(sha256Hex("repo:kotoba-lang/doc-reader"), CODEC_DAG_CBOR);

  const jsonManifest = sealPackageManifest({
    packageName: "kotoba-lang/json",
    version: "1.4.2",
    epoch: 3,
    repoRid: repoRidJson,
    ref: "refs/tags/v1.4.2",
    minAmuVersion: "0.4.0",
    requestedCapabilities: [],
    modules: [
      {
        moduleName: "kotoba.json.core",
        path: "packages/kotoba-json/src/kotoba/json/core.kotoba",
        sha256: jsonDig.sha256,
        defCid: jsonDig.defCid,
      },
    ],
    dependencies: [],
  });

  const schemaManifest = sealPackageManifest({
    packageName: "kotoba-lang/schema-kit",
    version: "2.1.0",
    epoch: 2,
    repoRid: repoRidSchema,
    ref: "refs/tags/v2.1.0",
    minAmuVersion: "0.4.0",
    requestedCapabilities: [],
    modules: [
      {
        moduleName: "kotoba.schema.core",
        path: "packages/kotoba-schema-kit/src/kotoba/schema/core.kotoba",
        sha256: schemaDig.sha256,
        defCid: schemaDig.defCid,
      },
    ],
    dependencies: [
      {
        packageName: "kotoba-lang/json",
        constraint: ">=1.0.0 <2.0.0",
        ref: "refs/tags/v1.4.2",
        expectedDefCid: jsonManifest.defCid,
        grantedCapabilities: [],
      },
    ],
  });

  const readerManifest = sealPackageManifest({
    packageName: "kotoba-lang/doc-reader",
    version: "1.2.0",
    epoch: 2,
    repoRid: repoRidReader,
    ref: "refs/tags/v1.2.0",
    minAmuVersion: "0.4.0",
    requestedCapabilities: [":fs/read"],
    modules: [
      {
        moduleName: "kotoba.reader.fs",
        path: "packages/kotoba-doc-reader/src/kotoba/reader/fs.kotoba",
        sha256: readerDig.sha256,
        defCid: readerDig.defCid,
      },
    ],
    dependencies: [
      {
        packageName: "kotoba-lang/json",
        constraint: "^1.2.0",
        ref: "refs/tags/v1.4.2",
        expectedDefCid: jsonManifest.defCid,
        grantedCapabilities: [],
      },
    ],
  });

  const rootDependencies: readonly DependencyEdge[] = [
    {
      packageName: "kotoba-lang/schema-kit",
      constraint: "^2.0.0",
      ref: "refs/tags/v2.1.0",
      expectedDefCid: schemaManifest.defCid,
      grantedCapabilities: [],
    },
    {
      packageName: "kotoba-lang/doc-reader",
      constraint: "^1.2.0",
      ref: "refs/tags/v1.2.0",
      expectedDefCid: readerManifest.defCid,
      grantedCapabilities: [":fs/read"],
    },
  ];

  const moduleBytes: Readonly<Record<string, string>> = {
    "packages/kotoba-json/src/kotoba/json/core.kotoba": jsonSrc,
    "packages/kotoba-schema-kit/src/kotoba/schema/core.kotoba": schemaSrc,
    "packages/kotoba-doc-reader/src/kotoba/reader/fs.kotoba": readerSrc,
  };

  const rootPolicy: CapabilityPolicy = {
    grantedCapabilities: [":fs/read"],
    egressEnabled: false,
  };

  const entryPackage = "kotoba-lang/sample-app";
  const amuToolchainVersion = "0.5.0";
  const registry = [jsonManifest, schemaManifest, readerManifest];

  const { lockfile } = resolveAndGenerateLockfile({
    entryPackage,
    amuToolchainVersion,
    rootPolicy,
    rootDependencies,
    registry,
    moduleBytes,
  });

  return {
    entryPackage,
    amuToolchainVersion,
    rootPolicy,
    rootDependencies,
    registry,
    moduleBytes,
    lockfile,
  };
}

function runNegativeControl(
  id: string,
  expectedCode: RefusalCode,
  fn: () => unknown,
): NegativeControlResult {
  try {
    fn();
    return {
      id,
      expectedCode,
      actualCode: "UNEXPECTED_ACCEPT",
      refused: false,
      matched: false,
    };
  } catch (err) {
    if (err instanceof SupplyChainRefusalError) {
      return {
        id,
        expectedCode,
        actualCode: err.code,
        refused: true,
        matched: err.code === expectedCode,
      };
    }
    throw err;
  }
}

export function runCanonicalNegativeControls(): readonly NegativeControlResult[] {
  const fx = createCanonicalFixture();
  const jsonManifest = fx.registry.find((m) => m.packageName === "kotoba-lang/json")!;
  const schemaManifest = fx.registry.find((m) => m.packageName === "kotoba-lang/schema-kit")!;

  const controls: NegativeControlResult[] = [
    // 1. Tampered module bytes
    runNegativeControl("neg-tampered-module-bytes", "MODULE_BYTES_TAMPERED", () =>
      verifyLockedSupplyChain({
        ...fx,
        moduleBytes: {
          ...fx.moduleBytes,
          "packages/kotoba-json/src/kotoba/json/core.kotoba":
            "(ns kotoba.json.core (:export [parse-json])) (defn parse-json [s :string] :string \"PWNED\")\n",
        },
      }),
    ),

    // 2. Tampered DefCID
    runNegativeControl("neg-tampered-defcid", "DEFCID_MISMATCH", () => {
      const badDefCid = cidv1FromSha256Hex("0".repeat(64), CODEC_DAG_CBOR);
      const tamperedRegistry = fx.registry.map((m) =>
        m.packageName === "kotoba-lang/json" ? { ...m, defCid: badDefCid } : m,
      );
      resolveAndGenerateLockfile({
        entryPackage: fx.entryPackage,
        amuToolchainVersion: fx.amuToolchainVersion,
        rootPolicy: fx.rootPolicy,
        rootDependencies: fx.rootDependencies,
        registry: tamperedRegistry,
        moduleBytes: fx.moduleBytes,
      });
    }),

    // 3. Version downgrade vs previous lock
    runNegativeControl("neg-version-downgrade", "VERSION_DOWNGRADE_REFUSED", () => {
      const olderJson = sealPackageManifest({
        ...jsonManifest,
        version: "1.3.0",
        epoch: 3,
        ref: "refs/tags/v1.3.0",
        defCid: undefined,
      });
      resolveAndGenerateLockfile({
        entryPackage: fx.entryPackage,
        amuToolchainVersion: fx.amuToolchainVersion,
        rootPolicy: fx.rootPolicy,
        rootDependencies: [
          {
            packageName: "kotoba-lang/json",
            constraint: "^1.0.0",
            ref: "refs/tags/v1.3.0",
            expectedDefCid: olderJson.defCid,
            grantedCapabilities: [],
          },
        ],
        registry: [olderJson],
        previousLock: fx.lockfile,
      });
    }),

    // 4. Epoch downgrade vs previous lock
    runNegativeControl("neg-epoch-downgrade", "EPOCH_DOWNGRADE_REFUSED", () => {
      const lowerEpochJson = sealPackageManifest({
        ...jsonManifest,
        version: "1.4.2",
        epoch: 1,
        defCid: undefined,
      });
      resolveAndGenerateLockfile({
        entryPackage: fx.entryPackage,
        amuToolchainVersion: fx.amuToolchainVersion,
        rootPolicy: fx.rootPolicy,
        rootDependencies: [
          {
            packageName: "kotoba-lang/json",
            constraint: "^1.4.0",
            ref: "refs/tags/v1.4.2",
            expectedDefCid: lowerEpochJson.defCid,
            grantedCapabilities: [],
          },
        ],
        registry: [lowerEpochJson],
        previousLock: fx.lockfile,
      });
    }),

    // 5. Mutable unpinned branch reference (`main`)
    runNegativeControl("neg-mutable-ref-main", "MUTABLE_REF_FORBIDDEN", () =>
      resolveAndGenerateLockfile({
        entryPackage: fx.entryPackage,
        amuToolchainVersion: fx.amuToolchainVersion,
        rootPolicy: fx.rootPolicy,
        rootDependencies: [
          {
            packageName: "kotoba-lang/json",
            constraint: "^1.4.0",
            ref: "main",
            expectedDefCid: jsonManifest.defCid,
          },
        ],
        registry: fx.registry,
      }),
    ),

    // 6. Mutable `latest` ref
    runNegativeControl("neg-mutable-ref-latest", "MUTABLE_REF_FORBIDDEN", () =>
      resolveAndGenerateLockfile({
        entryPackage: fx.entryPackage,
        amuToolchainVersion: fx.amuToolchainVersion,
        rootPolicy: fx.rootPolicy,
        rootDependencies: [
          {
            packageName: "kotoba-lang/json",
            constraint: "^1.4.0",
            ref: "latest",
            expectedDefCid: jsonManifest.defCid,
          },
        ],
        registry: fx.registry,
      }),
    ),

    // 7. Missing DefCID pin
    runNegativeControl("neg-missing-defcid-pin", "MISSING_DEFCID_PIN", () =>
      resolveAndGenerateLockfile({
        entryPackage: fx.entryPackage,
        amuToolchainVersion: fx.amuToolchainVersion,
        rootPolicy: fx.rootPolicy,
        rootDependencies: [
          {
            packageName: "kotoba-lang/json",
            constraint: "^1.4.0",
            ref: "refs/tags/v1.4.2",
          },
        ],
        registry: fx.registry,
      }),
    ),

    // 8. Missing lock entry
    runNegativeControl("neg-missing-lock-entry", "MISSING_LOCK_ENTRY", () => {
      const strippedEntries = fx.lockfile.entries.filter((e) => e.packageName !== "kotoba-lang/json");
      const body: Omit<Ksl2PackageLockfile, "lockSha256" | "lockCid"> = {
        ...fx.lockfile,
        entries: strippedEntries,
        ksl2Lines: formatKsl2Lines(fx.entryPackage, strippedEntries),
      };
      const { lockSha256, lockCid } = computeLockDigest(body);
      verifyLockedSupplyChain({
        ...fx,
        lockfile: { ...body, lockSha256, lockCid },
      });
    }),

    // 9. Transitive capability escalation (doc-reader tries to grant :fs/write or child requests :fs/read without grant)
    runNegativeControl("neg-transitive-capability-escalation", "CAPABILITY_ESCALATION_DENIED", () => {
      const greedyJson = sealPackageManifest({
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
            expectedDefCid: greedyJson.defCid,
            grantedCapabilities: [],
          },
        ],
        defCid: undefined,
      });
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
        ],
        registry: [greedyJson, updatedSchema],
      });
    }),

    // 10. Egress denied by default (ADR-2608130100)
    runNegativeControl("neg-egress-off-by-default", "EGRESS_DENIED_BY_DEFAULT", () => {
      const netPkg = sealPackageManifest({
        ...jsonManifest,
        requestedCapabilities: [":net/http"],
        defCid: undefined,
      });
      resolveAndGenerateLockfile({
        entryPackage: fx.entryPackage,
        amuToolchainVersion: fx.amuToolchainVersion,
        rootPolicy: { grantedCapabilities: [], egressEnabled: false },
        rootDependencies: [
          {
            packageName: "kotoba-lang/json",
            constraint: "^1.4.0",
            ref: "refs/tags/v1.4.2",
            expectedDefCid: netPkg.defCid,
            grantedCapabilities: [],
          },
        ],
        registry: [netPkg],
      });
    }),

    // 11. Diamond incompatible version constraint conflict
    runNegativeControl("neg-diamond-version-conflict", "DIAMOND_VERSION_CONFLICT", () => {
      const jsonV2 = sealPackageManifest({
        ...jsonManifest,
        version: "2.0.0",
        epoch: 4,
        ref: "refs/tags/v2.0.0",
        defCid: undefined,
      });
      const conflictSchema = sealPackageManifest({
        ...schemaManifest,
        dependencies: [
          {
            packageName: "kotoba-lang/json",
            constraint: "^2.0.0",
            ref: "refs/tags/v2.0.0",
            expectedDefCid: jsonV2.defCid,
            grantedCapabilities: [],
          },
        ],
        defCid: undefined,
      });
      const readerManifest = fx.registry.find((m) => m.packageName === "kotoba-lang/doc-reader")!;
      resolveAndGenerateLockfile({
        entryPackage: fx.entryPackage,
        amuToolchainVersion: fx.amuToolchainVersion,
        rootPolicy: fx.rootPolicy,
        rootDependencies: [
          {
            packageName: "kotoba-lang/schema-kit",
            constraint: "^2.0.0",
            ref: "refs/tags/v2.1.0",
            expectedDefCid: conflictSchema.defCid,
            grantedCapabilities: [],
          },
          {
            packageName: "kotoba-lang/doc-reader",
            constraint: "^1.2.0",
            ref: "refs/tags/v1.2.0",
            expectedDefCid: readerManifest.defCid,
            grantedCapabilities: [":fs/read"],
          },
        ],
        registry: [jsonManifest, jsonV2, conflictSchema, readerManifest],
      });
    }),

    // 12. Diamond DefCID split-brain conflict (same version constraint, two distinct DefCIDs)
    runNegativeControl("neg-diamond-defcid-conflict", "DIAMOND_DEFCID_CONFLICT", () => {
      const evilDefCid = cidv1FromSha256Hex("f".repeat(64), CODEC_DAG_CBOR);
      const conflictSchema = sealPackageManifest({
        ...schemaManifest,
        dependencies: [
          {
            packageName: "kotoba-lang/json",
            constraint: "^1.4.0",
            ref: "refs/tags/v1.4.2",
            expectedDefCid: evilDefCid,
            grantedCapabilities: [],
          },
        ],
        defCid: undefined,
      });
      const readerManifest = fx.registry.find((m) => m.packageName === "kotoba-lang/doc-reader")!;
      resolveAndGenerateLockfile({
        entryPackage: fx.entryPackage,
        amuToolchainVersion: fx.amuToolchainVersion,
        rootPolicy: fx.rootPolicy,
        rootDependencies: [
          {
            packageName: "kotoba-lang/schema-kit",
            constraint: "^2.0.0",
            ref: "refs/tags/v2.1.0",
            expectedDefCid: conflictSchema.defCid,
            grantedCapabilities: [],
          },
          {
            packageName: "kotoba-lang/doc-reader",
            constraint: "^1.2.0",
            ref: "refs/tags/v1.2.0",
            expectedDefCid: readerManifest.defCid,
            grantedCapabilities: [":fs/read"],
          },
        ],
        registry: [jsonManifest, conflictSchema, readerManifest],
      });
    }),

    // 13. Incompatible Amu toolchain version
    runNegativeControl("neg-amu-toolchain-incompatible", "AMU_TOOLCHAIN_INCOMPATIBLE", () =>
      resolveAndGenerateLockfile({
        entryPackage: fx.entryPackage,
        amuToolchainVersion: "0.3.9",
        rootPolicy: fx.rootPolicy,
        rootDependencies: fx.rootDependencies,
        registry: fx.registry,
        moduleBytes: fx.moduleBytes,
      }),
    ),
  ];

  return controls;
}

export function runCli(argv: readonly string[], repoRoot: string): { exitCode: number; receipt: VerificationReceipt } {
  const dryRun = argv.includes("--dry-run");
  const verify = argv.includes("--verify");
  const inputIdx = argv.indexOf("--input");
  const inputPath = inputIdx >= 0 ? argv[inputIdx + 1] : undefined;

  if (!dryRun && !verify) {
    throw new Error(
      "Usage: node tools/kotoba-pkg-registry.mts (--dry-run | --verify | --sign | --verify-sig | --pack | --unpack | --audit | --sbom)",
    );
  }

  const nativeJsonExists = existsSync(join(repoRoot, "native", "native.json"));
  const nativeRepoAudit = nativeJsonExists ? auditNativeJsonPins(repoRoot) : undefined;

  if (dryRun) {
    const fx = createCanonicalFixture();
    const { lockfile, capabilityAudit } = resolveAndGenerateLockfile({
      entryPackage: fx.entryPackage,
      amuToolchainVersion: fx.amuToolchainVersion,
      rootPolicy: fx.rootPolicy,
      rootDependencies: fx.rootDependencies,
      registry: fx.registry,
      moduleBytes: fx.moduleBytes,
    });
    const negativeControls = runCanonicalNegativeControls();
    const allNegMatched = negativeControls.every((c) => c.matched);
    const receipt = buildReceipt({
      mode: "dry-run",
      ok: allNegMatched,
      entryPackage: fx.entryPackage,
      amuToolchainVersion: fx.amuToolchainVersion,
      lockfile,
      egressEnabled: fx.rootPolicy.egressEnabled,
      capabilityAudit,
      nativeRepoAudit,
      negativeControls,
    });
    return { exitCode: allNegMatched ? 0 : 1, receipt };
  }

  // --verify mode
  try {
    let verifyInput: VerifyInput;
    if (inputPath) {
      const parsed = JSON.parse(readFileSync(resolve(inputPath), "utf8")) as VerifyInput;
      verifyInput = parsed;
    } else {
      const fx = createCanonicalFixture();
      verifyInput = {
        entryPackage: fx.entryPackage,
        amuToolchainVersion: fx.amuToolchainVersion,
        rootPolicy: fx.rootPolicy,
        rootDependencies: fx.rootDependencies,
        registry: fx.registry,
        lockfile: fx.lockfile,
        moduleBytes: fx.moduleBytes,
      };
    }
    const baseReceipt = verifyLockedSupplyChain(verifyInput);
    const negativeControls = inputPath ? undefined : runCanonicalNegativeControls();
    const allNegOk = negativeControls ? negativeControls.every((c) => c.matched) : true;
    const receipt = buildReceipt({
      mode: "verify",
      ok: baseReceipt.ok && allNegOk,
      entryPackage: baseReceipt.entryPackage,
      amuToolchainVersion: baseReceipt.amuToolchainVersion,
      lockfile: baseReceipt.lockfile,
      egressEnabled: baseReceipt.capabilityAudit.egressEnabled,
      capabilityAudit: baseReceipt.capabilityAudit.packages,
      nativeRepoAudit,
      negativeControls,
    });
    return { exitCode: receipt.ok ? 0 : 1, receipt };
  } catch (err) {
    if (err instanceof SupplyChainRefusalError) {
      const receipt = buildReceipt({
        mode: "verify",
        ok: false,
        entryPackage: "unknown",
        amuToolchainVersion: "0.0.0",
        lockfile: null,
        egressEnabled: false,
        capabilityAudit: [],
        nativeRepoAudit,
        refusal: {
          code: err.code,
          message: err.message,
          details: err.details,
        },
      });
      return { exitCode: 1, receipt };
    }
    throw err;
  }
}

// ── Ed25519 Package Bundle Signing & Verification ───────────────────────────

export interface PackageBundlePayload {
  readonly entryPackage: string;
  readonly amuToolchainVersion: string;
  readonly rootPolicy: CapabilityPolicy;
  readonly rootDependencies: readonly DependencyEdge[];
  readonly registry: readonly PackageManifest[];
  readonly lockfile: Ksl2PackageLockfile;
  readonly moduleBytes: Readonly<Record<string, string>>;
}

export interface SignedPackageBundle {
  readonly schema: typeof KOTOBA_SIGNED_BUNDLE_SCHEMA;
  readonly algorithm: "Ed25519";
  readonly keyId: string;
  readonly payloadSha256: string;
  readonly payloadCid: string;
  readonly signatureBase64Url: string;
  readonly payload: PackageBundlePayload;
}

export interface TrustStore {
  readonly trustedKeys: Readonly<Record<string, string | KeyObject>>;
  readonly revokedKeyIds?: readonly string[];
}

export interface EphemeralEd25519KeyPair {
  readonly keyId: string;
  readonly publicKeyPem: string;
  readonly privateKeyPem: string;
}

export interface SignedBundleVerificationResult {
  readonly ok: true;
  readonly keyId: string;
  readonly algorithm: "Ed25519";
  readonly payloadSha256: string;
  readonly payloadCid: string;
  readonly receipt: VerificationReceipt;
}

export function generateEphemeralEd25519KeyPair(keyId: string = "ed25519:kotoba-ephemeral"): EphemeralEd25519KeyPair {
  const { publicKey, privateKey } = generateKeyPairSync("ed25519", {
    publicKeyEncoding: { type: "spki", format: "pem" },
    privateKeyEncoding: { type: "pkcs8", format: "pem" },
  });
  return {
    keyId,
    publicKeyPem: publicKey,
    privateKeyPem: privateKey,
  };
}

function buildSigningMessage(keyId: string, payloadSha256: string, payloadCid: string): Buffer {
  return Buffer.from(`${KOTOBA_SIGNED_BUNDLE_SCHEMA}\n${keyId}\n${payloadSha256}\n${payloadCid}`, "utf8");
}

function toBase64Url(bytes: Uint8Array): string {
  return Buffer.from(bytes)
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");
}

function fromBase64Url(text: string): Buffer | null {
  if (typeof text !== "string" || text.length === 0 || !/^[A-Za-z0-9_-]+$/.test(text)) {
    return null;
  }
  const padLen = (4 - (text.length % 4)) % 4;
  if (padLen === 3) return null;
  const std = text.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat(padLen);
  return Buffer.from(std, "base64");
}

export function signPackageBundle(
  payload: PackageBundlePayload,
  keyId: string,
  privateKey: string | KeyObject,
): SignedPackageBundle {
  if (!keyId || keyId.trim().length === 0) {
    throw new SupplyChainRefusalError("UNTRUSTED_SIGNER_KEY", "Signer keyId must be a non-empty string", { keyId });
  }
  // Never sign an unverified supply chain closure.
  verifyLockedSupplyChain(payload);
  const canonicalPayload = canonicalJson(payload);
  const payloadSha256 = sha256Hex(canonicalPayload);
  const payloadCid = cidv1FromSha256Hex(payloadSha256, CODEC_DAG_CBOR);
  const keyObj = typeof privateKey === "string" ? createPrivateKey(privateKey) : privateKey;
  const sig = cryptoSign(null, buildSigningMessage(keyId, payloadSha256, payloadCid), keyObj);
  return {
    schema: KOTOBA_SIGNED_BUNDLE_SCHEMA,
    algorithm: "Ed25519",
    keyId,
    payloadSha256,
    payloadCid,
    signatureBase64Url: toBase64Url(sig),
    payload,
  };
}

export function verifySignedBundle(
  bundle: SignedPackageBundle,
  trustStore: TrustStore,
): SignedBundleVerificationResult {
  if (!bundle || bundle.schema !== KOTOBA_SIGNED_BUNDLE_SCHEMA || bundle.algorithm !== "Ed25519") {
    throw new SupplyChainRefusalError(
      "INVALID_SIGNATURE",
      "Signed bundle header must declare kotoba.pkg-bundle.signed.v1 and Ed25519",
      { schema: bundle?.schema, algorithm: bundle?.algorithm },
    );
  }
  const revoked = new Set(trustStore.revokedKeyIds ?? []);
  if (revoked.has(bundle.keyId)) {
    throw new SupplyChainRefusalError(
      "REVOKED_SIGNER_KEY",
      `Signer key "${bundle.keyId}" has been revoked`,
      { keyId: bundle.keyId },
    );
  }
  const trustedKey = trustStore.trustedKeys[bundle.keyId];
  if (!trustedKey) {
    throw new SupplyChainRefusalError(
      "UNTRUSTED_SIGNER_KEY",
      `Signer key "${bundle.keyId}" is not in trustStore.trustedKeys`,
      { keyId: bundle.keyId },
    );
  }

  const canonicalPayload = canonicalJson(bundle.payload);
  const actualSha256 = sha256Hex(canonicalPayload);
  const actualCid = cidv1FromSha256Hex(actualSha256, CODEC_DAG_CBOR);
  if (actualSha256 !== bundle.payloadSha256 || actualCid !== bundle.payloadCid) {
    throw new SupplyChainRefusalError(
      "BUNDLE_PAYLOAD_TAMPERED",
      `Signed bundle payload digest mismatch: declared (${bundle.payloadSha256}) != computed (${actualSha256})`,
      {
        keyId: bundle.keyId,
        declaredSha256: bundle.payloadSha256,
        computedSha256: actualSha256,
      },
    );
  }

  const sigBuf = fromBase64Url(bundle.signatureBase64Url);
  if (!sigBuf || sigBuf.length !== 64) {
    throw new SupplyChainRefusalError(
      "INVALID_SIGNATURE",
      `Malformed Ed25519 signature for key "${bundle.keyId}"`,
      { keyId: bundle.keyId },
    );
  }
  const pubKeyObj = typeof trustedKey === "string" ? createPublicKey(trustedKey) : trustedKey;
  const msg = buildSigningMessage(bundle.keyId, bundle.payloadSha256, bundle.payloadCid);
  const valid = cryptoVerify(null, msg, pubKeyObj, sigBuf);
  if (!valid) {
    throw new SupplyChainRefusalError(
      "INVALID_SIGNATURE",
      `Ed25519 signature verification failed for key "${bundle.keyId}"`,
      { keyId: bundle.keyId, payloadCid: bundle.payloadCid },
    );
  }

  const receipt = verifyLockedSupplyChain(bundle.payload);
  return {
    ok: true,
    keyId: bundle.keyId,
    algorithm: "Ed25519",
    payloadSha256: actualSha256,
    payloadCid: actualCid,
    receipt,
  };
}

export function runSignedNegativeControls(): readonly NegativeControlResult[] {
  const fx = createCanonicalFixture();
  const kp = generateEphemeralEd25519KeyPair("ed25519:kotoba-test-ephemeral");
  const signed = signPackageBundle(fx, kp.keyId, kp.privateKeyPem);
  const trustStore: TrustStore = { trustedKeys: { [kp.keyId]: kp.publicKeyPem } };

  return [
    runNegativeControl("neg-sig-tampered-payload-bytes", "BUNDLE_PAYLOAD_TAMPERED", () => {
      const tampered: SignedPackageBundle = {
        ...signed,
        payload: {
          ...signed.payload,
          moduleBytes: {
            ...signed.payload.moduleBytes,
            "packages/kotoba-json/src/kotoba/json/core.kotoba": ";; tampered\n",
          },
        },
      };
      verifySignedBundle(tampered, trustStore);
    }),
    runNegativeControl("neg-sig-untrusted-keyid", "UNTRUSTED_SIGNER_KEY", () => {
      verifySignedBundle(signed, { trustedKeys: {} });
    }),
    runNegativeControl("neg-sig-revoked-keyid", "REVOKED_SIGNER_KEY", () => {
      verifySignedBundle(signed, {
        trustedKeys: { [kp.keyId]: kp.publicKeyPem },
        revokedKeyIds: [kp.keyId],
      });
    }),
    runNegativeControl("neg-sig-invalid-ed25519", "INVALID_SIGNATURE", () => {
      const badSigBytes = fromBase64Url(signed.signatureBase64Url)!;
      badSigBytes[0] = badSigBytes[0]! ^ 0xff;
      verifySignedBundle({ ...signed, signatureBase64Url: toBase64Url(badSigBytes) }, trustStore);
    }),
  ];
}

// ── Deterministic CARv2-Framed Offline Bundle (--pack / --unpack) ───────────

// Standard IPFS CARv2 pragma: 0x0a || CBOR({"version": 2})
const CARV2_PRAGMA = Uint8Array.from([0x0a, 0xa1, 0x67, 0x76, 0x65, 0x72, 0x73, 0x69, 0x6f, 0x6e, 0x02]);
const CARV2_HEADER_SIZE = 40;
const CARV2_DATA_OFFSET = CARV2_PRAGMA.length + CARV2_HEADER_SIZE; // 51

function cidV1ToBinary(cid: string): Uint8Array {
  const parsed = parseCidV1(cid);
  if (!parsed) {
    throw new SupplyChainRefusalError("INVALID_CIDV1", `Cannot serialize invalid CIDv1 "${cid}"`, { cid });
  }
  const digest = Buffer.from(parsed.sha256Hex, "hex");
  const prefix = [...encodeVarint(1), ...encodeVarint(parsed.codec), 0x12, 0x20];
  const out = new Uint8Array(prefix.length + digest.length);
  out.set(prefix, 0);
  out.set(digest, prefix.length);
  return out;
}

function binaryToCidV1(bytes: Uint8Array): { cid: string; codec: number; sha256Hex: string } | null {
  const ver = decodeVarint(bytes, 0);
  if (!ver || ver.value !== 1) return null;
  const codec = decodeVarint(bytes, ver.next);
  if (!codec || (codec.value !== CODEC_DAG_CBOR && codec.value !== CODEC_RAW)) return null;
  const hcode = decodeVarint(bytes, codec.next);
  if (!hcode || hcode.value !== 0x12) return null;
  const hlen = decodeVarint(bytes, hcode.next);
  if (!hlen || hlen.value !== 32) return null;
  if (bytes.length - hlen.next !== 32) return null;
  const digestHex = Buffer.from(bytes.subarray(hlen.next)).toString("hex");
  return {
    cid: cidv1FromSha256Hex(digestHex, codec.value),
    codec: codec.value,
    sha256Hex: digestHex,
  };
}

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
        throw new Error(`DAG-CBOR encoder only permits integers, got ${String(v)}`);
      }
      if (v >= 0) {
        out.push(...encodeCborHead(0, v));
      } else {
        out.push(...encodeCborHead(1, -1 - v));
      }
      return;
    }
    if (v instanceof Uint8Array) {
      out.push(...encodeCborHead(2, v.length));
      for (let i = 0; i < v.length; i++) out.push(v[i]!);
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

function encodeCarV1Header(rootCidBytes: Uint8Array): Uint8Array {
  // Deterministic DAG-CBOR CARv1 header: { "roots": [Tag42(0x00 || rootCidBytes)], "version": 1 }
  // Keys sorted by length/lexicographical DAG-CBOR order: "roots" (len 5) < "version" (len 7)
  const rootsKey = Buffer.from("roots", "utf8");
  const versionKey = Buffer.from("version", "utf8");
  const tag42Payload = new Uint8Array(1 + rootCidBytes.length);
  tag42Payload[0] = 0x00;
  tag42Payload.set(rootCidBytes, 1);

  const cborParts: number[] = [
    ...encodeCborHead(5, 2), // map(2)
    ...encodeCborHead(3, rootsKey.length),
    ...rootsKey,
    ...encodeCborHead(4, 1), // array(1)
    ...encodeCborHead(6, 42), // tag(42)
    ...encodeCborHead(2, tag42Payload.length),
    ...tag42Payload,
    ...encodeCborHead(3, versionKey.length),
    ...versionKey,
    ...encodeCborHead(0, 1), // 1
  ];
  const headerLen = encodeVarint(cborParts.length);
  const out = new Uint8Array(headerLen.length + cborParts.length);
  out.set(headerLen, 0);
  out.set(cborParts, headerLen.length);
  return out;
}

function decodeCarV1Header(carV1: Uint8Array): { rootCid: string; nextOffset: number } {
  const lenDec = decodeVarint(carV1, 0);
  if (!lenDec || lenDec.value <= 0 || lenDec.next + lenDec.value > carV1.length) {
    throw new SupplyChainRefusalError("INVALID_CARV2_HEADER", "CARv1 header length varint is truncated or invalid");
  }
  const hdr = carV1.subarray(lenDec.next, lenDec.next + lenDec.value);
  // Expect exact deterministic CARv1 CBOR structure produced by encodeCarV1Header
  if (hdr.length < 22 || hdr[0] !== 0xa2) {
    throw new SupplyChainRefusalError("INVALID_CARV2_HEADER", "CARv1 header CBOR map is malformed");
  }
  // Find tag 42 (0xd8 0x2a) followed by byte string (0x58 <len> 0x00 <cidBytes>)
  let pos = 1;
  // "roots" (0x65 + 5 bytes)
  if (hdr[pos] !== 0x65 || Buffer.from(hdr.subarray(pos + 1, pos + 6)).toString("utf8") !== "roots") {
    throw new SupplyChainRefusalError("INVALID_CARV2_HEADER", "CARv1 header missing canonical roots key");
  }
  pos += 6;
  // array(1) = 0x81, tag(42) = 0xd8 0x2a
  if (hdr[pos] !== 0x81 || hdr[pos + 1] !== 0xd8 || hdr[pos + 2] !== 0x2a) {
    throw new SupplyChainRefusalError("INVALID_CARV2_HEADER", "CARv1 header roots must contain a single Tag42 CID link");
  }
  pos += 3;
  // byte string header (major 2)
  const bHead = hdr[pos]!;
  if ((bHead >>> 5) !== 2) {
    throw new SupplyChainRefusalError("INVALID_CARV2_HEADER", "CARv1 Tag42 payload must be a CBOR byte string");
  }
  const ai = bHead & 31;
  let cidWrapLen = 0;
  if (ai < 24) {
    cidWrapLen = ai;
    pos += 1;
  } else if (ai === 24 && pos + 1 < hdr.length) {
    cidWrapLen = hdr[pos + 1]!;
    pos += 2;
  } else {
    throw new SupplyChainRefusalError("INVALID_CARV2_HEADER", "CARv1 Tag42 CID length encoding unsupported");
  }
  if (cidWrapLen < 2 || pos + cidWrapLen > hdr.length || hdr[pos] !== 0x00) {
    throw new SupplyChainRefusalError("INVALID_CARV2_HEADER", "CARv1 Tag42 CID must start with 0x00 multibase prefix");
  }
  const cidBytes = hdr.subarray(pos + 1, pos + cidWrapLen);
  pos += cidWrapLen;
  // "version" (0x67 + 7 bytes) + 1 (0x01)
  if (
    pos + 9 !== hdr.length ||
    hdr[pos] !== 0x67 ||
    Buffer.from(hdr.subarray(pos + 1, pos + 8)).toString("utf8") !== "version" ||
    hdr[pos + 8] !== 0x01
  ) {
    throw new SupplyChainRefusalError("INVALID_CARV2_HEADER", "CARv1 header missing canonical version=1 field");
  }
  const parsed = binaryToCidV1(cidBytes);
  if (!parsed) {
    throw new SupplyChainRefusalError("CARV2_ROOT_CID_MISMATCH", "CARv1 header root CID bytes are invalid");
  }
  return { rootCid: parsed.cid, nextOffset: lenDec.next + lenDec.value };
}

export interface CarV2PackResult {
  readonly schema: typeof KOTOBA_CARV2_SCHEMA;
  readonly bytes: Uint8Array;
  readonly rootCid: string;
  readonly carSha256: string;
  readonly carCid: string;
  readonly blockCount: number;
  readonly byteLength: number;
}

export interface CarV2UnpackResult {
  readonly schema: typeof KOTOBA_CARV2_SCHEMA;
  readonly ok: true;
  readonly rootCid: string;
  readonly carSha256: string;
  readonly carCid: string;
  readonly blockCount: number;
  readonly byteLength: number;
  readonly isSigned: boolean;
  readonly bundle: PackageBundlePayload | SignedPackageBundle;
  readonly blocks: readonly { readonly cid: string; readonly sha256: string; readonly byteLength: number }[];
}

function isSignedBundleObject(x: PackageBundlePayload | SignedPackageBundle): x is SignedPackageBundle {
  return (x as SignedPackageBundle).schema === KOTOBA_SIGNED_BUNDLE_SCHEMA;
}

function packCarV2Blocks(
  rootCid: string,
  rootCidBytes: Uint8Array,
  blockMap: ReadonlyMap<string, { cidBytes: Uint8Array; data: Uint8Array }>,
): CarV2PackResult {
  const orderedCids = [rootCid, ...[...blockMap.keys()].filter((c) => c !== rootCid).sort()];
  const carV1Header = encodeCarV1Header(rootCidBytes);
  const sections: Uint8Array[] = [carV1Header];
  for (const cid of orderedCids) {
    const blk = blockMap.get(cid)!;
    const secLen = Uint8Array.from(encodeVarint(blk.cidBytes.length + blk.data.length));
    sections.push(secLen, blk.cidBytes, blk.data);
  }
  const dataSize = sections.reduce((acc, s) => acc + s.length, 0);

  const headerBuf = Buffer.alloc(CARV2_HEADER_SIZE);
  headerBuf.writeBigUInt64LE(BigInt(CARV2_DATA_OFFSET), 16);
  headerBuf.writeBigUInt64LE(BigInt(dataSize), 24);
  headerBuf.writeBigUInt64LE(0n, 32); // indexOffset = 0 (no index)

  const totalBytes = new Uint8Array(CARV2_DATA_OFFSET + dataSize);
  totalBytes.set(CARV2_PRAGMA, 0);
  totalBytes.set(headerBuf, CARV2_PRAGMA.length);
  let cursor = CARV2_DATA_OFFSET;
  for (const s of sections) {
    totalBytes.set(s, cursor);
    cursor += s.length;
  }

  const carSha256 = sha256Hex(totalBytes);
  const carCid = cidv1FromSha256Hex(carSha256, CODEC_RAW);
  return {
    schema: KOTOBA_CARV2_SCHEMA,
    bytes: totalBytes,
    rootCid,
    carSha256,
    carCid,
    blockCount: orderedCids.length,
    byteLength: totalBytes.length,
  };
}

function unpackCarV2Blocks(carBytes: Uint8Array): {
  rootCid: string;
  carSha256: string;
  carCid: string;
  blocks: { cid: string; sha256: string; byteLength: number }[];
  blockDataByCid: Map<string, Uint8Array>;
  rootBlock: Uint8Array;
} {
  if (carBytes.length < CARV2_DATA_OFFSET) {
    throw new SupplyChainRefusalError("INVALID_CARV2_HEADER", "CARv2 archive is shorter than 51-byte pragma+header");
  }
  for (let i = 0; i < CARV2_PRAGMA.length; i++) {
    if (carBytes[i] !== CARV2_PRAGMA[i]) {
      throw new SupplyChainRefusalError("INVALID_CARV2_HEADER", "CARv2 pragma magic bytes mismatch");
    }
  }
  const hdrView = Buffer.from(carBytes.buffer, carBytes.byteOffset + CARV2_PRAGMA.length, CARV2_HEADER_SIZE);
  const dataOffset = Number(hdrView.readBigUInt64LE(16));
  const dataSize = Number(hdrView.readBigUInt64LE(24));
  const indexOffset = Number(hdrView.readBigUInt64LE(32));
  if (
    dataOffset !== CARV2_DATA_OFFSET ||
    dataSize <= 0 ||
    dataOffset + dataSize !== carBytes.length ||
    indexOffset !== 0
  ) {
    throw new SupplyChainRefusalError(
      "INVALID_CARV2_HEADER",
      `CARv2 header framing mismatch (dataOffset=${dataOffset}, dataSize=${dataSize}, total=${carBytes.length})`,
      { dataOffset, dataSize, indexOffset, totalBytes: carBytes.length },
    );
  }

  const carV1 = carBytes.subarray(dataOffset, dataOffset + dataSize);
  const { rootCid, nextOffset } = decodeCarV1Header(carV1);

  const blocks: { cid: string; sha256: string; byteLength: number }[] = [];
  const blockDataByCid = new Map<string, Uint8Array>();
  let pos = nextOffset;

  while (pos < carV1.length) {
    const secLenDec = decodeVarint(carV1, pos);
    if (!secLenDec || secLenDec.value < 36 || secLenDec.next + secLenDec.value > carV1.length) {
      throw new SupplyChainRefusalError("CARV2_SECTION_TAMPERED", "CARv2 block section length is truncated or corrupt", {
        offset: pos,
      });
    }
    const section = carV1.subarray(secLenDec.next, secLenDec.next + secLenDec.value);
    const ver = decodeVarint(section, 0);
    const codec = ver ? decodeVarint(section, ver.next) : null;
    const hcode = codec ? decodeVarint(section, codec.next) : null;
    const hlen = hcode ? decodeVarint(section, hcode.next) : null;
    if (!ver || ver.value !== 1 || !codec || !hcode || hcode.value !== 0x12 || !hlen || hlen.value !== 32) {
      throw new SupplyChainRefusalError("CARV2_SECTION_TAMPERED", "CARv2 block has invalid CIDv1 header");
    }
    const cidEnd = hlen.next + 32;
    if (cidEnd > section.length) {
      throw new SupplyChainRefusalError("CARV2_SECTION_TAMPERED", "CARv2 block CID digest is truncated");
    }
    const cidBytes = section.subarray(0, cidEnd);
    const parsedCid = binaryToCidV1(cidBytes);
    if (!parsedCid) {
      throw new SupplyChainRefusalError("CARV2_SECTION_TAMPERED", "CARv2 block CIDv1 bytes are malformed");
    }
    const blockData = section.subarray(cidEnd);
    const actualSha = sha256Hex(blockData);
    if (actualSha !== parsedCid.sha256Hex) {
      throw new SupplyChainRefusalError(
        "CARV2_SECTION_TAMPERED",
        `CARv2 block tamper detected for ${parsedCid.cid}: expected sha256 ${parsedCid.sha256Hex}, got ${actualSha}`,
        { cid: parsedCid.cid, expectedSha256: parsedCid.sha256Hex, actualSha256: actualSha },
      );
    }
    blockDataByCid.set(parsedCid.cid, blockData);
    blocks.push({ cid: parsedCid.cid, sha256: actualSha, byteLength: blockData.length });
    pos = secLenDec.next + secLenDec.value;
  }

  const rootBlock = blockDataByCid.get(rootCid);
  if (!rootBlock) {
    throw new SupplyChainRefusalError(
      "CARV2_ROOT_CID_MISMATCH",
      `CARv2 root block "${rootCid}" is missing from archive`,
      { rootCid },
    );
  }

  const carSha256 = sha256Hex(carBytes);
  const carCid = cidv1FromSha256Hex(carSha256, CODEC_RAW);
  return { rootCid, carSha256, carCid, blocks, blockDataByCid, rootBlock };
}

export function packCarV2Bundle(bundle: PackageBundlePayload | SignedPackageBundle): CarV2PackResult {
  const payload = isSignedBundleObject(bundle) ? bundle.payload : bundle;
  verifyLockedSupplyChain(payload);

  const rootBytes = Buffer.from(canonicalJson(bundle), "utf8");
  const rootSha256 = sha256Hex(rootBytes);
  const rootCid = cidv1FromSha256Hex(rootSha256, CODEC_DAG_CBOR);
  const rootCidBytes = cidV1ToBinary(rootCid);

  const blockMap = new Map<string, { cidBytes: Uint8Array; data: Uint8Array }>();
  blockMap.set(rootCid, { cidBytes: rootCidBytes, data: rootBytes });

  for (const modPath of Object.keys(payload.moduleBytes).sort()) {
    const modSrc = payload.moduleBytes[modPath]!;
    const modBytes = Buffer.from(modSrc, "utf8");
    const modSha = sha256Hex(modBytes);
    const modCid = cidv1FromSha256Hex(modSha, CODEC_DAG_CBOR);
    if (!blockMap.has(modCid)) {
      blockMap.set(modCid, { cidBytes: cidV1ToBinary(modCid), data: modBytes });
    }
  }

  return packCarV2Blocks(rootCid, rootCidBytes, blockMap);
}

export function unpackCarV2Bundle(carBytes: Uint8Array): CarV2UnpackResult {
  const { rootCid, carSha256, carCid, blocks, blockDataByCid, rootBlock } = unpackCarV2Blocks(carBytes);

  let parsedBundle: PackageBundlePayload | SignedPackageBundle;
  try {
    parsedBundle = JSON.parse(Buffer.from(rootBlock).toString("utf8")) as PackageBundlePayload | SignedPackageBundle;
  } catch {
    throw new SupplyChainRefusalError("CARV2_SECTION_TAMPERED", "CARv2 root block is not valid UTF-8 JSON");
  }

  const payload = isSignedBundleObject(parsedBundle) ? parsedBundle.payload : parsedBundle;
  verifyLockedSupplyChain(payload);

  // Confirm every module declared in the bundle is present as a content-verified block in the CARv2 archive
  for (const entry of payload.lockfile.entries) {
    for (const mod of entry.modules) {
      const modBlk = blockDataByCid.get(mod.defCid);
      if (!modBlk) {
        throw new SupplyChainRefusalError(
          "CARV2_SECTION_TAMPERED",
          `CARv2 archive missing verified module block ${mod.moduleName} (${mod.defCid})`,
          { moduleName: mod.moduleName, defCid: mod.defCid },
        );
      }
      if (sha256Hex(modBlk) !== mod.sha256) {
        throw new SupplyChainRefusalError(
          "MODULE_BYTES_TAMPERED",
          `CARv2 module block ${mod.moduleName} SHA-256 mismatch`,
          { moduleName: mod.moduleName },
        );
      }
    }
  }

  return {
    schema: KOTOBA_CARV2_SCHEMA,
    ok: true,
    rootCid,
    carSha256,
    carCid,
    blockCount: blocks.length,
    byteLength: carBytes.length,
    isSigned: isSignedBundleObject(parsedBundle),
    bundle: parsedBundle,
    blocks,
  };
}

// ── CycloneDX / SLSA-Aligned Capability & Provenance SBOM (--audit / --sbom)

export interface SbomComponentEntry {
  readonly type: "library";
  readonly name: string;
  readonly version: string;
  readonly purl: string;
  readonly epoch: number;
  readonly ref: string;
  readonly repoRid: string;
  readonly defCid: string;
  readonly manifestCid: string;
  readonly minAmuVersion: string;
  readonly requestedCapabilities: readonly string[];
  readonly effectiveCapabilities: readonly string[];
  readonly hashes: readonly { readonly alg: "SHA-256"; readonly content: string }[];
  readonly modules: readonly ModuleEntry[];
}

export interface SbomProvenanceLedger {
  readonly schema: typeof KOTOBA_SBOM_SCHEMA;
  readonly bomFormat: "CycloneDX";
  readonly specVersion: "1.5";
  readonly slsaProvenanceVersion: "https://slsa.dev/provenance/v1";
  readonly ok: true;
  readonly metadata: {
    readonly entryPackage: string;
    readonly amuToolchainVersion: string;
    readonly lockSha256: string;
    readonly lockCid: string;
    readonly policyContract: "ADR-2608130100";
    readonly egressEnabled: boolean;
    readonly ambientAuthorityAllowed: false;
    readonly signedByKeyId?: string;
    readonly carSha256?: string;
    readonly carCid?: string;
    readonly nativeRepoAudit?: VerificationReceipt["nativeRepoAudit"];
  };
  readonly components: readonly SbomComponentEntry[];
  readonly dependencies: readonly { readonly ref: string; readonly dependsOn: readonly string[] }[];
  readonly slsaSummary: {
    readonly builderId: "kotoba-lang/amu-selfhost";
    readonly buildType: "https://kotoba-lang.org/slsa/ksl2-lock/v1";
    readonly hermeticPinsVerified: boolean;
    readonly reproducibleBundle: true;
    readonly capabilityEscalations: number;
  };
  readonly digest: ReceiptDigest;
}

export function generateSbomLedger(
  input: PackageBundlePayload,
  opts?: {
    readonly repoRoot?: string;
    readonly signedByKeyId?: string;
    readonly carSha256?: string;
    readonly carCid?: string;
  },
): SbomProvenanceLedger {
  const receipt = verifyLockedSupplyChain(input);
  const nativeRepoAudit =
    opts?.repoRoot && existsSync(join(opts.repoRoot, "native", "native.json"))
      ? auditNativeJsonPins(opts.repoRoot)
      : undefined;

  const components: SbomComponentEntry[] = [...input.lockfile.entries]
    .sort((a, b) => (a.packageName < b.packageName ? -1 : a.packageName > b.packageName ? 1 : 0))
    .map((entry) => {
      const parsedDef = parseCidV1(entry.defCid);
      return {
        type: "library" as const,
        name: entry.packageName,
        version: entry.version,
        purl: `pkg:kotoba/${entry.packageName}@${entry.version}`,
        epoch: entry.epoch,
        ref: entry.ref,
        repoRid: entry.repoRid,
        defCid: entry.defCid,
        manifestCid: entry.manifestCid,
        minAmuVersion: entry.minAmuVersion,
        requestedCapabilities: entry.requestedCapabilities,
        effectiveCapabilities: entry.effectiveCapabilities,
        hashes: parsedDef ? [{ alg: "SHA-256" as const, content: parsedDef.sha256Hex }] : [],
        modules: entry.modules,
      };
    });

  const manifestByKey = new Map<string, PackageManifest>();
  for (const m of input.registry) {
    manifestByKey.set(`${m.packageName}@${m.version}`, m);
  }
  const dependencies: { ref: string; dependsOn: string[] }[] = [
    {
      ref: `pkg:kotoba/${input.entryPackage}`,
      dependsOn: [...input.rootDependencies]
        .map((d) => {
          const entry = input.lockfile.entries.find((e) => e.packageName === d.packageName);
          return entry ? `pkg:kotoba/${entry.packageName}@${entry.version}` : `pkg:kotoba/${d.packageName}`;
        })
        .sort(),
    },
    ...components.map((c) => {
      const m = manifestByKey.get(`${c.name}@${c.version}`);
      const deps = (m?.dependencies ?? [])
        .map((d) => {
          const target = input.lockfile.entries.find((e) => e.packageName === d.packageName);
          return target ? `pkg:kotoba/${target.packageName}@${target.version}` : `pkg:kotoba/${d.packageName}`;
        })
        .sort();
      return { ref: c.purl, dependsOn: deps };
    }),
  ];

  const body = {
    schema: KOTOBA_SBOM_SCHEMA,
    bomFormat: "CycloneDX" as const,
    specVersion: "1.5" as const,
    slsaProvenanceVersion: "https://slsa.dev/provenance/v1" as const,
    ok: true as const,
    metadata: {
      entryPackage: input.entryPackage,
      amuToolchainVersion: input.amuToolchainVersion,
      lockSha256: input.lockfile.lockSha256,
      lockCid: input.lockfile.lockCid,
      policyContract: "ADR-2608130100" as const,
      egressEnabled: input.rootPolicy.egressEnabled,
      ambientAuthorityAllowed: false as const,
      ...(opts?.signedByKeyId ? { signedByKeyId: opts.signedByKeyId } : {}),
      ...(opts?.carSha256 ? { carSha256: opts.carSha256 } : {}),
      ...(opts?.carCid ? { carCid: opts.carCid } : {}),
      ...(nativeRepoAudit ? { nativeRepoAudit } : {}),
    },
    components,
    dependencies,
    slsaSummary: {
      builderId: "kotoba-lang/amu-selfhost" as const,
      buildType: "https://kotoba-lang.org/slsa/ksl2-lock/v1" as const,
      hermeticPinsVerified: nativeRepoAudit ? nativeRepoAudit.allPinsValidSha256 : true,
      reproducibleBundle: true as const,
      capabilityEscalations: receipt.capabilityAudit.escalationsDetected,
    },
  };

  const digest = computeDigestEnvelope(body, CODEC_DAG_CBOR);
  return { ...body, digest };
}

// ── Federated Multi-Publisher Trust Roots, Key Rotation & Dual-ISA Envelopes

export type PublisherKeyStatus = "active" | "rotated" | "revoked";

export interface PublisherKeyRecord {
  readonly keyId: string;
  readonly publisherId: string;
  readonly algorithm: "Ed25519";
  readonly publicKeyPem: string;
  readonly epoch: number;
  readonly status: PublisherKeyStatus;
  readonly rotatedFromKeyId?: string;
}

export interface FederatedTrustRoot {
  readonly schema: typeof KOTOBA_FEDERATED_TRUST_ROOT_SCHEMA;
  readonly rootEpoch: number;
  readonly quorumThreshold: number;
  readonly keys: readonly PublisherKeyRecord[];
  readonly revokedKeyIds: readonly string[];
  readonly rootDigestSha256: string;
  readonly rootCid: string;
}

export interface KeyRotationReceipt {
  readonly schema: typeof KOTOBA_KEY_ROTATION_SCHEMA;
  readonly rootEpoch: number;
  readonly publisherId: string;
  readonly oldKeyId: string;
  readonly newKeyId: string;
  readonly newPublicKeySha256: string;
  readonly signatureBase64Url: string;
  readonly ok: true;
  readonly receiptCid: string;
}

export type ReleaseIsaTarget = "x86_64-linux" | "darwin-arm64";

export interface ReleaseTargetArtifact {
  readonly target: ReleaseIsaTarget;
  readonly binaryFormat: "elf64-x86_64-static" | "macho-arm64";
  readonly byteLength: number;
  readonly sha256: string;
  readonly cid: string;
}

export interface ReleaseEnvelopePayload {
  readonly schema: typeof KOTOBA_RELEASE_ENVELOPE_SCHEMA;
  readonly packageName: string;
  readonly version: string;
  readonly epoch: number;
  readonly amuToolchainVersion: string;
  readonly lockSha256: string;
  readonly lockCid: string;
  readonly bundleRootCid: string;
  readonly bundleCarSha256: string;
  readonly bundleCarCid: string;
  readonly targets: readonly ReleaseTargetArtifact[];
}

export interface EnvelopeSignature {
  readonly algorithm: "Ed25519";
  readonly keyId: string;
  readonly publisherId: string;
  readonly signatureBase64Url: string;
}

export interface SignedReleaseEnvelope {
  readonly schema: typeof KOTOBA_RELEASE_ENVELOPE_SCHEMA;
  readonly payload: ReleaseEnvelopePayload;
  readonly payloadDagCborByteLength: number;
  readonly payloadDagCborSha256: string;
  readonly payloadDagCborCid: string;
  readonly signatures: readonly EnvelopeSignature[];
}

export interface ReleaseEnvelopeReceipt {
  readonly schema: typeof KOTOBA_RELEASE_ENVELOPE_RECEIPT_SCHEMA;
  readonly ok: true;
  readonly rootCid: string;
  readonly rootEpoch: number;
  readonly quorumThreshold: number;
  readonly verifiedSigners: number;
  readonly verifiedPublishers: readonly string[];
  readonly verifiedKeyIds: readonly string[];
  readonly targetsVerified: readonly ReleaseIsaTarget[];
  readonly payloadDagCborSha256: string;
  readonly payloadDagCborCid: string;
  readonly receiptDagCborSha256: string;
  readonly receiptDagCborCid: string;
}

export interface CarV2EnvelopePackResult {
  readonly schema: typeof KOTOBA_CARV2_SCHEMA;
  readonly envelope: SignedReleaseEnvelope;
  readonly payloadDagCborBytes: Uint8Array;
  readonly carV2: CarV2PackResult;
}

export interface CarV2EnvelopeUnpackResult {
  readonly schema: typeof KOTOBA_CARV2_SCHEMA;
  readonly ok: true;
  readonly rootCid: string;
  readonly carSha256: string;
  readonly carCid: string;
  readonly blockCount: number;
  readonly byteLength: number;
  readonly envelope: SignedReleaseEnvelope;
  readonly artifactBytesByTarget: Readonly<Record<string, Uint8Array>>;
}

function assertEd25519PublicKey(pem: string, keyId: string): KeyObject {
  let obj: KeyObject;
  try {
    obj = createPublicKey(pem);
  } catch (err) {
    throw new SupplyChainRefusalError(
      "INVALID_TRUST_ROOT",
      `Invalid Ed25519 public key for "${keyId}": ${err instanceof Error ? err.message : String(err)}`,
      { keyId },
    );
  }
  if (obj.asymmetricKeyType !== "ed25519") {
    throw new SupplyChainRefusalError(
      "INVALID_TRUST_ROOT",
      `Key "${keyId}" must be Ed25519, got ${String(obj.asymmetricKeyType)}`,
      { keyId },
    );
  }
  return obj;
}

function computeTrustRootDigest(body: Omit<FederatedTrustRoot, "rootDigestSha256" | "rootCid">): {
  rootDigestSha256: string;
  rootCid: string;
} {
  const cbor = encodeCanonicalDagCbor(body);
  const rootDigestSha256 = sha256Hex(cbor);
  const rootCid = cidv1FromSha256Hex(rootDigestSha256, CODEC_DAG_CBOR);
  return { rootDigestSha256, rootCid };
}

export function createFederatedTrustRoot(opts: {
  readonly rootEpoch?: number;
  readonly quorumThreshold: number;
  readonly keys: readonly PublisherKeyRecord[];
  readonly revokedKeyIds?: readonly string[];
  readonly allowDegradedAfterRevocation?: boolean;
}): FederatedTrustRoot {
  const rootEpoch = opts.rootEpoch ?? 1;
  const quorumThreshold = opts.quorumThreshold;
  if (!Number.isInteger(rootEpoch) || rootEpoch < 1) {
    throw new SupplyChainRefusalError("INVALID_TRUST_ROOT", `Trust root epoch must be >= 1, got ${rootEpoch}`);
  }
  if (!Number.isInteger(quorumThreshold) || quorumThreshold < 1) {
    throw new SupplyChainRefusalError(
      "INVALID_TRUST_ROOT",
      `Trust root quorumThreshold must be >= 1, got ${quorumThreshold}`,
    );
  }
  if (!Array.isArray(opts.keys) || opts.keys.length === 0) {
    throw new SupplyChainRefusalError("INVALID_TRUST_ROOT", "Trust root must declare at least one publisher key");
  }

  const revokedSet = new Set<string>(opts.revokedKeyIds ?? []);
  const seenKeyIds = new Set<string>();
  const normalizedKeys: PublisherKeyRecord[] = [];
  const activePublishers = new Set<string>();
  let activeKeyCount = 0;

  for (const k of opts.keys) {
    if (!k.keyId || k.keyId.trim().length === 0 || !k.publisherId || k.publisherId.trim().length === 0) {
      throw new SupplyChainRefusalError("INVALID_TRUST_ROOT", "Trust root key record missing keyId or publisherId");
    }
    if (seenKeyIds.has(k.keyId)) {
      throw new SupplyChainRefusalError("INVALID_TRUST_ROOT", `Duplicate keyId "${k.keyId}" in trust root`, {
        keyId: k.keyId,
      });
    }
    seenKeyIds.add(k.keyId);
    if (k.algorithm !== "Ed25519") {
      throw new SupplyChainRefusalError("INVALID_TRUST_ROOT", `Unsupported key algorithm "${String(k.algorithm)}"`);
    }
    if (!Number.isInteger(k.epoch) || k.epoch < 1) {
      throw new SupplyChainRefusalError("INVALID_TRUST_ROOT", `Key "${k.keyId}" epoch must be >= 1`);
    }
    assertEd25519PublicKey(k.publicKeyPem, k.keyId);

    if (k.status === "revoked") {
      revokedSet.add(k.keyId);
    } else if (k.status === "active" && revokedSet.has(k.keyId)) {
      throw new SupplyChainRefusalError(
        "INVALID_TRUST_ROOT",
        `Key "${k.keyId}" cannot be both active and listed in revokedKeyIds`,
        { keyId: k.keyId },
      );
    }

    if (k.status === "active") {
      activeKeyCount++;
      activePublishers.add(k.publisherId);
    }
    normalizedKeys.push({
      keyId: k.keyId,
      publisherId: k.publisherId,
      algorithm: "Ed25519",
      publicKeyPem: k.publicKeyPem,
      epoch: k.epoch,
      status: k.status,
      ...(k.rotatedFromKeyId ? { rotatedFromKeyId: k.rotatedFromKeyId } : {}),
    });
  }

  normalizedKeys.sort((a, b) => (a.keyId < b.keyId ? -1 : a.keyId > b.keyId ? 1 : 0));
  const revokedKeyIds = [...revokedSet].sort();

  if (!opts.allowDegradedAfterRevocation) {
    if (activeKeyCount < quorumThreshold || activePublishers.size < quorumThreshold) {
      throw new SupplyChainRefusalError(
        "INVALID_TRUST_ROOT",
        `Trust root active publishers (${activePublishers.size}) / keys (${activeKeyCount}) < quorumThreshold (${quorumThreshold})`,
      );
    }
  }

  const body: Omit<FederatedTrustRoot, "rootDigestSha256" | "rootCid"> = {
    schema: KOTOBA_FEDERATED_TRUST_ROOT_SCHEMA,
    rootEpoch,
    quorumThreshold,
    keys: normalizedKeys,
    revokedKeyIds,
  };
  const { rootDigestSha256, rootCid } = computeTrustRootDigest(body);
  return { ...body, rootDigestSha256, rootCid };
}

function buildKeyRotationStatement(
  nextEpoch: number,
  oldKeyId: string,
  newKeyId: string,
  newPubSha256: string,
): Buffer {
  return Buffer.from(
    `${KOTOBA_KEY_ROTATION_SCHEMA}\n${nextEpoch}\n${oldKeyId}\n${newKeyId}\n${newPubSha256}`,
    "utf8",
  );
}

export function rotatePublisherKey(
  root: FederatedTrustRoot,
  opts: {
    readonly oldKeyId: string;
    readonly newKeyId: string;
    readonly newPublicKeyPem: string;
    readonly revokeOldKey?: boolean;
    readonly oldPrivateKey: string | KeyObject;
  },
): { readonly trustRoot: FederatedTrustRoot; readonly rotationReceipt: KeyRotationReceipt } {
  const oldRec = root.keys.find((k) => k.keyId === opts.oldKeyId);
  if (!oldRec || oldRec.status !== "active" || root.revokedKeyIds.includes(opts.oldKeyId)) {
    throw new SupplyChainRefusalError(
      "KEY_ROTATION_INVALID",
      `Cannot rotate missing, inactive, or revoked key "${opts.oldKeyId}"`,
      { oldKeyId: opts.oldKeyId },
    );
  }
  if (!opts.newKeyId || opts.newKeyId.trim().length === 0) {
    throw new SupplyChainRefusalError("KEY_ROTATION_INVALID", "New keyId must be non-empty");
  }
  if (root.keys.some((k) => k.keyId === opts.newKeyId) || root.revokedKeyIds.includes(opts.newKeyId)) {
    throw new SupplyChainRefusalError(
      "KEY_ROTATION_INVALID",
      `Replacement keyId "${opts.newKeyId}" already exists or is revoked`,
      { newKeyId: opts.newKeyId },
    );
  }

  try {
    assertEd25519PublicKey(opts.newPublicKeyPem, opts.newKeyId);
  } catch (err) {
    throw new SupplyChainRefusalError(
      "KEY_ROTATION_INVALID",
      `Invalid replacement public key for "${opts.newKeyId}": ${err instanceof Error ? err.message : String(err)}`,
      { newKeyId: opts.newKeyId },
    );
  }

  const nextEpoch = root.rootEpoch + 1;
  const newPublicKeySha256 = sha256Hex(opts.newPublicKeyPem);
  const stmt = buildKeyRotationStatement(nextEpoch, opts.oldKeyId, opts.newKeyId, newPublicKeySha256);

  let sigBuf: Buffer;
  try {
    const privObj =
      typeof opts.oldPrivateKey === "string" ? createPrivateKey(opts.oldPrivateKey) : opts.oldPrivateKey;
    sigBuf = cryptoSign(null, stmt, privObj);
  } catch (err) {
    throw new SupplyChainRefusalError(
      "KEY_ROTATION_INVALID",
      `Failed to sign key rotation proof: ${err instanceof Error ? err.message : String(err)}`,
    );
  }

  const oldPubObj = createPublicKey(oldRec.publicKeyPem);
  if (!cryptoVerify(null, stmt, oldPubObj, sigBuf)) {
    throw new SupplyChainRefusalError(
      "KEY_ROTATION_INVALID",
      `Rotation proof does not verify against active public key "${opts.oldKeyId}"`,
      { oldKeyId: opts.oldKeyId },
    );
  }

  const revokeOld = opts.revokeOldKey !== false;
  const nextKeys: PublisherKeyRecord[] = root.keys.map((k) =>
    k.keyId === opts.oldKeyId
      ? { ...k, status: revokeOld ? ("revoked" as const) : ("rotated" as const) }
      : k,
  );
  nextKeys.push({
    keyId: opts.newKeyId,
    publisherId: oldRec.publisherId,
    algorithm: "Ed25519",
    publicKeyPem: opts.newPublicKeyPem,
    epoch: nextEpoch,
    status: "active",
    rotatedFromKeyId: opts.oldKeyId,
  });

  const nextRevoked = revokeOld ? [...root.revokedKeyIds, opts.oldKeyId] : [...root.revokedKeyIds];
  const trustRoot = createFederatedTrustRoot({
    rootEpoch: nextEpoch,
    quorumThreshold: root.quorumThreshold,
    keys: nextKeys,
    revokedKeyIds: nextRevoked,
  });

  const receiptBody = {
    schema: KOTOBA_KEY_ROTATION_SCHEMA,
    rootEpoch: nextEpoch,
    publisherId: oldRec.publisherId,
    oldKeyId: opts.oldKeyId,
    newKeyId: opts.newKeyId,
    newPublicKeySha256,
    signatureBase64Url: toBase64Url(sigBuf),
    ok: true as const,
  };
  const receiptDigest = sha256Hex(encodeCanonicalDagCbor(receiptBody));
  const rotationReceipt: KeyRotationReceipt = {
    ...receiptBody,
    receiptCid: cidv1FromSha256Hex(receiptDigest, CODEC_DAG_CBOR),
  };

  return { trustRoot, rotationReceipt };
}

export function revokePublisherKey(root: FederatedTrustRoot, keyId: string): FederatedTrustRoot {
  const nextKeys = root.keys.map((k) =>
    k.keyId === keyId ? { ...k, status: "revoked" as const } : k,
  );
  const nextRevoked = [...new Set([...root.revokedKeyIds, keyId])].sort();
  return createFederatedTrustRoot({
    rootEpoch: root.rootEpoch + 1,
    quorumThreshold: root.quorumThreshold,
    keys: nextKeys,
    revokedKeyIds: nextRevoked,
    allowDegradedAfterRevocation: true,
  });
}

export function createCanonicalDualIsaArtifacts(lockfile: Ksl2PackageLockfile): readonly {
  readonly target: ReleaseIsaTarget;
  readonly binaryFormat: "elf64-x86_64-static" | "macho-arm64";
  readonly bytes: Uint8Array;
}[] {
  const linuxMagic = Uint8Array.from([0x7f, 0x45, 0x4c, 0x46, 0x02, 0x01, 0x01, 0x00]);
  const linuxBody = Buffer.from(`|kotoba|x86_64-linux|${lockfile.lockCid}|${lockfile.lockSha256}`, "utf8");
  const linuxBytes = new Uint8Array(linuxMagic.length + linuxBody.length);
  linuxBytes.set(linuxMagic, 0);
  linuxBytes.set(linuxBody, linuxMagic.length);

  const darwinMagic = Uint8Array.from([0xcf, 0xfa, 0xed, 0xfe, 0x0c, 0x00, 0x00, 0x01]);
  const darwinBody = Buffer.from(`|kotoba|darwin-arm64|${lockfile.lockCid}|${lockfile.lockSha256}`, "utf8");
  const darwinBytes = new Uint8Array(darwinMagic.length + darwinBody.length);
  darwinBytes.set(darwinMagic, 0);
  darwinBytes.set(darwinBody, darwinMagic.length);

  return [
    { target: "darwin-arm64", binaryFormat: "macho-arm64", bytes: darwinBytes },
    { target: "x86_64-linux", binaryFormat: "elf64-x86_64-static", bytes: linuxBytes },
  ];
}

function buildEnvelopeSigningMessage(
  keyId: string,
  publisherId: string,
  payloadDagCborSha256: string,
  payloadDagCborCid: string,
): Buffer {
  return Buffer.from(
    `${KOTOBA_RELEASE_ENVELOPE_SCHEMA}\n${keyId}\n${publisherId}\n${payloadDagCborSha256}\n${payloadDagCborCid}`,
    "utf8",
  );
}

function assertDualIsaTargetsPresent(targets: readonly { target: string }[]): void {
  const seen = new Set<string>();
  for (const t of targets) {
    if (t.target !== "darwin-arm64" && t.target !== "x86_64-linux") {
      throw new SupplyChainRefusalError(
        "MISSING_DUAL_ISA_TARGET",
        `Unsupported release envelope target ISA "${t.target}"`,
        { target: t.target },
      );
    }
    if (seen.has(t.target)) {
      throw new SupplyChainRefusalError(
        "MISSING_DUAL_ISA_TARGET",
        `Duplicate target ISA "${t.target}" in release envelope`,
        { target: t.target },
      );
    }
    seen.add(t.target);
  }
  if (!seen.has("darwin-arm64") || !seen.has("x86_64-linux")) {
    throw new SupplyChainRefusalError(
      "MISSING_DUAL_ISA_TARGET",
      "Dual-ISA release envelope requires both darwin-arm64 and x86_64-linux targets",
      { presentTargets: [...seen].sort() },
    );
  }
}

export function packReleaseEnvelopeCarV2(
  envelope: SignedReleaseEnvelope,
  artifactBytesByTarget: Readonly<Record<string, Uint8Array>>,
): CarV2PackResult {
  assertDualIsaTargetsPresent(envelope.payload.targets);

  const rootBytes = Buffer.from(canonicalJson(envelope), "utf8");
  const rootSha = sha256Hex(rootBytes);
  const rootCid = cidv1FromSha256Hex(rootSha, CODEC_DAG_CBOR);
  const rootCidBytes = cidV1ToBinary(rootCid);

  const blockMap = new Map<string, { cidBytes: Uint8Array; data: Uint8Array }>();
  blockMap.set(rootCid, { cidBytes: rootCidBytes, data: rootBytes });

  for (const t of envelope.payload.targets) {
    const bytes = artifactBytesByTarget[t.target];
    if (!bytes) {
      throw new SupplyChainRefusalError(
        "ENVELOPE_TARGET_TAMPERED",
        `Missing raw artifact bytes for target "${t.target}" while packing CARv2 envelope`,
        { target: t.target },
      );
    }
    const actualSha = sha256Hex(bytes);
    const actualCid = cidv1FromSha256Hex(actualSha, CODEC_RAW);
    if (actualSha !== t.sha256 || actualCid !== t.cid || bytes.byteLength !== t.byteLength) {
      throw new SupplyChainRefusalError(
        "ENVELOPE_TARGET_TAMPERED",
        `Artifact bytes for target "${t.target}" do not match envelope target digest`,
        { target: t.target, expectedSha256: t.sha256, actualSha256: actualSha },
      );
    }
    if (!blockMap.has(t.cid)) {
      blockMap.set(t.cid, { cidBytes: cidV1ToBinary(t.cid), data: bytes });
    }
  }

  return packCarV2Blocks(rootCid, rootCidBytes, blockMap);
}

export function unpackReleaseEnvelopeCarV2(carBytes: Uint8Array): CarV2EnvelopeUnpackResult {
  const { rootCid, carSha256, carCid, blocks, blockDataByCid, rootBlock } = unpackCarV2Blocks(carBytes);

  let envelope: SignedReleaseEnvelope;
  try {
    envelope = JSON.parse(Buffer.from(rootBlock).toString("utf8")) as SignedReleaseEnvelope;
  } catch {
    throw new SupplyChainRefusalError("CARV2_SECTION_TAMPERED", "CARv2 envelope root block is not valid JSON");
  }
  if (!envelope || envelope.schema !== KOTOBA_RELEASE_ENVELOPE_SCHEMA || !envelope.payload) {
    throw new SupplyChainRefusalError("INVALID_CARV2_HEADER", "CARv2 root block is not a dual-ISA release envelope");
  }

  assertDualIsaTargetsPresent(envelope.payload.targets);
  const artifactBytesByTarget: Record<string, Uint8Array> = {};
  for (const t of envelope.payload.targets) {
    const blk = blockDataByCid.get(t.cid);
    if (!blk) {
      throw new SupplyChainRefusalError(
        "CARV2_SECTION_TAMPERED",
        `CARv2 archive missing target artifact block ${t.target} (${t.cid})`,
        { target: t.target, cid: t.cid },
      );
    }
    if (sha256Hex(blk) !== t.sha256 || blk.byteLength !== t.byteLength) {
      throw new SupplyChainRefusalError(
        "ENVELOPE_TARGET_TAMPERED",
        `CARv2 target artifact "${t.target}" digest mismatch`,
        { target: t.target },
      );
    }
    artifactBytesByTarget[t.target] = blk;
  }

  return {
    schema: KOTOBA_CARV2_SCHEMA,
    ok: true,
    rootCid,
    carSha256,
    carCid,
    blockCount: blocks.length,
    byteLength: carBytes.length,
    envelope,
    artifactBytesByTarget,
  };
}

export function packReleaseEnvelope(opts: {
  readonly bundle: PackageBundlePayload;
  readonly targets: readonly {
    readonly target: ReleaseIsaTarget;
    readonly binaryFormat?: "elf64-x86_64-static" | "macho-arm64";
    readonly bytes: Uint8Array;
  }[];
  readonly signers: readonly {
    readonly keyId: string;
    readonly publisherId: string;
    readonly privateKey: string | KeyObject;
  }[];
}): CarV2EnvelopePackResult {
  verifyLockedSupplyChain(opts.bundle);
  assertDualIsaTargetsPresent(opts.targets);

  const bundleCar = packCarV2Bundle(opts.bundle);
  const artifactBytesByTarget: Record<string, Uint8Array> = {};
  const targetRecords: ReleaseTargetArtifact[] = [...opts.targets]
    .sort((a, b) => (a.target < b.target ? -1 : a.target > b.target ? 1 : 0))
    .map((t) => {
      const sha = sha256Hex(t.bytes);
      const cid = cidv1FromSha256Hex(sha, CODEC_RAW);
      artifactBytesByTarget[t.target] = t.bytes;
      return {
        target: t.target,
        binaryFormat: t.binaryFormat ?? (t.target === "darwin-arm64" ? "macho-arm64" : "elf64-x86_64-static"),
        byteLength: t.bytes.byteLength,
        sha256: sha,
        cid,
      };
    });

  const entryMeta = opts.bundle.lockfile.entries[0];
  const payload: ReleaseEnvelopePayload = {
    schema: KOTOBA_RELEASE_ENVELOPE_SCHEMA,
    packageName: opts.bundle.entryPackage,
    version: entryMeta?.version ?? "1.0.0",
    epoch: entryMeta?.epoch ?? 1,
    amuToolchainVersion: opts.bundle.amuToolchainVersion,
    lockSha256: opts.bundle.lockfile.lockSha256,
    lockCid: opts.bundle.lockfile.lockCid,
    bundleRootCid: bundleCar.rootCid,
    bundleCarSha256: bundleCar.carSha256,
    bundleCarCid: bundleCar.carCid,
    targets: targetRecords,
  };

  const payloadDagCborBytes = encodeCanonicalDagCbor(payload);
  const payloadDagCborSha256 = sha256Hex(payloadDagCborBytes);
  const payloadDagCborCid = cidv1FromSha256Hex(payloadDagCborSha256, CODEC_DAG_CBOR);

  const seenKeyIds = new Set<string>();
  const signatures: EnvelopeSignature[] = [];
  for (const signer of opts.signers) {
    if (seenKeyIds.has(signer.keyId)) {
      throw new SupplyChainRefusalError(
        "DUPLICATE_SIGNER_KEY",
        `Duplicate signer keyId "${signer.keyId}" rejected`,
        { keyId: signer.keyId },
      );
    }
    seenKeyIds.add(signer.keyId);
    const privObj =
      typeof signer.privateKey === "string" ? createPrivateKey(signer.privateKey) : signer.privateKey;
    const msg = buildEnvelopeSigningMessage(
      signer.keyId,
      signer.publisherId,
      payloadDagCborSha256,
      payloadDagCborCid,
    );
    const sig = cryptoSign(null, msg, privObj);
    signatures.push({
      algorithm: "Ed25519",
      keyId: signer.keyId,
      publisherId: signer.publisherId,
      signatureBase64Url: toBase64Url(sig),
    });
  }

  const envelope: SignedReleaseEnvelope = {
    schema: KOTOBA_RELEASE_ENVELOPE_SCHEMA,
    payload,
    payloadDagCborByteLength: payloadDagCborBytes.length,
    payloadDagCborSha256,
    payloadDagCborCid,
    signatures,
  };

  const carV2 = packReleaseEnvelopeCarV2(envelope, artifactBytesByTarget);
  return { envelope, payloadDagCborBytes, carV2 };
}

export function verifySignedReleaseEnvelope(
  envelope: SignedReleaseEnvelope,
  trustRoot: FederatedTrustRoot,
  opts?: {
    readonly artifactBytesByTarget?: Readonly<Record<string, Uint8Array>>;
    readonly requireDistinctPublishers?: boolean;
  },
): ReleaseEnvelopeReceipt {
  if (!envelope || envelope.schema !== KOTOBA_RELEASE_ENVELOPE_SCHEMA || !envelope.payload) {
    throw new SupplyChainRefusalError(
      "ENVELOPE_DIGEST_MISMATCH",
      `Release envelope schema must equal "${KOTOBA_RELEASE_ENVELOPE_SCHEMA}"`,
    );
  }
  if (!trustRoot || trustRoot.schema !== KOTOBA_FEDERATED_TRUST_ROOT_SCHEMA || trustRoot.quorumThreshold < 1) {
    throw new SupplyChainRefusalError("INVALID_TRUST_ROOT", "Invalid or malformed federated trust root");
  }

  const recomputedRoot = computeTrustRootDigest({
    schema: trustRoot.schema,
    rootEpoch: trustRoot.rootEpoch,
    quorumThreshold: trustRoot.quorumThreshold,
    keys: trustRoot.keys,
    revokedKeyIds: trustRoot.revokedKeyIds,
  });
  if (
    trustRoot.rootDigestSha256 !== recomputedRoot.rootDigestSha256 ||
    trustRoot.rootCid !== recomputedRoot.rootCid
  ) {
    throw new SupplyChainRefusalError("INVALID_TRUST_ROOT", "Federated trust root digest mismatch");
  }

  assertDualIsaTargetsPresent(envelope.payload.targets);
  const recomputedCbor = encodeCanonicalDagCbor(envelope.payload);
  const recomputedSha = sha256Hex(recomputedCbor);
  const recomputedCid = cidv1FromSha256Hex(recomputedSha, CODEC_DAG_CBOR);
  if (
    envelope.payloadDagCborByteLength !== recomputedCbor.length ||
    envelope.payloadDagCborSha256 !== recomputedSha ||
    envelope.payloadDagCborCid !== recomputedCid
  ) {
    throw new SupplyChainRefusalError(
      "ENVELOPE_DIGEST_MISMATCH",
      `Release envelope DAG-CBOR digest mismatch: declared ${envelope.payloadDagCborSha256} != computed ${recomputedSha}`,
      { declaredSha256: envelope.payloadDagCborSha256, computedSha256: recomputedSha },
    );
  }

  for (const t of envelope.payload.targets) {
    if (!isValidSha256Hex(t.sha256) || !isValidCidV1(t.cid)) {
      throw new SupplyChainRefusalError(
        "ENVELOPE_TARGET_TAMPERED",
        `Target "${t.target}" has invalid SHA-256 or CIDv1`,
        { target: t.target },
      );
    }
    const expectedRawCid = cidv1FromSha256Hex(t.sha256, CODEC_RAW);
    if (t.cid !== expectedRawCid) {
      throw new SupplyChainRefusalError(
        "ENVELOPE_TARGET_TAMPERED",
        `Target "${t.target}" CID mismatch`,
        { target: t.target },
      );
    }
    if (opts?.artifactBytesByTarget) {
      const raw = opts.artifactBytesByTarget[t.target];
      if (!raw || sha256Hex(raw) !== t.sha256 || raw.byteLength !== t.byteLength) {
        throw new SupplyChainRefusalError(
          "ENVELOPE_TARGET_TAMPERED",
          `Target "${t.target}" bytes failed SHA-256 verification`,
          { target: t.target },
        );
      }
    }
  }

  const keyById = new Map<string, PublisherKeyRecord>(trustRoot.keys.map((k) => [k.keyId, k]));
  const revokedSet = new Set<string>(trustRoot.revokedKeyIds);
  const seenKeyIds = new Set<string>();
  const verifiedKeyIds: string[] = [];
  const verifiedPublishers = new Set<string>();

  for (const sig of envelope.signatures ?? []) {
    if (sig.algorithm !== "Ed25519") {
      throw new SupplyChainRefusalError(
        "INVALID_SIGNATURE",
        `Unsupported envelope signature algorithm "${String(sig.algorithm)}"`,
      );
    }
    if (seenKeyIds.has(sig.keyId)) {
      throw new SupplyChainRefusalError(
        "DUPLICATE_SIGNER_KEY",
        `Duplicate signer key "${sig.keyId}" cannot be counted toward quorum`,
        { keyId: sig.keyId },
      );
    }
    seenKeyIds.add(sig.keyId);

    const rec = keyById.get(sig.keyId);
    if (revokedSet.has(sig.keyId) || rec?.status === "revoked") {
      throw new SupplyChainRefusalError(
        "REVOKED_SIGNER_KEY",
        `Envelope signer key "${sig.keyId}" has been revoked`,
        { keyId: sig.keyId },
      );
    }
    if (!rec || rec.status !== "active" || rec.publisherId !== sig.publisherId) {
      throw new SupplyChainRefusalError(
        "UNTRUSTED_SIGNER_KEY",
        `Envelope signer key "${sig.keyId}" (publisher "${sig.publisherId}") is not active in trust root`,
        { keyId: sig.keyId, publisherId: sig.publisherId },
      );
    }

    const sigBuf = fromBase64Url(sig.signatureBase64Url);
    if (!sigBuf || sigBuf.length !== 64) {
      throw new SupplyChainRefusalError(
        "INVALID_SIGNATURE",
        `Malformed Ed25519 signature bytes for "${sig.keyId}"`,
        { keyId: sig.keyId },
      );
    }
    const pubObj = createPublicKey(rec.publicKeyPem);
    const msg = buildEnvelopeSigningMessage(
      sig.keyId,
      sig.publisherId,
      envelope.payloadDagCborSha256,
      envelope.payloadDagCborCid,
    );
    if (!cryptoVerify(null, msg, pubObj, sigBuf)) {
      throw new SupplyChainRefusalError(
        "INVALID_SIGNATURE",
        `Ed25519 signature verification failed for "${sig.keyId}"`,
        { keyId: sig.keyId },
      );
    }
    verifiedKeyIds.push(sig.keyId);
    verifiedPublishers.add(sig.publisherId);
  }

  const requireDistinctPubs = opts?.requireDistinctPublishers !== false;
  const effectiveCount = requireDistinctPubs ? verifiedPublishers.size : verifiedKeyIds.length;
  if (effectiveCount < trustRoot.quorumThreshold) {
    throw new SupplyChainRefusalError(
      "INSUFFICIENT_QUORUM",
      `Verified signers (${effectiveCount}) < required quorum (${trustRoot.quorumThreshold})`,
      { verifiedCount: effectiveCount, quorumThreshold: trustRoot.quorumThreshold },
    );
  }

  const sortedPubs = [...verifiedPublishers].sort();
  const sortedKeys = [...verifiedKeyIds].sort();
  const targetsVerified = envelope.payload.targets.map((t) => t.target).sort() as ReleaseIsaTarget[];

  const receiptBody = {
    schema: KOTOBA_RELEASE_ENVELOPE_RECEIPT_SCHEMA,
    ok: true as const,
    rootCid: trustRoot.rootCid,
    rootEpoch: trustRoot.rootEpoch,
    quorumThreshold: trustRoot.quorumThreshold,
    verifiedSigners: effectiveCount,
    verifiedPublishers: sortedPubs,
    verifiedKeyIds: sortedKeys,
    targetsVerified,
    payloadDagCborSha256: envelope.payloadDagCborSha256,
    payloadDagCborCid: envelope.payloadDagCborCid,
  };
  const receiptDagCborSha256 = sha256Hex(encodeCanonicalDagCbor(receiptBody));
  const receiptDagCborCid = cidv1FromSha256Hex(receiptDagCborSha256, CODEC_DAG_CBOR);
  return {
    ...receiptBody,
    receiptDagCborSha256,
    receiptDagCborCid,
  };
}

export function runFederatedEnvelopeNegativeControls(): readonly NegativeControlResult[] {
  const fx = createCanonicalFixture();
  const targets = createCanonicalDualIsaArtifacts(fx.lockfile);
  const kA = generateEphemeralEd25519KeyPair("ed25519:pub-alpha:k1");
  const kB = generateEphemeralEd25519KeyPair("ed25519:pub-beta:k1");
  const kC = generateEphemeralEd25519KeyPair("ed25519:pub-gamma:k1");
  const kRogue = generateEphemeralEd25519KeyPair("ed25519:pub-rogue:k9");

  const trustRoot = createFederatedTrustRoot({
    rootEpoch: 1,
    quorumThreshold: 2,
    keys: [
      { keyId: kA.keyId, publisherId: "pub-alpha", algorithm: "Ed25519", publicKeyPem: kA.publicKeyPem, epoch: 1, status: "active" },
      { keyId: kB.keyId, publisherId: "pub-beta", algorithm: "Ed25519", publicKeyPem: kB.publicKeyPem, epoch: 1, status: "active" },
      { keyId: kC.keyId, publisherId: "pub-gamma", algorithm: "Ed25519", publicKeyPem: kC.publicKeyPem, epoch: 1, status: "active" },
    ],
  });

  const packed = packReleaseEnvelope({
    bundle: fx,
    targets,
    signers: [
      { keyId: kA.keyId, publisherId: "pub-alpha", privateKey: kA.privateKeyPem },
      { keyId: kB.keyId, publisherId: "pub-beta", privateKey: kB.privateKeyPem },
    ],
  });
  const env = packed.envelope;

  return [
    runNegativeControl("neg-env-payload-tampered", "ENVELOPE_DIGEST_MISMATCH", () => {
      verifySignedReleaseEnvelope(
        {
          ...env,
          payload: { ...env.payload, version: "9.9.9" },
        },
        trustRoot,
      );
    }),
    runNegativeControl("neg-env-target-bytes-tampered", "ENVELOPE_TARGET_TAMPERED", () => {
      const badLinux = new Uint8Array(targets[1]!.bytes);
      badLinux[badLinux.length - 1] = badLinux[badLinux.length - 1]! ^ 0xff;
      verifySignedReleaseEnvelope(env, trustRoot, {
        artifactBytesByTarget: {
          "darwin-arm64": targets[0]!.bytes,
          "x86_64-linux": badLinux,
        },
      });
    }),
    runNegativeControl("neg-env-revoked-signer", "REVOKED_SIGNER_KEY", () => {
      const revRoot = revokePublisherKey(trustRoot, kB.keyId);
      verifySignedReleaseEnvelope(env, revRoot);
    }),
    runNegativeControl("neg-env-untrusted-signer", "UNTRUSTED_SIGNER_KEY", () => {
      const roguePacked = packReleaseEnvelope({
        bundle: fx,
        targets,
        signers: [
          { keyId: kA.keyId, publisherId: "pub-alpha", privateKey: kA.privateKeyPem },
          { keyId: kRogue.keyId, publisherId: "pub-rogue", privateKey: kRogue.privateKeyPem },
        ],
      });
      verifySignedReleaseEnvelope(roguePacked.envelope, trustRoot);
    }),
    runNegativeControl("neg-env-invalid-signature", "INVALID_SIGNATURE", () => {
      const badSig = fromBase64Url(env.signatures[1]!.signatureBase64Url)!;
      badSig[0] = badSig[0]! ^ 0xff;
      verifySignedReleaseEnvelope(
        {
          ...env,
          signatures: [
            env.signatures[0]!,
            { ...env.signatures[1]!, signatureBase64Url: toBase64Url(badSig) },
          ],
        },
        trustRoot,
      );
    }),
    runNegativeControl("neg-env-insufficient-quorum", "INSUFFICIENT_QUORUM", () => {
      verifySignedReleaseEnvelope({ ...env, signatures: [env.signatures[0]!] }, trustRoot);
    }),
    runNegativeControl("neg-env-duplicate-signer-stuffing", "DUPLICATE_SIGNER_KEY", () => {
      verifySignedReleaseEnvelope(
        { ...env, signatures: [env.signatures[0]!, env.signatures[0]!] },
        trustRoot,
      );
    }),
    runNegativeControl("neg-env-missing-dual-isa", "MISSING_DUAL_ISA_TARGET", () => {
      packReleaseEnvelope({
        bundle: fx,
        targets: [targets[0]!],
        signers: [
          { keyId: kA.keyId, publisherId: "pub-alpha", privateKey: kA.privateKeyPem },
          { keyId: kB.keyId, publisherId: "pub-beta", privateKey: kB.privateKeyPem },
        ],
      });
    }),
    runNegativeControl("neg-env-carv2-tampered", "CARV2_SECTION_TAMPERED", () => {
      const badCar = new Uint8Array(packed.carV2.bytes);
      badCar[badCar.length - 1] = badCar[badCar.length - 1]! ^ 0xff;
      unpackReleaseEnvelopeCarV2(badCar);
    }),
  ];
}

// ── Extended CLI Dispatcher (--sign, --verify-sig, --pack, --unpack, --pack-envelope, --verify-envelope, --audit/--sbom)

export interface ExtendedCliResult {
  readonly exitCode: number;
  readonly output: unknown;
}

function getFlagValue(argv: readonly string[], flag: string): string | undefined {
  const idx = argv.indexOf(flag);
  return idx >= 0 ? argv[idx + 1] : undefined;
}

export function runExtendedCli(argv: readonly string[], repoRoot: string): ExtendedCliResult {
  if (argv.includes("--dry-run") || argv.includes("--verify")) {
    const res = runCli(argv, repoRoot);
    return { exitCode: res.exitCode, output: res.receipt };
  }

  const inputPath = getFlagValue(argv, "--input");
  const outPath = getFlagValue(argv, "--out");

  try {
    if (argv.includes("--sign")) {
      const payload: PackageBundlePayload = inputPath
        ? (JSON.parse(readFileSync(resolve(inputPath), "utf8")) as PackageBundlePayload)
        : createCanonicalFixture();
      const keyFile = getFlagValue(argv, "--key-file");
      const keyId = getFlagValue(argv, "--key-id") ?? "ed25519:kotoba-ephemeral";
      let privateKeyPem: string;
      let publicKeyPem: string | undefined;
      if (keyFile) {
        privateKeyPem = readFileSync(resolve(keyFile), "utf8");
      } else {
        const ephem = generateEphemeralEd25519KeyPair(keyId);
        privateKeyPem = ephem.privateKeyPem;
        publicKeyPem = ephem.publicKeyPem;
      }
      const signed = signPackageBundle(payload, keyId, privateKeyPem);
      if (outPath) {
        writeFileSync(resolve(outPath), JSON.stringify(signed, null, 2) + "\n", "utf8");
      }
      return {
        exitCode: 0,
        output: {
          schema: KOTOBA_SIGNED_BUNDLE_SCHEMA,
          mode: "sign",
          ok: true,
          keyId: signed.keyId,
          payloadSha256: signed.payloadSha256,
          payloadCid: signed.payloadCid,
          signatureBase64Url: signed.signatureBase64Url,
          ...(publicKeyPem ? { ephemeralPublicKeyPem: publicKeyPem } : {}),
          ...(outPath ? { outPath } : { signedBundle: signed }),
        },
      };
    }

    if (argv.includes("--verify-sig")) {
      if (inputPath) {
        const signed = JSON.parse(readFileSync(resolve(inputPath), "utf8")) as SignedPackageBundle;
        const pubKeyFile = getFlagValue(argv, "--pubkey-file");
        const revokedRaw = getFlagValue(argv, "--revoked");
        const revokedKeyIds = revokedRaw ? revokedRaw.split(",").filter((s) => s.length > 0) : [];
        const trustedKeys: Record<string, string> = {};
        if (pubKeyFile) {
          trustedKeys[signed.keyId] = readFileSync(resolve(pubKeyFile), "utf8");
        }
        const verified = verifySignedBundle(signed, { trustedKeys, revokedKeyIds });
        return { exitCode: 0, output: { mode: "verify-sig", ...verified } };
      }
      // Self-contained signed positive + 4 negative controls using an ephemeral in-memory key pair
      const fx = createCanonicalFixture();
      const ephem = generateEphemeralEd25519KeyPair("ed25519:kotoba-selfcheck");
      const signed = signPackageBundle(fx, ephem.keyId, ephem.privateKeyPem);
      const verified = verifySignedBundle(signed, { trustedKeys: { [ephem.keyId]: ephem.publicKeyPem } });
      const negControls = runSignedNegativeControls();
      const allOk = negControls.every((c) => c.matched);
      return {
        exitCode: allOk ? 0 : 1,
        output: {
          schema: KOTOBA_SIGNED_BUNDLE_SCHEMA,
          mode: "verify-sig",
          ok: allOk,
          keyId: verified.keyId,
          payloadSha256: verified.payloadSha256,
          payloadCid: verified.payloadCid,
          negativeControls: negControls,
        },
      };
    }

    if (argv.includes("--pack")) {
      const bundle: PackageBundlePayload | SignedPackageBundle = inputPath
        ? (JSON.parse(readFileSync(resolve(inputPath), "utf8")) as PackageBundlePayload | SignedPackageBundle)
        : createCanonicalFixture();
      const packed = packCarV2Bundle(bundle);
      if (outPath) {
        writeFileSync(resolve(outPath), packed.bytes);
      }
      return {
        exitCode: 0,
        output: {
          schema: packed.schema,
          mode: "pack",
          ok: true,
          rootCid: packed.rootCid,
          carSha256: packed.carSha256,
          carCid: packed.carCid,
          blockCount: packed.blockCount,
          byteLength: packed.byteLength,
          ...(outPath ? { outPath } : {}),
        },
      };
    }

    if (argv.includes("--unpack")) {
      if (!inputPath) {
        throw new Error("--unpack requires --input <bundle.car>");
      }
      const carBytes = new Uint8Array(readFileSync(resolve(inputPath)));
      const unpacked = unpackCarV2Bundle(carBytes);
      if (outPath) {
        writeFileSync(resolve(outPath), JSON.stringify(unpacked.bundle, null, 2) + "\n", "utf8");
      }
      return {
        exitCode: 0,
        output: {
          schema: unpacked.schema,
          mode: "unpack",
          ok: unpacked.ok,
          rootCid: unpacked.rootCid,
          carSha256: unpacked.carSha256,
          carCid: unpacked.carCid,
          blockCount: unpacked.blockCount,
          byteLength: unpacked.byteLength,
          isSigned: unpacked.isSigned,
          blocks: unpacked.blocks,
          ...(outPath ? { outPath } : {}),
        },
      };
    }

    if (argv.includes("--pack-envelope")) {
      const bundle: PackageBundlePayload = inputPath
        ? (JSON.parse(readFileSync(resolve(inputPath), "utf8")) as PackageBundlePayload)
        : createCanonicalFixture();
      const targets = createCanonicalDualIsaArtifacts(bundle.lockfile);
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
      const packed = packReleaseEnvelope({
        bundle,
        targets,
        signers: [
          { keyId: kA.keyId, publisherId: "pub-alpha", privateKey: kA.privateKeyPem },
          { keyId: kB.keyId, publisherId: "pub-beta", privateKey: kB.privateKeyPem },
        ],
      });
      const envOut = getFlagValue(argv, "--envelope-out");
      const rootOut = getFlagValue(argv, "--trust-root-out");
      if (outPath) {
        writeFileSync(resolve(outPath), packed.carV2.bytes);
      }
      if (envOut) {
        writeFileSync(resolve(envOut), JSON.stringify(packed.envelope, null, 2) + "\n", "utf8");
      }
      if (rootOut) {
        writeFileSync(resolve(rootOut), JSON.stringify(trustRoot, null, 2) + "\n", "utf8");
      }
      const receipt = verifySignedReleaseEnvelope(packed.envelope, trustRoot, {
        artifactBytesByTarget: Object.fromEntries(targets.map((t) => [t.target, t.bytes])),
      });
      return {
        exitCode: 0,
        output: {
          schema: KOTOBA_RELEASE_ENVELOPE_SCHEMA,
          mode: "pack-envelope",
          ok: true,
          packageName: packed.envelope.payload.packageName,
          version: packed.envelope.payload.version,
          targets: packed.envelope.payload.targets,
          payloadDagCborSha256: packed.envelope.payloadDagCborSha256,
          payloadDagCborCid: packed.envelope.payloadDagCborCid,
          carSha256: packed.carV2.carSha256,
          carCid: packed.carV2.carCid,
          carBlockCount: packed.carV2.blockCount,
          carByteLength: packed.carV2.byteLength,
          trustRootCid: trustRoot.rootCid,
          quorum: `${receipt.verifiedSigners}/${trustRoot.quorumThreshold}`,
          receiptCid: receipt.receiptDagCborCid,
          ...(outPath ? { outPath } : {}),
          ...(envOut ? { envelopeOut: envOut } : {}),
          ...(rootOut ? { trustRootOut: rootOut } : {}),
        },
      };
    }

    if (argv.includes("--verify-envelope")) {
      const trustRootPath = getFlagValue(argv, "--trust-root");
      const revokedRaw = getFlagValue(argv, "--revoked");
      const extraRevoked = revokedRaw ? revokedRaw.split(",").filter((s) => s.length > 0) : [];

      if (inputPath) {
        if (!trustRootPath) {
          throw new Error("--verify-envelope with --input requires --trust-root <trust-root.json>");
        }
        let trustRoot = JSON.parse(readFileSync(resolve(trustRootPath), "utf8")) as FederatedTrustRoot;
        for (const rk of extraRevoked) {
          trustRoot = revokePublisherKey(trustRoot, rk);
        }
        const rawBytes = new Uint8Array(readFileSync(resolve(inputPath)));
        const isCar =
          inputPath.endsWith(".car") ||
          (rawBytes.length >= CARV2_PRAGMA.length &&
            CARV2_PRAGMA.every((b, idx) => rawBytes[idx] === b));

        if (isCar) {
          const unpacked = unpackReleaseEnvelopeCarV2(rawBytes);
          const receipt = verifySignedReleaseEnvelope(unpacked.envelope, trustRoot, {
            artifactBytesByTarget: unpacked.artifactBytesByTarget,
          });
          return {
            exitCode: 0,
            output: {
              mode: "verify-envelope",
              carCid: unpacked.carCid,
              carSha256: unpacked.carSha256,
              ...receipt,
            },
          };
        }

        const envelope = JSON.parse(Buffer.from(rawBytes).toString("utf8")) as SignedReleaseEnvelope;
        const receipt = verifySignedReleaseEnvelope(envelope, trustRoot);
        return {
          exitCode: 0,
          output: {
            mode: "verify-envelope",
            ...receipt,
          },
        };
      }

      // Self-contained 2-of-3 federated dual-ISA + key-rotation + 9 negative controls self-check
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
      const packedV1 = packReleaseEnvelope({
        bundle: fx,
        targets,
        signers: [
          { keyId: kA.keyId, publisherId: "pub-alpha", privateKey: kA.privateKeyPem },
          { keyId: kB.keyId, publisherId: "pub-beta", privateKey: kB.privateKeyPem },
        ],
      });
      const unpackedV1 = unpackReleaseEnvelopeCarV2(packedV1.carV2.bytes);
      const verifiedV1 = verifySignedReleaseEnvelope(unpackedV1.envelope, rootV1, {
        artifactBytesByTarget: unpackedV1.artifactBytesByTarget,
      });

      const rotated = rotatePublisherKey(rootV1, {
        oldKeyId: kB.keyId,
        newKeyId: kB2.keyId,
        newPublicKeyPem: kB2.publicKeyPem,
        revokeOldKey: true,
        oldPrivateKey: kB.privateKeyPem,
      });
      const packedV2 = packReleaseEnvelope({
        bundle: fx,
        targets,
        signers: [
          { keyId: kA.keyId, publisherId: "pub-alpha", privateKey: kA.privateKeyPem },
          { keyId: kB2.keyId, publisherId: "pub-beta", privateKey: kB2.privateKeyPem },
        ],
      });
      const verifiedV2 = verifySignedReleaseEnvelope(packedV2.envelope, rotated.trustRoot, {
        artifactBytesByTarget: Object.fromEntries(targets.map((t) => [t.target, t.bytes])),
      });
      const negControls = runFederatedEnvelopeNegativeControls();
      const allNegOk = negControls.every((c) => c.matched);

      return {
        exitCode: allNegOk ? 0 : 1,
        output: {
          schema: KOTOBA_RELEASE_ENVELOPE_RECEIPT_SCHEMA,
          mode: "verify-envelope",
          ok: allNegOk,
          payloadDagCborSha256: verifiedV1.payloadDagCborSha256,
          payloadDagCborCid: verifiedV1.payloadDagCborCid,
          targetsVerified: verifiedV1.targetsVerified,
          quorumThreshold: rootV1.quorumThreshold,
          verifiedPublishersV1: verifiedV1.verifiedPublishers,
          verifiedPublishersV2: verifiedV2.verifiedPublishers,
          rotationReceiptCid: rotated.rotationReceipt.receiptCid,
          negativeControls: negControls,
        },
      };
    }

    if (argv.includes("--audit") || argv.includes("--sbom")) {
      const raw: PackageBundlePayload | SignedPackageBundle = inputPath
        ? (JSON.parse(readFileSync(resolve(inputPath), "utf8")) as PackageBundlePayload | SignedPackageBundle)
        : createCanonicalFixture();
      const payload = isSignedBundleObject(raw) ? raw.payload : raw;
      const packed = packCarV2Bundle(raw);
      const sbom = generateSbomLedger(payload, {
        repoRoot,
        signedByKeyId: isSignedBundleObject(raw) ? raw.keyId : undefined,
        carSha256: packed.carSha256,
        carCid: packed.carCid,
      });
      if (outPath) {
        writeFileSync(resolve(outPath), JSON.stringify(sbom, null, 2) + "\n", "utf8");
      }
      return { exitCode: 0, output: sbom };
    }
  } catch (err) {
    if (err instanceof SupplyChainRefusalError) {
      return {
        exitCode: 1,
        output: {
          ok: false,
          refusal: {
            code: err.code,
            message: err.message,
            details: err.details,
          },
        },
      };
    }
    throw err;
  }

  throw new Error(
    "Usage: node tools/kotoba-pkg-registry.mts (--dry-run | --verify | --sign | --verify-sig | --pack | --unpack | --pack-envelope | --verify-envelope | --audit | --sbom)",
  );
}

const isDirectRun =
  process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href;

if (isDirectRun) {
  const here = dirname(fileURLToPath(import.meta.url));
  const repoRoot = resolve(here, "..");
  const { exitCode, output } = runExtendedCli(process.argv.slice(2), repoRoot);
  process.stdout.write(JSON.stringify(output, null, 2) + "\n");
  process.exitCode = exitCode;
}
