#!/usr/bin/env node
/**
 * Deterministic Affected-Tests Selector & SHA-256 Input-Hash Cache (KOTOBA-1106 / AWAI-4729 §7.2).
 *
 * Pure Node 24/26 erasable TypeScript (.mts); zero external dependencies, zero package.json edits.
 * Maps changed file paths to canonical Node test targets and caches passing target runs keyed by
 * SHA-256 content hashes of every expanded input file/directory plus the Node major version.
 * Fails safely to the full test target list whenever the diff is unavailable, empty, touches a
 * shared configuration trigger, or contains any unmapped file.
 *
 * Usage:
 *   node scripts/affected-tests-cache.mts --select [--file <p>|--files <a,b>|--base <ref> --head <ref>] [--json]
 *   node scripts/affected-tests-cache.mts --run [--no-cache] [--cache-dir <dir>] [--root <dir>] [--json]
 */
import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

export const AFFECTED_CACHE_KEY_SCHEMA = "kotoba.affected-tests-cache.key.v1" as const;
export const AFFECTED_CACHE_ENTRY_SCHEMA = "kotoba.affected-tests-cache.entry.v1" as const;
export const DEFAULT_CACHE_REL_DIR = ".cache/kotoba-affected-tests" as const;

export interface TestTargetDef {
  readonly id: TargetId;
  readonly commands: readonly (readonly string[])[];
  readonly inputs: readonly string[];
}

export type TargetId =
  | "static-ratchets"
  | "affected-tests-cache"
  | "perf-contract-compile"
  | "golden-journeys-v1"
  | "sonzai-osdk"
  | "kotoba-tools"
  | "research-portfolio-osdk"
  | "stack-maturity-osdk";

export const TEST_TARGETS: readonly TestTargetDef[] = [
  {
    id: "static-ratchets",
    commands: [
      ["node", "scripts/static-ratchets.mts", "--check"],
      ["node", "--test", "scripts/static-ratchets.test.mts"],
    ],
    inputs: [
      "scripts/static-ratchets.mts",
      "scripts/static-ratchets.test.mts",
      "contracts/ratchet-baseline.json",
    ],
  },
  {
    id: "affected-tests-cache",
    commands: [["node", "--test", "scripts/affected-tests-cache.test.mts"]],
    inputs: ["scripts/affected-tests-cache.mts", "scripts/affected-tests-cache.test.mts"],
  },
  {
    id: "perf-contract-compile",
    commands: [["node", "--test", "tools/perf-contract-compile.test.mts"]],
    inputs: [
      "tools/perf-contract-compile.mts",
      "tools/perf-contract-compile.test.mts",
      "tools/sonzai-sdk.mts",
      "tools/kotoba-fmt-lint.mts",
      "tools/fixtures/gj-oac-sir-fixture.kotoba",
      "lang/ontology-as-code-conformance/positive",
    ],
  },
  {
    id: "golden-journeys-v1",
    commands: [
      ["node", "--test", "tools/golden-journeys-v1.test.mts", "tools/golden-journeys-v1-part2.test.mts"],
    ],
    inputs: [
      "tools/golden-journeys-v1.test.mts",
      "tools/golden-journeys-v1-part2.test.mts",
      "tools/golden-journeys-part2.mts",
      "tools/fixtures",
      "tools/sonzai-sdk.mts",
      "tools/sonzai-codegen.mts",
      "tools/kotoba-fmt-lint.mts",
      "lang/ontology-as-code.kotoba",
      "lang/sonzai.kotoba",
      "lang/stack-maturity-ontology.kotoba",
      "lang/ontology-as-code-conformance",
      "lang/capability-conformance",
      "lang/capability-semantics.edn",
      "lang/elaboration-pipeline.edn",
      "lang/typed-mts-osdk-conformance",
      "docs/lang/ontology-as-code.md",
      "lang/compat/murakumo/infer/chat_route.kotoba",
    ],
  },
  {
    id: "sonzai-osdk",
    commands: [["node", "--test", "tools/sonzai-sdk.test.mts", "tools/sonzai-codegen.test.mts"]],
    inputs: [
      "tools/sonzai-sdk.mts",
      "tools/sonzai-sdk.test.mts",
      "tools/sonzai-codegen.mts",
      "tools/sonzai-codegen.test.mts",
      "lang/sonzai.kotoba",
      "lang/stack-maturity-ontology.kotoba",
      "lang/ontology-as-code.kotoba",
      "docs/lang/ontology-as-code.md",
    ],
  },
  {
    id: "kotoba-tools",
    commands: [
      [
        "node",
        "--test",
        "tools/kotoba-fmt-lint.test.mts",
        "tools/kotoba-pkg-registry.test.mts",
        "tools/kotoba-async-io-host.test.mts",
        "tools/kotoba-d6-slo-kit.test.mts",
      ],
    ],
    inputs: [
      "tools/kotoba-fmt-lint.mts",
      "tools/kotoba-fmt-lint.test.mts",
      "tools/kotoba-pkg-registry.mts",
      "tools/kotoba-pkg-registry.test.mts",
      "tools/kotoba-async-io-host.mts",
      "tools/kotoba-async-io-host.test.mts",
      "tools/kotoba-d6-slo-kit.mts",
      "tools/kotoba-d6-slo-kit.test.mts",
    ],
  },
  {
    id: "research-portfolio-osdk",
    commands: [["node", "--test", "docs/research-portfolio-osdk/research-portfolio.test.mts"]],
    inputs: ["docs/research-portfolio-osdk", "lang/research-portfolio-ontology.kotoba"],
  },
  {
    id: "stack-maturity-osdk",
    commands: [
      [
        "node",
        "--test",
        "docs/stack-maturity-osdk/gap-toc.test.mts",
        "docs/stack-maturity-osdk/generated-conformance.test.mts",
        "docs/stack-maturity-osdk/maturity.test.mts",
        "docs/stack-maturity-osdk/network-maturity.test.mts",
      ],
    ],
    inputs: [
      "docs/stack-maturity-osdk",
      "lang/stack-maturity-ontology.kotoba",
      "lang/aiueos-aosp-compat-ontology.kotoba",
      "lang/awai-network-protocol-ontology.kotoba",
    ],
  },
];

