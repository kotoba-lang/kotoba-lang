#!/usr/bin/env node
// Real Non-Blocking Capability-Scoped Async Host I/O Executor for Kotoba
// (KOTOBA-989 / KOTOBA-1045 / ADR-2608130100 / ADR-0093).
//
// Enforces fail-closed Green-Cross capability boundaries using real node:fs/promises,
// node:http, AbortController/AbortSignal, and structured-concurrency nurseries:
//   1. Network egress defaults to "off" (`E_CAP_EGRESS_DENIED` before socket open)
//   2. Strict SSRF IPv4/IPv6 + scheme + *.gftd.* + port 8788 enforcement
//      (`E_CAP_SSRF_BLOCKED`, `E_CAP_FORBIDDEN_HOST`, `E_CAP_INSECURE_SCHEME`)
//   3. Canonical realpath FS confinement rejecting `../` and symlink escapes
//      (`E_CAP_PATH_ESCAPE`)
//   4. Structured-concurrency nursery with deadline budgets & fail-fast sibling
//      cancellation (`AbortController`), emitting DAG-CBOR + SHA-256 + CIDv1
//      receipts with ADR-0093 header redaction (`secretsExposed: 0`)
//
// Usage:
//   node tools/kotoba-async-io-host.mts --self-test --json
//   node --test tools/kotoba-async-io-host.test.mts

import {
  generateKeyPairSync,
  randomBytes,
  sign as cryptoSign,
} from "node:crypto";
import {
  lookup as dnsLookup,
  resolve4 as dnsResolve4,
  resolve6 as dnsResolve6,
} from "node:dns/promises";
import { existsSync } from "node:fs";
import {
  lstat,
  mkdir,
  mkdtemp,
  readFile,
  readlink,
  realpath,
  rm,
  stat,
  symlink,
  writeFile,
} from "node:fs/promises";
import http from "node:http";
import https from "node:https";
import { tmpdir } from "node:os";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import tls, { type SecureVersion } from "node:tls";
import { pathToFileURL } from "node:url";

import {
  CODEC_DAG_CBOR,
  canonicalJson,
  cidv1FromSha256Hex,
  isValidCidV1,
  isValidSha256Hex,
  sha256Hex,
} from "./kotoba-pkg-registry.mts";

export const KOTOBA_ASYNC_IO_RECEIPT_SCHEMA = "kotoba.async-io-host.receipt.v1";
export const KOTOBA_ASYNC_IO_SELF_TEST_SCHEMA = "kotoba.async-io-host.self-test.v1";
export const ADR_0093_REDACTED_PLACEHOLDER = "[REDACTED:ADR-0093]";
export const DEFAULT_MAX_FS_BYTES = 8 * 1024 * 1024;
export const DEFAULT_MAX_HTTP_BYTES = 1024 * 1024;

export type AsyncIoRefusalCode =
  | "E_CAP_EGRESS_DENIED"
  | "E_CAP_SSRF_BLOCKED"
  | "E_CAP_FORBIDDEN_HOST"
  | "E_CAP_INSECURE_SCHEME"
  | "E_CAP_PATH_ESCAPE"
  | "E_CAP_OPERATION_DENIED"
  | "E_CAP_TIMEOUT"
  | "E_CAP_ABORTED"
  | "E_CAP_HEADER_INJECTION"
  | "E_CAP_BYTE_BUDGET_EXCEEDED"
  | "E_CAP_TLS_VERSION_INSECURE"
  | "E_CAP_TLS_HANDSHAKE_FAILED"
  | "E_CAP_DNS_RESOLUTION_BLOCKED"
  | "E_CAP_SECRET_EXPOSURE";

export class AsyncIoCapabilityError extends Error {
  readonly code: AsyncIoRefusalCode;
  readonly detail: string;

  constructor(code: AsyncIoRefusalCode, detail: string) {
    super(`[${code}] ${detail}`);
    this.name = "AsyncIoCapabilityError";
    this.code = code;
    this.detail = detail;
  }
}

export type FsOp = "fs.read" | "fs.write" | "fs.stat";
export type NetOp = "net.http" | "net.https" | "net.dns" | "net.tls";
export type AllowedTlsVersion = "TLSv1.2" | "TLSv1.3";

export interface FsCapabilityPolicy {
  readonly fsRoot: string;
  readonly allowedOps: readonly FsOp[];
  readonly maxBytes?: number;
}

export interface NetCapabilityPolicy {
  readonly egress?: "off" | "allowlisted";
  readonly allowLoopbackHttp?: boolean;
  readonly allowLoopbackTest?: boolean;
  readonly allowedHosts?: readonly string[];
  readonly allowedLoopbackPorts?: readonly number[];
  readonly allowedPorts?: readonly number[];
  readonly minTlsVersion?: AllowedTlsVersion;
  readonly maxTlsVersion?: AllowedTlsVersion;
  readonly allowedOps?: readonly NetOp[];
  readonly maxBytes?: number;
}

export interface AsyncIoReceiptDigest {
  readonly dagCborByteLength: number;
  readonly dagCborSha256: string;
  readonly dagCborCid: string;
  readonly canonicalJsonSha256: string;
}

export interface NurseryTaskContext {
  readonly taskId: string;
  readonly signal: AbortSignal;
}

export interface NurseryTaskSpec {
  readonly id: string;
  readonly run: (ctx: NurseryTaskContext) => Promise<Record<string, unknown>>;
}

export interface NurseryTaskOutcome {
  readonly id: string;
  readonly status: "fulfilled" | "aborted" | "timed-out" | "rejected";
  readonly code: string;
  readonly resultSha256: string;
}

export interface NurseryReceiptBody {
  readonly schema: typeof KOTOBA_ASYNC_IO_RECEIPT_SCHEMA;
  readonly nurseryId: string;
  readonly ok: boolean;
  readonly cancelledByFailure: boolean;
  readonly timedOut: boolean;
  readonly deadlineMs: number;
  readonly taskCount: number;
  readonly fulfilledCount: number;
  readonly abortedCount: number;
  readonly timedOutCount: number;
  readonly rejectedCount: number;
  readonly secretsExposed: number;
  readonly tasks: readonly NurseryTaskOutcome[];
}

export interface NurseryReceipt extends NurseryReceiptBody {
  readonly digest: AsyncIoReceiptDigest;
}

export interface SelfTestCheckRow {
  readonly id: string;
  readonly kind: "fs" | "net" | "dns" | "tls" | "nursery";
  readonly polarity: "positive" | "negative";
  readonly ok: boolean;
  readonly code: string;
  readonly detailSha256: string;
}

export interface AsyncIoSelfTestReceiptBody {
  readonly schema: typeof KOTOBA_ASYNC_IO_SELF_TEST_SCHEMA;
  readonly ok: boolean;
  readonly secretsExposed: number;
  readonly cleanupVerified: boolean;
  readonly totals: {
    readonly totalChecks: number;
    readonly positiveChecks: number;
    readonly negativeChecks: number;
    readonly passedChecks: number;
    readonly failedChecks: number;
  };
  readonly checks: readonly SelfTestCheckRow[];
}

export interface AsyncIoSelfTestReceipt extends AsyncIoSelfTestReceiptBody {
  readonly digest: AsyncIoReceiptDigest;
}

// ── Canonical DAG-CBOR & Digest Sealing ─────────────────────────────────────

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

function encodeCanonicalDagCbor(value: unknown): Uint8Array {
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
        throw new Error(`DAG-CBOR async receipt only permits integers, got ${String(v)}`);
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

function sealReceiptBody<T extends object>(body: T): T & { readonly digest: AsyncIoReceiptDigest } {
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

// ── ADR-0093 Header Custody & Redaction ─────────────────────────────────────

const SENSITIVE_HEADER_NAMES = new Set([
  "authorization",
  "cookie",
  "set-cookie",
  "x-api-key",
  "proxy-authorization",
]);

const UNREDACTED_SECRET_PATTERNS: readonly RegExp[] = [
  /-----BEGIN (?:[A-Z0-9 ]+ )?PRIVATE KEY-----/,
  /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9_]{20,}\b|\bgithub_pat_[A-Za-z0-9_]{22,}\b/,
  /\bsk-(?:proj-|ant-|live-|test-)?[A-Za-z0-9_-]{20,}\b/,
  /\bAKIA[0-9A-Z]{16}\b/,
  /\bxox[baprs]-[A-Za-z0-9-]{10,}\b/,
  /\bBearer\s+(?!\[REDACTED:ADR-0093\])(?:eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}|(?=[A-Za-z0-9._-]{16,}\b)(?=.*[0-9])(?=.*[A-Za-z])[A-Za-z0-9._-]{16,})\b/,
  /(?:^|[\r\n])\s*(?:authorization|x-api-key|proxy-authorization|cookie|set-cookie)\s*:\s*(?!\[REDACTED:ADR-0093\])(\S+)/im,
];

export function hasUnredactedSecret(text: string): boolean {
  if (!text) return false;
  for (const pat of UNREDACTED_SECRET_PATTERNS) {
    if (pat.test(text)) return true;
  }
  return false;
}

export function assertNoUnredactedSecrets(text: string, context: string = "payload"): void {
  if (hasUnredactedSecret(text)) {
    throw new AsyncIoCapabilityError(
      "E_CAP_SECRET_EXPOSURE",
      `Unredacted ADR-0093 secret material detected in ${context}`,
    );
  }
}

function hasControlOrCrlf(value: string): boolean {
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i);
    if (code === 0 || code === 10 || code === 13 || code < 32 || code === 127) {
      return true;
    }
  }
  return false;
}

export function validateHeadersSafe(headers: Readonly<Record<string, string>> = {}): void {
  for (const [k, v] of Object.entries(headers)) {
    if (!k || hasControlOrCrlf(k) || k.includes(":") || hasControlOrCrlf(v)) {
      throw new AsyncIoCapabilityError(
        "E_CAP_HEADER_INJECTION",
        `Unsafe HTTP header name or value rejected: "${k}"`,
      );
    }
  }
}

export function redactHeaders(headers: Readonly<Record<string, string>> = {}): {
  readonly headers: Readonly<Record<string, string>>;
  readonly redactedCount: number;
  readonly secretsExposed: number;
} {
  validateHeadersSafe(headers);
  const out: Record<string, string> = {};
  let redactedCount = 0;
  for (const key of Object.keys(headers).sort()) {
    const lower = key.toLowerCase();
    if (SENSITIVE_HEADER_NAMES.has(lower)) {
      out[key] = ADR_0093_REDACTED_PLACEHOLDER;
      redactedCount++;
    } else {
      out[key] = headers[key]!;
    }
  }
  return { headers: out, redactedCount, secretsExposed: 0 };
}

// ── Green-Cross Network & SSRF Guard ────────────────────────────────────────

function stripIpv6Brackets(host: string): string {
  return host.startsWith("[") && host.endsWith("]") ? host.slice(1, -1) : host;
}

export function isForbiddenGftdHost(host: string): boolean {
  const norm = stripIpv6Brackets(host).toLowerCase();
  return (
    norm === "gftd" ||
    norm.includes(".gftd.") ||
    norm.startsWith("gftd.") ||
    norm.endsWith(".gftd")
  );
}

function parseIpv4Octets(host: string): readonly [number, number, number, number] | null {
  const parts = host.split(".");
  if (parts.length !== 4) return null;
  const nums: number[] = [];
  for (const p of parts) {
    if (!/^(?:0|[1-9][0-9]{0,2})$/.test(p)) return null;
    const n = Number.parseInt(p, 10);
    if (n < 0 || n > 255) return null;
    nums.push(n);
  }
  return [nums[0]!, nums[1]!, nums[2]!, nums[3]!];
}

function classifyIpv4Octets(
  octs: readonly [number, number, number, number],
): "loopback" | "metadata" | "rfc1918" | "cgnat" | "unspecified" | "multicast-reserved" | "public" {
  const [a, b] = octs;
  if (a === 127) return "loopback";
  if (a === 169 && b === 254) return "metadata";
  if (a === 10) return "rfc1918";
  if (a === 172 && b >= 16 && b <= 31) return "rfc1918";
  if (a === 192 && b === 168) return "rfc1918";
  if (a === 100 && b >= 64 && b <= 127) return "cgnat";
  if (a === 0) return "unspecified";
  if (a >= 224) return "multicast-reserved";
  return "public";
}

