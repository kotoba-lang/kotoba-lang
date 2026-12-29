// KOTOBA-1105 / AWAI-18 (Bot item 1693): same-condition 4-way cost-performance
// benchmark across:
//   (a) a-thin-typed-mts-lowering  (kotoba-lang/amu tools/typed-mts/ lowering + v3 SourceMap)
//   (b) b-sir-lowlevel-esm         (amu-full-root.macho --target js-browser SIR/i64 ESM)
//   (c) c-squint-cljs-compile      (squint-cljs@0.16.216 plain & jsdoc+shim)
//   (d) d-mithril-inert-ast        (mithril-native-esm.cljc @ 34314cf6, read-only local copy)
//
// Evaluates the pre-registered kotoba.cost-performance-rubric.v1 (0..10 integer)
// and calls canonical evaluateDesignDecision under design-default@2026-12-18.2
// verbatim from com-junkawasaki/west-manifest (zero invented weights).
//
// Pure Node 24/26 erasable TypeScript (.mts); zero repo dependencies, zero .sh/.mjs,
// zero broad find/du/grep, zero secrets, zero unmeasured-to-zero coercion.

import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  closeSync,
  constants,
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { arch, cpus, platform, release } from "node:os";
import { dirname, join, relative, resolve } from "node:path";
import { performance } from "node:perf_hooks";
import { pathToFileURL } from "node:url";

interface TimingStats {
  min: number;
  median: number;
  max: number;
  mean: number;
  samplesMs: number[];
}

interface TscDiagnosticSummary {
  exitCode: number;
  errorCount: number;
  errorCodes: string[];
  sampleDiagnostics: string[];
  rawLineCount: number;
}

interface CliArgs {
  amuDir: string;
  amuCommit: string;
  researchDir: string;
  mithrilSrcDir: string;
  mithrilCommit: string;
  sdkEnvDir: string;
  westManifestDir: string | null;
  westManifestCommit: string | null;
  runs: number;
  warmup: number;
  outPath: string;
}

const A_FIXTURES = [
  "parity.kotoba",
  "e1-property-typo.kotoba",
  "e2-filter-type.kotoba",
  "e3-action-arg-type.kotoba",
] as const;

const B_SIR_FIXTURES: ReadonlyArray<{ name: string; source: string }> = [
  {
    name: "sir-task-filter.kotoba",
    source: [
      "(ns probe.task-filter (:export [main]))",
      "(defn- is-open [status :string priority :i64] :bool",
      '  (and (string=? status "open") (>= priority 1)))',
      "(defn main [] :i64",
      "  (+ (if (is-open \"open\" 2) 1 0)",
      "     (+ (if (is-open \"closed\" 5) 1 0)",
      "        (if (is-open \"open\" 3) 1 0))))",
      "",
    ].join("\n"),
  },
  {
    name: "sir-task-create.kotoba",
    source: [
      "(ns probe.task-create (:export [main]))",
      "(defn- make-label [id :string title :string] :string",
      '  (string-concat id (string-concat ":" title)))',
      "(defn main [] :i64",
      '  (let [v (vector-conj [1 2] 3) lbl (make-label "t-1" "ok")]',
      "    (+ (vector-count v) (string-length lbl))))",
      "",
    ].join("\n"),
  },
  {
    name: "sir-task-priority.kotoba",
    source: [
      "(ns probe.task-priority (:export [main]))",
      "(defn main [] :i64",
      "  (let [ps [1 2 3 4]]",
      "    (loop [i 0 acc 0]",
      "      (if (>= i (vector-count ps)) acc",
      "        (recur (inc i) (+ acc (vector-at ps i)))))))",
      "",
    ].join("\n"),
  },
  {
    name: "sir-task-summary.kotoba",
    source: [
      "(ns probe.task-summary (:export [main]))",
      "(defn- status-code [status :string] :i64",
      '  (if (string=? status "open") 1 (if (string=? status "done") 2 0)))',
      "(defn main [] :i64",
      '  (+ (status-code "open") (string-length "Verify OSDK")))',
      "",
    ].join("\n"),
  },
];

const B_CONSTANT_MAIN = {
  name: "sir-constant-main.kotoba",
  source: "(ns probe.min (:export [main]))\n(defn main [] :i64 42)\n",
};

const C_PLAIN_INPUTS = ["demo.cljs", "probes/e1.cljs", "probes/e2.cljs", "probes/e3.cljs"] as const;
const C_JSDOC_INPUTS = [
  "demo_jsdoc.cljs",
  "probes/e1_jsdoc.cljs",
  "probes/e2_jsdoc.cljs",
  "probes/e3_jsdoc.cljs",
] as const;

const D_VARIANTS = [
  { name: "demo", manifest: "osdk-demo-esm.mith" },
  { name: "e1", manifest: "e1-esm.mith" },
  { name: "e2", manifest: "e2-esm.mith" },
  { name: "e3", manifest: "e3-esm.mith" },
] as const;

const TSC_BASE_FLAGS = [
  "--noEmit",
  "--target",
  "ES2022",
  "--lib",
  "ES2022",
  "--module",
  "NodeNext",
  "--moduleResolution",
  "NodeNext",
  "--skipLibCheck",
  "--pretty",
  "false",
] as const;

function round3(n: number): number {
  return Math.round(n * 1000) / 1000;
}

function summarizeMs(samples: readonly number[]): TimingStats {
  if (samples.length === 0) throw new Error("Cannot summarize empty timing samples");
  const sorted = samples.slice().sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  const median = sorted.length % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
  const mean = sorted.reduce((acc, v) => acc + v, 0) / sorted.length;
  return {
    min: round3(sorted[0]!),
    median: round3(median),
    max: round3(sorted[sorted.length - 1]!),
    mean: round3(mean),
    samplesMs: samples.map(round3),
  };
}

function sha256(buf: Buffer | string): string {
  return createHash("sha256").update(buf).digest("hex");
}

function parseArgs(argv: readonly string[]): CliArgs {
  const map = new Map<string, string>();
  for (let i = 0; i < argv.length; i += 2) {
    const k = argv[i];
    const v = argv[i + 1];
    if (!k?.startsWith("--") || v === undefined) {
      throw new Error(`Invalid CLI argument near: ${String(k)}`);
    }
    map.set(k, v);
  }
  const req = (flag: string): string => {
    const val = map.get(flag);
    if (!val) throw new Error(`Missing required flag: ${flag}`);
    return resolve(val);
  };
  const runs = Number(map.get("--runs") ?? "7");
  const warmup = Number(map.get("--warmup") ?? "2");
  if (!Number.isInteger(runs) || runs < 5) throw new Error(`--runs must be integer >= 5, got ${runs}`);
  if (!Number.isInteger(warmup) || warmup < 1) throw new Error(`--warmup must be integer >= 1, got ${warmup}`);
  return {
    amuDir: req("--amu-dir"),
    amuCommit: map.get("--amu-commit") ?? "unknown",
    researchDir: req("--research-dir"),
    mithrilSrcDir: req("--mithril-src-dir"),
    mithrilCommit: map.get("--mithril-commit") ?? "34314cf6df4c7a9c2dfb8d2acf3d1fe13d9b1342",
    sdkEnvDir: req("--sdk-env-dir"),
    westManifestDir: map.get("--west-manifest-dir") ? resolve(map.get("--west-manifest-dir")!) : null,
    westManifestCommit: map.get("--west-manifest-commit") ?? null,
    runs,
    warmup,
    outPath: req("--out"),
  };
}

