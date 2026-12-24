// Run a few `.cljk` libraries on JVM Clojure, Babashka and nbb, as an oracle.
//
// Reference evidence only (AGENTS.md, "CI exception", KOTOBA-354): never a gate,
// a build step, a required check or a fallback. No native job reads its result.
//
// Every library is run on every runtime, and each run ends in one of four words:
//   passed   the test runner reported tests and assertions, and no failure
//   failed   the test runner reported a failure or an error
//   blocked  no usable report: the tool is missing, crashed, timed out, or ran nothing
//   skipped  not run on purpose, with the reason written below
// "blocked" is never green, and neither is a run in which nothing passed.
//
// usage: node scripts/oracle-ci.mts <kotoba checkout with lib/> <empty work directory> [report.json]
// tools: JAVA_CP (Clojure jars), BB (babashka), NBB (nbb's cli.js); java, node and python3 from PATH
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { appendFileSync, existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, writeFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

export type Verdict = "passed" | "failed" | "blocked" | "skipped";
export type Runtime = "jvm" | "babashka" | "nbb";
export interface Run {
  library: string; runtime: Runtime; verdict: Verdict; reason: string;
  tests: number; assertions: number; failures: number; errors: number;
  command: string[]; exit: number | null; seconds: number; outputTail: string;
}
interface Target { library: string; deps: readonly string[]; skip?: Partial<Record<Runtime, string>> }

/** Small libraries whose only dependencies lie in the same lib/ directory. */
export const TARGETS: readonly Target[] = [
  { library: "kotoba.pathfind", deps: ["kotoba.test", "kotoba.spec"] },
  { library: "kotoba.blockCache", deps: ["kotoba.test", "kotoba.spec"] },
  { library: "kotoba.cam", deps: ["kotoba.test", "kotoba.spec"] },
  { library: "com.google.snappy", deps: [] },
];
export const RUNTIMES: readonly Runtime[] = ["jvm", "babashka", "nbb"];
const TIMEOUT = 120_000;

/** Reads the summary of clojure.test. Without one, or without tests, the run is blocked. */
export function judge(output: string, exit: number | null): Pick<Run, "verdict" | "reason" | "tests" | "assertions" | "failures" | "errors"> {
  const ran = [...output.matchAll(/Ran (\d+) tests? containing (\d+) assertions?\./g)];
  const bad = [...output.matchAll(/(\d+) failures?, (\d+) errors?\./g)];
  const none = { tests: 0, assertions: 0, failures: 0, errors: 0 };
  if (ran.length !== 1 || bad.length !== 1) {
    const reason = exit === null ? "did not finish or could not be started" : `no test summary (exit ${exit})`;
    return { ...none, verdict: "blocked", reason };
  }
  const [tests, assertions, failures, errors] = [ran[0]![1], ran[0]![2], bad[0]![1], bad[0]![2]].map(Number) as [number, number, number, number];
  const counts = { tests, assertions, failures, errors };
  if (failures + errors > 0) return { ...counts, verdict: "failed", reason: `${failures} failures, ${errors} errors` };
  if (tests === 0 || assertions === 0) return { ...counts, verdict: "blocked", reason: "nothing was tested" };
  if (exit !== 0) return { ...counts, verdict: "blocked", reason: `clean summary, but exit ${exit}` };
  return { ...counts, verdict: "passed", reason: "" };
}

/** 0 only if something passed and nothing failed or was blocked; 1 failed; 2 blocked or empty. */
export function exitCode(runs: readonly Pick<Run, "verdict">[]): 0 | 1 | 2 {
  const has = (v: Verdict) => runs.some((r) => r.verdict === v);
  return has("failed") ? 1 : has("blocked") || !has("passed") ? 2 : 0;
}

export function namespaces(testDir: string, runtime: Runtime): string[] {
  const own = runtime === "nbb" ? /_test\.clj[cs]$/ : /_test\.cljc?$/;
  return (readdirSync(testDir, { recursive: true }) as string[]).filter((f) => own.test(f))
    .map((f) => f.replace(/\.clj[cs]?$/, "").replaceAll("/", ".").replaceAll("_", "-")).sort();
}

export function program(names: readonly string[], runtime: Runtime): string {
  const quoted = names.map((n) => `'${n}`).join(" ");
  const test = runtime === "nbb" ? "cljs.test" : "clojure.test";
  return `(require '[${test} :as t] ${quoted}) (t/run-tests ${quoted})`;
}

function command(runtime: Runtime, classpath: string, code: string): string[] {
  if (runtime === "jvm") return ["java", "-cp", `${process.env.JAVA_CP ?? ""}:${classpath}`, "clojure.main", "-e", code];
  if (runtime === "babashka") return [process.env.BB ?? "bb", "-cp", classpath, "-e", code];
  return ["node", process.env.NBB ?? "nbb-is-not-set", "-cp", classpath, "-e", code];
}

function runOne(staged: string, target: Target, runtime: Runtime): Run {
  const base = { library: target.library, runtime, tests: 0, assertions: 0, failures: 0, errors: 0, command: [], exit: null, seconds: 0, outputTail: "" };
  const skip = target.skip?.[runtime];
  if (skip) return { ...base, verdict: "skipped", reason: skip };
  const testDir = join(staged, target.library, "test");
  const names = existsSync(testDir) ? namespaces(testDir, runtime) : [];
  if (names.length === 0) return { ...base, verdict: "blocked", reason: "no test namespace for this runtime" };
  const classpath = [`${target.library}/src`, `${target.library}/test`, ...target.deps.map((d) => `${d}/src`)].join(":");
  const argv = command(runtime, classpath, program(names, runtime));
  const start = Date.now();
  const got = spawnSync(argv[0]!, argv.slice(1), { cwd: staged, encoding: "utf8", timeout: TIMEOUT });
  const output = `${got.stdout ?? ""}${got.stderr ?? ""}${got.error ? `\n${got.error.message}` : ""}`;
  return { ...base, ...judge(output, got.status), command: argv, exit: got.status, seconds: (Date.now() - start) / 1000, outputTail: output.slice(-2000) };
}

function version(argv: string[]): string {
  const got = spawnSync(argv[0]!, argv.slice(1), { encoding: "utf8", timeout: 30_000 });
  return got.status === 0 ? `${got.stdout}${got.stderr}`.trim().split("\n")[0]! : "not available";
}

export function table(runs: readonly Run[]): string {
  const row = (r: Run) => `| ${r.library} | ${r.runtime} | **${r.verdict}** | ${r.tests} / ${r.assertions} | ${r.reason} |`;
  return ["## Oracle run (reference evidence, not a gate)", "", "| Library | Runtime | Verdict | Tests / assertions | Reason |",
    "|---|---|---|---|---|", ...runs.map(row), ""].join("\n");
}

function main(checkout: string, work: string, reportPath: string): number {
  const input = join(work, "input"), staged = join(work, "staged");
  mkdirSync(input, { recursive: true });
  for (const name of new Set(TARGETS.flatMap((t) => [t.library, ...t.deps]))) {
    const copy = spawnSync("cp", ["-R", join(checkout, "lib", name), join(input, name)], { encoding: "utf8" });
    if (copy.status !== 0) { console.error(`blocked: ${copy.stderr.trim()}`); return 2; }
  }
  const stager = fileURLToPath(new URL("./oracle-stage-cljc.py", import.meta.url));
  const stage = spawnSync("python3", ["-I", stager, input, staged], { encoding: "utf8" });
  if (stage.status !== 0) { console.error(`blocked: staging failed: ${stage.stderr}`); return 2; }
  const manifest = readFileSync(join(staged, "ORACLE-STAGE.edn"));
  const runs = TARGETS.flatMap((t) => RUNTIMES.map((r) => runOne(staged, t, r)));
  const report = {
    format: "kotoba.oracle-ci/v1", purpose: "reference evidence; not a gate, not native qualification",
    date: new Date().toISOString(), platform: `${process.platform} ${process.arch}`,
    input: {
      repository: "kotoba-lang/kotoba", commit: version(["git", "-C", checkout, "rev-parse", "HEAD"]),
      stagedFiles: stage.stdout.trim().replace(/ into .*/, ""), manifest: relative(work, join(staged, "ORACLE-STAGE.edn")),
      manifestSha256: createHash("sha256").update(manifest).digest("hex"),
    },
    tools: {
      java: version(["java", "--version"]), clojure: version(["java", "-cp", process.env.JAVA_CP ?? "", "clojure.main", "-e", "(clojure-version)"]),
      babashka: version([process.env.BB ?? "bb", "--version"]), node: process.version,
      nbb: version(["node", process.env.NBB ?? "nbb-is-not-set", "--version"]), python: version(["python3", "--version"]),
    },
    exit: exitCode(runs), runs,
  };
  writeFileSync(reportPath, `${JSON.stringify(report, null, 1)}\n`);
  console.log(table(runs));
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, table(runs));
  return report.exit;
}

// Through a symlink the two paths differ, and a script that does nothing exits 0.
if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  const [checkout, work, report] = process.argv.slice(2);
  if (!checkout || !work || !existsSync(join(checkout, "lib")) || (existsSync(work) && readdirSync(work).length > 0)) {
    console.error("usage: node scripts/oracle-ci.mts <kotoba checkout with lib/> <empty work directory> [report.json]");
    process.exit(2);
  }
  process.exit(main(resolve(checkout), resolve(work), resolve(report ?? join(work, "oracle-report.json"))));
}
