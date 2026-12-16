import assert from "node:assert/strict";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

import { generateSonzaiArtifacts, runCodegenCli } from "./sonzai-codegen.mts";
import { isValidCidV1 } from "./sonzai-sdk.mts";

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = join(here, "..");

describe("Sonzai OaC Codegen Driver — Design / Implementation / Test Generation", () => {
  it("passes --check with zero drift on repository artifacts and stamps valid Ontology CIDs", () => {
    const res = runCodegenCli(["--check"], repoRoot);
    assert.equal(res.exitCode, 0);
    assert.equal(res.driftedPaths.length, 0);
    assert.equal(res.checkedPaths.length, 3);
    assert.equal(isValidCidV1(res.sonzaiCid), true);
    assert.equal(isValidCidV1(res.maturityCid), true);

    const out = generateSonzaiArtifacts(repoRoot);
    for (const art of out.artifacts) {
      const disk = readFileSync(join(repoRoot, art.relativePath), "utf8");
      assert.equal(disk, art.content);
      assert.ok(disk.includes("DO NOT EDIT BY HAND"));
    }
    assert.ok(out.artifacts[0]!.content.includes(res.sonzaiCid));
    assert.ok(out.artifacts[1]!.content.includes(res.maturityCid));
    assert.ok(out.artifacts[2]!.content.includes(res.sonzaiCid));
    assert.ok(out.artifacts[2]!.content.includes(res.maturityCid));
  });

  it("regenerates byte-identical artifacts via --write and fails closed on manual drift in any generated layer", () => {
    const tmpRoot = mkdtempSync(join(tmpdir(), "sonzai-codegen-drift-"));
    try {
      mkdirSync(join(tmpRoot, "lang"), { recursive: true });
      cpSync(join(repoRoot, "lang/sonzai.kotoba"), join(tmpRoot, "lang/sonzai.kotoba"));
      cpSync(join(repoRoot, "lang/stack-maturity-ontology.kotoba"), join(tmpRoot, "lang/stack-maturity-ontology.kotoba"));

      // Missing files fail --check closed
      const missingRes = runCodegenCli(["--check", "--root", tmpRoot]);
      assert.equal(missingRes.exitCode, 1);
      assert.equal(missingRes.driftedPaths.length, 3);

      // --write produces all 3 artifacts and passes --check
      const writeRes = runCodegenCli(["--write", "--root", tmpRoot]);
      assert.equal(writeRes.exitCode, 0);
      const cleanCheck = runCodegenCli(["--check", "--root", tmpRoot]);
      assert.equal(cleanCheck.exitCode, 0);
      assert.equal(cleanCheck.driftedPaths.length, 0);

      // Mutating each generated target individually fails --check with exact path
      for (const relPath of cleanCheck.checkedPaths) {
        const abs = join(tmpRoot, relPath);
        const orig = readFileSync(abs, "utf8");
        writeFileSync(abs, `${orig}\n// deliberate drift\n`, "utf8");
        const driftRes = runCodegenCli(["--check", "--root", tmpRoot]);
        assert.equal(driftRes.exitCode, 1, `Expected exitCode 1 when ${relPath} drifted`);
        assert.deepEqual(driftRes.driftedPaths, [relPath]);
        writeFileSync(abs, orig, "utf8");
      }
    } finally {
      rmSync(tmpRoot, { recursive: true, force: true });
    }
  });
});
