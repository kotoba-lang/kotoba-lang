// Unit, Consistency & Fail-Closed Negative Test Suite for Stack Maturity OSDK
// (KOTOBA-1045, KOTOBA-987, KOTOBA-988, KOTOBA-989).
//
// Run with Node 22/26 native TS stripping:
//   node --test docs/stack-maturity-osdk/maturity.test.mts

import assert from "node:assert/strict";
import { dirname, join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

import {
  computeDijkstraRoadmap,
  computeDomainReport,
  computeStackMaturityReport,
  StackMaturityValidationError,
  validateRoadmapSteps,
  validateRubric,
  validateSubject,
  verifyRepoConsistency,
} from "./compute.mts";
import {
  ALL_DOMAINS,
  COMPILER_DOMAIN,
  LANGUAGE_DOMAIN,
  OS_DOMAIN,
  OWNER_CONFIRMED_7735HS_REFERENCE,
} from "./maturity-data.mts";
import { STACK_MATURITY_OSDK_SCHEMA, type BenchmarkSubject, type RoadmapStep, type RubricDimension } from "./ontology.mts";

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = join(here, "../..");

describe("Stack Maturity OSDK — Canonical Schema, Rubrics & Dual Scoring", () => {
  it("defines 8 dimensions summing strictly to 1000 bp and 9 peers per domain", () => {
    assert.equal(STACK_MATURITY_OSDK_SCHEMA.schemaVersion, "kotoba.stack-maturity-osdk/v1");
    assert.equal(ALL_DOMAINS.length, 3);

    for (const domain of ALL_DOMAINS) {
      assert.equal(domain.rubric.length, 8, `${domain.domain} must have 8 dimensions`);
      const { totalBp, controllableBp, ownerGatedBp } = validateRubric(domain.rubric);
      assert.equal(totalBp, 1000);
      assert.equal(controllableBp + ownerGatedBp, 1000);
      assert.ok(controllableBp > 0 && ownerGatedBp > 0);
      assert.equal(domain.subjects.length, 10, `${domain.domain} must contain target + 9 peers`);
      assert.equal(
        domain.subjects.filter((s) => !s.isTargetStack).length,
        9,
        `${domain.domain} must have exactly 9 peer baselines`,
      );
    }
  });

  it("computes Engineering Readiness separately from Full World-Class Maturity", () => {
    const langReport = computeDomainReport(LANGUAGE_DOMAIN);
    const compReport = computeDomainReport(COMPILER_DOMAIN);
    const osReport = computeDomainReport(OS_DOMAIN);

    // Kotoba: strong Engineering Readiness (>= 90), honestly lower Full Maturity due to pending D6 & external SLO
    assert.ok(langReport.targetScore.engineeringReadiness >= 90);
    assert.ok(langReport.targetScore.fullWorldClassMaturity < langReport.targetScore.engineeringReadiness);
    assert.equal(langReport.targetScore.externalUsersVerified, false);
    assert.equal(langReport.dijkstraEngineering.reachedTarget, true);
    assert.equal(langReport.dijkstraEngineering.includesOwnerGates, false);
    assert.equal(langReport.dijkstraFullMaturity.reachedTarget, true);
    assert.equal(langReport.dijkstraFullMaturity.includesOwnerGates, true);

    // Amu: controllable roadmap reaches Engineering Readiness >= 90 without owner gates; Full Maturity needs 7735HS + SLO
    assert.ok(compReport.targetScore.engineeringReadiness < 90);
    assert.equal(compReport.dijkstraEngineering.reachedTarget, true);
    assert.equal(compReport.dijkstraEngineering.includesOwnerGates, false);
    assert.ok(compReport.dijkstraEngineering.endScore >= 90);
    assert.equal(compReport.dijkstraFullMaturity.reachedTarget, true);
    assert.equal(compReport.dijkstraFullMaturity.includesOwnerGates, true);

    // AIUEOS: strictly honors KOTOBA-296 (hardwareGateScore=0, hardwareDrivers<=15 pre-P5)
    assert.equal(osReport.targetScore.strictHardwareVerified, false);
    assert.equal(osReport.dijkstraEngineering.includesOwnerGates, false);
    assert.equal(osReport.dijkstraEngineering.blockedByKotoba296Cap, true);
    assert.ok(osReport.dijkstraEngineering.endScore < 90, "Pre-P5 OS score cannot bypass KOTOBA-296 hardwareDrivers cap");
    assert.equal(osReport.dijkstraFullMaturity.reachedTarget, true);
    assert.equal(osReport.dijkstraFullMaturity.includesOwnerGates, true);
  });

  it("records the 2026-12-15 owner-confirmed AMD Ryzen 7 7735HS reference machine & LineageOS 24 Otehon", () => {
    assert.equal(OWNER_CONFIRMED_7735HS_REFERENCE.ownerConfirmedDate, "2026-12-15");
    assert.equal(OWNER_CONFIRMED_7735HS_REFERENCE.targetIsa, "x86_64");
    assert.equal(OWNER_CONFIRMED_7735HS_REFERENCE.storageSectorFormat, "512e");
    assert.equal(OWNER_CONFIRMED_7735HS_REFERENCE.gptPartitionCount, 14);
    assert.equal(OWNER_CONFIRMED_7735HS_REFERENCE.otehonRepo, "network-awai/awai-os");
    assert.equal(OWNER_CONFIRMED_7735HS_REFERENCE.runtimeFallbackAllowed, false);
    assert.equal(OWNER_CONFIRMED_7735HS_REFERENCE.physicalP5Verified, false);
    assert.equal(OWNER_CONFIRMED_7735HS_REFERENCE.requiresOwnerPhysicalGate, true);
  });

  it("passes automated local repository consistency assertions across surface-status, OaC, and maturity.md", () => {
    const consistency = verifyRepoConsistency(repoRoot);
    assert.equal(consistency.ok, true);
    assert.equal(consistency.surfaceStatusProfileVersion, 6);
    assert.equal(consistency.oacLayerWeightSumBp, 1000);
    assert.equal(consistency.oacSurfaceWeightSumBp, 1000);
    assert.equal(consistency.oacStrictCompatBp, 36);
    assert.equal(consistency.oacFoundationQemuBp, 202);
    assert.equal(consistency.oacReferenceMachineConfirmedDate, "2026-12-15");
    assert.equal(consistency.oacReferenceMachinePhysicalP5Verified, false);
    assert.equal(consistency.oacRuntimeFallbackAllowed, false);
    assert.equal(consistency.maturityMdHasLspSetupLink, true);
    assert.equal(consistency.maturityMdHasX86LinuxEvidence, true);
    assert.equal(consistency.maturityMdD6HonestlyPending, true);

    const fullReport = computeStackMaturityReport(repoRoot);
    assert.equal(fullReport.domains.length, 3);
    assert.equal(fullReport.repoConsistency.ok, true);
  });
});

describe("Stack Maturity OSDK — Fail-Closed Negative Tests", () => {
  it("rejects rubric weight sum != 1000 bp", () => {
    const badRubric: RubricDimension[] = LANGUAGE_DOMAIN.rubric.map((d, idx) =>
      idx === 0 ? { ...d, weightBp: d.weightBp - 10 } : d,
    );
    assert.throws(
      () => validateRubric(badRubric),
      (err: unknown) =>
        err instanceof StackMaturityValidationError && err.code === "RUBRIC_WEIGHT_SUM_MISMATCH",
    );
  });

  it("rejects out-of-range scores (< 0, > 100, or NaN)", () => {
    const base = LANGUAGE_DOMAIN.subjects[0]!;
    const negativeScore: BenchmarkSubject = {
      ...base,
      scores: { ...base.scores, specFormalSemantics: -1 },
    };
    const overHundred: BenchmarkSubject = {
      ...base,
      scores: { ...base.scores, specFormalSemantics: 101 },
    };
    const nanScore: BenchmarkSubject = {
      ...base,
      scores: { ...base.scores, specFormalSemantics: Number.NaN },
    };

    for (const bad of [negativeScore, overHundred, nanScore]) {
      assert.throws(
        () => validateSubject(bad, LANGUAGE_DOMAIN.rubric),
        (err: unknown) =>
          err instanceof StackMaturityValidationError && err.code === "SCORE_OUT_OF_RANGE",
      );
    }
  });

  it("enforces KOTOBA-296 anti-conflation: rejects hardwareGateScore > 0 when strictHardwareVerified === false", () => {
    const aiueos = OS_DOMAIN.subjects[0]!;
    const badGate: BenchmarkSubject = {
      ...aiueos,
      strictHardwareVerified: false,
      scores: { ...aiueos.scores, hardwareGateScore: 1 },
    };
    assert.throws(
      () => validateSubject(badGate, OS_DOMAIN.rubric),
      (err: unknown) =>
        err instanceof StackMaturityValidationError && err.code === "KOTOBA_296_HARDWARE_CONFLATION",
    );
  });

  it("enforces KOTOBA-296 anti-conflation: rejects hardwareDrivers > 15 when strictHardwareVerified === false", () => {
    const aiueos = OS_DOMAIN.subjects[0]!;
    const badDrivers: BenchmarkSubject = {
      ...aiueos,
      strictHardwareVerified: false,
      scores: { ...aiueos.scores, hardwareDrivers: 16 },
    };
    assert.throws(
      () => validateSubject(badDrivers, OS_DOMAIN.rubric),
      (err: unknown) =>
        err instanceof StackMaturityValidationError && err.code === "KOTOBA_296_HARDWARE_CONFLATION",
    );
  });

  it("rejects Dijkstra roadmap steps with non-positive effort (<= 0 or non-finite)", () => {
    const zeroEffort: RoadmapStep[] = COMPILER_DOMAIN.roadmapSteps.map((s, idx) =>
      idx === 0 ? { ...s, effort: 0 } : s,
    );
    const negEffort: RoadmapStep[] = COMPILER_DOMAIN.roadmapSteps.map((s, idx) =>
      idx === 0 ? { ...s, effort: -5 } : s,
    );
    const nanEffort: RoadmapStep[] = COMPILER_DOMAIN.roadmapSteps.map((s, idx) =>
      idx === 0 ? { ...s, effort: Number.NaN } : s,
    );

    for (const badSteps of [zeroEffort, negEffort, nanEffort]) {
      assert.throws(
        () => validateRoadmapSteps(badSteps, COMPILER_DOMAIN.rubric),
        (err: unknown) =>
          err instanceof StackMaturityValidationError && err.code === "DIJKSTRA_NON_POSITIVE_EFFORT",
      );
      assert.throws(
        () =>
          computeDijkstraRoadmap(
            COMPILER_DOMAIN.subjects[0]!,
            COMPILER_DOMAIN.rubric,
            badSteps,
            "engineering-only",
            90,
          ),
        (err: unknown) =>
          err instanceof StackMaturityValidationError && err.code === "DIJKSTRA_NON_POSITIVE_EFFORT",
      );
    }
  });

  it("rejects cyclic Dijkstra roadmap dependencies fail-closed", () => {
    const cyclicSteps: RoadmapStep[] = [
      {
        stepId: "cyc-a",
        domain: "language",
        title: "Cycle A",
        dimensionId: "stdlibCoreLibraries",
        scoreDelta: 5,
        effort: 10,
        dependsOn: ["cyc-b"],
        requiresOwner: false,
        gateKind: "engineering-controllable",
        linearRef: "KOTOBA-987",
        verificationGate: "test",
      },
      {
        stepId: "cyc-b",
        domain: "language",
        title: "Cycle B",
        dimensionId: "diagnosticsToolingLsp",
        scoreDelta: 5,
        effort: 10,
        dependsOn: ["cyc-a"],
        requiresOwner: false,
        gateKind: "engineering-controllable",
        linearRef: "KOTOBA-988",
        verificationGate: "test",
      },
    ];
    assert.throws(
      () => validateRoadmapSteps(cyclicSteps, LANGUAGE_DOMAIN.rubric),
      (err: unknown) =>
        err instanceof StackMaturityValidationError && err.code === "DIJKSTRA_CYCLE_DETECTED",
    );
  });
});
