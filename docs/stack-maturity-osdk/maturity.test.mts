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

    // Kotoba: honest Wave 6 Engineering Readiness (86.54 GeoMean / 86.63 Arith, #4/10),
    // Full Maturity (55.98 GeoMean / 71.30 Arith, #10/10, L3 / TRL 6),
    // kotoba-lang#971 (38093c02: 24/24 native suites, kotoba-async-io-host.mts 11/11, 46/46 Node tests),
    // kotoba#1420 (859ce770: LSP v2.1 pull diagnostics at 1.005 ms + Native CLI v2.1 24/24) &
    // amu#1935 (f2ff59a2: :reduce-over-typed-set & :merge-with-head) merged on main; D6 & external SLO untouched
    const kotobaRaw = LANGUAGE_DOMAIN.subjects[0]!;
    assert.equal(langReport.targetScore.engineeringReadiness, 86.54);
    assert.equal(langReport.targetScore.engineeringReadinessArithmetic, 86.63);
    assert.equal(langReport.targetScore.engineeringRank, 4);
    assert.equal(langReport.targetScore.fullWorldClassMaturity, 55.98);
    assert.equal(langReport.targetScore.fullWorldClassMaturityArithmetic, 71.3);
    assert.equal(langReport.targetScore.fullMaturityRank, 10);
    assert.equal(kotobaRaw.scores["specFormalSemantics"], 86);
    assert.equal(kotobaRaw.scores["typeEffectCapability"], 92);
    assert.equal(kotobaRaw.scores["stdlibCoreLibraries"], 84);
    assert.equal(kotobaRaw.scores["diagnosticsToolingLsp"], 86);
    assert.equal(kotobaRaw.scores["conformanceTesting"], 90);
    assert.equal(kotobaRaw.scores["packageSecuritySupplyChain"], 80);
    assert.equal(kotobaRaw.scores["externalUserValidation"], 12);
    assert.equal(kotobaRaw.scores["ecosystemProductionSlo"], 8);
    assert.ok(kotobaRaw.evidenceBasis.includes("kotoba-lang#971 (38093c02"));
    assert.ok(kotobaRaw.evidenceBasis.includes("kotoba-lang/kotoba#1420 (859ce770"));
    assert.ok(kotobaRaw.evidenceBasis.includes("amu#1935 (f2ff59a2"));
    assert.equal(langReport.targetScore.maturityLevel, "L3");
    assert.equal(langReport.targetScore.trl, "TRL 6");
    assert.deepEqual(langReport.targetScore.zeroDimensions, []);
    assert.equal(langReport.targetScore.externalUsersVerified, false);
    assert.equal(langReport.dijkstraEngineering.reachedTarget, true);
    assert.equal(langReport.dijkstraEngineering.endScore, 92.02);
    assert.equal(langReport.dijkstraEngineering.totalEffort, 12);
    assert.equal(langReport.dijkstraEngineering.includesOwnerGates, false);
    assert.equal(langReport.dijkstraEngineering.blockedByKotoba296Cap, false);
    assert.deepEqual(langReport.dijkstraEngineering.stepIds, [
      "lang-s1-kotoba-987-surface-stdlib",
    ]);
    assert.equal(langReport.dijkstraFullMaturity.reachedTarget, true);
    assert.equal(langReport.dijkstraFullMaturity.endScore, 95.85);
    assert.equal(langReport.dijkstraFullMaturity.totalEffort, 132);
    assert.equal(langReport.dijkstraFullMaturity.includesOwnerGates, true);

    // Amu: honest Wave 6 Engineering Readiness (86.27 GeoMean / 86.56 Arith, #6/10),
    // Full Maturity (47.23 GeoMean / 71.05 Arith, #10/10, L2 / TRL 5),
    // amu#1933 (69e40792: 8 Lean 4.21.0 pkgs 236 theorems 0 sorry + live Cuttlefish multi-module linker64 ET_DYN),
    // amu#1935 (f2ff59a2: KOTOBA-990 x86_64 Embench 8.703120x -> 1.983043x + seed/ AArch64 ET_REL & wasm32) &
    // kotoba#1420 (859ce770: M3 all-14 KERNEL_M3_7735HS.ELF 109 exports) merged;
    // raw 0 hardwareValidationSignoff preserved in zeroDimensions & releaseEcosystemSlo untouched
    const amuRaw = COMPILER_DOMAIN.subjects[0]!;
    assert.equal(compReport.targetScore.engineeringReadiness, 86.27);
    assert.equal(compReport.targetScore.engineeringReadinessArithmetic, 86.56);
    assert.equal(compReport.targetScore.engineeringRank, 6);
    assert.equal(compReport.targetScore.fullWorldClassMaturity, 47.23);
    assert.equal(compReport.targetScore.fullWorldClassMaturityArithmetic, 71.05);
    assert.equal(compReport.targetScore.fullMaturityRank, 10);
    assert.equal(amuRaw.scores["selfhostBootstrapRepro"], 96);
    assert.equal(amuRaw.scores["isaTargetCoverage"], 78);
    assert.equal(amuRaw.scores["optimizationCodegenPerf"], 84);
    assert.equal(amuRaw.scores["abiLinkingInterop"], 88);
    assert.equal(amuRaw.scores["verificationSafetySoundness"], 94);
    assert.equal(amuRaw.scores["diagnosticsIncrementalBuild"], 78);
    assert.equal(amuRaw.scores["hardwareValidationSignoff"], 0);
    assert.equal(amuRaw.scores["releaseEcosystemSlo"], 18);
    assert.ok(amuRaw.evidenceBasis.includes("amu#1933 (69e40792"));
    assert.ok(amuRaw.evidenceBasis.includes("amu#1935 (f2ff59a2"));
    assert.ok(amuRaw.evidenceBasis.includes("kotoba#1420 (859ce770"));
    assert.equal(compReport.targetScore.maturityLevel, "L2");
    assert.equal(compReport.targetScore.trl, "TRL 5");
    assert.deepEqual(compReport.targetScore.zeroDimensions, ["hardwareValidationSignoff"]);
    assert.equal(compReport.dijkstraEngineering.reachedTarget, true);
    assert.equal(compReport.dijkstraEngineering.endScore, 90.64);
    assert.equal(compReport.dijkstraEngineering.totalEffort, 22);
    assert.equal(compReport.dijkstraEngineering.includesOwnerGates, false);
    assert.equal(compReport.dijkstraEngineering.blockedByKotoba296Cap, false);
    assert.deepEqual(compReport.dijkstraEngineering.stepIds, [
      "amu-s1-f1f2f3-and-lean4-verify",
      "amu-s2-multi-isa-targets-and-smp-mmio",
    ]);
    assert.equal(compReport.dijkstraFullMaturity.reachedTarget, true);
    assert.equal(compReport.dijkstraFullMaturity.endScore, 96.47);
    assert.equal(compReport.dijkstraFullMaturity.totalEffort, 134);
    assert.equal(compReport.dijkstraFullMaturity.includesOwnerGates, true);

    // AIUEOS: strictly honors KOTOBA-296 (hardwareGateScore=0, hardwareDrivers<=15), Wave 6 Eng Readiness 59.94 (#8/10),
    // Full Maturity 32.55 (#9/10, L2 / TRL 4), aiueos#550 (Gate J Cuttlefish dalvikvm64 + 10-Gate 93/93, 31/0/5),
    // kotoba#1420 (M3 all-14 278,536 B KERNEL_M3_7735HS.ELF live gad KVM + macOS QEMU boot) & amu#1933 (live Cuttlefish multi-module linker64) merged,
    // O1 -> O2 P5 -> O3 -> O4 -> O5
    const aiueosRaw = OS_DOMAIN.subjects[0]!;
    assert.equal(aiueosRaw.strictHardwareVerified, false);
    assert.equal(aiueosRaw.scores["hardwareGateScore"], 0);
    assert.ok(aiueosRaw.scores["hardwareDrivers"]! <= 15);
    assert.equal(aiueosRaw.scores["hardwareDrivers"], 14);
    assert.equal(aiueosRaw.scores["externalProductionSlo"], 8);
    assert.equal(aiueosRaw.scores["kernelMemoryIsolation"], 78);
    assert.equal(aiueosRaw.scores["schedIpcSyscallAbi"], 70);
    assert.equal(aiueosRaw.scores["securityVerifiedBoot"], 80);
    assert.equal(aiueosRaw.scores["runtimeAppCompat"], 76);
    assert.equal(aiueosRaw.scores["oracleVerificationCi"], 95);
    assert.ok(aiueosRaw.evidenceBasis.includes("aiueos#550 (2e76bff8"));
    assert.ok(aiueosRaw.evidenceBasis.includes("kotoba#1420 (859ce770"));
    assert.ok(aiueosRaw.evidenceBasis.includes("amu#1933 (69e40792"));
    assert.deepEqual(osReport.targetScore.zeroDimensions, ["hardwareGateScore"]);
    assert.equal(osReport.targetScore.engineeringReadiness, 59.94);
    assert.equal(osReport.targetScore.engineeringReadinessArithmetic, 68.69);
    assert.equal(osReport.targetScore.engineeringRank, 8);
    assert.equal(osReport.targetScore.fullWorldClassMaturity, 32.55);
    assert.equal(osReport.targetScore.fullWorldClassMaturityArithmetic, 55.75);
    assert.equal(osReport.targetScore.fullMaturityRank, 9);
    assert.equal(osReport.targetScore.maturityLevel, "L2");
    assert.equal(osReport.targetScore.trl, "TRL 4");
    assert.equal(osReport.dijkstraEngineering.reachedTarget, false);
    assert.equal(osReport.dijkstraEngineering.endScore, 65.86);
    assert.equal(osReport.dijkstraEngineering.totalEffort, 18);
    assert.equal(osReport.dijkstraEngineering.includesOwnerGates, false);
    assert.equal(osReport.dijkstraEngineering.blockedByKotoba296Cap, true);
    assert.deepEqual(osReport.dijkstraEngineering.stepIds, ["os-o1-cfree-kernel-smp-abi"]);
    assert.equal(osReport.dijkstraFullMaturity.reachedTarget, true);
    assert.equal(osReport.dijkstraFullMaturity.endScore, 94.67);
    assert.equal(osReport.dijkstraFullMaturity.totalEffort, 158);
    assert.equal(osReport.dijkstraFullMaturity.includesOwnerGates, true);
    assert.deepEqual(osReport.dijkstraFullMaturity.stepIds, [
      "os-o1-cfree-kernel-smp-abi",
      "os-o2-7735hs-p5-baremetal-boot",
      "os-o3-7735hs-drivers-avb-grant",
      "os-o4-runtime-lineage24-oracle",
      "os-o5-external-fleet-ota-slo",
    ]);

    // Post-roadmap score bounds: sum of initial score + all roadmap step deltas must stay strictly <= 100
    for (const domain of ALL_DOMAINS) {
      const target = domain.subjects.find((s) => s.subjectId === domain.targetSubjectId)!;
      const cumulative = { ...target.scores };
      for (const step of domain.roadmapSteps) {
        cumulative[step.dimensionId] = (cumulative[step.dimensionId] ?? 0) + step.scoreDelta;
        if (step.additionalDeltas) {
          for (const [extraDim, delta] of Object.entries(step.additionalDeltas)) {
            cumulative[extraDim] = (cumulative[extraDim] ?? 0) + delta;
          }
        }
      }
      for (const [dimId, total] of Object.entries(cumulative)) {
        assert.ok(
          total <= 100,
          `${domain.domain}.${dimId} post-roadmap score ${total} exceeds 100`,
        );
      }
    }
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
    assert.equal(consistency.nativeStdlibSuitesRegistered.length, 11);
    assert.ok(
      consistency.nativeStdlibSuitesRegistered.includes(
        "native/test/kotoba/lang/stdlib_async_io_runtime_test.kotoba",
      ),
    );
    assert.ok(
      consistency.nativeStdlibSuitesRegistered.includes(
        "native/test/kotoba/lang/stdlib_poly_merge_reduce_test.kotoba",
      ),
    );
    assert.ok(
      consistency.nativeStdlibSuitesRegistered.includes(
        "native/test/kotoba/lang/stdlib_capability_net_http_test.kotoba",
      ),
    );
    assert.deepEqual(consistency.nativeToolingSuitesRegistered, [
      "native/test/kotoba/lang/pkg_lock_verifier_test.kotoba",
      "native/test/kotoba/lang/diag_lint_rules_test.kotoba",
    ]);
    assert.deepEqual(consistency.toolingScriptsPresent, [
      "tools/kotoba-pkg-registry.mts",
      "tools/kotoba-fmt-lint.mts",
      "tools/kotoba-conformance-runner.mts",
      "tools/kotoba-async-io-host.mts",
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
    assert.equal(fullReport.asOf, "2026-12-16");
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
