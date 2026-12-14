#!/usr/bin/env node
// Deterministic DefCID / KSL2 Content-Addressed Package Registry & Supply-Chain Verifier
// (KOTOBA-1045, KOTOBA-989, ADR-2608130100).
//
// Pure Node 26 native TypeScript (.mts): zero external npm dependencies,
// zero ambient authority, fail-closed on every supply-chain invariant.
//
// Usage:
//   node tools/kotoba-pkg-registry.mts --dry-run
//   node tools/kotoba-pkg-registry.mts --verify
//   node tools/kotoba-pkg-registry.mts --verify --input <bundle.json>
//   node --test tools/kotoba-pkg-registry.test.mts

import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

export const KOTOBA_PKG_LOCK_SCHEMA = "kotoba.ksl2.pkg-lock.v1";
export const KOTOBA_PKG_RECEIPT_SCHEMA = "kotoba.pkg-registry.receipt.v1";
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
  | "CAPABILITY_ESCALATION_DENIED";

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
    throw new Error("Usage: node tools/kotoba-pkg-registry.mts (--dry-run | --verify [--input <bundle.json>])");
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

const isDirectRun =
  process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href;

if (isDirectRun) {
  const here = dirname(fileURLToPath(import.meta.url));
  const repoRoot = resolve(here, "..");
  const { exitCode, receipt } = runCli(process.argv.slice(2), repoRoot);
  process.stdout.write(JSON.stringify(receipt, null, 2) + "\n");
  process.exitCode = exitCode;
}