export type SsrfAddressClass =
  | "loopback"
  | "metadata"
  | "rfc1918"
  | "cgnat"
  | "unspecified"
  | "multicast-reserved"
  | "ipv6-ula"
  | "ipv6-link-local"
  | "ipv6-multicast"
  | "public";

/**
 * The one definition of "is this host private?" in the tools: every target, resolved address, redirect and connected
 * peer is asked here. tools/kotoba-async-io-host-address.test.mts asks it about tools/fixtures/private-hosts.json.
 */
function classifyHostAddress(host: string): {
  readonly kind: SsrfAddressClass;
  readonly detail: string;
} {
  const clean = stripIpv6Brackets(host.trim()).toLowerCase().replace(/%.*$/, "").replace(/\.$/, "");
  if (!clean) {
    return { kind: "unspecified", detail: "empty hostname" };
  }
  let canonical: string;
  try {
    if (/[\s/\\?#@]/.test(clean)) throw new Error("not a host");
    // The URL parser brings every spelling of an address (0x7f.1, 2130706433, ::ffff:127.0.0.1) into one.
    canonical = stripIpv6Brackets(new URL(clean.includes(":") ? `https://[${clean}]/` : `https://${clean}/`).hostname);
  } catch {
    return { kind: "unspecified", detail: `not a host: ${clean}` };
  }

  if (canonical.includes(":")) return classifyIpv6(canonical);
  const ipv4 = parseIpv4Octets(canonical);
  if (ipv4) return { kind: classifyIpv4Octets(ipv4), detail: `IPv4 ${canonical}` };

  if (canonical === "localhost" || canonical.endsWith(".localhost")) {
    return { kind: "loopback", detail: `loopback hostname ${canonical}` };
  }
  if (canonical === "metadata.google.internal") return { kind: "metadata", detail: `metadata hostname ${canonical}` };
  if (/(?:^|\.)(?:local|internal)$/.test(canonical)) return { kind: "rfc1918", detail: `local hostname ${canonical}` };
  return { kind: "public", detail: canonical };
}

/** Classifies an IPv6 address in the spelling of the URL parser. */
function classifyIpv6(address: string): { readonly kind: SsrfAddressClass; readonly detail: string } {
  const [head, tail] = address.split("::").map((half) => (half === "" ? [] : half.split(":").map((g) => Number.parseInt(g, 16))));
  const g = tail === undefined ? head! : [...head!, ...Array<number>(8 - head!.length - tail.length).fill(0), ...tail];
  const zero = (from: number, to: number) => g.slice(from, to).every((x) => x === 0);
  const first = g[0]!;

  if (zero(0, 7) && g[7] === 1) return { kind: "loopback", detail: `IPv6 loopback ${address}` };
  if (zero(0, 8)) return { kind: "unspecified", detail: `IPv6 unspecified ${address}` };
  if ((first & 0xfe00) === 0xfc00) return { kind: "ipv6-ula", detail: `IPv6 ULA fc00::/7 (${address})` };
  if (first >= 0xff00) return { kind: "ipv6-multicast", detail: `IPv6 multicast ff00::/8 (${address})` };
  if (first >= 0xfe80) return { kind: "ipv6-link-local", detail: `IPv6 link-local fe80::/10 or site-local fec0::/10 (${address})` };
  if (first === 0x100 && zero(1, 4)) return { kind: "multicast-reserved", detail: `IPv6 discard-only 100::/64 (${address})` };

  // An IPv4 address inside: 6to4 2002:, NAT64 64:ff9b::, `::a.b.c.d`, mapped ::ffff: and translated ::ffff:0:.
  const inside =
    first === 0x2002
      ? g.slice(1, 3)
      : (first === 0x64 && g[1] === 0xff9b && zero(2, 6)) ||
          (zero(0, 5) && (g[5] === 0 || g[5] === 0xffff)) ||
          (zero(0, 4) && g[4] === 0xffff && g[5] === 0)
        ? g.slice(6)
        : null;
  if (inside === null) return { kind: "public", detail: address };
  const [hi, lo] = inside as [number, number];
  const octets = [hi >>> 8, hi & 0xff, lo >>> 8, lo & 0xff] as const;
  return { kind: classifyIpv4Octets(octets), detail: `IPv4 ${octets.join(".")} inside IPv6 ${address}` };
}

export function classifyAddressSsrf(host: string): {
  readonly kind: SsrfAddressClass;
  readonly detail: string;
} {
  return classifyHostAddress(host);
}

function isNonPublicNonLoopbackSsrf(kind: SsrfAddressClass): boolean {
  return (
    kind === "metadata" ||
    kind === "rfc1918" ||
    kind === "cgnat" ||
    kind === "unspecified" ||
    kind === "multicast-reserved" ||
    kind === "ipv6-ula" ||
    kind === "ipv6-link-local" ||
    kind === "ipv6-multicast"
  );
}

export function validateNetworkTarget(
  urlStr: string,
  policy: NetCapabilityPolicy = { egress: "off" },
): {
  readonly parsedUrl: URL;
  readonly normalizedHost: string;
  readonly effectivePort: number;
  readonly isLoopback: boolean;
} {
  // Fail-closed Green-Cross default: egress MUST be explicitly "allowlisted" BEFORE opening any socket.
  if ((policy.egress ?? "off") !== "allowlisted") {
    throw new AsyncIoCapabilityError(
      "E_CAP_EGRESS_DENIED",
      `Network egress is "${policy.egress ?? "off"}" by default; refused before socket open`,
    );
  }

  let parsed: URL;
  try {
    parsed = new URL(urlStr);
  } catch {
    throw new AsyncIoCapabilityError("E_CAP_SSRF_BLOCKED", `Invalid URL rejected: ${urlStr}`);
  }

  const scheme = parsed.protocol.toLowerCase();
  if (scheme !== "https:" && scheme !== "http:") {
    throw new AsyncIoCapabilityError(
      "E_CAP_SSRF_BLOCKED",
      `Unsupported or unsafe URL scheme "${scheme}" blocked`,
    );
  }

  const normalizedHost = stripIpv6Brackets(parsed.hostname).toLowerCase();
  const effectivePort = parsed.port
    ? Number.parseInt(parsed.port, 10)
    : scheme === "https:"
      ? 443
      : 80;

  if (!Number.isInteger(effectivePort) || effectivePort < 1 || effectivePort > 65535) {
    throw new AsyncIoCapabilityError("E_CAP_SSRF_BLOCKED", `Invalid target port: ${parsed.port}`);
  }

  if (effectivePort === 8788) {
    throw new AsyncIoCapabilityError(
      "E_CAP_FORBIDDEN_HOST",
      "Port 8788 is strictly forbidden under standing safety policy",
    );
  }

  if (isForbiddenGftdHost(normalizedHost)) {
    throw new AsyncIoCapabilityError(
      "E_CAP_FORBIDDEN_HOST",
      `Host "${normalizedHost}" matches forbidden *.gftd.* scope`,
    );
  }

  const allowedHosts = policy.allowedHosts ?? [];
  for (const h of allowedHosts) {
    if (h.includes("*")) {
      throw new AsyncIoCapabilityError(
        "E_CAP_FORBIDDEN_HOST",
        `Wildcard host pattern "${h}" is forbidden in capability policy`,
      );
    }
  }

  const cls = classifyHostAddress(normalizedHost);
  const isLoopback = cls.kind === "loopback";

  if (isNonPublicNonLoopbackSsrf(cls.kind)) {
    throw new AsyncIoCapabilityError(
      "E_CAP_SSRF_BLOCKED",
      `SSRF guard blocked non-public target (${cls.detail})`,
    );
  }

  if (isLoopback) {
    if (policy.allowLoopbackHttp !== true) {
      throw new AsyncIoCapabilityError(
        "E_CAP_SSRF_BLOCKED",
        `Loopback target "${normalizedHost}" blocked because allowLoopbackHttp !== true`,
      );
    }
    const normalizedAllowed = allowedHosts.map((h) => stripIpv6Brackets(h).toLowerCase());
    if (!normalizedAllowed.includes(normalizedHost)) {
      throw new AsyncIoCapabilityError(
        "E_CAP_SSRF_BLOCKED",
        `Loopback host "${normalizedHost}" is not explicitly listed in allowedHosts`,
      );
    }
    if (
      policy.allowedLoopbackPorts &&
      !policy.allowedLoopbackPorts.includes(effectivePort)
    ) {
      throw new AsyncIoCapabilityError(
        "E_CAP_SSRF_BLOCKED",
        `Loopback port ${effectivePort} is not explicitly allowlisted`,
      );
    }
    const allowedOps = policy.allowedOps ?? [];
    if (!allowedOps.includes("net.http") && !(scheme === "https:" && allowedOps.includes("net.https"))) {
      throw new AsyncIoCapabilityError(
        "E_CAP_OPERATION_DENIED",
        `Missing net.http capability grant for loopback request`,
      );
    }
    return { parsedUrl: parsed, normalizedHost, effectivePort, isLoopback: true };
  }

  if (scheme !== "https:") {
    throw new AsyncIoCapabilityError(
      "E_CAP_INSECURE_SCHEME",
      `External plain HTTP scheme refused (HTTPS required for non-loopback host "${normalizedHost}")`,
    );
  }

  const normalizedAllowed = allowedHosts.map((h) => stripIpv6Brackets(h).toLowerCase());
  if (!normalizedAllowed.includes(normalizedHost)) {
    throw new AsyncIoCapabilityError(
      "E_CAP_EGRESS_DENIED",
      `Destination host "${normalizedHost}" is not in allowedHosts`,
    );
  }

  const allowedOps = policy.allowedOps ?? [];
  if (!allowedOps.includes("net.https")) {
    throw new AsyncIoCapabilityError(
      "E_CAP_OPERATION_DENIED",
      `Missing net.https capability grant for "${normalizedHost}"`,
    );
  }

  return { parsedUrl: parsed, normalizedHost, effectivePort, isLoopback: false };
}

// ── Capability-Scoped Filesystem Execution (Real node:fs/promises) ───────────

function isInsideRoot(target: string, root: string): boolean {
  const rel = relative(root, target);
  return rel === "" || (!rel.startsWith("..") && !isAbsolute(rel));
}

async function resolveSymlinkTarget(linkPath: string): Promise<string> {
  const rawTarget = await readlink(linkPath);
  const absTarget = resolve(dirname(linkPath), rawTarget);
  try {
    return await realpath(linkPath);
  } catch {
    // Dangling symlink: resolve nearest existing parent realpath + remaining tail
    let probe = absTarget;
    const tail: string[] = [];
    while (true) {
      try {
        const realAnc = await realpath(probe);
        return tail.length > 0 ? join(realAnc, ...tail.reverse()) : realAnc;
      } catch {
        const parent = dirname(probe);
        if (parent === probe) return absTarget;
        tail.push(probe.slice(parent.length + (parent.endsWith(sep) ? 0 : 1)));
        probe = parent;
      }
    }
  }
}

export async function resolveConfinedPath(
  fsRoot: string,
  relPath: string,
  options: { readonly forWrite?: boolean } = {},
): Promise<{ readonly realRoot: string; readonly resolvedPath: string }> {
  if (!relPath || relPath.includes("\0") || relPath.includes("\\") || isAbsolute(relPath)) {
    throw new AsyncIoCapabilityError(
      "E_CAP_PATH_ESCAPE",
      `Invalid or absolute path rejected: "${relPath}"`,
    );
  }

  const segments = relPath.split("/");
  for (const seg of segments) {
    if (!seg || seg === "." || seg === "..") {
      throw new AsyncIoCapabilityError(
        "E_CAP_PATH_ESCAPE",
        `Unsafe path segment "${seg}" rejected in "${relPath}"`,
      );
    }
  }

  const realRoot = await realpath(fsRoot);
  const candidate = resolve(realRoot, ...segments);
  if (!isInsideRoot(candidate, realRoot) || candidate === realRoot) {
    throw new AsyncIoCapabilityError(
      "E_CAP_PATH_ESCAPE",
      `Resolved path "${candidate}" escapes root "${realRoot}"`,
    );
  }

  // Walk every prefix component to catch both live and dangling symlink escapes.
  let cur = realRoot;
  for (let i = 0; i < segments.length; i++) {
    cur = join(cur, segments[i]!);
    try {
      const st = await lstat(cur);
      if (st.isSymbolicLink()) {
        const resolvedLink = await resolveSymlinkTarget(cur);
        if (!isInsideRoot(resolvedLink, realRoot)) {
          throw new AsyncIoCapabilityError(
            "E_CAP_PATH_ESCAPE",
            `Symlink "${cur}" escapes sandbox root "${realRoot}" -> "${resolvedLink}"`,
          );
        }
      }
    } catch (err) {
      if (err instanceof AsyncIoCapabilityError) throw err;
      const code = (err as NodeJS.ErrnoException).code;
      if (code === "ENOENT") {
        if (options.forWrite) {
          // Remaining segments do not exist yet and contain no '..' or '/'
          break;
        }
        break;
      }
      throw new AsyncIoCapabilityError(
        "E_CAP_PATH_ESCAPE",
        `Failed lstat confinement check on "${cur}": ${String(err)}`,
      );
    }
  }

  // Final realpath check if target already exists
  if (existsSync(candidate)) {
    const finalReal = await realpath(candidate);
    if (!isInsideRoot(finalReal, realRoot)) {
      throw new AsyncIoCapabilityError(
        "E_CAP_PATH_ESCAPE",
        `Canonical realpath "${finalReal}" escapes sandbox root "${realRoot}"`,
      );
    }
    return { realRoot, resolvedPath: finalReal };
  }

  return { realRoot, resolvedPath: candidate };
}

function assertFsOpAllowed(policy: FsCapabilityPolicy, op: FsOp): void {
  if (!policy.allowedOps.includes(op)) {
    throw new AsyncIoCapabilityError(
      "E_CAP_OPERATION_DENIED",
      `Operation "${op}" is not granted in FS capability policy`,
    );
  }
}

function throwIfAborted(signal?: AbortSignal): void {
  if (!signal?.aborted) return;
  const reason = signal.reason;
  if (reason instanceof AsyncIoCapabilityError) throw reason;
  if (reason instanceof Error && reason.name === "TimeoutError") {
    throw new AsyncIoCapabilityError("E_CAP_TIMEOUT", reason.message);
  }
  throw new AsyncIoCapabilityError("E_CAP_ABORTED", `Aborted: ${String(reason ?? "cancelled")}`);
}

export async function capFsWriteFile(
  policy: FsCapabilityPolicy,
  relPath: string,
  content: string | Uint8Array,
  options: { readonly signal?: AbortSignal } = {},
): Promise<{ readonly bytesWritten: number; readonly sha256: string }> {
  throwIfAborted(options.signal);
  assertFsOpAllowed(policy, "fs.write");
  const data = typeof content === "string" ? Buffer.from(content, "utf8") : content;
  const limit = policy.maxBytes ?? DEFAULT_MAX_FS_BYTES;
  if (data.byteLength > limit) {
    throw new AsyncIoCapabilityError(
      "E_CAP_BYTE_BUDGET_EXCEEDED",
      `Write payload ${data.byteLength} exceeds maxBytes ${limit}`,
    );
  }
  const { resolvedPath } = await resolveConfinedPath(policy.fsRoot, relPath, { forWrite: true });
  throwIfAborted(options.signal);
  await mkdir(dirname(resolvedPath), { recursive: true });
  await writeFile(resolvedPath, data, { signal: options.signal });
  return { bytesWritten: data.byteLength, sha256: sha256Hex(data) };
}

export async function capFsReadFile(
  policy: FsCapabilityPolicy,
  relPath: string,
  options: { readonly signal?: AbortSignal } = {},
): Promise<{ readonly bytes: Uint8Array; readonly text: string; readonly sha256: string }> {
  throwIfAborted(options.signal);
  assertFsOpAllowed(policy, "fs.read");
  const { resolvedPath } = await resolveConfinedPath(policy.fsRoot, relPath, { forWrite: false });
  const st = await stat(resolvedPath);
  const limit = policy.maxBytes ?? DEFAULT_MAX_FS_BYTES;
  if (st.size > limit) {
    throw new AsyncIoCapabilityError(
      "E_CAP_BYTE_BUDGET_EXCEEDED",
      `File size ${st.size} exceeds maxBytes ${limit}`,
    );
  }
  const buf = await readFile(resolvedPath, { signal: options.signal });
  return {
    bytes: buf,
    text: buf.toString("utf8"),
    sha256: sha256Hex(buf),
  };
}

export async function capFsStat(
  policy: FsCapabilityPolicy,
  relPath: string,
  options: { readonly signal?: AbortSignal } = {},
): Promise<{ readonly size: number; readonly isFile: boolean; readonly isDirectory: boolean }> {
  throwIfAborted(options.signal);
  assertFsOpAllowed(policy, "fs.stat");
  const { resolvedPath } = await resolveConfinedPath(policy.fsRoot, relPath, { forWrite: false });
  const st = await stat(resolvedPath);
  return {
    size: st.size,
    isFile: st.isFile(),
    isDirectory: st.isDirectory(),
  };
}

// ── Real Non-Blocking HTTP Request Execution ────────────────────────────────

export interface CapHttpRequestOptions {
  readonly url: string;
  readonly method?: "GET" | "HEAD" | "POST" | "PUT";
  readonly headers?: Readonly<Record<string, string>>;
  readonly body?: string | Uint8Array;
  readonly timeoutMs?: number;
  readonly signal?: AbortSignal;
}

export interface CapHttpResponseResult {
  readonly status: number;
  readonly bodyBytes: number;
  readonly bodyText: string;
  readonly bodySha256: string;
  readonly redactedRequestHeaders: Readonly<Record<string, string>>;
  readonly redactedResponseHeaders: Readonly<Record<string, string>>;
  readonly secretsExposed: number;
}

export async function capHttpRequest(
  policy: NetCapabilityPolicy,
  opts: CapHttpRequestOptions,
): Promise<CapHttpResponseResult> {
  throwIfAborted(opts.signal);
  const target = validateNetworkTarget(opts.url, policy);
  const reqHeaders = opts.headers ?? {};
  const redactedReq = redactHeaders(reqHeaders);
  const maxBytes = policy.maxBytes ?? DEFAULT_MAX_HTTP_BYTES;
  const timeoutMs = opts.timeoutMs ?? 5000;

  const timeoutSignal = AbortSignal.timeout(timeoutMs);
  const combinedSignal = opts.signal
    ? AbortSignal.any([opts.signal, timeoutSignal])
    : timeoutSignal;
  throwIfAborted(combinedSignal);

  const method = opts.method ?? "GET";
  const bodyBuf =
    opts.body === undefined
      ? undefined
      : typeof opts.body === "string"
        ? Buffer.from(opts.body, "utf8")
        : opts.body;

  if (bodyBuf && bodyBuf.byteLength > maxBytes) {
    throw new AsyncIoCapabilityError(
      "E_CAP_BYTE_BUDGET_EXCEEDED",
      `Request body ${bodyBuf.byteLength} exceeds maxBytes ${maxBytes}`,
    );
  }

  return await new Promise<CapHttpResponseResult>((resolvePromise, rejectPromise) => {
    let settled = false;
    const finishErr = (err: unknown): void => {
      if (settled) return;
      settled = true;
      combinedSignal.removeEventListener("abort", onAbort);
      rejectPromise(err);
    };
    const finishOk = (val: CapHttpResponseResult): void => {
      if (settled) return;
      settled = true;
      combinedSignal.removeEventListener("abort", onAbort);
      resolvePromise(val);
    };

    const transport = target.parsedUrl.protocol === "https:" ? https : http;
    const req = transport.request(
      target.parsedUrl,
      {
        method,
        headers: reqHeaders,
      },
      (res) => {
        const chunks: Buffer[] = [];
        let total = 0;
        const rawRespHeaders: Record<string, string> = {};
        for (const [hk, hv] of Object.entries(res.headers)) {
          if (typeof hv === "string") rawRespHeaders[hk] = hv;
          else if (Array.isArray(hv)) rawRespHeaders[hk] = hv.join(", ");
        }

        res.on("data", (chunk: Buffer) => {
          total += chunk.byteLength;
          if (total > maxBytes) {
            req.destroy();
            finishErr(
              new AsyncIoCapabilityError(
                "E_CAP_BYTE_BUDGET_EXCEEDED",
                `Response exceeded maxBytes ${maxBytes}`,
              ),
            );
            return;
          }
          chunks.push(chunk);
        });

        res.on("end", () => {
          try {
            const full = Buffer.concat(chunks);
            const redactedResp = redactHeaders(rawRespHeaders);
            finishOk({
              status: res.statusCode ?? 0,
              bodyBytes: full.byteLength,
              bodyText: full.toString("utf8"),
              bodySha256: sha256Hex(full),
              redactedRequestHeaders: redactedReq.headers,
              redactedResponseHeaders: redactedResp.headers,
              secretsExposed: 0,
            });
          } catch (err) {
            finishErr(err);
          }
        });

        res.on("error", (err) => {
          finishErr(err);
        });
      },
    );

    const onAbort = (): void => {
      const reason = combinedSignal.reason;
      const err =
        reason instanceof AsyncIoCapabilityError
          ? reason
          : reason instanceof Error && reason.name === "TimeoutError"
            ? new AsyncIoCapabilityError("E_CAP_TIMEOUT", `HTTP request timed out after ${timeoutMs} ms`)
            : new AsyncIoCapabilityError("E_CAP_ABORTED", `HTTP request aborted: ${String(reason ?? "cancelled")}`);
      req.destroy(err);
      finishErr(err);
    };

    combinedSignal.addEventListener("abort", onAbort, { once: true });

    req.on("error", (err) => {
      if (err instanceof AsyncIoCapabilityError) {
        finishErr(err);
      } else {
        finishErr(
          new AsyncIoCapabilityError("E_CAP_ABORTED", `HTTP transport error: ${err.message}`),
        );
      }
    });

    if (bodyBuf) {
      req.write(bodyBuf);
    }
    req.end();
  });
}

// ── Pure-TS Ephemeral Loopback X.509 v3 Certificate Generator (Tests Only) ──

function derLength(n: number): Buffer {
  if (n < 128) return Buffer.from([n]);
  const bytes: number[] = [];
  let x = n;
  while (x > 0) {
    bytes.unshift(x & 0xff);
    x >>>= 8;
  }
  return Buffer.from([0x80 | bytes.length, ...bytes]);
}

function derTag(tag: number, body: Buffer): Buffer {
  return Buffer.concat([Buffer.from([tag]), derLength(body.length), body]);
}

function derSeq(...items: readonly Buffer[]): Buffer {
  return derTag(0x30, Buffer.concat(items));
}

function derSet(...items: readonly Buffer[]): Buffer {
  return derTag(0x31, Buffer.concat(items));
}

function derInt(buf: Buffer | number): Buffer {
  let b = typeof buf === "number" ? Buffer.from([buf]) : buf;
  while (b.length > 1 && b[0] === 0 && (b[1]! & 0x80) === 0) {
    b = b.subarray(1);
  }
  if (b[0]! & 0x80) {
    b = Buffer.concat([Buffer.from([0x00]), b]);
  }
  return derTag(0x02, b);
}

function derBitString(buf: Buffer): Buffer {
  return derTag(0x03, Buffer.concat([Buffer.from([0x00]), buf]));
}

function derOctetString(buf: Buffer): Buffer {
  return derTag(0x04, buf);
}

function derOid(nums: readonly number[]): Buffer {
  const out = [nums[0]! * 40 + nums[1]!];
  for (let i = 2; i < nums.length; i++) {
    let v = nums[i]!;
    const enc = [v & 0x7f];
    v >>>= 7;
    while (v > 0) {
      enc.unshift((v & 0x7f) | 0x80);
      v >>>= 7;
    }
    out.push(...enc);
  }
  return derTag(0x06, Buffer.from(out));
}

function derGenTime(date: Date): Buffer {
  const s = date.toISOString().replace(/[-:T]/g, "").slice(0, 14) + "Z";
  return derTag(0x18, Buffer.from(s, "ascii"));
}

/**
 * Generates an ephemeral in-memory ECDSA P-256 self-signed X.509 v3 certificate
 * for `localhost` / `127.0.0.1` / `::1` loopback TLS testing without touching
 * disk or calling any external CLI.
 */
export function generateEphemeralLoopbackTlsCert(): {
  readonly certPem: string;
  readonly keyPem: string;
} {
  const { publicKey, privateKey } = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
  const spkiDer = publicKey.export({ type: "spki", format: "der" });
  const keyPem = privateKey.export({ type: "pkcs8", format: "pem" }).toString();
  const algId = derSeq(derOid([1, 2, 840, 10045, 4, 3, 2])); // ecdsa-with-SHA256
  const cn = derSeq(derSet(derSeq(derOid([2, 5, 4, 3]), derTag(0x0c, Buffer.from("localhost", "utf8")))));
  const now = Date.now();
  const validity = derSeq(
    derGenTime(new Date(now - 3600_000)),
    derGenTime(new Date(now + 24 * 3600_000)),
  );
  const bcExt = derSeq(
    derOid([2, 5, 29, 19]),
    Buffer.from([0x01, 0x01, 0xff]),
    derOctetString(derSeq(Buffer.from([0x01, 0x01, 0xff]))),
  );
  const sanExt = derSeq(
    derOid([2, 5, 29, 17]),
    derOctetString(
      derSeq(
        derTag(0x82, Buffer.from("localhost", "ascii")),
        derTag(0x87, Buffer.from([127, 0, 0, 1])),
        derTag(0x87, Buffer.from([0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1])),
      ),
    ),
  );
  const exts = derTag(0xa3, derSeq(bcExt, sanExt));
  const serialBytes = randomBytes(8);
  serialBytes[0] = serialBytes[0]! & 0x7f;
  if (serialBytes[0] === 0) serialBytes[0] = 1;
  const tbs = derSeq(derTag(0xa0, derInt(2)), derInt(serialBytes), algId, cn, validity, cn, spkiDer, exts);
  const sig = cryptoSign("sha256", tbs, privateKey);
  const certDer = derSeq(tbs, algId, derBitString(sig));
  const b64Lines = certDer.toString("base64").match(/.{1,64}/g) ?? [];
  const certPem = `-----BEGIN CERTIFICATE-----\n${b64Lines.join("\n")}\n-----END CERTIFICATE-----\n`;
  return { certPem, keyPem };
}

// ── Capability-Gated DNS Resolution (node:dns/promises) ─────────────────────

export type CapDnsMode = "lookup" | "resolve4" | "resolve6";

export interface CapDnsOptions {
  readonly hostname: string;
  readonly mode?: CapDnsMode;
  readonly timeoutMs?: number;
  readonly signal?: AbortSignal;
  readonly resolverOverride?: (hostname: string, mode: CapDnsMode) => Promise<readonly string[]>;
}

export interface CapDnsResult {
  readonly hostname: string;
  readonly mode: CapDnsMode;
  readonly addresses: readonly string[];
  readonly isLoopbackTest: boolean;
  readonly secretsExposed: number;
}

function validateAllowedHostsPatterns(allowedHosts: readonly string[]): readonly string[] {
  for (const h of allowedHosts) {
    if (h.includes("*")) {
      throw new AsyncIoCapabilityError(
        "E_CAP_FORBIDDEN_HOST",
        `Wildcard host pattern "${h}" is forbidden in capability policy`,
      );
    }
  }
  return allowedHosts.map((h) => stripIpv6Brackets(h).toLowerCase());
}

export function validateDnsTarget(
  hostname: string,
  policy: NetCapabilityPolicy = { egress: "off" },
): {
  readonly normalizedHost: string;
  readonly isLoopbackTest: boolean;
} {
  if ((policy.egress ?? "off") !== "allowlisted") {
    throw new AsyncIoCapabilityError(
      "E_CAP_EGRESS_DENIED",
      `Network egress is "${policy.egress ?? "off"}" by default; refused before DNS query`,
    );
  }
  const allowedOps = policy.allowedOps ?? [];
  if (!allowedOps.includes("net.dns")) {
    throw new AsyncIoCapabilityError(
      "E_CAP_OPERATION_DENIED",
      `Missing net.dns capability grant for DNS resolution`,
    );
  }
  const normalizedAllowed = validateAllowedHostsPatterns(policy.allowedHosts ?? []);
  const rawTrimmed = hostname.trim();
  if (
    !rawTrimmed ||
    hasControlOrCrlf(rawTrimmed) ||
    /\s|[/?#@]/.test(rawTrimmed)
  ) {
    throw new AsyncIoCapabilityError(
      "E_CAP_SSRF_BLOCKED",
      `Invalid DNS hostname rejected: "${hostname}"`,
    );
  }
  if (rawTrimmed.includes("*")) {
    throw new AsyncIoCapabilityError(
      "E_CAP_FORBIDDEN_HOST",
      `Wildcard DNS hostname "${hostname}" is forbidden`,
    );
  }

  const normalizedHost = stripIpv6Brackets(rawTrimmed).toLowerCase();
  if (isForbiddenGftdHost(normalizedHost)) {
    throw new AsyncIoCapabilityError(
      "E_CAP_FORBIDDEN_HOST",
      `Host "${normalizedHost}" matches forbidden *.gftd.* scope`,
    );
  }

  const cls = classifyHostAddress(normalizedHost);
  if (isNonPublicNonLoopbackSsrf(cls.kind)) {
    throw new AsyncIoCapabilityError(
      "E_CAP_SSRF_BLOCKED",
      `SSRF guard blocked non-public DNS target (${cls.detail})`,
    );
  }

  const isLoopbackTest = cls.kind === "loopback";
  const loopbackAllowed = policy.allowLoopbackTest === true || policy.allowLoopbackHttp === true;
  if (isLoopbackTest && !loopbackAllowed) {
    throw new AsyncIoCapabilityError(
      "E_CAP_SSRF_BLOCKED",
      `Loopback DNS target "${normalizedHost}" blocked without explicit allowLoopbackTest opt-in`,
    );
  }

  if (!normalizedAllowed.includes(normalizedHost)) {
    throw new AsyncIoCapabilityError(
      "E_CAP_EGRESS_DENIED",
      `DNS target "${normalizedHost}" is not in allowedHosts`,
    );
  }

  return { normalizedHost, isLoopbackTest };
}

async function runWithAbortTimeout<T>(
  timeoutMs: number,
  signal: AbortSignal | undefined,
  label: string,
  fn: () => Promise<T>,
): Promise<T> {
  throwIfAborted(signal);
  return await new Promise<T>((resolvePromise, rejectPromise) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      signal?.removeEventListener("abort", onAbort);
      rejectPromise(
        new AsyncIoCapabilityError("E_CAP_TIMEOUT", `${label} timed out after ${timeoutMs} ms`),
      );
    }, timeoutMs);

    const onAbort = (): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try {
        throwIfAborted(signal);
      } catch (err) {
        rejectPromise(err);
        return;
      }
      rejectPromise(new AsyncIoCapabilityError("E_CAP_ABORTED", `${label} aborted`));
    };

    signal?.addEventListener("abort", onAbort, { once: true });

    void fn().then(
      (res) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        signal?.removeEventListener("abort", onAbort);
        resolvePromise(res);
      },
      (err) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        signal?.removeEventListener("abort", onAbort);
        rejectPromise(err);
      },
    );
  });
}