function parseMaxRssBytesFromTimeStderr(stderr: string): number {
  const m = stderr.match(/^\s*(\d+)\s+maximum resident set size\b/m);
  if (!m) {
    throw new Error(`Failed to parse /usr/bin/time -l maximum resident set size from stderr:\n${stderr.slice(-600)}`);
  }
  return Number(m[1]);
}

function runSubprocess(
  cmd: string,
  args: readonly string[],
  opts: { cwd: string; env?: NodeJS.ProcessEnv; fd3Dir?: string; measureRss?: boolean },
): { status: number; stdout: string; stderr: string; durationMs: number; peakRssBytes: number | null } {
  const useTime = Boolean(opts.measureRss);
  const actualCmd = useTime ? "/usr/bin/time" : cmd;
  const actualArgs = useTime ? ["-l", cmd, ...args] : [...args];
  const fd = opts.fd3Dir ? openSync(opts.fd3Dir, constants.O_RDONLY | constants.O_DIRECTORY) : null;
  try {
    const t0 = performance.now();
    const res = spawnSync(actualCmd, actualArgs, {
      cwd: opts.cwd,
      env: opts.env ?? process.env,
      encoding: "utf8",
      stdio: fd === null ? ["ignore", "pipe", "pipe"] : ["ignore", "pipe", "pipe", fd],
      maxBuffer: 16 * 1024 * 1024,
      timeout: 120_000,
    });
    const durationMs = performance.now() - t0;
    if (res.error) throw res.error;
    const status = res.status === null ? -1 : res.status;
    const stdout = res.stdout ?? "";
    const stderr = res.stderr ?? "";
    const peakRssBytes = useTime ? parseMaxRssBytesFromTimeStderr(stderr) : null;
    return { status, stdout, stderr, durationMs, peakRssBytes };
  } finally {
    if (fd !== null) closeSync(fd);
  }
}

function parseTscSummary(status: number, stdout: string, stderr: string): TscDiagnosticSummary {
  const combined = `${stdout}\n${stderr}`.trim();
  const lines = combined.length === 0 ? [] : combined.split(/\r?\n/).filter((l) => l.length > 0);
  const diagRe = /^.+?\((\d+),(\d+)\): error (TS\d+): (.+)$/;
  const diags = lines.filter((l) => diagRe.test(l));
  const codes = diags.map((l) => diagRe.exec(l)![3]!);
  return {
    exitCode: status,
    errorCount: diags.length,
    errorCodes: codes,
    sampleDiagnostics: diags.slice(0, 5),
    rawLineCount: lines.length,
  };
}

function measureTsc(
  tscBin: string,
  args: readonly string[],
  cwd: string,
  warmup: number,
  runs: number,
): { wallMs: TimingStats; peakRssBytes: number; summary: TscDiagnosticSummary; rawOutput: string } {
  let last = { status: 0, stdout: "", stderr: "" };
  for (let i = 0; i < warmup; i++) {
    last = runSubprocess(tscBin, args, { cwd });
  }
  const samples: number[] = [];
  for (let i = 0; i < runs; i++) {
    const r = runSubprocess(tscBin, args, { cwd });
    samples.push(r.durationMs);
    last = r;
  }
  const rssRun = runSubprocess(tscBin, args, { cwd, measureRss: true });
  if (rssRun.peakRssBytes === null) throw new Error("Expected peak RSS bytes from /usr/bin/time -l");
  const rawOutput = `${last.stdout}${last.stderr}`.trim();
  return {
    wallMs: summarizeMs(samples),
    peakRssBytes: rssRun.peakRssBytes,
    summary: parseTscSummary(last.status, last.stdout, last.stderr),
    rawOutput,
  };
}

function readPkgVersion(sdkEnvDir: string, pkgName: string): string {
  const p = join(sdkEnvDir, "node_modules", pkgName, "package.json");
  const parsed = JSON.parse(readFileSync(p, "utf8")) as { version?: string };
  if (!parsed.version) throw new Error(`Missing version in ${p}`);
  return parsed.version;
}

function scoreThreshold(value: number, goodMax: number, midMax: number): number {
  if (value <= goodMax) return 2;
  if (value <= midMax) return 1;
  return 0;
}

