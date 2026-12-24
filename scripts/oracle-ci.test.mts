import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { TARGETS, exitCode, judge, namespaces, program, table } from "./oracle-ci.mts";

const summary = (t: number, a: number, f: number, e: number) => `Testing x\n\nRan ${t} tests containing ${a} assertions.\n${f} failures, ${e} errors.\n`;

test("a run passes only with tests, assertions, no failure and exit 0", () => {
  assert.deepEqual(judge(summary(2, 4, 0, 0), 0), { tests: 2, assertions: 4, failures: 0, errors: 0, verdict: "passed", reason: "" });
  assert.equal(judge("Ran 1 test containing 1 assertion.\n0 failures, 0 errors.", 0).verdict, "passed");
  assert.equal(judge(summary(2, 4, 1, 0), 0).verdict, "failed");
  assert.equal(judge(summary(2, 4, 0, 1), 1).verdict, "failed");
});

test("nothing tested, no summary, a crash and a timeout are blocked, not passed", () => {
  for (const [output, exit] of [
    [summary(0, 0, 0, 0), 0], [summary(1, 0, 0, 0), 0], ["", 0], ["Syntax error", 1], ["", null],
    [summary(2, 4, 0, 0), 1], [summary(2, 4, 0, 0), null], ["Ran 2 tests containing 4 assertions.", 0],
    [summary(2, 4, 0, 0) + summary(2, 4, 0, 0), 0],
  ] as const) assert.equal(judge(output, exit).verdict, "blocked", JSON.stringify([output, exit]));
});

test("the exit code is 0 only when something passed and nothing failed or was blocked", () => {
  const code = (...v: ("passed" | "failed" | "blocked" | "skipped")[]) => exitCode(v.map((verdict) => ({ verdict })));
  assert.deepEqual([code("passed"), code("passed", "skipped")], [0, 0]);
  assert.deepEqual([code("passed", "failed"), code("failed", "blocked")], [1, 1]);
  assert.deepEqual([code("passed", "blocked"), code("skipped"), code()], [2, 2, 2]);
});

test("each runtime gets the test files it can read", () => {
  const dir = mkdtempSync(join(tmpdir(), "oracle-ns-"));
  try {
    mkdirSync(join(dir, "a_b"));
    for (const f of ["a_b/c_test.cljc", "j_test.clj", "s_test.cljs", "helper.cljc"]) writeFileSync(join(dir, f), "");
    assert.deepEqual(namespaces(dir, "jvm"), ["a-b.c-test", "j-test"]);
    assert.deepEqual(namespaces(dir, "nbb"), ["a-b.c-test", "s-test"]);
  } finally { rmSync(dir, { recursive: true }); }
  assert.match(program(["x-test"], "nbb"), /cljs\.test.*\(t\/run-tests 'x-test\)/);
  assert.match(program(["x-test"], "jvm"), /clojure\.test/);
});

/** The whole script with stand-ins for the three runtimes. */
function run(answers: { java: string; bb: string; nbb: string } | null) {
  const dir = mkdtempSync(join(tmpdir(), "oracle-ci-"));
  try {
    for (const lib of new Set(TARGETS.flatMap((t) => [t.library, ...t.deps]))) {
      mkdirSync(join(dir, "k/lib", lib, "test"), { recursive: true });
      mkdirSync(join(dir, "k/lib", lib, "src"));
      writeFileSync(join(dir, "k/lib", lib, "test/x_test.cljk"), "(ns x-test)");
    }
    mkdirSync(join(dir, "bin"));
    const fake = (name: string, text: string) => {
      writeFileSync(join(dir, "bin", name), `#!${process.execPath}\nconsole.log(${JSON.stringify(text)})\n`);
      chmodSync(join(dir, "bin", name), 0o755);
    };
    if (answers) { fake("java", answers.java); fake("bb", answers.bb); fake("nbb.cjs", answers.nbb); }
    const env = { ...process.env, PATH: `${join(dir, "bin")}:${process.env.PATH}`, BB: join(dir, "bin/bb"), NBB: join(dir, "bin/nbb.cjs"), GITHUB_STEP_SUMMARY: join(dir, "summary.md") };
    if (!answers) { fake("java", ""); }
    const got = spawnSync(process.execPath, [fileURLToPath(new URL("./oracle-ci.mts", import.meta.url)), join(dir, "k"), join(dir, "w"), join(dir, "r.json")], { encoding: "utf8", env });
    return { status: got.status, report: JSON.parse(readFileSync(join(dir, "r.json"), "utf8")), summary: readFileSync(join(dir, "summary.md"), "utf8") };
  } finally { rmSync(dir, { recursive: true }); }
}

test("end to end: passed, failed and blocked reach the exit code and the report", () => {
  const good = summary(1, 1, 0, 0);
  const all = run({ java: good, bb: good, nbb: good });
  assert.equal(all.status, 0);
  assert.equal(all.report.runs.length, TARGETS.length * 3);
  assert.ok(all.report.runs.every((r: { verdict: string; command: string[] }) => r.verdict === "passed" && r.command.length > 0));
  assert.match(all.report.date, /^\d{4}-\d\d-\d\dT/);
  assert.match(all.report.input.manifestSha256, /^[0-9a-f]{64}$/);
  assert.equal(run({ java: summary(1, 1, 1, 0), bb: good, nbb: good }).status, 1);
  assert.equal(run({ java: good, bb: "", nbb: good }).status, 2);
  const none = run(null);
  assert.equal(none.status, 2);
  assert.ok(none.report.runs.every((r: { verdict: string }) => r.verdict === "blocked"));
  assert.match(none.summary, /\*\*blocked\*\*/);
});

test("a library that is not in the checkout stops the run with exit 2", () => {
  const dir = mkdtempSync(join(tmpdir(), "oracle-empty-"));
  try {
    mkdirSync(join(dir, "k/lib"), { recursive: true });
    const script = join(dir, "oracle-ci.mts");
    cpSync(fileURLToPath(new URL("./oracle-ci.mts", import.meta.url)), script);
    assert.equal(spawnSync(process.execPath, [script, join(dir, "k"), join(dir, "w")]).status, 2);
    assert.equal(spawnSync(process.execPath, [script, join(dir, "none"), join(dir, "w2")]).status, 2);
  } finally { rmSync(dir, { recursive: true }); }
});

test("no native workflow, script or site build reads the oracle", () => {
  const root = fileURLToPath(new URL("..", import.meta.url));
  const got = spawnSync("git", ["-C", root, "grep", "-l", "-e", "oracle-ci", "-e", "oracle-cljc", "--", ":!docs", ":!.agent-output"], { encoding: "utf8" });
  const users = got.stdout.trim().split("\n").filter(Boolean);
  const allowed = new Set([".github/workflows/oracle-cljc.yml", "AGENTS.md", "scripts/oracle-ci.mts", "scripts/oracle-ci.test.mts"]);
  assert.deepEqual(users.filter((f) => !allowed.has(f)), []);
});

test("the table names every run", () => {
  const text = table([{ library: "l", runtime: "jvm", verdict: "skipped", reason: "why", tests: 0, assertions: 0, failures: 0, errors: 0, command: [], exit: null, seconds: 0, outputTail: "" }]);
  assert.match(text, /\| l \| jvm \| \*\*skipped\*\* \| 0 \/ 0 \| why \|/);
});