export const ALL_TARGET_IDS: readonly TargetId[] = TEST_TARGETS.map((t) => t.id);

export const SHARED_FULL_FALLBACK_TRIGGERS: readonly string[] = [
  "package.json",
  "package-lock.json",
  ".awai/ci.json",
  ".github/workflows/static-ratchets-gj.yml",
  "scripts/affected-tests-cache.mts",
  "contracts/ratchet-baseline.json",
];

const SHARED_TRIGGER_SET = new Set(SHARED_FULL_FALLBACK_TRIGGERS);
const DOCS_ONLY_FILES = new Set([
  "CONTRIBUTING.md",
  "README.md",
  "GOVERNANCE.md",
  "AGENTS.md",
  ".github/pull_request_template.md",
]);
const IGNORED_WALK_DIRS = new Set([".git", "node_modules", ".agent-output", ".cache"]);

export interface SelectionResult {
  readonly mode: "selected" | "full-fallback";
  readonly reason: string;
  readonly targets: readonly TargetId[];
  readonly unmatchedFiles: readonly string[];
  readonly sharedTriggerFiles: readonly string[];
}

export interface InputFileDigest {
  readonly path: string;
  readonly sha256: string;
  readonly bytes: number;
}

export interface TargetCacheKey {
  readonly schema: typeof AFFECTED_CACHE_KEY_SCHEMA;
  readonly targetId: TargetId;
  readonly nodeMajor: string;
  readonly cacheKey: string;
  readonly inputCount: number;
  readonly inputs: readonly InputFileDigest[];
}

export interface CacheEntry {
  readonly schema: typeof AFFECTED_CACHE_ENTRY_SCHEMA;
  readonly targetId: TargetId;
  readonly cacheKey: string;
  readonly status: "pass" | "fail";
  readonly commands: readonly (readonly string[])[];
  readonly recordedAt: string;
  readonly wallClockMs: "unmeasured";
}

export interface CacheLookupResult {
  readonly hit: boolean;
  readonly reason:
    | "cache-hit"
    | "cache-miss"
    | "cache-corrupt"
    | "cache-key-mismatch"
    | "cache-not-passing";
  readonly entry?: CacheEntry;
}

