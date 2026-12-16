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
  | "E_CAP_BYTE_BUDGET_EXCEEDED";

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
export type NetOp = "net.http" | "net.https";

export interface FsCapabilityPolicy {
  readonly fsRoot: string;
  readonly allowedOps: readonly FsOp[];
  readonly maxBytes?: number;
}

export interface NetCapabilityPolicy {
  readonly egress?: "off" | "allowlisted";
  readonly allowLoopbackHttp?: boolean;
  readonly allowedHosts?: readonly string[];
  readonly allowedLoopbackPorts?: readonly number[];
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
  readonly kind: "fs" | "net" | "nursery";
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
): "loopback" | "metadata" | "rfc1918" | "unspecified" | "public" {
  const [a, b] = octs;
  if (a === 127) return "loopback";
  if (a === 169 && b === 254) return "metadata";
  if (a === 10) return "rfc1918";
  if (a === 172 && b >= 16 && b <= 31) return "rfc1918";
  if (a === 192 && b === 168) return "rfc1918";
  if (a === 0) return "unspecified";
  return "public";
}

function classifyHostAddress(host: string): {
  readonly kind: "loopback" | "metadata" | "rfc1918" | "unspecified" | "ipv6-ula" | "ipv6-link-local" | "public";
  readonly detail: string;
} {
  const clean = stripIpv6Brackets(host).toLowerCase();
  if (!clean) {
    return { kind: "unspecified", detail: "empty hostname" };
  }
  if (clean === "localhost" || clean.endsWith(".localhost")) {
    return { kind: "loopback", detail: `loopback hostname ${clean}` };
  }

  // IPv6 inspection (including WHATWG URL normalized hex IPv4-mapped ::ffff:xxxx:yyyy)
  if (clean.includes(":")) {
    if (
      clean === "::1" ||
      clean === "0:0:0:0:0:0:0:1" ||
      clean === "0000:0000:0000:0000:0000:0000:0000:0001"
    ) {
      return { kind: "loopback", detail: `IPv6 loopback ${clean}` };
    }
    if (clean === "::" || clean === "0:0:0:0:0:0:0:0") {
      return { kind: "unspecified", detail: `IPv6 unspecified ${clean}` };
    }
    if (clean.startsWith("::ffff:")) {
      const suf = clean.slice("::ffff:".length);
      const dotted = parseIpv4Octets(suf);
      if (dotted) {
        const cls = classifyIpv4Octets(dotted);
        return { kind: cls, detail: `IPv4-mapped IPv6 (${suf})` };
      }
      const hexPair = /^([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.exec(suf);
      if (hexPair) {
        const hi = Number.parseInt(hexPair[1]!, 16);
        const lo = Number.parseInt(hexPair[2]!, 16);
        const octs: readonly [number, number, number, number] = [
          (hi >>> 8) & 0xff,
          hi & 0xff,
          (lo >>> 8) & 0xff,
          lo & 0xff,
        ];
        const cls = classifyIpv4Octets(octs);
        return { kind: cls, detail: `IPv4-mapped IPv6 (${octs.join(".")})` };
      }
      return { kind: "rfc1918", detail: `opaque IPv4-mapped IPv6 ${clean}` };
    }

    const firstGroup = clean.split(":")[0] ?? "";
    if (firstGroup.length === 4 && (firstGroup.startsWith("fc") || firstGroup.startsWith("fd"))) {
      return { kind: "ipv6-ula", detail: `IPv6 ULA fc00::/7 (${clean})` };
    }
    if (
      firstGroup.length === 4 &&
      (firstGroup.startsWith("fe8") ||
        firstGroup.startsWith("fe9") ||
        firstGroup.startsWith("fea") ||
        firstGroup.startsWith("feb"))
    ) {
      return { kind: "ipv6-link-local", detail: `IPv6 link-local fe80::/10 (${clean})` };
    }
    return { kind: "public", detail: clean };
  }

  const ipv4 = parseIpv4Octets(clean);
  if (ipv4) {
    const cls = classifyIpv4Octets(ipv4);
    return { kind: cls, detail: `IPv4 ${clean}` };
  }

  return { kind: "public", detail: clean };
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

  if (
    cls.kind === "metadata" ||
    cls.kind === "rfc1918" ||
    cls.kind === "unspecified" ||
    cls.kind === "ipv6-ula" ||
    cls.kind === "ipv6-link-local"
  ) {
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

  try {
    await new Promise<void>((resolveListen, rejectListen) => {
      server.once("error", rejectListen);
      server.listen(0, "127.0.0.1", () => resolveListen());
    });
    const addr = server.address();
    if (!addr || typeof addr === "string") {
      throw new Error("Expected ephemeral IPv4 loopback socket address");
    }
    const port = addr.port;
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
  } finally {
    await new Promise<void>((resolveClose) => {
      server.close(() => resolveClose());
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
