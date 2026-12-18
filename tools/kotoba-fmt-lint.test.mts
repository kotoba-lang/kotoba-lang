import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

import {
  DEFAULT_MAX_NESTING_DEPTH,
  DIAGNOSTIC_CODES,
  DIAGNOSTIC_REGISTRY,
  DIAGNOSTIC_SOURCE,
  KOTOBA_DIAG_REGISTRY_SCHEMA,
  KOTOBA_FMT_LINT_SCHEMA,
  formatKotoba,
  getDiagnosticRegistryEntry,
  lintKotoba,
  runCli,
  severityToLspCode,
  type BatchLintReport,
  type DiagnosticCode,
  type LintDiagnostic,
} from "./kotoba-fmt-lint.mts";

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const NATIVE_LANG_DIR = join(REPO_ROOT, "native", "src", "kotoba", "lang");

function assertValidLspDiagnostic(d: LintDiagnostic): void {
  assert.ok(DIAGNOSTIC_CODES.includes(d.code), `Unknown code: ${d.code}`);
  assert.ok(d.severity === "error" || d.severity === "warn" || d.severity === "info");
  assert.equal(d.lspSeverity, severityToLspCode(d.severity));
  assert.equal(d.source, DIAGNOSTIC_SOURCE);
  assert.ok(Number.isInteger(d.range.start.line) && d.range.start.line >= 0);
  assert.ok(Number.isInteger(d.range.start.character) && d.range.start.character >= 0);
  assert.ok(Number.isInteger(d.range.end.line) && d.range.end.line >= d.range.start.line);
  assert.ok(Number.isInteger(d.range.end.character) && d.range.end.character >= 0);
  if (d.range.end.line === d.range.start.line) {
    assert.ok(d.range.end.character >= d.range.start.character);
  }
  assert.ok(d.message.length > 0);
  assert.ok(d.hint.length > 0);
}

function codesOf(diagnostics: readonly LintDiagnostic[]): DiagnosticCode[] {
  return diagnostics.map((d) => d.code);
}

describe("Kotoba Diagnostic Code Registry (KTB-L001..KTB-L008)", () => {
  it("exposes all 8 stable diagnostic codes with unique keys and valid LSP severities", () => {
    assert.equal(DIAGNOSTIC_REGISTRY.length, 8);
    assert.deepEqual(DIAGNOSTIC_CODES, [
      "KTB-L001",
      "KTB-L002",
      "KTB-L003",
      "KTB-L004",
      "KTB-L005",
      "KTB-L006",
      "KTB-L007",
      "KTB-L008",
    ]);

    const keys = new Set<string>();
    const severities = new Set<string>();
    for (const entry of DIAGNOSTIC_REGISTRY) {
      assert.equal(getDiagnosticRegistryEntry(entry.code), entry);
      assert.equal(entry.lspSeverity, severityToLspCode(entry.severity));
      assert.ok(entry.kotobaKey.startsWith(":ktb/"));
      assert.ok(!keys.has(entry.kotobaKey));
      keys.add(entry.kotobaKey);
      severities.add(entry.severity);
      assert.ok(entry.title.length > 0);
      assert.ok(entry.description.length > 0);
      assert.ok(entry.defaultHint.length > 0);
    }
    assert.ok(severities.has("error"));
    assert.ok(severities.has("warn"));
    assert.ok(severities.has("info"));
  });

  it("emits machine-readable registry JSON via --registry --json", () => {
    const res = runCli(["--registry", "--json"]);
    assert.equal(res.exitCode, 0);
    const parsed = JSON.parse(res.stdout) as {
      schema: string;
      count: number;
      diagnostics: readonly unknown[];
    };
    assert.equal(parsed.schema, KOTOBA_DIAG_REGISTRY_SCHEMA);
    assert.equal(parsed.count, 8);
    assert.equal(parsed.diagnostics.length, 8);
  });
});

