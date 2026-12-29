#!/usr/bin/env node
/**
 * 7-Ratchet Static Analysis Runner & Monotonic Baseline Guard (KOTOBA-1103 / AWAI-4729).
 * Pure Node 24/26 erasable TypeScript (.mts); zero external dependencies.
 * Implements §7.3 canonical IDs from network-awai-apex docs/agent-delivery-research-20261227.ja.md:
 *   ratchet-zero-sh-mjs | ratchet-no-broad-find-grep-du | ratchet-adr-0093-secrets-pii
 *   ratchet-sync-io-and-polling | ratchet-max-file-lines | ratchet-unapproved-runtime-dep
 *   ratchet-unmeasured-not-zero
 * Usage: node scripts/static-ratchets.mts [--check|--update-baseline|--init-baseline] [--json] [--root <dir>] [--baseline <path>]
 */
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { dirname, extname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

export const RATCHET_BASELINE_SCHEMA = "kotoba.static-ratchets.baseline.v1" as const;
export const RATCHET_REPORT_SCHEMA = "kotoba.static-ratchets.report.v1" as const;
export const DEFAULT_BASELINE_REL_PATH = "contracts/ratchet-baseline.json" as const;
export const DEFAULT_MAX_FILE_LINES = 800;

export const RATCHET_IDS = [
  "ratchet-zero-sh-mjs",
  "ratchet-no-broad-find-grep-du",
  "ratchet-adr-0093-secrets-pii",
  "ratchet-sync-io-and-polling",
  "ratchet-max-file-lines",
  "ratchet-unapproved-runtime-dep",
  "ratchet-unmeasured-not-zero",
] as const;

export type RatchetId = (typeof RATCHET_IDS)[number];
export type RatchetMode = "ratchet" | "hard-deny";

export interface RatchetFinding {
  readonly ratchetId: RatchetId;
  readonly file: string;
  readonly line?: number;
  readonly detail: string;
  readonly hardDeny?: boolean;
}
export interface RatchetScanResult {
  readonly ratchetId: RatchetId;
  readonly count: number;
  readonly perFile: Readonly<Record<string, number>>;
  readonly hardDenyCount: number;
  readonly findings: readonly RatchetFinding[];
  readonly approvedDepsFound?: readonly string[];
}
export interface RatchetBaselineEntry {
  readonly mode: RatchetMode;
  readonly count: number;
  readonly maxLines?: number;
  readonly perFile: Readonly<Record<string, number>>;
  readonly approvedDeps?: readonly string[];
}
export interface RatchetBaseline {
  readonly schema: typeof RATCHET_BASELINE_SCHEMA;
  readonly issue: string;
  readonly parentIssue: string;
  readonly maxFileLines: number;
  readonly ratchets: Readonly<Record<RatchetId, RatchetBaselineEntry>>;
}
export interface RatchetViolation {
  readonly ratchetId: RatchetId;
  readonly kind: "count-increase" | "file-increase" | "new-file" | "hard-deny" | "unapproved-dep";
  readonly file?: string;
  readonly actual: number;
  readonly baseline: number;
  readonly message: string;
}
export interface RatchetComparisonRow {
  readonly ratchetId: RatchetId;
  readonly mode: RatchetMode;
  readonly actualCount: number;
  readonly baselineCount: number;
  readonly ok: boolean;
  readonly promotedToHardDeny: boolean;
  readonly violations: readonly RatchetViolation[];
}
export interface RatchetReport {
  readonly schema: typeof RATCHET_REPORT_SCHEMA;
  readonly mode: "check" | "update-baseline" | "init-baseline";
  readonly ok: boolean;
  readonly baselinePath: string;
  readonly totals: {
    readonly ratchetsChecked: number;
    readonly ratchetsPassed: number;
    readonly ratchetsFailed: number;
    readonly totalActualCount: number;
    readonly totalBaselineCount: number;
    readonly violationCount: number;
  };
  readonly ratchets: readonly RatchetComparisonRow[];
  readonly violations: readonly RatchetViolation[];
  readonly updatedBaseline: boolean;
  readonly note?: string;
}

const BINARY_EXTS = new Set([".wasm", ".png", ".jpg", ".jpeg", ".gif", ".webp", ".ico", ".pdf", ".woff", ".woff2", ".ttf", ".otf", ".zip", ".gz", ".tar", ".tgz", ".so", ".dylib", ".macho", ".bin", ".car", ".class", ".jar", ".o", ".a"]);
const SOURCE_LINE_EXTS = new Set([".mts", ".ts", ".tsx", ".kotoba", ".cljk", ".bb", ".py", ".rs", ".go", ".js", ".cjs", ".mjs"]);
const SELF_FILES = new Set(["scripts/static-ratchets.mts", "scripts/static-ratchets.test.mts"]);
const IGNORED_DIRS = new Set([".git", "node_modules", ".agent-output"]);
const ALLOWED_EMAIL_DOMAINS = new Set(["example.com", "example.org", "example.test", "kotoba-lang.org", "localhost", "users.noreply.github.com", "invalid"]);

const BROAD_CMD_RE = /(?:^|[;|&(`]|\$\()\s*(?:env\s+(?:\w+=\S+\s+)*)?(find|du|grep|egrep|fgrep)(?=\s|$)/;
const SPAWN_DIRECT_RE = /\b(?:spawn|spawnSync|execFile|execFileSync)\s*\(\s*["'](find|du|grep|egrep|fgrep)["']/;
const EXEC_SHELL_RE = /\b(?:exec|execSync)\s*\(\s*["'`]([^"'`\n]*\b(?:find|du|grep|egrep|fgrep)\b[^"'`\n]*)["'`]/;
const PY_LIST_RE = /\bsubprocess\.(?:run|Popen|call|check_output|check_call)\s*\(\s*\[\s*["'](find|du|grep|egrep|fgrep)["']/;
const PY_STR_RE = /\bsubprocess\.(?:run|Popen|call|check_output|check_call)\s*\(\s*["']([^"'\n]*\b(?:find|du|grep|egrep|fgrep)\b[^"'\n]*)["']/;
const BB_PROC_RE = /\(\s*(?:shell|sh|process)\s+["'](find|du|grep|egrep|fgrep)["']/;
const SECRET_PATTERNS: readonly (readonly [string, RegExp])[] = [
  ["pem-private-key", /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----/],
  [
    "credential-token-prefix",
    /\b(?:gh[pousr]_[A-Za-z0-9]{16,}|github_pat_[A-Za-z0-9_]{20,}|lin_api_[A-Za-z0-9]{16,}|AKIA[0-9A-Z]{16}|sk-[A-Za-z0-9_-]{20,})/,
  ],
  ["bearer-token", /\bBearer\s+[A-Za-z0-9._~+/=-]{20,}/],
  ["local-home-path", /\/(?:Users|home)\/[A-Za-z0-9._-]+\//],
];
const EMAIL_RE = /\b([A-Za-z0-9._%+-]+)@([A-Za-z0-9.-]+\.[A-Za-z]{2,})\b/g;
const SYNC_IO_RE = /\b(?:readFileSync|writeFileSync|appendFileSync|mkdirSync|rmSync|readdirSync|statSync|existsSync|execSync|spawnSync)\s*\(/;
const POLL_RE = /\bsetInterval\s*\(/;
const WHILE_SLEEP_RE = /while\s*\(\s*true\s*\)[\s\S]{0,120}\bsleep\s*\(/;
const HERMES_NAME_RE = /(?:^|[-_@/])hermes(?:$|[-_@/])/i;
const HERMES_EDN_DEP_RE = /(?:io\.github\.[^/\s]+|com\.[^/\s]+|org\.[^/\s]+)\/hermes\b|["']hermes(?:-[a-z0-9._-]+)?["']/i;
const UNMEASURED_TERNARY_RE = /unmeasured[^\n]{0,60}\?\s*(?:0\b|["']pass["']|true\b)/i;
const METRIC_FALLBACK_ZERO_RE = /\b(?:cfr|changeFailureRate|crashRate|taskPassRate|passRate|latency(?:Ms|P\d+)?|durationMs|throughput|errorRate|delaySteps|loopGain|coverage|p50|p75|p90|p95|p99)\b[^\n;]*?(?:\?\?|\|\|)\s*0\b/;

function sortRecord(rec: Record<string, number>): Record<string, number> {
  const out: Record<string, number> = {};
  for (const k of Object.keys(rec).sort()) if (rec[k]! > 0) out[k] = rec[k]!;
  return out;
}
function sumValues(rec: Readonly<Record<string, number>>): number {
  return Object.values(rec).reduce((a, b) => a + b, 0);
}
function readTextIfValid(absPath: string): string | null {
  try {
    const buf = readFileSync(absPath);
    const len = Math.min(buf.length, 4096);
    for (let i = 0; i < len; i++) if (buf[i] === 0) return null;
    return buf.toString("utf8");
  } catch {
    return null;
  }
}
function countLines(text: string): number {
  if (text.length === 0) return 0;
  let n = 1;
  for (let i = 0; i < text.length; i++) if (text.charCodeAt(i) === 10) n += 1;
  return text.endsWith("\n") ? n - 1 : n;
}
function walkDirBounded(base: string, dir: string, out: string[]): void {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    if (IGNORED_DIRS.has(e.name)) continue;
    const abs = join(dir, e.name);
    if (e.isDirectory()) walkDirBounded(base, abs, out);
    else if (e.isFile()) out.push(abs.slice(base.length + 1).replaceAll("\\", "/"));
  }
}
export function listRepoFiles(root: string): string[] {
  const absRoot = resolve(root);
  if (existsSync(join(absRoot, ".git"))) {
    try {
      const raw = execFileSync("git", ["-C", absRoot, "ls-files", "-z"], { encoding: "utf8", maxBuffer: 32 * 1024 * 1024 });
      return raw.split("\0").filter((p) => p.length > 0).sort();
    } catch { /* fallback to bounded walk */ }
  }
  const files: string[] = [];
  walkDirBounded(absRoot, absRoot, files);
  return files.sort();
}
function isCommentLine(line: string, ext: string): boolean {
  const t = line.trim();
  if (!t) return true;
  if (ext === ".yml" || ext === ".yaml" || ext === ".py") return t.startsWith("#");
  if (ext === ".bb" || ext === ".kotoba" || ext === ".cljk") return t.startsWith(";");
  return t.startsWith("//") || t.startsWith("/*") || t.startsWith("*");
}
function scanShellLineForBroadCmd(line: string): string | null {
  const m = BROAD_CMD_RE.exec(line);
  if (!m) return null;
  const tok = m[1]!;
  const off = m.index + m[0].lastIndexOf(tok);
  return /\bgit\s+(?:-[A-Za-z]\s+\S+\s+)*$/.test(line.slice(Math.max(0, off - 16), off)) ? null : tok;
}

function scanZeroShMjs(files: readonly string[]): RatchetScanResult {
  const perFile: Record<string, number> = {};
  const findings: RatchetFinding[] = [];
  for (const rel of files) {
    if (rel.endsWith(".sh") || rel.endsWith(".mjs")) {
      perFile[rel] = 1;
      findings.push({ ratchetId: "ratchet-zero-sh-mjs", file: rel, detail: `legacy ${extname(rel)} script` });
    }
  }
  const sorted = sortRecord(perFile);
  return { ratchetId: "ratchet-zero-sh-mjs", count: Object.keys(sorted).length, perFile: sorted, hardDenyCount: 0, findings };
}

function scanYamlRunBlocks(rel: string, text: string, findings: RatchetFinding[]): number {
  const lines = text.split("\n");
  let hits = 0, inRun = false, runIndent = 0;
  let heredocEnd: string | null = null;
  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i]!;
    const trimmed = raw.trim();
    const indent = raw.length - raw.trimStart().length;
    if (heredocEnd !== null) { if (trimmed === heredocEnd) heredocEnd = null; continue; }
    if (inRun && trimmed.length > 0 && indent <= runIndent) inRun = false;
    const singleRun = /^\s*(?:-\s*)?run:\s*(.+)$/.exec(raw);
    if (singleRun) {
      const rhs = singleRun[1]!.trim();
      if (rhs === "|" || rhs === "|-" || rhs === ">" || rhs === ">-") { inRun = true; runIndent = indent; continue; }
      const tok = scanShellLineForBroadCmd(rhs);
      if (tok) { hits += 1; findings.push({ ratchetId: "ratchet-no-broad-find-grep-du", file: rel, line: i + 1, detail: `standalone '${tok}' in workflow run line` }); }
      continue;
    }
    if (inRun && trimmed.length > 0 && !trimmed.startsWith("#")) {
      const hd = /<<-?\s*['"]?([A-Za-z_][A-Za-z0-9_]*)['"]?/.exec(raw);
      const tok = scanShellLineForBroadCmd(raw.replace(/\s+#.*$/, ""));
      if (tok) { hits += 1; findings.push({ ratchetId: "ratchet-no-broad-find-grep-du", file: rel, line: i + 1, detail: `standalone '${tok}' in workflow run block` }); }
      if (hd) heredocEnd = hd[1]!;
    }
  }
  return hits;
}

function scanBroadFindGrepDu(root: string, files: readonly string[]): RatchetScanResult {
  const perFile: Record<string, number> = {};
  const findings: RatchetFinding[] = [];
  for (const rel of files) {
    if (SELF_FILES.has(rel)) continue;
    const inScope = rel.startsWith("scripts/") || rel.startsWith("tools/") || rel.startsWith(".github/workflows/") || rel.startsWith("site/") || /^docs\/[^/]+-osdk\//.test(rel);
    const ext = extname(rel);
    if (!inScope || ![".mts", ".ts", ".py", ".bb", ".yml", ".yaml"].includes(ext)) continue;
    const text = readTextIfValid(join(root, rel));
    if (text === null) continue;
    if (ext === ".yml" || ext === ".yaml") {
      const hits = scanYamlRunBlocks(rel, text, findings);
      if (hits > 0) perFile[rel] = hits;
      continue;
    }
    let hits = 0;
    const lines = text.split("\n");
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i]!;
      if (isCommentLine(line, ext)) continue;
      let tok: string | null = null;
      if (ext === ".mts" || ext === ".ts") tok = SPAWN_DIRECT_RE.exec(line)?.[1] ?? (EXEC_SHELL_RE.exec(line) ? scanShellLineForBroadCmd(EXEC_SHELL_RE.exec(line)![1]!) : null);
      else if (ext === ".py") tok = PY_LIST_RE.exec(line)?.[1] ?? (PY_STR_RE.exec(line) ? scanShellLineForBroadCmd(PY_STR_RE.exec(line)![1]!) : null);
      else if (ext === ".bb") tok = BB_PROC_RE.exec(line)?.[1] ?? null;
      if (tok) { hits += 1; findings.push({ ratchetId: "ratchet-no-broad-find-grep-du", file: rel, line: i + 1, detail: `direct '${tok}' invocation (AWAI-4545)` }); }
    }
    if (hits > 0) perFile[rel] = hits;
  }
  const sorted = sortRecord(perFile);
  return { ratchetId: "ratchet-no-broad-find-grep-du", count: sumValues(sorted), perFile: sorted, hardDenyCount: 0, findings };
}

function scanSecretsPii(root: string, files: readonly string[]): RatchetScanResult {
  const perFile: Record<string, number> = {};
  const findings: RatchetFinding[] = [];
  for (const rel of files) {
    if (SELF_FILES.has(rel) || rel === "package-lock.json" || rel === "LICENSE" || rel === DEFAULT_BASELINE_REL_PATH) continue;
    if (rel.startsWith(".clj-kondo/") || rel.startsWith("site/dist/") || rel.startsWith("docs/evidence/") || rel.startsWith("site/play/")) continue;
    if (BINARY_EXTS.has(extname(rel).toLowerCase())) continue;
    const text = readTextIfValid(join(root, rel));
    if (text === null) continue;
    let hits = 0;
    const lines = text.split("\n");
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i]!;
      for (const [label, re] of SECRET_PATTERNS) {
        if (re.test(line)) { hits += 1; findings.push({ ratchetId: "ratchet-adr-0093-secrets-pii", file: rel, line: i + 1, detail: `matched ${label}` }); }
      }
      EMAIL_RE.lastIndex = 0;
      let em: RegExpExecArray | null;
      while ((em = EMAIL_RE.exec(line)) !== null) {
        const domain = em[2]!.toLowerCase();
        if (ALLOWED_EMAIL_DOMAINS.has(domain) || (em[1]!.toLowerCase() === "git" && domain === "github.com")) continue;
        hits += 1;
        findings.push({ ratchetId: "ratchet-adr-0093-secrets-pii", file: rel, line: i + 1, detail: "matched non-placeholder email address" });
      }
    }
    if (hits > 0) perFile[rel] = hits;
  }
  const sorted = sortRecord(perFile);
  return { ratchetId: "ratchet-adr-0093-secrets-pii", count: sumValues(sorted), perFile: sorted, hardDenyCount: 0, findings };
}

function scanSyncIoAndPolling(root: string, files: readonly string[]): RatchetScanResult {
  const perFile: Record<string, number> = {};
  const findings: RatchetFinding[] = [];
  for (const rel of files) {
    const inDir = rel.startsWith("src/") || rel.startsWith("apps/") || rel.startsWith("worker/") || rel.startsWith("tools/");
    const ext = extname(rel);
    if (!inDir || /\.(?:test)\.(?:mts|ts|js)$/.test(rel) || ![".mts", ".ts", ".js"].includes(ext)) continue;
    const text = readTextIfValid(join(root, rel));
    if (text === null) continue;
    let hits = 0;
    const lines = text.split("\n");
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i]!;
      const t = line.trim();
      if (isCommentLine(line, ext) || t.startsWith("import ") || t.startsWith("export {")) continue;
      if (SYNC_IO_RE.test(line)) { hits += 1; findings.push({ ratchetId: "ratchet-sync-io-and-polling", file: rel, line: i + 1, detail: "synchronous filesystem/process I/O call" }); }
      if (POLL_RE.test(line)) { hits += 1; findings.push({ ratchetId: "ratchet-sync-io-and-polling", file: rel, line: i + 1, detail: "recurring setInterval polling timer" }); }
    }
    if (WHILE_SLEEP_RE.test(text)) { hits += 1; findings.push({ ratchetId: "ratchet-sync-io-and-polling", file: rel, detail: "while(true) + sleep polling loop" }); }
    if (hits > 0) perFile[rel] = hits;
  }
  const sorted = sortRecord(perFile);
  return { ratchetId: "ratchet-sync-io-and-polling", count: sumValues(sorted), perFile: sorted, hardDenyCount: 0, findings };
}

function scanMaxFileLines(root: string, files: readonly string[], maxLines: number): RatchetScanResult {
  const perFile: Record<string, number> = {};
  const findings: RatchetFinding[] = [];
  for (const rel of files) {
    if (rel.startsWith("site/dist/") || rel.startsWith("site/play/") || rel.startsWith("docs/evidence/") || rel.startsWith("docs/security/") || rel.startsWith(".clj-kondo/") || rel.startsWith("vendor/") || rel.includes("/vendor/") || rel === "package-lock.json") continue;
    if (!SOURCE_LINE_EXTS.has(extname(rel).toLowerCase())) continue;
    const text = readTextIfValid(join(root, rel));
    if (text === null || text.split("\n", 6).join("\n").includes("DO NOT EDIT BY HAND")) continue;
    const lines = countLines(text);
    if (lines > maxLines) {
      perFile[rel] = lines;
      findings.push({ ratchetId: "ratchet-max-file-lines", file: rel, detail: `${lines} lines (limit ${maxLines})` });
    }
  }
  const sorted = sortRecord(perFile);
  return { ratchetId: "ratchet-max-file-lines", count: Object.keys(sorted).length, perFile: sorted, hardDenyCount: 0, findings };
}

function scanUnapprovedRuntimeDeps(root: string, approvedDeps?: readonly string[]): RatchetScanResult {
  const findings: RatchetFinding[] = [];
  const perFile: Record<string, number> = {};
  const discovered = new Set<string>();
  const approvedSet = approvedDeps ? new Set(approvedDeps) : null;
  let hardDenyCount = 0;

  const pkgPath = join(root, "package.json");
  if (existsSync(pkgPath)) {
    const raw = readTextIfValid(pkgPath);
    if (raw !== null) {
      const parsed = JSON.parse(raw) as { dependencies?: Record<string, string>; devDependencies?: Record<string, string> };
      for (const [section, deps] of [["dependencies", parsed.dependencies], ["devDependencies", parsed.devDependencies]] as const) {
        if (!deps) continue;
        for (const name of Object.keys(deps).sort()) {
          discovered.add(name);
          if (HERMES_NAME_RE.test(name)) {
            hardDenyCount += 1;
            perFile["package.json"] = (perFile["package.json"] ?? 0) + 1;
            findings.push({ ratchetId: "ratchet-unapproved-runtime-dep", file: "package.json", detail: `forbidden Hermes dependency '${name}' in ${section} (KOTOBA-262)`, hardDeny: true });
          } else if (approvedSet !== null && !approvedSet.has(name)) {
            perFile["package.json"] = (perFile["package.json"] ?? 0) + 1;
            findings.push({ ratchetId: "ratchet-unapproved-runtime-dep", file: "package.json", detail: `unapproved dependency '${name}' in ${section}` });
          }
        }
      }
    }
  }
  for (const manifest of ["deps.edn", "nbb.edn", "Cargo.toml", "MODULE.bazel"]) {
    const full = join(root, manifest);
    if (!existsSync(full)) continue;
    const text = readTextIfValid(full);
    if (text === null) continue;
    const lines = text.split("\n");
    for (let i = 0; i < lines.length; i++) {
      const t = lines[i]!.trim();
      if (!t || t.startsWith(";") || t.startsWith("#")) continue;
      if (HERMES_EDN_DEP_RE.test(lines[i]!)) {
        hardDenyCount += 1;
        perFile[manifest] = (perFile[manifest] ?? 0) + 1;
        findings.push({ ratchetId: "ratchet-unapproved-runtime-dep", file: manifest, line: i + 1, detail: "forbidden Hermes reference (KOTOBA-262)", hardDeny: true });
      }
    }
  }
  const sorted = sortRecord(perFile);
  return { ratchetId: "ratchet-unapproved-runtime-dep", count: sumValues(sorted), perFile: sorted, hardDenyCount, findings, approvedDepsFound: [...discovered].sort() };
}

function scanUnmeasuredNotZero(root: string, files: readonly string[]): RatchetScanResult {
  const perFile: Record<string, number> = {};
  const findings: RatchetFinding[] = [];
  for (const rel of files) {
    if (SELF_FILES.has(rel) || /\.test\.(?:mts|ts)$/.test(rel)) continue;
    const inScope = rel.startsWith("docs/") || rel.startsWith("ontology/") || rel.startsWith("tools/") || rel.startsWith("scripts/");
    const ext = extname(rel);
    if (!inScope || (ext !== ".mts" && ext !== ".ts")) continue;
    const text = readTextIfValid(join(root, rel));
    if (text === null) continue;
    let hits = 0;
    const lines = text.split("\n");
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i]!;
      if (isCommentLine(line, ext)) continue;
      if (UNMEASURED_TERNARY_RE.test(line) || METRIC_FALLBACK_ZERO_RE.test(line)) {
        hits += 1;
        findings.push({ ratchetId: "ratchet-unmeasured-not-zero", file: rel, line: i + 1, detail: "possible unmeasured/metric coercion to 0 or pass (AWAI-18)" });
      }
    }
    if (hits > 0) perFile[rel] = hits;
  }
  const sorted = sortRecord(perFile);
  return { ratchetId: "ratchet-unmeasured-not-zero", count: sumValues(sorted), perFile: sorted, hardDenyCount: 0, findings };
}

export function runAllRatchets(
  root: string,
  options: { readonly maxFileLines?: number; readonly approvedDeps?: readonly string[] } = {},
): Record<RatchetId, RatchetScanResult> {
  const absRoot = resolve(root);
  const files = listRepoFiles(absRoot);
  return {
    "ratchet-zero-sh-mjs": scanZeroShMjs(files),
    "ratchet-no-broad-find-grep-du": scanBroadFindGrepDu(absRoot, files),
    "ratchet-adr-0093-secrets-pii": scanSecretsPii(absRoot, files),
    "ratchet-sync-io-and-polling": scanSyncIoAndPolling(absRoot, files),
    "ratchet-max-file-lines": scanMaxFileLines(absRoot, files, options.maxFileLines ?? DEFAULT_MAX_FILE_LINES),
    "ratchet-unapproved-runtime-dep": scanUnapprovedRuntimeDeps(absRoot, options.approvedDeps),
    "ratchet-unmeasured-not-zero": scanUnmeasuredNotZero(absRoot, files),
  };
}

export function buildInitialBaseline(scans: Readonly<Record<RatchetId, RatchetScanResult>>, maxFileLines = DEFAULT_MAX_FILE_LINES): RatchetBaseline {
  const ratchets = {} as Record<RatchetId, RatchetBaselineEntry>;
  for (const id of RATCHET_IDS) {
    const s = scans[id];
    if (id === "ratchet-unapproved-runtime-dep") ratchets[id] = { mode: "hard-deny", count: 0, perFile: {}, approvedDeps: s.approvedDepsFound ?? [] };
    else if (id === "ratchet-max-file-lines") ratchets[id] = { mode: s.count === 0 ? "hard-deny" : "ratchet", count: s.count, maxLines: maxFileLines, perFile: { ...s.perFile } };
    else ratchets[id] = { mode: s.count === 0 ? "hard-deny" : "ratchet", count: s.count, perFile: { ...s.perFile } };
  }
  return { schema: RATCHET_BASELINE_SCHEMA, issue: "KOTOBA-1103", parentIssue: "AWAI-4729", maxFileLines, ratchets };
}

export function compareAgainstBaseline(scans: Readonly<Record<RatchetId, RatchetScanResult>>, baseline: RatchetBaseline): { readonly ok: boolean; readonly rows: RatchetComparisonRow[]; readonly violations: RatchetViolation[] } {
  const rows: RatchetComparisonRow[] = [];
  const allViolations: RatchetViolation[] = [];
  for (const id of RATCHET_IDS) {
    const actual = scans[id];
    const entry = baseline.ratchets[id];
    const violations: RatchetViolation[] = [];
    if (id === "ratchet-unapproved-runtime-dep") {
      for (const f of actual.findings) violations.push({ ratchetId: id, kind: f.hardDeny ? "hard-deny" : "unapproved-dep", file: f.file, actual: actual.count, baseline: 0, message: f.detail });
    } else {
      if (actual.count > entry.count) violations.push({ ratchetId: id, kind: "count-increase", actual: actual.count, baseline: entry.count, message: `${id} count increased from ${entry.count} to ${actual.count}` });
      for (const [file, val] of Object.entries(actual.perFile)) {
        const baseVal = entry.perFile[file];
        if (baseVal === undefined) violations.push({ ratchetId: id, kind: "new-file", file, actual: val, baseline: 0, message: `${id} new violation in ${file} (${val} > 0)` });
        else if (val > baseVal) violations.push({ ratchetId: id, kind: "file-increase", file, actual: val, baseline: baseVal, message: `${id} regression in ${file} (${val} > ${baseVal})` });
      }
    }
    const ok = violations.length === 0;
    rows.push({ ratchetId: id, mode: entry.mode, actualCount: actual.count, baselineCount: entry.count, ok, promotedToHardDeny: ok && actual.count === 0 && entry.mode !== "hard-deny", violations });
    allViolations.push(...violations);
  }
  return { ok: allViolations.length === 0, rows, violations: allViolations };
}

export function updateBaselineMonotonic(scans: Readonly<Record<RatchetId, RatchetScanResult>>, baseline: RatchetBaseline): { readonly ok: boolean; readonly nextBaseline: RatchetBaseline | null; readonly violations: RatchetViolation[] } {
  const compared = compareAgainstBaseline(scans, baseline);
  if (!compared.ok) return { ok: false, nextBaseline: null, violations: compared.violations };
  const ratchets = {} as Record<RatchetId, RatchetBaselineEntry>;
  for (const id of RATCHET_IDS) {
    const actual = scans[id];
    const prev = baseline.ratchets[id];
    if (id === "ratchet-unapproved-runtime-dep") {
      const stillUsed = new Set(actual.approvedDepsFound ?? []);
      ratchets[id] = { mode: "hard-deny", count: 0, perFile: {}, approvedDeps: (prev.approvedDeps ?? []).filter((d) => stillUsed.has(d)).sort() };
    } else if (id === "ratchet-max-file-lines") {
      ratchets[id] = { mode: actual.count === 0 ? "hard-deny" : "ratchet", count: actual.count, maxLines: prev.maxLines ?? baseline.maxFileLines, perFile: { ...actual.perFile } };
    } else {
      ratchets[id] = { mode: actual.count === 0 ? "hard-deny" : "ratchet", count: actual.count, perFile: { ...actual.perFile } };
    }
  }
  return { ok: true, nextBaseline: { ...baseline, ratchets }, violations: [] };
}

function emptyReport(mode: RatchetReport["mode"], baselinePath: string, note: string, violations: RatchetViolation[] = []): RatchetReport {
  return { schema: RATCHET_REPORT_SCHEMA, mode, ok: false, baselinePath, totals: { ratchetsChecked: 0, ratchetsPassed: 0, ratchetsFailed: 0, totalActualCount: 0, totalBaselineCount: 0, violationCount: violations.length }, ratchets: [], violations, updatedBaseline: false, note };
}

export function runCli(argv: readonly string[]): { readonly exitCode: number; readonly report: RatchetReport } {
  let mode: RatchetReport["mode"] = "check", json = false, root = process.cwd();
  let baselineArg: string | null = null;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!;
    if (a === "--check") mode = "check";
    else if (a === "--update-baseline") mode = "update-baseline";
    else if (a === "--init-baseline") mode = "init-baseline";
    else if (a === "--json") json = true;
    else if (a === "--root") root = resolve(argv[++i] ?? "");
    else if (a === "--baseline") baselineArg = argv[++i] ?? "";
    else throw new Error(`Unknown argument: ${a}`);
  }
  const baselinePath = baselineArg ? resolve(baselineArg) : join(root, DEFAULT_BASELINE_REL_PATH);
  const emit = (r: RatchetReport, isErr = false): void => {
    if (json) { console.log(JSON.stringify(r, null, 2)); return; }
    if (r.note) (isErr ? console.error : console.log)(r.note);
    for (const row of r.ratchets) console.log(`${row.ok ? "PASS" : "FAIL"} ${row.ratchetId}: actual=${row.actualCount} baseline=${row.baselineCount} mode=${row.mode}${row.promotedToHardDeny ? " [promote->hard-deny]" : ""}`);
    for (const v of r.violations) console.error(`  VIOLATION [${v.ratchetId}] ${v.message}`);
  };
  if (mode === "init-baseline") {
    if (existsSync(baselinePath)) { const r = emptyReport(mode, baselinePath, `Baseline already exists at ${baselinePath}; use --update-baseline.`); emit(r, true); return { exitCode: 2, report: r }; }
    const scans = runAllRatchets(root);
    const depScan = scans["ratchet-unapproved-runtime-dep"];
    if (depScan.hardDenyCount > 0) {
      const vs: RatchetViolation[] = depScan.findings.map((f) => ({ ratchetId: f.ratchetId, kind: "hard-deny", file: f.file, actual: depScan.hardDenyCount, baseline: 0, message: f.detail }));
      const r = emptyReport(mode, baselinePath, "Refused --init-baseline because hard-deny Hermes dependency was detected.", vs);
      emit(r, true); return { exitCode: 1, report: r };
    }
    const init = buildInitialBaseline(scans);
    mkdirSync(dirname(baselinePath), { recursive: true });
    writeFileSync(baselinePath, `${JSON.stringify(init, null, 2)}\n`, "utf8");
    const cmp = compareAgainstBaseline(scans, init);
    const r: RatchetReport = { schema: RATCHET_REPORT_SCHEMA, mode, ok: true, baselinePath, totals: { ratchetsChecked: RATCHET_IDS.length, ratchetsPassed: cmp.rows.length, ratchetsFailed: 0, totalActualCount: cmp.rows.reduce((a, x) => a + x.actualCount, 0), totalBaselineCount: cmp.rows.reduce((a, x) => a + x.baselineCount, 0), violationCount: 0 }, ratchets: cmp.rows, violations: [], updatedBaseline: true };
    emit(r); return { exitCode: 0, report: r };
  }
  if (!existsSync(baselinePath)) { const r = emptyReport(mode, baselinePath, `Missing baseline file: ${baselinePath}`); emit(r, true); return { exitCode: 2, report: r }; }
  const baseline = JSON.parse(readFileSync(baselinePath, "utf8")) as RatchetBaseline;
  if (baseline.schema !== RATCHET_BASELINE_SCHEMA) throw new Error(`Unexpected baseline schema: ${String(baseline.schema)}`);
  const scans = runAllRatchets(root, { maxFileLines: baseline.maxFileLines, approvedDeps: baseline.ratchets["ratchet-unapproved-runtime-dep"].approvedDeps ?? [] });
  const cmp = compareAgainstBaseline(scans, baseline);
  let updatedBaseline = false;
  if (mode === "update-baseline" && cmp.ok) {
    const next = updateBaselineMonotonic(scans, baseline);
    if (next.ok && next.nextBaseline) { writeFileSync(baselinePath, `${JSON.stringify(next.nextBaseline, null, 2)}\n`, "utf8"); updatedBaseline = true; }
  }
  const passed = cmp.rows.filter((x) => x.ok).length;
  const report: RatchetReport = { schema: RATCHET_REPORT_SCHEMA, mode, ok: cmp.ok, baselinePath, totals: { ratchetsChecked: RATCHET_IDS.length, ratchetsPassed: passed, ratchetsFailed: RATCHET_IDS.length - passed, totalActualCount: cmp.rows.reduce((a, x) => a + x.actualCount, 0), totalBaselineCount: cmp.rows.reduce((a, x) => a + x.baselineCount, 0), violationCount: cmp.violations.length }, ratchets: cmp.rows, violations: cmp.violations, updatedBaseline };
  emit(report, !cmp.ok);
  return { exitCode: cmp.ok ? 0 : 1, report };
}

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  process.exit(runCli(process.argv.slice(2)).exitCode);
}