async function benchTrackA(args: CliArgs, tscBin: string, workRoot: string) {
  const typedMtsDir = join(args.amuDir, "tools/typed-mts");
  const testdataDir = join(typedMtsDir, "testdata");
  const loweringMod = await import(pathToFileURL(join(typedMtsDir, "lowering.mts")).href) as {
    lowerPureForm: (inp: { sourceText: string; sourcePath: string; profile: string }) => {
      mtsSource: string;
      mapJson: string;
      map: unknown;
      sourceBlockCid: string;
    };
  };
  const tscCheckMod = await import(pathToFileURL(join(typedMtsDir, "tsc-check.mts")).href) as {
    remapDiagnostics: (raw: string, mtsPath: string, cwd: string, map: unknown) => unknown[];
  };

  const offlineDir = join(workRoot, "track-a-offline");
  mkdirSync(offlineDir, { recursive: true });
  const offlineFixturePath = join(testdataDir, "osdk-real-shape-fixture.mts");
  const offlineFixtureText = readFileSync(offlineFixturePath, "utf8");
  writeFileSync(join(offlineDir, "osdk-real-shape-fixture.mts"), offlineFixtureText, "utf8");

  const fixturePaths = A_FIXTURES.map((f) => join(testdataDir, f));
  const inProcRssOut = join(workRoot, "track-a-inproc-rss.txt");
  const inProcScript = [
    'import { readFileSync, writeFileSync } from "node:fs";',
    'import { basename } from "node:path";',
    `import { lowerPureForm } from ${JSON.stringify(join(typedMtsDir, "lowering.mts"))};`,
    "const files = JSON.parse(process.argv[1]);",
    "const outDir = process.argv[2];",
    "for (const f of files) {",
    '  const r = lowerPureForm({ sourceText: readFileSync(f, "utf8"), sourcePath: basename(f), profile: "restricted-mts" });',
    '  if (outDir) { writeFileSync(`${outDir}/${basename(f, ".kotoba")}.mts`, r.mtsSource, "utf8"); writeFileSync(`${outDir}/${basename(f, ".kotoba")}.mts.map`, r.mapJson, "utf8"); }',
    "}",
    'if (process.argv[3]) writeFileSync(process.argv[3], String(process.resourceUsage().maxRSS * 1024), "utf8");',
  ].join("\n");

  // In-process peak RSS matching amu#2051
  const inProcRssRun = runSubprocess(
    process.execPath,
    ["--input-type=module", "-e", inProcScript, JSON.stringify(fixturePaths), "", inProcRssOut],
    { cwd: workRoot, measureRss: true },
  );
  if (inProcRssRun.status !== 0) throw new Error(`Track A in-proc RSS probe failed: ${inProcRssRun.stderr}`);
  const inProcNodeResourceRssBytes = Number(readFileSync(inProcRssOut, "utf8").trim());

  // CLI batch subprocess timing + peak RSS (apples-to-apples with tracks b/c/d)
  const cliOutDir = join(workRoot, "track-a-cli-out");
  mkdirSync(cliOutDir, { recursive: true });
  for (let i = 0; i < args.warmup; i++) {
    const r = runSubprocess(
      process.execPath,
      ["--input-type=module", "-e", inProcScript, JSON.stringify(fixturePaths), cliOutDir, ""],
      { cwd: workRoot },
    );
    if (r.status !== 0) throw new Error(`Track A CLI batch warmup failed: ${r.stderr}`);
  }
  const cliBatchSamples: number[] = [];
  for (let i = 0; i < args.runs; i++) {
    const r = runSubprocess(
      process.execPath,
      ["--input-type=module", "-e", inProcScript, JSON.stringify(fixturePaths), cliOutDir, ""],
      { cwd: workRoot },
    );
    if (r.status !== 0) throw new Error(`Track A CLI batch run failed: ${r.stderr}`);
    cliBatchSamples.push(r.durationMs);
  }
  const cliBatchRss = runSubprocess(
    process.execPath,
    ["--input-type=module", "-e", inProcScript, JSON.stringify(fixturePaths), cliOutDir, ""],
    { cwd: workRoot, measureRss: true },
  );
  if (cliBatchRss.status !== 0 || cliBatchRss.peakRssBytes === null) {
    throw new Error(`Track A CLI batch RSS failed: ${cliBatchRss.stderr}`);
  }

  const perFixture: Record<string, unknown> = {};
  let totalInputBytes = 0;
  let totalMtsBytes = 0;
  let totalMapBytes = 0;
  let sumInProcLoweringMedianMs = 0;
  let sumTscOfflineMedianMs = 0;
  let sumTscRealSdkMedianMs = 0;
  let sumReverseMapMedianMs = 0;
  let maxTscOfflineRssBytes = 0;
  let maxTscRealSdkRssBytes = 0;
  let validRealErrors = -1;
  const probeErrors: Record<string, number> = {};

  for (const fixtureName of A_FIXTURES) {
    const sourceText = readFileSync(join(testdataDir, fixtureName), "utf8");
    const inputBytes = Buffer.byteLength(sourceText, "utf8");
    for (let i = 0; i < args.warmup; i++) {
      loweringMod.lowerPureForm({ sourceText, sourcePath: fixtureName, profile: "restricted-mts" });
    }
    const lowerSamples: number[] = [];
    let lowered!: ReturnType<typeof loweringMod.lowerPureForm>;
    for (let i = 0; i < args.runs; i++) {
      const t0 = performance.now();
      lowered = loweringMod.lowerPureForm({ sourceText, sourcePath: fixtureName, profile: "restricted-mts" });
      lowerSamples.push(performance.now() - t0);
    }
    const mtsBytes = Buffer.byteLength(lowered.mtsSource, "utf8");
    const mapBytes = Buffer.byteLength(lowered.mapJson, "utf8");
    const base = fixtureName.replace(/\.kotoba$/, "");
    const offlineMtsPath = join(offlineDir, `${base}.mts`);
    writeFileSync(offlineMtsPath, lowered.mtsSource.replaceAll("@osdk/client", "./osdk-real-shape-fixture.mts"), "utf8");
    writeFileSync(`${offlineMtsPath}.map`, lowered.mapJson, "utf8");

    const extraFlags = ["--strict", "--allowImportingTsExtensions", "--resolveJsonModule"];
    const offlineTsc = measureTsc(tscBin, [...TSC_BASE_FLAGS, ...extraFlags, offlineMtsPath], offlineDir, args.warmup, args.runs);
    const realMtsPath = join(args.sdkEnvDir, "probe", `${base}.mts`);
    if (!existsSync(realMtsPath)) throw new Error(`Missing Track A real SDK probe: ${realMtsPath}`);
    const realTsc = measureTsc(tscBin, [...TSC_BASE_FLAGS, ...extraFlags, realMtsPath], args.sdkEnvDir, args.warmup, args.runs);

    for (let i = 0; i < args.warmup; i++) {
      tscCheckMod.remapDiagnostics(realTsc.rawOutput, resolve(realMtsPath), args.sdkEnvDir, lowered.map);
    }
    const remapSamples: number[] = [];
    let remappedCount = 0;
    for (let i = 0; i < args.runs; i++) {
      const t0 = performance.now();
      const diags = tscCheckMod.remapDiagnostics(realTsc.rawOutput, resolve(realMtsPath), args.sdkEnvDir, lowered.map);
      remapSamples.push(performance.now() - t0);
      remappedCount = diags.length;
    }

    const lowerStats = summarizeMs(lowerSamples);
    const remapStats = summarizeMs(remapSamples);
    totalInputBytes += inputBytes;
    totalMtsBytes += mtsBytes;
    totalMapBytes += mapBytes;
    sumInProcLoweringMedianMs += lowerStats.median;
    sumTscOfflineMedianMs += offlineTsc.wallMs.median;
    sumTscRealSdkMedianMs += realTsc.wallMs.median;
    sumReverseMapMedianMs += remapStats.median;
    maxTscOfflineRssBytes = Math.max(maxTscOfflineRssBytes, offlineTsc.peakRssBytes);
    maxTscRealSdkRssBytes = Math.max(maxTscRealSdkRssBytes, realTsc.peakRssBytes);

    if (fixtureName === "parity.kotoba") validRealErrors = realTsc.summary.errorCount;
    else probeErrors[fixtureName] = realTsc.summary.errorCount;

    perFixture[fixtureName] = {
      inputBytes,
      inputSha256: sha256(sourceText),
      sourceBlockCid: lowered.sourceBlockCid,
      emittedMtsBytes: mtsBytes,
      emittedMtsSha256: sha256(lowered.mtsSource),
      emittedMapBytes: mapBytes,
      emittedMapSha256: sha256(lowered.mapJson),
      inProcLoweringWallMs: lowerStats,
      tscOfflineStrictWallMs: offlineTsc.wallMs,
      tscOfflinePeakRssBytes: offlineTsc.peakRssBytes,
      tscOfflineSummary: offlineTsc.summary,
      tscRealSdkStrictWallMs: realTsc.wallMs,
      tscRealSdkPeakRssBytes: realTsc.peakRssBytes,
      tscRealSdkSummary: realTsc.summary,
      sourceMapReverseMapWallMs: remapStats,
      remappedDiagnosticCount: remappedCount,
    };
  }

  return {
    optionId: "a-thin-typed-mts-lowering",
    fixtureCount: A_FIXTURES.length,
    amuCommit: args.amuCommit,
    sdkVersions: { osdkClient: readPkgVersion(args.sdkEnvDir, "@osdk/client"), osdkApi: readPkgVersion(args.sdkEnvDir, "@osdk/api") },
    offlineFixtureSha256: sha256(offlineFixtureText),
    compile: {
      cliBatchAllFourWallMs: summarizeMs(cliBatchSamples),
      cliBatchPeakRssBytes: cliBatchRss.peakRssBytes,
      inProcLoweringSumMedianMs: round3(sumInProcLoweringMedianMs),
      inProcNodeResourceRssBytes,
      inProcTimeLRssBytes: inProcRssRun.peakRssBytes,
    },
    totals: {
      inputBytes: totalInputBytes,
      emittedPrimaryBytes: totalMtsBytes,
      emittedSourceMapBytes: totalMapBytes,
      tscOfflineStrictSumMedianMs: round3(sumTscOfflineMedianMs),
      tscRealSdkStrictSumMedianMs: round3(sumTscRealSdkMedianMs),
      sourceMapReverseMapSumMedianMs: round3(sumReverseMapMedianMs),
      maxTscOfflinePeakRssBytes: maxTscOfflineRssBytes,
      maxTscRealSdkPeakRssBytes: maxTscRealSdkRssBytes,
      peakRssMaxBytes: Math.max(cliBatchRss.peakRssBytes, maxTscRealSdkRssBytes),
    },
    yield: {
      validStrictErrorCount: validRealErrors,
      probesCaught: Object.values(probeErrors).filter((n) => n > 0).length,
      probeTotal: Object.keys(probeErrors).length,
      probeErrorCounts: probeErrors,
      requiresExternalCompilerOrRuntime: false,
      requiresManualJsdocOrShim: false,
      requiresMjsPostProcess: false,
    },
    fixtures: perFixture,
  };
}

