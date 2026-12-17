// Deterministic Stack Maturity OSDK Compute Engine & Local Repo Consistency Auditor
// (KOTOBA-1045, KOTOBA-987, KOTOBA-988, KOTOBA-989).
//
// Runnable directly under Node 22/26 native TypeScript stripping:
//   node docs/stack-maturity-osdk/compute.mts
//   node --test docs/stack-maturity-osdk/maturity.test.mts

import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import {
  STACK_MATURITY_OSDK_SCHEMA,
  type BenchmarkSubject,
  type DomainDataset,
  type DomainId,
  type MaturityLevel,
  type RoadmapStep,
  type RubricDimension,
  type TrlLevel,
} from "./ontology.mts";
import {
  ALL_DOMAINS,
  OWNER_CONFIRMED_7735HS_REFERENCE,
} from "./maturity-data.mts";

export type ValidationErrorCode =
  | "RUBRIC_DIMENSION_COUNT_INVALID"
  | "RUBRIC_WEIGHT_INVALID"
  | "RUBRIC_WEIGHT_SUM_MISMATCH"
  | "RUBRIC_DUPLICATE_DIMENSION"
  | "SCORE_MISSING_OR_UNKNOWN_DIMENSION"
  | "SCORE_OUT_OF_RANGE"
  | "KOTOBA_296_HARDWARE_CONFLATION"
  | "DIJKSTRA_NON_POSITIVE_EFFORT"
  | "DIJKSTRA_INVALID_DEPENDENCY"
  | "DIJKSTRA_CYCLE_DETECTED"
  | "REPO_CONSISTENCY_MISMATCH";

export class StackMaturityValidationError extends Error {
  readonly code: ValidationErrorCode;

  constructor(code: ValidationErrorCode, message: string) {
    super(`[${code}] ${message}`);
    this.name = "StackMaturityValidationError";
    this.code = code;
  }
}

export interface ComputedSubjectScore {
  readonly subjectId: string;
  readonly displayName: string;
  readonly isTargetStack: boolean;
  readonly category: string;
  readonly strictHardwareVerified: boolean;
  readonly externalUsersVerified: boolean;
  /** Primary Engineering Readiness: weighted geometric mean across engineering-controllable dimensions. */
  readonly engineeringReadiness: number;
  /** Secondary Engineering Readiness reference: weighted arithmetic mean. */
  readonly engineeringReadinessArithmetic: number;
  /** Primary Full World-Class Maturity: weighted geometric mean across all 1000 bp. */
  readonly fullWorldClassMaturity: number;
  /** Secondary Full World-Class Maturity reference: weighted arithmetic mean across all 1000 bp. */
  readonly fullWorldClassMaturityArithmetic: number;
  readonly ownerGatedScore: number;
  readonly ownerGatedScoreArithmetic: number;
  readonly maturityLevel: MaturityLevel;
  readonly trl: TrlLevel;
  /** Raw stored dimensions equal to 0 (preserved as 0 in data; floored to 1 inside geometric log-sum). */
  readonly zeroDimensions: readonly string[];
  readonly controllableWeightBp: number;
  readonly ownerGatedWeightBp: number;
  readonly engineeringRank: number;
  readonly fullMaturityRank: number;
}

export interface TocBottleneck {
  readonly dimensionId: string;
  readonly displayName: string;
  readonly weightBp: number;
  readonly currentScore: number;
  readonly weightedGapBp: number;
  readonly engineeringControllable: boolean;
  readonly requiresOwner: boolean;
}

export interface DijkstraRouteResult {
  readonly mode: "engineering-only" | "full-world-class";
  readonly targetScore: number;
  readonly startScore: number;
  readonly endScore: number;
  readonly reachedTarget: boolean;
  readonly totalEffort: number;
  readonly includesOwnerGates: boolean;
  readonly stepIds: readonly string[];
  readonly blockedByKotoba296Cap: boolean;
  readonly note: string;
}

export interface DomainReport {
  readonly domain: DomainId;
  readonly targetSubjectId: string;
  readonly rubricWeightSumBp: number;
  readonly controllableWeightBp: number;
  readonly ownerGatedWeightBp: number;
  readonly peerCount: number;
  readonly targetScore: ComputedSubjectScore;
  readonly rankings: readonly ComputedSubjectScore[];
  readonly tocTop3Controllable: readonly TocBottleneck[];
  readonly tocTopOwnerGated: readonly TocBottleneck[];
  readonly dijkstraEngineering: DijkstraRouteResult;
  readonly dijkstraFullMaturity: DijkstraRouteResult;
}

export interface RepoConsistencyReport {
  readonly ok: boolean;
  readonly surfaceStatusProfileVersion: number;
  readonly surfaceStatusAsOf: string;
  readonly surfaceMatrixAsOfSynced: boolean;
  readonly surfaceStatusInvariantsChecked: readonly string[];
  readonly nativeStdlibSuitesRegistered: readonly string[];
  readonly nativeToolingSuitesRegistered: readonly string[];
  readonly toolingScriptsPresent: readonly string[];
  readonly allToolingScriptsPresent: boolean;
  readonly nativeAmuRevision: string;
  readonly frontendHeadsMeasuredOnPinnedAmu: readonly string[];
  readonly oacLayerWeightSumBp: number;
  readonly oacSurfaceWeightSumBp: number;
  readonly oacStrictCompatBp: number;
  readonly oacFoundationQemuBp: number;
  readonly oacReferenceMachineConfirmedDate: string;
  readonly oacReferenceMachinePhysicalP5Verified: boolean;
  readonly oacRuntimeFallbackAllowed: boolean;
  readonly maturityMdHasLspSetupLink: boolean;
  readonly maturityMdHasX86LinuxEvidence: boolean;
  readonly maturityMdD6HonestlyPending: boolean;
}