describe("Kotoba Canonical S-Expression Formatter (formatKotoba)", () => {
  it("applies consistent 2-space indentation to special forms and is strictly idempotent", () => {
    const messy = [
      "",
      "  (module   kotoba.sample.fmt   ",
      "     (:export   [calc   dispatch]))  ",
      "",
      "",
      "",
      "(defn   calc  [x  :i64  y  :i64]  :i64  ",
      "      (let   [sum   (+   x   y)",
      "    diff (- x y)]",
      "   (if   (>   sum   0)",
      "        (do",
      "     (loop [i 0 acc sum]",
      "             (if (>= i 2)",
      "           acc",
      "        (recur (+ i 1) (+ acc diff)))))",
      "      (cond",
      "          (= sum 0) 0",
      "       :else (- 0 sum)))))   ",
      "",
      "(defn- dispatch [tag :keyword] :i64",
      "    (letfn [(helper [n :i64] :i64 (+ n 1))]",
      "       (match tag",
      "    :one (helper 0)",
      "        :two (helper 1))))",
      "",
      "",
    ].join("\r\n");

    const once = formatKotoba(messy);
    const twice = formatKotoba(once);
    assert.equal(once, twice, "formatKotoba must be strictly idempotent");

    const expected = [
      "(module kotoba.sample.fmt",
      "  (:export [calc dispatch]))",
      "",
      "(defn calc [x :i64 y :i64] :i64",
      "  (let [sum (+ x y)",
      "        diff (- x y)]",
      "    (if (> sum 0)",
      "      (do",
      "        (loop [i 0 acc sum]",
      "          (if (>= i 2)",
      "            acc",
      "            (recur (+ i 1) (+ acc diff)))))",
      "      (cond",
      "        (= sum 0) 0",
      "        :else (- 0 sum)))))",
      "",
      "(defn- dispatch [tag :keyword] :i64",
      "  (letfn [(helper [n :i64] :i64 (+ n 1))]",
      "    (match tag",
      "      :one (helper 0)",
      "      :two (helper 1))))",
      "",
    ].join("\n");

    assert.equal(once, expected);
    assert.ok(once.endsWith("\n") && !once.endsWith("\n\n"));
    assert.ok(!once.includes("\r"));
  });

  it("preserves line comments, nested block comments, and exact string literals untouched", () => {
    const src = [
      ";; Top header comment   ",
      "#| Block comment with   (unformatted   spacing) and #| nested |# comment |#",
      "(ns kotoba.sample.strings",
      "  (:export [banner]))",
      "",
      "(defn banner [] :string ;; inline trailing comment   ",
      '  "  keep   internal   spaces  ( ) ; not a comment \\"escaped\\"\n    second line   preserved  ")',
      "",
    ].join("\n");

    const formatted = formatKotoba(src);
    assert.equal(formatKotoba(formatted), formatted);
    assert.ok(formatted.includes(";; Top header comment\n"));
    assert.ok(formatted.includes("#| Block comment with   (unformatted   spacing) and #| nested |# comment |#"));
    assert.ok(formatted.includes(";; inline trailing comment\n"));
    assert.ok(
      formatted.includes(
        '"  keep   internal   spaces  ( ) ; not a comment \\"escaped\\"\n    second line   preserved  "',
      ),
    );
  });

  it("handles empty input cleanly", () => {
    assert.equal(formatKotoba(""), "");
    assert.equal(formatKotoba("   \n\n  \t \n"), "");
  });
});