export async function capDnsQuery(
  policy: NetCapabilityPolicy,
  opts: CapDnsOptions,
): Promise<CapDnsResult> {
  throwIfAborted(opts.signal);
  const mode: CapDnsMode = opts.mode ?? "lookup";
  const timeoutMs = opts.timeoutMs ?? 5000;
  const target = validateDnsTarget(opts.hostname, policy);
  const loopbackAllowed = policy.allowLoopbackTest === true || policy.allowLoopbackHttp === true;

  let rawAddresses: readonly string[];
  try {
    rawAddresses = await runWithAbortTimeout(timeoutMs, opts.signal, "DNS query", async () => {
      if (opts.resolverOverride) {
        return await opts.resolverOverride(target.normalizedHost, mode);
      }
      if (mode === "lookup") {
        const res = await dnsLookup(target.normalizedHost, { all: true, verbatim: true });
        return res.map((entry) => entry.address);
      }
      if (mode === "resolve4") {
        return await dnsResolve4(target.normalizedHost);
      }
      return await dnsResolve6(target.normalizedHost);
    });
  } catch (err) {
    if (err instanceof AsyncIoCapabilityError) throw err;
    const msg = err instanceof Error ? err.message : String(err);
    throw new AsyncIoCapabilityError(
      "E_CAP_DNS_RESOLUTION_BLOCKED",
      `DNS ${mode} failed for "${target.normalizedHost}": ${msg}`,
    );
  }

  const deduped: string[] = [];
  for (const addr of rawAddresses) {
    const clean = stripIpv6Brackets(addr.trim()).toLowerCase();
    if (!clean) continue;
    const addrCls = classifyHostAddress(clean);
    if (isNonPublicNonLoopbackSsrf(addrCls.kind)) {
      throw new AsyncIoCapabilityError(
        "E_CAP_SSRF_BLOCKED",
        `DNS rebinding/SSRF blocked: "${target.normalizedHost}" resolved to ${clean} (${addrCls.detail})`,
      );
    }
    if (addrCls.kind === "loopback" && !loopbackAllowed) {
      throw new AsyncIoCapabilityError(
        "E_CAP_SSRF_BLOCKED",
        `DNS resolved "${target.normalizedHost}" to loopback address "${clean}" without allowLoopbackTest`,
      );
    }
    if (!deduped.includes(clean)) {
      deduped.push(clean);
    }
  }

  if (deduped.length === 0) {
    throw new AsyncIoCapabilityError(
      "E_CAP_DNS_RESOLUTION_BLOCKED",
      `DNS ${mode} for "${target.normalizedHost}" returned zero admissible addresses`,
    );
  }

  return {
    hostname: target.normalizedHost,
    mode,
    addresses: deduped,
    isLoopbackTest: target.isLoopbackTest,
    secretsExposed: 0,
  };
}