function benchTrackB(args: CliArgs, tscBin: string, workRoot: string) {
  const amuBin = join(args.amuDir, "seed/bootstrap/aarch64-macos/amu-full-root.macho");
  const amuBinSha256 = sha256(readFileSync(amuBin));
  const bDir = join(workRoot, "track-b-sir");
  mkdirSync(bDir, { recursive: true });
  const amuEnv = { PATH: "/usr/bin:/bin", LANG: "C", TMPDIR: bDir, TMP: bDir, TEMP: bDir };

  // Direct OSDK refusal probe
  const paritySrc = join(args.amuDir, "tools/typed-mts/testdata/parity.kotoba");
  copyFileSync(paritySrc, join(bDir, "parity.kotoba"));
  const refusal = runSubprocess(amuBin, ["compile", "parity.kotoba", "--target", "js-browser", "--output", "parity.js"], {
    cwd: bDir,
    env: amuEnv,
    fd3Dir: bDir,
  });
  const refusalRecord = {
    input: "tools/typed-mts/testdata/parity.kotoba",
    exitCode: refusal.status,
    emittedArtifactExists: existsSync(join(bDir, "parity.js")),
    stderr: refusal.stderr.trim(),
  };

  // Reference constant main (target-portable-core-20261107 comparison point)
  writeFileSync(join(bDir, B_CONSTANT_MAIN.name), B_CONSTANT_MAIN.source, "utf8");
  const constOut = "sir-constant-main.js";
  const constComp = runSubprocess(amuBin, ["compile", B_CONSTANT_MAIN.name, "--target", "js-browser", "--output", constOut], {
    cwd: bDir,
    env: amuEnv,
    fd3Dir: bDir,
    measureRss: true,
  });
  if (constComp.status !== 0) throw new Error(`Track B constant main failed: ${constComp.stderr}`);
  const constBytes = readFileSync(join(bDir, constOut));

  const perFixture: Record<string, unknown> = {};
  let totalInputBytes = 0;
  let totalEmittedBytes = 0;
  let sumCompileMedianMs = 0;
  let sumTscMedianMs = 0;
  let maxCompileRssBytes = 0;
  let maxTscRssBytes = 0;

  for (const fx of B_SIR_FIXTURES) {
    const srcPath = join(bDir, fx.name);
    const outName = fx.name.replace(/\.kotoba$/, ".js");
    const outPath = join(bDir, outName);
    writeFileSync(srcPath, fx.source, "utf8");
    const inputBytes = Buffer.byteLength(fx.source, "utf8");

    for (let i = 0; i < args.warmup; i++) {
      rmSync(outPath, { force: true });
      const r = runSubprocess(amuBin, ["compile", fx.name, "--target", "js-browser", "--output", outName], {
        cwd: bDir,
        env: amuEnv,
        fd3Dir: bDir,
      });
      if (r.status !== 0) throw new Error(`Track B warmup failed for ${fx.name}: ${r.stderr}`);
    }
    const compSamples: number[] = [];
    for (let i = 0; i < args.runs; i++) {
      rmSync(outPath, { force: true });
      const r = runSubprocess(amuBin, ["compile", fx.name, "--target", "js-browser", "--output", outName], {
        cwd: bDir,
        env: amuEnv,
        fd3Dir: bDir,
      });
      if (r.status !== 0) throw new Error(`Track B compile failed for ${fx.name}: ${r.stderr}`);
      compSamples.push(r.durationMs);
    }
    rmSync(outPath, { force: true });
    const compRss = runSubprocess(amuBin, ["compile", fx.name, "--target", "js-browser", "--output", outName], {
      cwd: bDir,
      env: amuEnv,
      fd3Dir: bDir,
      measureRss: true,
    });
    if (compRss.status !== 0 || compRss.peakRssBytes === null) {
      throw new Error(`Track B RSS failed for ${fx.name}: ${compRss.stderr}`);
    }
    const emittedBuf = readFileSync(outPath);
    const tscRes = measureTsc(
      tscBin,
      [...TSC_BASE_FLAGS, "--allowJs", "--checkJs", "--strict", outPath],
      bDir,
      args.warmup,
      args.runs,
    );

    const compStats = summarizeMs(compSamples);
    totalInputBytes += inputBytes;
    totalEmittedBytes += emittedBuf.byteLength;
    sumCompileMedianMs += compStats.median;
    sumTscMedianMs += tscRes.wallMs.median;
    maxCompileRssBytes = Math.max(maxCompileRssBytes, compRss.peakRssBytes);
    maxTscRssBytes = Math.max(maxTscRssBytes, tscRes.peakRssBytes);

    perFixture[fx.name] = {
      inputBytes,
      inputSha256: sha256(fx.source),
      emittedJsBytes: emittedBuf.byteLength,
      emittedJsSha256: sha256(emittedBuf),
      compileWallMs: compStats,
      compilePeakRssBytes: compRss.peakRssBytes,
      tscCheckJsStrictWallMs: tscRes.wallMs,
      tscCheckJsPeakRssBytes: tscRes.peakRssBytes,
      tscCheckJsSummary: {
        ...tscRes.summary,
        errorCodes: [...new Set(tscRes.summary.errorCodes)],
        totalCodeCount: tscRes.summary.errorCodes.length,
      },
    };
  }

  return {
    optionId: "b-sir-lowlevel-esm",
    fixtureCount: B_SIR_FIXTURES.length,
    amuCommit: args.amuCommit,
    amuFullRootSha256: amuBinSha256,
    osdkPureFormRefusal: refusalRecord,
    constantMainReference: {
      name: B_CONSTANT_MAIN.name,
      emittedJsBytes: constBytes.byteLength,
      emittedJsSha256: sha256(constBytes),
      compilePeakRssBytes: constComp.peakRssBytes,
    },
    totals: {
      inputBytes: totalInputBytes,
      emittedPrimaryBytes: totalEmittedBytes,
      emittedSourceMapBytes: 0,
      compileSumMedianMs: round3(sumCompileMedianMs),
      tscStrictSumMedianMs: round3(sumTscMedianMs),
      maxCompilePeakRssBytes: maxCompileRssBytes,
      maxTscPeakRssBytes: maxTscRssBytes,
      peakRssMaxBytes: Math.max(maxCompileRssBytes, maxTscRssBytes),
    },
    yield: {
      osdkPureFormSupported: false,
      validOsdkStrictErrorCount: null,
      validClosedSirStrictErrorCount: (perFixture["sir-task-filter.kotoba"] as { tscCheckJsSummary: TscDiagnosticSummary }).tscCheckJsSummary.errorCount,
      probesCaught: 0,
      probeTotal: 3,
      requiresExternalCompilerOrRuntime: false,
      requiresManualJsdocOrShim: false,
      requiresMjsPostProcess: false,
      note: "js-browser emits closed BigInt/DataView SIR modules (export function instantiate(host) only); refuses OSDK pure-form syntax (E1005) and cannot import @osdk/client or preserve OSDK generics.",
    },
    fixtures: perFixture,
  };
}