export interface StackMaturityReport {
  readonly schemaVersion: string;
  readonly asOf: string;
  readonly referenceMachine: typeof OWNER_CONFIRMED_7735HS_REFERENCE;
  readonly domains: readonly DomainReport[];
  readonly repoConsistency: RepoConsistencyReport;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

export function classifyMaturityLevel(fullGeoScore: number): {
  maturityLevel: MaturityLevel;
  trl: TrlLevel;
} {
  if (fullGeoScore >= 90) return { maturityLevel: "L5", trl: "TRL 9" };
  if (fullGeoScore >= 75) return { maturityLevel: "L4", trl: "TRL 8" };
  if (fullGeoScore >= 50) return { maturityLevel: "L3", trl: fullGeoScore >= 62 ? "TRL 7" : "TRL 6" };
  if (fullGeoScore >= 30) return { maturityLevel: "L2", trl: fullGeoScore >= 40 ? "TRL 5" : "TRL 4" };
  if (fullGeoScore >= 10) return { maturityLevel: "L1", trl: "TRL 3" };
  return { maturityLevel: "L0", trl: fullGeoScore >= 5 ? "TRL 2" : "TRL 1" };
}

export function validateRubric(rubric: readonly RubricDimension[]): {
  totalBp: number;
  controllableBp: number;
  ownerGatedBp: number;
} {
  if (rubric.length !== 8) {
    throw new StackMaturityValidationError(
      "RUBRIC_DIMENSION_COUNT_INVALID",
      `Expected exactly 8 rubric dimensions, got ${rubric.length}`,
    );
  }
  const seen = new Set<string>();
  let totalBp = 0;
  let controllableBp = 0;
  let ownerGatedBp = 0;

  for (const dim of rubric) {
    if (seen.has(dim.dimensionId)) {
      throw new StackMaturityValidationError(
        "RUBRIC_DUPLICATE_DIMENSION",
        `Duplicate dimensionId "${dim.dimensionId}" in domain "${dim.domain}"`,
      );
    }
    seen.add(dim.dimensionId);

    if (!Number.isInteger(dim.weightBp) || dim.weightBp <= 0) {
      throw new StackMaturityValidationError(
        "RUBRIC_WEIGHT_INVALID",
        `Dimension "${dim.dimensionId}" weightBp must be a positive integer, got ${dim.weightBp}`,
      );
    }
    totalBp += dim.weightBp;
    if (dim.engineeringControllable) {
      controllableBp += dim.weightBp;
    } else {
      ownerGatedBp += dim.weightBp;
    }
  }

  if (totalBp !== 1000) {
    throw new StackMaturityValidationError(
      "RUBRIC_WEIGHT_SUM_MISMATCH",
      `Rubric weight sum for domain "${rubric[0]?.domain}" is ${totalBp} bp, expected exact 1000 bp`,
    );
  }

  return { totalBp, controllableBp, ownerGatedBp };
}

export function validateSubject(
  subject: BenchmarkSubject,
  rubric: readonly RubricDimension[],
): void {
  const expectedIds = new Set(rubric.map((d) => d.dimensionId));
  const actualIds = Object.keys(subject.scores);

  for (const dimId of expectedIds) {
    if (!(dimId in subject.scores)) {
      throw new StackMaturityValidationError(
        "SCORE_MISSING_OR_UNKNOWN_DIMENSION",
        `Subject "${subject.subjectId}" missing score for dimension "${dimId}"`,
      );
    }
  }
  for (const dimId of actualIds) {
    if (!expectedIds.has(dimId)) {
      throw new StackMaturityValidationError(
        "SCORE_MISSING_OR_UNKNOWN_DIMENSION",
        `Subject "${subject.subjectId}" has unknown dimension "${dimId}"`,
      );
    }
  }

  for (const [dimId, score] of Object.entries(subject.scores)) {
    if (typeof score !== "number" || !Number.isFinite(score) || score < 0 || score > 100) {
      throw new StackMaturityValidationError(
        "SCORE_OUT_OF_RANGE",
        `Subject "${subject.subjectId}" dimension "${dimId}" score ${String(score)} outside [0, 100]`,
      );
    }
  }

  // KOTOBA-296 anti-conflation fail-closed enforcement:
  // Unverified hardware cannot claim physical hardware gate score > 0 or
  // real-hardware driver score > 15 while strictHardwareVerified === false.
  if (subject.strictHardwareVerified === false) {
    const hwGate = subject.scores["hardwareGateScore"];
    if (typeof hwGate === "number" && hwGate > 0) {
      throw new StackMaturityValidationError(
        "KOTOBA_296_HARDWARE_CONFLATION",
        `KOTOBA-296 violation on "${subject.subjectId}": hardwareGateScore=${hwGate} > 0 while strictHardwareVerified === false`,
      );
    }
    const hwDrivers = subject.scores["hardwareDrivers"];
    if (typeof hwDrivers === "number" && hwDrivers > 15) {
      throw new StackMaturityValidationError(
        "KOTOBA_296_HARDWARE_CONFLATION",
        `KOTOBA-296 violation on "${subject.subjectId}": hardwareDrivers=${hwDrivers} > 15 while strictHardwareVerified === false`,
      );
    }
    const hwSignoff = subject.scores["hardwareValidationSignoff"];
    if (typeof hwSignoff === "number" && hwSignoff > 0) {
      throw new StackMaturityValidationError(
        "KOTOBA_296_HARDWARE_CONFLATION",
        `KOTOBA-296 violation on "${subject.subjectId}": hardwareValidationSignoff=${hwSignoff} > 0 while strictHardwareVerified === false`,
      );
    }
  }
}

export function scoreVector(
  scores: Readonly<Record<string, number>>,
  rubric: readonly RubricDimension[],
): {
  engineeringReadiness: number;
  engineeringReadinessArithmetic: number;
  fullWorldClassMaturity: number;
  fullWorldClassMaturityArithmetic: number;
  ownerGatedScore: number;
  ownerGatedScoreArithmetic: number;
  maturityLevel: MaturityLevel;
  trl: TrlLevel;
  zeroDimensions: readonly string[];
  controllableWeightBp: number;
  ownerGatedWeightBp: number;
} {
  const { controllableBp, ownerGatedBp } = validateRubric(rubric);
  let engArithSum = 0;
  let ownerArithSum = 0;
  let engLogSum = 0;
  let ownerLogSum = 0;
  const zeroDimensions: string[] = [];

  for (const dim of rubric) {
    const raw = scores[dim.dimensionId]!;
    if (raw === 0) zeroDimensions.push(dim.dimensionId);
    const logVal = Math.log(Math.max(raw, 1));
    if (dim.engineeringControllable) {
      engArithSum += raw * dim.weightBp;
      engLogSum += dim.weightBp * logVal;
    } else {
      ownerArithSum += raw * dim.weightBp;
      ownerLogSum += dim.weightBp * logVal;
    }
  }

  const engineeringReadiness =
    controllableBp > 0 ? round2(Math.exp(engLogSum / controllableBp)) : 0;
  const engineeringReadinessArithmetic =
    controllableBp > 0 ? round2(engArithSum / controllableBp) : 0;
  const ownerGatedScore =
    ownerGatedBp > 0 ? round2(Math.exp(ownerLogSum / ownerGatedBp)) : 0;
  const ownerGatedScoreArithmetic =
    ownerGatedBp > 0 ? round2(ownerArithSum / ownerGatedBp) : 0;
  const fullWorldClassMaturity = round2(Math.exp((engLogSum + ownerLogSum) / 1000));
  const fullWorldClassMaturityArithmetic = round2((engArithSum + ownerArithSum) / 1000);
  const { maturityLevel, trl } = classifyMaturityLevel(fullWorldClassMaturity);

  return {
    engineeringReadiness,
    engineeringReadinessArithmetic,
    fullWorldClassMaturity,
    fullWorldClassMaturityArithmetic,
    ownerGatedScore,
    ownerGatedScoreArithmetic,
    maturityLevel,
    trl,
    zeroDimensions,
    controllableWeightBp: controllableBp,
    ownerGatedWeightBp: ownerGatedBp,
  };
}

export function validateRoadmapSteps(
  steps: readonly RoadmapStep[],
  rubric: readonly RubricDimension[],
): void {
  const dimIds = new Set(rubric.map((d) => d.dimensionId));
  const stepIds = new Set(steps.map((s) => s.stepId));

  for (const step of steps) {
    if (typeof step.effort !== "number" || !Number.isFinite(step.effort) || step.effort <= 0) {
      throw new StackMaturityValidationError(
        "DIJKSTRA_NON_POSITIVE_EFFORT",
        `RoadmapStep "${step.stepId}" effort must be strictly positive, got ${String(step.effort)}`,
      );
    }
    if (!dimIds.has(step.dimensionId)) {
      throw new StackMaturityValidationError(
        "DIJKSTRA_INVALID_DEPENDENCY",
        `RoadmapStep "${step.stepId}" references unknown dimensionId "${step.dimensionId}"`,
      );
    }
    if (step.additionalDeltas) {
      for (const extraDim of Object.keys(step.additionalDeltas)) {
        if (!dimIds.has(extraDim)) {
          throw new StackMaturityValidationError(
            "DIJKSTRA_INVALID_DEPENDENCY",
            `RoadmapStep "${step.stepId}" references unknown additionalDeltas dimension "${extraDim}"`,
          );
        }
      }
    }
    for (const dep of step.dependsOn) {
      if (!stepIds.has(dep)) {
        throw new StackMaturityValidationError(
          "DIJKSTRA_INVALID_DEPENDENCY",
          `RoadmapStep "${step.stepId}" depends on unknown stepId "${dep}"`,
        );
      }
    }
  }

  // Kahn cycle check
  const inDeg = new Map<string, number>();
  const children = new Map<string, string[]>();
  for (const step of steps) {
    inDeg.set(step.stepId, step.dependsOn.length);
    for (const dep of step.dependsOn) {
      const list = children.get(dep) ?? [];
      list.push(step.stepId);
      children.set(dep, list);
    }
  }
  const queue: string[] = [];
  for (const [id, d] of inDeg) {
    if (d === 0) queue.push(id);
  }
  let visited = 0;
  while (queue.length > 0) {
    const u = queue.shift()!;
    visited++;
    for (const v of children.get(u) ?? []) {
      const nd = (inDeg.get(v) ?? 0) - 1;
      inDeg.set(v, nd);
      if (nd === 0) queue.push(v);
    }
  }
  if (visited !== steps.length) {
    throw new StackMaturityValidationError(
      "DIJKSTRA_CYCLE_DETECTED",
      `RoadmapStep dependency graph contains a cycle (visited ${visited} of ${steps.length})`,
    );
  }
}

export function computeDijkstraRoadmap(
  subject: BenchmarkSubject,
  rubric: readonly RubricDimension[],
  allSteps: readonly RoadmapStep[],
  mode: "engineering-only" | "full-world-class",
  targetScore: number,
): DijkstraRouteResult {
  validateRubric(rubric);
  validateSubject(subject, rubric);
  validateRoadmapSteps(allSteps, rubric);

  const steps =
    mode === "engineering-only"
      ? allSteps.filter((s) => !s.requiresOwner)
      : [...allSteps];

  const evalMask = (mask: number): { score: number; includesOwner: boolean; cappedBy296: boolean } => {
    const cur: Record<string, number> = { ...subject.scores };
    let hwVerified = subject.strictHardwareVerified;
    let includesOwner = false;

    for (let i = 0; i < steps.length; i++) {
      if ((mask & (1 << i)) === 0) continue;
      const st = steps[i]!;
      if (st.requiresOwner) includesOwner = true;
      if (st.gateKind === "physical-hardware") hwVerified = true;
      cur[st.dimensionId] = Math.min(100, (cur[st.dimensionId] ?? 0) + st.scoreDelta);
      if (st.additionalDeltas) {
        for (const [extraDim, delta] of Object.entries(st.additionalDeltas)) {
          cur[extraDim] = Math.min(100, (cur[extraDim] ?? 0) + delta);
        }
      }
    }

    let cappedBy296 = false;
    if (!hwVerified) {
      if ("hardwareDrivers" in cur && cur["hardwareDrivers"]! > 15) {
        cur["hardwareDrivers"] = 15;
        cappedBy296 = true;
      }
      if ("hardwareGateScore" in cur && cur["hardwareGateScore"]! > 0) {
        cur["hardwareGateScore"] = 0;
        cappedBy296 = true;
      }
      if ("hardwareValidationSignoff" in cur && cur["hardwareValidationSignoff"]! > 0) {
        cur["hardwareValidationSignoff"] = 0;
        cappedBy296 = true;
      }
    }

    const res = scoreVector(cur, rubric);
    return {
      score: mode === "engineering-only" ? res.engineeringReadiness : res.fullWorldClassMaturity,
      includesOwner,
      cappedBy296,
    };
  };

  const stepIndex = new Map<string, number>();
  steps.forEach((s, idx) => stepIndex.set(s.stepId, idx));
  const depMasks = steps.map((s) => {
    let m = 0;
    for (const dep of s.dependsOn) {
      const idx = stepIndex.get(dep);
      if (idx === undefined) {
        // Prerequisite is excluded (e.g., owner gate in engineering-only mode) -> unreachable
        return -1;
      }
      m |= 1 << idx;
    }
    return m;
  });

  const startEval = evalMask(0);
  if (startEval.score >= targetScore) {
    return {
      mode,
      targetScore,
      startScore: startEval.score,
      endScore: startEval.score,
      reachedTarget: true,
      totalEffort: 0,
      includesOwnerGates: false,
      stepIds: [],
      blockedByKotoba296Cap: startEval.cappedBy296,
      note: `Already meets target >= ${targetScore} without additional steps.`,
    };
  }

  // Exact Dijkstra over reachable DAG step-completion subsets (|steps| <= 12)
  const dist = new Map<number, number>([[0, 0]]);
  const prev = new Map<number, { parent: number; stepIdx: number }>();
  const visited = new Set<number>();

  let bestReachedMask: number | null = null;
  let bestPartialMask = 0;
  let bestPartialScore = startEval.score;
  let bestPartialEffort = 0;

  while (true) {
    let uMask = -1;
    let uDist = Number.POSITIVE_INFINITY;
    for (const [m, d] of dist) {
      if (!visited.has(m) && d < uDist) {
        uDist = d;
        uMask = m;
      }
    }
    if (uMask === -1) break;
    visited.add(uMask);

    const uEval = evalMask(uMask);
    if (uEval.score > bestPartialScore || (uEval.score === bestPartialScore && uDist < bestPartialEffort)) {
      bestPartialMask = uMask;
      bestPartialScore = uEval.score;
      bestPartialEffort = uDist;
    }

    if (uEval.score >= targetScore) {
      bestReachedMask = uMask;
      break;
    }

    for (let i = 0; i < steps.length; i++) {
      if ((uMask & (1 << i)) !== 0) continue;
      const req = depMasks[i]!;
      if (req < 0 || (uMask & req) !== req) continue;
      const vMask = uMask | (1 << i);
      const alt = uDist + steps[i]!.effort;
      if (alt < (dist.get(vMask) ?? Number.POSITIVE_INFINITY)) {
        dist.set(vMask, alt);
        prev.set(vMask, { parent: uMask, stepIdx: i });
      }
    }
  }

  const chosenMask = bestReachedMask ?? bestPartialMask;
  const chosenEval = evalMask(chosenMask);
  const chosenEffort = dist.get(chosenMask) ?? 0;

  const path: string[] = [];
  let cur = chosenMask;
  while (cur !== 0) {
    const p = prev.get(cur);
    if (!p) break;
    path.push(steps[p.stepIdx]!.stepId);
    cur = p.parent;
  }
  path.reverse();

  const excludedPhysicalHardwareIds = new Set(
    allSteps
      .filter((s) => s.requiresOwner && s.gateKind === "physical-hardware")
      .map((s) => s.stepId),
  );
  const hasStepBlockedByPhysicalHardwareGate =
    mode === "engineering-only" &&
    !subject.strictHardwareVerified &&
    steps.some((s) => s.dependsOn.some((dep) => excludedPhysicalHardwareIds.has(dep)));
  const blockedByKotoba296Cap =
    chosenEval.cappedBy296 || (bestReachedMask === null && hasStepBlockedByPhysicalHardwareGate);

  return {
    mode,
    targetScore,
    startScore: startEval.score,
    endScore: chosenEval.score,
    reachedTarget: bestReachedMask !== null,
    totalEffort: chosenEffort,
    includesOwnerGates: chosenEval.includesOwner,
    stepIds: path,
    blockedByKotoba296Cap,
    note:
      bestReachedMask !== null
        ? `Shortest Dijkstra path reaches ${chosenEval.score} (>= ${targetScore}) in effort ${chosenEffort}.`
        : blockedByKotoba296Cap
          ? `Maximum pre-P5 engineering score is ${chosenEval.score} due to KOTOBA-296 cap (hardwareDrivers <= 15 until requiresOwner 7735HS physical P5 receipt is admitted).`
          : `Maximum reachable score in mode "${mode}" is ${chosenEval.score}.`,
  };
}

export function computeDomainReport(dataset: DomainDataset): DomainReport {
  const { totalBp, controllableBp, ownerGatedBp } = validateRubric(dataset.rubric);
  for (const subj of dataset.subjects) {
    validateSubject(subj, dataset.rubric);
  }
  validateRoadmapSteps(dataset.roadmapSteps, dataset.rubric);

  const rawScores = dataset.subjects.map((subj) => {
    const sv = scoreVector(subj.scores, dataset.rubric);
    return { subj, sv };
  });

  const byEng = [...rawScores].sort(
    (a, b) => b.sv.engineeringReadiness - a.sv.engineeringReadiness || a.subj.subjectId.localeCompare(b.subj.subjectId),
  );
  const byFull = [...rawScores].sort(
    (a, b) => b.sv.fullWorldClassMaturity - a.sv.fullWorldClassMaturity || a.subj.subjectId.localeCompare(b.subj.subjectId),
  );

  const engRankMap = new Map(byEng.map((r, i) => [r.subj.subjectId, i + 1]));
  const fullRankMap = new Map(byFull.map((r, i) => [r.subj.subjectId, i + 1]));

  const rankings: ComputedSubjectScore[] = byFull.map(({ subj, sv }) => ({
    subjectId: subj.subjectId,
    displayName: subj.displayName,
    isTargetStack: subj.isTargetStack,
    category: subj.category,
    strictHardwareVerified: subj.strictHardwareVerified,
    externalUsersVerified: subj.externalUsersVerified,
    engineeringReadiness: sv.engineeringReadiness,
    engineeringReadinessArithmetic: sv.engineeringReadinessArithmetic,
    fullWorldClassMaturity: sv.fullWorldClassMaturity,
    fullWorldClassMaturityArithmetic: sv.fullWorldClassMaturityArithmetic,
    ownerGatedScore: sv.ownerGatedScore,
    ownerGatedScoreArithmetic: sv.ownerGatedScoreArithmetic,
    maturityLevel: sv.maturityLevel,
    trl: sv.trl,
    zeroDimensions: sv.zeroDimensions,
    controllableWeightBp: sv.controllableWeightBp,
    ownerGatedWeightBp: sv.ownerGatedWeightBp,
    engineeringRank: engRankMap.get(subj.subjectId)!,
    fullMaturityRank: fullRankMap.get(subj.subjectId)!,
  }));

  const targetSubject = dataset.subjects.find((s) => s.subjectId === dataset.targetSubjectId);
  const targetScore = rankings.find((r) => r.subjectId === dataset.targetSubjectId);
  if (!targetSubject || !targetScore) {
    throw new StackMaturityValidationError(
      "SCORE_MISSING_OR_UNKNOWN_DIMENSION",
      `Target subject "${dataset.targetSubjectId}" not found in domain "${dataset.domain}"`,
    );
  }

  const bottlenecks: TocBottleneck[] = dataset.rubric
    .map((dim) => {
      const currentScore = targetSubject.scores[dim.dimensionId]!;
      const weightedGapBp = round2(((100 - currentScore) * dim.weightBp) / 100);
      return {
        dimensionId: dim.dimensionId,
        displayName: dim.displayName,
        weightBp: dim.weightBp,
        currentScore,
        weightedGapBp,
        engineeringControllable: dim.engineeringControllable,
        requiresOwner: dim.requiresOwner,
      };
    })
    .sort((a, b) => b.weightedGapBp - a.weightedGapBp || a.dimensionId.localeCompare(b.dimensionId));

  const dijkstraEngineering = computeDijkstraRoadmap(
    targetSubject,
    dataset.rubric,
    dataset.roadmapSteps,
    "engineering-only",
    dataset.targetEngineeringReadiness,
  );
  const dijkstraFullMaturity = computeDijkstraRoadmap(
    targetSubject,
    dataset.rubric,
    dataset.roadmapSteps,
    "full-world-class",
    dataset.targetFullMaturity,
  );

  return {
    domain: dataset.domain,
    targetSubjectId: dataset.targetSubjectId,
    rubricWeightSumBp: totalBp,
    controllableWeightBp: controllableBp,
    ownerGatedWeightBp: ownerGatedBp,
    peerCount: dataset.subjects.filter((s) => !s.isTargetStack).length,
    targetScore,
    rankings,
    tocTop3Controllable: bottlenecks.filter((b) => b.engineeringControllable).slice(0, 3),
    tocTopOwnerGated: bottlenecks.filter((b) => b.requiresOwner),
    dijkstraEngineering,
    dijkstraFullMaturity,
  };
}

function sumCapturedIntegers(text: string, pattern: RegExp): number {
  let sum = 0;
  for (const m of text.matchAll(pattern)) {
    sum += Number.parseInt(m[1]!, 10);
  }
  return sum;
}

export function verifyRepoConsistency(repoRoot: string): RepoConsistencyReport {
  const surfaceStatusPath = join(repoRoot, "lang", "surface-status.edn");
  const surfaceMatrixPath = join(repoRoot, "docs", "lang", "surface-matrix.md");
  const nativeJsonPath = join(repoRoot, "native", "native.json");
  const oacPath = join(repoRoot, "lang", "aiueos-aosp-compat-ontology.kotoba");
  const maturityMdPath = join(repoRoot, "docs", "maturity.md");

  const surfaceText = readFileSync(surfaceStatusPath, "utf8");
  const surfaceMatrixText = readFileSync(surfaceMatrixPath, "utf8");
  const nativeJsonText = readFileSync(nativeJsonPath, "utf8");
  const oacText = readFileSync(oacPath, "utf8");
  const maturityText = readFileSync(maturityMdPath, "utf8");

  // 1. lang/surface-status.edn & docs/lang/surface-matrix.md & native/native.json consistency
  const profileMatch = /:kotoba\.lang\.surface-status\/profile-version\s+(\d+)/.exec(surfaceText);
  const profileVersion = profileMatch ? Number.parseInt(profileMatch[1]!, 10) : -1;
  if (profileVersion !== 6) {
    throw new StackMaturityValidationError(
      "REPO_CONSISTENCY_MISMATCH",
      `Expected lang/surface-status.edn profile-version 6, got ${profileVersion}`,
    );
  }
  const asOfMatch = /:kotoba\.lang\.surface-status\/as-of\s+"([^"]+)"/.exec(surfaceText);
  const surfaceStatusAsOf = asOfMatch?.[1] ?? "";
  const surfaceMatrixAsOfSynced =
    surfaceStatusAsOf.length > 0 && surfaceMatrixText.includes(`| as-of | ${surfaceStatusAsOf} |`);
  if (!surfaceMatrixAsOfSynced) {
    throw new StackMaturityValidationError(
      "REPO_CONSISTENCY_MISMATCH",
      `docs/lang/surface-matrix.md is out of sync with lang/surface-status.edn as-of "${surfaceStatusAsOf}"`,
    );
  }
  const requiredInvariants = [
    ":no-ambient-authority",
    ":no-interop",
    ":no-ambient-mutation",
    ":bounded-admission",
  ] as const;
  for (const inv of requiredInvariants) {
    if (!surfaceText.includes(inv)) {
      throw new StackMaturityValidationError(
        "REPO_CONSISTENCY_MISMATCH",
        `lang/surface-status.edn missing expected invariant ${inv}`,
      );
    }
  }
  const requiredNativeStdlibSuites = [
    "native/test/kotoba/lang/stdlib_text_coll_test.kotoba",
    "native/test/kotoba/lang/capability_io_contract_test.kotoba",
    "native/test/kotoba/lang/stdlib_map_set_algo_test.kotoba",
    "native/test/kotoba/lang/stdlib_error_result_test.kotoba",
    "native/test/kotoba/lang/capability_fs_net_envelope_test.kotoba",
    "native/test/kotoba/lang/stdlib_bytes_codec_test.kotoba",
    "native/test/kotoba/lang/stdlib_time_chan_conc_test.kotoba",
    "native/test/kotoba/lang/stdlib_path_json_crypto_test.kotoba",
    "native/test/kotoba/lang/stdlib_async_io_runtime_test.kotoba",
    "native/test/kotoba/lang/stdlib_poly_merge_reduce_test.kotoba",
    "native/test/kotoba/lang/stdlib_capability_net_http_test.kotoba",
    "native/test/kotoba/lang/stdlib_dns_tls_envelope_test.kotoba",
    "native/test/kotoba/lang/stdlib_set_test.kotoba",
  ] as const;
  const nativeSpec = JSON.parse(nativeJsonText) as { tests?: unknown };
  const registeredTests = Array.isArray(nativeSpec.tests) ? nativeSpec.tests : [];
  for (const suite of requiredNativeStdlibSuites) {
    if (!registeredTests.includes(suite)) {
      throw new StackMaturityValidationError(
        "REPO_CONSISTENCY_MISMATCH",
        `native/native.json missing registered native stdlib/capability suite ${suite}`,
      );
    }
  }
  const requiredNativeToolingSuites = [
    "native/test/kotoba/lang/pkg_lock_verifier_test.kotoba",
    "native/test/kotoba/lang/diag_lint_rules_test.kotoba",
  ] as const;
  for (const suite of requiredNativeToolingSuites) {
    if (!registeredTests.includes(suite)) {
      throw new StackMaturityValidationError(
        "REPO_CONSISTENCY_MISMATCH",
        `native/native.json missing registered native tooling suite ${suite}`,
      );
    }
  }
  const requiredToolingScripts = [
    "tools/kotoba-pkg-registry.mts",
    "tools/kotoba-fmt-lint.mts",
    "tools/kotoba-conformance-runner.mts",
    "tools/kotoba-async-io-host.mts",
    "tools/kotoba-d6-slo-kit.mts",
  ] as const;
  const toolingScriptsPresent: string[] = [];
  for (const scriptRel of requiredToolingScripts) {
    const absScriptPath = join(repoRoot, scriptRel);
    if (!existsSync(absScriptPath)) {
      throw new StackMaturityValidationError(
        "REPO_CONSISTENCY_MISMATCH",
        `Required tooling script missing on disk: ${scriptRel}`,
      );
    }
    toolingScriptsPresent.push(scriptRel);
  }
  const allToolingScriptsPresent = toolingScriptsPresent.length === requiredToolingScripts.length;

  // The KOTOBA-987 frontend heads must be recorded against the amu that
  // native/native.json pins, so a pin bump cannot leave their surface-status
  // entries describing an older compiler (KOTOBA-1045 follow-up).
  const amuSpec = (nativeSpec as { amu?: { revision?: unknown } }).amu;
  const nativeAmuRevision = typeof amuSpec?.revision === "string" ? amuSpec.revision : "";
  if (!/^[0-9a-f]{40}$/.test(nativeAmuRevision)) {
    throw new StackMaturityValidationError(
      "REPO_CONSISTENCY_MISMATCH",
      `native/native.json amu.revision must be a 40-hex commit, got "${nativeAmuRevision}"`,
    );
  }
  const frontendHeads = [":declaration-metadata", ":element-type-polymorphism"] as const;
  const frontendHeadsMeasuredOnPinnedAmu: string[] = [];
  for (const head of frontendHeads) {
    const start = surfaceText.indexOf(`\n  ${head}\n`);
    const end = start < 0 ? -1 : surfaceText.indexOf("\n   :missing ", start);
    const entry = start < 0 || end < 0 ? "" : surfaceText.slice(start, end);
    const measuredOn = /\n   :measured-on "([^"]*)"/.exec(entry)?.[1] ?? "";
    if (!measuredOn.includes(`amu ${nativeAmuRevision.slice(0, 8)}`)) {
      throw new StackMaturityValidationError(
        "REPO_CONSISTENCY_MISMATCH",
        `lang/surface-status.edn ${head} :measured-on must name the pinned amu ${nativeAmuRevision.slice(0, 8)}, got "${measuredOn}"`,
      );
    }
    frontendHeadsMeasuredOnPinnedAmu.push(head);
  }

  // 2. lang/aiueos-aosp-compat-ontology.kotoba consistency
  const oacLayerWeightSumBp = sumCapturedIntegers(oacText, /\(:layer-weight-bp\s+(\d+)\)/g);
  const oacSurfaceWeightSumBp = sumCapturedIntegers(oacText, /\(:surface-weight-bp\s+(\d+)\)/g);
  const oacStrictCompatBp = sumCapturedIntegers(oacText, /\(:strict-compat-bp\s+(\d+)\)/g);
  const oacFoundationQemuBp = sumCapturedIntegers(oacText, /\(:foundation-qemu-bp\s+(\d+)\)/g);

  if (oacLayerWeightSumBp !== 1000 || oacSurfaceWeightSumBp !== 1000) {
    throw new StackMaturityValidationError(
      "REPO_CONSISTENCY_MISMATCH",
      `OaC weights must sum to 1000 bp (layers=${oacLayerWeightSumBp}, surfaces=${oacSurfaceWeightSumBp})`,
    );
  }
  if (
    oacStrictCompatBp < 85 ||
    oacStrictCompatBp > 1000 ||
    oacFoundationQemuBp < 565 ||
    oacFoundationQemuBp > 1000 ||
    oacStrictCompatBp > oacFoundationQemuBp
  ) {
    throw new StackMaturityValidationError(
      "REPO_CONSISTENCY_MISMATCH",
      `OaC compatibility scores out of expected bounds (strict=${oacStrictCompatBp}, qemu=${oacFoundationQemuBp}; require 85 <= strict <= qemu and 565 <= qemu <= 1000)`,
    );
  }
  const oacRuntimeFallbackAllowed = !oacText.includes("(:runtime-fallback-allowed false)");
  if (oacRuntimeFallbackAllowed) {
    throw new StackMaturityValidationError(
      "REPO_CONSISTENCY_MISMATCH",
      `OaC baseline missing (:runtime-fallback-allowed false)`,
    );
  }
  const rmDateMatch = /\(:owner-confirmed-date\s+"([^"]+)"\)/.exec(oacText);
  const oacReferenceMachineConfirmedDate = rmDateMatch?.[1] ?? "";
  if (
    oacReferenceMachineConfirmedDate !== OWNER_CONFIRMED_7735HS_REFERENCE.ownerConfirmedDate ||
    !oacText.includes("AMD Ryzen 7 7735HS") ||
    !oacText.includes("512e") ||
    !oacText.includes("r8169") ||
    !oacText.includes("PK/KEK/db")
  ) {
    throw new StackMaturityValidationError(
      "REPO_CONSISTENCY_MISMATCH",
      `OaC missing 2026-12-15 owner-confirmed AMD Ryzen 7 7735HS reference machine details`,
    );
  }
  const oacReferenceMachinePhysicalP5Verified = !oacText.includes("(:physical-p5-verified false)");
  if (oacReferenceMachinePhysicalP5Verified) {
    throw new StackMaturityValidationError(
      "REPO_CONSISTENCY_MISMATCH",
      `OaC ReferenceMachine must keep (:physical-p5-verified false) under KOTOBA-296`,
    );
  }

  // 3. docs/maturity.md consistency (LSP link, x86_64-linux evidence, D6 honestly pending)
  const maturityMdHasLspSetupLink = maturityText.includes("tooling/lsp-setup.md");
  const maturityMdHasX86LinuxEvidence =
    maturityText.includes("x86_64-linux") &&
    maturityText.includes("darwin-arm64") &&
    maturityText.includes("native-site-linux-cloud-20261105.json");
  const maturityMdD6HonestlyPending =
    /D6 external validation[\s\S]*pending/i.test(maturityText) &&
    /cannot close D6/i.test(maturityText) &&
    !/\|\s*D6 external validation\s*\|[^|]+\|\s*complete\s*\|/i.test(maturityText);

  if (!maturityMdHasLspSetupLink) {
    throw new StackMaturityValidationError(
      "REPO_CONSISTENCY_MISMATCH",
      "docs/maturity.md must link docs/tooling/lsp-setup.md",
    );
  }
  if (!maturityMdHasX86LinuxEvidence) {
    throw new StackMaturityValidationError(
      "REPO_CONSISTENCY_MISMATCH",
      "docs/maturity.md must bind verified x86_64-linux evidence alongside darwin-arm64",
    );
  }
  if (!maturityMdD6HonestlyPending) {
    throw new StackMaturityValidationError(
      "REPO_CONSISTENCY_MISMATCH",
      "docs/maturity.md must keep D6 external human validation honestly pending (never overclaim complete)",
    );
  }

  return {
    ok: true,
    surfaceStatusProfileVersion: profileVersion,
    surfaceStatusAsOf,
    surfaceMatrixAsOfSynced,
    surfaceStatusInvariantsChecked: requiredInvariants,
    nativeStdlibSuitesRegistered: requiredNativeStdlibSuites,
    nativeToolingSuitesRegistered: requiredNativeToolingSuites,
    toolingScriptsPresent,
    allToolingScriptsPresent,
    nativeAmuRevision,
    frontendHeadsMeasuredOnPinnedAmu,
    oacLayerWeightSumBp,
    oacSurfaceWeightSumBp,
    oacStrictCompatBp,
    oacFoundationQemuBp,
    oacReferenceMachineConfirmedDate,
    oacReferenceMachinePhysicalP5Verified,
    oacRuntimeFallbackAllowed,
    maturityMdHasLspSetupLink,
    maturityMdHasX86LinuxEvidence,
    maturityMdD6HonestlyPending,
  };
}