export async function capDnsLookup(
  policy: NetCapabilityPolicy,
  opts: Omit<CapDnsOptions, "mode">,
): Promise<CapDnsResult> {
  return await capDnsQuery(policy, { ...opts, mode: "lookup" });
}

export async function capDnsResolve4(
  policy: NetCapabilityPolicy,
  opts: Omit<CapDnsOptions, "mode">,
): Promise<CapDnsResult> {
  return await capDnsQuery(policy, { ...opts, mode: "resolve4" });
}

export async function capDnsResolve6(
  policy: NetCapabilityPolicy,
  opts: Omit<CapDnsOptions, "mode">,
): Promise<CapDnsResult> {
  return await capDnsQuery(policy, { ...opts, mode: "resolve6" });
}

// ── Capability-Gated TLS Socket Execution (node:tls) ────────────────────────

export interface CapTlsRequestOptions {
  readonly host: string;
  readonly port?: number;
  readonly servername?: string;
  readonly payload?: string | Uint8Array;
  readonly minVersion?: string;
  readonly maxVersion?: string;
  readonly ca?: string | Buffer | readonly (string | Buffer)[];
  readonly rejectUnauthorized?: boolean;
  readonly rejectUnredactedSecrets?: boolean;
  readonly timeoutMs?: number;
  readonly signal?: AbortSignal;
}

export interface CapTlsExchangeResult {
  readonly host: string;
  readonly port: number;
  readonly protocol: string;
  readonly cipherName: string;
  readonly authorized: true;
  readonly peerCertSha256: string;
  readonly responseBytes: number;
  readonly responseText: string;
  readonly responseSha256: string;
  readonly secretsExposed: number;
}

function tlsVersionRank(ver: string): number {
  if (ver === "TLSv1.3") return 13;
  if (ver === "TLSv1.2") return 12;
  if (ver === "TLSv1.1") return 11;
  if (ver === "TLSv1" || ver === "TLSv1.0") return 10;
  if (ver === "SSLv3") return 3;
  return -1;
}

