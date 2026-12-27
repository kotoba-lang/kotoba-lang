import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

import {
  DEFAULT_BASELINE_REL_PATH,
  RATCHET_BASELINE_SCHEMA,
  RATCHET_IDS,
  RATCHET_REPORT_SCHEMA,
  buildInitialBaseline,
  compareAgainstBaseline,
  runAllRatchets,
  runCli,
  updateBaselineMonotonic,
  type RatchetBaseline,
} from "./static-ratchets.mts";

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = join(here, "..");
const cliPath = join(here, "static-ratchets.mts");

function makeTempFixture(files: Readonly<Record<string, string>>): string {
  const dir = mkdtempSync(join(tmpdir(), "kotoba-ratchets-"));
  for (const [rel, content] of Object.entries(files)) {
    const abs = join(dir, rel);
    mkdirSync(dirname(abs), { recursive: true });
    writeFileSync(abs, content, "utf8");
  }
  return dir;
}

describe("static-ratchets — canonical 7-ratchet suite", () => {
  it("exports the exact 7 canonical ratchet IDs from AWAI-4729 §7.3", () => {
    assert.deepEqual(RATCHET_IDS, [
      "ratchet-zero-sh-mjs",
      "ratchet-no-broad-find-grep-du",
      "ratchet-adr-0093-secrets-pii",
      "ratchet-sync-io-and-polling",
      "ratchet-max-file-lines",
      "ratchet-unapproved-runtime-dep",
      "ratchet-unmeasured-not-zero",
    ]);
  });

  it("passes --check and --check --json against the committed repo baseline", () => {
    const proc = spawnSync(process.execPath, [cliPath, "--check", "--json", "--root", repoRoot], { encoding: "utf8" });
    assert.equal(proc.status, 0, proc.stderr || proc.stdout);
    const report = JSON.parse(proc.stdout);
    assert.equal(report.schema, RATCHET_REPORT_SCHEMA);
    assert.equal(report.ok, true);
    assert.equal(report.totals.ratchetsChecked, 7);
    assert.equal(report.totals.ratchetsPassed, 7);
    assert.equal(report.totals.violationCount, 0);
    const baseline = JSON.parse(readFileSync(join(repoRoot, DEFAULT_BASELINE_REL_PATH), "utf8")) as RatchetBaseline;
    assert.equal(baseline.schema, RATCHET_BASELINE_SCHEMA);
    assert.equal(baseline.ratchets["ratchet-unapproved-runtime-dep"].mode, "hard-deny");
  });

  it("catches new .sh / .mjs scripts and rejects additions", () => {
    const dir = makeTempFixture({ "scripts/legacy.mjs": "export const x = 1;\n" });
    try {
      const base = buildInitialBaseline(runAllRatchets(dir));
      assert.equal(base.ratchets["ratchet-zero-sh-mjs"].count, 1);
      writeFileSync(join(dir, "scripts/new.sh"), "echo hi\n", "utf8");
      const cmp = compareAgainstBaseline(runAllRatchets(dir), base);
      assert.equal(cmp.ok, false);
      assert.ok(cmp.violations.some((v) => v.ratchetId === "ratchet-zero-sh-mjs" && v.file === "scripts/new.sh"));
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("flags standalone find/du/grep/egrep/fgrep while ignoring .find() and git grep", () => {
    const dir = makeTempFixture({
      "scripts/ok.mts": "const xs = [1, 2].find((v) => v === 1);\nspawnSync(\"git\", [\"grep\", \"foo\"]);\n",
      ".github/workflows/ok.yml": "jobs:\n  a:\n    steps:\n      - run: git grep foo\n      - run: |\n          # grep ignored comment\n          rg foo src/\n",
    });
    try {
      const clean = runAllRatchets(dir);
      assert.equal(clean["ratchet-no-broad-find-grep-du"].count, 0);

      writeFileSync(
        join(dir, ".github/workflows/bad.yml"),
        "jobs:\n  a:\n    steps:\n      - run: |\n          x=$(find . -name '*.ts')\n          grep foo bar\n",
        "utf8",
      );
      writeFileSync(join(dir, "scripts/bad.mts"), "execSync(\"du -sh .\");\n", "utf8");
      const bad = runAllRatchets(dir);
      assert.equal(bad["ratchet-no-broad-find-grep-du"].count, 3);
      assert.equal(bad["ratchet-no-broad-find-grep-du"].perFile[".github/workflows/bad.yml"], 2);
      assert.equal(bad["ratchet-no-broad-find-grep-du"].perFile["scripts/bad.mts"], 1);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("flags ADR-0093 private text/secrets/PII while allowing placeholder domains", () => {
    const dir = makeTempFixture({
      "docs/clean.md": "Contact owner@example.com or bot@kotoba-lang.org\n",
    });
    try {
      assert.equal(runAllRatchets(dir)["ratchet-adr-0093-secrets-pii"].count, 0);
      const fakePem = ["-----BEGIN", " PRIVATE KEY-----"].join("");
      const fakeGh = ["ghp_", "0123456789abcdef012345"].join("");
      writeFileSync(join(dir, "docs/leak.md"), `${fakePem}\n${fakeGh}\n/Users/alice/secret\nreal.person@corp-domain.io\n`, "utf8");
      const scan = runAllRatchets(dir)["ratchet-adr-0093-secrets-pii"];
      assert.equal(scan.count, 4);
      assert.equal(scan.perFile["docs/leak.md"], 4);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("flags sync I/O and setInterval in runtime dirs while excluding scripts/ and *.test.mts", () => {
    const dir = makeTempFixture({
      "scripts/cli.mts": "readFileSync('a');\nsetInterval(() => {}, 1000);\n",
      "src/app.test.mts": "readFileSync('a');\n",
      "src/handler.mts": "import { readFileSync } from 'node:fs';\nexport const ok = true;\n",
    });
    try {
      assert.equal(runAllRatchets(dir)["ratchet-sync-io-and-polling"].count, 0);
      writeFileSync(join(dir, "src/handler.mts"), "import { readFileSync } from 'node:fs';\nconst d = readFileSync('x');\nsetInterval(() => {}, 500);\n", "utf8");
      const scan = runAllRatchets(dir)["ratchet-sync-io-and-polling"];
      assert.equal(scan.count, 2);
      assert.equal(scan.perFile["src/handler.mts"], 2);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("enforces max-file-lines cap and rejects growth of already-pinned files", () => {
    const dir = makeTempFixture({
      "tools/big.mts": "const x = 1;\n".repeat(805),
      "tools/generated.mts": "// DO NOT EDIT BY HAND\n" + "const y = 1;\n".repeat(900),
    });
    try {
      const base = buildInitialBaseline(runAllRatchets(dir));
      assert.equal(base.ratchets["ratchet-max-file-lines"].count, 1);
      assert.equal(base.ratchets["ratchet-max-file-lines"].perFile["tools/big.mts"], 805);

      writeFileSync(join(dir, "tools/big.mts"), "const x = 1;\n".repeat(806), "utf8");
      const grown = compareAgainstBaseline(runAllRatchets(dir), base);
      assert.equal(grown.ok, false);
      assert.ok(grown.violations.some((v) => v.ratchetId === "ratchet-max-file-lines" && v.kind === "file-increase"));

      writeFileSync(join(dir, "tools/big.mts"), "const x = 1;\n".repeat(805), "utf8");
      writeFileSync(join(dir, "tools/new-big.mts"), "const z = 1;\n".repeat(801), "utf8");
      const added = compareAgainstBaseline(runAllRatchets(dir), base);
      assert.equal(added.ok, false);
      assert.ok(added.violations.some((v) => v.ratchetId === "ratchet-max-file-lines" && v.kind === "new-file"));
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("hard-denies Hermes dependencies and rejects unapproved package.json additions", () => {
    const dir = makeTempFixture({
      "package.json": JSON.stringify({ name: "tmp", dependencies: { "@noble/hashes": "^2.4.0" } }),
    });
    try {
      const base = buildInitialBaseline(runAllRatchets(dir));
      writeFileSync(join(dir, "package.json"), JSON.stringify({ name: "tmp", dependencies: { "@noble/hashes": "^2.4.0", "left-pad": "1.0.0" } }));
      const unapproved = compareAgainstBaseline(runAllRatchets(dir, { approvedDeps: base.ratchets["ratchet-unapproved-runtime-dep"].approvedDeps }), base);
      assert.equal(unapproved.ok, false);
      assert.ok(unapproved.violations.some((v) => v.kind === "unapproved-dep"));

      const hermesPkg = ["herm", "es-engine"].join("");
      writeFileSync(join(dir, "package.json"), JSON.stringify({ name: "tmp", dependencies: { "@noble/hashes": "^2.4.0", [hermesPkg]: "1.0.0" } }));
      const initRes = runCli(["--init-baseline", "--root", dir, "--baseline", join(dir, "baseline.json")]);
      assert.equal(initRes.exitCode, 1);
      assert.ok(initRes.report.violations.some((v) => v.kind === "hard-deny"));
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("flags unmeasured/metric coercion to 0 or pass while allowing plain graph counters", () => {
    const dir = makeTempFixture({
      "docs/graph.mts": "const deg = inDeg.get(v) ?? 0;\nconst status = res.statusCode ?? 0;\n",
    });
    try {
      assert.equal(runAllRatchets(dir)["ratchet-unmeasured-not-zero"].count, 0);
      writeFileSync(join(dir, "docs/bad.mts"), "const x = cfr ?? 0;\nconst y = val === 'unmeasured' ? 'pass' : val;\n", "utf8");
      const scan = runAllRatchets(dir)["ratchet-unmeasured-not-zero"];
      assert.equal(scan.count, 2);
      assert.equal(scan.perFile["docs/bad.mts"], 2);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("updates baseline monotonically on decrease, promotes to hard-deny at 0, and refuses increases", () => {
    const dir = makeTempFixture({
      "scripts/legacy.mjs": "export const a = 1;\n",
      "package.json": JSON.stringify({ name: "tmp", dependencies: {} }),
    });
    const baselinePath = join(dir, "contracts/ratchet-baseline.json");
    try {
      assert.equal(runCli(["--init-baseline", "--root", dir, "--baseline", baselinePath]).exitCode, 0);
      const before = readFileSync(baselinePath, "utf8");

      // Regression refuses update and leaves baseline file untouched
      writeFileSync(join(dir, "scripts/extra.sh"), "echo bad\n", "utf8");
      const failUpd = runCli(["--update-baseline", "--root", dir, "--baseline", baselinePath]);
      assert.equal(failUpd.exitCode, 1);
      assert.equal(failUpd.report.updatedBaseline, false);
      assert.equal(readFileSync(baselinePath, "utf8"), before);

      // Removing both legacy and extra lowers count to 0 and promotes to hard-deny
      rmSync(join(dir, "scripts/extra.sh"));
      rmSync(join(dir, "scripts/legacy.mjs"));
      const passUpd = runCli(["--update-baseline", "--root", dir, "--baseline", baselinePath]);
      assert.equal(passUpd.exitCode, 0);
      assert.equal(passUpd.report.updatedBaseline, true);
      const updated = JSON.parse(readFileSync(baselinePath, "utf8")) as RatchetBaseline;
      assert.equal(updated.ratchets["ratchet-zero-sh-mjs"].count, 0);
      assert.equal(updated.ratchets["ratchet-zero-sh-mjs"].mode, "hard-deny");

      // Verify helper agrees
      const helper = updateBaselineMonotonic(runAllRatchets(dir), updated);
      assert.equal(helper.ok, true);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
