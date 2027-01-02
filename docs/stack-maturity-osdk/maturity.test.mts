// Unit, Consistency & Fail-Closed Negative Test Suite for Stack Maturity OSDK
// (KOTOBA-1045, KOTOBA-987, KOTOBA-988, KOTOBA-989).
//
// Run with Node 22/26 native TS stripping:
//   node --test docs/stack-maturity-osdk/maturity.test.mts

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

import { parsePureSForms, sformNodeToJs } from "../../tools/sonzai-sdk.mts";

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

    // Kotoba: KOTOBA-1045 lang-s1 Engineering Readiness (94.78 GeoMean / 94.83 Arith, #1/10; 91.24 before kotoba-lang#1006, 90.42 before kotoba#1439; Wave 7 was 89.69),
    // Full Maturity (60.20 GeoMean / 77.87 Arith, #10/10, L3 / TRL 6; 58.40 before kotoba-lang#1006, 57.97 before kotoba#1439; Wave 7 was 57.60),
    // kotoba-lang#1006 (4e89b65b: lang-s1, kotoba.set relational half on amu 3f4ab7b1, Q9 kotoba.set off :blocked; +6 stdlib, +9 spec, +4 type/effect),
    // kotoba#1439 (34c9a89c: LSP 0.2.3 type hover + host diagnostic catalog, 2/3 of lang-s2 = +5.33 diagnosticsToolingLsp),
    // amu#1951 (ab7bdea5) pinned: kotoba.lang.stdlib-set over one [:set :any] generic core (4,096 pairs, 0 failures) & 6 refusal cases;
    // kotoba-lang#978 (9351c2bd: DNS/TLS capability host 25/25, 26th native suite, k-of-n signed envelopes),
    // kotoba#1430 (1a2a5ee5: LSP 0.2.2 macro expansion hover + local VSIX) &
    // amu#1939 (d6a4c16e: 2 frontend heads in seed/, pinned here in the KOTOBA-1045 follow-up, both :implemented-partial) merged; D6 & external SLO untouched
    const kotobaRaw = LANGUAGE_DOMAIN.subjects[0]!;
    assert.equal(langReport.targetScore.engineeringReadiness, 94.78);
    assert.equal(langReport.targetScore.engineeringReadinessArithmetic, 94.83);
    assert.equal(langReport.targetScore.engineeringRank, 1);
    assert.equal(langReport.targetScore.fullWorldClassMaturity, 60.2);
    assert.equal(langReport.targetScore.fullWorldClassMaturityArithmetic, 77.87);
    assert.equal(langReport.targetScore.fullMaturityRank, 10);
    assert.equal(kotobaRaw.scores["specFormalSemantics"], 98);
    assert.equal(kotobaRaw.scores["typeEffectCapability"], 97);
    assert.equal(kotobaRaw.scores["stdlibCoreLibraries"], 96);
    assert.equal(kotobaRaw.scores["diagnosticsToolingLsp"], 94.33);
    assert.ok(kotobaRaw.evidenceBasis.includes("kotoba-lang/kotoba#1439 (34c9a89c70c2917c0c4edf81741c5fa9dac88498"));
    assert.equal(kotobaRaw.scores["conformanceTesting"], 93);
    assert.equal(kotobaRaw.scores["packageSecuritySupplyChain"], 88);
    assert.equal(kotobaRaw.scores["externalUserValidation"], 12);
    assert.equal(kotobaRaw.scores["ecosystemProductionSlo"], 8);
    assert.ok(kotobaRaw.evidenceBasis.includes("kotoba-lang#978 (9351c2bdeb3dae726d04ebb51b629c43038b5b42"));
    assert.ok(kotobaRaw.evidenceBasis.includes("kotoba-lang/kotoba#1430 (1a2a5ee52a33dae613ff85a30be168e8b5935715"));
    assert.ok(kotobaRaw.evidenceBasis.includes("amu#1939 (d6a4c16e8ad0a494cdc5af6de3396e5767e3b30e"));
    assert.ok(kotobaRaw.evidenceBasis.includes("pins amu ab7bdea5 (amu#1951"));
    assert.ok(kotobaRaw.evidenceBasis.includes("kotoba-lang#1006 (4e89b65bb0ad045fc78b99a4abe669f06a12b2f2"));
    assert.ok(kotobaRaw.evidenceBasis.includes("Q9 kotoba.set moves to :unblocked-components"));
    assert.ok(kotobaRaw.evidenceBasis.includes("kotoba#1547 MERGED a829b4b798a048da0fe1178edd3e54e98dac055d"));
    assert.equal(langReport.targetScore.maturityLevel, "L3");
    assert.equal(langReport.targetScore.trl, "TRL 6");
    assert.deepEqual(langReport.targetScore.zeroDimensions, []);
    assert.equal(langReport.targetScore.externalUsersVerified, false);
    assert.equal(langReport.dijkstraEngineering.reachedTarget, true);
    assert.equal(langReport.dijkstraEngineering.endScore, 94.78);
    assert.equal(langReport.dijkstraEngineering.totalEffort, 0);
    assert.equal(langReport.dijkstraEngineering.includesOwnerGates, false);
    assert.equal(langReport.dijkstraEngineering.blockedByKotoba296Cap, false);
    assert.deepEqual(langReport.dijkstraEngineering.stepIds, []);
    assert.equal(langReport.dijkstraFullMaturity.reachedTarget, true);
    // lang-s1 landed (kotoba-lang#1006), so the full-maturity path starts at 60.20 and ends at 95.9 (93.02 before).
    assert.equal(langReport.dijkstraFullMaturity.endScore, 95.9);
    assert.equal(langReport.dijkstraFullMaturity.totalEffort, 116);
    assert.equal(langReport.dijkstraFullMaturity.includesOwnerGates, true);

    // Amu: KOTOBA-1045 follow-up Engineering Readiness (95.43 GeoMean / 95.59 Arith, #1/10; 94.96 before amu#1967, 94.47 before amu#1964, 92.66 before amu#1961, 91.31 before amu#1960, 90.53 before amu#1954; Wave 7 was 89.64),
    // Full Maturity (51.20 GeoMean / 78.27 Arith, #10/10, L3 / TRL 6 (L2 / TRL 5 before amu#1960); 51.00 before amu#1967, 50.79 before amu#1964, 50.01 before amu#1961, 49.42 before amu#1960, 49.09 before amu#1954; Wave 7 was 48.70),
    // amu#1967 (amu-s2-aarch64-smp-mmio: Kotoba MMIO + ADR 0416 sysregs live on 4 cores, +2.4 isaTargetCoverage = 12 / 5),
    // amu#1964 (amu-s2-wasm32-matrix: 19 Embench kernels on wasm32-wasi equal native, +2.4 isaTargetCoverage = 12 / 5),
    // amu#1961 (amu-s5: live DWARF unwind + cross-runner DefCID cache), amu#1960 (amu-s3: live bionic ET_DYN multi-module + GD TLS) and amu#1954 (amu-s1: signed cross-host F1=F2=F3, Lean 4 package 11) counted once;
    // amu#1945-#1951 counted once each (no 7735HS device pass): #1950 x86_64 19-kernel 1.763980x / 14-kernel 1.642529x, <= 1.20x NOT met;
    // amu#1939 (d6a4c16e: 19-kernel Embench x86_64-linux 1.876686x, <= 1.20x NOT met; F1=F2=F3 b760542b / 457c16ad;
    // Lean 4.21.0 10 pkgs; in-seed PE32+/iOS/ET_DYN/--dwarf/--cache-dir without execution receipts) merged;
    // raw 0 hardwareValidationSignoff preserved in zeroDimensions & releaseEcosystemSlo untouched
    const amuRaw = COMPILER_DOMAIN.subjects[0]!;
    assert.equal(compReport.targetScore.engineeringReadiness, 95.43);
    assert.equal(compReport.targetScore.engineeringReadinessArithmetic, 95.59);
    assert.equal(compReport.targetScore.engineeringRank, 1);
    assert.equal(compReport.targetScore.fullWorldClassMaturity, 51.2);
    assert.equal(compReport.targetScore.fullWorldClassMaturityArithmetic, 78.27);
    assert.equal(compReport.targetScore.fullMaturityRank, 10);
    assert.equal(amuRaw.scores["selfhostBootstrapRepro"], 100);
    assert.equal(amuRaw.scores["isaTargetCoverage"], 90.8);
    assert.ok(amuRaw.evidenceBasis.includes("amu-s2-aarch64-smp-mmio: Kotoba MMIO"));
    assert.equal(amuRaw.scores["optimizationCodegenPerf"], 87);
    assert.equal(amuRaw.scores["abiLinkingInterop"], 100);
    assert.equal(amuRaw.scores["verificationSafetySoundness"], 100);
    assert.ok(amuRaw.evidenceBasis.includes("amu#1954 (8bd14b37, 2026-12-18) amu-s1"));
    assert.ok(amuRaw.evidenceBasis.includes("amu#1960 (825aca45, 2026-12-18) amu-s3"));
    assert.ok(amuRaw.evidenceBasis.includes("amu#1961 (ea6ccf52, 2026-12-18) amu-s5"));
    assert.equal(amuRaw.scores["diagnosticsIncrementalBuild"], 98);
    assert.equal(amuRaw.scores["hardwareValidationSignoff"], 0);
    assert.equal(amuRaw.scores["releaseEcosystemSlo"], 18);
    assert.ok(amuRaw.evidenceBasis.includes("amu#1939 (d6a4c16e8ad0a494cdc5af6de3396e5767e3b30e"));
    assert.ok(amuRaw.evidenceBasis.includes("x86_64-linux gad unweighted geomean 1.876686x"));
    assert.ok(amuRaw.evidenceBasis.includes("the <= 1.20x x86_64 target is NOT met"));
    assert.ok(amuRaw.evidenceBasis.includes("19-kernel unweighted geomean 1.763980x"));
    assert.ok(amuRaw.evidenceBasis.includes("14-kernel subset 1.642529x"));
    assert.ok(amuRaw.evidenceBasis.includes("the <= 1.20x target is NOT met"));
    assert.ok(amuRaw.evidenceBasis.includes("devicePassCounted=false"));
    assert.ok(amuRaw.evidenceBasis.includes("amu#1910 (a4c3bed6b"));
    assert.ok(amuRaw.evidenceBasis.includes("amu#2049 (d7254d11e"));
    assert.ok(amuRaw.evidenceBasis.includes("amu#2051 (bf3a44ef3"));
    assert.ok(!amuRaw.evidenceBasis.includes("#2050 open"));
    for (const needle of ["amu#2053 (1b18b5aa7", "ADR 0433", "11/11 non-UEFI byte-identity", "amu#2055 (c8e7c5f89", "ADR 0434", "5/5 mutants killed", "unblocks os-uefi-pe32-boot", "amu#2050 (cac604cad", "v0.1.0-preview.5", "1.5460x", "1.2935x", "amu#2054 (1ec244c06", "KOTOBA-1105", "amu#2056 (7f0cc5bfe", "KOTOBA-1088 #4", "amu#2057 (7f96480cd", "KOTOBA-1088 4/4 Done", "amu#2058 (dcc41f838", "amu-s4 Lever 5", "1.5679x -> 1.4410x", "-8.1%", "1856/1856 + 224/224", "amu#2060 (7f9c67a8b", "amu-s4 Lever 6", "MM-NODE-CAP 884736", "7e32959b79402abb80757a0f0531dd0d75a17c2059fbf8c29f8b47ec0026e560", "1.4519x -> 1.4042x", "1.4041x -> 1.3686x", "0.9347x", "0.7454x", "edn-fir 0.8449x", "F1=F2=F3 edcbd621", "68/68 PR + 7/7 merge_group green", "amu#2063 (963366c7c", "amu-s4 Lever 7", "slot 209", "19ef826f617c911af9d9c5d0c518e06661ace15b332f9e561a106db649d84a61", "e14b74ad071fd24a1788d6e63edc9790eb99bf44f05c7b7993efabcd9e19a586", "MM-WORDS 33128448", "1.4740x -> 1.4113x", "1.4570x -> 1.3980x", "huff-freq 0.6808x", "shellsort 0.7150x", "sglib-hash 0.8580x", "53011664582", "PASS_X86_BC_SAFETY", "contracts/ratchet-baseline.json:314", "amu#2067 (1ebb9af9338f831ba6f17fe8c069d0ab0066915e", "amu-s4 Lever 8", "OP-BIN 11 xg-mulhi64-fn?", "xg-rdia2 dropped after A/B regression", "seed/70-x86_64-linux.kotoba: 4271 + 5 stale #2062 entries synced, count: 65", "1.3356x -> 1.2628x", "wall 1.3265x -> 1.2581x", "cycles 1.3990x -> 1.3166x", "instructions 0.8158x [-18.42%]", "branches 0.7829x [-21.71%]", "aha-mont64 1.4592x->1.0452x [ins -54.45%]", "next Lever 9 targets: picojpeg-dct [1.6719x], aes-mix [1.6222x]", "amu#2068 (82ca08ccff611789fca24fcb090d844c1f3ff35d", "amu-s4 Lever 9 + repin-all-pins.cljc cleanup", "zero additional Rule 32 raise [MM-WORDS 33390592 < 2^25]", "contracts/ratchet-baseline.json seed/70=4782 [+5 stale #2066 entries]", "repin-all-pins.cljc try/finally temp cleanup [--keep-tmp, 0 leaks]", "CPU vs C 1.2558x -> 1.1895x [l9/b=0.9472]", "wall 1.2430x -> 1.1891x [contention caveat: load 46.16->45.58, pinIdleInitPct=6.12%]", "v6 [load 15.74->14.75] 1.3062x->1.2345x [l9/b=0.9451]", "7084a981 [load 27.51->28.93] 1.3216x->1.2587x [l9/b=0.9524]", "7c88e91c [load 49.22->43.39] 1.3772x->1.2875x [l9/b=0.9349]", "diff-fuzz 5/5 [4000/4000 Linux fuel, 654/654 fold+cases, 600/600+24/24 kx64, 150/150 maps/model, 196 ok maps/projects, 71/71 last_check]", "s3/s5 resealed, receipt_privacy Findings {}, evidence.py check PASS, lever{5..9} 10/10, 74/74 PR + 8/8 merge_group green", "amu-s4 stays in-progress honestly until quiet-core [load < 12] confirmatory 24R Embench validates <= 1.20x without contention", "amu#2069 (7dd94ac3b2a63e596be33eb6f97925769bcd2eb3", "docs/qualification/kotoba1045-s4-lever9-embench-quiet-confirm-20270101.json", "gad core pair 9 & 25 [98.99%->96.52% idle, loadavg 46.36->47.48, 19/19 parity, 0 discarded, perf_event_paranoid=4]", "baseline 0ccfc386f = 1.2631x [matches Lever 8 quiet 1.2628x within 0.0003x]", "Lever 9 82ca08cc [d9f018d2] = 1.1826x CPU, 1.1798x wall, 1.1735x min [l9/b=0.9363, -6.37%]", "x86_64 <= 1.20x Embench sub-gate ACHIEVED on quiet core", "8/8 merge_group green", "ONLY x86_64 <= 1.20x Embench sub-gate achieved — separate aarch64-macos <= 1.00x / full M104 release-CLI qualification, native-product.json, and KOTOBA-296 physical sub-gates remain unchanged", "amu#2070 (f434f144df794e96bf3f3115137e9e560a394c74", "resolving E7102 detail 1 across 13/13 M3 live .bss engines", "amu#2072 (2d0978c2e6fb4fa7a0b649defef31cf0d5dcbcac", "MM-NODE-CAP 917504->933888 (digest ec4980d6b0e973d67f3d6517605f1bd026ff44bd7e8efec8ab60f9a2ddd00837", "e3bc4819460ddcbf14a17d597ec4d24964212f8ad48418d6abc6eab75803111d", "sum12 ms=76/mr=100", "mldsa_verify LOCK(4) & mldsa_sample LOCK(2) PASS dual-ISA", "value_handle_arena cleared E2101 -> ADR 0373 E7106 detail 7", "cid-v1-admit & value_runtime_* cleared E2004", "o1_pmm_vmm_live kernel-fence-full on aarch64", "kotoba#1527 (1c3d646b495ef5470ff20f8f04c8ee4ecd33bcd7", "17/17 M3_MODULES, 15/18 DRIVER_SOURCES, 13/14 live .bss engines, 32/35 linked sources", "ML-DSA-65 locked multi-mod --artifact object: 3/3 dual-ISA PASS", "aiueos/sha256.kotoba:192 E2101 kernel-load-u8-64k", "amu#2078 (4ca9a625ac38b53ef312ce60d9d8c11c724257a6", "dmb ld 0xD5033DBF / dmb st 0xD5033EBF / dmb sy 0xD5033FBF", "DRIVER_SOURCES dual-ISA 15/18 -> 17/18 PASS", "o1_e1000e_driver honestly fail-closed E2101 kernel-out-u32", "kotoba#1539 (e12671e9a335ec37ab872a0e1fc585da2e8055b5", "AMU_PINNED_OK files=41", "942585354a72cd85511db05146952a97fc59d4e452d187553bc9f374b951bbfd", "PASS_SOURCE_PIN_AUDIT 1943+26", "amu#2079 (679d7eff20ad93707d83b6bb81e05c33f4a5d53b", "GEO19 CPU p50 1.2569x -> 1.2011x (opt/base 0.9557x, -4.43%)", "huff-freq 1.9182x->1.2788x", "shellsort 1.3527x->1.0007x", "5d8a20c5e70b2903b81d1a475bd70ec3483b2b5c0b6df27f919bf21ed5a1f985", "078ae0d2992fd233b31d09576a3086dca1563a5d9749ce0a251bc864fed9c765", "f1479bd66c2cf0a9396929da65927d4c3485c97433db42c3827e255cf01800a3", "aarch64-macos <= 1.00x remains unmet", "amu#2080 (e6aa4c7d7845e05dc93901a720fd221113da47de", "0x00400000 -> 0x05000000", "3c246488f3ea1bf952d94d8e319a5e2589586d19ca0bbf5f5dd7dbc76ff1d33c", "OVMF_KERNEL_HANDOFF_OK", "14/14 neg, 15/15 kneg"]) {
      assert.ok(amuRaw.evidenceBasis.includes(needle), `amuRaw.evidenceBasis missing ${needle}`);
    }
    assert.equal(compReport.targetScore.maturityLevel, "L3"); // Full 51.20 >= 50 (51.00 before amu#1967, 50.79 before amu#1964, 50.01 after amu#1960) (classifyMaturityLevel)
    assert.equal(compReport.targetScore.trl, "TRL 6");
    assert.deepEqual(compReport.targetScore.zeroDimensions, ["hardwareValidationSignoff"]);
    assert.equal(compReport.dijkstraEngineering.reachedTarget, true);
    assert.equal(compReport.dijkstraEngineering.endScore, 95.43);
    assert.equal(compReport.dijkstraEngineering.totalEffort, 0);
    assert.equal(compReport.dijkstraEngineering.includesOwnerGates, false);
    assert.equal(compReport.dijkstraEngineering.blockedByKotoba296Cap, false);
    assert.deepEqual(compReport.dijkstraEngineering.stepIds, []);
    assert.equal(compReport.dijkstraFullMaturity.reachedTarget, true);
    assert.equal(compReport.dijkstraFullMaturity.endScore, 97.85);
    assert.equal(compReport.dijkstraFullMaturity.totalEffort, 106);
    assert.equal(compReport.dijkstraFullMaturity.includesOwnerGates, true);

    // AIUEOS: strictly honors KOTOBA-296 (hardwareGateScore=0, hardwareDrivers<=15), Wave 7 Eng Readiness 63.94 after kotoba#1441 os-aarch64-smp-kernel (63.26 after kotoba#1440 os-x86-kernel-codegen, 63.07 after kotoba#1438, 62.39 before; #8/10; Wave 6 was 59.94),
    // Full Maturity 34.27 (33.98 after kotoba#1440, 33.90 after kotoba#1438, 33.61 before) (#9/10, L2 / TRL 4), aiueos#553 (Gate K CTS/VTS subset, 3/4 after aiueos#556 voided the main-table-only K4 Green-Cross pass, + 11-Gate A-K, 22 child receipts, 31/0/5;
    // Comet Q pre-flight blocked-unverified-inventory, not counted) & kotoba#1430 (O1 17 objects / 133 exports, 11/11 mutants) merged,
    // O1 -> O2 P5 -> O3 -> O4 -> O5
    const aiueosRaw = OS_DOMAIN.subjects[0]!;
    assert.equal(aiueosRaw.strictHardwareVerified, false);
    assert.equal(aiueosRaw.scores["hardwareGateScore"], 0);
    assert.ok(aiueosRaw.scores["hardwareDrivers"]! <= 15);
    assert.equal(aiueosRaw.scores["hardwareDrivers"], 15);
    assert.equal(aiueosRaw.scores["externalProductionSlo"], 8);
    assert.equal(aiueosRaw.scores["kernelMemoryIsolation"], 88.23);
    assert.equal(aiueosRaw.scores["schedIpcSyscallAbi"], 76);
    assert.equal(aiueosRaw.scores["securityVerifiedBoot"], 82);
    assert.equal(aiueosRaw.scores["runtimeAppCompat"], 80);
    assert.equal(aiueosRaw.scores["oracleVerificationCi"], 97);
    assert.ok(aiueosRaw.evidenceBasis.includes("aiueos#553 (068031088ab80d3db8e14ad3ee07f45dcf596743"));
    assert.ok(aiueosRaw.evidenceBasis.includes("kotoba#1430 (1a2a5ee52a33dae613ff85a30be168e8b5935715"));
    assert.ok(aiueosRaw.evidenceBasis.includes("status=blocked-unverified-inventory"));
    assert.ok(aiueosRaw.evidenceBasis.includes("strict-compat-bp=103/1000"));
    assert.ok(aiueosRaw.evidenceBasis.includes("Wave 4 69/1000"));
    assert.ok(aiueosRaw.evidenceBasis.includes("kotoba#1466 (80c00a4bb"));
    assert.ok(aiueosRaw.evidenceBasis.includes("kotoba#1467 (dcee7880d"));
    for (const needle of [
      "aiueos#558 (b8fdc461e",
      "bafyreidqrxqvus25qiy3vkctddw75znyi72lq5vhxzykrt4gpkxs4gc5p4",
      "bafyreifuiv3glhv2kg3rcbhzipzd5x7j6n7acr3hykerj76ttqftomnnzi",
      "bafyreidy5tsfnateal45upqxjq6gro5luknzirwtl4fl67dshem7rdhhgy",
      "bafyreibkqppzpwn3te5s2nmpe4s6uisgfhsqg6vggcvcihnp5fodv5o3iu",
      "bafyreib4hh6iw7xroph65dzyjtnnvbvysvmsynlwwudcrfz3g3e7oulmz4",
      "liveCtsVtsVerifiedSurfaceCount=17",
      "countedAsCtsVts=false",
      "157.0.8103.78",
      "17174557",
      "compatibilityVerified",
      "imageSha256",
      "rollbackPathVerified",
      "targetDeviceConfirmed",
      "inventory.inventoryId",
      "inventory.inventoriedAt",
      "inventory.serialSha256",
      "observed.serialSha256",
      "inventory.imageSha256",
      "observed.imageSha256",
      "aiueos#559 (30006f06d",
      "bafyreiaaxpipbtqhx7ljaf7hgfrwcxqhqooehgae7uenrkizzk6gdq4fym",
      "bafyreiglv5qz3wzi5j7wlveacxi6vsk4op74s5ymkohllmoaowg7hxkpy4",
      "24 child receipts",
      "9/0/1",
      "GLES 196609",
      "Seccomp=2",
      "docs/schemas/7735hs-cometq-owner-inventory.template.json",
      "aiueos#144/#148/#320/#406",
      "a6116ec6b",
      "kotoba#1485 (c0bb0c1b",
      "checks=206",
      "602,512 B",
      "99.83%",
      "14/14 mutants trapped",
      "kotoba#1486 (b2568c8ac",
      "o1_smp_sched_live.kotoba",
      "checks=247",
      "676,864 B",
      "99.85%",
      "16/16 mutants trapped",
      "E7102 detail 1",
      "vec 14",
      "kotoba#1487 (81e2bfcf8",
      "o1_binder_ashmem_live.kotoba",
      "checks=287",
      "759,432 B",
      "aiueos_m3_bss_end=0x1cfb00",
      "99.86%",
      "18/18 mutants trapped",
      "bafyreihm4wdtadnjb35qsiwsmeybvk6qcc4f5pj2pvtivrj2eatvjllfly",
      "aiueos#560 (764d9a7ff",
      "8 pass / 4 fail / 0 not-run",
      "bafyreidlp4a32bvv3uasiyhhzqzoip3itc72mn74kpiv5heizune4xstci",
      "network.awai.home",
      "network.awai.store",
      "network.itonami.app",
      "Awai FS/WNFS",
      "25 child receipts",
      "31/36 oracle surfaces",
      "bafyreigtyx4xyt4vl4nfqvexus2lk7fvmnpev2ajvaoef44353due3mzom",
      "kotoba#1489 (d3ce9ee67",
      "o1_selinux_keymint_live.kotoba",
      "checks=329",
      "817,432 B",
      "aiueos_m3_bss_end=0x1dfb00",
      "99.88%",
      "20/20 mutants trapped",
      "bafyreif7je5ai6ag7oxm7movizeouzsxizp7nm3ksz5f6jd44exqjvne7u",
      "162/162 tests",
      "9/9 receipt checks green",
      "aiueos#561 (be55dec4a5465bee051ee66ecc9287648d1e4f67",
      "docs/evidence/aiueos-ghsa-triage-20261229.json",
      "aa2c8d9426f888c3df5028aefa21e371b9c963fd61b0a6ff36a0e818b1fe3603",
      "bafyreidmltgufaqagwhru3f6csr6adt67cerncii3zxyine5dwzrwq3wvm",
      "165/165 pass on gad",
      "0 live in aiueos",
      "GHSA-ggpq-3qpq-qpjq",
      "kotoba#1036",
      "9 still live upstream in kotoba-lang/kotoba",
      "High 3 TLS 1.3",
      "Medium 4 DHCP/TCP/DNS/ECDSA",
      "Low 2 WM/Virtio",
      "proposal-only with zero external disclosure and zero advisory state mutation",
      "kotoba#1492 (e8b3b1ba3",
      "stage bit 16",
      "checks=377",
      "879,504 B",
      "22/22 mutants trapped",
      "bafyreiaahab3fvqqymybge6v674lt4lggifedtwu6up3ilyg7oskrw6bj4",
      "kotoba#1493 (7762b59a8",
      "VULN-001/002/006/009",
      "2,092,768 B",
      "kotoba#1494 (64bb1bdda",
      "QEMU_RC=0",
      "kotoba#1495 (92b370caa",
      "VULN-003/004/005/007/008",
      "2,093,360 B",
      "ALL 10/10 aiueos#561 GHSAs now code-fixed",
      "kotoba#1496 (6867078b4",
      "repro 155/155",
      "PASS_SOURCE_PIN_AUDIT 1869+26",
      "kotoba#1497 (c52c6ac4a",
      "stage bit 17",
      "checks=398",
      "929,712 B",
      "24/24 mutants trapped",
      "6/6 tampered/missing disk negative controls trapped",
      "kotoba#1501 (1fa693ba7fc06220f4910c9a5d8fe85ceee6dfc4",
      "aiueos#320 CLOSED",
      "19 TCB diffs reviewed, digests updated, native CI verifier added",
      "kotoba#1502 (350208366ddb0b55d7ec9612145132d76c1c7634",
      "aiueos#144 CLOSED",
      "forbid-effects derived from imports & grant.net/allow-url? enforced fail-closed in provider.http/object-transport",
      "kotoba#1503 (8b86452e0e46abd9cb3442eddcbbe16b2f42b071",
      "aiueos#406 progress (kept OPEN honestly)",
      "scripts/ci/check-aiueos-contract-vectors.mts",
      "aiueos-contract-vectors.yml",
      "7 reproduced kernel objects (100 vectors, 129 steps, 65 memory assertions, 0 errors)",
      "cid-v1-admit E2004, value-runtime-cas-verify E2004, value-handle-arena E2101",
      "3 non-standalone, 148/155 remaining unwired",
      "aiueos#148 re-measured on Amu 7f96480c: 2/10 compile (incl. value-handle-plan.kotoba), 6/10 E2004, 2/10 E2101 (kept OPEN honestly",
      "kotoba#1504 (e97acec935e6985964d1b68d95c0e457ac46ca47",
      "M3 and UEFI ceilings raised from 2 MiB to 4 MiB",
      "4.00 KiB .bss / 3,792 B ELF ceiling bottleneck",
      "kotoba#1505 (f4de01296d05cc2586d80e0ea3edb76aab34fd0a",
      "expanded 7 -> 31 standalone reproduced kernel objects",
      "577 vectors, 698 steps, 290 memory assertions",
      "7/7 tests with 6 negative controls on gad in 1.61s, 9/9 merge_group green",
      "browser-reduce-v1, browser-frame2-v1, browser-ime-v2",
      "cid-v1-admit E2004, value_runtime_cas_verify E2004, value_handle_arena E2101",
      "aiueos#406 kept OPEN honestly",
      "kotoba#1506 (ae4fc53f63f4ed6ac282eea20375e126dcf7b0cb",
      "PID 1 init supervisor",
      "write-once ro.* store",
      "Green-Cross default-egress-off",
      "stage bit 18, requiredMask=524287, 57 checks, total checks=455",
      "987,744 B",
      "b321484071c38fdd18303b28f1d3a848b1a1edc83b5526b13d16fcbb68f69771",
      "bss_end=0x210000 with 1,984.00 KiB headroom below 0x400000",
      "99.90% pure-Kotoba .text",
      "26/26 mutants trapped on gad KVM",
      "bafyreibaxkahve5wuy2ybbv3qkok2443uazwasctm7imy43udlkuqvxahe",
      "kotoba#1507 (214694fe0ba6359c9b16480a67273f38037f674c",
      "resolved all 3 ADR-0250..0270 browser contract drifts (zero assertion weakening)",
      "31 -> 52 reproduced kernel objects",
      "42 .edn + 10 standalone RFC/algo / 11 symbols, 977 vectors, 1,357 steps, 822 memory assertions, 0 remaining drift",
      "8/8 gad tests, 7/7 static ratchets, 17/17 PR + 9/9 merge_group green",
      "aiueos#406 stays OPEN honestly (3 blockedByCompiler, 4 notReproducedByteDrift, 2 missingExternalFixture, 3 notStandaloneKernelObjects, 103 other reproduced objects without .edn contracts)",
      "Handan ontology.fresh=false root cause: stale ontology receipt decidedAt 2026-12-30T21:49:51.983Z (ageMinutes=1410, hold preserved honestly",
      "kotoba#1508 (1c09c09de6268972336a3f0e2c5483709af57ac8",
      "os-bionic-linker live .bss-backed pure-Kotoba engine on stage bit 19",
      "59 checks, total checks=514",
      "ELF 1,049,840 B SHA-256 ed441bb1ce91bb7c93f03796d7b125f3cd99ed72504999e00ffd4583e2c94171",
      "bss_end=0x221000 with 1,916.00 KiB headroom below 0x400000",
      "99.90% pure-Kotoba .text",
      "28/28 mutants trapped on gad@gad KVM",
      "no-NIC exit=87",
      "Dual-ISA O1 3/3",
      "static-ratchets 7/7",
      "bafyreibkoosyksx6o6oe4s6rf5ppai5cdhsth2t3wa22ujzw5cikiwr7oi",
      "kotoba#1509 (4020c24e4d077046488ac9f24b8ba2e18812d33d",
      "52 -> 73/155 distinct reproduced objects",
      "44 .edn + 29 standalone across 31 symbols, 1,080 vectors, 1,460 steps, 830 memory assertions",
      "9/9 gad tests, 7/7 static ratchets, 14/14 PR + 9/9 merge_group green",
      "missingExternalFixture cleared 2 -> 0",
      "make_qwen35_header_fixture.py",
      "qwen35-matvec.o proven byte-identical (delta 0, 216,584 B) at fuel 16777216 under Amu 7f96480c",
      "aiueos#406 stays OPEN honestly (3 compiler-blocked, 4 byte-drift, 3 non-standalone, 82 unwired reproduced objects)",
      "Handan ontologyFresh=true, replan=false, fresh=true restored on gad@gad (CRT v139 / trees v113",
      "kotoba#1511 (e6988007dac601d96957b06cdbb303137ca594d1",
      "os-zygote-art-apk live .bss-backed pure-Kotoba engine on stage bit 20",
      "62 checks, total checks=576",
      "ELF 1,116,040 B SHA-256 337d9a7783c78eace9db26dd6d0e212b5d0d565469593204dfeeb72be35d6d33",
      "bss_end=0x233000 with 1,844.00 KiB headroom below 0x400000",
      "99.91% pure-Kotoba .text",
      "30/30 mutants trapped on gad@gad KVM",
      "no-NIC exit=87",
      "Dual-ISA O1 3/3",
      "9/9 merge_group green",
      "bafyreibthyjfdqiqxsplogg5bavu7iuh66a23ncmp6bt6w43syk2hwrvea",
      "x86_64-only under Amu 7f96480c due to aarch64 E7102 detail 1",
      "kotoba#1512 (19a58d3b7e11f1efdc960d4c523025cb5a6aeacf",
      "os-treble-hal live .bss-backed pure-Kotoba engine on stage bit 21",
      "65 checks, total checks=641",
      "ELF 1,178,128 B SHA-256 1ec8d6472c28b1d0ae6d7aa4cafa31b88025aa1af32a9982f081eb86dec1706d",
      "bss_end=0x244000 with 1,776.00 KiB headroom below 0x400000",
      "32/32 mutants trapped on gad@gad KVM",
      "bafyreidmw2zillf4ulxwokcheaebsvensq7nnskioa5bdoqadtwzv7wu2y",
      "kotoba#1510 (047bf8e9c45c848b1a8a6d25ff1ad57083c77531",
      "aiueos#406 batch 5 expanded native x86_64 verifier 73 -> 127 total .o objects",
      "126 distinct reproduced: 44 .edn + 82 standalone / 104 symbols + provenance-pinned qwen35-matvec.o at fuel 16777216",
      "1,310 vectors (+230), 1,724 steps (+264), 906 memory assertions (+76)",
      "qwen35-matvec-v1.edn moved NOT_REPRODUCED_BYTE_DRIFT 4 -> 3 to PROVENANCE_PINNED_FUEL_FOLLOWUP",
      "37 vectors, 71 steps, 34 bit-exact f32 row assertions, all 11 refusal codes -1..-11 + 0",
      "aiueos#406 stays OPEN honestly (~29 remaining unwired reproduced objects, 3 byte-drift, 3 compiler-blocked, 3 non-standalone",
      "kotoba#1513 (ff2129e892b2d35fccf320159598e2a1fa46cc6a",
      "os-system-server live .bss-backed pure-Kotoba engine on stage id ssl bit 22",
      "62 checks, total checks=703",
      "ELF 1,236,120 B SHA-256 7c96dede9973ec8deac43f81e6ccb637125504cf7294660084168eb9047c6269",
      "bss_end=0x254000 with 1,712.00 KiB headroom below 0x400000",
      "34/34 mutants trapped on gad@gad KVM incl. sys-pms-dangerous-bypass and sys-wms-tapjack-bypass",
      "bafyreigtyf7tpg4jd4y4wvdx2zpvwr3ikjk4ngyo2adyl7af5dr6itleru",
      "kotoba#1514 (c03f463fc6ab249421aede6c00313b1a9331753e",
      "wired final 23 Ring-3 reproduced kernel objects (7 TLS 1.3, 7 parser/crypto, 9 sys/CPU, zero-mock sha256_region bridge) + 6 Ring-0-only accounted fail-closed entries",
      "all 155/155 reproduced x86_64 ELF64 objects accounted with ZERO unwired objects (otherReproducedObjectsNotYetWired: 0)",
      "150 live objects executed natively on gad@gad",
      "1,407 vectors, 1,821 steps, 932 memory assertions, 12/12 tests, 7/7 static ratchets, 14/14 PR + 9/9 merge_group green",
      "aiueos#406 stays OPEN honestly for external blockers (3 compiler-blocked contracts, 1 qwen35-matvec fuel pin followup, 3 byte-drift tokenizer objects [2 MiB limit], 3 non-standalone contracts",
      "kotoba#1515 (5fc548c0678afbadbaef831e519f8b19431ee6c2",
      "os-webview live .bss-backed pure-Kotoba policy/sandbox/origin/Green-Cross egress/SSRF/IPC layer on stage id wvw bit 23",
      "70 checks, total checks=773",
      "ELF 1,302,296 B SHA-256 070b7f60f6c76bdb90d3c8e9074b581ff59213d0baa568a95759e64148b63b22",
      "bss_end=0x266000 with 1,640.00 KiB headroom below 0x400000",
      "36/36 mutants trapped on gad@gad KVM incl. wvw-egress-default-bypass and wvw-ssrf-private-bypass",
      "bafyreihe2nuccyerq6ivn6ptz2y2rx6b3xhlixkgqbnmngimy27uymidsm",
      "not Chromium/Blink/V8, explicitly distinct from Awai OS RC147 WebView 157.0.8103.78 and stock AOSP WebView 149",
      "kotoba#1516 (6410575f6c21cef0696e12fa00dc06338aa28b3f",
      "os-awai-apps live .bss-backed pure-Kotoba M3 Awai/Meiji app admission, Gate K11 catalog, PQ-hybrid signature, Grant isolation, Home pinning & ConfirmationPolicy router on stage id awa bit 24",
      "69 checks, total checks=842",
      "ELF 1,364,368 B SHA-256 465d692eef489734368d07d3d11e5a95f5ac46976112295440cf7942426e8b4c",
      "bss_end=0x277000 with 1,572.00 KiB headroom below 0x400000",
      "38/38 mutants trapped on gad@gad KVM incl. awa-pq-sig-bypass and awa-grant-isolation-bypass",
      "bafyreib4snblgogsvhnh24c2lovph7nzpha7z7q6wrpdc43rpe3e4phc3m",
      "explicitly distinct from missing RC147 Android APKs caught by Gate K11",
      "kotoba#1517 (5a25dca150afb361ad2740e124a2c7e3de791b50",
      "final unblocked rank 29 M3 stage os-ext-native-libs live .bss-backed pure-Kotoba engine on stage id enl bit 25",
      "requiredMask=67108863, 65 checks, total checks=907, objects=17, exports=133",
      "ELF 1,422,344 B SHA-256 30e1beb26edb87707bdbc9d6cd8d25c1411d8c13e338b7c679b8772d7243f7f8",
      "bss_end=0x287000 with 1,508.00 KiB headroom below 0x400000",
      "40/40 mutants trapped on gad@gad KVM incl. enl-hardening-bypass and enl-seccomp-escape-bypass",
      "bafyreiffqselfoqvq6svz2n42pdy4mjwxos7btlrfb3bah4bactt345e6q",
      "explicitly distinct from loading real third-party C/C++/Rust .so binaries",
      "kotoba#1518 (358e5d6c45121e5314f6a4c663c1ebde1013f32a", "bumped kotoba pinned amu 7f96480c -> 82ca08ccff611789fca24fcb090d844c1f3ff35d (AMU_PINNED_OK files=41", "promoted qwen35-matvec.o (fuel=16777216, 216,584 B", "native-reproduction.json (155/8 -> 156/7), clearing PROVENANCE_PINNED_FUEL_FOLLOWUP 1 -> 0 (totalReproducedObjectsVerified=150, ring0PrivilegedCount=6, otherReproducedObjectsNotYetWired=0)", "gad@gad KVM M3 byte-identical ELF (1,422,344 B", "x86_64 contract vectors 13/13 PASS", "honest remaining limits under 82ca08cc: cid-v1-admit/value_runtime_cas_verify E2004, value_handle_arena E2101, sha256 E2108, aarch64 E7102 detail 1 on live .bss engines, 3 byte-drift tokenizer files [2 MiB limit]",
      "amu#2070 (f434f144df794e96bf3f3115137e9e560a394c74", "resolving E7102 detail 1 across 13/13 M3 live .bss engines", "amu#2072 (2d0978c2e6fb4fa7a0b649defef31cf0d5dcbcac", "MM-NODE-CAP 917504->933888 (digest ec4980d6b0e973d67f3d6517605f1bd026ff44bd7e8efec8ab60f9a2ddd00837", "e3bc4819460ddcbf14a17d597ec4d24964212f8ad48418d6abc6eab75803111d", "sum12 ms=76/mr=100", "mldsa_verify LOCK(4) & mldsa_sample LOCK(2) PASS dual-ISA", "value_handle_arena cleared E2101 -> ADR 0373 E7106 detail 7", "cid-v1-admit & value_runtime_* cleared E2004", "o1_pmm_vmm_live kernel-fence-full on aarch64",
      "kotoba#1527 (1c3d646b495ef5470ff20f8f04c8ee4ecd33bcd7", "bumped kotoba pinned amu 82ca08cc -> 2d0978c2e6fb4fa7a0b649defef31cf0d5dcbcac (AMU_PINNED_OK files=41, amu#2070 + #2072)", "17/17 M3_MODULES, 15/18 DRIVER_SOURCES, 13/14 live .bss engines, 32/35 linked sources", "o1_pmm_vmm_live (E2101 kernel-fence-full), o1_e1000e_driver (E2101 kernel-out-u32), o1_kernel_codegen (E7101 detail 16)", "ML-DSA-65 locked multi-mod --artifact object: 3/3 dual-ISA PASS", "reproduced=156/7", "cid-v1-admit & value_runtime_{cas_verify,provider_transport,dispatch,entry} cleared E2004 -> aiueos/sha256.kotoba:192 E2101 kernel-load-u8-64k",
      "kotoba#1529 (d6bd3efdc4d0afedd53c6a1556259175913bd0c1, 2027-01-01T22:45:31Z, KOTOBA-1048, uncounted, zero score change)", "12-module pure-Kotoba PE32+ UEFI loader hardening (acpi, gop, boot_info, update_gate KOTOBA-1129 zero embedded keys, model_slots)", "fail-closed pre-read klen<=114688 guard & live ESP header SHA-256 esphdr check", "BOOTX64.EFI 223,232 B sha256=f2dda14924c813c2f43a588d89f0ea4e50e2f11557ed2e9491578ac51fac3a2d", "OVMF 2024.02 KVM 2/2 pass", "7/7 mutants killed", "PASS_SOURCE_PIN_AUDIT 1,902 paths",
      "kotoba#1530 (fc2153c0f68348979d83d1581d20fe79fdadcdf0, 2027-01-01T22:47:30Z", "value_handle_arena (5-param ABI kept, kernel-subregion 0..4096 after lock, E7106 detail 7 cleared, 16,572 B/10,922 B, LIVE_VHA_OK 12/12)", "digest_equal (paired extents, E7106 detail 20 cleared, 3,045 B/2,084 B, LIVE_DE_OK 4/4)", "sha512 (dropped unused main, 8-export cap, kernel-subregion, E7106 detail 31 cleared, 32,102 B/23,826 B, LIVE_SHA512_OK 3/3)", "sha512_stream + 4 callers (explicit 4096/64 extents, E7106 detail 1407 cleared, 45,041 B/33,648 B, LIVE_SHA512_STREAM_OK 4/4)", "kotoba#1531 (dee09c399a4332c59f460ceb2f7d02b61fab75df, 2027-01-01T23:26:41Z", "ADR 0384 sha256_llm split", "sha256 (6 paired params, cleared E2108 >8 params & E2101 kernel-load-u8-64k, 29,083 B/23,150 B, LIVE_SHA256_OK 4/4)", "cid-v1-admit & aiueos/cid_v1_admit (byte-identical, kernel-subregion + scratch-length 6th param <416 -> reason 7, cleared E2101 sha256:192, 34,366 B/26,908 B, LIVE_CID_V1_ADMIT_OK 13/13 reasons 0..8)", "value_runtime_cas_verify (8 paired params <=8 cap, cleared E2101 sha256:192, 34,247 B/26,472 B, LIVE_CAS_VERIFY_OK 8/8; updated provider_transport + 37 native/*-entry.kotoba 5-param wrappers)", "aiueos#148 dual-ISA matrix: 4/10 dual-ISA PASS", "6/10 image-tier only", "ed25519_verify remains E7106 detail 9 in imported gf25519:ld via legacy un-lengthed ed25519.kotoba (118 call sites)", "ML-DSA-65 3/3 dual-ISA PASS",
      "kotoba#1533 MERGED d11688b04e27e69b7c60c0c06438c560817187a5", "VIRTIO_BLK_TEST.ELF (68,160 B, sha256 77be9aa5d1a602a96e71062f20adf362d9446feed730ebc870ce1a10fcc809e1", "7/7 mutants killed", "kotoba#1534 MERGED b84ace4c1d5b256dadc45b339d9567c2bd26e2db", "BOOTX64.EFI (237,568 B, sha256 d82326c24d0cef673fe2514e809ca2a1dd5abb0e57455f837c8665ee2fdfa6e5", "8/8 fail-closed negative controls", "12/12 mutants killed", "kotoba#1535 MERGED e969b503099878fc17bd31fa392522453333b906", "resolved E7106 detail 9 in gf25519 / ed25519 / ed25519_verify + 10 callers", "gf25519 23555/16781 B live 9/9", "ed25519_verify 141473/107695 B live 18/18 (ee-scalar mutant caught)", "ed_api_probe 129223/97647 B live 23/23", "XO-MAX-DSYMS 16 (E7102 detail 0)", "aiueos#406#issuecomment-8301577891", "duplicate #1536 closed as superseded", "PASS_SOURCE_PIN_AUDIT 1934 unique paths", "6/10 value_runtime_* image-tier", "aiueos/sha256_llm.kotoba", "qwen35-{vocab-index-build,tokenize,detokenize}.o", "legacy *.o ABI retention [sha256.o, digest-equal.o, cid-v1-admit.o, value-runtime-cas-verify.o]",
      "amu#2078 MERGED 4ca9a625ac38b53ef312ce60d9d8c11c724257a6", "DRIVER_SOURCES dual-ISA 15/18 -> 17/18 PASS", "o1_e1000e_driver honestly fail-closed E2101 kernel-out-u32", "kotoba#1538 MERGED b9402a5cbd9246418da2df1cabc42c15eb22eb48", "AIUEOS_UPDATE_REFUSED_no_key", "AIUEOS_ALLOW_TEST_UPDATE_KEY=1", "check-uefi-rollback-qemu.py TCG pass", "kotoba#1539 MERGED e12671e9a335ec37ab872a0e1fc585da2e8055b5", "942585354a72cd85511db05146952a97fc59d4e452d187553bc9f374b951bbfd", "contract vectors 13/13 (150+6, 1407/1821/932)", "repro 156/7", "PASS_SOURCE_PIN_AUDIT 1943+26", "aiueos#563 MERGED 7916546869829a4c18d692363029e3ed6454d2a7", "WIDENED_DEFAULT_SSH_HOST=gad@gad", "resolveK11RemoteNodeBin(sshHost) -> ~/.local/bin/node v22.23.3 x64", "169/169 tests", "K4 8/0/0, K5-K9 33/0/5, K11 8/4/0 honest fail, AIUEOS subject 2/0/58", "3 Extreme SSD Meiji APKs targetSdk 37 x86_64/universal apksigner PASS", "lineage_cf_phone_x86_64-userdebug 1797949180 missing on gad@gad and awai-fs macOS ARM64 only",
      "kotoba#1542 MERGED d87e81aa0c53c6fd9e97fcc3d759a555a94523bb", "liveacpi 1 0 0 6 1", "0xffffffff -> dver=1", "sha256=0f162d879464cf08bfc4b16219a9da1a39d976f7f8827d7790d8916ff5a70638", "rip=0x000000000010104b rax=0x414955454f534f4b rdi=0x000000000dfbfa00", "16/16 mutants killed", "uniquePaths=1944", "kotoba#1548 MERGED b815e78f9d63671566be345dd8b8801d4b1cfca1", "require-initrd=1", "pinned amu 4ca9a625ac38", "sha256=e956d82daaf4cd40f4e02d67c822033c3c079eed453691d1cd4a78b0ed2d8d29", "sha256=d6b734cd2581e7fccc799deeca2267ab031370be8355002f02527277935eaf28", "initrd=0xd7dc000/4194304", "13/13 live neg controls", "7/7 Slice 3 mutants killed live", "uniquePaths=1945", "os-uefi-pe32-boot stays open",
      "kotoba#1540 MERGED 7556dba0ac6870c2388041c7607ff7be489e7e76", "o1_virtio_blk_op", "61b59f28b6db439d161a1fbf95319a9cfbb2f26212ead6742c276597b14f9c11", "skip-flush-feature-check survived honestly", "kotoba#1541 MERGED 3bc952665510bb9c7c6be9aa30cd060a212039b7", "715/715 live differential parity", "kotoba#1543 MERGED a08408ecc4f1149e6ca0f93fff9f99733c559270", "ed25519_api facade 132,638 B / 100,331 B", "LIVE_RING3_SUMMARY pass=63 fail=0", "kotoba#1544 MERGED e67d58738fa6f4013fcab507fba467ae0d4dbcad", "block_io.kotoba", "BOOTX64.EFI 308,224 B", "PASS_SOURCE_PIN_AUDIT (1954 uniquePaths)", "kotoba#1545 MERGED 4df20f7c6d2fd8af98b1f2279160eaa63e92c857", "DIFF_PARITY_OK checks=1055 fails=0", "kotoba#1546 MERGED b1e77001ab7a31c4a4e77fc182c2a7c38554a853", "52:54:00:12:34:56", "52:55:0a:00:02:02", "PASS_SOURCE_PIN_AUDIT (1947 uniquePaths)", "os-virtio-e1000e stays in-progress",
      "kotoba#1549 MERGED 605ded0eab01c277927cd30655596e18a401f06e", "BOOTX64.EFI 346,624 B sha256=d9d5245ca4f43516c2eb288206a378840ac3991f72d944c28fa2201c9d0fed29", "KERNEL.ELF 2,203,648 B 6-PHDR", "eeafce4caecd83eae66bd01e3aab85fd1268e65fa00551569c59ac4e4a125b9c", "bssZero=true", "highBssZero=true", "18/18 live neg controls", "10/10 mutants killed (M20-M29", "uniquePaths=1956", "EFI_NOT_FOUND (14", "os-uefi-pe32-boot stays open",
      "kotoba#1550 MERGED 71b3e824ceb15a6c0f4e1cb76111cddf0210a96e", "avb2_ab.kotoba (499 L)", "6b36303d25c696637bff9918a468ed11c1a30bf151ed20b2f4abf0b9eadf172b", "10/10 live neg controls", "8/8 live mutants killed (M30-M37)", "uniquePaths=1957", "os-avb2-ab-kvm stays in-progress", "amu#2080 (e6aa4c7d7845e05dc93901a720fd221113da47de",
      "kotoba#1551 MERGED 4266929b412327d702ffe8872b030b6862d460f4", "o1_fat32_fs.kotoba", "FAT1==FAT2 across all 567 sectors", "os-vfs-proc-sys-dev stays in-progress", "kotoba#1552 MERGED 80bbbf4c951c6192589cd04b91364ab20b454f9c", "KERNEL_VGPU.ELF 92,784 B", "f8ddcebdc4ef261fb957ed48b51f09151c6a158503e42e4970c9102bee706b9f", "os-virtio-e1000e stays in-progress", "kotoba#1553 MERGED bd9301e2b51cf66283d97cd49ce6faa840145a4b", "o1_elf_dyn_linker.kotoba", "base 0xC0000000", "os-bionic-linker stays open", "kotoba#1554 MERGED 0c2eb64d602052b9603b7acad99a574bc23af89b", "o1_netstack_tcpip.kotoba", "UDP_PROBE=DROP", "os-init-netstack stays open", "kotoba#1555 MERGED 573bbed82750c1a9ff8d963fec64516b0e3add7b", "o1_binder_grant_engine.kotoba", "65/65", "os-binder-ashmem stays in-progress", "kotoba#1556 MERGED efe6d1f22ccdc437a90899175661b525d45b2bfd", "o1_dex_vm_apk.kotoba", "APK Sig Block 42", "dalvikvm64 absent on gad@gad", "os-zygote-art-apk stays open",
    ]) {
      assert.ok(aiueosRaw.evidenceBasis.includes(needle), `aiueosRaw.evidenceBasis missing ${needle}`);
    }
    assert.deepEqual(osReport.targetScore.zeroDimensions, ["hardwareGateScore"]);
    assert.equal(osReport.targetScore.engineeringReadiness, 63.94);
    assert.equal(osReport.targetScore.engineeringReadinessArithmetic, 73.14);
    assert.equal(osReport.targetScore.engineeringRank, 8);
    assert.equal(osReport.targetScore.fullWorldClassMaturity, 34.27);
    assert.equal(osReport.targetScore.fullWorldClassMaturityArithmetic, 59.31);
    assert.equal(osReport.targetScore.fullMaturityRank, 9);
    assert.equal(osReport.targetScore.maturityLevel, "L2");
    assert.equal(osReport.targetScore.trl, "TRL 4");
    assert.equal(osReport.dijkstraEngineering.reachedTarget, false);
    assert.equal(osReport.dijkstraEngineering.endScore, 68.12);
    assert.equal(osReport.dijkstraEngineering.totalEffort, 16);
    assert.equal(osReport.dijkstraEngineering.includesOwnerGates, false);
    assert.equal(osReport.dijkstraEngineering.blockedByKotoba296Cap, true);
    assert.deepEqual(osReport.dijkstraEngineering.stepIds, ["os-o1-cfree-kernel-smp-abi"]);
    assert.equal(osReport.dijkstraFullMaturity.reachedTarget, true);
    assert.equal(osReport.dijkstraFullMaturity.endScore, 96.27);
    assert.equal(osReport.dijkstraFullMaturity.totalEffort, 156);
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
    assert.equal(consistency.surfaceStatusAsOf, "2026-12-25");
    assert.equal(consistency.surfaceMatrixAsOfSynced, true);
    assert.equal(consistency.nativeStdlibSuitesRegistered.length, 13);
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
    assert.ok(
      consistency.nativeStdlibSuitesRegistered.includes(
        "native/test/kotoba/lang/stdlib_dns_tls_envelope_test.kotoba",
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
      "tools/kotoba-d6-slo-kit.mts",
    ]);
    assert.equal(consistency.allToolingScriptsPresent, true);
    assert.equal(consistency.nativeAmuRevision, "3f4ab7b177b29e2c398c94c0134863c77496f8b5");
    assert.deepEqual(consistency.frontendHeadsMeasuredOnPinnedAmu, [":declaration-metadata", ":element-type-polymorphism"]);
    assert.equal(consistency.oacLayerWeightSumBp, 1000);
    assert.equal(consistency.oacSurfaceWeightSumBp, 1000);
    assert.ok(
      consistency.oacStrictCompatBp >= 85 &&
        consistency.oacStrictCompatBp <= consistency.oacFoundationQemuBp,
      `expected 85 <= oacStrictCompatBp <= oacFoundationQemuBp, got ${consistency.oacStrictCompatBp}`,
    );
    assert.ok(
      consistency.oacFoundationQemuBp >= 565 && consistency.oacFoundationQemuBp <= 1000,
      `expected 565 <= oacFoundationQemuBp <= 1000, got ${consistency.oacFoundationQemuBp}`,
    );
    assert.equal(consistency.oacReferenceMachineConfirmedDate, "2026-12-15");
    assert.equal(consistency.oacReferenceMachinePhysicalP5Verified, false);
    assert.equal(consistency.oacRuntimeFallbackAllowed, false);
    assert.equal(consistency.maturityMdHasLspSetupLink, true);
    assert.equal(consistency.maturityMdHasX86LinuxEvidence, true);
    assert.equal(consistency.maturityMdD6HonestlyPending, true);

    const fullReport = computeStackMaturityReport(repoRoot);
    assert.equal(fullReport.asOf, "2026-12-18");
    assert.equal(fullReport.domains.length, 3);
    assert.equal(fullReport.repoConsistency.ok, true);
  });

  it("keeps native aiueos_aosp_gap.kotoba 1:1 with lang/aiueos-aosp-compat-ontology.kotoba (zero drift)", () => {
    const oacSrc = readFileSync(join(repoRoot, "lang/aiueos-aosp-compat-ontology.kotoba"), "utf8");
    const oacTop = sformNodeToJs(parsePureSForms(oacSrc)[0]!) as unknown[];
    const layers: Array<{ id: string; code: string }> = [];
    const surfaces: Array<{ id: string; props: Record<string, unknown> }> = [];
    for (const f of oacTop) {
      if (!Array.isArray(f) || f[0] !== "instance") continue;
      const props = Object.fromEntries((f.slice(3) as unknown[][]).map((c) => [String(c[0]), c[1]]));
      if (f[1] === ":aiueos/SubsystemLayer") {
        layers.push({ id: String(f[2]), code: String(props[":layer-code"]) });
      } else if (f[1] === ":aiueos/CompatSurface") {
        surfaces.push({ id: String(f[2]), props });
      }
    }
    const layerIdx = new Map(
      [...layers].sort((a, b) => a.code.localeCompare(b.code)).map((l, i) => [l.id, i]),
    );
    const sidIdx = new Map(surfaces.map((s, i) => [s.id, i]));
    const milestoneNum: Record<string, number> = { ":m1": 1, ":m2": 2, ":m3": 3, ":m4": 4, ":m5": 5 };
    const expected = surfaces.map(({ props: p }) => [
      layerIdx.get(String(p[":layer-ref"])),
      p[":surface-weight-bp"],
      p[":strict-compat-bp"],
      p[":foundation-qemu-bp"],
      p[":otehon-project-count"],
      p[":gap-kind"],
      p[":selfhost-c-free"],
      p[":isa-x86-64-state"],
      p[":isa-aarch64-state"],
      p[":effort-cost"],
      p[":risk-weight"],
      milestoneNum[String(p[":milestone"])],
      ((p[":depends-on"] as unknown[]) ?? []).map((dep) => sidIdx.get(String(dep))),
    ]);

    const nativeSrc = readFileSync(join(repoRoot, "native/src/kotoba/lang/aiueos_aosp_gap.kotoba"), "utf8");
    const matchA = /\(defn- canonical-surfaces-a \[\] :document\s+\(document-edn-read\s+"([\s\S]*?)"\)\)/.exec(nativeSrc);
    const matchB = /\(defn- canonical-surfaces-b \[\] :document\s+\(document-edn-read\s+"([\s\S]*?)"\)\)/.exec(nativeSrc);
    assert.ok(matchA && matchB, "expected canonical-surfaces-a and canonical-surfaces-b in aiueos_aosp_gap.kotoba");
    const actual = [
      ...(sformNodeToJs(parsePureSForms(matchA[1]!)[0]!) as unknown[][]),
      ...(sformNodeToJs(parsePureSForms(matchB[1]!)[0]!) as unknown[][]),
    ];

    assert.equal(actual.length, 36);
    assert.deepEqual(actual, expected);
    const sum = (idx: number) => actual.reduce((acc, row) => acc + Number(row[idx]), 0);
    assert.equal(sum(1), 1000);
    assert.equal(sum(2), 103);
    assert.equal(sum(3), 570);
    assert.equal(sum(1) - sum(2), 897);
    assert.equal(sum(4), 1264);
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