export function validateTlsTarget(
  opts: Pick<CapTlsRequestOptions, "host" | "port" | "minVersion" | "maxVersion" | "rejectUnauthorized">,
  policy: NetCapabilityPolicy = { egress: "off" },
): {
  readonly normalizedHost: string;
  readonly port: number;
  readonly isLoopback: boolean;
  readonly minVersion: AllowedTlsVersion;
  readonly maxVersion: AllowedTlsVersion;
} {
  if ((policy.egress ?? "off") !== "allowlisted") {
    throw new AsyncIoCapabilityError(
      "E_CAP_EGRESS_DENIED",
      `Network egress is "${policy.egress ?? "off"}" by default; refused before TLS socket open`,
    );
  }
  const allowedOps = policy.allowedOps ?? [];
  if (!allowedOps.includes("net.tls")) {
    throw new AsyncIoCapabilityError(
      "E_CAP_OPERATION_DENIED",
      `Missing net.tls capability grant for TLS socket`,
    );
  }
  if (opts.rejectUnauthorized === false) {
    throw new AsyncIoCapabilityError(
      "E_CAP_TLS_HANDSHAKE_FAILED",
      `TLS certificate verification cannot be disabled (rejectUnauthorized=false refused)`,
    );
  }

  const port = opts.port ?? 443;
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new AsyncIoCapabilityError("E_CAP_SSRF_BLOCKED", `Invalid TLS port: ${String(opts.port)}`);
  }
  if (port === 8788) {
    throw new AsyncIoCapabilityError(
      "E_CAP_FORBIDDEN_HOST",
      "Port 8788 is strictly forbidden under standing safety policy",
    );
  }

  const normalizedAllowed = validateAllowedHostsPatterns(policy.allowedHosts ?? []);
  const rawTrimmed = opts.host.trim();
  if (!rawTrimmed || hasControlOrCrlf(rawTrimmed) || /\s|[/?#@]/.test(rawTrimmed)) {
    throw new AsyncIoCapabilityError(
      "E_CAP_SSRF_BLOCKED",
      `Invalid TLS target host rejected: "${opts.host}"`,
    );
  }
  if (rawTrimmed.includes("*")) {
    throw new AsyncIoCapabilityError(
      "E_CAP_FORBIDDEN_HOST",
      `Wildcard TLS host "${opts.host}" is forbidden`,
    );
  }

  const normalizedHost = stripIpv6Brackets(rawTrimmed).toLowerCase();
  if (isForbiddenGftdHost(normalizedHost)) {
    throw new AsyncIoCapabilityError(
      "E_CAP_FORBIDDEN_HOST",
      `Host "${normalizedHost}" matches forbidden *.gftd.* scope`,
    );
  }

  const cls = classifyHostAddress(normalizedHost);
  if (isNonPublicNonLoopbackSsrf(cls.kind)) {
    throw new AsyncIoCapabilityError(
      "E_CAP_SSRF_BLOCKED",
      `SSRF guard blocked non-public TLS target (${cls.detail})`,
    );
  }

  const isLoopback = cls.kind === "loopback";
  const loopbackAllowed = policy.allowLoopbackTest === true || policy.allowLoopbackHttp === true;
  if (isLoopback && !loopbackAllowed) {
    throw new AsyncIoCapabilityError(
      "E_CAP_SSRF_BLOCKED",
      `Loopback TLS target "${normalizedHost}" blocked without explicit allowLoopbackTest opt-in`,
    );
  }

  if (!normalizedAllowed.includes(normalizedHost)) {
    throw new AsyncIoCapabilityError(
      "E_CAP_EGRESS_DENIED",
      `TLS destination host "${normalizedHost}" is not in allowedHosts`,
    );
  }

  if (isLoopback) {
    const allowedLoopPorts = policy.allowedLoopbackPorts ?? policy.allowedPorts;
    if (allowedLoopPorts && !allowedLoopPorts.includes(port)) {
      throw new AsyncIoCapabilityError(
        "E_CAP_SSRF_BLOCKED",
        `Loopback TLS port ${port} is not explicitly allowlisted`,
      );
    }
  } else {
    const allowedExtPorts = policy.allowedPorts ?? [443];
    if (!allowedExtPorts.includes(port)) {
      throw new AsyncIoCapabilityError(
        "E_CAP_EGRESS_DENIED",
        `External TLS port ${port} is not in allowedPorts`,
      );
    }
  }

  const reqMin = opts.minVersion ?? policy.minTlsVersion ?? "TLSv1.2";
  const reqMax = opts.maxVersion ?? policy.maxTlsVersion ?? "TLSv1.3";
  const reqMinRank = tlsVersionRank(reqMin);
  const reqMaxRank = tlsVersionRank(reqMax);
  const polMinRank = policy.minTlsVersion ? tlsVersionRank(policy.minTlsVersion) : 12;
  const polMaxRank = policy.maxTlsVersion ? tlsVersionRank(policy.maxTlsVersion) : 13;

  if (
    polMinRank < 12 ||
    polMaxRank < 12 ||
    reqMinRank < 12 ||
    reqMaxRank < 12 ||
    reqMinRank > reqMaxRank ||
    reqMinRank < polMinRank ||
    reqMaxRank > polMaxRank
  ) {
    throw new AsyncIoCapabilityError(
      "E_CAP_TLS_VERSION_INSECURE",
      `TLS version bounds rejected (min=${reqMin}, max=${reqMax}); require TLSv1.2 <= min <= max <= TLSv1.3`,
    );
  }

  return {
    normalizedHost,
    port,
    isLoopback,
    minVersion: reqMin as AllowedTlsVersion,
    maxVersion: reqMax as AllowedTlsVersion,
  };
}

function classifyTlsSocketError(err: unknown): AsyncIoCapabilityError {
  if (err instanceof AsyncIoCapabilityError) return err;
  const code = (err as NodeJS.ErrnoException & { code?: string })?.code ?? "";
  const msg = err instanceof Error ? err.message : String(err);
  if (
    /ERR_SSL_.*(?:PROTOCOL_VERSION|UNSUPPORTED_PROTOCOL|WRONG_VERSION|NO_PROTOCOLS)/i.test(code) ||
    /protocol version|unsupported protocol|wrong version|no protocols available/i.test(msg)
  ) {
    return new AsyncIoCapabilityError("E_CAP_TLS_VERSION_INSECURE", `TLS version negotiation failed: ${msg}`);
  }
  return new AsyncIoCapabilityError("E_CAP_TLS_HANDSHAKE_FAILED", `TLS socket failed: ${msg}`);
}

export async function capTlsExchange(
  policy: NetCapabilityPolicy,
  opts: CapTlsRequestOptions,
): Promise<CapTlsExchangeResult> {
  throwIfAborted(opts.signal);
  const target = validateTlsTarget(opts, policy);
  const maxBytes = policy.maxBytes ?? DEFAULT_MAX_HTTP_BYTES;
  const timeoutMs = opts.timeoutMs ?? 5000;

  const payloadBuf =
    opts.payload === undefined
      ? Buffer.alloc(0)
      : typeof opts.payload === "string"
        ? Buffer.from(opts.payload, "utf8")
        : Buffer.from(opts.payload);

  if (payloadBuf.byteLength > maxBytes) {
    throw new AsyncIoCapabilityError(
      "E_CAP_BYTE_BUDGET_EXCEEDED",
      `TLS outbound payload ${payloadBuf.byteLength} exceeds maxBytes ${maxBytes}`,
    );
  }
  if (opts.rejectUnredactedSecrets !== false) {
    assertNoUnredactedSecrets(payloadBuf.toString("utf8"), "TLS request payload");
  }

  const timeoutSignal = AbortSignal.timeout(timeoutMs);
  const combinedSignal = opts.signal
    ? AbortSignal.any([opts.signal, timeoutSignal])
    : timeoutSignal;
  throwIfAborted(combinedSignal);

  const isLiteralIp =
    parseIpv4Octets(target.normalizedHost) !== null || target.normalizedHost.includes(":");

  return await new Promise<CapTlsExchangeResult>((resolvePromise, rejectPromise) => {
    let settled = false;
    const chunks: Buffer[] = [];
    let totalBytes = 0;

    const finishErr = (err: unknown): void => {
      if (settled) return;
      settled = true;
      combinedSignal.removeEventListener("abort", onAbort);
      rejectPromise(err);
    };

    const finishOk = (val: CapTlsExchangeResult): void => {
      if (settled) return;
      settled = true;
      combinedSignal.removeEventListener("abort", onAbort);
      resolvePromise(val);
    };

    const sock = tls.connect(
      {
        host: target.normalizedHost,
        port: target.port,
        servername: opts.servername ?? (isLiteralIp ? undefined : target.normalizedHost),
        minVersion: target.minVersion as SecureVersion,
        maxVersion: target.maxVersion as SecureVersion,
        ca: opts.ca as string | Buffer | Array<string | Buffer> | undefined,
        rejectUnauthorized: true,
      },
      () => {
        try {
          if (!sock.authorized) {
            const reason = String(sock.authorizationError ?? "certificate not authorized");
            const err = new AsyncIoCapabilityError(
              "E_CAP_TLS_HANDSHAKE_FAILED",
              `TLS peer certificate rejected: ${reason}`,
            );
            sock.destroy(err);
            finishErr(err);
            return;
          }

          if (sock.remoteAddress) {
            const peerCls = classifyHostAddress(sock.remoteAddress);
            if (isNonPublicNonLoopbackSsrf(peerCls.kind) || (peerCls.kind === "loopback" && !target.isLoopback)) {
              const err = new AsyncIoCapabilityError(
                "E_CAP_SSRF_BLOCKED",
                `SSRF guard blocked resolved TLS peer address ${sock.remoteAddress} (${peerCls.detail})`,
              );
              sock.destroy(err);
              finishErr(err);
              return;
            }
          }

          const proto = sock.getProtocol() ?? "";
          const rank = tlsVersionRank(proto);
          const minRank = tlsVersionRank(target.minVersion);
          const maxRank = tlsVersionRank(target.maxVersion);
          if (rank < 12 || rank < minRank || rank > maxRank) {
            const err = new AsyncIoCapabilityError(
              "E_CAP_TLS_VERSION_INSECURE",
              `Negotiated TLS protocol "${proto}" violates bounds [${target.minVersion}, ${target.maxVersion}]`,
            );
            sock.destroy(err);
            finishErr(err);
            return;
          }

          if (payloadBuf.byteLength > 0) {
            sock.write(payloadBuf);
          }
          sock.end();
        } catch (err) {
          sock.destroy();
          finishErr(classifyTlsSocketError(err));
        }
      },
    );

    const onAbort = (): void => {
      const reason = combinedSignal.reason;
      const err =
        reason instanceof AsyncIoCapabilityError
          ? reason
          : reason instanceof Error && reason.name === "TimeoutError"
            ? new AsyncIoCapabilityError("E_CAP_TIMEOUT", `TLS exchange timed out after ${timeoutMs} ms`)
            : new AsyncIoCapabilityError("E_CAP_ABORTED", `TLS exchange aborted: ${String(reason ?? "cancelled")}`);
      sock.destroy(err);
      finishErr(err);
    };

    combinedSignal.addEventListener("abort", onAbort, { once: true });

    sock.on("data", (chunk: Buffer) => {
      totalBytes += chunk.byteLength;
      if (totalBytes > maxBytes) {
        const err = new AsyncIoCapabilityError(
          "E_CAP_BYTE_BUDGET_EXCEEDED",
          `TLS response exceeded maxBytes ${maxBytes}`,
        );
        sock.destroy(err);
        finishErr(err);
        return;
      }
      chunks.push(chunk);
    });

    sock.on("end", () => {
      try {
        const full = Buffer.concat(chunks);
        const responseText = full.toString("utf8");
        if (opts.rejectUnredactedSecrets !== false) {
          assertNoUnredactedSecrets(responseText, "TLS response payload");
        }
        const peerCert = sock.getPeerCertificate(false);
        const peerCertSha256 =
          peerCert && peerCert.raw ? sha256Hex(peerCert.raw) : "0".repeat(64);
        const cipherInfo = sock.getCipher();
        finishOk({
          host: target.normalizedHost,
          port: target.port,
          protocol: sock.getProtocol() ?? target.minVersion,
          cipherName: cipherInfo?.name ?? "unknown",
          authorized: true,
          peerCertSha256,
          responseBytes: full.byteLength,
          responseText,
          responseSha256: sha256Hex(full),
          secretsExposed: 0,
        });
      } catch (err) {
        finishErr(err);
      }
    });

    sock.on("error", (err) => {
      finishErr(classifyTlsSocketError(err));
    });
  });
}

