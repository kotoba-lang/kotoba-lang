/**
 * Unit tests for affected-tests selector & SHA-256 input-hash cache (KOTOBA-1106 / AWAI-4729 §7.2).
 */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

import {
  AFFECTED_CACHE_ENTRY_SCHEMA,
  AFFECTED_CACHE_KEY_SCHEMA,
  ALL_TARGET_IDS,
  computeTargetCacheKey,
  lookupCacheEntry,
  selectAffectedTargets,
  writeCacheEntry,
  type CacheEntry,
} from "./affected-tests-cache.mts";

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = join(here, "..");
const cliPath = join(here, "affected-tests-cache.mts");

function makeTempDir(files: Readonly<Record<string, string>>): string {
  const dir = mkdtempSync(join(tmpdir(), "kotoba-affected-cache-"));
  for (const [rel, content] of Object.entries(files)) {
    const abs = join(dir, rel);
    mkdirSync(dirname(abs), { recursive: true });
    writeFileSync(abs, content, "utf8");
  }
  return dir;
}

describe("affected-tests-cache — deterministic selector & SHA-256 cache", () => {
  it("selects minimal targets for scoped file changes while always retaining static-ratchets", () => {
    const research = selectAffectedTargets(["docs/research-portfolio-osdk/compute.mts"]);
    assert.equal(research.mode, "selected");
    assert.deepEqual(research.targets, ["static-ratchets", "research-portfolio-osdk"]);

    const perf = selectAffectedTargets(["tools/perf-contract-compile.mts"]);
    assert.equal(perf.mode, "selected");
    assert.deepEqual(perf.targets, ["static-ratchets", "perf-contract-compile"]);

    const docs = selectAffectedTargets(["CONTRIBUTING.md"]);
    assert.equal(docs.mode, "selected");
    assert.deepEqual(docs.targets, ["static-ratchets"]);

    const capFixture = selectAffectedTargets(["lang/capability-conformance/negative/expired_grant.edn"]);
    assert.equal(capFixture.mode, "selected");
    assert.deepEqual(capFixture.targets, ["static-ratchets", "golden-journeys-v1"]);

    const specMd = selectAffectedTargets(["docs/lang/ontology-as-code.md"]);
    assert.equal(specMd.mode, "selected");
    assert.deepEqual(specMd.targets, ["static-ratchets", "golden-journeys-v1", "sonzai-osdk"]);
  });

  it("fails safely to full test list on null, empty, unknown paths, and shared triggers", () => {
    for (const input of [null, undefined, []] as const) {
      const res = selectAffectedTargets(input);
      assert.equal(res.mode, "full-fallback");
      assert.equal(res.reason, "diff-empty-or-unavailable");
      assert.deepEqual(res.targets, ALL_TARGET_IDS);
    }

    const unknown = selectAffectedTargets(["unmapped/new-file.txt"]);
    assert.equal(unknown.mode, "full-fallback");
    assert.equal(unknown.reason, "unmapped-file-changed");
    assert.deepEqual(unknown.unmatchedFiles, ["unmapped/new-file.txt"]);
    assert.deepEqual(unknown.targets, ALL_TARGET_IDS);

    for (const trigger of ["package.json", ".awai/ci.json", "scripts/affected-tests-cache.mts", "contracts/ratchet-baseline.json"]) {
      const res = selectAffectedTargets([trigger]);
      assert.equal(res.mode, "full-fallback");
      assert.equal(res.reason, "shared-trigger-changed");
      assert.deepEqual(res.sharedTriggerFiles, [trigger]);
      assert.deepEqual(res.targets, ALL_TARGET_IDS);
    }
  });

  it("computes deterministic, order-invariant, byte-sensitive SHA-256 cache keys", () => {
    const dir = makeTempDir({
      "a/one.txt": "alpha\n",
      "a/two.txt": "beta\n",
      "b/three.txt": "gamma\n",
    });
    try {
      const k1 = computeTargetCacheKey(dir, "static-ratchets", {
        nodeMajor: "24",
        inputOverrides: ["a", "b/three.txt"],
      });
      const k2 = computeTargetCacheKey(dir, "static-ratchets", {
        nodeMajor: "24",
        inputOverrides: ["b/three.txt", "a"],
      });
      assert.equal(k1.schema, AFFECTED_CACHE_KEY_SCHEMA);
      assert.match(k1.cacheKey, /^[a-f0-9]{64}$/);
      assert.equal(k1.inputCount, 3);
      assert.equal(k1.cacheKey, k2.cacheKey);

      // Node major change invalidates cache key
      const kNode26 = computeTargetCacheKey(dir, "static-ratchets", {
        nodeMajor: "26",
        inputOverrides: ["a", "b/three.txt"],
      });
      assert.notEqual(k1.cacheKey, kNode26.cacheKey);

      // Single-byte content mutation invalidates cache key
      writeFileSync(join(dir, "a/two.txt"), "betb\n", "utf8");
      const kMutated = computeTargetCacheKey(dir, "static-ratchets", {
        nodeMajor: "24",
        inputOverrides: ["a", "b/three.txt"],
      });
      assert.notEqual(k1.cacheKey, kMutated.cacheKey);

      // Missing declared file is represented deterministically as MISSING (bytes=-1)
      const kMissing = computeTargetCacheKey(dir, "static-ratchets", {
        nodeMajor: "24",
        inputOverrides: ["a", "does-not-exist.txt"],
      });
      assert.ok(kMissing.inputs.some((i) => i.path === "does-not-exist.txt" && i.sha256 === "MISSING" && i.bytes === -1));
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("enforces fail-closed cache lookup (miss, hit, mismatch, corrupt, non-pass refusal)", () => {
    const dir = makeTempDir({});
    const cacheDir = join(dir, "cache");
    try {
      const key = "a".repeat(64);
      assert.deepEqual(lookupCacheEntry(cacheDir, "static-ratchets", key), {
        hit: false,
        reason: "cache-miss",
      });

      const passEntry: CacheEntry = {
        schema: AFFECTED_CACHE_ENTRY_SCHEMA,
        targetId: "static-ratchets",
        cacheKey: key,
        status: "pass",
        commands: [["node", "scripts/static-ratchets.mts", "--check"]],
        recordedAt: "2026-12-29T00:00:00.000Z",
        wallClockMs: "unmeasured",
      };
      writeCacheEntry(cacheDir, passEntry);

      const hit = lookupCacheEntry(cacheDir, "static-ratchets", key);
      assert.equal(hit.hit, true);
      assert.equal(hit.reason, "cache-hit");
      assert.equal(hit.entry?.wallClockMs, "unmeasured");

      const mismatch = lookupCacheEntry(cacheDir, "static-ratchets", "b".repeat(64));
      assert.equal(mismatch.hit, false);
      assert.equal(mismatch.reason, "cache-key-mismatch");

      assert.throws(
        () => writeCacheEntry(cacheDir, { ...passEntry, status: "fail" }),
        /Refusing to cache non-passing/,
      );

      // Corrupt JSON fails closed as cache-corrupt
      const entryFile = join(cacheDir, "static-ratchets.json");
      writeFileSync(entryFile, "{broken-json", "utf8");
      assert.equal(lookupCacheEntry(cacheDir, "static-ratchets", key).reason, "cache-corrupt");

      // Valid JSON with status != pass fails closed as cache-not-passing
      writeFileSync(entryFile, JSON.stringify({ ...passEntry, status: "fail" }), "utf8");
      assert.equal(lookupCacheEntry(cacheDir, "static-ratchets", key).reason, "cache-not-passing");
      assert.ok(readFileSync(entryFile, "utf8").includes("fail"));
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("runs CLI --select --file CONTRIBUTING.md --json cleanly against the repository", () => {
    const proc = spawnSync(
      process.execPath,
      [cliPath, "--select", "--file", "CONTRIBUTING.md", "--root", repoRoot, "--json"],
      { encoding: "utf8" },
    );
    assert.equal(proc.status, 0, proc.stderr || proc.stdout);
    const parsed = JSON.parse(proc.stdout);
    assert.equal(parsed.mode, "select");
    assert.equal(parsed.selection.mode, "selected");
    assert.deepEqual(parsed.selection.targets, ["static-ratchets"]);
    assert.deepEqual(parsed.outcomes, []);
  });
});
