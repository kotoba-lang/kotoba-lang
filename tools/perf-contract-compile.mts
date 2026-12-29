/**
 * Deterministic N / 10N Compile & SIR Performance Contract (KOTOBA-1106 / AWAI-4729 §7.4).
 *
 * Implements `perf-kotoba-compile-sir-kexe` using pure deterministic operation counts
 * (AST passes, SIR passes, reads, writes, IR nodes, quadratic re-analyses) rather than
 * noisy wall-clock timers. Wall-clock time is preserved explicitly as "unmeasured" (AWAI-18).
 *
 * Pure module: zero node:fs sync I/O and zero polling timers (ratchet-sync-io-and-polling).
 * Zero external npm dependencies; Node built-ins + existing repo .mts exports only.
 */
import { lintKotoba } from "./kotoba-fmt-lint.mts";
import {
  cidv1DagCbor,
  encodeDagCbor,
  isValidCidV1,
  parseOntologyModule,
  scanPureFormSyntax,
  sformNodeToJs,
  type IpldValue,
  type ParsedOntologyModule,
  type SFormNode,
} from "./sonzai-sdk.mts";

export const PERF_CONTRACT_ID = "perf-kotoba-compile-sir-kexe" as const;
export const PERF_CONTRACT_SCHEMA = "kotoba.perf-contract.compile-sir.v1" as const;

export const PERF_BUDGETS = {
  maxPassesPerModule: 4,
  maxReadsPerModule: 2,
  maxTenNRatio: 10.5,
  maxQuadraticReanalyses: 0,
} as const;

export interface ModuleSourceProvider {
  readSource(moduleId: string): string;
}

export interface SirArtifactSink {
  writeSir(moduleId: string, sirCid: string, sirBytes: Uint8Array): void;
}

export interface PerfOperationCounters {
  readonly moduleCount: number;
  readonly astPasses: number;
  readonly sirPasses: number;
  readonly totalPasses: number;
  readonly fileReads: number;
  readonly fileWrites: number;
  readonly irNodes: number;
  readonly quadraticReanalyses: number;
  readonly passesPerModule: number;
  readonly readsPerModule: number;
  readonly wallClockMs: "unmeasured";
}

export interface CompiledSirModule {
  readonly moduleId: string;
  readonly moduleName: string;
  readonly sourceModuleCid: string;
  readonly sirCid: string;
  readonly sirBytes: Uint8Array;
  readonly irNodeCount: number;
  readonly importedCids: readonly string[];
}

export interface BatchCompileResult {
  readonly contractId: typeof PERF_CONTRACT_ID;
  readonly schema: typeof PERF_CONTRACT_SCHEMA;
  readonly modules: readonly CompiledSirModule[];
  readonly counters: PerfOperationCounters;
}

export interface PerfContractViolation {
  readonly code:
    | "invalid-module-scale"
    | "passes-per-module-exceeded"
    | "reads-per-module-exceeded"
    | "quadratic-reanalysis"
    | "scaling-ratio-exceeded"
    | "wall-clock-coerced";
  readonly message: string;
}

export interface PerfContractEvaluation {
  readonly contractId: typeof PERF_CONTRACT_ID;
  readonly ok: boolean;
  readonly violations: readonly PerfContractViolation[];
  readonly ratios: {
    readonly totalPassesRatio: number | "unmeasured";
    readonly fileReadsRatio: number | "unmeasured";
    readonly irNodesRatio: number | "unmeasured";
  };
}

function sortedStringList(node: SFormNode | undefined): string[] {
  if (!node) return [];
  const js = sformNodeToJs(node);
  return Array.isArray(js) ? [...new Set(js.map(String))].sort() : [];
}

function extractImports(mod: ParsedOntologyModule): string[] {
  return sortedStringList(mod.header["imports"]);
}

/**
 * Generates a valid pure `.kotoba` ontology module for deterministic N/10N DAG benchmarks.
 */
export function generateSyntheticKotobaModule(index: number, importId?: string): string {
  const padded = String(index).padStart(3, "0");
  const importsClause = importId !== undefined ? `\n  (:imports ["${importId}"])` : "";
  return [
    `; Synthetic N/10N compile benchmark module ${padded} (KOTOBA-1106).`,
    `(ontology bench.mod-${padded}`,
    `  (:version 1)`,
    `  (:schema-version "kotoba/oac/v1")`,
    `  (:status :proposed)`,
    `  (:iri-base "https://kotoba-lang.org/ns/bench-mod-${padded}#")${importsClause}`,
    ``,
    `  (class :bench/Item-${padded}`,
    `    (:extends [:kotoba/Artifact])`,
    `    (:identity-kind :cid/definition-v2)`,
    `    (:meaning "Benchmark artifact class for module ${padded}."))`,
    ``,
    `  (property :bench/tag-${padded}`,
    `    (:domain :bench/Item-${padded})`,
    `    (:range :kotoba/String)`,
    `    (:cardinality :one)`,
    `    (:meaning "Deterministic tag property for module ${padded}."))`,
    ``,
    `  (action :bench/emit-${padded}`,
    `    (:params [[:item :cid/definition-v2]])`,
    `    (:reads [:bench/Item-${padded}])`,
    `    (:writes [:kotoba/Review])`,
    `    (:effect-row #{:graph/assert})`,
    `    (:capabilities #{:host/graph-assert})`,
    `    (:consistency :validated)`,
    `    (:modes #{:validate-only :validate-and-execute})`,
    `    (:receipt-required true)`,
    `    (:authority-source :host-grant-intersection)`,
    `    (:meaning "Deterministic action for module ${padded}.")))`,
    ``,
  ].join("\n");
}