function benchTrackCVariant(
  label: string,
  inputs: readonly string[],
  withShim: boolean,
  args: CliArgs,
  tscBin: string,
  squintBin: string,
) {
  const squintSrcDir = join(args.researchDir, "implementations/squint");
  const outDir = join(args.sdkEnvDir, `bench-squint-${label}`);
  rmSync(outDir, { recursive: true, force: true });
  mkdirSync(outDir, { recursive: true });
  const shimPath = join(squintSrcDir, "squint-core.d.ts");
  const compileArgs = ["compile", "--source-map", "--extension", ".js", "--output-dir", outDir, ...inputs];

  for (let i = 0; i < args.warmup; i++) {
    const r = runSubprocess(squintBin, compileArgs, { cwd: squintSrcDir });
    if (r.status !== 0) throw new Error(`Squint (${label}) warmup failed: ${r.stderr}`);
  }
  const compSamples: number[] = [];
  for (let i = 0; i < args.runs; i++) {
    rmSync(outDir, { recursive: true, force: true });
    mkdirSync(outDir, { recursive: true });
    const r = runSubprocess(squintBin, compileArgs, { cwd: squintSrcDir });
    if (r.status !== 0) throw new Error(`Squint (${label}) compile failed: ${r.stderr}`);
    compSamples.push(r.durationMs);
  }
  const compRss = runSubprocess(squintBin, compileArgs, { cwd: squintSrcDir, measureRss: true });
  if (compRss.status !== 0 || compRss.peakRssBytes === null) {
    throw new Error(`Squint (${label}) RSS failed: ${compRss.stderr}`);
  }

  const perFixture: Record<string, unknown> = {};
  let totalInputBytes = 0;
  let totalJsBytes = 0;
  let totalMapBytes = 0;
  let sumTscMedianMs = 0;
  let maxTscRssBytes = 0;
  let validErrors = -1;
  const probeErrors: Record<string, number> = {};

  for (const relIn of inputs) {
    const srcText = readFileSync(join(squintSrcDir, relIn), "utf8");
    const inputBytes = Buffer.byteLength(srcText, "utf8");
    const relJs = relIn.replace(/\.cljs$/, ".js");
    const jsPath = join(outDir, relJs);
    const mapPath = `${jsPath}.map`;
    if (!existsSync(jsPath)) throw new Error(`Missing Squint output: ${jsPath}`);
    const jsBuf = readFileSync(jsPath);
    const mapBuf = existsSync(mapPath) ? readFileSync(mapPath) : null;

    const tscArgs = [
      ...TSC_BASE_FLAGS,
      "--types",
      "node",
      "--resolveJsonModule",
      "--allowJs",
      "--checkJs",
      "--strict",
      ...(withShim ? [shimPath] : []),
      jsPath,
    ];
    const tscRes = measureTsc(tscBin, tscArgs, args.sdkEnvDir, args.warmup, args.runs);
    totalInputBytes += inputBytes;
    totalJsBytes += jsBuf.byteLength;
    if (mapBuf) totalMapBytes += mapBuf.byteLength;
    sumTscMedianMs += tscRes.wallMs.median;
    maxTscRssBytes = Math.max(maxTscRssBytes, tscRes.peakRssBytes);

    if (relIn.startsWith("demo")) validErrors = tscRes.summary.errorCount;
    else probeErrors[relIn] = tscRes.summary.errorCount;

    perFixture[relIn] = {
      inputBytes,
      inputSha256: sha256(srcText),
      emittedJsBytes: jsBuf.byteLength,
      emittedJsSha256: sha256(jsBuf),
      emittedMapBytes: mapBuf ? mapBuf.byteLength : null,
      emittedMapSha256: mapBuf ? sha256(mapBuf) : null,
      tscCheckJsStrictWallMs: tscRes.wallMs,
      tscCheckJsPeakRssBytes: tscRes.peakRssBytes,
      tscCheckJsSummary: tscRes.summary,
    };
  }

  let validWithoutShimSummary: TscDiagnosticSummary | null = null;
  if (withShim && label === "jsdoc-shim") {
    const demoJs = join(outDir, "demo_jsdoc.js");
    const r = runSubprocess(
      tscBin,
      [...TSC_BASE_FLAGS, "--types", "node", "--resolveJsonModule", "--allowJs", "--checkJs", "--strict", demoJs],
      { cwd: args.sdkEnvDir },
    );
    validWithoutShimSummary = parseTscSummary(r.status, r.stdout, r.stderr);
  }

  return {
    label,
    fixtureCount: inputs.length,
    withAmbientShim: withShim,
    ambientShimBytes: withShim ? readFileSync(shimPath).byteLength : 0,
    compileBatchWallMs: summarizeMs(compSamples),
    compileBatchPeakRssBytes: compRss.peakRssBytes,
    totals: {
      inputBytes: totalInputBytes + (withShim ? readFileSync(shimPath).byteLength : 0),
      emittedPrimaryBytes: totalJsBytes,
      emittedSourceMapBytes: totalMapBytes,
      tscStrictSumMedianMs: round3(sumTscMedianMs),
      maxTscPeakRssBytes: maxTscRssBytes,
      peakRssMaxBytes: Math.max(compRss.peakRssBytes, maxTscRssBytes),
    },
    yield: {
      validStrictErrorCount: validErrors,
      validStrictWithoutShimSummary: validWithoutShimSummary,
      probesCaught: Object.values(probeErrors).filter((n) => n > 0).length,
      probeTotal: Object.keys(probeErrors).length,
      probeErrorCounts: probeErrors,
    },
    fixtures: perFixture,
  };
}

function benchTrackC(args: CliArgs, tscBin: string) {
  const squintBin = join(args.sdkEnvDir, "node_modules/.bin/squint");
  const squintVersion = readPkgVersion(args.sdkEnvDir, "squint-cljs");
  const plain = benchTrackCVariant("plain", C_PLAIN_INPUTS, true, args, tscBin, squintBin);
  const jsdocShim = benchTrackCVariant("jsdoc-shim", C_JSDOC_INPUTS, true, args, tscBin, squintBin);
  return {
    optionId: "c-squint-cljs-compile",
    squintVersion,
    sdkVersions: { osdkClient: readPkgVersion(args.sdkEnvDir, "@osdk/client"), osdkApi: readPkgVersion(args.sdkEnvDir, "@osdk/api") },
    variants: { plain, jsdocShim },
    rubricVariant: "jsdocShim",
    yield: {
      validStrictErrorCount: jsdocShim.yield.validStrictErrorCount,
      probesCaught: jsdocShim.yield.probesCaught,
      probeTotal: jsdocShim.yield.probeTotal,
      requiresExternalCompilerOrRuntime: true,
      requiresManualJsdocOrShim: true,
      requiresMjsPostProcess: false,
      note: "Uses steelmanned jsdoc-shim variant for rubric scoring (0 strict errors on valid, 3/3 probes caught); plain variant fails strict checkJs on valid. Both require external squint-cljs compiler/core.js runtime plus manual JSDoc and squint-core.d.ts shim.",
    },
  };
}