function normalizeRelPath(p: string): string {
  return p.replaceAll("\\", "/").replace(/^\.\//, "").replace(/\/+$/, "");
}

function pathMatchesInput(file: string, input: string): boolean {
  const normFile = normalizeRelPath(file);
  const normInput = normalizeRelPath(input);
  return normFile === normInput || normFile.startsWith(`${normInput}/`);
}

function isDocsOnlyFile(file: string): boolean {
  const norm = normalizeRelPath(file);
  if (DOCS_ONLY_FILES.has(norm)) return true;
  if (!norm.startsWith("docs/") || !norm.endsWith(".md")) return false;
  if (norm === "docs/lang/ontology-as-code.md") return false;
  if (norm.startsWith("docs/research-portfolio-osdk/") || norm.startsWith("docs/stack-maturity-osdk/")) {
    return false;
  }
  return true;
}

function fullFallback(
  reason: string,
  unmatchedFiles: readonly string[] = [],
  sharedTriggerFiles: readonly string[] = [],
): SelectionResult {
  return {
    mode: "full-fallback",
    reason,
    targets: [...ALL_TARGET_IDS],
    unmatchedFiles: [...unmatchedFiles].sort(),
    sharedTriggerFiles: [...sharedTriggerFiles].sort(),
  };
}

/**
 * Deterministically maps changed files to the minimal required test targets.
 * Fails safely to the full target list for null/empty input, shared triggers, or unknown paths.
 */
export function selectAffectedTargets(changedFiles: readonly string[] | null | undefined): SelectionResult {
  if (!changedFiles || changedFiles.length === 0) {
    return fullFallback("diff-empty-or-unavailable");
  }

  const normalized = [...new Set(changedFiles.map(normalizeRelPath).filter((p) => p.length > 0))].sort();
  if (normalized.length === 0) {
    return fullFallback("diff-empty-or-unavailable");
  }

  const sharedHit = normalized.filter((f) => SHARED_TRIGGER_SET.has(f));
  if (sharedHit.length > 0) {
    return fullFallback("shared-trigger-changed", [], sharedHit);
  }

  const selectedSet = new Set<TargetId>();
  const unmatched: string[] = [];

  for (const file of normalized) {
    const matchedTargets = TEST_TARGETS.filter((t) => t.inputs.some((inp) => pathMatchesInput(file, inp)));
    if (matchedTargets.length > 0) {
      for (const t of matchedTargets) selectedSet.add(t.id);
    } else if (isDocsOnlyFile(file)) {
      selectedSet.add("static-ratchets");
    } else {
      unmatched.push(file);
    }
  }

  if (unmatched.length > 0) {
    return fullFallback("unmapped-file-changed", unmatched, []);
  }

  // Always run static ratchets because ADR-0093 and line-cap checks scan the whole repo.
  selectedSet.add("static-ratchets");

  return {
    mode: "selected",
    reason: "all-files-mapped",
    targets: ALL_TARGET_IDS.filter((id) => selectedSet.has(id)),
    unmatchedFiles: [],
    sharedTriggerFiles: [],
  };
}

/**
 * Computes changed paths between merge-base(base, head) and head, treating renames as both paths.
 * Returns null on any git error so callers fail safely to the full target list.
 */
export function changedPathsFromGit(base: string, head: string, cwd: string): string[] | null {
  try {
    const mergeBases = execFileSync("git", ["merge-base", "--all", base, head], {
      cwd,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    })
      .trim()
      .split("\n")
      .filter((line) => line.length > 0);
    if (mergeBases.length !== 1 || !/^[a-f0-9]{40}$/.test(mergeBases[0]!)) {
      return null;
    }
    const raw = execFileSync(
      "git",
      ["diff", "--name-only", "--no-renames", "--no-ext-diff", "-z", mergeBases[0]!, head, "--"],
      { cwd, encoding: "buffer", stdio: ["ignore", "pipe", "pipe"] },
    );
    return new TextDecoder("utf-8", { fatal: true })
      .decode(raw)
      .split("\0")
      .filter((p) => p.length > 0)
      .sort();
  } catch {
    return null;
  }
}

function collectInputFiles(root: string, relEntry: string, out: Set<string>): void {
  const norm = normalizeRelPath(relEntry);
  const abs = join(root, norm);
  if (!existsSync(abs)) {
    out.add(norm);
    return;
  }
  let entries: ReturnType<typeof readdirSync> | null = null;
  try {
    entries = readdirSync(abs, { withFileTypes: true });
  } catch {
    out.add(norm);
    return;
  }
  for (const ent of entries) {
    if (typeof ent === "string") continue;
    if (IGNORED_WALK_DIRS.has(ent.name)) continue;
    const childRel = `${norm}/${ent.name}`;
    if (ent.isDirectory()) collectInputFiles(root, childRel, out);
    else if (ent.isFile()) out.add(childRel);
  }
}

function sha256Bytes(data: Uint8Array | string): string {
  return createHash("sha256").update(data).digest("hex");
}

function getTargetDef(targetId: TargetId): TestTargetDef {
  const found = TEST_TARGETS.find((t) => t.id === targetId);
  if (!found) {
    throw new Error(`Unknown test target id: ${String(targetId)}`);
  }
  return found;
}

/**
 * Computes a deterministic SHA-256 content-hash cache key for a test target.
 */
export function computeTargetCacheKey(
  root: string,
  targetId: TargetId,
  options: { readonly nodeMajor?: string; readonly inputOverrides?: readonly string[] } = {},
): TargetCacheKey {
  const absRoot = resolve(root);
  const def = getTargetDef(targetId);
  const nodeMajor = options.nodeMajor ?? process.versions.node.split(".")[0]!;
  const declaredInputs = options.inputOverrides ?? def.inputs;

  const expanded = new Set<string>();
  for (const inp of declaredInputs) {
    collectInputFiles(absRoot, inp, expanded);
  }

  const inputs: InputFileDigest[] = [];
  for (const rel of [...expanded].sort()) {
    const abs = join(absRoot, rel);
    if (!existsSync(abs)) {
      inputs.push({ path: rel, sha256: "MISSING", bytes: -1 });
      continue;
    }
    const buf = readFileSync(abs);
    inputs.push({ path: rel, sha256: sha256Bytes(buf), bytes: buf.byteLength });
  }

  const canonicalPayload = JSON.stringify({
    schema: AFFECTED_CACHE_KEY_SCHEMA,
    targetId,
    nodeMajor,
    commands: def.commands,
    inputs,
  });
  return {
    schema: AFFECTED_CACHE_KEY_SCHEMA,
    targetId,
    nodeMajor,
    cacheKey: sha256Bytes(canonicalPayload),
    inputCount: inputs.length,
    inputs,
  };
}

function cacheEntryPath(cacheDir: string, targetId: TargetId): string {
  return join(resolve(cacheDir), `${targetId}.json`);
}

export function lookupCacheEntry(cacheDir: string, targetId: TargetId, cacheKey: string): CacheLookupResult {
  const filePath = cacheEntryPath(cacheDir, targetId);
  if (!existsSync(filePath)) {
    return { hit: false, reason: "cache-miss" };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(filePath, "utf8"));
  } catch {
    return { hit: false, reason: "cache-corrupt" };
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return { hit: false, reason: "cache-corrupt" };
  }
  const entry = parsed as Partial<CacheEntry>;
  if (entry.schema !== AFFECTED_CACHE_ENTRY_SCHEMA || entry.targetId !== targetId || typeof entry.cacheKey !== "string") {
    return { hit: false, reason: "cache-corrupt" };
  }
  if (entry.cacheKey !== cacheKey) {
    return { hit: false, reason: "cache-key-mismatch" };
  }
  if (entry.status !== "pass") {
    return { hit: false, reason: "cache-not-passing" };
  }
  return { hit: true, reason: "cache-hit", entry: entry as CacheEntry };
}