// ── Structured-Concurrency Nursery Executor ─────────────────────────────────

export async function runAsyncIoNursery(options: {
  readonly nurseryId: string;
  readonly deadlineMs: number;
  readonly failFast?: boolean;
  readonly tasks: readonly NurseryTaskSpec[];
}): Promise<NurseryReceipt> {
  const failFast = options.failFast !== false;
  const controller = new AbortController();
  let timedOut = false;
  let cancelledByFailure = false;

  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort(
      new AsyncIoCapabilityError(
        "E_CAP_TIMEOUT",
        `Nursery "${options.nurseryId}" exceeded deadline ${options.deadlineMs} ms`,
      ),
    );
  }, options.deadlineMs);

  try {
    const outcomes = await Promise.all(
      options.tasks.map(async (task): Promise<NurseryTaskOutcome> => {
        try {
          if (controller.signal.aborted) {
            throw controller.signal.reason;
          }
          const res = await task.run({ taskId: task.id, signal: controller.signal });
          return {
            id: task.id,
            status: "fulfilled",
            code: "OK",
            resultSha256: sha256Hex(canonicalJson(res)),
          };
        } catch (err) {
          const code =
            err instanceof AsyncIoCapabilityError
              ? err.code
              : err instanceof Error && err.name === "TimeoutError"
                ? "E_CAP_TIMEOUT"
                : err instanceof Error && err.name === "AbortError"
                  ? "E_CAP_ABORTED"
                  : "E_TASK_FAILED";

          const isTimeout = timedOut || code === "E_CAP_TIMEOUT";
          const isAbort = !isTimeout && (controller.signal.aborted || code === "E_CAP_ABORTED");

          if (failFast && !controller.signal.aborted) {
            cancelledByFailure = true;
            controller.abort(
              new AsyncIoCapabilityError(
                "E_CAP_ABORTED",
                `Sibling task "${task.id}" failed (${code})`,
              ),
            );
          }

          return {
            id: task.id,
            status: isTimeout ? "timed-out" : isAbort ? "aborted" : "rejected",
            code,
            resultSha256: sha256Hex(`${task.id}:${code}`),
          };
        }
      }),
    );

    const fulfilledCount = outcomes.filter((o) => o.status === "fulfilled").length;
    const abortedCount = outcomes.filter((o) => o.status === "aborted").length;
    const timedOutCount = outcomes.filter((o) => o.status === "timed-out").length;
    const rejectedCount = outcomes.filter((o) => o.status === "rejected").length;
    const ok = fulfilledCount === outcomes.length && !timedOut && !cancelledByFailure;

    const body: NurseryReceiptBody = {
      schema: KOTOBA_ASYNC_IO_RECEIPT_SCHEMA,
      nurseryId: options.nurseryId,
      ok,
      cancelledByFailure,
      timedOut,
      deadlineMs: options.deadlineMs,
      taskCount: outcomes.length,
      fulfilledCount,
      abortedCount,
      timedOutCount,
      rejectedCount,
      secretsExposed: 0,
      tasks: outcomes,
    };

    return sealReceiptBody(body);
  } finally {
    clearTimeout(timer);
  }
}

// ── Live Self-Test Suite (Real Temp FS + Ephemeral Loopback HTTP Server) ────

function sleepWithSignal(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolvePromise, rejectPromise) => {
    if (signal.aborted) {
      rejectPromise(signal.reason);
      return;
    }
    const t = setTimeout(() => {
      signal.removeEventListener("abort", onAbort);
      resolvePromise();
    }, ms);
    const onAbort = (): void => {
      clearTimeout(t);
      rejectPromise(signal.reason);
    };
    signal.addEventListener("abort", onAbort, { once: true });
  });
}

async function expectCapabilityRefusal(
  expectedCodes: readonly AsyncIoRefusalCode[],
  fn: () => Promise<unknown>,
): Promise<{ readonly matched: boolean; readonly code: string }> {
  try {
    await fn();
    return { matched: false, code: "UNEXPECTED_ALLOW" };
  } catch (err) {
    if (err instanceof AsyncIoCapabilityError && expectedCodes.includes(err.code)) {
      return { matched: true, code: err.code };
    }
    return {
      matched: false,
      code: err instanceof AsyncIoCapabilityError ? err.code : "UNEXPECTED_ERROR",
    };
  }
}