describe("Kotoba Static Capability, Effect & Hygiene Linter (KTB-L001..KTB-L008)", () => {
  it("KTB-L001: detects unbalanced delimiters, mismatched closers, unclosed strings, and block comments", () => {
    const unbalanced = lintKotoba("(defn broken [x :i64] :i64 (+ x 1)\n");
    assert.ok(codesOf(unbalanced.diagnostics).includes("KTB-L001"));
    assert.equal(unbalanced.ok, false);
    unbalanced.diagnostics.forEach(assertValidLspDiagnostic);

    const mismatched = lintKotoba("(defn bad [x :i64) :i64 x)\n");
    assert.ok(codesOf(mismatched.diagnostics).includes("KTB-L001"));

    const extraCloser = lintKotoba("(defn ok [] :i64 1))\n");
    assert.ok(codesOf(extraCloser.diagnostics).includes("KTB-L001"));

    const unclosedStr = lintKotoba('(defn bad [] :string "never closed)\n');
    assert.ok(codesOf(unclosedStr.diagnostics).includes("KTB-L001"));

    const unclosedBlock = lintKotoba("#| never closed block comment\n(defn ok [] :i64 1)\n");
    assert.ok(codesOf(unclosedBlock.diagnostics).includes("KTB-L001"));
  });

  it("KTB-L002: detects duplicate top-level defn/defn-/def definitions", () => {
    const src = [
      "(ns kotoba.sample.dup",
      "  (:export [alpha]))",
      "",
      "(defn alpha [x :i64] :i64 x)",
      "(defn alpha [x :i64] :i64 (+ x 1))",
      "(def beta 1)",
      "(def beta 2)",
      "",
    ].join("\n");

    const res = lintKotoba(src);
    const l002 = res.diagnostics.filter((d) => d.code === "KTB-L002");
    assert.equal(l002.length, 2);
    assert.equal(res.ok, false);
    res.diagnostics.forEach(assertValidLspDiagnostic);
  });

  it("KTB-L003: detects undeclared :io/:fs/:net/:exec/:ipc effects and forbidden ambient/wildcard caps", () => {
    const undeclared = [
      "(ns kotoba.sample.bad-cap",
      "  (:export [leak]))",
      "",
      "(defn leak [path :string] :string",
      "  (typed-cap-call :fs/read :string :string path))",
      "",
      "(defn net-leak [url :string] :string",
      "  (net/http-get url))",
      "",
      "(defn exec-leak [cmd :string] :i64",
      "  (exec/run cmd))",
      "",
    ].join("\n");

    const resBad = lintKotoba(undeclared);
    const l003 = resBad.diagnostics.filter((d) => d.code === "KTB-L003");
    assert.equal(l003.length, 3);
    assert.equal(resBad.ok, false);
    l003.forEach(assertValidLspDiagnostic);

    const ambientDecl = [
      "(ns kotoba.sample.ambient",
      "  (:capabilities [:ambient/fs :cap/wildcard]))",
      "",
      "(defn noop [] :i64 0)",
      "",
    ].join("\n");
    const resAmb = lintKotoba(ambientDecl);
    assert.equal(resAmb.diagnostics.filter((d) => d.code === "KTB-L003").length, 2);

    // Positive control 1: explicitly declared in (:capabilities [...])
    const declared = [
      "(ns kotoba.sample.good-cap",
      "  (:export [write-out])",
      "  (:capabilities [:io/write :ipc/send]))",
      "",
      "(defn write-out [msg :string] :i64",
      "  (let [a (typed-cap-call :io/write :string :string msg)",
      "        b (ipc/send msg)]",
      "    0))",
      "",
    ].join("\n");
    const resGood1 = lintKotoba(declared);
    assert.equal(resGood1.errorCount, 0);

    // Positive control 2: explicit capability grant parameter
    const grantParam = [
      "(ns kotoba.sample.grant-param",
      "  (:export [read-scoped]))",
      "",
      "(defn read-scoped [fs-grant :document path :string] :string",
      "  (fs/read fs-grant path))",
      "",
    ].join("\n");
    const resGood2 = lintKotoba(grantParam);
    assert.equal(resGood2.errorCount, 0);

    // Positive control 3: required pure module aliased as `fs`
    const aliasedPure = [
      "(ns kotoba.sample.aliased",
      "  (:require [kotoba.lang.fast-sandbox :as fs]))",
      "",
      "(defn check-it [] :i64",
      "  (fs/max-tier))",
      "",
    ].join("\n");
    const resGood3 = lintKotoba(aliasedPure);
    assert.equal(resGood3.errorCount, 0);
  });

  it("KTB-L004: detects ADR-0093 ambient secret literals while avoiding false positives on short prefixes", () => {
    const pemHeader = "-----BEGIN " + "PRIVATE KEY-----";
    const fakeGhToken = "ghp_" + "AbCdEf1234567890GhIjKlMnOpQrStUv";
    const fakeAwsKey = "AKIA" + "IOSFODNN7EXAMPLE";
    const fakeJwt = "Bearer eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.abcDEF1234567890";

    const leaky = [
      "(ns kotoba.sample.secrets)",
      `(def k1 "${pemHeader}")`,
      `(def k2 "${fakeGhToken}")`,
      `(def k3 "${fakeAwsKey}")`,
      `(def k4 "${fakeJwt}")`,
      "",
    ].join("\n");

    const res = lintKotoba(leaky);
    const l004 = res.diagnostics.filter((d) => d.code === "KTB-L004");
    assert.equal(l004.length, 4);
    assert.equal(res.ok, false);
    l004.forEach(assertValidLspDiagnostic);

    // Short prefix detector literals (like fast_sandbox.kotoba) must NOT false-positive
    const safePrefixes = [
      "(ns kotoba.sample.safe-prefixes)",
      '(defn has-prefix? [s :string] :bool (or (>= (string-index-of s "sk-") 0) (>= (string-index-of s "ghp_") 0)))',
      "",
    ].join("\n");
    const resSafe = lintKotoba(safePrefixes);
    assert.equal(resSafe.diagnostics.filter((d) => d.code === "KTB-L004").length, 0);
  });

  it("KTB-L005: detects formatting drift and clears after canonical formatKotoba", () => {
    const unformatted = "(defn   f   [x :i64]  :i64\n      (+ x 1))   \n";
    const res1 = lintKotoba(unformatted);
    assert.equal(res1.formatted, false);
    assert.ok(codesOf(res1.diagnostics).includes("KTB-L005"));

    const formatted = formatKotoba(unformatted);
    const res2 = lintKotoba(formatted);
    assert.equal(res2.formatted, true);
    assert.equal(res2.diagnostics.length, 0);
  });

  it("KTB-L006: detects empty/missing defn body, discarded pure literals, and unreachable forms after throw", () => {
    const bad = [
      "(ns kotoba.sample.dead)",
      "(defn empty-body [x :i64] :i64)",
      "(defn discarded-lit [x :i64] :i64",
      "  42",
      "  (+ x 1))",
      "(defn after-throw [x :i64] :i64",
      "  (do",
      "    (throw :abort/fail)",
      "    (+ x 1)))",
      "",
    ].join("\n");

    const res = lintKotoba(bad);
    const l006 = res.diagnostics.filter((d) => d.code === "KTB-L006");
    assert.equal(l006.length, 3);
    l006.forEach(assertValidLspDiagnostic);
  });

  it("KTB-L006: accepts a multi-arity defn and checks each arity clause's body", () => {
    const ok = [
      "(ns kotoba.sample.arity)",
      "(defn j",
      "  ([a :i64 b :i64] :i64 (+ a b))",
      "  ([a :i64 b :i64 c :i64] :i64 (+ a b c)))",
      "",
    ].join("\n");
    assert.equal(lintKotoba(ok).diagnostics.filter((d) => d.code === "KTB-L006").length, 0);
    const bad = [
      "(ns kotoba.sample.arity-bad)",
      "(defn j",
      "  ([a :i64] :i64)",
      "  ([a :i64 b :i64] :i64 (+ a b)))",
      "(defn k :i64)",
      "",
    ].join("\n");
    const l006 = lintKotoba(bad).diagnostics.filter((d) => d.code === "KTB-L006");
    assert.equal(l006.length, 2);
    l006.forEach(assertValidLspDiagnostic);
  });

  it("KTB-L007: detects unsafe legacy fallback annotations and forbidden .sh/.mjs markers", () => {
    const shebang = "#!/" + "bin/bash";
    const shFile = "scripts/run" + ".sh";
    const mjsFile = "tools/legacy" + ".mjs";
    const bad = [
      ";; @kotoba-fallback jvm",
      "(ns kotoba.sample.legacy)",
      "(defn a [] :keyword :unsafe/legacy-fallback)",
      "(defn b [] :i64 (fallback-to-jvm 1))",
      `(defn c [] :string "${shebang}\\necho hi")`,
      `(defn d [] :string "${shFile}")`,
      `(defn e [] :string "${mjsFile}")`,
      "",
    ].join("\n");

    const res = lintKotoba(bad);
    const l007 = res.diagnostics.filter((d) => d.code === "KTB-L007");
    assert.equal(l007.length, 6);
    assert.equal(res.ok, false);
    l007.forEach(assertValidLspDiagnostic);
  });

  it("KTB-L008: detects expressions exceeding static nesting depth guardrail", () => {
    // Build a 35-deep nested (+ 1 (+ 1 ...)) expression (> DEFAULT_MAX_NESTING_DEPTH = 32)
    let expr = "0";
    for (let i = 0; i < DEFAULT_MAX_NESTING_DEPTH + 3; i++) {
      expr = `(+ 1 ${expr})`;
    }
    const deepSrc = `(defn too-deep [] :i64 ${expr})\n`;
    const res = lintKotoba(deepSrc);
    const l008 = res.diagnostics.filter((d) => d.code === "KTB-L008");
    assert.equal(l008.length, 1);
    l008.forEach(assertValidLspDiagnostic);

    // Custom low threshold works too
    const shallowSrc = "(defn nested [] :i64 (+ 1 (+ 2 (+ 3 (+ 4 5)))))\n";
    const resCustom = lintKotoba(shallowSrc, { maxNestingDepth: 4 });
    assert.equal(resCustom.diagnostics.filter((d) => d.code === "KTB-L008").length, 1);
  });
});