export function writeCacheEntry(cacheDir: string, entry: CacheEntry): void {
  if (entry.status !== "pass") {
    throw new Error(`Refusing to cache non-passing entry for target '${entry.targetId}'`);
  }
  const filePath = cacheEntryPath(cacheDir, entry.targetId);
  mkdirSync(dirname(filePath), { recursive: true });
  writeFileSync(filePath, `${JSON.stringify(entry, null, 2)}\n`, "utf8");
}

export interface TargetRunOutcome {
  readonly targetId: TargetId;
  readonly cacheKey: string;
  readonly cacheReason: CacheLookupResult["reason"] | "cache-disabled";
  readonly executed: boolean;
  readonly ok: boolean;
  readonly wallClockMs: "unmeasured";
}

export function runCli(argv: readonly string[]): {
  readonly exitCode: number;
  readonly selection: SelectionResult;
  readonly outcomes: readonly TargetRunOutcome[];
} {
  let mode: "select" | "run" = "select";
  let useCache = true;
  let json = false;
  let root = process.cwd();
  let cacheDirArg: string | null = null;
  let baseRef: string | null = null;
  let headRef: string | null = null;
  const explicitFiles: string[] = [];

  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i]!;
    if (a === "--select") mode = "select";
    else if (a === "--run") mode = "run";
    else if (a === "--no-cache") useCache = false;
    else if (a === "--json") json = true;
    else if (a === "--root") root = resolve(argv[++i] ?? "");
    else if (a === "--cache-dir") cacheDirArg = resolve(argv[++i] ?? "");
    else if (a === "--base") baseRef = argv[++i] ?? null;
    else if (a === "--head") headRef = argv[++i] ?? null;
    else if (a === "--file") explicitFiles.push(argv[++i] ?? "");
    else if (a === "--files") explicitFiles.push(...(argv[++i] ?? "").split(",").filter((s) => s.length > 0));
    else throw new Error(`Unknown argument: ${a}`);
  }

  const changedFiles =
    explicitFiles.length > 0
      ? explicitFiles
      : baseRef && headRef
        ? changedPathsFromGit(baseRef, headRef, root)
        : null;
  const selection = selectAffectedTargets(changedFiles);
  const cacheDir = cacheDirArg ?? join(root, DEFAULT_CACHE_REL_DIR);
  const outcomes: TargetRunOutcome[] = [];
  let failed = false;

  if (mode === "run") {
    for (const targetId of selection.targets) {
      const keyObj = computeTargetCacheKey(root, targetId);
      const lookup = useCache ? lookupCacheEntry(cacheDir, targetId, keyObj.cacheKey) : null;
      if (lookup?.hit) {
        outcomes.push({
          targetId,
          cacheKey: keyObj.cacheKey,
          cacheReason: "cache-hit",
          executed: false,
          ok: true,
          wallClockMs: "unmeasured",
        });
        continue;
      }
      const def = getTargetDef(targetId);
      let targetOk = true;
      for (const cmd of def.commands) {
        const bin = cmd[0] === "node" ? process.execPath : cmd[0]!;
        const proc = spawnSync(bin, cmd.slice(1), { cwd: root, stdio: json ? "pipe" : "inherit" });
        if (proc.status !== 0) {
          targetOk = false;
          break;
        }
      }
      if (targetOk && useCache) {
        writeCacheEntry(cacheDir, {
          schema: AFFECTED_CACHE_ENTRY_SCHEMA,
          targetId,
          cacheKey: keyObj.cacheKey,
          status: "pass",
          commands: def.commands,
          recordedAt: new Date().toISOString(),
          wallClockMs: "unmeasured",
        });
      }
      if (!targetOk) failed = true;
      outcomes.push({
        targetId,
        cacheKey: keyObj.cacheKey,
        cacheReason: lookup ? lookup.reason : "cache-disabled",
        executed: true,
        ok: targetOk,
        wallClockMs: "unmeasured",
      });
    }
  }

  const output = { mode, selection, outcomes };
  if (json) {
    console.log(JSON.stringify(output, null, 2));
  } else {
    console.log(`mode=${selection.mode} reason=${selection.reason} targets=${selection.targets.join(",")}`);
    for (const row of outcomes) {
      console.log(`  ${row.ok ? "PASS" : "FAIL"} ${row.targetId} cache=${row.cacheReason} key=${row.cacheKey.slice(0, 12)}`);
    }
  }

  return { exitCode: failed ? 1 : 0, selection, outcomes };
}

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  process.exit(runCli(process.argv.slice(2)).exitCode);
}