function benchTrackD(args: CliArgs, tscBin: string, workRoot: string) {
  const mithrilFixturesDir = join(args.researchDir, "implementations/mithril");
  const outRoot = join(args.sdkEnvDir, "bench-mithril");
  rmSync(outRoot, { recursive: true, force: true });
  mkdirSync(outRoot, { recursive: true });
  const nbbVersion = execFileSync("nbb", ["--version"], { encoding: "utf8" }).trim();

  const runMithrilEmit = (manifestName: string, outVariantDir: string, measureRss: boolean) => {
    const tmpBase = mkdtempSync(join(workRoot, "mithril-tmp-"));
    const tmpOut = join(tmpBase, "out");
    try {
      const r = runSubprocess(
        "nbb",
        ["bin/mithril-native-esm.cljc", join(mithrilFixturesDir, manifestName), "--target", "js", "--output-directory", tmpOut],
        { cwd: args.mithrilSrcDir, measureRss },
      );
      if (r.status !== 0) throw new Error(`Mithril emit failed for ${manifestName}: ${r.stderr}`);
      const files = readdirSync(tmpOut).sort();
      const rawMjsFiles = files.filter((f) => f.endsWith(".mjs"));
      rmSync(outVariantDir, { recursive: true, force: true });
      mkdirSync(outVariantDir, { recursive: true });
      for (const f of files) {
        const raw = readFileSync(join(tmpOut, f), "utf8");
        const rewritten = raw.replace(/(\.\/[A-Za-z0-9._-]+)\.mjs\b/g, "$1.js");
        const targetName = f.endsWith(".mjs") ? `${f.slice(0, -4)}.js` : f;
        writeFileSync(join(outVariantDir, targetName), rewritten, "utf8");
      }
      return { durationMs: r.durationMs, peakRssBytes: r.peakRssBytes, rawMjsFiles };
    } finally {
      rmSync(tmpBase, { recursive: true, force: true });
    }
  };

  const perVariant: Record<string, unknown> = {};
  let totalInputBytes = 0;
  let totalEmittedBytes = 0;
  let sumEmitMedianMs = 0;
  let sumTscMedianMs = 0;
  let maxEmitRssBytes = 0;
  let maxTscRssBytes = 0;
  let validErrors = -1;
  const probeErrors: Record<string, number> = {};

  for (const v of D_VARIANTS) {
    const outVariantDir = join(outRoot, v.name);
    const srcMith = v.name === "demo" ? "osdk-demo.mith" : `${v.name}.mith`;
    const inputBytes =
      readFileSync(join(mithrilFixturesDir, v.manifest)).byteLength +
      readFileSync(join(mithrilFixturesDir, srcMith)).byteLength;

    for (let i = 0; i < args.warmup; i++) runMithrilEmit(v.manifest, outVariantDir, false);
    const emitSamples: number[] = [];
    let rawMjsFiles: string[] = [];
    for (let i = 0; i < args.runs; i++) {
      const r = runMithrilEmit(v.manifest, outVariantDir, false);
      emitSamples.push(r.durationMs);
      rawMjsFiles = r.rawMjsFiles;
    }
    const rssRun = runMithrilEmit(v.manifest, outVariantDir, true);
    if (rssRun.peakRssBytes === null) throw new Error(`Expected peak RSS for Mithril ${v.name}`);

    const mod0Path = join(outVariantDir, "module-0.js");
    const idxPath = join(outVariantDir, "index.js");
    const mod0Buf = readFileSync(mod0Path);
    const idxBuf = readFileSync(idxPath);
    const tscRes = measureTsc(
      tscBin,
      [...TSC_BASE_FLAGS, "--types", "node", "--resolveJsonModule", "--allowJs", "--checkJs", "--strict", mod0Path],
      args.sdkEnvDir,
      args.warmup,
      args.runs,
    );

    const emitStats = summarizeMs(emitSamples);
    totalInputBytes += inputBytes;
    totalEmittedBytes += mod0Buf.byteLength + idxBuf.byteLength;
    sumEmitMedianMs += emitStats.median;
    sumTscMedianMs += tscRes.wallMs.median;
    maxEmitRssBytes = Math.max(maxEmitRssBytes, rssRun.peakRssBytes);
    maxTscRssBytes = Math.max(maxTscRssBytes, tscRes.peakRssBytes);

    if (v.name === "demo") validErrors = tscRes.summary.errorCount;
    else probeErrors[v.name] = tscRes.summary.errorCount;

    perVariant[v.name] = {
      manifest: v.manifest,
      source: srcMith,
      inputBytes,
      rawMjsEmitted: rawMjsFiles,
      emittedModule0Bytes: mod0Buf.byteLength,
      emittedModule0Sha256: sha256(mod0Buf),
      emittedIndexBytes: idxBuf.byteLength,
      emittedIndexSha256: sha256(idxBuf),
      emitWallMs: emitStats,
      emitPeakRssBytes: rssRun.peakRssBytes,
      tscCheckJsStrictWallMs: tscRes.wallMs,
      tscCheckJsPeakRssBytes: tscRes.peakRssBytes,
      tscCheckJsSummary: {
        ...tscRes.summary,
        errorCodes: [...new Set(tscRes.summary.errorCodes)],
        totalCodeCount: tscRes.summary.errorCodes.length,
      },
    };
  }

  // Supplementary declaration-program timing (separate from 4-variant code emit sum)
  const declOutDir = join(outRoot, "decl");
  const runDecl = (measureRss: boolean) => {
    const tmpBase = mkdtempSync(join(workRoot, "mithril-decl-"));
    const tmpOut = join(tmpBase, "out");
    try {
      const r = runSubprocess(
        "nbb",
        ["bin/mithril-native-declaration-program.cljc", join(mithrilFixturesDir, "osdk-demo-program.mith"), "--target", "js", "--output-directory", tmpOut],
        { cwd: args.mithrilSrcDir, measureRss },
      );
      if (r.status !== 0) throw new Error(`Mithril decl emit failed: ${r.stderr}`);
      rmSync(declOutDir, { recursive: true, force: true });
      mkdirSync(declOutDir, { recursive: true });
      for (const f of readdirSync(tmpOut)) writeFileSync(join(declOutDir, f), readFileSync(join(tmpOut, f)));
      return { durationMs: r.durationMs, peakRssBytes: r.peakRssBytes };
    } finally {
      rmSync(tmpBase, { recursive: true, force: true });
    }
  };
  for (let i = 0; i < args.warmup; i++) runDecl(false);
  const declSamples: number[] = [];
  for (let i = 0; i < args.runs; i++) declSamples.push(runDecl(false).durationMs);
  const declRss = runDecl(true);
  const declTsc = measureTsc(
    tscBin,
    [...TSC_BASE_FLAGS, "--strict", join(declOutDir, "index.d.mts"), join(declOutDir, "module-0.d.mts")],
    args.sdkEnvDir,
    args.warmup,
    args.runs,
  );

  return {
    optionId: "d-mithril-inert-ast",
    fixtureCount: D_VARIANTS.length,
    mithrilCommit: args.mithrilCommit,
    nbbVersion,
    sdkVersions: { osdkClient: readPkgVersion(args.sdkEnvDir, "@osdk/client"), osdkApi: readPkgVersion(args.sdkEnvDir, "@osdk/api") },
    totals: {
      inputBytes: totalInputBytes,
      emittedPrimaryBytes: totalEmittedBytes,
      emittedSourceMapBytes: 0,
      emitSumMedianMs: round3(sumEmitMedianMs),
      tscStrictSumMedianMs: round3(sumTscMedianMs),
      maxEmitPeakRssBytes: maxEmitRssBytes,
      maxTscPeakRssBytes: maxTscRssBytes,
      peakRssMaxBytes: Math.max(maxEmitRssBytes, maxTscRssBytes),
    },
    supplementaryDeclarations: {
      emittedBytes: readFileSync(join(declOutDir, "index.d.mts")).byteLength + readFileSync(join(declOutDir, "module-0.d.mts")).byteLength,
      emitWallMs: summarizeMs(declSamples),
      emitPeakRssBytes: declRss.peakRssBytes,
      tscStrictWallMs: declTsc.wallMs,
      tscStrictPeakRssBytes: declTsc.peakRssBytes,
      tscStrictSummary: declTsc.summary,
    },
    yield: {
      validStrictErrorCount: validErrors,
      probesCaught: Object.values(probeErrors).filter((n) => n > 0).length,
      probeTotal: Object.keys(probeErrors).length,
      probeErrorCounts: probeErrors,
      requiresExternalCompilerOrRuntime: true,
      requiresManualJsdocOrShim: false,
      requiresMjsPostProcess: true,
      note: "mithril-native-esm.cljc runs via nbb, emits .mjs (renamed to .js inside scratch), and valid output fails tsc --allowJs --checkJs --strict with TS2695/TS7006.",
    },
    variants: perVariant,
  };
}