describe("Kotoba CLI Integration (--format, --check, --lint --json)", () => {
  it("formats, checks, and lints temporary files cleanly with expected exit codes", () => {
    const tmp = mkdtempSync(join(tmpdir(), "kotoba-fmt-lint-test-"));
    try {
      const samplePath = join(tmp, "sample.kotoba");
      writeFileSync(samplePath, "(defn   add  [a :i64 b :i64] :i64\n      (+ a b))  \n", "utf8");

      const checkBefore = runCli(["--check", "--json", samplePath]);
      assert.equal(checkBefore.exitCode, 1);
      const reportBefore = JSON.parse(checkBefore.stdout) as BatchLintReport;
      assert.equal(reportBefore.schema, KOTOBA_FMT_LINT_SCHEMA);
      assert.equal(reportBefore.ok, false);
      assert.ok(codesOf(reportBefore.diagnostics).includes("KTB-L005"));

      const fmtWrite = runCli(["--format", "--write", samplePath]);
      assert.equal(fmtWrite.exitCode, 0);

      const checkAfter = runCli(["--check", "--json", samplePath]);
      assert.equal(checkAfter.exitCode, 0);
      const reportAfter = JSON.parse(checkAfter.stdout) as BatchLintReport;
      assert.equal(reportAfter.ok, true);
      assert.equal(reportAfter.diagnostics.length, 0);

      const lintAfter = runCli(["--lint", "--json", samplePath]);
      assert.equal(lintAfter.exitCode, 0);
      const lintReport = JSON.parse(lintAfter.stdout) as BatchLintReport;
      assert.equal(lintReport.ok, true);
      assert.equal(lintReport.errorCount, 0);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });
});

describe("Kotoba Real Native Corpus Verification (native/src/kotoba/lang/)", () => {
  it("runs --lint cleanly across ALL real .kotoba files under native/src/kotoba/lang/ with zero false-positive errors and strict formatter idempotency", () => {
    const files = readdirSync(NATIVE_LANG_DIR)
      .filter((f) => f.endsWith(".kotoba"))
      .sort();
    assert.ok(files.length >= 16, `Expected >= 16 native .kotoba files, found ${files.length}`);

    const cliRes = runCli(["--lint", "--json", NATIVE_LANG_DIR]);
    assert.equal(cliRes.exitCode, 0, `Expected 0 exit code on native corpus, got ${cliRes.exitCode}: ${cliRes.stdout}`);
    const report = JSON.parse(cliRes.stdout) as BatchLintReport;
    assert.equal(report.schema, KOTOBA_FMT_LINT_SCHEMA);
    assert.equal(report.ok, true);
    assert.equal(report.filesChecked, files.length);
    assert.equal(report.errorCount, 0, `Unexpected lint errors on real corpus: ${JSON.stringify(report.diagnostics)}`);
    assert.equal(report.warnCount, 0, `Unexpected lint warnings on real corpus: ${JSON.stringify(report.diagnostics)}`);

    for (const d of report.diagnostics) {
      assertValidLspDiagnostic(d);
    }

    // Verify strict formatter idempotency on EVERY real native Kotoba module
    for (const name of files) {
      const fullPath = join(NATIVE_LANG_DIR, name);
      const src = readFileSync(fullPath, "utf8");
      const once = formatKotoba(src);
      const twice = formatKotoba(once);
      assert.equal(once, twice, `formatKotoba was not idempotent on ${name}`);
      // Formatted output must itself lint with zero errors and zero formatting drift
      const postLint = lintKotoba(once, { file: fullPath });
      assert.equal(postLint.errorCount, 0, `Formatted ${name} produced errors: ${JSON.stringify(postLint.diagnostics)}`);
      assert.equal(postLint.formatted, true, `Formatted ${name} still reported formatting drift`);
    }
  });
});