function lowerToSirWithImports(
  moduleId: string,
  mod: ParsedOntologyModule,
  importedCids: readonly string[],
): { readonly compiled: CompiledSirModule } {
  const declarations = [...mod.declarations]
    .map((d) => {
      const clauseKeys = Object.keys(d.clauses).sort();
      return {
        head: d.head,
        id: d.id,
        clauseKeys,
        effectRow: sortedStringList(d.clauses["effect-row"]),
        capabilities: sortedStringList(d.clauses["capabilities"]),
      };
    })
    .sort((a, b) => (a.head === b.head ? a.id.localeCompare(b.id) : a.head.localeCompare(b.head)));

  const irNodeCount = declarations.reduce((sum, d) => sum + 1 + d.clauseKeys.length, 0);
  const ipld: IpldValue = {
    schema: PERF_CONTRACT_SCHEMA,
    moduleId,
    moduleName: mod.moduleName,
    sourceModuleCid: mod.ontologyCid,
    importedCids: [...importedCids],
    declarationCount: BigInt(declarations.length),
    irNodeCount: BigInt(irNodeCount),
    declarations: declarations.map((d) => ({
      head: d.head,
      id: d.id,
      clauseKeys: [...d.clauseKeys],
      effectRow: [...d.effectRow],
      capabilities: [...d.capabilities],
    })),
  };

  const sirBytes = encodeDagCbor(ipld);
  const sirCid = cidv1DagCbor(sirBytes);
  if (!isValidCidV1(sirCid)) {
    throw new Error(`Invalid SIR CID generated for ${moduleId}: ${sirCid}`);
  }

  return {
    compiled: {
      moduleId,
      moduleName: mod.moduleName,
      sourceModuleCid: mod.ontologyCid,
      sirCid,
      sirBytes,
      irNodeCount,
      importedCids: [...importedCids],
    },
  };
}

/**
 * Compiles a batch of `.kotoba` modules into canonical DAG-CBOR SIR artifacts in O(1)/module.
 * Each module in `moduleIds` is read once, parsed once, linted once, and lowered once.
 * Declared intra-batch imports are compiled in topological order via memoization.
 */
export function compileSirBatch(
  moduleIds: readonly string[],
  provider: ModuleSourceProvider,
  sink?: SirArtifactSink,
): BatchCompileResult {
  const uniqueIds = [...new Set(moduleIds)];
  const moduleSet = new Set(uniqueIds);
  const visitCounts = new Map<string, number>();
  const compiledMap = new Map<string, CompiledSirModule>();
  const inProgress = new Set<string>();
  const orderedOutput: CompiledSirModule[] = [];

  let astPasses = 0;
  let sirPasses = 0;
  let fileReads = 0;
  let fileWrites = 0;
  let irNodes = 0;
  let quadraticReanalyses = 0;

  const compileOne = (id: string): CompiledSirModule => {
    const existing = compiledMap.get(id);
    if (existing !== undefined) {
      return existing;
    }
    if (inProgress.has(id)) {
      throw new Error(`Cyclic module import detected involving '${id}'`);
    }

    inProgress.add(id);
    const prevVisits = visitCounts.get(id) ?? 0;
    visitCounts.set(id, prevVisits + 1);
    if (prevVisits >= 1) {
      quadraticReanalyses += 1;
    }

    const source = provider.readSource(id);
    fileReads += 1;

    // Pass 1: pure S-form syntax scan + ontology AST parse
    scanPureFormSyntax(source);
    const parsed = parseOntologyModule(source, id);
    astPasses += 1;

    // Pass 2: static lint check (fail closed on errors)
    const lint = lintKotoba(source, { file: id });
    astPasses += 1;
    if (lint.errorCount > 0) {
      throw new Error(`Lint errors in ${id}: ${JSON.stringify(lint.diagnostics)}`);
    }

    // Resolve intra-batch dependencies in O(1) via memoized compiledMap
    const importedCids: string[] = [];
    for (const depId of extractImports(parsed)) {
      if (moduleSet.has(depId)) {
        const depCompiled = compileOne(depId);
        importedCids.push(depCompiled.sirCid);
      }
    }
    importedCids.sort();

    // Pass 3: SIR lowering + canonical DAG-CBOR encode + emit
    const { compiled } = lowerToSirWithImports(id, parsed, importedCids);
    sirPasses += 1;
    irNodes += compiled.irNodeCount;
    if (sink !== undefined) {
      sink.writeSir(id, compiled.sirCid, compiled.sirBytes);
    }
    fileWrites += 1;

    inProgress.delete(id);
    compiledMap.set(id, compiled);
    orderedOutput.push(compiled);
    return compiled;
  };

  for (const id of uniqueIds) {
    compileOne(id);
  }

  const moduleCount = uniqueIds.length;
  const totalPasses = astPasses + sirPasses;
  const counters: PerfOperationCounters = {
    moduleCount,
    astPasses,
    sirPasses,
    totalPasses,
    fileReads,
    fileWrites,
    irNodes,
    quadraticReanalyses,
    passesPerModule: moduleCount > 0 ? totalPasses / moduleCount : 0,
    readsPerModule: moduleCount > 0 ? fileReads / moduleCount : 0,
    wallClockMs: "unmeasured",
  };

  return {
    contractId: PERF_CONTRACT_ID,
    schema: PERF_CONTRACT_SCHEMA,
    modules: orderedOutput,
    counters,
  };
}