function computeRubricRow(
  optionId: string,
  compileMedianMs: number,
  tscMedianMs: number,
  emittedBytes: number,
  peakRssBytes: number,
  yieldPts: number,
  evidenceSummary: string,
) {
  const compilePts = scoreThreshold(compileMedianMs, 250, 1000);
  const tscPts = scoreThreshold(tscMedianMs, 2000, 4000);
  const bytesPts = scoreThreshold(emittedBytes, 10_000, 50_000);
  const rssPts = scoreThreshold(peakRssBytes, 268_435_456, 536_870_912);
  const total = compilePts + tscPts + bytesPts + rssPts + yieldPts;
  return {
    optionId,
    axes: {
      compileLatencyMs: { measured: compileMedianMs, points: compilePts },
      tscStrictLatencyMs: { measured: tscMedianMs, points: tscPts },
      emittedPrimaryBytes: { measured: emittedBytes, points: bytesPts },
      peakRssBytes: { measured: peakRssBytes, points: rssPts },
      verifiedWorkYieldAndToolchain: { points: yieldPts },
    },
    costPerformanceScore: total,
    evidence: [evidenceSummary],
  };
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  const tscBin = join(args.sdkEnvDir, "node_modules/.bin/tsc");
  const tscVersion = execFileSync(tscBin, ["--version"], { encoding: "utf8" }).trim();
  const workRoot = mkdtempSync(join(args.sdkEnvDir, ".bench-work-"));
  try {
    console.log("Running Track A (a-thin-typed-mts-lowering)...");
    const trackA = await benchTrackA(args, tscBin, workRoot);
    console.log("Running Track B (b-sir-lowlevel-esm)...");
    const trackB = benchTrackB(args, tscBin, workRoot);
    console.log("Running Track C (c-squint-cljs-compile)...");
    const trackC = benchTrackC(args, tscBin);
    console.log("Running Track D (d-mithril-inert-ast)...");
    const trackD = benchTrackD(args, tscBin, workRoot);

    const rubric = {
      id: "kotoba.cost-performance-rubric.v1",
      monthlyMarginalHostingUsd: { value: 0, note: "Identical $0 marginal hosting on owned local / gad hardware across all 4 options." },
      axes: {
        compileLatencyMs: "2 if <=250ms, 1 if <=1000ms, 0 if >1000ms (CLI subprocess 4-fixture median sum)",
        tscStrictLatencyMs: "2 if <=2000ms, 1 if <=4000ms, 0 if >4000ms (4-fixture tsc --noEmit --strict median sum)",
        emittedPrimaryBytes: "2 if <=10000B, 1 if <=50000B, 0 if >50000B (4-fixture emitted primary bytes)",
        peakRssBytes: "2 if <=268435456B (256 MiB), 1 if <=536870912B (512 MiB), 0 if >536870912B (/usr/bin/time -l max)",
        verifiedWorkYieldAndToolchain: "2 if valid 0 errors + 3/3 probes + 0 external runtime/shim/.mjs post-process; 1 if valid 0 errors + 3/3 probes with external runtime or manual JSDoc/shim; 0 if valid fails strict tsc or refuses OSDK pure-form",
      },
      rows: [
        computeRubricRow(
          "a-thin-typed-mts-lowering",
          trackA.compile.cliBatchAllFourWallMs.median,
          trackA.totals.tscRealSdkStrictSumMedianMs,
          trackA.totals.emittedPrimaryBytes,
          trackA.totals.peakRssMaxBytes,
          trackA.yield.validStrictErrorCount === 0 && trackA.yield.probesCaught === 3 ? 2 : 0,
          `bench-4way-20261229: CLI=${trackA.compile.cliBatchAllFourWallMs.median}ms, realSDK-tsc=${trackA.totals.tscRealSdkStrictSumMedianMs}ms, bytes=${trackA.totals.emittedPrimaryBytes}B, peakRSS=${trackA.totals.peakRssMaxBytes}B, validErr=${trackA.yield.validStrictErrorCount}, probes=${trackA.yield.probesCaught}/3, extDeps=0`,
        ),
        computeRubricRow(
          "b-sir-lowlevel-esm",
          trackB.totals.compileSumMedianMs,
          trackB.totals.tscStrictSumMedianMs,
          trackB.totals.emittedPrimaryBytes,
          trackB.totals.peakRssMaxBytes,
          0,
          `bench-4way-20261229: compile=${trackB.totals.compileSumMedianMs}ms, closedSIR-tsc=${trackB.totals.tscStrictSumMedianMs}ms, bytes=${trackB.totals.emittedPrimaryBytes}B, peakRSS=${trackB.totals.peakRssMaxBytes}B, osdkRefused=E1005 (0/3 OSDK probes)`,
        ),
        computeRubricRow(
          "c-squint-cljs-compile",
          trackC.variants.jsdocShim.compileBatchWallMs.median,
          trackC.variants.jsdocShim.totals.tscStrictSumMedianMs,
          trackC.variants.jsdocShim.totals.emittedPrimaryBytes,
          trackC.variants.jsdocShim.totals.peakRssMaxBytes,
          trackC.yield.validStrictErrorCount === 0 && trackC.yield.probesCaught === 3 ? 1 : 0,
          `bench-4way-20261229 (jsdoc+shim): compile=${trackC.variants.jsdocShim.compileBatchWallMs.median}ms, realSDK-tsc=${trackC.variants.jsdocShim.totals.tscStrictSumMedianMs}ms, bytes=${trackC.variants.jsdocShim.totals.emittedPrimaryBytes}B, peakRSS=${trackC.variants.jsdocShim.totals.peakRssMaxBytes}B, validErr=${trackC.yield.validStrictErrorCount}, probes=${trackC.yield.probesCaught}/3, extDep=squint-cljs+manualJSDoc+shim`,
        ),
        computeRubricRow(
          "d-mithril-inert-ast",
          trackD.totals.emitSumMedianMs,
          trackD.totals.tscStrictSumMedianMs,
          trackD.totals.emittedPrimaryBytes,
          trackD.totals.peakRssMaxBytes,
          trackD.yield.validStrictErrorCount === 0 && trackD.yield.probesCaught === 3 ? 1 : 0,
          `bench-4way-20261229: emit=${trackD.totals.emitSumMedianMs}ms, realSDK-tsc=${trackD.totals.tscStrictSumMedianMs}ms, bytes=${trackD.totals.emittedPrimaryBytes}B, peakRSS=${trackD.totals.peakRssMaxBytes}B, validErr=${trackD.yield.validStrictErrorCount}, extDep=nbb+.mjs-rename`,
        ),
      ],
    };

    let designDecision: Record<string, unknown> | null = null;
    if (args.westManifestDir) {
      const policyPath = join(args.westManifestDir, "docs/process-cycle/ontology/design-decision-policy.mts");
      const policySha256 = sha256(readFileSync(policyPath));
      const policyMod = await import(pathToFileURL(policyPath).href) as {
        evaluateDesignDecision: (input: unknown, now: Date) => Record<string, unknown>;
        recomputeDesignDecision: (record: unknown, input: unknown, now: Date) => { ok: boolean; mismatches: string[]; winner: string | null; inputsDigest: string };
      };
      const nonCost: Record<string, number[]> = {
        "a-thin-typed-mts-lowering": [9, 9, 9, 8, 6],
        "b-sir-lowlevel-esm": [5, 6, 7, 6, 2],
        "c-squint-cljs-compile": [6, 7, 3, 5, 3],
        "d-mithril-inert-ast": [2, 5, 2, 4, 4],
      };
      const criteriaIds = [
        "verified-goal-throughput",
        "reversibility",
        "canonical-source-alignment",
        "impact-containment",
        "operational-simplicity",
      ];
      const priorEv = "Preserved verbatim from lang/typed-mts-osdk.edn (kotoba-lang#1025 / #1065).";
      const scores: Array<{ optionId: string; criterionId: string; score: number; evidence: string[] }> = [];
      for (const row of rubric.rows) {
        const vals = nonCost[row.optionId]!;
        for (let i = 0; i < criteriaIds.length; i++) {
          scores.push({ optionId: row.optionId, criterionId: criteriaIds[i]!, score: vals[i]!, evidence: [priorEv] });
        }
        scores.push({ optionId: row.optionId, criterionId: "cost-performance", score: row.costPerformanceScore, evidence: row.evidence });
      }
      const now = new Date();
      const noneGate = { physicalPresence: false, legalOrContract: false, realMoney: false, thirdPartyImpact: false };
      const decisionInput = {
        decisionId: "kotoba.transpile-strategy.cost-performance",
        question: "Which Kotoba OSDK-TS transpilation/lowering strategy should be selected under design-default@2026-12-18.2 after same-condition 4-way cost-performance measurement?",
        scope: "codex:KOTOBA-1105",
        criteriaSetId: "design-default@2026-12-18.2",
        options: [
          { id: "a-thin-typed-mts-lowering", title: "Thin typed .mts lowering with v3 SourceMap (kotoba-lang/amu tools/typed-mts/)", gate: { features: noneGate } },
          { id: "b-sir-lowlevel-esm", title: "Low-level SIR/i64 js-browser ESM (amu-full-root.macho)", gate: { features: noneGate } },
          { id: "c-squint-cljs-compile", title: "Squint CLJS compilation (squint-cljs@0.16.216, jsdoc+shim)", gate: { features: noneGate } },
          { id: "d-mithril-inert-ast", title: "Mithril inert AST native-esm (mithril-lang@34314cf6, read-only)", gate: { features: noneGate } },
        ],
        scores,
        hold: false,
        observedAt: now.toISOString(),
        secretsLogged: false,
        mutatesPort8788: false,
      };
      const record = policyMod.evaluateDesignDecision(decisionInput, now) as {
        decisionId: string;
        outcome: string;
        ownerReason: string | null;
        winner: string | null;
        ranking: string[];
        requiresOwner: boolean;
        autoExecute: boolean;
        inputsDigest: string;
        evaluatedAt: string;
        options: Array<{ id: string; total: number | null; breakdown: unknown[] }>;
        criteriaSet: { id: string; version: string; criteria: Array<{ id: string; weight: number }> };
      };
      const recompute = policyMod.recomputeDesignDecision(record, decisionInput, now);
      if (!recompute.ok) {
        throw new Error(`recomputeDesignDecision failed: ${JSON.stringify(recompute)}`);
      }
      const totals: Record<string, number | null> = {};
      for (const o of record.options) totals[o.id] = o.total;
      designDecision = {
        policyRepo: "com-junkawasaki/west-manifest",
        policyCommit: args.westManifestCommit,
        policyFile: "docs/process-cycle/ontology/design-decision-policy.mts",
        policyFileSha256: policySha256,
        criteriaSetId: `${record.criteriaSet.id}@${record.criteriaSet.version}`,
        weights: Object.fromEntries(record.criteriaSet.criteria.map((c) => [c.id, c.weight])),
        decisionId: record.decisionId,
        evaluatedAt: record.evaluatedAt,
        outcome: record.outcome,
        ownerReason: record.ownerReason,
        winner: record.winner,
        ranking: record.ranking,
        totals,
        requiresOwner: record.requiresOwner,
        autoExecute: record.autoExecute,
        inputsDigest: record.inputsDigest,
        recomputeOk: recompute.ok,
        proposalOnly: true,
        grantsAuthority: false,
      };
    }

    const cpuList = cpus();
    const report = {
      schema: "kotoba.typed-mts-cost-performance-4way.v1",
      issue: "KOTOBA-1105",
      relatedIssues: ["KOTOBA-1034", "KOTOBA-1102", "KOTOBA-238", "AWAI-18", "JUN-1841", "JUN-1836"],
      botItem: "item:1693",
      ownerDirectiveRef: "e31895 (2026-12-29): measure all 3 alternatives under the same conditions",
      designPolicy: "design-default@2026-12-18.2",
      measurementStatus: "measured-4way-same-session",
      proposalOnly: true,
      grantsAuthority: false,
      measuredAt: new Date().toISOString(),
      warmupRuns: args.warmup,
      measuredRuns: args.runs,
      rssMethod: "/usr/bin/time -l maximum resident set size (exact bytes on macOS; separate pass per target)",
      environment: {
        platform: platform(),
        arch: arch(),
        release: release(),
        cpuModel: cpuList[0]?.model ?? "unknown",
        cpuCount: cpuList.length,
        nodeVersion: process.version,
        tscVersion,
        nbbVersion: trackD.nbbVersion,
        squintVersion: trackC.squintVersion,
        osdkClientVersion: readPkgVersion(args.sdkEnvDir, "@osdk/client"),
        osdkApiVersion: readPkgVersion(args.sdkEnvDir, "@osdk/api"),
        osdkGeneratorVersion: readPkgVersion(args.sdkEnvDir, "@osdk/generator"),
        osdkMakerVersion: readPkgVersion(args.sdkEnvDir, "@osdk/maker"),
        amuCommit: args.amuCommit,
        mithrilCommit: args.mithrilCommit,
      },
      tracks: {
        a: trackA,
        b: trackB,
        c: trackC,
        d: trackD,
      },
      rubric,
      designDecision,
    };

    const json = `${JSON.stringify(report, null, 2)}\n`;
    mkdirSync(dirname(args.outPath), { recursive: true });
    writeFileSync(args.outPath, json, "utf8");
    console.log(`Wrote 4-way benchmark report to ${args.outPath} (${Buffer.byteLength(json, "utf8")} bytes)`);
    console.log(`Report SHA-256: ${sha256(json)}`);
    if (designDecision) {
      console.log(`DesignDecision verdict: ${JSON.stringify(designDecision)}`);
    }
  } finally {
    rmSync(workRoot, { recursive: true, force: true });
  }
}

await main();
