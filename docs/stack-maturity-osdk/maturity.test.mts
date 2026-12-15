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

  it("computes primary weighted geometric mean (AM-GM <= arithmetic), preserves raw 0 in zeroDimensions, and enforces honest non-inflated Kotoba/Amu/AIUEOS scores", () => {
    const langReport = computeDomainReport(LANGUAGE_DOMAIN);
    const compReport = computeDomainReport(COMPILER_DOMAIN);
    const osReport = computeDomainReport(OS_DOMAIN);

    // AM-GM inequality across all 30 subjects (both Engineering Readiness and Full Maturity)
    for (const rep of [langReport, compReport, osReport]) {
      for (const r of rep.rankings) {
        assert.ok(
          r.engineeringReadiness <= r.engineeringReadinessArithmetic,
          `${r.subjectId} Eng GeoMean (${r.engineeringReadiness}) must be <= Arith (${r.engineeringReadinessArithmetic})`,
        );
        assert.ok(
          r.fullWorldClassMaturity <= r.fullWorldClassMaturityArithmetic,
          `${r.subjectId} Full GeoMean (${r.fullWorldClassMaturity}) must be <= Arith (${r.fullWorldClassMaturityArithmetic})`,
        );
      }
    }

    // Kotoba: honest Wave 5 Engineering Readiness (~80.12 GeoMean, #8/10), Full Maturity (~52.63 GeoMean, L3 / TRL 6),
    // kotoba-lang#969 (405c23e4: 21/21 native suites, Ed25519/CARv2/SBOM, conformance runner) &
    // kotoba#1419 (0c4f6475: resident LSP v2 at 0.214 ms + Native CLI v2) merged on main; D6 & external SLO untouched
    const kotobaRaw = LANGUAGE_DOMAIN.subjects[0]!;
    assert.ok(
      langReport.targetScore.engineeringReadiness >= 78 && langReport.targetScore.engineeringReadiness <= 83,
      `Kotoba Eng Readiness GeoMean should be ~79-82, got ${langReport.targetScore.engineeringReadiness}`,
    );
    assert.ok(
      langReport.targetScore.fullWorldClassMaturity >= 50 && langReport.targetScore.fullWorldClassMaturity <= 56,
      `Kotoba Full Maturity GeoMean should be ~51-55, got ${langReport.targetScore.fullWorldClassMaturity}`,
    );
    assert.equal(kotobaRaw.scores["externalUserValidation"], 12);
    assert.equal(kotobaRaw.scores["ecosystemProductionSlo"], 8);
    assert.equal(kotobaRaw.scores["stdlibCoreLibraries"], 70);
    assert.equal(kotobaRaw.scores["diagnosticsToolingLsp"], 80);
    assert.equal(kotobaRaw.scores["packageSecuritySupplyChain"], 78);
    assert.ok(kotobaRaw.evidenceBasis.includes("kotoba-lang#969 (405c23e4"));
    assert.ok(kotobaRaw.evidenceBasis.includes("kotoba-lang/kotoba#1419 (0c4f6475"));
    assert.equal(langReport.targetScore.maturityLevel, "L3");
    assert.equal(langReport.targetScore.trl, "TRL 6");
    assert.equal(langReport.targetScore.externalUsersVerified, false);
    assert.equal(langReport.dijkstraEngineering.reachedTarget, true);
    assert.ok(langReport.dijkstraEngineering.totalEffort > 0);
    assert.equal(langReport.dijkstraEngineering.includesOwnerGates, false);
    assert.deepEqual(langReport.dijkstraEngineering.stepIds, [
      "lang-s1-kotoba-987-surface-stdlib",
      "lang-s2-kotoba-988-resident-lsp-diag",
    ]);
    assert.equal(langReport.dijkstraFullMaturity.reachedTarget, true);
    assert.equal(langReport.dijkstraFullMaturity.includesOwnerGates, true);

    // Amu: honest Wave 5 Engineering Readiness (~77.07 GeoMean, #8/10), Full Maturity (~43.15 GeoMean, L2 / TRL 5),
    // amu#1930 (f582a11e: 6 Lean 4 pkgs 0 sorry + 14-kernel dual-ISA Embench exposing 8.703x x86_64 gap),
    // amu#1931 (0620ec1d: live Cuttlefish Bionic linker64 execution, PT_TLS+DWARF+Multi-ISA, DefCID cache) & kotoba#1419 merged;
    // raw 0 hardwareValidationSignoff preserved in zeroDimensions & releaseEcosystemSlo untouched
    const amuRaw = COMPILER_DOMAIN.subjects[0]!;
    assert.ok(
      compReport.targetScore.engineeringReadiness >= 75 && compReport.targetScore.engineeringReadiness <= 80,
      `Amu Eng Readiness GeoMean should be ~76-79, got ${compReport.targetScore.engineeringReadiness}`,
    );
    assert.ok(
      compReport.targetScore.fullWorldClassMaturity >= 41 && compReport.targetScore.fullWorldClassMaturity <= 46,
      `Amu Full Maturity GeoMean should be ~42-45, got ${compReport.targetScore.fullWorldClassMaturity}`,
    );
    assert.equal(amuRaw.scores["selfhostBootstrapRepro"], 94);
    assert.equal(amuRaw.scores["isaTargetCoverage"], 64);
    assert.equal(amuRaw.scores["optimizationCodegenPerf"], 68);
    assert.equal(amuRaw.scores["abiLinkingInterop"], 78);
    assert.equal(amuRaw.scores["verificationSafetySoundness"], 90);
    assert.equal(amuRaw.scores["diagnosticsIncrementalBuild"], 74);
    assert.equal(amuRaw.scores["hardwareValidationSignoff"], 0);
    assert.equal(amuRaw.scores["releaseEcosystemSlo"], 18);
    assert.ok(amuRaw.evidenceBasis.includes("amu#1930 (f582a11e"));
    assert.ok(amuRaw.evidenceBasis.includes("amu#1931 (0620ec1d"));
    assert.ok(amuRaw.evidenceBasis.includes("kotoba#1419 (0c4f6475"));
    assert.equal(compReport.targetScore.maturityLevel, "L2");
    assert.equal(compReport.targetScore.trl, "TRL 5");
    assert.deepEqual(compReport.targetScore.zeroDimensions, ["hardwareValidationSignoff"]);
    assert.equal(compReport.dijkstraEngineering.reachedTarget, true);
    assert.ok(compReport.dijkstraEngineering.totalEffort > 0);
    assert.equal(compReport.dijkstraEngineering.includesOwnerGates, false);
    assert.ok(compReport.dijkstraEngineering.endScore >= 90);
    assert.equal(compReport.dijkstraFullMaturity.reachedTarget, true);
    assert.equal(compReport.dijkstraFullMaturity.includesOwnerGates, true);

    // AIUEOS: strictly honors KOTOBA-296 (hardwareGateScore=0, hardwareDrivers<=15), Wave 5 Eng Readiness ~54.26,
    // Full Maturity ~30.05 (L2 / TRL 4), aiueos#549 (Gate H 3/3 Cuttlefish GUI 31/0/5 + Gate I live OVMF Secure Boot),
    // kotoba#1419 (M2 8-object KERNEL_M2_7735HS.ELF live KVM boot) & amu#1931 (live Bionic linker64) merged,
    // O1 -> O2 P5 -> O3 -> O4 -> O5
    const aiueosRaw = OS_DOMAIN.subjects[0]!;
    assert.equal(aiueosRaw.strictHardwareVerified, false);
    assert.equal(aiueosRaw.scores["hardwareGateScore"], 0);
    assert.ok(aiueosRaw.scores["hardwareDrivers"]! <= 15);
    assert.equal(aiueosRaw.scores["externalProductionSlo"], 8);
    assert.equal(aiueosRaw.scores["kernelMemoryIsolation"], 70);
    assert.equal(aiueosRaw.scores["runtimeAppCompat"], 62);
    assert.ok(aiueosRaw.evidenceBasis.includes("aiueos#549 (db147f59"));
    assert.ok(aiueosRaw.evidenceBasis.includes("interactiveCuttlefishGuiVerifiedCount=3"));
    assert.ok(aiueosRaw.evidenceBasis.includes("kotoba#1419 (0c4f6475"));
    assert.ok(aiueosRaw.evidenceBasis.includes("amu#1931 (0620ec1d"));
    assert.deepEqual(osReport.targetScore.zeroDimensions, ["hardwareGateScore"]);
    assert.ok(
      osReport.targetScore.engineeringReadiness >= 52 && osReport.targetScore.engineeringReadiness <= 57,
      `AIUEOS Eng Readiness GeoMean should be ~53-56, got ${osReport.targetScore.engineeringReadiness}`,
    );
    assert.ok(
      osReport.targetScore.fullWorldClassMaturity >= 28 && osReport.targetScore.fullWorldClassMaturity <= 33,
      `AIUEOS Full Maturity GeoMean should be ~29-32, got ${osReport.targetScore.fullWorldClassMaturity}`,
    );
    assert.equal(osReport.targetScore.maturityLevel, "L2");
    assert.equal(osReport.targetScore.trl, "TRL 4");
    assert.equal(osReport.dijkstraEngineering.includesOwnerGates, false);
    assert.ok(osReport.dijkstraEngineering.totalEffort > 0);
    assert.ok(osReport.dijkstraEngineering.endScore < 90, "Pre-P5 OS engineering route cannot reach 90 without O2 P5");
    assert.equal(osReport.dijkstraFullMaturity.reachedTarget, true);
    assert.equal(osReport.dijkstraFullMaturity.includesOwnerGates, true);
    assert.deepEqual(osReport.dijkstraFullMaturity.stepIds, [
      "os-o1-cfree-kernel-smp-abi",
      "os-o2-7735hs-p5-baremetal-boot",
      "os-o3-7735hs-drivers-avb-grant",
      "os-o4-runtime-lineage24-oracle",
      "os-o5-external-fleet-ota-slo",
    ]);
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
    assert.equal(consistency.surfaceStatusAsOf, "2026-12-15");
    assert.equal(consistency.surfaceMatrixAsOfSynced, true);
    assert.equal(consistency.nativeStdlibSuitesRegistered.length, 8);
    assert.deepEqual(consistency.nativeToolingSuitesRegistered, [
      "native/test/kotoba/lang/pkg_lock_verifier_test.kotoba",
      "native/test/kotoba/lang/diag_lint_rules_test.kotoba",
    ]);
    assert.deepEqual(consistency.toolingScriptsPresent, [
      "tools/kotoba-pkg-registry.mts",
      "tools/kotoba-fmt-lint.mts",
      "tools/kotoba-conformance-runner.mts",
    ]);
    assert.equal(consistency.allToolingScriptsPresent, true);
    assert.equal(consistency.oacLayerWeightSumBp, 1000);
    assert.equal(consistency.oacSurfaceWeightSumBp, 1000);
    assert.ok(
      consistency.oacStrictCompatBp >= 69 &&
        consistency.oacStrictCompatBp <= consistency.oacFoundationQemuBp,
      `expected 69 <= oacStrictCompatBp <= oacFoundationQemuBp, got ${consistency.oacStrictCompatBp}`,
    );
    assert.ok(
      consistency.oacFoundationQemuBp >= 420 && consistency.oacFoundationQemuBp <= 1000,
      `expected 420 <= oacFoundationQemuBp <= 1000, got ${consistency.oacFoundationQemuBp}`,
    );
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

  it("enforces KOTOBA-296 anti-conflation: rejects hardwareValidationSignoff > 0 when strictHardwareVerified === false", () => {
    const amu = COMPILER_DOMAIN.subjects[0]!;
    const badSignoff: BenchmarkSubject = {
      ...amu,
      strictHardwareVerified: false,
      scores: { ...amu.scores, hardwareValidationSignoff: 1 },
    };
    assert.throws(
      () => validateSubject(badSignoff, COMPILER_DOMAIN.rubric),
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