export async function runAsyncIoSelfTest(): Promise<AsyncIoSelfTestReceipt> {
  const checks: SelfTestCheckRow[] = [];
  const sandboxRoot = await mkdtemp(join(tmpdir(), "kotoba-async-io-sandbox-"));
  const outsideRoot = await mkdtemp(join(tmpdir(), "kotoba-async-io-outside-"));
  let serverHits = 0;
  let tlsServerHits = 0;
  const { certPem: tlsCertPem, keyPem: tlsKeyPem } = generateEphemeralLoopbackTlsCert();

  const server = http.createServer((req, res) => {
    serverHits++;
    if (req.url === "/echo-header") {
      const payload = JSON.stringify({
        ok: true,
        path: req.url,
        accept: req.headers["accept"] ?? "",
      });
      res.writeHead(200, {
        "content-type": "application/json",
        "set-cookie": "sess=self-test-cookie",
        "x-kotoba-mode": "loopback-verified",
      });
      res.end(payload);
      return;
    }
    res.writeHead(404, { "content-type": "text/plain" });
    res.end("not-found");
  });

  const rawTlsSockets = new Set<import("node:net").Socket>();
  const tlsServer = tls.createServer(
    { allowHalfOpen: true, key: tlsKeyPem, cert: tlsCertPem, minVersion: "TLSv1.2" },
    (sock) => {
      tlsServerHits++;
      sock.on("error", () => {});
      let reqBuf = "";
      let slowTimer: ReturnType<typeof setTimeout> | undefined;
      sock.on("close", () => {
        if (slowTimer) clearTimeout(slowTimer);
      });
      sock.on("data", (chunk: Buffer) => {
        reqBuf += chunk.toString("utf8");
      });
      sock.on("end", () => {
        if (reqBuf.startsWith("SLOW:")) {
          slowTimer = setTimeout(() => {
            if (!sock.destroyed) sock.end("SLOW_DONE");
          }, 2500);
          return;
        }
        if (reqBuf.startsWith("BIG:")) {
          sock.end("X".repeat(8192));
          return;
        }
        if (reqBuf.startsWith("LEAK_SECRET:")) {
          sock.end("Authorization: Bearer eyJhbGciOiJFZERTQSJ9.eyJzdWIiOiJ0ZXN0In0.sig12345\n");
          return;
        }
        sock.end(`TLS_ECHO:${reqBuf}`);
      });
    },
  );
  tlsServer.on("connection", (raw) => {
    rawTlsSockets.add(raw);
    raw.on("close", () => rawTlsSockets.delete(raw));
  });
  tlsServer.on("tlsClientError", () => {});

  const tls12OnlyServer = tls.createServer(
    { key: tlsKeyPem, cert: tlsCertPem, minVersion: "TLSv1.2", maxVersion: "TLSv1.2" },
    (sock) => {
      sock.on("error", () => {});
      sock.end("TLS12_ONLY");
    },
  );
  tls12OnlyServer.on("connection", (raw) => {
    rawTlsSockets.add(raw);
    raw.on("close", () => rawTlsSockets.delete(raw));
  });
  tls12OnlyServer.on("tlsClientError", () => {});

  try {
    await new Promise<void>((resolveListen, rejectListen) => {
      server.once("error", rejectListen);
      server.listen(0, "127.0.0.1", () => resolveListen());
    });
    await new Promise<void>((resolveListen, rejectListen) => {
      tlsServer.once("error", rejectListen);
      tlsServer.listen(0, "127.0.0.1", () => resolveListen());
    });
    await new Promise<void>((resolveListen, rejectListen) => {
      tls12OnlyServer.once("error", rejectListen);
      tls12OnlyServer.listen(0, "127.0.0.1", () => resolveListen());
    });
    const addr = server.address();
    const tlsAddr = tlsServer.address();
    const tls12Addr = tls12OnlyServer.address();
    if (
      !addr ||
      typeof addr === "string" ||
      !tlsAddr ||
      typeof tlsAddr === "string" ||
      !tls12Addr ||
      typeof tls12Addr === "string"
    ) {
      throw new Error("Expected ephemeral IPv4 loopback socket addresses");
    }
    const port = addr.port;
    const tlsPort = tlsAddr.port;
    const tls12Port = tls12Addr.port;
    const baseUrl = `http://127.0.0.1:${port}/echo-header`;

    const fsPolicy: FsCapabilityPolicy = {
      fsRoot: sandboxRoot,
      allowedOps: ["fs.read", "fs.write", "fs.stat"],
      maxBytes: 65536,
    };

    // 1. Pos: real async FS write -> stat -> read
    const samplePayload = "kotoba-async-io-live-check-v1\n";
    const wr = await capFsWriteFile(fsPolicy, "work/sample.txt", samplePayload);
    const st = await capFsStat(fsPolicy, "work/sample.txt");
    const rd = await capFsReadFile(fsPolicy, "work/sample.txt");
    checks.push({
      id: "async-io.pos.fs-write-stat-read",
      kind: "fs",
      polarity: "positive",
      ok:
        wr.bytesWritten === st.size &&
        rd.text === samplePayload &&
        wr.sha256 === rd.sha256 &&
        isValidSha256Hex(rd.sha256),
      code: "OK",
      detailSha256: rd.sha256,
    });

    // 2. Pos: real loopback HTTP + ADR-0093 header redaction (request & response)
    const loopPolicy: NetCapabilityPolicy = {
      egress: "allowlisted",
      allowLoopbackHttp: true,
      allowedHosts: ["127.0.0.1"],
      allowedLoopbackPorts: [port],
      allowedOps: ["net.http"],
      maxBytes: 65536,
    };
    const httpRes = await capHttpRequest(loopPolicy, {
      url: baseUrl,
      method: "GET",
      headers: {
        Authorization: "Bearer self-test-tok",
        "X-Api-Key": "key-self-test",
        Accept: "application/json",
      },
      timeoutMs: 3000,
    });
    const redactionClean =
      httpRes.status === 200 &&
      httpRes.secretsExposed === 0 &&
      httpRes.redactedRequestHeaders["Authorization"] === ADR_0093_REDACTED_PLACEHOLDER &&
      httpRes.redactedRequestHeaders["X-Api-Key"] === ADR_0093_REDACTED_PLACEHOLDER &&
      httpRes.redactedRequestHeaders["Accept"] === "application/json" &&
      httpRes.redactedResponseHeaders["set-cookie"] === ADR_0093_REDACTED_PLACEHOLDER;
    checks.push({
      id: "async-io.pos.loopback-http-and-header-redaction",
      kind: "net",
      polarity: "positive",
      ok: redactionClean && isValidSha256Hex(httpRes.bodySha256),
      code: "OK",
      detailSha256: httpRes.bodySha256,
    });

    // 3. Pos: structured-concurrency nursery concurrent FS + HTTP tasks
    const nurseryOk = await runAsyncIoNursery({
      nurseryId: "self-test-concurrent",
      deadlineMs: 3000,
      tasks: [
        {
          id: "t-fs",
          run: async ({ signal }) => {
            const w = await capFsWriteFile(fsPolicy, "work/nursery.txt", "nursery-ok", { signal });
            const r = await capFsReadFile(fsPolicy, "work/nursery.txt", { signal });
            return { sha256: r.sha256, bytes: w.bytesWritten };
          },
        },
        {
          id: "t-http",
          run: async ({ signal }) => {
            const res = await capHttpRequest(loopPolicy, { url: baseUrl, signal, timeoutMs: 2000 });
            return { status: res.status, bodySha256: res.bodySha256 };
          },
        },
      ],
    });
    checks.push({
      id: "async-io.pos.structured-nursery-concurrent",
      kind: "nursery",
      polarity: "positive",
      ok:
        nurseryOk.ok &&
        nurseryOk.fulfilledCount === 2 &&
        nurseryOk.secretsExposed === 0 &&
        isValidCidV1(nurseryOk.digest.dagCborCid),
      code: "OK",
      detailSha256: nurseryOk.digest.dagCborSha256,
    });

    // 4. Neg: egress off by default fails BEFORE opening any socket (hits must not increase!)
    const hitsBeforeOff = serverHits;
    const egressOffRes = await expectCapabilityRefusal(["E_CAP_EGRESS_DENIED"], async () => {
      await capHttpRequest({ egress: "off" }, { url: baseUrl });
    });
    checks.push({
      id: "async-io.neg.egress-off-default-no-socket",
      kind: "net",
      polarity: "negative",
      ok: egressOffRes.matched && serverHits === hitsBeforeOff,
      code: egressOffRes.code,
      detailSha256: sha256Hex(egressOffRes.code),
    });

    // 5. Neg: SSRF metadata IP 169.254.169.254
    const allowAllPublicLook: NetCapabilityPolicy = {
      egress: "allowlisted",
      allowLoopbackHttp: false,
      allowedHosts: ["169.254.169.254", "10.0.0.1", "192.168.1.1", "172.16.0.1", "fc00::1"],
      allowedOps: ["net.https", "net.http"],
    };
    const metaRes = await expectCapabilityRefusal(["E_CAP_SSRF_BLOCKED"], async () => {
      await capHttpRequest(allowAllPublicLook, { url: "https://169.254.169.254/latest/meta-data/" });
    });
    checks.push({
      id: "async-io.neg.ssrf-metadata-169-254",
      kind: "net",
      polarity: "negative",
      ok: metaRes.matched,
      code: metaRes.code,
      detailSha256: sha256Hex(metaRes.code),
    });

    // 6. Neg: RFC1918 & IPv6 ULA SSRF blocked
    const rfcRes = await expectCapabilityRefusal(["E_CAP_SSRF_BLOCKED"], async () => {
      await capHttpRequest(allowAllPublicLook, { url: "https://10.0.0.1/secret" });
    });
    const ulaRes = await expectCapabilityRefusal(["E_CAP_SSRF_BLOCKED"], async () => {
      await capHttpRequest(allowAllPublicLook, { url: "https://[fc00::1]/secret" });
    });
    checks.push({
      id: "async-io.neg.ssrf-rfc1918-and-ipv6-ula",
      kind: "net",
      polarity: "negative",
      ok: rfcRes.matched && ulaRes.matched,
      code: rfcRes.code,
      detailSha256: sha256Hex(`${rfcRes.code}:${ulaRes.code}`),
    });

    // 7. Neg: file://, ftp://, and non-allowlisted loopback blocked
    const fileRes = await expectCapabilityRefusal(["E_CAP_SSRF_BLOCKED"], async () => {
      await capHttpRequest(loopPolicy, { url: "file:///etc/passwd" });
    });
    const ftpRes = await expectCapabilityRefusal(["E_CAP_SSRF_BLOCKED"], async () => {
      await capHttpRequest(loopPolicy, { url: "ftp://127.0.0.1/pub" });
    });
    const lbUnlisted = await expectCapabilityRefusal(["E_CAP_SSRF_BLOCKED"], async () => {
      await capHttpRequest(
        {
          egress: "allowlisted",
          allowLoopbackHttp: false,
          allowedHosts: ["127.0.0.1"],
          allowedOps: ["net.http"],
        },
        { url: baseUrl },
      );
    });
    checks.push({
      id: "async-io.neg.scheme-and-unallowed-loopback",
      kind: "net",
      polarity: "negative",
      ok: fileRes.matched && ftpRes.matched && lbUnlisted.matched,
      code: fileRes.code,
      detailSha256: sha256Hex(`${fileRes.code}:${ftpRes.code}:${lbUnlisted.code}`),
    });

    // 8. Neg: *.gftd.* host and port 8788 forbidden
    const gftdRes = await expectCapabilityRefusal(["E_CAP_FORBIDDEN_HOST"], async () => {
      await capHttpRequest(
        { egress: "allowlisted", allowedHosts: ["api.gftd.org"], allowedOps: ["net.https"] },
        { url: "https://api.gftd.org/v1" },
      );
    });
    const p8788Res = await expectCapabilityRefusal(["E_CAP_FORBIDDEN_HOST"], async () => {
      await capHttpRequest(
        {
          egress: "allowlisted",
          allowLoopbackHttp: true,
          allowedHosts: ["127.0.0.1"],
          allowedLoopbackPorts: [8788],
          allowedOps: ["net.http"],
        },
        { url: "http://127.0.0.1:8788/osdk" },
      );
    });
    checks.push({
      id: "async-io.neg.forbidden-gftd-and-port-8788",
      kind: "net",
      polarity: "negative",
      ok: gftdRes.matched && p8788Res.matched,
      code: gftdRes.code,
      detailSha256: sha256Hex(`${gftdRes.code}:${p8788Res.code}`),
    });

    // 9. Neg: FS ../ traversal blocked
    const travRes = await expectCapabilityRefusal(["E_CAP_PATH_ESCAPE"], async () => {
      await capFsReadFile(fsPolicy, "../outside.txt");
    });
    checks.push({
      id: "async-io.neg.fs-dotdot-traversal",
      kind: "fs",
      polarity: "negative",
      ok: travRes.matched,
      code: travRes.code,
      detailSha256: sha256Hex(travRes.code),
    });

    // 10. Neg: real symlink escape blocked via canonical realpath
    const outsideSecret = join(outsideRoot, "secret.txt");
    await writeFile(outsideSecret, "do-not-read", "utf8");
    const linkInside = join(sandboxRoot, "work", "escape-link.txt");
    await symlink(outsideSecret, linkInside);
    const symRes = await expectCapabilityRefusal(["E_CAP_PATH_ESCAPE"], async () => {
      await capFsReadFile(fsPolicy, "work/escape-link.txt");
    });
    checks.push({
      id: "async-io.neg.fs-symlink-escape",
      kind: "fs",
      polarity: "negative",
      ok: symRes.matched,
      code: symRes.code,
      detailSha256: sha256Hex(symRes.code),
    });

    // 11. Neg: structured nursery fail-fast cancels active sibling task
    let siblingAborted = false;
    const failNursery = await runAsyncIoNursery({
      nurseryId: "self-test-fail-fast",
      deadlineMs: 3000,
      failFast: true,
      tasks: [
        {
          id: "t-failing",
          run: async () => {
            throw new AsyncIoCapabilityError("E_CAP_EGRESS_DENIED", "intentional fail-fast");
          },
        },
        {
          id: "t-sibling",
          run: async ({ signal }) => {
            try {
              await sleepWithSignal(2500, signal);
              return { completed: true };
            } catch (err) {
              siblingAborted = true;
              throw err;
            }
          },
        },
      ],
    });
    checks.push({
      id: "async-io.neg.nursery-fail-fast-cancels-sibling",
      kind: "nursery",
      polarity: "negative",
      ok:
        failNursery.ok === false &&
        failNursery.cancelledByFailure === true &&
        failNursery.abortedCount === 1 &&
        siblingAborted === true,
      code: "E_CAP_ABORTED",
      detailSha256: failNursery.digest.dagCborSha256,
    });

    // 12. Pos: capability-gated real DNS lookup on explicit loopback test opt-in
    const dnsLoopPolicy: NetCapabilityPolicy = {
      egress: "allowlisted",
      allowLoopbackTest: true,
      allowedHosts: ["localhost"],
      allowedOps: ["net.dns"],
    };
    const dnsRes = await capDnsLookup(dnsLoopPolicy, { hostname: "localhost", timeoutMs: 3000 });
    const dnsAddressesValid =
      dnsRes.addresses.length > 0 &&
      dnsRes.addresses.every((a) => classifyHostAddress(a).kind === "loopback");
    checks.push({
      id: "async-io.pos.dns-loopback-lookup",
      kind: "dns",
      polarity: "positive",
      ok: dnsRes.isLoopbackTest && dnsRes.secretsExposed === 0 && dnsAddressesValid,
      code: "OK",
      detailSha256: sha256Hex("dns:localhost:loopback"),
    });

    // 13. Pos: capability-gated real ephemeral loopback TLS exchange (>= TLSv1.2)
    const tlsLoopPolicy: NetCapabilityPolicy = {
      egress: "allowlisted",
      allowLoopbackTest: true,
      allowedHosts: ["127.0.0.1"],
      allowedLoopbackPorts: [tlsPort],
      allowedOps: ["net.tls"],
      minTlsVersion: "TLSv1.2",
      maxBytes: 4096,
    };
    const tlsOkRes = await capTlsExchange(tlsLoopPolicy, {
      host: "127.0.0.1",
      port: tlsPort,
      ca: tlsCertPem,
      minVersion: "TLSv1.2",
      payload: "PING:kotoba-wave7-tls",
      timeoutMs: 3000,
    });
    const tlsOkValid =
      tlsOkRes.authorized === true &&
      (tlsOkRes.protocol === "TLSv1.2" || tlsOkRes.protocol === "TLSv1.3") &&
      tlsOkRes.responseText === "TLS_ECHO:PING:kotoba-wave7-tls" &&
      tlsOkRes.secretsExposed === 0 &&
      isValidSha256Hex(tlsOkRes.peerCertSha256);
    checks.push({
      id: "async-io.pos.tls-loopback-exchange",
      kind: "tls",
      polarity: "positive",
      ok: tlsOkValid,
      code: "OK",
      detailSha256: tlsOkRes.responseSha256,
    });

    // 14. Neg: DNS egress-off default denied before lookup
    const dnsOffRes = await expectCapabilityRefusal(["E_CAP_EGRESS_DENIED"], async () => {
      await capDnsLookup({ egress: "off" }, { hostname: "localhost" });
    });
    checks.push({
      id: "async-io.neg.dns-egress-off-denied",
      kind: "dns",
      polarity: "negative",
      ok: dnsOffRes.matched,
      code: dnsOffRes.code,
      detailSha256: sha256Hex(dnsOffRes.code),
    });

    // 15. Neg: DNS disallowed host denied
    const dnsDisallowedRes = await expectCapabilityRefusal(["E_CAP_EGRESS_DENIED"], async () => {
      await capDnsLookup(
        { egress: "allowlisted", allowedHosts: ["registry.kotoba-lang.org"], allowedOps: ["net.dns"] },
        { hostname: "unlisted.example.org" },
      );
    });
    checks.push({
      id: "async-io.neg.dns-disallowed-host",
      kind: "dns",
      polarity: "negative",
      ok: dnsDisallowedRes.matched,
      code: dnsDisallowedRes.code,
      detailSha256: sha256Hex(dnsDisallowedRes.code),
    });

    // 16. Neg: DNS literal SSRF IP + post-resolution DNS rebinding SSRF blocked
    const dnsSsrfLit = await expectCapabilityRefusal(["E_CAP_SSRF_BLOCKED"], async () => {
      await capDnsLookup(
        { egress: "allowlisted", allowedHosts: ["169.254.169.254"], allowedOps: ["net.dns"] },
        { hostname: "169.254.169.254" },
      );
    });
    const dnsRebind = await expectCapabilityRefusal(["E_CAP_SSRF_BLOCKED"], async () => {
      await capDnsResolve4(
        { egress: "allowlisted", allowedHosts: ["registry.kotoba-lang.org"], allowedOps: ["net.dns"] },
        {
          hostname: "registry.kotoba-lang.org",
          resolverOverride: async () => ["10.0.0.1", "169.254.169.254"],
        },
      );
    });
    checks.push({
      id: "async-io.neg.dns-ssrf-ip-and-rebind",
      kind: "dns",
      polarity: "negative",
      ok: dnsSsrfLit.matched && dnsRebind.matched,
      code: dnsSsrfLit.code,
      detailSha256: sha256Hex(`${dnsSsrfLit.code}:${dnsRebind.code}`),
    });

    // 17. Neg: DNS loopback blocked without explicit opt-in flag
    const dnsLbDenied = await expectCapabilityRefusal(["E_CAP_SSRF_BLOCKED"], async () => {
      await capDnsLookup(
        { egress: "allowlisted", allowLoopbackTest: false, allowedHosts: ["localhost"], allowedOps: ["net.dns"] },
        { hostname: "localhost" },
      );
    });
    checks.push({
      id: "async-io.neg.dns-loopback-without-flag",
      kind: "dns",
      polarity: "negative",
      ok: dnsLbDenied.matched,
      code: dnsLbDenied.code,
      detailSha256: sha256Hex(dnsLbDenied.code),
    });

    // 18. Neg: TLS egress-off denied BEFORE socket open (tlsServerHits must stay unchanged!)
    const tlsHitsBeforeOff = tlsServerHits;
    const tlsOffRes = await expectCapabilityRefusal(["E_CAP_EGRESS_DENIED"], async () => {
      await capTlsExchange({ egress: "off" }, { host: "127.0.0.1", port: tlsPort, ca: tlsCertPem });
    });
    checks.push({
      id: "async-io.neg.tls-egress-off-no-socket",
      kind: "tls",
      polarity: "negative",
      ok: tlsOffRes.matched && tlsServerHits === tlsHitsBeforeOff,
      code: tlsOffRes.code,
      detailSha256: sha256Hex(tlsOffRes.code),
    });

    // 19. Neg: TLS disallowed host/port + *.gftd.* + port 8788
    const tlsDisallowedHost = await expectCapabilityRefusal(["E_CAP_EGRESS_DENIED"], async () => {
      await capTlsExchange(
        { egress: "allowlisted", allowedHosts: ["registry.kotoba-lang.org"], allowedOps: ["net.tls"] },
        { host: "other.example.com", port: 443 },
      );
    });
    const tlsDisallowedPort = await expectCapabilityRefusal(["E_CAP_SSRF_BLOCKED"], async () => {
      await capTlsExchange(tlsLoopPolicy, { host: "127.0.0.1", port: tls12Port, ca: tlsCertPem });
    });
    const tlsGftd = await expectCapabilityRefusal(["E_CAP_FORBIDDEN_HOST"], async () => {
      await capTlsExchange(
        { egress: "allowlisted", allowedHosts: ["api.gftd.org"], allowedOps: ["net.tls"] },
        { host: "api.gftd.org", port: 443 },
      );
    });
    const tls8788 = await expectCapabilityRefusal(["E_CAP_FORBIDDEN_HOST"], async () => {
      await capTlsExchange(
        { ...tlsLoopPolicy, allowedLoopbackPorts: [8788] },
        { host: "127.0.0.1", port: 8788, ca: tlsCertPem },
      );
    });
    checks.push({
      id: "async-io.neg.tls-disallowed-host-and-port",
      kind: "tls",
      polarity: "negative",
      ok: tlsDisallowedHost.matched && tlsDisallowedPort.matched && tlsGftd.matched && tls8788.matched,
      code: tlsDisallowedHost.code,
      detailSha256: sha256Hex(
        `${tlsDisallowedHost.code}:${tlsDisallowedPort.code}:${tlsGftd.code}:${tls8788.code}`,
      ),
    });

    // 20. Neg: TLS SSRF blocks metadata, RFC1918, CGNAT 100.64/10, ULA fc00::/7, link-local fe80::/10
    const tlsSsrfPolicy: NetCapabilityPolicy = {
      egress: "allowlisted",
      allowedHosts: ["169.254.169.254", "10.0.0.1", "100.64.0.1", "fc00::1", "fe80::1"],
      allowedOps: ["net.tls"],
      allowedPorts: [443],
    };
    const tlsSsrfTargets = ["169.254.169.254", "10.0.0.1", "100.64.0.1", "fc00::1", "fe80::1"];
    let allTlsSsrfBlocked = true;
    for (const badHost of tlsSsrfTargets) {
      const r = await expectCapabilityRefusal(["E_CAP_SSRF_BLOCKED"], async () => {
        await capTlsExchange(tlsSsrfPolicy, { host: badHost, port: 443 });
      });
      if (!r.matched) allTlsSsrfBlocked = false;
    }
    checks.push({
      id: "async-io.neg.tls-ssrf-private-and-metadata",
      kind: "tls",
      polarity: "negative",
      ok: allTlsSsrfBlocked,
      code: "E_CAP_SSRF_BLOCKED",
      detailSha256: sha256Hex("tls-ssrf-matrix"),
    });

    // 21. Neg: TLS version mismatch (pre-socket TLSv1.1 + live TLSv1.3 client vs TLSv1.2-only server)
    const tlsPreMin11 = await expectCapabilityRefusal(["E_CAP_TLS_VERSION_INSECURE"], async () => {
      await capTlsExchange(tlsLoopPolicy, {
        host: "127.0.0.1",
        port: tlsPort,
        minVersion: "TLSv1.1",
        ca: tlsCertPem,
      });
    });
    const tlsWireMismatch = await expectCapabilityRefusal(["E_CAP_TLS_VERSION_INSECURE"], async () => {
      await capTlsExchange(
        { ...tlsLoopPolicy, allowedLoopbackPorts: [tls12Port], minTlsVersion: "TLSv1.3" },
        { host: "127.0.0.1", port: tls12Port, minVersion: "TLSv1.3", ca: tlsCertPem, timeoutMs: 3000 },
      );
    });
    checks.push({
      id: "async-io.neg.tls-version-mismatch-and-min12",
      kind: "tls",
      polarity: "negative",
      ok: tlsPreMin11.matched && tlsWireMismatch.matched,
      code: tlsPreMin11.code,
      detailSha256: sha256Hex(`${tlsPreMin11.code}:${tlsWireMismatch.code}`),
    });

    // 22. Neg: TLS untrusted cert and rejectUnauthorized=false refused
    const tlsNoDisable = await expectCapabilityRefusal(["E_CAP_TLS_HANDSHAKE_FAILED"], async () => {
      await capTlsExchange(tlsLoopPolicy, {
        host: "127.0.0.1",
        port: tlsPort,
        rejectUnauthorized: false,
      });
    });
    const tlsUntrustedCa = await expectCapabilityRefusal(["E_CAP_TLS_HANDSHAKE_FAILED"], async () => {
      await capTlsExchange(tlsLoopPolicy, {
        host: "127.0.0.1",
        port: tlsPort,
        payload: "PING:untrusted",
        timeoutMs: 3000,
      });
    });
    checks.push({
      id: "async-io.neg.tls-untrusted-cert-and-no-disable",
      kind: "tls",
      polarity: "negative",
      ok: tlsNoDisable.matched && tlsUntrustedCa.matched,
      code: tlsNoDisable.code,
      detailSha256: sha256Hex(`${tlsNoDisable.code}:${tlsUntrustedCa.code}`),
    });

    // 23. Neg: TLS timeout & AbortController cancellation
    const tlsTimeout = await expectCapabilityRefusal(["E_CAP_TIMEOUT"], async () => {
      await capTlsExchange(tlsLoopPolicy, {
        host: "127.0.0.1",
        port: tlsPort,
        ca: tlsCertPem,
        payload: "SLOW:",
        timeoutMs: 60,
      });
    });
    const abortCtrl = new AbortController();
    setTimeout(() => abortCtrl.abort("cancelled-by-test"), 30);
    const tlsAbort = await expectCapabilityRefusal(["E_CAP_ABORTED"], async () => {
      await capTlsExchange(tlsLoopPolicy, {
        host: "127.0.0.1",
        port: tlsPort,
        ca: tlsCertPem,
        payload: "SLOW:",
        timeoutMs: 3000,
        signal: abortCtrl.signal,
      });
    });
    checks.push({
      id: "async-io.neg.tls-timeout-and-abort",
      kind: "tls",
      polarity: "negative",
      ok: tlsTimeout.matched && tlsAbort.matched,
      code: tlsTimeout.code,
      detailSha256: sha256Hex(`${tlsTimeout.code}:${tlsAbort.code}`),
    });

    // 24. Neg: TLS oversized outbound and oversized inbound payloads blocked
    const tlsBigOut = await expectCapabilityRefusal(["E_CAP_BYTE_BUDGET_EXCEEDED"], async () => {
      await capTlsExchange(tlsLoopPolicy, {
        host: "127.0.0.1",
        port: tlsPort,
        ca: tlsCertPem,
        payload: "A".repeat(4097),
      });
    });
    const tlsBigIn = await expectCapabilityRefusal(["E_CAP_BYTE_BUDGET_EXCEEDED"], async () => {
      await capTlsExchange(tlsLoopPolicy, {
        host: "127.0.0.1",
        port: tlsPort,
        ca: tlsCertPem,
        payload: "BIG:",
        timeoutMs: 3000,
      });
    });
    checks.push({
      id: "async-io.neg.tls-oversized-payload",
      kind: "tls",
      polarity: "negative",
      ok: tlsBigOut.matched && tlsBigIn.matched,
      code: tlsBigOut.code,
      detailSha256: sha256Hex(`${tlsBigOut.code}:${tlsBigIn.code}`),
    });

    // 25. Neg: ADR-0093 unredacted secret blocked before socket open + on response leak
    const tlsHitsBeforeSec = tlsServerHits;
    const syntheticGhFixture = ["ghp", "abcdefghijklmnopqrstuvwxyz123456"].join("_");
    const tlsSecOut = await expectCapabilityRefusal(["E_CAP_SECRET_EXPOSURE"], async () => {
      await capTlsExchange(tlsLoopPolicy, {
        host: "127.0.0.1",
        port: tlsPort,
        ca: tlsCertPem,
        payload: `Authorization: Bearer ${syntheticGhFixture}\n`,
      });
    });
    const tlsHitsAfterSecOut = tlsServerHits;
    const tlsSecIn = await expectCapabilityRefusal(["E_CAP_SECRET_EXPOSURE"], async () => {
      await capTlsExchange(tlsLoopPolicy, {
        host: "127.0.0.1",
        port: tlsPort,
        ca: tlsCertPem,
        payload: "LEAK_SECRET:",
        timeoutMs: 3000,
      });
    });
    checks.push({
      id: "async-io.neg.tls-unredacted-secret-refused",
      kind: "tls",
      polarity: "negative",
      ok: tlsSecOut.matched && tlsHitsAfterSecOut === tlsHitsBeforeSec && tlsSecIn.matched,
      code: tlsSecOut.code,
      detailSha256: sha256Hex(`${tlsSecOut.code}:${tlsSecIn.code}`),
    });
  } finally {
    for (const raw of rawTlsSockets) {
      raw.destroy();
    }
    await new Promise<void>((resolveClose) => {
      server.close(() => resolveClose());
    });
    await new Promise<void>((resolveClose) => {
      tlsServer.close(() => resolveClose());
    });
    await new Promise<void>((resolveClose) => {
      tls12OnlyServer.close(() => resolveClose());
    });
    await rm(sandboxRoot, { recursive: true, force: true });
    await rm(outsideRoot, { recursive: true, force: true });
  }

  const cleanupVerified = !existsSync(sandboxRoot) && !existsSync(outsideRoot);
  const positiveChecks = checks.filter((c) => c.polarity === "positive").length;
  const negativeChecks = checks.filter((c) => c.polarity === "negative").length;
  const passedChecks = checks.filter((c) => c.ok).length;
  const failedChecks = checks.length - passedChecks;
  const ok = failedChecks === 0 && cleanupVerified;

  const body: AsyncIoSelfTestReceiptBody = {
    schema: KOTOBA_ASYNC_IO_SELF_TEST_SCHEMA,
    ok,
    secretsExposed: 0,
    cleanupVerified,
    totals: {
      totalChecks: checks.length,
      positiveChecks,
      negativeChecks,
      passedChecks,
      failedChecks,
    },
    checks,
  };

  return sealReceiptBody(body);
}

// ── CLI Entrypoint ──────────────────────────────────────────────────────────

export async function runCli(
  argv: readonly string[],
): Promise<{ readonly exitCode: number; readonly receipt: AsyncIoSelfTestReceipt }> {
  if (!argv.includes("--self-test")) {
    throw new Error("Usage: node tools/kotoba-async-io-host.mts --self-test [--json]");
  }
  const receipt = await runAsyncIoSelfTest();
  const ok = receipt.ok && receipt.secretsExposed === 0 && receipt.cleanupVerified;
  return { exitCode: ok ? 0 : 1, receipt };
}

const isDirectRun =
  process.argv[1] !== undefined && import.meta.url === pathToFileURL(resolve(process.argv[1])).href;

if (isDirectRun) {
  void (async () => {
    try {
      const { exitCode, receipt } = await runCli(process.argv.slice(2));
      process.stdout.write(JSON.stringify(receipt, null, 2) + "\n");
      process.exitCode = exitCode;
    } catch (err) {
      process.stderr.write(`${err instanceof Error ? err.message : String(err)}\n`);
      process.exitCode = 1;
    }
  })();
}