export function computeStackMaturityReport(repoRoot: string): StackMaturityReport {
  const domains = ALL_DOMAINS.map((d) => computeDomainReport(d));
  const repoConsistency = verifyRepoConsistency(repoRoot);
  return {
    schemaVersion: STACK_MATURITY_OSDK_SCHEMA.schemaVersion,
    asOf: "2026-12-18",
    referenceMachine: OWNER_CONFIRMED_7735HS_REFERENCE,
    domains,
    repoConsistency,
  };
}

function formatSummary(report: StackMaturityReport): string {
  const lines: string[] = [];
  lines.push(`# Stack Maturity OSDK Report (${report.schemaVersion}, as-of ${report.asOf})`);
  lines.push(
    `Reference Machine (${report.referenceMachine.ownerConfirmedDate}): ${report.referenceMachine.cpuModel} | ${report.referenceMachine.gpuModel} | ${report.referenceMachine.storageLayout} | ${report.referenceMachine.nicDrivers} | ${report.referenceMachine.secureBootKeys} | Otehon=${report.referenceMachine.otehonRepo} (fallback=${report.referenceMachine.runtimeFallbackAllowed}, physicalP5=${report.referenceMachine.physicalP5Verified})`,
  );
  lines.push("");
  lines.push("Primary metric: Weighted Geometric Mean (secondary: Weighted Arithmetic Mean in parentheses; matches docs/system-dynamics/kotoba-lang-maturity.md).");
  lines.push("");
  lines.push("| Domain | Subject | Peers | Eng Readiness Geo (Arith) | Full Maturity Geo (Arith) | Level / TRL | Zero Dims | Eng Dijkstra -> 90+ | Full Dijkstra -> 90+ |");
  lines.push("|---|---|---:|---:|---:|---|---|---|---|");
  for (const d of report.domains) {
    const t = d.targetScore;
    const engPath = `${d.dijkstraEngineering.startScore} -> ${d.dijkstraEngineering.endScore} (effort=${d.dijkstraEngineering.totalEffort}, reached=${d.dijkstraEngineering.reachedTarget}, steps=${d.dijkstraEngineering.stepIds.join("->") || "none"})`;
    const fullPath = `${d.dijkstraFullMaturity.startScore} -> ${d.dijkstraFullMaturity.endScore} (effort=${d.dijkstraFullMaturity.totalEffort}, ownerGates=${d.dijkstraFullMaturity.includesOwnerGates}, steps=${d.dijkstraFullMaturity.stepIds.join("->")})`;
    const zeros = t.zeroDimensions.length ? t.zeroDimensions.join(",") : "none";
    lines.push(
      `| ${d.domain} | ${t.displayName} | ${d.peerCount} | ${t.engineeringReadiness.toFixed(2)} (${t.engineeringReadinessArithmetic.toFixed(2)}) #${t.engineeringRank}/${d.peerCount + 1} | ${t.fullWorldClassMaturity.toFixed(2)} (${t.fullWorldClassMaturityArithmetic.toFixed(2)}) #${t.fullMaturityRank}/${d.peerCount + 1} | ${t.maturityLevel} / ${t.trl} | ${zeros} | ${engPath} | ${fullPath} |`,
    );
  }
  lines.push("");
  lines.push(
    `Repo Consistency: ok=${report.repoConsistency.ok} (profile=${report.repoConsistency.surfaceStatusProfileVersion}, surfaceAsOf=${report.repoConsistency.surfaceStatusAsOf}, matrixSynced=${report.repoConsistency.surfaceMatrixAsOfSynced}, nativeStdlibSuites=${report.repoConsistency.nativeStdlibSuitesRegistered.length}, nativeToolingSuites=${report.repoConsistency.nativeToolingSuitesRegistered.length}, toolingScripts=${report.repoConsistency.toolingScriptsPresent.length}, oac=${report.repoConsistency.oacLayerWeightSumBp}/${report.repoConsistency.oacSurfaceWeightSumBp}bp, strict=${report.repoConsistency.oacStrictCompatBp}bp, qemu=${report.repoConsistency.oacFoundationQemuBp}bp, 7735hs=${report.repoConsistency.oacReferenceMachineConfirmedDate}, p5=${report.repoConsistency.oacReferenceMachinePhysicalP5Verified}, lspLink=${report.repoConsistency.maturityMdHasLspSetupLink}, x86Linux=${report.repoConsistency.maturityMdHasX86LinuxEvidence}, d6Pending=${report.repoConsistency.maturityMdD6HonestlyPending})`,
  );
  return lines.join("\n");
}

const isMain = process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href;

if (isMain) {
  const here = dirname(fileURLToPath(import.meta.url));
  const repoRoot = join(here, "../..");
  const report = computeStackMaturityReport(repoRoot);
  console.log(formatSummary(report));
  if (process.argv.includes("--json")) {
    console.log(JSON.stringify(report, null, 2));
  }
}