function safeRatio(high: number, low: number): number | "unmeasured" {
  if (!Number.isFinite(high) || !Number.isFinite(low) || low <= 0) {
    return "unmeasured";
  }
  return high / low;
}

/**
 * Evaluates deterministic N vs 10N performance contract invariants (fail-closed).
 */
export function evaluatePerfContractN10N(
  runN: PerfOperationCounters,
  run10N: PerfOperationCounters,
): PerfContractEvaluation {
  const violations: PerfContractViolation[] = [];

  if (runN.moduleCount <= 0 || run10N.moduleCount !== runN.moduleCount * 10) {
    violations.push({
      code: "invalid-module-scale",
      message: `Expected 10N scale (${runN.moduleCount} -> ${runN.moduleCount * 10}), got ${runN.moduleCount} -> ${run10N.moduleCount}`,
    });
  }
  if (runN.passesPerModule > PERF_BUDGETS.maxPassesPerModule) {
    violations.push({
      code: "passes-per-module-exceeded",
      message: `N passes/module ${runN.passesPerModule} exceeds budget ${PERF_BUDGETS.maxPassesPerModule}`,
    });
  }
  if (run10N.passesPerModule > PERF_BUDGETS.maxPassesPerModule) {
    violations.push({
      code: "passes-per-module-exceeded",
      message: `10N passes/module ${run10N.passesPerModule} exceeds budget ${PERF_BUDGETS.maxPassesPerModule}`,
    });
  }
  if (runN.readsPerModule > PERF_BUDGETS.maxReadsPerModule) {
    violations.push({
      code: "reads-per-module-exceeded",
      message: `N reads/module ${runN.readsPerModule} exceeds budget ${PERF_BUDGETS.maxReadsPerModule}`,
    });
  }
  if (run10N.readsPerModule > PERF_BUDGETS.maxReadsPerModule) {
    violations.push({
      code: "reads-per-module-exceeded",
      message: `10N reads/module ${run10N.readsPerModule} exceeds budget ${PERF_BUDGETS.maxReadsPerModule}`,
    });
  }
  if (runN.quadraticReanalyses > PERF_BUDGETS.maxQuadraticReanalyses || run10N.quadraticReanalyses > PERF_BUDGETS.maxQuadraticReanalyses) {
    violations.push({
      code: "quadratic-reanalysis",
      message: `Quadratic re-analysis detected (N=${runN.quadraticReanalyses}, 10N=${run10N.quadraticReanalyses})`,
    });
  }
  if (runN.wallClockMs !== "unmeasured" || run10N.wallClockMs !== "unmeasured") {
    violations.push({
      code: "wall-clock-coerced",
      message: "Wall-clock timer must remain 'unmeasured' under deterministic count contract (AWAI-18)",
    });
  }

  const totalPassesRatio = safeRatio(run10N.totalPasses, runN.totalPasses);
  const fileReadsRatio = safeRatio(run10N.fileReads, runN.fileReads);
  const irNodesRatio = safeRatio(run10N.irNodes, runN.irNodes);

  for (const [label, ratio] of [
    ["totalPasses", totalPassesRatio],
    ["fileReads", fileReadsRatio],
    ["irNodes", irNodesRatio],
  ] as const) {
    if (ratio === "unmeasured") {
      violations.push({
        code: "scaling-ratio-exceeded",
        message: `${label} ratio is unmeasured (cannot verify <= ${PERF_BUDGETS.maxTenNRatio}x)`,
      });
    } else if (ratio > PERF_BUDGETS.maxTenNRatio) {
      violations.push({
        code: "scaling-ratio-exceeded",
        message: `${label} 10N/N ratio ${ratio.toFixed(3)} exceeds budget ${PERF_BUDGETS.maxTenNRatio}x`,
      });
    }
  }

  return {
    contractId: PERF_CONTRACT_ID,
    ok: violations.length === 0,
    violations,
    ratios: { totalPassesRatio, fileReadsRatio, irNodesRatio },
  };
}
