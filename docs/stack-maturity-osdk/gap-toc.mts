// Gap ontology for the Kotoba / Amu / AIUEOS stack (KOTOBA-1045, Orca item 1172).
//
// It answers "what work is left, in what order, and how far does it get us without
// the owner" as data, not prose:
//
//   GapNode     one unit of remaining work: stack, score deltas, cost, repo and lock
//               files, prerequisites, state, and the owner gate if it has one.
//   TOC trees   CRT / EC / FRT / NBR / PRT / TT objects linked to GapNode ids.
//   Route       ADR-0012-style multi-path Dijkstra over the prerequisite DAG. Owner-
//               gated nodes, and every node that needs one transitively, are isolated:
//               they never appear on the agent route and their points are never
//               counted in the agent ceiling.
//
// Scores are never copied by hand. Current scores and rubrics come from
// maturity-data.mts and scoreVector (compute.mts); roadmap deltas come from the
// roadmap steps there; the AIUEOS deltas come from the CompatSurface instances in
// lang/aiueos-aosp-compat-ontology.kotoba by the headroom rule in osSurfaceDeltas.
// What is hand-authored here is structural: which surfaces form one lever, which
// repo and files a lever locks, lever states with their PR refs, and the owner-gate
// features. Each of those carries a ref.
//
// Nothing in this module grants authority or changes a score in maturity-data.mts.
// The route is a proposal (proposalOnly); KOTOBA-296 stays in force.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { scoreVector } from "./compute.mts";
import { ALL_DOMAINS } from "./maturity-data.mts";
import type { DomainDataset, RoadmapStep } from "./ontology.mts";
import { parsePureSForms, sformNodeToJs } from "../../tools/sonzai-sdk.mts";

export const GAP_TOC_SCHEMA = "kotoba.gap-toc/v1" as const;
export const GAP_TOC_AS_OF = "2026-12-29" as const;
export const GAP_TOC_SCOPE = "codex:KOTOBA-1045" as const;
export const GOAL_SCORE = 98;

export type StackId = "kotoba" | "amu" | "aiueos";
export const STACKS: readonly StackId[] = ["kotoba", "amu", "aiueos"];
const STACK_DOMAIN: Record<StackId, DomainDataset["domain"]> = { kotoba: "language", amu: "compiler", aiueos: "os" };

// ---------------------------------------------------------------- owner gates

/** Mirror of west-manifest docs/process-cycle/ontology/autonomous-org-policy.mts (origin/main e328d57). */
export type GateClass = "a" | "b" | "c";
export type GateFeatures = {
  physicalPresence: boolean;
  legalOrContract: boolean;
  realMoney: boolean;
  thirdPartyImpact: boolean;
};

/** Same rule as autonomous-org-policy.mts#classifyGate: physical wins, then legal/money/third party. */
export function classifyGate(f: GateFeatures): GateClass {
  for (const k of ["physicalPresence", "legalOrContract", "realMoney", "thirdPartyImpact"] as const) {
    if (typeof f[k] !== "boolean") throw Error(`gate feature ${k} must be an explicit boolean`);
  }
  if (f.physicalPresence) return "b";
  if (f.legalOrContract || f.realMoney || f.thirdPartyImpact) return "c";
  return "a";
}

/** routeGate results observed against GATE_INVENTORY digest 1495a6d5… (west-manifest 57f8fede, #403). */
export type GateRoute = "owner-one-step" | "fail-closed-unknown-gate" | "owner-gate-until-wave" | "owner-hold";

export interface OwnerGate {
  /** GATE_INVENTORY id, or a proposed id that routeGate does not know (fails closed). */
  readonly gateId: string;
  readonly features: GateFeatures;
  readonly route: GateRoute;
  readonly ownerOneStep: string;
  readonly ref: string;
}

const GATE = {
  a64Physical: {
    gateId: "hardware-power-and-cabling",
    features: { physicalPresence: true, legalOrContract: false, realMoney: false, thirdPartyImpact: false },
    route: "owner-one-step",
    ownerOneStep: "Power and cable an inventoried AArch64 board for a bare-metal boot of KERNEL_A64_O1.ELF; KOTOBA-296 stays requiresOwner until the receipt is admitted.",
    ref: "KOTOBA-296; autonomous-org-policy.mts GATE_INVENTORY#hardware-power-and-cabling; decision kotoba-1045-os-a64-evidence-class",
  },
  p5Physical: {
    gateId: "hardware-power-and-cabling",
    features: { physicalPresence: true, legalOrContract: false, realMoney: false, thirdPartyImpact: false },
    route: "owner-one-step",
    ownerOneStep: "Power and cable the prepared 7735HS for the P5 boot; KOTOBA-296 stays requiresOwner until the receipt is admitted.",
    ref: "KOTOBA-296 / KOTOBA-1036; autonomous-org-policy.mts GATE_INVENTORY#hardware-power-and-cabling",
  },
  externalHumans: {
    gateId: "contact-individual",
    features: { physicalPresence: false, legalOrContract: false, realMoney: false, thirdPartyImpact: true },
    route: "owner-one-step",
    ownerOneStep: "Approve sending the prepared recruitment message (D6 external users / external SLO adopters).",
    ref: "KOTOBA-154 recruitment rule; GATE_INVENTORY#contact-individual",
  },
  marketplaceCredential: {
    gateId: "credential-provisioning",
    features: { physicalPresence: true, legalOrContract: false, realMoney: false, thirdPartyImpact: false },
    route: "owner-one-step",
    ownerOneStep: "Approve the passkey / 2FA prompt that creates the IDE marketplace publisher token.",
    ref: "KOTOBA-988; GATE_INVENTORY#credential-provisioning",
  },
  portAllowlist: {
    gateId: "amu-adr0400-port-allowlist",
    features: { physicalPresence: false, legalOrContract: false, realMoney: false, thirdPartyImpact: false },
    route: "owner-hold",
    ownerOneStep: "Decide whether out-u8 COM1 (0x3f8..) and 0xf4 join the ADR 0400 literal port allowlist (today E7107).",
    ref: "amu ADR 0400 (owner decision JUN-600); GATE_INVENTORY#amu-adr0400-port-allowlist owner-hold, 'no change for now' (owner 2026-12-18)",
  },
  windowsLicence: {
    gateId: "external-contract-or-submission",
    features: { physicalPresence: false, legalOrContract: true, realMoney: false, thirdPartyImpact: true },
    route: "owner-one-step",
    ownerOneStep: "Sign the prepared Windows evaluation licence.",
    ref: "amu-s2 matrix: Windows PE32+ native run needs an evaluation licence (contract)",
  },
  publisherKeys: {
    gateId: "credential-provisioning",
    features: { physicalPresence: true, legalOrContract: false, realMoney: false, thirdPartyImpact: false },
    route: "owner-one-step",
    ownerOneStep: "Approve creating the prepared non-exportable registry publisher keys on 21mbp and registering their public fingerprints in KeyCustody (owner-gates-policy.mts REGISTERED_RELEASE_KEYS).",
    ref: "KOTOBA-989; GATE_INVENTORY#credential-provisioning; gap-toc decision kotoba-1045-lang-s3-publisher-keys",
  },
  iosSigning: {
    gateId: "credential-provisioning",
    features: { physicalPresence: true, legalOrContract: false, realMoney: false, thirdPartyImpact: false },
    route: "owner-one-step",
    ownerOneStep: "Approve the passkey / 2FA prompt that creates the iOS developer signing identity.",
    ref: "amu-s2 matrix: iOS native run needs a developer signing identity (credential)",
  },
  androidPhysical: {
    gateId: "hardware-power-and-cabling",
    features: { physicalPresence: true, legalOrContract: false, realMoney: false, thirdPartyImpact: false },
    route: "owner-one-step",
    ownerOneStep: "Attach an inventoried Comet Q or Lab LAN Android device (owner rule 16); the moto g05 on 21mbp USB is neither and stays untouched.",
    ref: "ADR 0410 L1 Android physical; owner-gates-policy.mts rule 16",
  },
} as const satisfies Record<string, OwnerGate>;

// ---------------------------------------------------------------- GapNode

export type GapState = "done" | "in-progress" | "blocked" | "open";

export interface GapNode {
  readonly id: string;
  readonly stack: StackId;
  readonly title: string;
  /** Dimension deltas on this stack's rubric, before caps. */
  readonly deltas: Readonly<Record<string, number>>;
  /** Compat-surface remaining strict bp this node closes (AIUEOS only). */
  readonly bp: number;
  /** Agent effort (same unit as RoadmapStep.effort and CompatSurface :effort-cost). */
  readonly effort: number;
  readonly repo: string;
  readonly lockFiles: readonly string[];
  readonly prerequisites: readonly string[];
  readonly state: GapState;
  readonly stateRef: string;
  /** Lane that holds the node now (dispatch id), if any. */
  readonly heldBy?: string;
  readonly ownerGate?: OwnerGate;
  readonly covers: readonly string[];
  readonly source: string;
}

export function requiresOwner(n: GapNode): boolean {
  return n.ownerGate !== undefined;
}

// ---------------------------------------------------------------- inputs

function domainFor(stack: StackId): DomainDataset {
  const d = ALL_DOMAINS.find((x) => x.domain === STACK_DOMAIN[stack]);
  if (!d) throw Error(`no domain for ${stack}`);
  return d;
}

export function currentScores(stack: StackId): Record<string, number> {
  const d = domainFor(stack);
  const s = d.subjects.find((x) => x.subjectId === d.targetSubjectId);
  if (!s) throw Error(`no target subject for ${stack}`);
  return { ...s.scores };
}

function roadmapStep(stack: StackId, stepId: string): RoadmapStep {
  const st = domainFor(stack).roadmapSteps.find((x) => x.stepId === stepId);
  if (!st) throw Error(`roadmap step ${stepId} missing from maturity-data.mts`);
  return st;
}

function stepDeltas(st: RoadmapStep, scale = 1): Record<string, number> {
  const out: Record<string, number> = { [st.dimensionId]: st.scoreDelta * scale };
  for (const [k, v] of Object.entries(st.additionalDeltas ?? {})) out[k] = (out[k] ?? 0) + v * scale;
  return out;
}

export interface CompatSurface {
  readonly id: string;
  readonly layer: string;
  readonly weightBp: number;
  readonly strictBp: number;
  readonly effort: number;
  readonly dependsOn: readonly string[];
  readonly qualificationState: string;
}

export function readCompatSurfaces(repoRoot: string): CompatSurface[] {
  const src = readFileSync(join(repoRoot, "lang/aiueos-aosp-compat-ontology.kotoba"), "utf8");
  const top = sformNodeToJs(parsePureSForms(src)[0]!) as unknown[];
  const out: CompatSurface[] = [];
  for (const f of top) {
    if (!Array.isArray(f) || f[0] !== "instance" || f[1] !== ":aiueos/CompatSurface") continue;
    const p = Object.fromEntries((f.slice(3) as unknown[][]).map((c) => [c[0], c[1]])) as Record<string, unknown>;
    const strip = (s: unknown) => String(s).replace(/^:surface\//, "");
    out.push({
      id: strip(f[2]),
      layer: String(p[":layer-ref"]).replace(/^:layer\//, ""),
      weightBp: Number(p[":surface-weight-bp"]),
      strictBp: Number(p[":strict-compat-bp"]),
      effort: Number(p[":effort-cost"]),
      dependsOn: ((p[":depends-on"] as unknown[]) ?? []).map(strip),
      qualificationState: String(p[":qualification-state"]).replace(/^:/, ""),
    });
  }
  return out.sort((a, b) => a.id.localeCompare(b.id));
}

/**
 * Which OS rubric dimension a compat surface moves. L0 kernel codegen and L2 memory
 * feed kernel isolation; the L2 scheduler, L3 and the L4 IPC surfaces feed the
 * scheduler/IPC/syscall ABI; L1 and the L4 security surfaces feed verified boot; the
 * L2 driver surfaces and the vendor BSP feed hardware drivers; L5 HALs through L9 apps
 * (and the user-space dynamic-ELF surface) feed runtime compatibility; CTS/VTS feeds the
 * oracle dimension.
 */
export function surfaceDimension(id: string): string {
  if (id === "l0-amu-dynamic-elf-pic") return "runtimeAppCompat";
  if (id.startsWith("l0-") || id === "l2-pmm-vmm-wx-paging") return "kernelMemoryIsolation";
  if (id === "l2-storage-net-block-drivers" || id === "l2-gpu-input-audio-drivers" || id === "l5-vendor-bsp-qcom-moto") return "hardwareDrivers";
  if (id === "l2-preemptive-sched-smp-irq" || id.startsWith("l3-") || id === "l4-binder-ipc-driver" || id === "l4-ashmem-dmabuf-shared-mem") return "schedIpcSyscallAbi";
  if (id.startsWith("l1-") || id === "l4-selinux-grant-bridge" || id === "l4-keystore-keymint-trusty") return "securityVerifiedBoot";
  if (id === "l9-cts-vts-android-vm-oracle") return "oracleVerificationCi";
  return "runtimeAppCompat";
}

/**
 * Headroom rule: a dimension's headroom (100 - current score) is shared among the
 * surfaces mapped to it in proportion to each surface's remaining strict bp
 * (weight - strict). Closing every surface of a dimension takes it to 100 at most;
 * the KOTOBA-296 cap is applied later, when deltas are applied.
 */
export function osSurfaceDeltas(surfaces: readonly CompatSurface[]): Map<string, { dimension: string; delta: number; remainingBp: number }> {
  const scores = currentScores("aiueos");
  const byDim = new Map<string, number>();
  for (const s of surfaces) byDim.set(surfaceDimension(s.id), (byDim.get(surfaceDimension(s.id)) ?? 0) + (s.weightBp - s.strictBp));
  const out = new Map<string, { dimension: string; delta: number; remainingBp: number }>();
  for (const s of surfaces) {
    const dim = surfaceDimension(s.id);
    const rem = s.weightBp - s.strictBp;
    const total = byDim.get(dim)!;
    out.set(s.id, { dimension: dim, remainingBp: rem, delta: total > 0 ? ((100 - scores[dim]!) * rem) / total : 0 });
  }
  return out;
}

// ---------------------------------------------------------------- lever table (structure only)

const KOTOBA = "kotoba-lang/kotoba";
const AMU = "kotoba-lang/amu";
const LANG = "kotoba-lang/kotoba-lang";
const OS_LOCK = "lib/kotoba.aiueos/local-changes.json";
const OS_LANE = "dispatch:ctx_e91a5597ff43";

interface OsLeverSpec {
  id: string;
  title: string;
  surfaces: string[];
  lockFiles: string[];
  state: GapState;
  stateRef: string;
  heldBy?: string;
  extraPrereqs?: string[];
  ownerGate?: OwnerGate;
  covers?: string[];
  /**
   * Surfaces whose remaining bp is a bare-metal boot part: the remaining bp go to the named owner-gated node
   * (class b, KOTOBA-296), not to this lever, so a done lever never carries points only a physical device can earn.
   */
  physicalParts?: Readonly<Record<string, string>>;
}

/** AIUEOS levers: groups of compat surfaces that land as one change in one repo. */
const OS_LEVERS: readonly OsLeverSpec[] = [
  { id: "os-x86-kernel-codegen", title: "Amu x86_64 kernel codegen surface on the AIUEOS route", surfaces: ["l0-amu-x86-64-kernel-codegen"], lockFiles: [OS_LOCK], state: "done", stateRef: "kotoba#1440 merged 1e229ac2: native/o1_kernel_codegen.kotoba (:string literals through private functions with string-length, :f64 arithmetic, the explicit :f64 export o1_tsc_ns) runs in KERNEL_M3_7735HS.ELF as kernel codegen stage bit 10, and the harness calls o1_tsc_ns as an :f64 extern-* (amu ADR 0424) with no m3_entry.S change; gad KVM + QEMU TCG exit 85 checks=163, 11/11 mutants, two negative controls exit 87; needs amu 9d1d20f7 or later. The 122 / 122 tie kotoba-1045-os-kernel-f64-call-site was decided by the owner as B (amu-f64-extern-first, item 1172, 2026-12-19; computeOwnerTies). Prerequisites: amu#1970 c8da87e3 (ADR 0421) and amu#1973 9d1d20f7 (ADR 0424); constraint amu-xg-scalar-and-legacy-provenance no longer blocks this surface; CI object reproduction ratchet kotoba#1467 merged dcee7880daaae499744d8e57c0e0fb77abdb8159 (2026-12-24, aiueos#149: native-reproduction.json + check-kernel-objects-reproduce.py in native-shared.yml, 134/161 objects byte-identical with pinned Amu ce982703 and 27 recorded exceptions, 151/161 on Amu 07231151a, 6/6 tamper refusals, AIUEOS_KERNEL_OBJECTS_REPRODUCE_OK; provenance check only, no score change); aiueos#559 (30006f06d, 2026-12-29) re-audit confirms aiueos#148 (0/10 value-* reproduced, E2004), aiueos#320 (tcb-inventory.edn 2026-08-29: 5 match / 19 mismatch / 0 missing across 24 files) and aiueos#406 (native contract vector execution missing) remain live in kotoba main a6116ec6b; 2026-12-31 follow-up (uncounted, zero score change): kotoba#1501 MERGED 1fa693ba7fc06220f4910c9a5d8fe85ceee6dfc4 (2026-12-31T19:16:54Z, aiueos#320 CLOSED: 19 TCB diffs reviewed, digests updated, native CI verifier added); kotoba#1503 MERGED 8b86452e0e46abd9cb3442eddcbbe16b2f42b071 (2026-12-31T19:34:35Z, aiueos#406 progress, kept OPEN honestly: native x86_64 contract vector verifier scripts/ci/check-aiueos-contract-vectors.mts + aiueos-contract-vectors.yml executes 7 reproduced kernel objects [100 vectors, 129 steps, 65 memory assertions, 0 errors]; 3 blockedByCompiler [cid-v1-admit E2004, value-runtime-cas-verify E2004, value-handle-arena E2101], 3 non-standalone, 148/155 remaining unwired); aiueos#148 re-measured on Amu 7f96480c: 2/10 compile (incl. value-handle-plan.kotoba), 6/10 E2004, 2/10 E2101 (kept OPEN honestly); kotoba#1505 MERGED f4de01296d05cc2586d80e0ea3edb76aab34fd0a (2026-12-31T20:26:53Z, uncounted, zero score change): aiueos#406 native x86_64 contract vector verifier expanded 7 -> 31 standalone reproduced kernel objects (577 vectors, 698 steps, 290 memory assertions, 7/7 tests with 6 negative controls on gad in 1.61s, 9/9 merge_group green); caught 3 real ADR-0250..0268 browser contract-vs-object drifts (browser-reduce-v1, browser-frame2-v1, browser-ime-v2) without weakening checks; blocked by compiler (3): cid-v1-admit E2004, value_runtime_cas_verify E2004, value_handle_arena E2101 (aiueos#406 kept OPEN honestly); kotoba#1507 MERGED 214694fe0ba6359c9b16480a67273f38037f674c (2026-12-31T21:18:00Z, uncounted, zero score change): resolved all 3 ADR-0250..0270 browser contract drifts (zero assertion weakening), expanded native x86_64 contract vector verifier 31 -> 52 reproduced kernel objects (42 .edn + 10 standalone RFC/algo / 11 symbols, 977 vectors, 1,357 steps, 822 memory assertions, 0 remaining drift), 8/8 gad tests, 7/7 static ratchets, 17/17 PR + 9/9 merge_group green; aiueos#406 stays OPEN honestly (3 blockedByCompiler, 4 notReproducedByteDrift, 2 missingExternalFixture, 3 notStandaloneKernelObjects, 103 other reproduced objects without .edn contracts); kotoba#1509 MERGED 4020c24e4d077046488ac9f24b8ba2e18812d33d (2026-12-31T21:51:29Z, uncounted, zero score change): aiueos#406 batch 4 expanded native x86_64 verifier 52 -> 73/155 distinct reproduced objects (44 .edn + 29 standalone across 31 symbols, 1,080 vectors, 1,460 steps, 830 memory assertions), 9/9 gad tests, 7/7 static ratchets, 14/14 PR + 9/9 merge_group green; missingExternalFixture cleared 2 -> 0 (offline make_qwen35_header_fixture.py with pinned SHA-256 hashes); qwen35-matvec.o proven byte-identical (delta 0, 216,584 B) at fuel 16777216 under Amu 7f96480c; aiueos#406 stays OPEN honestly (3 compiler-blocked, 4 byte-drift, 3 non-standalone, 82 unwired reproduced objects); kotoba#1510 MERGED 047bf8e9c45c848b1a8a6d25ff1ad57083c77531 (2026-12-31T23:18:38Z, uncounted, zero score change): aiueos#406 batch 5 expanded native x86_64 verifier 73 -> 127 total .o objects (126 distinct reproduced: 44 .edn + 82 standalone / 104 symbols + provenance-pinned qwen35-matvec.o at fuel 16777216, SHA-256 96ba0beb09cbc338a0bc1ae93323f0847090290710cfe4200c6c1c9a7029f927), 1,310 vectors (+230), 1,724 steps (+264), 906 memory assertions (+76); qwen35-matvec-v1.edn moved NOT_REPRODUCED_BYTE_DRIFT 4 -> 3 to PROVENANCE_PINNED_FUEL_FOLLOWUP (37 vectors, 71 steps, 34 bit-exact f32 row assertions, all 11 refusal codes -1..-11 + 0); aiueos#406 stays OPEN honestly (~29 remaining unwired reproduced objects, 3 byte-drift, 3 compiler-blocked, 3 non-standalone); kotoba#1514 MERGED c03f463fc6ab249421aede6c00313b1a9331753e (2026-12-31T23:51:52Z, uncounted, zero score change): aiueos#406 Wave 10 final sweep wired final 23 Ring-3 reproduced kernel objects (7 TLS 1.3, 7 parser/crypto, 9 sys/CPU, zero-mock sha256_region bridge) + 6 Ring-0-only accounted fail-closed entries (RING0_PRIVILEGED_OBJECTS); all 155/155 reproduced x86_64 ELF64 objects accounted with ZERO unwired objects (otherReproducedObjectsNotYetWired: 0); 150 live objects executed natively on gad@gad (149/155 reproduced Ring-3 [44 .edn + 105 standalone / 137 symbols] + 1 provenance-pinned qwen35-matvec.o), 1,407 vectors, 1,821 steps, 932 memory assertions, 12/12 tests, 7/7 static ratchets, 14/14 PR + 9/9 merge_group green; aiueos#406 stays OPEN honestly for external blockers (3 compiler-blocked contracts, 1 qwen35-matvec fuel pin followup, 3 byte-drift tokenizer objects [2 MiB limit], 3 non-standalone contracts); kotoba#1518 MERGED 358e5d6c45121e5314f6a4c663c1ebde1013f32a (2027-01-01T04:21:35Z, uncounted, zero score change): bumped kotoba pinned amu 7f96480c -> 82ca08ccff611789fca24fcb090d844c1f3ff35d (AMU_PINNED_OK files=41, amu#2068 Lever 9 + #2066 auto-release + repin cleanup); promoted qwen35-matvec.o (fuel=16777216, 216,584 B, SHA-256 96ba0beb09cbc338a0bc1ae93323f0847090290710cfe4200c6c1c9a7029f927) into reproduced in native-reproduction.json (155/8 -> 156/7), clearing PROVENANCE_PINNED_FUEL_FOLLOWUP 1 -> 0 (totalReproducedObjectsVerified=150, ring0PrivilegedCount=6, otherReproducedObjectsNotYetWired=0); gad@gad KVM M3 byte-identical ELF (1,422,344 B, SHA-256 30e1beb26edb87707bdbc9d6cd8d25c1411d8c13e338b7c679b8772d7243f7f8, exit=85, checks=907, objects=17, exports=133, 40/40 mutants trapped, 99.93% Kotoba .text, 1,508.00 KiB headroom, no-NIC exit=87); x86_64 contract vectors 13/13 PASS (1,407 vectors, 1,821 steps, 932 memory assertions); honest remaining limits under 82ca08cc: cid-v1-admit/value_runtime_cas_verify E2004, value_handle_arena E2101, sha256 E2108, aarch64 E7102 detail 1 on live .bss engines, 3 byte-drift tokenizer files [2 MiB limit]; physicalScorePct=0, strictHardwareVerified=false, hardwareGateScore=0, hardwareDrivers<=15; amu#2070 MERGED f434f144df794e96bf3f3115137e9e560a394c74 (2027-01-01T06:05:17Z, 8/8 merge_group green, uncounted, zero score change): aarch64-aiueos-kernel-v1 .bss/.high_bss array stubs (bss-addr-<k>-<N>/highbss-addr-<k>-<N>, ADR 0385/0387, ET_REL+ET_DYN) resolving E7102 detail 1 across 13/13 M3 live .bss engines in kotoba 358e5d6c4 (arm64-ios MH_DYLIB stays refused E7102, AARCH64_ONE_EXPORT_SHA256 d710bd01... unchanged, qemu-aarch64-static a=87 b=107 exit 0, F1=F2=F3 Mac 65d8e4a7.../x86_64-linux ff9b3960..., zero Rule 32 raise); amu#2072 MERGED 2d0978c2e6fb4fa7a0b649defef31cf0d5dcbcac (2027-01-01T09:31:18Z, 8/8 merge_group green, uncounted, zero score change): dual-ISA kernel-try-lock-u32/unlock-u32 on standalone --artifact object (XK-LOCK-FIRST=56, non-lock one_x64.o 4d68de1d.../one_a64.o d710bd01... unchanged), dual-ISA locked multi-module --artifact object (--source-path/--source-lock, kp-obj-elf/kp-copy-link-m, ao-stack-args 6..16), profile-0 dynamic outgoing stack slot bug fixed live on gad@gad (seed/70-x86_64-linux.kotoba:349, sum12 ms=76/mr=100 on both x86_64 & NDK r27c AArch64), Rule 32 MM-NODE-CAP 917504->933888 (digest ec4980d6b0e973d67f3d6517605f1bd026ff44bd7e8efec8ab60f9a2ddd00837, evaluateCompilerStaticCapacityRaise 2026-12-18.4, agent-autonomous-execute, requiresOwner: false, MM-WORDS 33521664 < 2^25), F1=F2=F3 gad@gad e3bc4819460ddcbf14a17d597ec4d24964212f8ad48418d6abc6eab75803111d (9348256 B) / Mac container 7d6ec025ddf8abf4b69bb1d946315f88a878f382b78e32593f01167d3a411f45; 3-way matrix vs kotoba 358e5d6c4: 13/13 M3 live .bss engines PASS dual-ISA, mldsa_verify LOCK(4) & mldsa_sample LOCK(2) PASS dual-ISA, value_runtime_syscall_plan & value-handle-plan PASS dual-ISA, value_handle_arena cleared E2101 -> ADR 0373 E7106 detail 7, cid-v1-admit & value_runtime_* cleared E2004; intentional fail-closed boundaries unchanged (ADR 0400 E7107, ADR 0384 sha256:252 E2108, ADR 0373 E7106 [value_handle_arena detail 7, digest_equal detail 20, ed25519_verify detail 9, sha512_stream detail 1407], image-private E2101 [kernel-load-u8-64k, value_runtime], o1_pmm_vmm_live kernel-fence-full on aarch64); post-merge mac-root job 164491901613 on 2d0978c2 failed KOTOBA-1081 step 10 (merge_group 8/8 green before merge); kotoba pinned amu bump 82ca08cc -> 2d0978c2 not yet landed; kotoba#1527 MERGED 1c3d646b495ef5470ff20f8f04c8ee4ecd33bcd7 (2027-01-01T11:03:13Z, 9/9 merge_group green, uncounted, zero score change): bumped kotoba pinned amu 82ca08cc -> 2d0978c2e6fb4fa7a0b649defef31cf0d5dcbcac (AMU_PINNED_OK files=41, amu#2070 + #2072); full dual-ISA M3 matrix (honestly distinguished from earlier 13/13 subset): 17/17 M3_MODULES, 15/18 DRIVER_SOURCES, 13/14 live .bss engines, 32/35 linked sources PASS both x86_64 & aarch64-aiueos-kernel-v1; remaining 3 x86_64-only DRIVER_SOURCES: o1_pmm_vmm_live (E2101 kernel-fence-full), o1_e1000e_driver (E2101 kernel-out-u32), o1_kernel_codegen (E7101 detail 16); ML-DSA-65 locked multi-mod --artifact object: 3/3 dual-ISA PASS (mldsa_ntt 15,177 B/10,289 B, mldsa_sample 47,682 B/34,602 B, mldsa_verify 88,161 B/62,427 B); gad@gad KVM M3 byte-identical ELF (1,422,344 B, sha256=30e1beb26edb87707bdbc9d6cd8d25c1411d8c13e338b7c679b8772d7243f7f8, exit=85, checks=907, objects=17, exports=133, 40/40 mutants, 99.93% Kotoba .text, aiueos_m3_bss_end=0x287000, 1,508.00 KiB headroom, no-NIC exit=87); x86_64 contract vectors 13/13 PASS (reproduced=156/7, totalReproducedObjectsVerified=150, ring0PrivilegedCount=6, otherReproducedObjectsNotYetWired=0, 1,407 vectors / 1,821 steps / 932 memory assertions); aiueos#148 & #406 re-measured under 2d0978c2e6fb: value_handle_arena cleared E2101 -> ADR 0373 E7106 detail 7 (region extent source unknown), cid-v1-admit & value_runtime_{cas_verify,provider_transport,dispatch,entry} cleared E2004 -> aiueos/sha256.kotoba:192 E2101 kernel-load-u8-64k (digest_equal E7106 detail 20; sha256 E2108 >8 params), value_runtime_{capability_table,provider_policy,domain} E2101; kotoba#1530 MERGED fc2153c0f68348979d83d1581d20fe79fdadcdf0 (2027-01-01T22:47:30Z, KOTOBA-1045/KOTOBA-1047, item:1843 c PR 1, 11 files +135/-70, uncounted, zero score change): ADR 0373 object bounds under pinned Amu 2d0978c2e6fb (zero guard weakening, committed *.o untouched) — value_handle_arena (5-param ABI kept, kernel-subregion 0..4096 after lock, cleared E7106 detail 7, Dual-ISA PASS 16,572 B/10,922 B, LIVE_VHA_OK 12/12), digest_equal (paired extents, cleared E7106 detail 20, 3,045 B/2,084 B, LIVE_DE_OK 4/4), sha512 (dropped unused main, 8-export cap, kernel-subregion, cleared E7106 detail 31, 32,102 B/23,826 B, LIVE_SHA512_OK 3/3), sha512_stream + 4 callers (explicit 4096/64 extents, cleared E7106 detail 1407, 45,041 B/33,648 B, LIVE_SHA512_STREAM_OK 4/4); mutation anchors count=1 (es-rotate, es-overflow, es-padding, es-high-length, es-phase, ee-scalar); gad@gad PASS_SOURCE_PIN_AUDIT 1900 paths, dapp_documents 6/6, static-ratchets 7/7 (10/10 tests), reproduced=156 notReproduced=7, contract-vectors 13/13 (150 live + 6 Ring-0 = 156/156); kotoba#1531 MERGED dee09c399a4332c59f460ceb2f7d02b61fab75df (2027-01-01T23:26:41Z, KOTOBA-1045/KOTOBA-1047, item:1843 c PR 2, 56 files +617/-305, uncounted, zero score change): ADR 0384 sha256_llm split (moved 12-param aiueos-sha256-llm-request into aiueos/sha256_llm.kotoba, JUN-811 sha256_64k precedent, sourceModuleCount 18/20) and ADR 0373 paired extents/8-param cap — sha256 (6 paired params, cleared E2108 >8 params & E2101 kernel-load-u8-64k, 29,083 B/23,150 B, LIVE_SHA256_OK 4/4), cid-v1-admit & aiueos/cid_v1_admit (byte-identical, kernel-subregion + scratch-length 6th param <416 -> reason 7, cleared E2101 sha256:192, 34,366 B/26,908 B, LIVE_CID_V1_ADMIT_OK 13/13 reasons 0..8), value_runtime_cas_verify (8 paired params <=8 cap, cleared E2101 sha256:192, 34,247 B/26,472 B, LIVE_CAS_VERIFY_OK 8/8; updated provider_transport + 37 native/*-entry.kotoba 5-param wrappers); aiueos#148 dual-ISA matrix: 4/10 dual-ISA PASS (value-handle-plan 3,669 B/2,875 B, value_runtime_syscall_plan 2,396 B/1,866 B, value_handle_arena 16,572 B/10,922 B, value_runtime_cas_verify 34,247 B/26,472 B), 6/10 image-tier only (capability_table & provider_policy E2101 kernel-value-runtime-capability-table, domain E2101 kernel-register-value-domain, provider_transport/dispatch/entry cleared sha256:192 -> E2101 kernel-value-provider-queue); honest boundary: ed25519_verify remains E7106 detail 9 in imported gf25519:ld via legacy un-lengthed ed25519.kotoba (118 call sites); ML-DSA-65 3/3 dual-ISA PASS; gad@gad PASS_SOURCE_PIN_AUDIT uniquePaths=1934, dapp_documents 6/6, static-ratchets 7/7 (10/10 tests), reproduced=156/7, image smoke pr2_all_image 3223832 B mods=12 & s512_smoke_subregion 3223832 B mods=3, contract-vectors 13/13 (156/156), sonzai 4/4, M3 unit 7/7 (2 skipped), Dual-ISA O1 PASS (3/3, mutantsDiverged=3/3), M3 KVM exit=85 checks=907 1,422,344 B sha256=30e1beb26edb87707bdbc9d6cd8d25c1411d8c13e338b7c679b8772d7243f7f8 bss_end=0x287000 1,508.00 KiB headroom 99.93% Kotoba .text no-NIC exit=87 40/40 mutants; kotoba#1535 MERGED e969b503099878fc17bd31fa392522453333b906 (2027-01-02T07:14:07Z, KOTOBA-1045/KOTOBA-1047, item:1895, uncounted, zero score change): resolved E7106 detail 9 in gf25519 / ed25519 / ed25519_verify + 10 callers with paired extents & single kernel-subregion narrowing (zero guard weakening); gad@gad Dual-ISA ET_REL: gf25519 23555/16781 B live 9/9, ed25519_verify 141473/107695 B live 18/18 (ee-scalar mutant caught), ed_api_probe 129223/97647 B live 23/23, kernel-v3 5/5 (5,505,304 B), ED_MUTATIONS 11/11 count=1, pin & library audits PASS; honest boundaries: ed25519 standalone 19 exports > XO-MAX-DSYMS 16 (E7102 detail 0), ed25519_region image-tier (E2101 kernel-load-u8-64k), usb-update-test-entry pre-existing storage_state separate, aiueos#406#issuecomment-8301577891 (keeping #406 open; 14 files +468/-366, duplicate #1536 closed as superseded, 16/16 PR checks success 12 skipped 0 failed, pinned Amu 2d0978c2e6fb4fa7a0b649defef31cf0d5dcbcac, 52 modules each, local-changes.json 12 updated entries, PASS_SOURCE_PIN_AUDIT 1934 unique paths, check-libraries.mjs 1360 origins/28499 files, check-kernel-objects-reproduce.py 156/7 & check-aiueos-contract-vectors.test.mts 13/13 156/156 green in merge queue; remaining aiueos#406 honest boundaries: ed25519_region line 32, 6/10 value_runtime_* image-tier [kernel-value-runtime-capability-table, kernel-register-value-domain, kernel-value-provider-queue] + 12-param wire-11 aiueos/sha256_llm.kotoba, deterministic byte-drift on qwen35-{vocab-index-build,tokenize,detokenize}.o [committed .o preserved for KERNEL.ELF headroom], committed legacy *.o ABI retention [sha256.o, digest-equal.o, cid-v1-admit.o, value-runtime-cas-verify.o]); amu#2078 MERGED 4ca9a625ac38b53ef312ce60d9d8c11c724257a6 (2027-01-02T07:49:56Z, KOTOBA-1047, 67 pass / 5 skipped / 0 failed PR checks, uncounted, zero score change): AArch64 opt-in ao-fence-lib IDs 36..38 kernel-fence-load/store/full (dmb ld 0xD5033DBF / dmb st 0xD5033EBF / dmb sy 0xD5033FBF, returning 0) across seed/80-aarch64-linux.kotoba & seed/74-x86_64-aiueos-object.kotoba (3,484 lines, baseline 3,484), object-route (mode == 0 only) OP-STR (adr x9, #imm fixup kind 23, +/-1 MiB PC-relative, zero ELF relocs) & RT-STRING-LENGTH-VIA (c=1: ldr x9, [x9]), 8B .text trailing pad, and AAPCS64 :f64 export shim helpers (n<=5; shared/dylib still refuse OP-STR E7101); DRIVER_SOURCES dual-ISA vs kotoba dc3849d86: x86_64 18/18, aarch64 15/18 -> 17/18 PASS (14/14 live .bss engines; o1_pmm_vmm_live 31,777 B PASS, o1_kernel_codegen 2,869 B PASS; o1_e1000e_driver honestly fail-closed E2101 kernel-out-u32 on legacy PCI Type 1 I/O ports 0xcf8/0xcfc); live X64 vs A64 parity on gad@gad (qemu-aarch64-static, NDK aarch64-linux-android35-clang); 1-round PASS_ALL_PINS_FIXED_POINT (sourceUnity 67da8972318674b19211ceb1964cf884f7d5e36de0bd3ea8b862724812175002, F1=F2 container 6c90c057f0489b40e8d526d5c9a2a04d0fed985633d51a9e7d9642618644b6ff, Mac root e2321baa75e18f0fb9384a4822acf1d8e8be2f9d324a3740ef3fcfa74d8cae4d, Linux static root 6dca7b41fe9f59d6f1d8a17e333c89cea30e2d06f576cbe0a8fc9431acb8bed9, Linux x86_64 image 52235cd18ee6ad9a32f25d0a0e43e3d3ed288b7bc080b2afe8e42e96a8969f62, 191 Mac CLI observations), static-ratchets 7/7, PASS_AIUEOS_AARCH64_OBJECT (one_x64.o 4d68de1d..., one_a64.o d710bd01...), dual-isa test 2/2, prior KOTOBA-1047 suite 6/6, zero seed/cdci/* or MEMORY-MAP edits; kotoba#1539 MERGED e12671e9a335ec37ab872a0e1fc585da2e8055b5 (2027-01-02T08:33:49Z, KOTOBA-1047, 19 pass / 11 skipped / 0 failed PR checks, 7 files +49/-49, uncounted, zero score change): bumped kotoba pinned amu 2d0978c2e6fb -> 4ca9a625ac38b53ef312ce60d9d8c11c724257a6 (AMU_PINNED_OK files=41, 15/41 entries; lib/kotoba.awaiFs/native-inputs.json sha256 c238dc6573552d2943faf788d7a825cc84bb8d21781f8740315293cd1c6384ea); 17/18 DRIVER_SOURCES dual-ISA PASS (o1_e1000e_driver.kotoba:51:12 E2101 kernel-out-u32 fail-closed); gad@gad KVM M3 COMPILED 69/69, 1,422,344 B sha256=942585354a72cd85511db05146952a97fc59d4e452d187553bc9f374b951bbfd, WX_AUDIT ok=true, aiueos_m3_bss_end=0x287000, 99.93% Kotoba .text, exit=85, objects=17, exports=133, checks=907, EVAL_NIC passed=true, no-NIC exit=87 (drv.probe got=-1101 want=1); contract vectors 13/13 (executedCount=44, standaloneObjectsExecuted=105, totalReproducedObjectsVerified=150, ring0PrivilegedCount=6, totalVectors=1407, totalSteps=1821, totalMemoryAssertions=932, otherReproducedObjectsNotYetWired=0, errors=[]); check-kernel-objects-reproduce.py 156/7; PASS_SOURCE_PIN_AUDIT 1943+26; static-ratchets 7/7 (10/10), perf-contract-kotoba 4/4, M3 dry-run PASS (mutants=40); kotoba#1543 MERGED a08408ecc4f1149e6ca0f93fff9f99733c559270 (2027-01-02T08:49:42Z, KOTOBA-1045/KOTOBA-1047/aiueos#406, uncounted, zero score change): resolved all 3 remaining Dual-ISA boundaries from #1535 under pinned amu 2d0978c2e6fb: ed25519_region chunked <=16,384 B kernel-subregion + kernel-load-u8-16k (x86_64 164,852 B / aarch64 125,098 B, 1 export verify), storage_state + remote_cmd browser-context rooting (usb-update-test-entry 43 mods / desktop-entry 52 mods 5,505,304 B PASS), and new 3-export ed25519_api facade (aiueos-ed25519-{pubkey,sign,verify}, 132,638 B / 100,331 B); 8/8 Dual-ISA ET_REL (DISJOINT_EXPORTS_OK total=13), 7/7 kernel-v3 images, LIVE_RING3_SUMMARY pass=63 fail=0, 6/6 mutants caught, 11/11 ED_MUTATIONS anchors (count=1), PASS_SOURCE_PIN_AUDIT uniquePaths=1944, check-libraries 1360/28499, contract vectors errors=[]; honest remaining boundaries: aiueos.ed25519 (19 exports > XO-MAX-DSYMS=16, E7102 detail 0) and image-tier storage_state; kotoba#1545 MERGED 4df20f7c6d2fd8af98b1f2279160eaa63e92c857 (2027-01-02T08:57:04Z, KOTOBA-1048, uncounted, zero score change): pure-Kotoba Dual-ISA o1_device_poll_scheduler.kotoba (8 exports, 0 imports, 0 .bss, porting kernel/device_poll_scheduler.{c,h} and kernel/smp.c pure-logic decisions; x86_64 21,632 B sha256=4aa4b88dc8e3200cebcd69f6ef0e8d1c8cdada697eac626b00ce42f07ea280f5 / aarch64 15,616 B sha256=f92bf98234dce4fc028077cc1f71bf9b045b8e14da47cc5143f04d3c393b6b41, DIFF_PARITY_OK checks=1055 fails=0 [fixed smp-selftest-magic decimal typo 0x41505545534d5032], 8/8 mutants killed, 1/1 verifier test, PASS_SOURCE_PIN_AUDIT uniquePaths=1946); physicalScorePct=0, strictHardwareVerified=false, hardwareGateScore=0, hardwareDrivers<=15", extraPrereqs: ["amu-x86-kernel-object-string-f64-export", "amu-x86-kernel-f64-extern-call"] },
  { id: "os-aarch64-smp-kernel", title: "AArch64 kernel codegen and SMP / MMIO / sysreg on the Amu route", surfaces: ["l0-amu-aarch64-kernel-codegen", "l0-amu-smp-mmio-sysreg"], lockFiles: [OS_LOCK], state: "done", stateRef: "kotoba#1441 merged 7bc6e262 + kotoba#1442 merged 7c045923: KERNEL_A64_O1.ELF (e18ab2d8, 94.63% Kotoba .text: the O1 modules, M3's O1 stages and native/o1_a64_smp_kernel.kotoba with MMU W^X via the ADR 0416 system registers, SMP atomics / CAS lock and PL011 MMIO) boots with 4 cores and powers off through PSCI; identical serial (6e082d00) on QEMU HVF on jacob-lan (Apple M4, the counted run, the same evidence class as x86 on gad KVM) and on QEMU TCG on gad and locally (foundation only): exit 85, checks=51, counter = plain = 80000, 4/4 mutants on HVF and TCG. Counted by decision kotoba-1045-os-a64-evidence-class (hvf-split-physical): l0-amu-smp-mmio-sysreg 14 -> 25 bp, l0-amu-aarch64-kernel-codegen 23 -> 26 bp; its bare-metal boot (4 bp) is os-aarch64-baremetal-boot, owner-gated under KOTOBA-296; amu#2078 (4ca9a625ac38b53ef312ce60d9d8c11c724257a6, 2027-01-02T07:49:56Z) + kotoba#1539 (e12671e9a335ec37ab872a0e1fc585da2e8055b5, 2027-01-02T08:33:49Z, uncounted, zero score change) advance DRIVER_SOURCES dual-ISA 15/18 -> 17/18 PASS (14/14 live .bss engines; o1_pmm_vmm_live dmb ld/st/sy 31,777 B & o1_kernel_codegen OP-STR/RT-STRING-LENGTH-VIA/AAPCS64 :f64 2,869 B with live X64 vs A64 parity on gad@gad; o1_e1000e_driver honestly fail-closed E2101 kernel-out-u32); l0-amu-aarch64-kernel-codegen stays strictly 26/30 bp because its remaining 4 bp are owner-gated bare-metal AArch64 boot (os-aarch64-baremetal-boot, KOTOBA-296), so zero score inflation", physicalParts: { "l0-amu-aarch64-kernel-codegen": "os-aarch64-baremetal-boot" } },
  { id: "os-uefi-pe32-boot", title: "UEFI PE32+ boot on the Amu route", surfaces: ["l1-uefi-pe32-boot"], lockFiles: [OS_LOCK], state: "open", stateRef: "qemu-only today; waits on amu-x86-uefi-pe32-application (decision kotoba-1045-os-uefi-loader-route): the Kotoba loader modules (os/aiueos/kotoba/aiueos/uefi: console, elf, memory, fs, exit, integrity; loader-probe.kotoba) compile only on amu's nbb route, and the native seed on 9d1d20f7 has no x86_64-aiueos-uefi-v1 target (E1) and writes PE32+ only as an x86_64-windows DLL; QEMU UEFI smoke retry fix kotoba#1466 merged 80c00a4bb1cd9f5984175f7047e314f7b1ecb32e (2026-12-24, aiueos#321: restore ESP copy before retry in smoke-qemu-uefi.sh + AIUEOS_PENDING_TICK_SMOKE=1 in aiueos-uefi; legacy QEMU smoke stability only, unblocked 2026-12-29 after amu-x86-uefi-pe32-application finished (part A amu#1976, part B amu#2053 merged 1b18b5aa7 ADR 0433, part C amu#2055 merged c8e7c5f89 ADR 0434); stays open until AIUEOS loader is built & booted on kotoba using this Amu with no score change); kotoba#1494 MERGED 64bb1bdda40fa6a3b8116f1771352a779b463c63 (2026-12-29T18:09:32Z; os-uefi-pe32-boot + amu pin 7f0cc5bf [amu#2056], gad OVMF 2024.02 KVM QEMU_RC=0, corrupt-ELF fail-closed, ADR 0400 E7107 preserved, repro 155/8, 6/6 merge_group green); kotoba#1496 MERGED 6867078b480fbe1184d4b701e0f0058d33824d1b (2026-12-29T20:23:02Z; amu pin 7f96480c [amu#2057] + 4 qwen35-* TOCTOU let-bindings, repro 155/155, PASS_SOURCE_PIN_AUDIT 1869+26, OVMF KVM 2/2, 5/5 PR + 6/6 merge_group first-attempt green; OVMF KVM only, stays open with zero score change and KOTOBA-296 physicalScorePct=0); kotoba#1504 MERGED e97acec935e6985964d1b68d95c0e457ac46ca47 (2026-12-31T20:13:35Z, uncounted, zero score change): M3 and UEFI ceilings raised from 2 MiB to 4 MiB, clearing the 4.00 KiB .bss / 3,792 B ELF ceiling bottleneck for further pure-Kotoba kernel stages (lever stays open, physicalScorePct=0); kotoba#1518 MERGED 358e5d6c45121e5314f6a4c663c1ebde1013f32a (2027-01-01T04:21:35Z, uncounted, zero score change): bumped kotoba pinned amu 7f96480c -> 82ca08ccff611789fca24fcb090d844c1f3ff35d (AMU_PINNED_OK files=41, amu#2068 Lever 9 + #2066 auto-release + repin cleanup); promoted qwen35-matvec.o (fuel=16777216, 216,584 B, SHA-256 96ba0beb09cbc338a0bc1ae93323f0847090290710cfe4200c6c1c9a7029f927) into reproduced in native-reproduction.json (155/8 -> 156/7), clearing PROVENANCE_PINNED_FUEL_FOLLOWUP 1 -> 0 (totalReproducedObjectsVerified=150, ring0PrivilegedCount=6, otherReproducedObjectsNotYetWired=0); gad@gad KVM M3 byte-identical ELF (1,422,344 B, SHA-256 30e1beb26edb87707bdbc9d6cd8d25c1411d8c13e338b7c679b8772d7243f7f8, exit=85, checks=907, objects=17, exports=133, 40/40 mutants trapped, 99.93% Kotoba .text, 1,508.00 KiB headroom, no-NIC exit=87); x86_64 contract vectors 13/13 PASS (1,407 vectors, 1,821 steps, 932 memory assertions); honest remaining limits under 82ca08cc: cid-v1-admit/value_runtime_cas_verify E2004, value_handle_arena E2101, sha256 E2108, aarch64 E7102 detail 1 on live .bss engines, 3 byte-drift tokenizer files [2 MiB limit]; physicalScorePct=0, strictHardwareVerified=false, hardwareGateScore=0, hardwareDrivers<=15; amu#2070 MERGED f434f144df794e96bf3f3115137e9e560a394c74 (2027-01-01T06:05:17Z, 8/8 merge_group green, uncounted, zero score change): aarch64-aiueos-kernel-v1 .bss/.high_bss array stubs (bss-addr-<k>-<N>/highbss-addr-<k>-<N>, ADR 0385/0387, ET_REL+ET_DYN) resolving E7102 detail 1 across 13/13 M3 live .bss engines in kotoba 358e5d6c4 (arm64-ios MH_DYLIB stays refused E7102, AARCH64_ONE_EXPORT_SHA256 d710bd01... unchanged, qemu-aarch64-static a=87 b=107 exit 0, F1=F2=F3 Mac 65d8e4a7.../x86_64-linux ff9b3960..., zero Rule 32 raise); amu#2072 MERGED 2d0978c2e6fb4fa7a0b649defef31cf0d5dcbcac (2027-01-01T09:31:18Z, 8/8 merge_group green, uncounted, zero score change): dual-ISA kernel-try-lock-u32/unlock-u32 on standalone --artifact object (XK-LOCK-FIRST=56, non-lock one_x64.o 4d68de1d.../one_a64.o d710bd01... unchanged), dual-ISA locked multi-module --artifact object (--source-path/--source-lock, kp-obj-elf/kp-copy-link-m, ao-stack-args 6..16), profile-0 dynamic outgoing stack slot bug fixed live on gad@gad (seed/70-x86_64-linux.kotoba:349, sum12 ms=76/mr=100 on both x86_64 & NDK r27c AArch64), Rule 32 MM-NODE-CAP 917504->933888 (digest ec4980d6b0e973d67f3d6517605f1bd026ff44bd7e8efec8ab60f9a2ddd00837, evaluateCompilerStaticCapacityRaise 2026-12-18.4, agent-autonomous-execute, requiresOwner: false, MM-WORDS 33521664 < 2^25), F1=F2=F3 gad@gad e3bc4819460ddcbf14a17d597ec4d24964212f8ad48418d6abc6eab75803111d (9348256 B) / Mac container 7d6ec025ddf8abf4b69bb1d946315f88a878f382b78e32593f01167d3a411f45; 3-way matrix vs kotoba 358e5d6c4: 13/13 M3 live .bss engines PASS dual-ISA, mldsa_verify LOCK(4) & mldsa_sample LOCK(2) PASS dual-ISA, value_runtime_syscall_plan & value-handle-plan PASS dual-ISA, value_handle_arena cleared E2101 -> ADR 0373 E7106 detail 7, cid-v1-admit & value_runtime_* cleared E2004; intentional fail-closed boundaries unchanged (ADR 0400 E7107, ADR 0384 sha256:252 E2108, ADR 0373 E7106 [value_handle_arena detail 7, digest_equal detail 20, ed25519_verify detail 9, sha512_stream detail 1407], image-private E2101 [kernel-load-u8-64k, value_runtime], o1_pmm_vmm_live kernel-fence-full on aarch64); post-merge mac-root job 164491901613 on 2d0978c2 failed KOTOBA-1081 step 10 (merge_group 8/8 green before merge); kotoba pinned amu bump 82ca08cc -> 2d0978c2 not yet landed; kotoba#1527 MERGED 1c3d646b495ef5470ff20f8f04c8ee4ecd33bcd7 (2027-01-01T11:03:13Z, 9/9 merge_group green, uncounted, zero score change): bumped kotoba pinned amu 82ca08cc -> 2d0978c2e6fb4fa7a0b649defef31cf0d5dcbcac (AMU_PINNED_OK files=41, amu#2070 + #2072); full dual-ISA M3 matrix (honestly distinguished from earlier 13/13 subset): 17/17 M3_MODULES, 15/18 DRIVER_SOURCES, 13/14 live .bss engines, 32/35 linked sources PASS both x86_64 & aarch64-aiueos-kernel-v1; remaining 3 x86_64-only DRIVER_SOURCES: o1_pmm_vmm_live (E2101 kernel-fence-full), o1_e1000e_driver (E2101 kernel-out-u32), o1_kernel_codegen (E7101 detail 16); ML-DSA-65 locked multi-mod --artifact object: 3/3 dual-ISA PASS (mldsa_ntt 15,177 B/10,289 B, mldsa_sample 47,682 B/34,602 B, mldsa_verify 88,161 B/62,427 B); gad@gad KVM M3 byte-identical ELF (1,422,344 B, sha256=30e1beb26edb87707bdbc9d6cd8d25c1411d8c13e338b7c679b8772d7243f7f8, exit=85, checks=907, objects=17, exports=133, 40/40 mutants, 99.93% Kotoba .text, aiueos_m3_bss_end=0x287000, 1,508.00 KiB headroom, no-NIC exit=87); x86_64 contract vectors 13/13 PASS (reproduced=156/7, totalReproducedObjectsVerified=150, ring0PrivilegedCount=6, otherReproducedObjectsNotYetWired=0, 1,407 vectors / 1,821 steps / 932 memory assertions); aiueos#148 & #406 re-measured under 2d0978c2e6fb: value_handle_arena cleared E2101 -> ADR 0373 E7106 detail 7 (region extent source unknown), cid-v1-admit & value_runtime_{cas_verify,provider_transport,dispatch,entry} cleared E2004 -> aiueos/sha256.kotoba:192 E2101 kernel-load-u8-64k (digest_equal E7106 detail 20; sha256 E2108 >8 params), value_runtime_{capability_table,provider_policy,domain} E2101; kotoba#1529 MERGED d6bd3efdc4d0afedd53c6a1556259175913bd0c1 (2027-01-01T22:45:31Z, uncounted, zero score change): 12-module pure-Kotoba PE32+ UEFI loader hardening (KOTOBA-1048) adding acpi.kotoba, gop.kotoba, boot_info.kotoba (232 B aiueos_boot_info), update_gate.kotoba (KOTOBA-1129 fail-closed, zero embedded public/test keys), and model_slots.kotoba (IEEE CRC32, anchor/record, fallback, begin-write planning) composed in loader-firmware.kotoba (7->12 modules) with fail-closed pre-read klen<=114688 guard & live ESP header SHA-256 esphdr check; zero new C/asm (main.c 1,805 L, model_slots.c/h 397+79 L unchanged), zero ADR 0400 bypass (E7107 intact), lock E6015 intact; gad@gad pinned amu 2d0978c2e6fb BOOTX64.EFI 223,232 B sha256=f2dda14924c813c2f43a588d89f0ea4e50e2f11557ed2e9491578ac51fac3a2d, OVMF 2024.02 KVM 2/2 pass (QEMU_RC=0, zero xstat, 3 live negative controls: corrupt magic, tampered header SHA, oversized 114,689 B), 7/7 mutants killed, C model check OK, PASS_SOURCE_PIN_AUDIT 1,902 paths; full-payload SHA-256, NVMe BlockIO wiring, production key provisioning, and physical 7735HS P5 remain open; kotoba#1534 MERGED b84ace4c1d5b256dadc45b339d9567c2bd26e2db (2027-01-02T07:04:48Z, KOTOBA-1048, item:1896, uncounted, zero score change): 4 KiB chunked ESP read + full-payload streaming SHA-256 (espsha) via unmodified aiueos.lib.sha256-stream + model_slots negative-offset/parity guards (zero new C/asm, KOTOBA-1129 zero embedded keys); gad@gad OVMF 2024.02 KVM BOOTX64.EFI (237,568 B, sha256 d82326c24d0cef673fe2514e809ca2a1dd5abb0e57455f837c8665ee2fdfa6e5, fuel 134217728) QEMU_RC=0, positive PASS, 8/8 fail-closed negative controls (first/magic/header/176/mid 55436/tail-start 110592/final 110871/oversized 114689), E7107/E6015 refusals, 12/12 mutants killed, PASS_SOURCE_PIN_AUDIT; kotoba#1538 MERGED b9402a5cbd9246418da2df1cabc42c15eb22eb48 (2027-01-02T07:50:51Z, KOTOBA-1129, 16 pass / 12 skipped / 0 failed PR checks, merge commit 25/65 success 5 skipped 0 failed, uncounted, zero score change): fail-closed UEFI update key gating in lib/kotoba.aiueos/os/aiueos/uefi/main.c (no production update key configured, normal builds refuse update volumes with AIUEOS_UPDATE_REFUSED_no_key; opt-in AIUEOS_ALLOW_TEST_UPDATE_KEY=1 off by default and refused in physical/embedded/persistent build-uefi.sh, build-release-image.sh, and build-dbc-live-usb.sh), lazy reinstall_stage allocation in reinstall_copy(), and scoped rollback via admitted_handle restoring only verified KERNEL.ELF and INITRD.IMG from RAM with read-back compare (system-side BOOTX64.EFI untouched); updated CUSTODY.md, ADR-0017, chromeos-scorecard.md/v1.edn (H1/H2), local-changes.json; check-libraries 1360/28499, PASS_SOURCE_PIN_AUDIT 1943, static-ratchets 7/7, smoke-qemu-release-image.sh exit 0 (AIUEOS_RELEASE_MEDIA_SMOKE_OK, AIUEOS_UPDATE_ROLLED_BACK previous-version-restored), check-uefi-update-key-qemu.py --accel tcg exit 0 (AIUEOS_UEFI_UPDATE_KEY_QEMU_OK; 8 build guards, 5 QEMU cases, 0/16 vs 16/16 modulus chunks), check-uefi-rollback-qemu.py --accel tcg exit 0 (AIUEOS_UEFI_ROLLBACK_QEMU_OK); kotoba#1539 MERGED e12671e9a335ec37ab872a0e1fc585da2e8055b5 (2027-01-02T08:33:49Z, uncounted, zero score change): amu pin 2d0978c2e6fb -> 4ca9a625ac38 (AMU_PINNED_OK files=41, 17/18 DRIVER_SOURCES dual-ISA PASS, M3 1,422,344 B sha256=942585354a72cd85511db05146952a97fc59d4e452d187553bc9f374b951bbfd exit=85 checks=907, no-NIC exit=87, contract vectors 13/13 150+6, repro 156/7, PASS_SOURCE_PIN_AUDIT 1943+26); kotoba#1542 MERGED d87e81aa0c53c6fd9e97fcc3d759a555a94523bb (2027-01-02T08:44:36Z, KOTOBA-1045/KOTOBA-1048, uncounted, zero score change): live ACPI 2.0 RSDP/XSDT discovery (find-acpi20-rsdp, liveacpi 1 0 0 6 1) & GOP discovery (discover-gop, livegop 1 0 0 1280 800 1280 1), bounded ExitBootServices retry loop (up to 8x on EFI_INVALID_PARAMETER; UINT32* DescriptorVersion pool-poison fix zero-init & 0xffffffff mask fixing 0xafafafaf00000001 -> dver=1; exit.kotoba ADR 0400 E7107 compatible), scratch-isolated 232B aiueos_boot_info (spage+2560 live vs spage+3072 scratch, populate-runtime/update-mmap/validate-runtime, magic comment fix 4704385041937154639), real kernel-jump-to handoff into loaded KERNEL.ELF on gad@gad OVMF 2024.02 KVM (pinned amu 2d0978c2; BOOTX64.EFI 261,632 B sha256=0f162d879464cf08bfc4b16219a9da1a39d976f7f8827d7790d8916ff5a70638, KERNEL.ELF 110,872 B sha256=f26c3536deabfd5abfed76a831d42e2d054abedcf685c1d2e5ff508f5a647b9e; 2/2 PASS 12.37s; OVMF_KERNEL_HANDOFF_OK rip=0x000000000010104b rax=0x414955454f534f4b [AIUEOSOK] rdi=0x000000000dfbfa00 dver=1 rsdp=0xf77e014 fb=1280x800@1280 fmt=1 rt=0xf5ecb98; KERNEL_SAVED_PTR 0x108050==RDI, RSP=0x11b000, HLT=1 CPL=0 II=0, magic=0x414955454f53424f version=3 msize=6144 dsize=48; 8/8 live neg controls [handoff 0, QEMU_RC=0, zero xstat], 4/4 compile-time controls [E7107, 3x E6015], 16/16 mutants killed [M1-M7/M12-M16 live incl. M13-skip-kernel-jump, M14-binfo-no-rt, M15-dver-unmasked-poison, M16-binfo-corrupt-live; M8-M11 E7106], PASS_SOURCE_PIN_AUDIT uniquePaths=1944, check-libraries 1360/28499, static-ratchets 7/7); kotoba#1548 MERGED b815e78f9d63671566be345dd8b8801d4b1cfca1 (2027-01-02T09:09:52Z, KOTOBA-1045/KOTOBA-1048, Slice 3 on origin/main 3bc952665, uncounted, zero score change): 4 MiB (4,194,304 B, 1,024 pages) ESP streaming ceiling matching uefi/main.c:24 KERNEL_BUFFER_SIZE (fs.kotoba max-kernel-bytes 1048576->4194304, initramfs-path & max-initramfs-bytes 4194304; loader-firmware.kotoba kbuf/ibuf 1,024 pages, fuel 1610612736, clause 3 on >4 MiB) + verified 4 MiB INITRD.IMG read, streaming SHA-256 & aiueos_boot_info.initramfs_{base,size} handoff (require-initrd=1, clause 9 on missing/failed INITRD.IMG, zero duplication of open #1544 block_io.kotoba) on gad@gad pinned amu 4ca9a625ac38 (BOOTX64.EFI 264,704 B sha256=e956d82daaf4cd40f4e02d67c822033c3c079eed453691d1cd4a78b0ed2d8d29, KERNEL.ELF 110,872 B sha256=f26c3536deabfd5abfed76a831d42e2d054abedcf685c1d2e5ff508f5a647b9e byte-identical to 2d0978c2, INITRD.IMG 4,194,304 B test payload sha256=d6b734cd2581e7fccc799deeca2267ab031370be8355002f02527277935eaf28; 2/2 PASS 31.3s; OVMF_KERNEL_HANDOFF_OK rip=0x000000000010104b rax=0x414955454f534f4b rdi=0x000000000d7dba00 dver=1 initrd=0xd7dc000/4194304 rsdp=0xf77e014 fb=1280x800@1280 fmt=1 rt=0xf5ecb98; initrd 1 0 4194304 4194304 0, binfo 0 3 2, handoff 1, QMP pmemsave head16/mid16/tail16 match at 0xd7dc000; 13/13 live neg controls [8/8 KERNEL.ELF incl. 4,194,305 B + 5/5 INITRD.IMG missing/4,194,305 B/head-0/mid-2m/tail-4m -> binfo 9 3 2, handoff 0, QEMU_RC=0], 4/4 compile-time controls [E7107, 3x E6015], 7/7 Slice 3 mutants killed live [M17-initrd-skip-sha, M18-initrd-no-binfo, M19-max-1m-cap, M13-M16], PASS_SOURCE_PIN_AUDIT added=1502 files=443 uniquePaths=1945, check-libraries 1360/28499, static-ratchets 7/7); stays honestly open pending real ~2.1 MiB KERNEL.ELF segment loading/boot, NVMe BlockIO/DevicePath wiring (#1544 block_io.kotoba rebase), H1/H2/H3 production key provisioning (KOTOBA-1129), uefi/main.c + model_slots.{c,h} cutover, and physical 7735HS P5 hardware verification; kotoba#1544 MERGED e67d58738fa6f4013fcab507fba467ae0d4dbcad (2027-01-02T09:26:57Z, KOTOBA-1048, uncounted, zero score change): integrated cleanly atop #1548 (b815e78f9, zero duplicate 4 MiB buffers; redundant STREAM4M.BIN dropped), added 13th pure-Kotoba UEFI module block_io.kotoba (EFI_BLOCK_IO_PROTOCOL 512e/4Kn/LBA overflow/ReadOnly + bounded EFI_DEVICE_PATH_PROTOCOL walk) with run-bio-dp-checks on disjoint spage+3328..3583 and live-bio-ok gating handoff-pre; gad@gad OVMF 2024.02 KVM + QMP (pinned amu 4ca9a625ac38): 2/2 PASS (28.9 s), BOOTX64.EFI 308,224 B (KOTOBA-1129 clean), OVMF_KERNEL_HANDOFF_OK + INITRD.IMG 4 MiB + bio/bio2/dp exact, 13/13 live negatives, 4/4 compile refusals, 8/8 combined mutants killed, PASS_SOURCE_PIN_AUDIT (1954 uniquePaths); kotoba#1549 MERGED 605ded0eab01c277927cd30655596e18a401f06e (2027-01-02T10:28:11Z, KOTOBA-1045/KOTOBA-1048, item:1961, uncounted, zero score change): Slice 4 pure-Kotoba PE32+ BOOTX64.EFI on pinned amu 4ca9a625ac38 (memory.kotoba set-mem +360, elf.kotoba multi-segment admit-kernel 1..32 phdrs / 1..16 PT_LOAD / W^X / p_vaddr==p_paddr / non-overlap / <=64 MiB, loader-firmware.kotoba load-segments-loop + SetMem(0) + esphdr/espsha before write + require-initrd=1 + 15-verdict kneg, test harness 793 L); merged 13-module live gad@gad OVMF 2024.02 KVM + QMP receipt (2/2 PASS, 61.6 s): BOOTX64.EFI 346,624 B sha256=d9d5245ca4f43516c2eb288206a378840ac3991f72d944c28fa2201c9d0fed29 (778 L), real-size KERNEL.ELF 2,203,648 B 6-PHDR (5 PT_LOAD + PT_GNU_STACK) sha256=eeafce4caecd83eae66bd01e3aab85fd1268e65fa00551569c59ac4e4a125b9c (kelf 0 5 2 1062, espsha 0, kload 1 5 2 1, boot 1 1 0 2203648 2203648, kneg 43 1 27 24 25 26 28 23 29 30 31 42 7 8 40), INITRD.IMG 4,194,304 B sha256=d6b734cd2581e7fccc799deeca2267ab031370be8355002f02527277935eaf28 (initrd 1 0 4194304 4194304 0), bio/bio2/dp exact, handoff 1, QMP halt RIP=0x10104b RSP=0x11b000 RAX=0x414955454f534f4b RDI=0xd7d9a00 dver=1 bssZero=true (77,824 B) highBssZero=true (2,097,152 B); pre-merge 12-module baseline (303,104 B, sha256=4b9900aa54e91316d0b6c557e46b7cf6ce53a313f79c2ebf83c1d811aa67cdc3): 18/18 live neg controls, 15/15 built-in kneg, 4/4 compile-time (E7107, 3x E6015), 10/10 mutants killed (M20-M29, incl. M22-elf-skip-bss-zero caught by QMP); local-changes.json uniquePaths=1956 (added=1511, files=445; PR body reported 1955 pre-rebase), check-libraries 1360 origins, static-ratchets 7/7; caught OVMF 2024.02 0x400000..0x44e000 EfiLoaderCode collision with kernel/linker.ld .high_bss fail-closed with EFI_NOT_FOUND (14, kload 0 3 1 1 14 4194304, handoff 0) — follow-up is relocatable/DYNAMIC_BASE or high ImageBase in Amu x86_64-aiueos-uefi-v1; KOTOBA-1129, ADR 0400 E7107, native-ci-inputs.json untouched; amu#2080 MERGED e6aa4c7d7845e05dc93901a720fd221113da47de (2027-01-02T11:13:11Z, KOTOBA-1045/KOTOBA-1048, item:1962, uncounted, zero score change): fixes 0x400000 EfiLoaderCode vs AIUEOS kernel/linker.ld .high_bss collision caught by kotoba#1549 on OVMF 2024.02 KVM by raising xo-efi-pack PE32+ EFI ImageBase 0x00400000 -> 0x05000000 (80 MiB) in seed/74-x86_64-aiueos-object.kotoba:2503 (3484 L preserved, seed/84-aiueos-boot.kotoba eb-image-base untouched, zero non-UEFI impact, clears kernel/linker.ld [0x100000,0x800000), eb-admit? [0x100000,0x1000000), and 64 MiB elf.kotoba cap [0x100000,0x4100000)); PASS_ALL_PINS_FIXED_POINT after 1 round(s) (F1=F2 Mac container 3c246488f3ea1bf952d94d8e319a5e2589586d19ca0bbf5f5dd7dbc76ff1d33c, root 057f61af06b1e677127d83027d22a7cec856157b12c5654d48274d3bc2d5aaf5, fullSource ae36330181f603a69349b61f8195cacc4466f0d61225c12cbb1cae295b334f13, CLI 0e2e7d574cbc14e1d15b7d21c3cf29ec804d5290c7a7652ceefc238a6500fc08, aarch64-linux-static-root e2976522a6eabce6465dc44e0f2cc10ae8e3d21af0a0d6c5fd602cd079f1f700, amu-linux-x86_64 3f38f8683727c499fcbca5ba0bd257827bdd37d4a6fc60be9eb3dbc7d91d28db, Core G1=G2=G3 4c11d0a8a9c6 unchanged); amu-uefi-application.test.mts 4/4 PASS (40.3 s, IMAGE_BASE_OK + HIGH_BSS_OK live on gad@gad OVMF 2024.02 KVM), amu-wave7-engineering.test.mts PE32+ EFI application 1/1 PASS (12.3 s); real-size 2,203,648 B 6-PHDR KERNEL.ELF (ph[3] .high_bss @ 0x400000..0x600000, sha256=31317268096ca3f7b2cdfb6bba15d66ba3df11e995efb6b15e8e7f34fc391754) + 13-mod BOOTX64.EFI (346,624 B, sha256=d3b17247cc2f0de9cf5e18e1e03dd06c52b3bd08706ad0474dca983da3ef6ced) -> OVMF_KERNEL_HANDOFF_OK (rip=0x000000000010104b rax=0x414955454f534f4b rdi=0x000000000d7d9a00 dver=1 initrd=0xd7da000/4194304 bssZero=true highBssZero=true, 14/14 neg, 15/15 kneg; aosp_avb2_ab.kotoba skipped in scratch subset); static-ratchets 7/7 (10/10 tests), receipt_privacy Findings {} (558 custody pins), evidence.py check PASS (19744 files, 132.3 MB), zero ADR 0400/secrets/.sh/.mjs; kotoba#1550 MERGED 71b3e824ceb15a6c0f4e1cb76111cddf0210a96e (2027-01-02T11:48:53Z, KOTOBA-1045/KOTOBA-1048, item:1964, uncounted, zero score change): 14th pure-Kotoba UEFI module lib/kotoba.aiueos/os/aiueos/kotoba/aiueos/uefi/avb2_ab.kotoba (499 L) wired live into BOOTX64.EFI (loader-firmware.kotoba 782 L, handoff-pre gated on live-avb-ok == 1) on pinned amu 4ca9a625ac38b53ef312ce60d9d8c11c724257a6; parses AOSP avbtool 1.4.0 AIUEAB01 (fixtures/avb2-ab-disk.img 53,248 B), validates/recomputes BCAB IEEE 802.3 CRC-32 via unmodified model_slots/crc32-range, shared vbmeta-layout-reason & vbmeta-policy-reason (refuses alg=0 clause 5, flags!=0 clause 6, rb<floor clause 7, bad bounds 8..9), streaming SHA-256 via unmodified sha256_stream (auth_hash clause 20, descriptor.digest clause 25); live A/B fallback (slot_a floor=2 -> 512, A->B floor=3 -> 66305, mark_successful B -> 398, both fail floor=4 -> -1450 with valid BCAB CRC-32); KOTOBA-1129 zero-key audit PASS (sig-trust-gate delegates to ugate/update-reason, zero embedded keys in all 14 modules & BOOTX64.EFI); gad@gad OVMF 2024.02 KVM: BOOTX64.EFI 422,912 B sha256=6b36303d25c696637bff9918a468ed11c1a30bf151ed20b2f4abf0b9eadf172b, aiueos-uefi-avb2-ab.test.mts 1/1 PASS (107.9 s, avb2 1 0 53248 53248 0 0 0 0 17 512 66305 -1450 398 1, avb2pol 1 2 5 0 5 6 2, handoff 1, zero xstat), 10/10 live neg controls (handoff=0), 8/8 live mutants killed (M30-M37), aiueos-uefi-pe32-boot.test.mts 14-mod dual-ISA aosp_avb2_ab.kotoba PASS (x86_64 18,486 B, aarch64 14,932 B) + QMP handoff (RIP=0x10104b, RAX=0x414955454f534f4b, bssZero=true, highBssZero=true) + 18/18 neg + 4/4 compile refusals; PASS_SOURCE_PIN_AUDIT (added=1512, files=445, uniquePaths=1957), check-libraries (1360 pinned origins, 28499 imported files), static-ratchets 7/7 (native-ci-inputs.json & awaiFs/native-inputs.json untouched, amu#2080 safe); honest remaining blockers: production RSA/PQ trust anchor for BOOTX64.EFI (KOTOBA-1129 fail-closed; RSA-2048 test-key isolated in M3 o1_avb_rsa2048.kotoba), persistent NVMe/GPT misc writeback across reboots, and physical 7735HS P5 hardware verification; os-uefi-pe32-boot stays open (pending production RSA/PQ trust anchor KOTOBA-1129, persistent NVMe/GPT misc writeback, and 7735HS P5 hardware verification); physicalScorePct=0, strictHardwareVerified=false, hardwareGateScore=0, hardwareDrivers<=15", extraPrereqs: ["amu-x86-uefi-pe32-application"] },
  { id: "os-cfree-pmm-vmm", title: "C-free PMM / VMM / W^X paging", surfaces: ["l2-pmm-vmm-wx-paging"], lockFiles: [OS_LOCK], state: "open", stateRef: "constraint aiueos-c-tcb-62392-loc; kotoba#1451 MERGED caf7aa3c079f777f18efa5a454e199367ab45f13 (2026-12-22T07:55:37Z; C-free PMM/VMM paging slice, gad KVM exit 85 checks=182, 12/12 mutants trapped, sha256 181d270120d9458f23c8367cf8e5527e88e5f4c6e71922aae7177ed08ecbe362), on a base containing kotoba#1450 e1ae98a781b8b19ce40f40b4b2bf7e6f7169c295 (GHSA-941 rework, supersedes #1333 CLOSED); KOTOBA-296 physical 0 maintained; kotoba#1485 MERGED c0bb0c1b3f5cf86ec6df26036aa87a59ec243220 (2026-12-29T07:18:08Z; live .bss-backed C-free PMM/VMM/PTE/CoW engine native/o1_pmm_vmm_live.kotoba 8 exports / 16 KiB static .bss on M3 boot path, zero C and zero new asm with m3_entry.S untouched at 210/220 lines; gad KVM exit 85 checks=206, 602,512 B, 99.83% Kotoba .text, sha256 6efc4f565c351353d02936b25081dc63a29baa3fe6e3f9b2dca695a2c6dcb49e, 14/14 mutants trapped, macOS merge queue green; x86_64-only today due to aarch64 E2101 on kernel-fence-full and C-TCB kernel path still present; 2027-01-02 update: amu#2078 4ca9a625ac38 + kotoba#1539 e12671e9a335 resolved kernel-fence-full via dmb ld/st/sy so o1_pmm_vmm_live now compiles & matches X64/A64 live on gad@gad [31,777 B], 14/14 live .bss engines dual-ISA PASS, while C-TCB kernel path remains present); partial slice only, so the lever stays open with no score counted for the unmerged remainder" },
  // The handoff's "syscall/VFS/SMP" lever is two nodes: the OaC makes l3-vfs depend on
  // l2-storage-net, which depends on l2-sched, so one node would be a cycle.
  { id: "os-smp-sched-syscall", title: "Preemptive SMP scheduler and the Linux syscall ABI", surfaces: ["l2-preemptive-sched-smp-irq", "l3-linux-syscall-compat"], lockFiles: [OS_LOCK], state: "in-progress", stateRef: "handoff msg_aa1d05ba940d (2026-12-18); kotoba#1466 merged 80c00a4bb1cd9f5984175f7047e314f7b1ecb32e (2026-12-24, aiueos#108: kernel/scheduler.c keeps lock holder running while APIC LVT timer is masked, verified by AIUEOS_PENDING_TICK_SMOKE=1 -> AIUEOS_UEFI_SMOKE_OK exit 0; C-TCB kernel path only, no C-free/strict bp credit); kotoba#1486 MERGED b2568c8ac24b25c0cbf116c68f2a314ae62c2ecf (2026-12-29T08:13:02Z; pure-Kotoba live .bss-backed os-smp-sched-syscall engine native/o1_smp_sched_live.kotoba, 8 exports / 12 KiB static .bss, M3 stage bit 13, 41 new checks -> checks=247, 676,864 B, 99.85% Kotoba .text, sha256 8f88ed50848c63c3988549627b4cf50a39e102c0271b3975848773d4e943f868, no-NIC exit=87, 16/16 mutants trapped, sonzai-aiueos-driver synced to 16 mutants, zero C/asm edits with m3_entry.S untouched at 210/220 lines; x86_64-only on Amu e7d3786b due to aarch64 E7102 detail 1 and local macOS TCG retains pre-existing vec 14; C-TCB kernel path still present, so lever stays in-progress/partial with zero score change and KOTOBA-296 physicalScorePct=0)", heldBy: OS_LANE, covers: ["syscall/VFS/SMP sched: SMP + syscall"] },
  { id: "os-vfs-proc-sys-dev", title: "/proc /sys /dev VFS (after the block drivers, per the OaC)", surfaces: ["l3-vfs-proc-sys-dev-fs"], lockFiles: [OS_LOCK], state: "in-progress", stateRef: "handoff msg_aa1d05ba940d (2026-12-18); kotoba#1492 MERGED e8b3b1ba395afea38b5d87771ee373f2a6c5484e (2026-12-29T15:11:15Z; pure-Kotoba live .bss-backed os-vfs-proc-sys-dev engine, stage bit 16, checks=377, 879,504 B, bss_end=0x1f1000 / 60.00 KiB headroom, 99.88% Kotoba .text, 22/22 mutants trapped on gad KVM, sonzai CID bafyreiaahab3fvqqymybge6v674lt4lggifedtwu6up3ilyg7oskrw6bj4; partial slice, lever stays in-progress with zero score change and KOTOBA-296 physicalScorePct=0); kotoba#1551 MERGED 4266929b412327d702ffe8872b030b6862d460f4 (2027-01-02T11:48:53Z, KOTOBA-1048, uncounted, zero score change): Dual-ISA pure-Kotoba FAT32 FS o1_fat32_fs.kotoba (5 exports, x86_64 40,201 B / .text 38,476 B sha256=31427cc8e279dfbeef1293dc2c489c79c2566cb5118c953066895f5480c6a810, aarch64 30,445 B / .text 28,096 B sha256=57f9784634578cba9dc29c427602d1ae9f33783ee7d83b8f46d5ab664ef92919) + o1_virtio_blk_fat32_harness.kotoba (16 externs, reused o1_virtio_blk_driver.o, KERNEL.ELF 142,296 B sha256=8ad4c130a47da7f49f675c104b328f8660eb6c7cf7c9dd9a69d6d4b0e595c663) mounted live on 36 MiB mkfs.vfat -F 32 -s 1 raw disk via gad@gad KVM: exit 85 (rc=171, AIUEOS_O1_FAT32_OK h=-4783805317865486098 out=1003868545406041346 fl=1), host fsck.vfat -n exit 0 (3 files, 6/72562 clusters, FAT1==FAT2 across all 567 sectors, HELLO.TXT 1300 B sha256=5ec4eb4eeae5f8cc817a497f618d0098ed125c5381b12643ef45efd60c724f1f, OUT.TXT 700 B sha256=26e81303f0bed3a3c008eb918d9c88416f5fa3cccbacc7a7add5c70c38c60548), 8/8 fail-closed negatives (qexit 87), 8/8 live mutants killed, PASS_SOURCE_PIN_AUDIT; os-vfs-proc-sys-dev stays in-progress with physicalScorePct=0, strictHardwareVerified=false, hardwareGateScore=0", heldBy: OS_LANE, covers: ["syscall/VFS/SMP sched: VFS"] },
  { id: "os-virtio-e1000e", title: "virtio / e1000e storage, net, GPU and input drivers on KVM (capped at hardwareDrivers 15 by KOTOBA-296)", surfaces: ["l2-storage-net-block-drivers", "l2-gpu-input-audio-drivers"], lockFiles: [OS_LOCK], state: "in-progress", stateRef: "kotoba#1438 (52d9e236c2c6b989ad12d7ce0d7da1cd0fb1a073): C-free Kotoba e1000e NIC driver on the M3 boot path, gad KVM + TCG (hardwareDrivers 14 -> 15, the KOTOBA-296 cap); virtio, storage, GPU and input drivers open; kotoba#1533 MERGED d11688b04e27e69b7c60c0c06438c560817187a5 (2027-01-02T07:04:48Z, KOTOBA-1045, item:1897, uncounted, zero score change): standalone pure-Kotoba modern virtio-blk (1af4:1042) driver + boot harness (m3_entry.S/m3_kernel.ld unchanged, zero new C/asm, pinned Amu 2d0978c2e6fb); gad@gad KVM VIRTIO_BLK_TEST.ELF (68,160 B, sha256 77be9aa5d1a602a96e71062f20adf362d9446feed730ebc870ce1a10fcc809e1, strict W^X) exit 85 AIUEOS_O1_VIRTIO_BLK_OK cap=64 fnv0/fnv7 checks=17, 4/4 negative controls exit 87, 7/7 mutants killed (6 rc=87, skip-bar-ram-guard rc=89 EXC vec=6), harness Dual-ISA pass / driver aarch64 E2101 kernel-out-u32, pin audit PASS, unit tests 2/2; amu#2078 4ca9a625ac38 + kotoba#1539 e12671e9a335 keep o1_e1000e_driver honestly fail-closed on aarch64 (o1_e1000e_driver.kotoba:51:12 E2101 kernel-out-u32 for legacy PCI Type 1 I/O ports 0xcf8/0xcfc; no fake stub lowering); hardwareDrivers<=15 (KOTOBA-296); kotoba#1540 MERGED 7556dba0ac6870c2388041c7607ff7be489e7e76 (2027-01-02T08:44:35Z, KOTOBA-1048, uncounted, zero score change): standalone C-free pure-Kotoba modern virtio-blk (1af4:1042) VIRTIO_BLK_T_OUT write + VIRTIO_BLK_T_FLUSH flush + RO/flush feature negotiation via 8th export o1_virtio_blk_op (XO-MAX-EXPORTS=8, harness 13 externs); gad@gad KVM VIRTIO_BLK_TEST.ELF 96,872 B sha256=2014255fe760b290b097c3875b1be2be7717d2905e07357408cf68629b782c51 rc=85 checks=38, exact host raw disk SHA-256 61b59f28b6db439d161a1fbf95319a9cfbb2f26212ead6742c276597b14f9c11 (sector 15 only), 6/6 fail-closed negatives rc=87, 15/16 live mutants killed (skip-flush-feature-check survived honestly because QEMU executes flush without negotiated feature), verify-o1-virtio-blk.test.mts 3/3, PASS_SOURCE_PIN_AUDIT uniquePaths=1943, driver aarch64 honest E2101 kernel-out-u32; kotoba#1541 MERGED 3bc952665510bb9c7c6be9aa30cd060a212039b7 (2027-01-02T08:44:36Z, KOTOBA-1048, uncounted, zero score change): pure-Kotoba Dual-ISA admission/queue-plan contracts o1_native_dma (2 exports), o1_nvme_admit (8), o1_ethernet_admit (2), o1_xhci_admit (8) + TS verifier; 8/8 Dual-ISA ET_REL, 4/4 kernel-object checks, 715/715 live differential parity vs compiled C oracle (nvme.c, ethernet.c, xhci.c, native_dma.h), 8/8 mutants killed, 2/2 node tests, PASS_SOURCE_PIN_AUDIT uniquePaths=1943; kotoba#1546 MERGED b1e77001ab7a31c4a4e77fc182c2a7c38554a853 (2027-01-02T08:54:07Z, KOTOBA-1048, uncounted, zero score change): standalone pure-Kotoba modern virtio-net (1af4:1041) driver (55,293 B ET_REL) + Dual-ISA harness (kernel_vnet.elf 80,432 B); gad@gad KVM real ARP exchange rc=85 MAC 52:54:00:12:34:56 GW 52:55:0a:00:02:02 checks=18, 7/7 negatives rc=87, 8/8 mutants killed, 2/2 node tests, PASS_SOURCE_PIN_AUDIT (1947 uniquePaths); kotoba#1552 MERGED 80bbbf4c951c6192589cd04b91364ab20b454f9c (2027-01-02T11:48:53Z, KOTOBA-1048, uncounted, zero score change): pure-Kotoba modern virtio-gpu (1af4:1050) 2D scanout driver o1_virtio_gpu_driver.kotoba (8 exports, 64,215 B / .text=62,252 B, driver aarch64 honest E2101 kernel-out-u32 line 110) + Dual-ISA harness o1_virtio_gpu_harness.kotoba (13 externs, x86_64 18,858 B / aarch64 15,446 B, KERNEL_VGPU.ELF 92,784 B sha256=251bd94c69198dd73bc0389b58bad073e6c20e56fb6fe7c938921a5ee8fed989); gad@gad KVM rc=85 (AIUEOS_O1_VIRTIO_GPU_OK w=128 h=128 fnv=-5094179335293699035 checks=26), QMP screendump 128x128 RGB exact match (exactMismatches=0, rgbSha256=f8ddcebdc4ef261fb957ed48b51f09151c6a158503e42e4970c9102bee706b9f, ppmSha256=b5000c097be6538a6f35e24c4123bc5de05005b4f12ae433a3cc417cc3d913be), 8/8 negatives rc=87, 10/10 live mutants killed (incl. QMP-only corrupt-pixel-pattern kill rgbSha=faea8f10af191cf6), verify-o1-virtio-gpu.test.mts 2/2, PASS_SOURCE_PIN_AUDIT (files=445, added=1511, uniquePaths=1956); os-virtio-e1000e stays in-progress; physicalScorePct=0, strictHardwareVerified=false, hardwareGateScore=0, hardwareDrivers<=15", heldBy: OS_LANE },
  { id: "os-binder-ashmem", title: "Binder IPC driver and ashmem / dma-buf", surfaces: ["l4-binder-ipc-driver", "l4-ashmem-dmabuf-shared-mem"], lockFiles: [OS_LOCK], state: "in-progress", stateRef: "unblocked by kotoba#1437; handoff msg_aa1d05ba940d; kotoba#1487 MERGED 81e2bfcf85dc157b339d04c9f9d7b7e6fceb31c1 (2026-12-29T09:47:54Z; pure-Kotoba live .bss-backed os-binder-ashmem engine native/o1_binder_ashmem_live.kotoba, 8 exports / 12 KiB static .bss, M3 stage bit 14, 40 new checks -> checks=287, 759,432 B, aiueos_m3_bss_end=0x1cfb00, 99.86% Kotoba .text, sha256 3d48fb13e0a67c4fd9b4d82863cb06cd20dcd3c256c48c7e2fe57a46f51b99da, no-NIC exit=87, 18/18 mutants trapped, sonzai-aiueos-driver synced to 18 mutants CID bafyreihm4wdtadnjb35qsiwsmeybvk6qcc4f5pj2pvtivrj2eatvjllfly, Dual-ISA O1 3/3 pass, zero C/asm edits with m3_entry.S untouched at 210/220 lines; x86_64-only on Amu e7d3786b due to aarch64 E7102 detail 1 and local macOS TCG retains pre-existing vec 14; C-TCB kernel path still present, so lever stays in-progress/partial with zero score change and KOTOBA-296 physicalScorePct=0); kotoba#1555 MERGED 573bbed82750c1a9ff8d963fec64516b0e3add7b (2027-01-02T12:03:48Z, KOTOBA-1049, uncounted, zero score change): Dual-ISA pure-Kotoba Binder wire transaction + Ashmem monotonic-seal + kotoba.grant 5-way default-deny bridge o1_binder_grant_engine.kotoba (8 exports, src sha256=d995f5a20632a534b65d457f3977b45638d12c571bf07cee19fa3ecca061316e, x86_64 119,807 B / .text=118,617 B sha256=96afb2b595f54464ecdcd9dfe8f944bc9153529e415a277d155e9f26dd8a5daa, aarch64 88,982 B / .text=87,596 B sha256=db7f6fb085a137b2ee8390855390682e136936a665ed0cc5af6b152c58a09e19); live multi-process RPC parity HARNESS_SUMMARY checks=65 fails=0, 19 negative controls, 8/8 live mutants killed, verify-o1-binder-grant.test.mts 2/2, 7/7 static ratchets, PASS_SOURCE_PIN_AUDIT (added=1511, files=445, uniquePaths=1956); os-binder-ashmem stays in-progress with physicalScorePct=0, strictHardwareVerified=false, hardwareGateScore=0", heldBy: OS_LANE },
  { id: "os-avb2-ab-kvm", title: "AVB 2.0 verified boot and A/B OTA recovery on KVM", surfaces: ["l1-avb2-verified-boot", "l1-ab-ota-recovery"], lockFiles: [OS_LOCK], state: "in-progress", stateRef: "stopped 2026-12-18 on the route's prerequisites (os-uefi-pe32-boot -> amu nodes); fixture and trusted-key RSA object kept on kotoba branch feat/kotoba-1045-o1-avb2-ab, not booted; kotoba#1497 MERGED c52c6ac4aa02e2c8a17d4ad0a249bb415616d803 (2026-12-29T22:11:20Z; pure-Kotoba live .bss-backed os-avb2-ab-kvm engine, stage bit 17, checks=398, 929,712 B, 99.89% Kotoba .text, bss_end=0x1ff000 / 4.00 KiB headroom, 24/24 mutants trapped on gad KVM, 6/6 tampered/missing disk negative controls trapped; partial slice, lever stays in-progress with zero score change and KOTOBA-296 physicalScorePct=0); kotoba#1504 MERGED e97acec935e6985964d1b68d95c0e457ac46ca47 (2026-12-31T20:13:35Z, uncounted, zero score change): M3 and UEFI ceilings raised from 2 MiB to 4 MiB, clearing the 4.00 KiB .bss / 3,792 B ELF ceiling bottleneck for further pure-Kotoba kernel stages (lever stays in-progress, physicalScorePct=0); kotoba#1550 MERGED 71b3e824ceb15a6c0f4e1cb76111cddf0210a96e (2027-01-02T11:48:53Z, KOTOBA-1045/KOTOBA-1048, item:1964, uncounted, zero score change): 14th pure-Kotoba UEFI module lib/kotoba.aiueos/os/aiueos/kotoba/aiueos/uefi/avb2_ab.kotoba (499 L) wired live into BOOTX64.EFI (loader-firmware.kotoba 782 L, handoff-pre gated on live-avb-ok == 1) on pinned amu 4ca9a625ac38b53ef312ce60d9d8c11c724257a6; parses AOSP avbtool 1.4.0 AIUEAB01 (fixtures/avb2-ab-disk.img 53,248 B), validates/recomputes BCAB IEEE 802.3 CRC-32 via unmodified model_slots/crc32-range, shared vbmeta-layout-reason & vbmeta-policy-reason (refuses alg=0 clause 5, flags!=0 clause 6, rb<floor clause 7, bad bounds 8..9), streaming SHA-256 via unmodified sha256_stream (auth_hash clause 20, descriptor.digest clause 25); live A/B fallback (slot_a floor=2 -> 512, A->B floor=3 -> 66305, mark_successful B -> 398, both fail floor=4 -> -1450 with valid BCAB CRC-32); KOTOBA-1129 zero-key audit PASS (sig-trust-gate delegates to ugate/update-reason, zero embedded keys in all 14 modules & BOOTX64.EFI); gad@gad OVMF 2024.02 KVM: BOOTX64.EFI 422,912 B sha256=6b36303d25c696637bff9918a468ed11c1a30bf151ed20b2f4abf0b9eadf172b, aiueos-uefi-avb2-ab.test.mts 1/1 PASS (107.9 s, avb2 1 0 53248 53248 0 0 0 0 17 512 66305 -1450 398 1, avb2pol 1 2 5 0 5 6 2, handoff 1, zero xstat), 10/10 live neg controls (handoff=0), 8/8 live mutants killed (M30-M37), aiueos-uefi-pe32-boot.test.mts 14-mod dual-ISA aosp_avb2_ab.kotoba PASS (x86_64 18,486 B, aarch64 14,932 B) + QMP handoff (RIP=0x10104b, RAX=0x414955454f534f4b, bssZero=true, highBssZero=true) + 18/18 neg + 4/4 compile refusals; PASS_SOURCE_PIN_AUDIT (added=1512, files=445, uniquePaths=1957), check-libraries (1360 pinned origins, 28499 imported files), static-ratchets 7/7 (native-ci-inputs.json & awaiFs/native-inputs.json untouched, amu#2080 safe); honest remaining blockers: production RSA/PQ trust anchor for BOOTX64.EFI (KOTOBA-1129 fail-closed; RSA-2048 test-key isolated in M3 o1_avb_rsa2048.kotoba), persistent NVMe/GPT misc writeback across reboots, and physical 7735HS P5 hardware verification; os-avb2-ab-kvm stays in-progress (pending production RSA/PQ trust anchor KOTOBA-1129, persistent NVMe/GPT misc writeback, and 7735HS P5 hardware verification); physicalScorePct=0, strictHardwareVerified=false, hardwareGateScore=0, hardwareDrivers<=15", heldBy: OS_LANE },
  { id: "os-init-netstack", title: "Android init.rc and network stack", surfaces: ["l3-android-init-rc-netstack"], lockFiles: [OS_LOCK], state: "open", stateRef: "aiueos#561 (be55dec4a5465bee051ee66ecc9287648d1e4f67, 2026-12-29T13:57:47Z, uncounted, proposal-only, zero external disclosure & zero advisory state mutation): Wave 4 10-GHSA triage audit receipt docs/evidence/aiueos-ghsa-triage-20261229.json (SHA-256 aa2c8d9426f888c3df5028aefa21e371b9c963fd61b0a6ff36a0e818b1fe3603, receiptCid bafyreidmltgufaqagwhru3f6csr6adt67cerncii3zxyine5dwzrwq3wvm) confirms 0 live in aiueos, 1 fixed upstream (GHSA-ggpq-3qpq-qpjq, kotoba#1036), and 9 still live upstream in kotoba-lang/kotoba (High 3 TLS 1.3, Medium 4 DHCP/TCP/DNS/ECDSA, Low 2 WM/Virtio); requiresOwnerDisclosureGate=true, physicalScorePct=0; upstream remediation MERGED on kotoba-lang/kotoba: kotoba#1493 (7762b59a859c6ea0b9081e7d862f7ed53f4e275d, 2026-12-29T16:34:38Z, TLS 1.3 Security PR A: VULN-001/002/006/009 + VULN-010 hygiene, 72/72 host+QEMU, KERNEL.ELF=2,092,768 B, repro 136/27, gad KVM exit=85) & kotoba#1495 (92b370caa9d1ec16a75221d2743cf3d78a3701d5, 2026-12-29T19:47:14Z, Security PR B: VULN-003/004/005/007/008, KERNEL.ELF=2,093,360 B, 6/6 merge_group green; ALL 10/10 aiueos#561 GHSAs now code-fixed, external disclosure remains owner-gated, zero score change); kotoba#1502 MERGED 350208366ddb0b55d7ec9612145132d76c1c7634 (2026-12-31T19:23:03Z, uncounted, zero score change): aiueos#144 CLOSED — forbid-effects derived from imports & grant.net/allow-url? enforced fail-closed in provider.http/object-transport; kotoba#1506 MERGED ae4fc53f63f4ed6ac282eea20375e126dcf7b0cb (2026-12-31T21:01:45Z, uncounted, zero score change): os-init-netstack live .bss-backed pure-Kotoba PID 1 init supervisor, write-once ro.* store, Green-Cross default-egress-off, SSRF/metadata block, privileged-port guard, monotonic-generation loopback TCP/UDP engine (stage bit 18, requiredMask=524287, 57 checks, total checks=455, 987,744 B, SHA-256 b321484071c38fdd18303b28f1d3a848b1a1edc83b5526b13d16fcbb68f69771, bss_end=0x210000 with 1,984.00 KiB headroom below 0x400000, 99.90% pure-Kotoba .text, 26/26 mutants trapped on gad KVM, no-NIC exit=87, sonzai CID bafyreibaxkahve5wuy2ybbv3qkok2443uazwasctm7imy43udlkuqvxahe, zero C/asm edits; partial slice, lever stays open with zero score change and physicalScorePct=0); kotoba#1554 MERGED 0c2eb64d602052b9603b7acad99a574bc23af89b (2027-01-02T12:03:31Z, KOTOBA-1048, uncounted, zero score change): Dual-ISA pure-Kotoba IPv4/DHCP/ARP/ICMP/UDP stack o1_netstack_tcpip.kotoba (8 exports, x86_64 77,088 B / .text=75,873 B sha256=d9cca857e164c6e0130e21555120b4e98cf1deea58bdd3fb7a04738c85fe0671, aarch64 55,879 B / .text=54,472 B sha256=89f41a19f81965627e867d1953a822fd02b9281a1e03101fc9dc43f9185f60b9) + o1_virtio_net_raw.kotoba (2 exports, 51,031 B sha256=9bf565c0dff5ce84e70e0eef0ac9151c9d98f46f8460b99f00e2e0818ea0f864) + o1_virtio_net_tcpip_harness.kotoba (16 externs, 42,789 B, KERNEL_NETSTACK.ELF 232,688 B sha256=f43ef76511cbcd8a468125cef05471f7526d7ae2b5c0846d60f22f0efd72fb4b) reusing #1546 o1_virtio_net_driver.o (55,293 B untouched); gad@gad KVM restrict=on egress-off live DHCP 4-way / ARP / ICMP Echo round-trip POS_RC=85 (AIUEOS_O1_NETSTACK_OK ip=10.0.2.15 gw=10.0.2.2 dns=10.0.2.3 mac=52:55:0a:00:02:02 icmp_seq=7 checks=42, pcap-confirmed; libslirp 4.7.0 restrict=on omits DHCP opt 3/6 and drops DNS 10.0.2.3:53 as UDP_PROBE=DROP), -nic none NONIC_RC=87, 18/18 negatives, 10/10 live mutants killed, verify-o1-virtio-net-tcpip.test.mts 2/2, PASS_SOURCE_PIN_AUDIT (files=445, added=1511, uniquePaths=1956); os-init-netstack stays open with physicalScorePct=0, strictHardwareVerified=false, hardwareGateScore=0" },
  { id: "os-selinux-keymint", title: "SELinux grant bridge and Keystore / KeyMint (software, KVM)", surfaces: ["l4-selinux-grant-bridge", "l4-keystore-keymint-trusty"], lockFiles: [OS_LOCK], state: "open", stateRef: "TEE KeyMint on 7735HS stays with the P5 gate; kotoba#1489 MERGED d3ce9ee6795c7ebe57bf6f52d143acfd1d383b49 (2026-12-29T12:50:28Z; pure-Kotoba live .bss-backed os-selinux-keymint engine native/o1_selinux_keymint_live.kotoba, 45,827 B / 8 exports / 8 KiB static .bss, M3 stage bit 15, 42 new checks -> checks=329, 817,432 B, aiueos_m3_bss_end=0x1dfb00, 99.88% Kotoba .text, sha256 c4221f33e76bb8c2b003a564f3636687d3afc73bcbf930385ec89c44e82dba55, no-NIC exit=87, 20/20 mutants trapped, sonzai-aiueos-driver synced to 20 mutants CID bafyreif7je5ai6ag7oxm7movizeouzsxizp7nm3ksz5f6jd44exqjvne7u, Dual-ISA O1 3/3 pass, zero C/asm edits with m3_entry.S untouched at 210/220 lines; x86_64-only on Amu e7d3786b due to aarch64 E7102 detail 1 and local macOS TCG retains pre-existing vec 14; software KVM model only with C-TCB kernel path still present and TEE KeyMint on 7735HS owner/P5 gated, so lever stays open/partial with zero score change and KOTOBA-296 physicalScorePct=0)" },
  { id: "os-bionic-linker", title: "Bionic libc ABI, dynamic linker namespaces and user-space dynamic ELF", surfaces: ["l0-amu-dynamic-elf-pic", "l6-bionic-libc-musl-abi", "l6-dynamic-linker-namespace"], lockFiles: [OS_LOCK], state: "open", stateRef: "constraint amu-static-elf-only; kotoba#1508 MERGED 1c09c09de6268972336a3f0e2c5483709af57ac8 (2026-12-31T21:45:05Z, uncounted, zero score change): os-bionic-linker live .bss-backed pure-Kotoba engine on stage bit 19 (59 checks, total checks=514, ELF 1,049,840 B SHA-256 ed441bb1ce91bb7c93f03796d7b125f3cd99ed72504999e00ffd4583e2c94171, bss_end=0x221000 with 1,916.00 KiB headroom below 0x400000, 99.90% pure-Kotoba .text, 28/28 mutants trapped on gad@gad KVM, no-NIC exit=87, Dual-ISA O1 3/3, static-ratchets 7/7, sonzai CID bafyreibkoosyksx6o6oe4s6rf5ppai5cdhsth2t3wa22ujzw5cikiwr7oi, zero C/asm edits; partial slice, lever stays open with zero score change and physicalScorePct=0); kotoba#1553 MERGED bd9301e2b51cf66283d97cd49ce6faa840145a4b (2027-01-02T12:03:31Z, KOTOBA-1048/KOTOBA-1050, uncounted, zero score change): Dual-ISA pure-Kotoba dynamic ELF64 loader & PT_DYNAMIC/DT_RELA relocator o1_elf_dyn_linker.kotoba (8 exports, x86_64 53,702 B / .text=52,158 B sha256=d44bb10ec662b1ba277c8d28feecfa6c6131a85fe9f641bee63e8545d0cf3c1e, aarch64 39,568 B / .text=37,756 B sha256=e54980d5d703d4d0fde6083d817ff9f5afb301eb74dd85a02c526a41982df11c) + o1_elf_dyn_linker_harness.kotoba (42,211 B, kernel.elf sha256=05cadd370d0422179213962002205b3df84f4fd8134fc4af7340f30648e4eadb); relocated real GCC 13.3.0 / GNU ld 2.42 ET_DYN .so (12,304 B, sha256=10c519a457cee2d02eb46ad1a911cf567ad48731ff2abfa4de00d6ed068dd967) to base 0xC0000000 with strict W^X 4-level CR3 page tables (R-X/R--/RW-, zero RWX) and executed live on gad@gad KVM exit 85 (AIUEOS_O1_ELF_DYN_OK base=3221225472 fn=3221229712 msg=3221233664 csum=-1089651837372554456 checks=29), 16/16 negatives, 8/8 live mutants killed, AIUEOS_KOTOBA_OBJECT_OK, PASS_SOURCE_PIN_AUDIT; os-bionic-linker stays open with physicalScorePct=0, strictHardwareVerified=false, hardwareGateScore=0" },
  { id: "os-treble-hal", title: "Treble / VINTF / AIDL, graphics-composer-audio and connectivity HALs", surfaces: ["l5-treble-vintf-aidl-infra", "l5-graphics-composer-audio-hal", "l5-connectivity-sensors-power-hal"], lockFiles: [OS_LOCK], state: "open", stateRef: "kotoba#1512 MERGED 19a58d3b7e11f1efdc960d4c523025cb5a6aeacf (2026-12-31T23:01:55Z, uncounted, zero score change): os-treble-hal live .bss-backed pure-Kotoba engine on stage bit 21 (65 checks, total checks=641, ELF 1,178,128 B SHA-256 1ec8d6472c28b1d0ae6d7aa4cafa31b88025aa1af32a9982f081eb86dec1706d, bss_end=0x244000 with 1,776.00 KiB headroom below 0x400000, 99.91% pure-Kotoba .text, 32/32 mutants trapped on gad@gad KVM, no-NIC exit=87, Dual-ISA O1 3/3, 9/9 merge_group green, sonzai CID bafyreidmw2zillf4ulxwokcheaebsvensq7nnskioa5bdoqadtwzv7wu2y, zero C/asm edits; x86_64-only under Amu 7f96480c due to aarch64 E7102 detail 1; partial slice, lever stays open with zero score change and physicalScorePct=0)" },
  { id: "os-zygote-art-apk", title: "Zygote fork, ART / DEX runtime and APK verifier", surfaces: ["l6-zygote-app-process-fork", "l7-art-dex-runtime", "l7-apk-verifier-package-installer"], lockFiles: [OS_LOCK], state: "open", stateRef: "roadmap os-o4; kotoba#1511 MERGED e6988007dac601d96957b06cdbb303137ca594d1 (2026-12-31T22:23:10Z, uncounted, zero score change): os-zygote-art-apk live .bss-backed pure-Kotoba engine on stage bit 20 (62 checks, total checks=576, ELF 1,116,040 B SHA-256 337d9a7783c78eace9db26dd6d0e212b5d0d565469593204dfeeb72be35d6d33, bss_end=0x233000 with 1,844.00 KiB headroom below 0x400000, 99.91% pure-Kotoba .text, 30/30 mutants trapped on gad@gad KVM, no-NIC exit=87, Dual-ISA O1 3/3, 9/9 merge_group green, sonzai CID bafyreibthyjfdqiqxsplogg5bavu7iuh66a23ncmp6bt6w43syk2hwrvea, zero C/asm edits; x86_64-only under Amu 7f96480c due to aarch64 E7102 detail 1; partial slice, lever stays open with zero score change and physicalScorePct=0); kotoba#1556 MERGED efe6d1f22ccdc437a90899175661b525d45b2bfd (2027-01-02T12:03:48Z, KOTOBA-1050, uncounted, zero score change): Dual-ISA pure-Kotoba DEX 035/039 register-VM + APK/ZIP reader with APK Sig Block 42 o1_dex_vm_apk.kotoba (8 exports, x86_64 99,073 B / .text=97,848 B sha256=961b4982b5a6c211508799cc563cebb949b140dd98deb31000098be04d9ad1b1, aarch64 74,761 B / .text=73,344 B sha256=12620118f52d927139a5d6edce90b8f08306aa1dddb813bf78227c3cb4609c3d); 13/13 DEX checks, 5/5 APK checks, 20/20 negatives (-3001..-3117), 10/10 live mutants killed, verify-o1-dex-vm-apk.test.mts 3/3, PASS_SOURCE_PIN_AUDIT (added=1511, files=445, uniquePaths=1956); dalvikvm64 absent on gad@gad, cross-checked against independent TS Dalvik reference oracle; os-zygote-art-apk stays open with physicalScorePct=0, strictHardwareVerified=false, hardwareGateScore=0" },
  { id: "os-webview", title: "WebView engine (Awai OS RC147 oracle runs WebView 157.0.8103.78; stock AOSP 17174557 runs 149; AIUEOS native WebView awaits amu-xg-scalar-and-legacy-provenance + kernel lane)", surfaces: ["l7-webview-browser-engine"], lockFiles: [OS_LOCK], state: "blocked", stateRef: "Awai OS RC147 oracle runs WebView 157.0.8103.78 (aiueos#558 b8fdc461e K4 8/0/0 as-booted & 8/0/0 egress-off-control); stock AOSP 17174557 runs WebView 149 < 157; AIUEOS native WebView still awaits constraint amu-xg-scalar-and-legacy-provenance and the kernel lane (uncounted); kotoba#1515 MERGED 5fc548c0678afbadbaef831e519f8b19431ee6c2 (2027-01-01T00:34:35Z, uncounted, zero score change): os-webview live .bss-backed pure-Kotoba policy/sandbox/origin/Green-Cross egress/SSRF/IPC layer on stage id wvw bit 23 (70 checks, total checks=773, ELF 1,302,296 B SHA-256 070b7f60f6c76bdb90d3c8e9074b581ff59213d0baa568a95759e64148b63b22, bss_end=0x266000 with 1,640.00 KiB headroom below 0x400000, 99.92% pure-Kotoba .text, 36/36 mutants trapped on gad@gad KVM incl. wvw-egress-default-bypass and wvw-ssrf-private-bypass, no-NIC exit=87, Dual-ISA O1 3/3, 16/16 PR + 8/9 merge_group green, sonzai CID bafyreihe2nuccyerq6ivn6ptz2y2rx6b3xhlixkgqbnmngimy27uymidsm, zero C/asm edits; x86_64-only under Amu 7f96480c due to aarch64 E7102 detail 1; freestanding M3 policy/sandbox/origin/egress/IPC layer only, not Chromium/Blink/V8, explicitly distinct from Awai OS RC147 WebView 157.0.8103.78 and stock AOSP WebView 149; lever stays blocked with zero score change and physicalScorePct=0)" },
  { id: "os-ext-native-libs", title: "Third-party native libraries", surfaces: ["l7-external-thirdparty-native-libs"], lockFiles: [OS_LOCK], state: "open", stateRef: "kotoba#1517 MERGED 5a25dca150afb361ad2740e124a2c7e3de791b50 (2027-01-01T02:15:45Z, uncounted, zero score change): final unblocked rank 29 M3 stage os-ext-native-libs live .bss-backed pure-Kotoba engine on stage id enl bit 25 (requiredMask=67108863, 65 checks, total checks=907, objects=17, exports=133, ELF 1,422,344 B SHA-256 30e1beb26edb87707bdbc9d6cd8d25c1411d8c13e338b7c679b8772d7243f7f8, bss_end=0x287000 with 1,508.00 KiB headroom below 0x400000, 99.93% pure-Kotoba .text, 40/40 mutants trapped on gad@gad KVM incl. enl-hardening-bypass and enl-seccomp-escape-bypass, KOTOBA-262 Hermes hard-deny, 7-bit ELF hardening, ADR-0093 secret guards, no-NIC exit=87, Dual-ISA O1 3/3, static-ratchets 7/7, sonzai CID bafyreiffqselfoqvq6svz2n42pdy4mjwxos7btlrfb3bah4bactt345e6q, zero C/asm edits; x86_64-only under Amu 7f96480c due to aarch64 E7102 detail 1; freestanding M3 admission & sandbox containment policy/runtime layer only, explicitly distinct from loading real third-party C/C++/Rust .so binaries; partial slice, lever stays open with zero score change and physicalScorePct=0)" },
  { id: "os-system-server", title: "SurfaceFlinger / InputFlinger, system_server, LineageOS 24 SDK extensions and system apps", surfaces: ["l8-surfaceflinger-inputflinger", "l8-system-server-ams-wms-pms", "l8-lineageos24-sdk-extensions", "l8-aosp-system-apps-providers"], lockFiles: [OS_LOCK], state: "open", stateRef: "aiueos#560 (764d9a7ff, 2026-12-29, uncounted): Gate K11 (KOTOBA-1051/1052) on isolated Awai OS RC147 Cuttlefish 127.0.0.1:6521 passed SystemServer core services (10/10, 363 total), sanitized dumpsys (5/5), SurfaceFlinger/HWC (720x1280@320dpi, 77 layers), InputFlinger (6 devices), LineageOS 24.0 (24 packages), WebView 157.0.8103.78, and SELinux Enforcing (docs/evidence/7735hs-cts-vts-k11-framework-meiji-20261229.json CID bafyreidlp4a32bvv3uasiyhhzqzoip3itc72mn74kpiv5heizune4xstci); kotoba#1513 MERGED ff2129e892b2d35fccf320159598e2a1fa46cc6a (2026-12-31T23:41:52Z, uncounted, zero score change): os-system-server live .bss-backed pure-Kotoba engine on stage id ssl bit 22 (62 checks, total checks=703, ELF 1,236,120 B SHA-256 7c96dede9973ec8deac43f81e6ccb637125504cf7294660084168eb9047c6269, bss_end=0x254000 with 1,712.00 KiB headroom below 0x400000, 99.92% pure-Kotoba .text, 34/34 mutants trapped on gad@gad KVM incl. sys-pms-dangerous-bypass and sys-wms-tapjack-bypass, no-NIC exit=87, Dual-ISA O1 3/3, 9/9 merge_group green, sonzai CID bafyreigtyf7tpg4jd4y4wvdx2zpvwr3ikjk4ngyo2adyl7af5dr6itleru, zero C/asm edits; x86_64-only under Amu 7f96480c due to aarch64 E7102 detail 1; partial slice, lever stays open with zero score change and physicalScorePct=0); AIUEOS native userspace open" },
  { id: "os-awai-apps", title: "Awai home / store apps and Manimani Bots on Awai FS", surfaces: ["l9-awai-home-store-apps", "l9-manimani-bots-awai-fs"], lockFiles: [OS_LOCK], state: "open", stateRef: "aiueos#560 (764d9a7ff, 2026-12-29, uncounted): Gate K11 (KOTOBA-1051/1052) on isolated Awai OS RC147 Cuttlefish 127.0.0.1:6521 honestly failed 4/12 checks due to missing network.awai.home, network.awai.store, network.itonami.app, and Awai FS/WNFS mounts (0 entries) in Dec 22 RC147 image (docs/evidence/7735hs-cts-vts-k11-framework-meiji-20261229.json CID bafyreidlp4a32bvv3uasiyhhzqzoip3itc72mn74kpiv5heizune4xstci); kotoba#1516 MERGED 6410575f6c21cef0696e12fa00dc06338aa28b3f (2027-01-01T01:31:11Z, uncounted, zero score change): os-awai-apps live .bss-backed pure-Kotoba M3 Awai/Meiji app admission, Gate K11 catalog, PQ-hybrid signature, Grant isolation, Home pinning & ConfirmationPolicy router on stage id awa bit 24 (69 checks, total checks=842, ELF 1,364,368 B SHA-256 465d692eef489734368d07d3d11e5a95f5ac46976112295440cf7942426e8b4c, bss_end=0x277000 with 1,572.00 KiB headroom below 0x400000, 99.93% pure-Kotoba .text, 38/38 mutants trapped on gad@gad KVM incl. awa-pq-sig-bypass and awa-grant-isolation-bypass, no-NIC exit=87, Dual-ISA O1 3/3, 16/16 PR + 9/9 merge_group green, sonzai CID bafyreib4snblgogsvhnh24c2lovph7nzpha7z7q6wrpdc43rpe3e4phc3m, zero C/asm edits; x86_64-only under Amu 7f96480c due to aarch64 E7102 detail 1; freestanding M3 policy layer only, explicitly distinct from missing RC147 Android APKs caught by Gate K11; partial slice, lever stays open with zero score change and physicalScorePct=0); stays open" },
  { id: "os-cts-vts-full", title: "Gate K: full CTS / VTS differential oracle on the Android VM", surfaces: ["l9-cts-vts-android-vm-oracle"], lockFiles: [OS_LOCK], state: "open", stateRef: "kotoba-lang#987..#989 widened subset; full run open; aiueos#554 (e8f524469, KOTOBA-1048/1049 W^X/SMP/TCB/IPC verifier), aiueos#555 (c41e2ebd0, Gate K K5-K9 widened 31/0/7 reference-only), aiueos#556 (c906c6af9, K4 Green-Cross per-network default route fail-closed), aiueos#557 (540ac5f1a, AIUEOS-subject Gate K 2 pass / 0 fail / 58 not-run, M3 markers uncounted, physicalScorePct=0); aiueos#558 (b8fdc461e237c361471f20d36a24d37ad5566bc7, 2026-12-29, uncounted, zero score change): isolated Awai OS RC147 Cuttlefish 127.0.0.1:6521 K4 8/0/0 as-booted & 8/0/0 egress-off-control with WebView 157.0.8103.78 (docs/evidence/7735hs-cts-vts-k4-green-cross-rerun-20261229.json CID bafyreidqrxqvus25qiy3vkctddw75znyi72lq5vhxzykrt4gpkxs4gc5p4; recordedReplay 6520 stays 1/1/6), K5-K9 5/5 domains 33/0/5 (K7 7/0/0, docs/evidence/7735hs-cts-vts-widened-20261229.json CID bafyreifuiv3glhv2kg3rcbhzipzd5x7j6n7acr3hykerj76ttqftomnnzi), AIUEOS-subject v2 on kotoba a6116ec6b 2/0/58 CTS/VTS + 8/0/0 separated kernel checks (countedAsCtsVts=false, docs/evidence/7735hs-cts-vts-aiueos-subject-20261229.json CID bafyreidy5tsfnateal45upqxjq6gro5luknzirwtl4fl67dshem7rdhhgy), Composite P5 23 child receipts / 31/0/5 surfaces / liveCtsVtsVerifiedSurfaceCount=17 (docs/evidence/7735hs-p5-readiness-20261216.json CID bafyreibkqppzpwn3te5s2nmpe4s6uisgfhsqg6vggcvcihnp5fodv5o3iu, physicalScorePct=0, strictHardwareVerified=false, requiresOwnerPhysicalGate=true); aiueos#559 (30006f06df763a8bbb65dc4d90c110051e2636fe, 2026-12-29, uncounted, zero score change): Gate K10 Android 17 CDD verifier on isolated Awai OS RC147 Cuttlefish 127.0.0.1:6521 (build 1797949180) 9/0/1 pass (7/7 APEX, 5/5 features, 4/4 swcodec MIMEs, GLES 196609, Seccomp=2 on system_server/com.android.systemui; StrongBox/Keymaster not-run; docs/evidence/7735hs-cts-vts-k10-cdd-20261229.json CID bafyreiaaxpipbtqhx7ljaf7hgfrwcxqhqooehgae7uenrkizzk6gdq4fym), Composite P5 24 child receipts / 31/0/5 surfaces (docs/evidence/7735hs-p5-readiness-20261216.json CID bafyreiglv5qz3wzi5j7wlveacxi6vsk4op74s5ymkohllmoaowg7hxkpy4, physicalScorePct=0, strictHardwareVerified=false, requiresOwnerPhysicalGate=true), and honest 2026-12-29 re-audit of aiueos#144/#148/#320/#406 confirming all 4 remain live in kotoba-lang/kotoba main a6116ec6b; aiueos#560 (764d9a7ff499feef40e14d607c2c1d449e7de5d9, 2026-12-29T11:32:10Z, uncounted, zero score change): Gate K11 Framework/LineageOS 24 & L9 Meiji parity verifier (KOTOBA-1051/1052) on isolated Awai OS RC147 Cuttlefish 127.0.0.1:6521 8 pass / 4 fail / 0 not-run (docs/evidence/7735hs-cts-vts-k11-framework-meiji-20261229.json CID bafyreidlp4a32bvv3uasiyhhzqzoip3itc72mn74kpiv5heizune4xstci; honestly caught missing network.awai.home, network.awai.store, network.itonami.app, and Awai FS/WNFS mounts in RC147), Composite P5 25 child receipts / 31/36 oracle surfaces (31/0/5, docs/evidence/7735hs-p5-readiness-20261216.json CID bafyreigtyx4xyt4vl4nfqvexus2lk7fvmnpev2ajvaoef44353due3mzom), 162/162 tests, 9/9 receipt checks green (physicalScorePct=0, strictHardwareVerified=false, hardwareGateScore=0, hardwareDrivers<=15, requiresOwnerPhysicalGate=true); aiueos#561 (be55dec4a5465bee051ee66ecc9287648d1e4f67, 2026-12-29T13:57:47Z, uncounted, zero score change): Wave 4 10-GHSA triage audit receipt docs/evidence/aiueos-ghsa-triage-20261229.json (SHA-256 aa2c8d9426f888c3df5028aefa21e371b9c963fd61b0a6ff36a0e818b1fe3603, receiptCid bafyreidmltgufaqagwhru3f6csr6adt67cerncii3zxyine5dwzrwq3wvm, dagCborSha256 6c5ccd428200358f1a6cbe14a3e00e7ef889168908de6f84349d1db31b4376ab), 165/165 pass on gad, 0 live in aiueos, 1 fixed upstream (GHSA-ggpq-3qpq-qpjq, kotoba#1036), 9 still live upstream in kotoba-lang/kotoba (High 3 TLS 1.3, Medium 4 DHCP/TCP/DNS/ECDSA, Low 2 WM/Virtio), proposal-only with zero external disclosure and zero advisory state mutation (requiresOwnerDisclosureGate=true, physicalScorePct=0, strictHardwareVerified=false, hardwareGateScore=0, hardwareDrivers<=15); upstream GHSA fixes MERGED: kotoba#1493 (7762b59a8, TLS 1.3 Security PR A: VULN-001/002/006/009 + VULN-010 hygiene, 72/72 host+QEMU, KERNEL.ELF=2,092,768 B, repro 136/27, gad KVM exit=85) & kotoba#1495 (92b370caa, Security PR B: VULN-003/004/005/007/008, KERNEL.ELF=2,093,360 B, 6/6 merge_group green) — ALL 10/10 aiueos#561 GHSAs now code-fixed while external disclosure stays owner-gated (zero score change); 2026-12-31 follow-up on aiueos#144/#148/#320/#406 (uncounted, zero score change, physicalScorePct=0, strictHardwareVerified=false, hardwareGateScore=0, hardwareDrivers<=15): kotoba#1501 MERGED 1fa693ba7fc06220f4910c9a5d8fe85ceee6dfc4 (2026-12-31T19:16:54Z, aiueos#320 CLOSED: 19 TCB diffs reviewed, digests updated, native CI verifier added); kotoba#1502 MERGED 350208366ddb0b55d7ec9612145132d76c1c7634 (2026-12-31T19:23:03Z, aiueos#144 CLOSED: forbid-effects derived from imports & grant.net/allow-url? enforced fail-closed in provider.http/object-transport); kotoba#1503 MERGED 8b86452e0e46abd9cb3442eddcbbe16b2f42b071 (2026-12-31T19:34:35Z, aiueos#406 progress, kept OPEN honestly: native x86_64 contract vector verifier scripts/ci/check-aiueos-contract-vectors.mts + aiueos-contract-vectors.yml executes 7 reproduced kernel objects, 100 vectors, 129 steps, 65 memory assertions, 0 errors; 3 blockedByCompiler [cid-v1-admit E2004, value-runtime-cas-verify E2004, value-handle-arena E2101], 3 non-standalone, 148/155 remaining unwired); aiueos#148 re-measured on Amu 7f96480c: 2/10 compile (incl. value-handle-plan.kotoba), 6/10 E2004, 2/10 E2101 (kept OPEN honestly); kotoba#1504 MERGED e97acec935e6985964d1b68d95c0e457ac46ca47 (2026-12-31T20:13:35Z, uncounted, zero score change): M3 and UEFI ceilings raised from 2 MiB to 4 MiB, clearing the 4.00 KiB .bss / 3,792 B ELF ceiling bottleneck for further pure-Kotoba kernel stages; kotoba#1505 MERGED f4de01296d05cc2586d80e0ea3edb76aab34fd0a (2026-12-31T20:26:53Z, uncounted, zero score change): aiueos#406 native x86_64 contract vector verifier expanded 7 -> 31 standalone reproduced kernel objects (577 vectors, 698 steps, 290 memory assertions, 7/7 tests with 6 negative controls on gad in 1.61s, 9/9 merge_group green), caught 3 real ADR-0250..0268 browser contract-vs-object drifts (browser-reduce-v1, browser-frame2-v1, browser-ime-v2) without weakening checks, blocked by compiler (3): cid-v1-admit E2004, value_runtime_cas_verify E2004, value_handle_arena E2101 (aiueos#406 kept OPEN honestly, physicalScorePct=0, strictHardwareVerified=false, hardwareGateScore=0, hardwareDrivers<=15); kotoba#1507 MERGED 214694fe0ba6359c9b16480a67273f38037f674c (2026-12-31T21:18:00Z, uncounted, zero score change): resolved all 3 ADR-0250..0270 browser contract drifts (zero assertion weakening), expanded native x86_64 contract vector verifier 31 -> 52 reproduced kernel objects (42 .edn + 10 standalone RFC/algo / 11 symbols, 977 vectors, 1,357 steps, 822 memory assertions, 0 remaining drift), 8/8 gad tests, 7/7 static ratchets, 17/17 PR + 9/9 merge_group green; aiueos#406 stays OPEN honestly (3 blockedByCompiler, 4 notReproducedByteDrift, 2 missingExternalFixture, 3 notStandaloneKernelObjects, 103 other reproduced objects without .edn contracts); Handan ontology.fresh=false root cause: stale ontology receipt decidedAt 2026-12-30T21:49:51.983Z (ageMinutes=1410, hold preserved honestly; physicalScorePct=0, strictHardwareVerified=false, hardwareGateScore=0, hardwareDrivers<=15); kotoba#1509 MERGED 4020c24e4d077046488ac9f24b8ba2e18812d33d (2026-12-31T21:51:29Z, uncounted, zero score change): aiueos#406 batch 4 expanded native x86_64 verifier 52 -> 73/155 distinct reproduced objects (44 .edn + 29 standalone across 31 symbols, 1,080 vectors, 1,460 steps, 830 memory assertions), 9/9 gad tests, 7/7 static ratchets, 14/14 PR + 9/9 merge_group green; missingExternalFixture cleared 2 -> 0 (offline make_qwen35_header_fixture.py with pinned SHA-256 hashes); qwen35-matvec.o proven byte-identical (delta 0, 216,584 B) at fuel 16777216 under Amu 7f96480c; aiueos#406 stays OPEN honestly (3 compiler-blocked, 4 byte-drift, 3 non-standalone, 82 unwired reproduced objects); Handan ontologyFresh=true, replan=false, fresh=true restored on gad@gad (CRT v139 / trees v113; physicalScorePct=0, strictHardwareVerified=false, hardwareGateScore=0, hardwareDrivers<=15); kotoba#1510 MERGED 047bf8e9c45c848b1a8a6d25ff1ad57083c77531 (2026-12-31T23:18:38Z, uncounted, zero score change): aiueos#406 batch 5 expanded native x86_64 verifier 73 -> 127 total .o objects (126 distinct reproduced: 44 .edn + 82 standalone / 104 symbols + provenance-pinned qwen35-matvec.o at fuel 16777216, SHA-256 96ba0beb09cbc338a0bc1ae93323f0847090290710cfe4200c6c1c9a7029f927), 1,310 vectors (+230), 1,724 steps (+264), 906 memory assertions (+76); qwen35-matvec-v1.edn moved NOT_REPRODUCED_BYTE_DRIFT 4 -> 3 to PROVENANCE_PINNED_FUEL_FOLLOWUP (37 vectors, 71 steps, 34 bit-exact f32 row assertions, all 11 refusal codes -1..-11 + 0); aiueos#406 stays OPEN honestly (~29 remaining unwired reproduced objects, 3 byte-drift, 3 compiler-blocked, 3 non-standalone; physicalScorePct=0, strictHardwareVerified=false, hardwareGateScore=0, hardwareDrivers<=15); kotoba#1514 MERGED c03f463fc6ab249421aede6c00313b1a9331753e (2026-12-31T23:51:52Z, uncounted, zero score change): aiueos#406 Wave 10 final sweep wired final 23 Ring-3 reproduced kernel objects (7 TLS 1.3, 7 parser/crypto, 9 sys/CPU, zero-mock sha256_region bridge) + 6 Ring-0-only accounted fail-closed entries (RING0_PRIVILEGED_OBJECTS); all 155/155 reproduced x86_64 ELF64 objects accounted with ZERO unwired objects (otherReproducedObjectsNotYetWired: 0); 150 live objects executed natively on gad@gad (149/155 reproduced Ring-3 [44 .edn + 105 standalone / 137 symbols] + 1 provenance-pinned qwen35-matvec.o), 1,407 vectors, 1,821 steps, 932 memory assertions, 12/12 tests, 7/7 static ratchets, 14/14 PR + 9/9 merge_group green; aiueos#406 stays OPEN honestly for external blockers (3 compiler-blocked contracts, 1 qwen35-matvec fuel pin followup, 3 byte-drift tokenizer objects [2 MiB limit], 3 non-standalone contracts; physicalScorePct=0, strictHardwareVerified=false, hardwareGateScore=0, hardwareDrivers<=15); kotoba#1518 MERGED 358e5d6c45121e5314f6a4c663c1ebde1013f32a (2027-01-01T04:21:35Z, uncounted, zero score change): bumped kotoba pinned amu 7f96480c -> 82ca08ccff611789fca24fcb090d844c1f3ff35d (AMU_PINNED_OK files=41, amu#2068 Lever 9 + #2066 auto-release + repin cleanup); promoted qwen35-matvec.o (fuel=16777216, 216,584 B, SHA-256 96ba0beb09cbc338a0bc1ae93323f0847090290710cfe4200c6c1c9a7029f927) into reproduced in native-reproduction.json (155/8 -> 156/7), clearing PROVENANCE_PINNED_FUEL_FOLLOWUP 1 -> 0 (totalReproducedObjectsVerified=150, ring0PrivilegedCount=6, otherReproducedObjectsNotYetWired=0); gad@gad KVM M3 byte-identical ELF (1,422,344 B, SHA-256 30e1beb26edb87707bdbc9d6cd8d25c1411d8c13e338b7c679b8772d7243f7f8, exit=85, checks=907, objects=17, exports=133, 40/40 mutants trapped, 99.93% Kotoba .text, 1,508.00 KiB headroom, no-NIC exit=87); x86_64 contract vectors 13/13 PASS (1,407 vectors, 1,821 steps, 932 memory assertions); honest remaining limits under 82ca08cc: cid-v1-admit/value_runtime_cas_verify E2004, value_handle_arena E2101, sha256 E2108, aarch64 E7102 detail 1 on live .bss engines, 3 byte-drift tokenizer files [2 MiB limit]; physicalScorePct=0, strictHardwareVerified=false, hardwareGateScore=0, hardwareDrivers<=15; amu#2070 MERGED f434f144df794e96bf3f3115137e9e560a394c74 (2027-01-01T06:05:17Z, 8/8 merge_group green, uncounted, zero score change): aarch64-aiueos-kernel-v1 .bss/.high_bss array stubs (bss-addr-<k>-<N>/highbss-addr-<k>-<N>, ADR 0385/0387, ET_REL+ET_DYN) resolving E7102 detail 1 across 13/13 M3 live .bss engines in kotoba 358e5d6c4 (arm64-ios MH_DYLIB stays refused E7102, AARCH64_ONE_EXPORT_SHA256 d710bd01... unchanged, qemu-aarch64-static a=87 b=107 exit 0, F1=F2=F3 Mac 65d8e4a7.../x86_64-linux ff9b3960..., zero Rule 32 raise); amu#2072 MERGED 2d0978c2e6fb4fa7a0b649defef31cf0d5dcbcac (2027-01-01T09:31:18Z, 8/8 merge_group green, uncounted, zero score change): dual-ISA kernel-try-lock-u32/unlock-u32 on standalone --artifact object (XK-LOCK-FIRST=56, non-lock one_x64.o 4d68de1d.../one_a64.o d710bd01... unchanged), dual-ISA locked multi-module --artifact object (--source-path/--source-lock, kp-obj-elf/kp-copy-link-m, ao-stack-args 6..16), profile-0 dynamic outgoing stack slot bug fixed live on gad@gad (seed/70-x86_64-linux.kotoba:349, sum12 ms=76/mr=100 on both x86_64 & NDK r27c AArch64), Rule 32 MM-NODE-CAP 917504->933888 (digest ec4980d6b0e973d67f3d6517605f1bd026ff44bd7e8efec8ab60f9a2ddd00837, evaluateCompilerStaticCapacityRaise 2026-12-18.4, agent-autonomous-execute, requiresOwner: false, MM-WORDS 33521664 < 2^25), F1=F2=F3 gad@gad e3bc4819460ddcbf14a17d597ec4d24964212f8ad48418d6abc6eab75803111d (9348256 B) / Mac container 7d6ec025ddf8abf4b69bb1d946315f88a878f382b78e32593f01167d3a411f45; 3-way matrix vs kotoba 358e5d6c4: 13/13 M3 live .bss engines PASS dual-ISA, mldsa_verify LOCK(4) & mldsa_sample LOCK(2) PASS dual-ISA, value_runtime_syscall_plan & value-handle-plan PASS dual-ISA, value_handle_arena cleared E2101 -> ADR 0373 E7106 detail 7, cid-v1-admit & value_runtime_* cleared E2004; intentional fail-closed boundaries unchanged (ADR 0400 E7107, ADR 0384 sha256:252 E2108, ADR 0373 E7106 [value_handle_arena detail 7, digest_equal detail 20, ed25519_verify detail 9, sha512_stream detail 1407], image-private E2101 [kernel-load-u8-64k, value_runtime], o1_pmm_vmm_live kernel-fence-full on aarch64); post-merge mac-root job 164491901613 on 2d0978c2 failed KOTOBA-1081 step 10 (merge_group 8/8 green before merge); kotoba pinned amu bump 82ca08cc -> 2d0978c2 not yet landed; kotoba#1527 MERGED 1c3d646b495ef5470ff20f8f04c8ee4ecd33bcd7 (2027-01-01T11:03:13Z, 9/9 merge_group green, uncounted, zero score change): bumped kotoba pinned amu 82ca08cc -> 2d0978c2e6fb4fa7a0b649defef31cf0d5dcbcac (AMU_PINNED_OK files=41, amu#2070 + #2072); full dual-ISA M3 matrix (honestly distinguished from earlier 13/13 subset): 17/17 M3_MODULES, 15/18 DRIVER_SOURCES, 13/14 live .bss engines, 32/35 linked sources PASS both x86_64 & aarch64-aiueos-kernel-v1; remaining 3 x86_64-only DRIVER_SOURCES: o1_pmm_vmm_live (E2101 kernel-fence-full), o1_e1000e_driver (E2101 kernel-out-u32), o1_kernel_codegen (E7101 detail 16); ML-DSA-65 locked multi-mod --artifact object: 3/3 dual-ISA PASS (mldsa_ntt 15,177 B/10,289 B, mldsa_sample 47,682 B/34,602 B, mldsa_verify 88,161 B/62,427 B); gad@gad KVM M3 byte-identical ELF (1,422,344 B, sha256=30e1beb26edb87707bdbc9d6cd8d25c1411d8c13e338b7c679b8772d7243f7f8, exit=85, checks=907, objects=17, exports=133, 40/40 mutants, 99.93% Kotoba .text, aiueos_m3_bss_end=0x287000, 1,508.00 KiB headroom, no-NIC exit=87); x86_64 contract vectors 13/13 PASS (reproduced=156/7, totalReproducedObjectsVerified=150, ring0PrivilegedCount=6, otherReproducedObjectsNotYetWired=0, 1,407 vectors / 1,821 steps / 932 memory assertions); aiueos#148 & #406 re-measured under 2d0978c2e6fb: value_handle_arena cleared E2101 -> ADR 0373 E7106 detail 7 (region extent source unknown), cid-v1-admit & value_runtime_{cas_verify,provider_transport,dispatch,entry} cleared E2004 -> aiueos/sha256.kotoba:192 E2101 kernel-load-u8-64k (digest_equal E7106 detail 20; sha256 E2108 >8 params), value_runtime_{capability_table,provider_policy,domain} E2101; kotoba#1530 MERGED fc2153c0f68348979d83d1581d20fe79fdadcdf0 (2027-01-01T22:47:30Z, KOTOBA-1045/KOTOBA-1047, item:1843 c PR 1, 11 files +135/-70, uncounted, zero score change): ADR 0373 object bounds under pinned Amu 2d0978c2e6fb (zero guard weakening, committed *.o untouched) — value_handle_arena (5-param ABI kept, kernel-subregion 0..4096 after lock, cleared E7106 detail 7, Dual-ISA PASS 16,572 B/10,922 B, LIVE_VHA_OK 12/12), digest_equal (paired extents, cleared E7106 detail 20, 3,045 B/2,084 B, LIVE_DE_OK 4/4), sha512 (dropped unused main, 8-export cap, kernel-subregion, cleared E7106 detail 31, 32,102 B/23,826 B, LIVE_SHA512_OK 3/3), sha512_stream + 4 callers (explicit 4096/64 extents, cleared E7106 detail 1407, 45,041 B/33,648 B, LIVE_SHA512_STREAM_OK 4/4); mutation anchors count=1 (es-rotate, es-overflow, es-padding, es-high-length, es-phase, ee-scalar); gad@gad PASS_SOURCE_PIN_AUDIT 1900 paths, dapp_documents 6/6, static-ratchets 7/7 (10/10 tests), reproduced=156 notReproduced=7, contract-vectors 13/13 (150 live + 6 Ring-0 = 156/156); kotoba#1531 MERGED dee09c399a4332c59f460ceb2f7d02b61fab75df (2027-01-01T23:26:41Z, KOTOBA-1045/KOTOBA-1047, item:1843 c PR 2, 56 files +617/-305, uncounted, zero score change): ADR 0384 sha256_llm split (moved 12-param aiueos-sha256-llm-request into aiueos/sha256_llm.kotoba, JUN-811 sha256_64k precedent, sourceModuleCount 18/20) and ADR 0373 paired extents/8-param cap — sha256 (6 paired params, cleared E2108 >8 params & E2101 kernel-load-u8-64k, 29,083 B/23,150 B, LIVE_SHA256_OK 4/4), cid-v1-admit & aiueos/cid_v1_admit (byte-identical, kernel-subregion + scratch-length 6th param <416 -> reason 7, cleared E2101 sha256:192, 34,366 B/26,908 B, LIVE_CID_V1_ADMIT_OK 13/13 reasons 0..8), value_runtime_cas_verify (8 paired params <=8 cap, cleared E2101 sha256:192, 34,247 B/26,472 B, LIVE_CAS_VERIFY_OK 8/8; updated provider_transport + 37 native/*-entry.kotoba 5-param wrappers); aiueos#148 dual-ISA matrix: 4/10 dual-ISA PASS (value-handle-plan 3,669 B/2,875 B, value_runtime_syscall_plan 2,396 B/1,866 B, value_handle_arena 16,572 B/10,922 B, value_runtime_cas_verify 34,247 B/26,472 B), 6/10 image-tier only (capability_table & provider_policy E2101 kernel-value-runtime-capability-table, domain E2101 kernel-register-value-domain, provider_transport/dispatch/entry cleared sha256:192 -> E2101 kernel-value-provider-queue); honest boundary: ed25519_verify remains E7106 detail 9 in imported gf25519:ld via legacy un-lengthed ed25519.kotoba (118 call sites); ML-DSA-65 3/3 dual-ISA PASS; gad@gad PASS_SOURCE_PIN_AUDIT uniquePaths=1934, dapp_documents 6/6, static-ratchets 7/7 (10/10 tests), reproduced=156/7, image smoke pr2_all_image 3223832 B mods=12 & s512_smoke_subregion 3223832 B mods=3, contract-vectors 13/13 (156/156), sonzai 4/4, M3 unit 7/7 (2 skipped), Dual-ISA O1 PASS (3/3, mutantsDiverged=3/3), M3 KVM exit=85 checks=907 1,422,344 B sha256=30e1beb26edb87707bdbc9d6cd8d25c1411d8c13e338b7c679b8772d7243f7f8 bss_end=0x287000 1,508.00 KiB headroom 99.93% Kotoba .text no-NIC exit=87 40/40 mutants; kotoba#1535 MERGED e969b503099878fc17bd31fa392522453333b906 (2027-01-02T07:14:07Z, KOTOBA-1045/KOTOBA-1047, item:1895, uncounted, zero score change): resolved E7106 detail 9 in gf25519 / ed25519 / ed25519_verify + 10 callers with paired extents & single kernel-subregion narrowing (zero guard weakening); gad@gad Dual-ISA ET_REL: gf25519 23555/16781 B live 9/9, ed25519_verify 141473/107695 B live 18/18 (ee-scalar mutant caught), ed_api_probe 129223/97647 B live 23/23, kernel-v3 5/5 (5,505,304 B), ED_MUTATIONS 11/11 count=1, pin & library audits PASS; honest boundaries: ed25519 standalone 19 exports > XO-MAX-DSYMS 16 (E7102 detail 0), ed25519_region image-tier (E2101 kernel-load-u8-64k), usb-update-test-entry pre-existing storage_state separate, aiueos#406#issuecomment-8301577891 (keeping #406 open; 14 files +468/-366, duplicate #1536 closed as superseded, 16/16 PR checks success 12 skipped 0 failed, pinned Amu 2d0978c2e6fb4fa7a0b649defef31cf0d5dcbcac, 52 modules each, local-changes.json 12 updated entries, PASS_SOURCE_PIN_AUDIT 1934 unique paths, check-libraries.mjs 1360 origins/28499 files, check-kernel-objects-reproduce.py 156/7 & check-aiueos-contract-vectors.test.mts 13/13 156/156 green in merge queue; remaining aiueos#406 honest boundaries: ed25519_region line 32, 6/10 value_runtime_* image-tier [kernel-value-runtime-capability-table, kernel-register-value-domain, kernel-value-provider-queue] + 12-param wire-11 aiueos/sha256_llm.kotoba, deterministic byte-drift on qwen35-{vocab-index-build,tokenize,detokenize}.o [committed .o preserved for KERNEL.ELF headroom], committed legacy *.o ABI retention [sha256.o, digest-equal.o, cid-v1-admit.o, value-runtime-cas-verify.o]); amu#2078 MERGED 4ca9a625ac38b53ef312ce60d9d8c11c724257a6 (2027-01-02T07:49:56Z, uncounted, zero score change): AArch64 dmb ld/st/sy + object-route OP-STR/RT-STRING-LENGTH-VIA/8B .text pad/AAPCS64 :f64 -> DRIVER_SOURCES dual-ISA 15/18 -> 17/18 PASS (14/14 live .bss; o1_e1000e_driver fail-closed E2101 kernel-out-u32); kotoba#1539 MERGED e12671e9a335ec37ab872a0e1fc585da2e8055b5 (2027-01-02T08:33:49Z, uncounted, zero score change): amu pin 2d0978c2e6fb -> 4ca9a625ac38 (AMU_PINNED_OK files=41, 17/18 DRIVER_SOURCES dual-ISA, M3 1,422,344 B sha256=942585354a72cd85511db05146952a97fc59d4e452d187553bc9f374b951bbfd exit=85 checks=907, no-NIC exit=87, contract vectors 13/13 150+6, repro 156/7, PASS_SOURCE_PIN_AUDIT 1943+26); aiueos#563 MERGED 7916546869829a4c18d692363029e3ed6454d2a7 (2027-01-02T08:16:28Z, KOTOBA-1045/KOTOBA-1051, uncounted, zero score change): Rule 38 WIDENED_DEFAULT_SSH_HOST=gad@gad (AWAI-5046, shared by Gate K4/K5-K9/K10/K11; historical sshHost=gad receipts still verifiable), assertWidenedHostAndSerial SAFE_SSH_HOST_RE + leading-dash hardening, and resolveK11RemoteNodeBin(sshHost) -> ~/.local/bin/node v22.23.3 x64 (127.0.0.1:6520 untouched); 169/169 tests, sonzai-aiueos-codegen --check ok, 5 receipt verifiers + P5 suite verify passed; Gate K counts honestly unchanged (zero receipt mutations: K4 8/0/0 as-booted & egress-off, K5-K9 33/0/5, K11 8/4/0 honest fail, AIUEOS subject 2/0/58; releases os-20261027 Draft / os-20261027-withdrawn Latest untouched; Wave 35 coordinator note: 3 Extreme SSD Meiji APKs targetSdk 37 x86_64/universal apksigner PASS with lineage_cf_phone_x86_64-userdebug 1797949180 missing on gad@gad and awai-fs macOS ARM64 only); kotoba#1543 MERGED a08408ecc4f1149e6ca0f93fff9f99733c559270 (2027-01-02T08:49:42Z, KOTOBA-1045/aiueos#406, uncounted, zero score change): resolved all 3 remaining Dual-ISA boundaries from #1535 (ed25519_region chunked 16 KiB kernel-subregion 164,852 B / 125,098 B; storage_state + remote_cmd browser-context rooting with usb-update-test-entry 43 mods / desktop-entry 52 mods 5,505,304 B PASS; new 3-export ed25519_api facade 132,638 B / 100,331 B); 8/8 Dual-ISA ET_REL, 7/7 kernel-v3 images, LIVE_RING3_SUMMARY pass=63 fail=0, 6/6 mutants caught, 11/11 ED_MUTATIONS anchors; honest remaining boundaries: aiueos.ed25519 (19 exports > 16) and image-tier storage_state; physicalScorePct=0, strictHardwareVerified=false, hardwareGateScore=0, hardwareDrivers<=15" },
  { id: "os-vendor-bsp-7735hs", title: "Vendor BSP on physical devices (7735HS ACPI, Radeon 680M, real NICs)", surfaces: ["l5-vendor-bsp-qcom-moto"], lockFiles: [OS_LOCK], state: "blocked", stateRef: "KOTOBA-296 physicalScorePct=0", ownerGate: GATE.p5Physical },
];

/** Selfhost constraints with an owning repo become prerequisites on the node that removes them. */
const CONSTRAINT_NODE: Readonly<Record<string, string>> = {
  "l0-amu-aarch64-kernel-codegen": "amu-s2-aarch64-smp-mmio",
  "l0-amu-smp-mmio-sysreg": "amu-s2-aarch64-smp-mmio",
  "l0-amu-dynamic-elf-pic": "amu-s3-dynamic-elf64-pic-plt-got",
  "l0-amu-x86-64-kernel-codegen": "amu-x86-system-insns",
};

// ---------------------------------------------------------------- node derivation

function roadmapNode(stack: StackId, stepId: string, extra: Partial<GapNode> & { repo: string; lockFiles: string[]; state: GapState; stateRef: string; covers: string[] }, scale = 1): GapNode {
  const st = roadmapStep(stack, stepId);
  return {
    id: stepId,
    stack,
    title: st.title,
    deltas: stepDeltas(st, scale),
    bp: 0,
    effort: st.effort,
    prerequisites: [...st.dependsOn],
    source: `maturity-data.mts roadmap step ${stepId} (${st.linearRef})`,
    ...extra,
  };
}

export function deriveGapNodes(repoRoot: string): GapNode[] {
  const surfaces = readCompatSurfaces(repoRoot);
  const surfaceById = new Map(surfaces.map((s) => [s.id, s]));
  const deltas = osSurfaceDeltas(surfaces);
  const nodes: GapNode[] = [];

  // Kotoba (language). lang-s2's verification gate has three clauses (type hover,
  // marketplace distribution, diagnostic catalog); the one that needs a publisher
  // credential carries 1/3 of the step and is owner-gated.
  // lang-s1 landed in kotoba-lang#1006 (4e89b65b); its deltas (stdlibCoreLibraries +6, specFormalSemantics +9,
  // typeEffectCapability +4) are in the Kotoba scores, and the roadmap step is gone. Design decisions about it and
  // its prerequisites are scored as decided, with lang-s1 open and those deltas (LANG_S1_AS_DECIDED).
  nodes.push({ id: "lang-s1-kotoba-987-surface-stdlib", stack: "kotoba", title: "KOTOBA-987: Close the remaining frontend gaps after amu#1951 and migrate Q9 kotoba.set relations (post kotoba.lang.stdlib-set)", deltas: {}, bp: 0, effort: 8, repo: LANG, lockFiles: ["lang/surface-status.edn", "lang/q9-migration.edn", "native/native.json"], prerequisites: ["amu-frontend-heads", "amu-generic-any-result", "amu-nested-collection-element-types", "amu-map-key-enumeration-and-map-keys"], state: "done", stateRef: "kotoba-lang#1006 merged 4e89b65b: amu pin 3f4ab7b1 (ADR 0419 + 0420); kotoba.set relational half over [:set [:map :keyword V]] for every keyable V; Q9 kotoba.set off :blocked; surface-status heads :implemented with empty :missing; native-typed SUCCESS", covers: ["Q9 kotoba.set relations", "exported generics"], source: "maturity-data.mts (step landed; its deltas are in the kotoba scores)" });
  // The hover and catalog parts landed in kotoba#1439 and are counted in maturity-data (+5.33);
  // the step delta left there (2.67) is the Marketplace third, so that node takes scale 1.
  nodes.push({ ...roadmapNode("kotoba", "lang-s2-kotoba-988-resident-lsp-diag", { repo: KOTOBA, lockFiles: ["tools/kotoba-lsp-server.mts", "tools/kotoba-host-diagnostic-catalog.mts", "tools/kotoba-host-diagnostic-catalog.json"], state: "done", stateRef: "kotoba#1439 merged 34c9a89c70c2917c0c4edf81741c5fa9dac88498: LSP 0.2.3 type hover (ADR 0417) and the host diagnostic catalog generated from amu 6c39b767 (161 codes, 166 heads); counted +5.33 diagnosticsToolingLsp", covers: ["LSP full type hover", "diagnostic catalog"] }), deltas: {} });
  nodes.push({ ...roadmapNode("kotoba", "lang-s2-kotoba-988-resident-lsp-diag", { repo: LANG, lockFiles: ["editors/vscode"], state: "blocked", stateRef: "publisher token not provisioned", covers: ["LSP Marketplace publish"] }), id: "lang-s2-marketplace-publish", title: "Publish the LSP VSIX to an IDE marketplace", prerequisites: ["lang-s2-kotoba-988-resident-lsp-diag"], ownerGate: GATE.marketplaceCredential });
  nodes.push(roadmapNode("kotoba", "lang-s3-kotoba-989-io-registry-envelopes", { repo: LANG, lockFiles: ["registry", "lang/capabilities"], state: "blocked", stateRef: "kotoba-lang#978 9351c2bd landed the external DNS/TLS host and federated k-of-n envelopes (ephemeral test keys); the public registry needs registered publisher keys, which KeyCustody does not hold (kotoba-1045-lang-s3-publisher-keys)", covers: ["external DNS/TLS Capability (host landed in #978)", "multi-publisher signed registry"], ownerGate: GATE.publisherKeys }));
  nodes.push({ id: "kotoba-d6-slo-kit", stack: "kotoba", title: "D6 study kit and SLO telemetry kit (tools/kotoba-d6-slo-kit.mts; counts nothing until humans run it)", deltas: {}, bp: 0, effort: 4, repo: LANG, lockFiles: ["docs/user-validation.edn"], prerequisites: [], state: "done", stateRef: "kotoba-lang#978 9351c2bd", covers: ["D6/SLO kit"], source: "item 1172 done-means" });
  const d6 = roadmapNode("kotoba", "lang-s4-d6-external-human-study", { repo: LANG, lockFiles: ["docs/user-validation.edn"], state: "blocked", stateRef: "D6 stays uncounted", covers: ["D6 external humans"], ownerGate: GATE.externalHumans });
  nodes.push({ ...d6, prerequisites: [...d6.prerequisites, "kotoba-d6-slo-kit"] });
  nodes.push(roadmapNode("kotoba", "lang-s5-external-ecosystem-slo", { repo: LANG, lockFiles: ["registry"], state: "blocked", stateRef: "90-day SLO stays uncounted", covers: ["90-day SLO"], ownerGate: GATE.externalHumans }));

  // Amu (compiler).
  nodes.push({ id: "amu-frontend-heads", stack: "amu", title: "The two remaining Amu frontend heads (KOTOBA-987, :implemented-partial at the pinned amu)", deltas: {}, bp: 0, effort: 6, repo: AMU, lockFiles: ["seed/checker"], prerequisites: [], state: "done", stateRef: "amu#1959 + amu#1965 merged 6c39b767 (ADR 0417): :missing empty; type variables and entry-module generic export not adopted by decision", covers: ["2 Amu frontend heads"], source: "item 1172 done-means; lang/surface-status.edn" });
  nodes.push({ id: "amu-generic-any-result", stack: "amu", title: "Self-recursive generic :any result settling and checking of uncalled generics", deltas: {}, bp: 0, effort: 5, repo: AMU, lockFiles: ["seed/checker"], prerequisites: [], state: "done", stateRef: "amu#1962 + amu#1965 merged 6c39b767 (ADR 0417): uncalled generics checked, element-settled results, mutual recursion, fn-ref", covers: ["amu self-recursive generic :any result", "uncalled-generic checking"], source: "kotoba-lang#986 stdlib-set header" });
  // Measured on the pinned amu 6c39b767 (kotoba-lang docs/evidence/kotoba-1045-k987-nested-element-types-20261218):
  // every nested collection element type is refused E2105, so clojure.set's relational half
  // (sets of maps) has no spelling and Q9 kotoba.set stays :blocked behind this node.
  nodes.push({ id: "amu-nested-collection-element-types", stack: "amu", title: "Nested collection element types in the checker ([:set [:map :keyword :i64]], [:vector [:map ..]], [:set [:vector :i64]]) and a predicate over an :any element ([:fn [[:any] :bool]])", deltas: {}, bp: 0, effort: 8, repo: AMU, lockFiles: ["seed/21-check.kotoba"], prerequisites: [], state: "done", stateRef: "amu#1968 merged 4ebbe9a7 (ADR 0419): [:set [:vector :i64]], [:set [:list K]], [:set [:map K K]] (one level, compared word by word), [:vector T] as [:list T] and [:fn [[:any] :bool]] check and run; E2105 stays for deeper nesting and order heads on collection items; rule-32 raises core TOK 786432 and static NODE 851968", covers: ["sets of maps for kotoba.set relations", ":any predicate parameter"], source: "kotoba-lang docs/evidence/kotoba-1045-k987-nested-element-types-20261218/receipt.json" });
  // Measured on the pinned amu 4ebbe9a7 (kotoba-lang docs/evidence/kotoba-1045-k987-map-keys-20261218):
  // typed-map-keys enumerates only [:map :keyword :string] and [:map :i64 V] ([:map :keyword :i64] and
  // [:map :keyword :keyword] are E2105, (keys m) E2104), and a map keyed by a map is E2105. Natural join over
  // i64-valued relations, rename, rename-keys, join with a key map and index have no spelling, so Q9
  // kotoba.set stays :blocked behind this node (select and project alone would be a smaller slice).
  nodes.push({ id: "amu-map-key-enumeration-and-map-keys", stack: "amu", title: "Map key enumeration (typed-map-keys / keys) for every keyable value type, and one-level collection map keys compared word by word ([:map [:map K V] [:set ..]] for clojure.set/index)", deltas: {}, bp: 0, effort: 6, repo: AMU, lockFiles: ["seed/21-check.kotoba", "seed/30-lower.kotoba"], prerequisites: [], state: "done", stateRef: "amu#1969 merged 3f4ab7b1 (ADR 0420): typed-map-keys and (keys m) on [:map :keyword V] for V :string :i64 :bool :keyword :symbol, in the reference's printed order; one-level collection map keys compared word by word, so [:map [:map :keyword :string] [:set [:map :keyword :string]]] checks and runs; enumerating collection keys stays E2105 / E2104 (was: 4ebbe9a7 E2105 / E2104)", covers: ["kotoba.set join / rename / rename-keys / index"], source: "kotoba-lang docs/evidence/kotoba-1045-k987-map-keys-20261218/receipt.json" });
  // Found while writing kotoba.set's relational half on 3f4ab7b1. Not a lang-s1 prerequisite: kotoba.set keeps
  // its generic select private behind concrete exports (kotoba-1045-kotoba-set-select-export).
  nodes.push({ id: "amu-exported-any-fn-param-generic-miscompile", stack: "amu", title: "A library that exports a generic with a [:fn [[:any] :bool]] parameter makes an importer's unrelated calls hang or trap", deltas: {}, bp: 0, effort: 4, repo: AMU, lockFiles: ["seed/21-check.kotoba", "seed/60-proj.kotoba"], prerequisites: [], state: "done", stateRef: "amu#1974 9ec84d66 (ADR 0425): generic import stubs before clause stubs, and the uncalled-generic trial zeroes what it wrote past its rollback marks; sel-exported prints 2 and five export-order cases print 42. Was: repro on amu 3f4ab7b1 and 4ebbe9a7: lib (ns lib.s (:export [u ui sel])) with a generic union u, ui over [:set :i64] and the generic select sel; an entry calling (s/ui ..) times out (compiled exit 124, run ETIME); fine with sel private (defn-) or not exported", covers: ["exported generic select over [:fn [[:any] :bool]]"], source: "kotoba-lang docs/evidence/kotoba-1045-k987-relations-20261218/receipt.json" });
  nodes.push({ id: "amu-x86-system-insns", stack: "amu", title: "Amu x86_64 system instructions for the kernel entry: lidt, .code32 and CR0 / CR3 writes", deltas: {}, bp: 0, effort: 8, repo: AMU, lockFiles: ["seed/x86_64"], prerequisites: [], state: "done", stateRef: "amu#1962 merged 85fce332 (ADR 0415 slice 1: lidt, lgdt, CR3 and CR0 writes in the aiueos kernel object) and amu#1966 merged f948a99e (ADR 0418, slice 2: closed PVH entry artifact, booted on gad QEMU KVM and TCG with W^X 4 KiB tables); the exception stubs and the COM1 / debug-exit ports stay in m3_entry.S (ports wait on ADR 0400)", covers: ["assembly-free entry: amu support"], source: "coordinator handoff 2026-12-18" });
  // Measured on amu 4ebbe9a7 (root c53235bd; docs/evidence/kotoba-1045-x86-kernel-object-string-f64-20261218):
  // the rest of constraint amu-xg-scalar-and-legacy-provenance is amu work, so os-x86-kernel-codegen
  // (and the serial kernel lane behind it) waits on this node. No owner gate: it is compiler work.
  nodes.push({ id: "amu-x86-kernel-object-string-f64-export", stack: "amu", title: "x86_64-aiueos-kernel-v1 object route: admit :string values and :f64-typed exports (xg-scalar E7102 today)", deltas: {}, bp: 0, effort: 6, repo: AMU, lockFiles: ["seed/70-x86_64-linux.kotoba", "seed/74-x86_64-aiueos-object.kotoba"], prerequisites: [], state: "done", stateRef: "amu#1970 merged c8da87e3 (ADR 0421): a private function may take and return :string; string literals are [length u64][bytes] in .text and string-length is inline; an explicit export of at most five parameters takes and returns :f64 by System V (xmm0..), qualified on elf64-rel; :string exports, other string ops and :f64 exports on shared / pe32 stay refused (was: 4ebbe9a7 E7102)", covers: ["xg-scalar E7102 :string/:f64 on the kernel object route"], source: "kotoba-lang docs/evidence/kotoba-1045-x86-kernel-object-string-f64-20261218" });
  // Owner answer B on item 1172 (2026-12-19, tie kotoba-1045-os-kernel-f64-call-site): the kernel object calls its :f64
  // export o1_tsc_ns from Kotoba, not from m3_entry.S, so os-x86-kernel-codegen waits on this node.
  nodes.push({ id: "amu-x86-kernel-f64-extern-call", stack: "amu", title: "x86_64-aiueos-kernel-v1 object route: call an extern-* that takes or returns :f64 (System V xmm0..)", deltas: {}, bp: 0, effort: 4, repo: AMU, lockFiles: ["seed/74-x86_64-aiueos-object.kotoba"], prerequisites: [], state: "done", stateRef: "amu#1973 merged 9d1d20f7 (ADR 0424): an extern-* declaration may take and return :f64 on the elf64-rel object; each :f64 argument goes in the next xmm register, each other argument in the System V register of its integer position, an :f64 result comes back from xmm0; an extern without :f64 keeps its bytes; at most six integer parameters beside an :f64 one, :f32 externs and :f64 externs on shared / pe32 / aarch64 stay E7102; ran linked on gad with C callees (was: c8da87e3 E7102)", covers: ["in-kernel :f64 call without assembly"], source: "owner answer B, item 1172 (2026-12-19); coordinator handoff msg_e5d5ea3ae1a4" });
  // os-uefi-pe32-boot (2026-12-19): the native seed emits no UEFI application, so the C-free loader cannot be built
  // on the selfhost route; the os node waits on this node (decision kotoba-1045-os-uefi-loader-route).
  nodes.push({ id: "amu-x86-uefi-pe32-application", stack: "amu", title: "Native seed: x86_64-aiueos-uefi-v1 PE32+ EFI application (subsystem 10, two-arity efi-main on the Microsoft x64 entry, kernel-uefi-call*, kernel-load-ptr, kernel-system-table, kernel-uefi-alloc-region, kernel-jump-to; multi-module like --source-path), ported from the nbb route (ADRs 0291 / 0299 / 0318 / 0334)", deltas: {}, bp: 0, effort: 10, repo: AMU, lockFiles: ["seed/74-x86_64-aiueos-object.kotoba"], prerequisites: [], state: "done", stateRef: "part A amu#1976 merged 0061f0c9 (ADR 0427): --target x86_64-aiueos-uefi-v1 writes a PE32+ EFI application (subsystem 10, efi-main entry parking ImageHandle / SystemTable at context +0x40 / +0x48) with kernel-system-table, kernel-load-ptr and kernel-uefi-call2/4/6; booted on gad QEMU 8.2.2 OVMF KVM (six firmware vendor prints, ResetSystem exit 0); part B amu#2053 MERGED 1b18b5aa706022d624b1c965ed26c67eeb786320 (2026-12-29T09:07:28Z, ADR 0433: kernel-jump-to, scratch/alloc regions, ucs2/guid/bytes-literal, kfa & seed/74 compaction 35,855 -> 33,451 raw nodes with zero capacity raise and ADR 0400 allowlist untouched; 11/11 non-UEFI byte-identity, gad OVMF KVM sf.efi 34,304 B status=0, 6/6 mutants killed, F1=F2=F3 receipt kotoba1045-uefi-part-b-f1-f2-f3-fixedpoint-20261229.json, 72/72 CI + merge_group green; uncounted, zero score change); part C amu#2055 MERGED c8e7c5f895acf8308527591cbf55189035286172 (2026-12-29T10:10:41Z, ADR 0434: multi-module --source-path/--source-lock loader & cross-module safety, unmodified kotoba loader modules compiled to 136,192 B PE32+ EFI app, gad QEMU OVMF KVM BOOTX64.EFI 132,608 B + KERNEL.ELF 110,872 B exit 0, 5/5 mutants killed, s3/s5 parity resealed, F1=F2=F3 receipt kotoba1045-uefi-part-c-f1-f2-f3-fixedpoint-20261229.json, full CI + merge_group green; ADR 0400 allowlist untouched, zero capacity raise; completes amu-x86-uefi-pe32-application and unblocks os-uefi-pe32-boot with zero score change; decision kotoba-1045-amu-uefi-pr-split); before: measured on amu 9d1d20f7 (2026-12-19): seed compile --target x86_64-aiueos-uefi-v1 -> E1 (no such target); kernel-v1 lists --artifact object|image|shared|pvh-entry|dll, and only --target x86_64-windows --artifact dll writes PE32+ (a 4096-byte DLL, Windows console subsystem); ADR 0347 keeps the UEFI application on the nbb route; amu#2080 MERGED e6aa4c7d7845e05dc93901a720fd221113da47de (2027-01-02T11:13:11Z, KOTOBA-1045/KOTOBA-1048, item:1962, uncounted, zero score change): fixes 0x400000 EfiLoaderCode vs AIUEOS kernel/linker.ld .high_bss collision caught by kotoba#1549 on OVMF 2024.02 KVM by raising xo-efi-pack PE32+ EFI ImageBase 0x00400000 -> 0x05000000 (80 MiB) in seed/74-x86_64-aiueos-object.kotoba:2503 (3484 L preserved, seed/84-aiueos-boot.kotoba eb-image-base untouched, zero non-UEFI impact, clears kernel/linker.ld [0x100000,0x800000), eb-admit? [0x100000,0x1000000), and 64 MiB elf.kotoba cap [0x100000,0x4100000)); PASS_ALL_PINS_FIXED_POINT after 1 round(s) (F1=F2 Mac container 3c246488f3ea1bf952d94d8e319a5e2589586d19ca0bbf5f5dd7dbc76ff1d33c, root 057f61af06b1e677127d83027d22a7cec856157b12c5654d48274d3bc2d5aaf5, fullSource ae36330181f603a69349b61f8195cacc4466f0d61225c12cbb1cae295b334f13, CLI 0e2e7d574cbc14e1d15b7d21c3cf29ec804d5290c7a7652ceefc238a6500fc08, aarch64-linux-static-root e2976522a6eabce6465dc44e0f2cc10ae8e3d21af0a0d6c5fd602cd079f1f700, amu-linux-x86_64 3f38f8683727c499fcbca5ba0bd257827bdd37d4a6fc60be9eb3dbc7d91d28db, Core G1=G2=G3 4c11d0a8a9c6 unchanged); amu-uefi-application.test.mts 4/4 PASS (40.3 s, IMAGE_BASE_OK + HIGH_BSS_OK live on gad@gad OVMF 2024.02 KVM), amu-wave7-engineering.test.mts PE32+ EFI application 1/1 PASS (12.3 s); real-size 2,203,648 B 6-PHDR KERNEL.ELF (ph[3] .high_bss @ 0x400000..0x600000, sha256=31317268096ca3f7b2cdfb6bba15d66ba3df11e995efb6b15e8e7f34fc391754) + 13-mod BOOTX64.EFI (346,624 B, sha256=d3b17247cc2f0de9cf5e18e1e03dd06c52b3bd08706ad0474dca983da3ef6ced) -> OVMF_KERNEL_HANDOFF_OK (rip=0x000000000010104b rax=0x414955454f534f4b rdi=0x000000000d7d9a00 dver=1 initrd=0xd7da000/4194304 bssZero=true highBssZero=true, 14/14 neg, 15/15 kneg; aosp_avb2_ab.kotoba skipped in scratch subset); static-ratchets 7/7 (10/10 tests), receipt_privacy Findings {} (558 custody pins), evidence.py check PASS (19744 files, 132.3 MB), zero ADR 0400/secrets/.sh/.mjs", covers: ["C-free UEFI loader on the selfhost route"], source: "KOTOBA-1045 kernel lane, os-uefi-pe32-boot probe 2026-12-19" });
  nodes.push({ id: "amu-adr0400-port-allowlist", stack: "amu", title: "Add out-u8 COM1 (0x3f8..) and 0xf4 to the ADR 0400 literal port allowlist (saves about 25 asm lines)", deltas: {}, bp: 0, effort: 2, repo: AMU, lockFiles: ["docs/adr/0400-literal-output-ports-for-the-aiueos-object-route.md"], prerequisites: [], state: "blocked", stateRef: "E7107 today", covers: ["assembly-free entry: port allowlist decision"], source: "coordinator handoff 2026-12-18", ownerGate: GATE.portAllowlist });
  nodes.push({ id: "amu-s1-f1f2f3-and-lean4-verify", stack: "amu", title: "Signed aarch64 F3, cross-host F1=F2=F3 equality and an eleventh Lean 4 backend proof package", deltas: {}, bp: 0, effort: 6, repo: AMU, lockFiles: ["proofs/lean", "seed/bootstrap"], prerequisites: [], state: "done", stateRef: "amu#1954 merged 8bd14b37: signed F1=F2=F3, cross-host equality, Lean 4 package 11; follow-up fixed-point receipt amu#1910 merged a4c3bed6b514118c4d36fe0cd93f20ee3281f035 (2026-12-22, KOTOBA-999: docs/qualification/kotoba999-amu1910-f1-f2-f3-fixedpoint-20261222.json + s3/s5 reseal; no score change)", covers: ["F1=F2=F3", "Lean4 10pkg"], source: "maturity-data.mts (step landed; its deltas are in the amu scores)" });
  // amu-s2's verification gate is a five-target matrix: aarch64 + SMP MMIO (ADR-0410 L1
  // MMIO), Wasm32, Windows PE32+, iOS and Android physical. Each target carries 1/5 of
  // the step (DECISIONS: decision:amu-s2-split). The first two are agent work on gad
  // KVM / QEMU / wasm runtimes; the other three need an owner step and are never counted.
  const AMU_S2 = "amu-s2-multi-isa-targets-and-smp-mmio";
  const s2part = (id: string, title: string, extra: Partial<GapNode>): GapNode => ({
    ...roadmapNode("amu", AMU_S2, { repo: AMU, lockFiles: ["seed/emit"], state: "open", stateRef: "in-seed emitters at amu#1939", covers: [title] }, 1 / 3), // the step delta left after the wasm32 (amu#1964) and aarch64 SMP MMIO (amu#1967) parts were counted, over the three open owner parts
    id, title, ...extra,
  });
  nodes.push(s2part("amu-s2-aarch64-smp-mmio", "aarch64 multi-ISA codegen and SMP MMIO (ADR-0410 L1 MMIO), verified on gad KVM / QEMU", { effort: 6, deltas: {}, state: "done", stateRef: "amu#1967 merged 50830488: Kotoba MMIO (PL011 window + dsb) and the ADR 0416 system registers (MPIDR / TPIDR / CNTVCT) on 4 cores at EL1, QEMU virt on Mac HVF, Mac TCG and gad TCG, fixture objects equal across the Mac and gad compilers; SMP atomics amu#1955 (0897e30d), sysreg ADR 0416 amu#1963 (4b32f7a5); counted +2.4 isaTargetCoverage" }));
  nodes.push(s2part("amu-s2-wasm32-matrix", "Wasm32 target in the seed matrix (wasm32-wasi runtime landed in amu#1946)", { effort: 2, deltas: {}, state: "done", stateRef: "amu#1964 merged 2b5d5eba: 19/19 Embench kernels on wasm32-wasi equal native, x86_64 report byte-identical; counted +2.4 isaTargetCoverage" }));
  nodes.push(s2part("amu-s2-l1-windows-pe32", "Run seed-emitted PE32+ natively on Windows", { effort: 2, state: "blocked", stateRef: "needs an evaluation licence", ownerGate: GATE.windowsLicence, lockFiles: [] }));
  nodes.push(s2part("amu-s2-l1-ios", "Run seed-emitted iOS output natively", { effort: 2, state: "blocked", stateRef: "needs a developer signing identity", ownerGate: GATE.iosSigning, lockFiles: [] }));
  nodes.push(s2part("amu-s2-l1-android-physical", "Run seed-emitted Android output on an inventoried physical device (ADR-0410 L1)", { effort: 2, state: "blocked", stateRef: "no Comet Q / Lab LAN Android device in inventory", ownerGate: GATE.androidPhysical, lockFiles: [] }));
  // s3 runs on Cuttlefish linker64 (a VM) and s4 measures x86_64 / aarch64: both need only
  // the agent part of amu-s2, never the Windows / iOS / Android-physical targets.
  nodes.push({ id: "amu-s3-dynamic-elf64-pic-plt-got", stack: "amu", title: "Live-execute seed-built multi-module ELF64 ET_DYN with DT_VERNEED and General-Dynamic PT_TLS on Cuttlefish linker64", deltas: {}, bp: 0, effort: 10, repo: AMU, lockFiles: ["seed/emit"], prerequisites: [], state: "done", stateRef: "amu#1960 merged 825aca45: live bionic linker64 run of seed-built ET_DYN + GD TLS", covers: ["seed ET_DYN"], source: "maturity-data.mts (step landed; its deltas are in the amu scores)" });
  // Owner decision 2026-12-18 (DECISIONS[1]): the static SIR capacity raise is approved
  // and same-kind raises are agent-decided under the safety bar, so this node has no gate.
  nodes.push({ id: "amu-sir-capacity-655360", stack: "amu", title: "Raise the amu static SIR capacity 589824 -> 655360 (seed/MEMORY-MAP override; MM-WORDS 32768000 < 2^25)", deltas: {}, bp: 0, effort: 1, repo: AMU, lockFiles: ["seed/MEMORY-MAP", "seed/00-ns-static.kotoba"], prerequisites: [], state: "done", stateRef: "amu#1953 merged 2520130d: SIR 655360, MM-WORDS 32768000 < 2^25", covers: ["static SIR capacity"], source: "amu#1953; owner decision 2026-12-18" });
  const s4 = roadmapNode("amu", "amu-s4-opt-regalloc-release-cli-qual", { repo: AMU, lockFiles: ["seed/opt", "bench/embench"], state: "in-progress", stateRef: "amu#2069 MERGED 7dd94ac3b2a63e596be33eb6f97925769bcd2eb3 (2027-01-01T04:13:12Z, amu-s4 Lever 9 quiet-core confirmation, docs/qualification/kotoba1045-s4-lever9-embench-quiet-confirm-20270101.json, zero compiler/seed changes, preserves 20270101 historical receipt untouched): quiet-core 24R 3-way rotating-order paired Embench on gad core pair 9 & 25 [98.99%->96.52% idle, loadavg 46.36->47.48, 19/19 parity, 0 discarded, perf_event_paranoid=4]: baseline 0ccfc386f = 1.2631x [matches Lever 8 quiet 1.2628x within 0.0003x] -> Lever 9 82ca08cc [d9f018d2] = 1.1826x CPU, 1.1798x wall, 1.1735x min [l9/b=0.9363, -6.37%], x86_64 <= 1.20x Embench sub-gate ACHIEVED on quiet core; receipt_privacy Findings {}, evidence.py check PASS, static-ratchets 7/7 PASS, perf-contract-amu PASS, 8/8 merge_group green; ONLY x86_64 <= 1.20x Embench sub-gate achieved — amu-s4 stays in-progress for separate aarch64-macos <= 1.00x / full M104 cross-ISA release-CLI qualification [native-product.json requiresOwner: true] and KOTOBA-296 physical sub-gates, uncounted); amu#2068 MERGED 82ca08ccff611789fca24fcb090d844c1f3ff35d (2027-01-01T03:34:44Z, amu-s4 Lever 9 + repin-all-pins.cljc cleanup: merged #2066 0ccfc386f cleanly with zero additional Rule 32 raise [MM-WORDS 33390592 < 2^25], seed/70-x86_64-linux.kotoba 4782 lines [39-helper refactor: full-u? 16-tap unroll, imulq c1?/d5? + yield-dead? direct %rax load, 4-op %rcx shift-or/and-or fusion, incq+movzbl/andl, spilled/reg movzbl byte-extract fusion, constant quot magic multiplier, runtime R1 exact divisibility, runtime R2b Euclidean step reusing %rdx, direct-dst? inlining, tightened xg-join-t], contracts/ratchet-baseline.json seed/70=4782 [+5 stale #2066 entries], repin-all-pins.cljc try/finally temp cleanup [--keep-tmp, 0 leaks]; AWAI-18 24R 3-way paired Embench [d9f018d2 vs 0ccfc386f a00c109d vs clang 18.1.3 -O2, 19/19 parity, 0 discarded]: CPU vs C 1.2558x -> 1.1895x [l9/b=0.9472], wall 1.2430x -> 1.1891x [contention caveat: load 46.16->45.58, pinIdleInitPct=6.12%]; prior runs vs 1ebb9af93: v6 [load 15.74->14.75] 1.3062x->1.2345x [l9/b=0.9451], 7084a981 [load 27.51->28.93] 1.3216x->1.2587x [l9/b=0.9524], 7c88e91c [load 49.22->43.39] 1.3772x->1.2875x [l9/b=0.9349]; F1=F2=F3 d9f018d2/2a13f0bc, diff-fuzz 5/5 [4000/4000 Linux fuel, 654/654 fold+cases, 600/600+24/24 kx64, 150/150 maps/model, 196 ok maps/projects, 71/71 last_check], s3/s5 resealed, receipt_privacy Findings {}, evidence.py check PASS, lever{5..9} 10/10, 74/74 PR + 8/8 merge_group green; stays in-progress honestly until quiet-core [load < 12] confirmatory 24R Embench validates <= 1.20x without contention, uncounted); amu#2067 MERGED 1ebb9af9338f831ba6f17fe8c069d0ab0066915e (2026-12-31T23:31:31Z, amu-s4 Lever 8: OP-BIN 11 xg-mulhi64-fn?, xg-lh-wrap + mulc LICM, xg-il-fn param aliasing + Cval const-arg propagation, 5/7-op %rcx shift-or fusion, S[1]=2 post-setup leaf, bot-u4? bottom-tested 4x unroll, testl, unsigned u-lt, S[204] bool-%rax, lea mul [xg-rdia2 dropped after A/B regression]; refreshed contracts/ratchet-baseline.json [seed/70-x86_64-linux.kotoba: 4271 + 5 stale #2062 entries synced, count: 65] & Rule 32 MM-SIR-CAP 688128->753664 [MM-WORDS 33390592]; quiet 24R 3-way rotating-order paired Embench on gad load 4.92->4.58 CPU 9 100% idle clang 18.1.3 -O2 19/19 parity 0 discarded: CPU vs C 1.3356x -> 1.2628x [0.9455x, -5.45%, only 0.0628x from <= 1.20x], wall 1.3265x -> 1.2581x, cycles 1.3990x -> 1.3166x, instructions 0.8158x [-18.42%], branches 0.7829x [-21.71%]; top 5: aha-mont64 1.4592x->1.0452x [ins -54.45%], huff-freq 1.4320x->1.0563x, matmult-int 1.3753x->1.1780x, sglib-hash 1.7015x->1.5121x, edn-fir 1.6111x->1.4898x; worst 3: ud-modinv 1.3709x, picojpeg-dct 1.6719x, qrduino-gf 1.5034x; next Lever 9 targets: picojpeg-dct [1.6719x], aes-mix [1.6222x], sglib-hash [1.5121x], qrduino-gf [1.5034x], edn-fir [1.4898x]; x86_64 <= 1.20x still unmet, uncounted); amu#2063 MERGED 963366c7c286f31e1ad3c7017ed7221b462d168b (2026-12-31T18:04:39Z, amu-s4 Lever 7: xg-va-opt single-user vector-assoc in-place + leaf-safe slot 209, Srw single-use let exclusion + 4x counted loop unroll, OP-CMP NOT AND/OR fusion, Vmod==2 pre-loop vcache + xg-il-fn up to 2 back-edges [Shape 3 dropped after A/B regression]; Rule 32 raises MM-TOK-CAP 1064960->1097728 digest 19ef826f617c911af9d9c5d0c518e06661ace15b332f9e561a106db649d84a61, MM-NODE-CAP 884736->917504 digest e14b74ad071fd24a1788d6e63edc9790eb99bf44f05c7b7993efabcd9e19a586, MM-WORDS 33128448; AWAI-18 24R 3-way rotating-order paired Embench on gad pinCpu=9 sibCpu=25 loadAvg 29.57->27.86 clang 18.1.3 -O2 19/19 parity zero discarded: CPU vs C 1.4740x -> 1.4113x [0.9574x vs base], wall 1.4570x -> 1.3980x, insns 0.9338x, branches 0.9162x, cycles:u 1.0045x under host load; top wins huff-freq 0.6808x [2.3513x->1.6008x], shellsort 0.7150x [1.4979x->1.0710x], sglib-hash 0.8580x [1.9599x->1.6816x], edn-fir 0.9745x [0.5953x br]; 8/8 merge_group green selfhost-native 53011664582, F1=F2=F3 93e049e8.../a1e0c5cb..., diff-fuzz 1856/1856 + 224/224, PASS_X86_BC_SAFETY, both-arch headroom, s3/s5 resealed, receipt_privacy Findings {}; stale contracts/ratchet-baseline.json:314 seed/70-x86_64-linux.kotoba 2808 vs 2977 main / 3454 tracked for Lever 8; x86_64 <= 1.20x still unmet, uncounted); amu#2060 MERGED 7f9c67a8bb6a53ef70673cd7530350791a50e7fd (2026-12-31T14:05:13Z, amu-s4 Lever 6: inner-loop read-only vcache bounds & counted-loop fuel hoisting, 32 mod 64 body alignment, Rule 32 MM-NODE-CAP 884736 digest 7e32959b79402abb80757a0f0531dd0d75a17c2059fbf8c29f8b47ec0026e560; 24R rotating-order paired Embench on gad vs clang 18.1.3 -O2 load 11.45-12.49 19/19 parity: CPU 1.4519x -> 1.4042x, wall 1.4041x -> 1.3686x, insns 0.9347x, branches 0.7454x, top wins edn-fir 0.8449x, picojpeg-dct 0.8890x, statemate-fsm 0.8938x, sglib-hash 0.9293x, aes-mix 0.9321x; 1856/1856 linux & 224/224 kx64 diff-fuzz, F1=F2=F3 edcbd621, s3/s5 resealed, 68/68 PR + 7/7 merge_group green; x86_64 <= 1.20x still unmet, uncounted); amu#2058 MERGED dcc41f838b150d3eeb5163657217b1b355314740 (2026-12-29T21:13:30Z, amu-s4 Lever 5: 3-slot vcache, leaf inline OP-VEC/conj, 32B anti-straddle; 24R rotating-order paired Embench on gad CPU 15 vs clang 18.1.3 -O2: 1.5679x -> 1.4410x [-8.1%], cycles 0.9059x, insn 0.8827x, 19/19 parity, diff-fuzz 1856/1856 + 224/224; <= 1.20x still unmet, uncounted); amu#2057 MERGED 7f96480cd14804c1313c2f0710367f8f8f242323 (2026-12-29T18:56:14Z, KOTOBA-1088 #2 :document return E2104 + #3 E7106 qwen35-*, KOTOBA-1088 4/4 Done, uncounted); amu#2056 MERGED 7f0cc5bfe83b008040be46c618e3ae47d6fde31d (2026-12-29T16:39:03Z, KOTOBA-1088 #4 __nm-*/__r6-* E7102 + bytes-of-n perf fix, uncounted); amu#2050 MERGED cac604cadad5467736e236245ad5b4b11175c3cb (2026-12-29T07:20:54Z, v0.1.0-preview.5: KOTOBA-1086 in-place single-owner B+tree + string key cache, KOTOBA-1095 loop helper inlining & branchless lowering; 24-round 19 Embench vs Clang -O2: Apple M4 GEO19 p50 1.2935x [was 1.3655x], Linux x86_64 GEO19 p50 1.5460x [was 1.5729x, <= 1.20x still unmet]; top 10 MB M4 240.5 ms / Linux 281.8 ms; PASS_ALL_PINS_FIXED_POINT, kotoba/lib/ sweep 1897 new_ref=0, diff fuzz 2,304/2,304 macOS & 2,754/2,754 Linux; uncounted); amu#2049 merged d7254d11e0be188c0d49ac9c088532f1d210bb30 (2026-12-25, v0.1.0-preview.4: file/stdin I/O, cross-compile x86_64-linux/wasm32-wasi, ADR 0432 in-place vector conj, large maps/sets; x86_64 Embench <= 1.20x still unmet; uncounted); amu#1910 merged a4c3bed6b514118c4d36fe0cd93f20ee3281f035 (2026-12-22, KOTOBA-999: AArch64 fixed-region vector read immediate-ADD translation validator in seed/41-a64gen.kotoba, 2 accepted + 3 byte-identical refusals, F1=F2=F3 receipt kotoba999-amu1910-f1-f2-f3-fixedpoint-20261222.json; no x86_64 <= 1.20x Embench change, uncounted); lever 4 landed as amu#1977 b0e2fba2332065b5473cb1fe6c3e419ee8584f51 (2026-12-22T07:41:11Z, ADR 0428: register cache + r13 disp8, PASS_ALL_PINS_FIXED_POINT, F1=F2=F3 Mac ecb00e20 / gad c5372225, 6/6 safety checks, headroom TOK 128381 / NODE 121675 / FN 1276, s3/s5 reseal, 58/58 CI pass); supersedes the parked-unmerged note (amu branch kotoba-1045-s4-lever4; decision kotoba-1045-amu-s4-lever4-adopt): the register vector cache measured 1.7567 -> 1.7659 and 1.7592 -> 1.7645 (41 rounds each, quiet gad), its pointer-only form 1.7603 / 1.7608, no gain; picojpeg-dct showed a front-end layout effect (starved dispatch slots 8.7M -> 39.7M at 3.4 % fewer instructions); a 16-byte loop-entry alignment probe measured 1.7566 -> 1.7509 once at load 7; amu-x86-uefi-pe32-application goes first (kotoba-1045-amu-uefi-vs-s4-order); lever 3 amu#1975 merged 319956a8 (ADR 0426, x86_64 loop rotation: a back edge repeats the loop test): gad Embench geomean vs clang -O2 1.7543x -> 1.7248x (15 rounds), 1.7488x -> 1.7231x and 1.7651x -> 1.7340x (41 rounds each), rotating order, one-minute load 7-13; the register-resident vector cache stays open as a later lever; lever 2 amu#1972 merged d2048c13 (ADR 0423, a pure and / or test of a recur select folded to one branch): gad Embench geomean vs clang -O2 1.7650x -> 1.7488x (19, rotating-order run of 15 rounds, shared host; huff-freq 2.935 -> 2.547, the other 18 binaries byte-identical); lever 1 amu#1971 merged eac9068b (ADR 0422, one stack touch at startup): 1.819x -> 1.789x in a fixed-order run, 1.7889x -> 1.7650x in the same rotating run, empty-program page faults 246 -> 8; round 2 amu#1953 merged 2520130d: 1.725878x / 1.753916x (19) and 1.587083x / 1.589406x (14) paired vs <= 1.20x, not reached; 2026-12-18 gad A/B (amu kotoba-1045-s4-backedge, not merged): back-edge fuel fusion 1.674x -> 1.696x and interval register sharing 1.762x -> 1.772x, cycles within ~1%; amu runs 1.3-15x the instructions of clang -O2 at IPC ~6-8, so the gap needs SIMD vectorization, in-place vector updates for provably dead vectors or inlining past the 48-temp limit; amu#2070 MERGED f434f144df794e96bf3f3115137e9e560a394c74 (2027-01-01T06:05:17Z, 8/8 merge_group green, uncounted, zero score change): aarch64-aiueos-kernel-v1 .bss/.high_bss array stubs (bss-addr-<k>-<N>/highbss-addr-<k>-<N>, ADR 0385/0387, ET_REL+ET_DYN) resolving E7102 detail 1 across 13/13 M3 live .bss engines in kotoba 358e5d6c4 (arm64-ios MH_DYLIB stays refused E7102, AARCH64_ONE_EXPORT_SHA256 d710bd01... unchanged, qemu-aarch64-static a=87 b=107 exit 0, F1=F2=F3 Mac 65d8e4a7.../x86_64-linux ff9b3960..., zero Rule 32 raise); amu#2072 MERGED 2d0978c2e6fb4fa7a0b649defef31cf0d5dcbcac (2027-01-01T09:31:18Z, 8/8 merge_group green, uncounted, zero score change): dual-ISA kernel-try-lock-u32/unlock-u32 on standalone --artifact object (XK-LOCK-FIRST=56, non-lock one_x64.o 4d68de1d.../one_a64.o d710bd01... unchanged), dual-ISA locked multi-module --artifact object (--source-path/--source-lock, kp-obj-elf/kp-copy-link-m, ao-stack-args 6..16), profile-0 dynamic outgoing stack slot bug fixed live on gad@gad (seed/70-x86_64-linux.kotoba:349, sum12 ms=76/mr=100 on both x86_64 & NDK r27c AArch64), Rule 32 MM-NODE-CAP 917504->933888 (digest ec4980d6b0e973d67f3d6517605f1bd026ff44bd7e8efec8ab60f9a2ddd00837, evaluateCompilerStaticCapacityRaise 2026-12-18.4, agent-autonomous-execute, requiresOwner: false, MM-WORDS 33521664 < 2^25), F1=F2=F3 gad@gad e3bc4819460ddcbf14a17d597ec4d24964212f8ad48418d6abc6eab75803111d (9348256 B) / Mac container 7d6ec025ddf8abf4b69bb1d946315f88a878f382b78e32593f01167d3a411f45; 3-way matrix vs kotoba 358e5d6c4: 13/13 M3 live .bss engines PASS dual-ISA, mldsa_verify LOCK(4) & mldsa_sample LOCK(2) PASS dual-ISA, value_runtime_syscall_plan & value-handle-plan PASS dual-ISA, value_handle_arena cleared E2101 -> ADR 0373 E7106 detail 7, cid-v1-admit & value_runtime_* cleared E2004; intentional fail-closed boundaries unchanged (ADR 0400 E7107, ADR 0384 sha256:252 E2108, ADR 0373 E7106 [value_handle_arena detail 7, digest_equal detail 20, ed25519_verify detail 9, sha512_stream detail 1407], image-private E2101 [kernel-load-u8-64k, value_runtime], o1_pmm_vmm_live kernel-fence-full on aarch64); post-merge mac-root job 164491901613 on 2d0978c2 failed KOTOBA-1081 step 10 (merge_group 8/8 green before merge); kotoba pinned amu bump 82ca08cc -> 2d0978c2 not yet landed; kotoba#1527 MERGED 1c3d646b495ef5470ff20f8f04c8ee4ecd33bcd7 (2027-01-01T11:03:13Z, 9/9 merge_group green, uncounted, zero score change): bumped kotoba pinned amu 82ca08cc -> 2d0978c2e6fb4fa7a0b649defef31cf0d5dcbcac (AMU_PINNED_OK files=41, amu#2070 + #2072); full dual-ISA M3 matrix (honestly distinguished from earlier 13/13 subset): 17/17 M3_MODULES, 15/18 DRIVER_SOURCES, 13/14 live .bss engines, 32/35 linked sources PASS both x86_64 & aarch64-aiueos-kernel-v1; remaining 3 x86_64-only DRIVER_SOURCES: o1_pmm_vmm_live (E2101 kernel-fence-full), o1_e1000e_driver (E2101 kernel-out-u32), o1_kernel_codegen (E7101 detail 16); ML-DSA-65 locked multi-mod --artifact object: 3/3 dual-ISA PASS (mldsa_ntt 15,177 B/10,289 B, mldsa_sample 47,682 B/34,602 B, mldsa_verify 88,161 B/62,427 B); gad@gad KVM M3 byte-identical ELF (1,422,344 B, sha256=30e1beb26edb87707bdbc9d6cd8d25c1411d8c13e338b7c679b8772d7243f7f8, exit=85, checks=907, objects=17, exports=133, 40/40 mutants, 99.93% Kotoba .text, aiueos_m3_bss_end=0x287000, 1,508.00 KiB headroom, no-NIC exit=87); x86_64 contract vectors 13/13 PASS (reproduced=156/7, totalReproducedObjectsVerified=150, ring0PrivilegedCount=6, otherReproducedObjectsNotYetWired=0, 1,407 vectors / 1,821 steps / 932 memory assertions); aiueos#148 & #406 re-measured under 2d0978c2e6fb: value_handle_arena cleared E2101 -> ADR 0373 E7106 detail 7 (region extent source unknown), cid-v1-admit & value_runtime_{cas_verify,provider_transport,dispatch,entry} cleared E2004 -> aiueos/sha256.kotoba:192 E2101 kernel-load-u8-64k (digest_equal E7106 detail 20; sha256 E2108 >8 params), value_runtime_{capability_table,provider_policy,domain} E2101; amu#2078 MERGED 4ca9a625ac38b53ef312ce60d9d8c11c724257a6 (2027-01-02T07:49:56Z, uncounted, zero score change): AArch64 kernel-fence-load/store/full (dmb ld/st/sy) + object-route OP-STR/RT-STRING-LENGTH-VIA/8B .text pad/AAPCS64 :f64 -> DRIVER_SOURCES dual-ISA 15/18 -> 17/18 PASS (14/14 live .bss; o1_e1000e_driver fail-closed E2101 kernel-out-u32), 1-round PASS_ALL_PINS_FIXED_POINT; kotoba#1539 MERGED e12671e9a335ec37ab872a0e1fc585da2e8055b5 (2027-01-02T08:33:49Z, uncounted, zero score change): amu pin 2d0978c2e6fb -> 4ca9a625ac38 (AMU_PINNED_OK files=41, M3 1,422,344 B sha256=942585354a72cd85511db05146952a97fc59d4e452d187553bc9f374b951bbfd exit=85 checks=907, no-NIC exit=87, contract vectors 13/13 150+6, repro 156/7, PASS_SOURCE_PIN_AUDIT 1943+26); amu#2079 MERGED 679d7eff20ad93707d83b6bb81e05c33f4a5d53b (2027-01-02T10:28:07Z, KOTOBA-1045, item:1946, uncounted, zero score change): seed/41-a64gen.kotoba t2-limm-rep (N=0, es=2/4/8/16/32, skip hoist in t2-hoist-want?) + a64-va-opt (RT-VECTOR-ASSOC 184->208, tightened OP-RT 160 Sbad[src]=1 guard, lw-ar-op? arena clearing; shifted-register ALU fusion reverted after crc32/aes-mix regressions), Rule 32 rebalance (MM-WORDS < 2^25, heap unchanged: static MM-SIR-CAP 720896->753664, MM-OUT-CAP 11534336->11403264, MM-WORDS 33521664; core MM-SIR-CAP 491520->524288, MM-WORDS 19398656, restoring G1=G2=G3), a64box.py slot 26 (+208 assoc_in_place) + test_a64box.py, registry-arm.kotoba (edn 27,304->27,296 -8 B bf5330d9->073f1326, picojpeg 113,728->113,720 -8 B 998d3880->d85837af, CI run 53278767338), ratchet seed/41-a64gen.kotoba 26384->26769, repin-all-pins.cljc 2 rounds PASS_ALL_PINS_FIXED_POINT; Apple M4 24 rotating 3-way rounds (19/19 parity, 13/13 soundness, 0 discarded, load 23.63->25.51 AC power, docs/qualification/kotoba1045-s4-a64-embench-20270102.json): GEO19 CPU p50 1.2569x -> 1.2011x (opt/base 0.9557x, -4.43%), CPU min 1.2707x -> 1.2149x (-4.39%), wall p50 1.2228x -> 1.1775x (opt/base 0.9630x, -3.70%), huff-freq 1.9182x->1.2788x (c184: 1->0), shellsort 1.3527x->1.0007x (c184: 3->0), bitcount 1.4651x->1.2568x, crc32 0.8309x->0.8202x, sglib-hash 1.3774x->1.3678x (c184: 1->0), qrduino-gf 1.2235x->1.2179x (13 other kernels byte-identical); aarch64-macos <= 1.00x remains unmet (~16.7% remaining); F1=F2=F3 M4 5d8a20c5e70b2903b81d1a475bd70ec3483b2b5c0b6df27f919bf21ed5a1f985 (5,209,379 B, signed 587fab7d657bc814...), Core G1=G2=G3 078ae0d2992fd233b31d09576a3086dca1563a5d9749ce0a251bc864fed9c765 (3,332,939 B), x86_64-linux gad F1=F2=F3 f1479bd66c2cf0a9396929da65927d4c3485c97433db42c3827e255cf01800a3 (8,613,416 B); static-ratchets 7/7 (+10/10 tests), receipt_privacy.py 0 findings, evidence.py check PASS, PASS_ORDINARY_MACOS_CLI 191 observations, PASS_PUBLIC_MACOS_PRODUCT, 13/13 soundness; amu-s4 stays in-progress honestly (native-product.json & KOTOBA-296 untouched, seed/70/seed/74/ADR 0400 untouched); physicalScorePct=0, strictHardwareVerified=false, hardwareGateScore=0, hardwareDrivers<=15", heldBy: "dispatch:ctx_f154b66e1ebb", covers: ["x86_64 Embench <=1.20x"] });
  nodes.push({ ...s4, prerequisites: ["amu-s2-aarch64-smp-mmio", "amu-sir-capacity-655360"] });
  nodes.push({ id: "amu-s5-dwarf-defcid-cache-ksl2", stack: "amu", title: "In-CLI DWARF variables/frames and the distributed DefCID build cache on native-typed and Linux CI", deltas: {}, bp: 0, effort: 6, repo: AMU, lockFiles: ["cli/dwarf", "cli/cache"], prerequisites: [], state: "done", stateRef: "amu#1961 merged ea6ccf52: live unwind through --dwarf frames, DefCID store reused across runners; native-typed --dwarf / --cache-dir case; follow-up tooling note (uncounted, seed/ untouched): amu#2051 merged bf3a44ef3e5310c70b35a326797e072848896ba4 (2026-12-27, KOTOBA-1102: tools/typed-mts/ real @osdk/client@2.107.0 E1/E2/E3 verification & proposal-only cost-performance receipt, synced in kotoba-lang#1057); amu#2054 merged 1ec244c0658674fa8f5933741cbac46143d61182 (2026-12-29T09:38:07Z, KOTOBA-1105/KOTOBA-238: tools/typed-mts/ & .github/workflows/typed-mts.yml only, seed/ untouched; exact-pinned pnpm-lock.yaml + S5 verification manifest & fail-closed admit/run-admitted CLI, 30/30 tests green, typed-mts-conformance stays D4 non-required)", covers: ["seed DWARF", "DefCID cache"], source: "maturity-data.mts (step landed; its deltas are in the amu scores)" });
  nodes.push(roadmapNode("amu", "amu-s6-7735hs-physical-boot-signoff", { repo: AMU, lockFiles: [], state: "blocked", stateRef: "KOTOBA-296", covers: ["hardwareValidationSignoff"], ownerGate: GATE.p5Physical }));
  nodes.push(roadmapNode("amu", "amu-s7-external-compiler-slo", { repo: AMU, lockFiles: [], state: "blocked", stateRef: "90-day SLO stays uncounted; amu#2049 (d7254d11e, v0.1.0-preview.4) and amu#2050 (cac604cad, v0.1.0-preview.5) merged on main while native-product.json release qualification and 90-day external SLO remain requiresOwner: true and uncounted", covers: ["releaseEcosystemSlo"], ownerGate: GATE.externalHumans }));

  // AIUEOS (os). The O1 C part is done (kotoba#1437); it carries no points here
  // because maturity-data.mts has not been recomputed for it.
  nodes.push({ id: "os-cfree-o1-c-path", stack: "aiueos", title: "C-free O1 path: m3_harness.c (187 lines) replaced by Amu-compiled Kotoba", deltas: {}, bp: 0, effort: 16, repo: KOTOBA, lockFiles: [OS_LOCK], prerequisites: [], state: "done", stateRef: "kotoba#1437 merged f786d5c7", covers: ["C-free kernel: C part"], source: "kotoba#1437" });
  nodes.push({ id: "os-cometq-7735hs-inventory", stack: "aiueos", title: "Comet Q 7735HS non-destructive inventory (serial, ABI, image hash); uncounted", deltas: {}, bp: 0, effort: 3, repo: KOTOBA, lockFiles: ["docs/7735hs-inventory"], prerequisites: [], state: "open", stateRef: "owner-gates rule 16 inventory; aiueos#558 (b8fdc461e237c361471f20d36a24d37ad5566bc7, 2026-12-29) read-only preflight docs/evidence/7735hs-cometq-inventory-20261229.json (CID bafyreib4hh6iw7xroph65dzyjtnnvbvysvmsynlwwudcrfz3g3e7oulmz4): status=blocked-unverified-inventory, cometQReachable=false, admissibleForPhysicalFlash=false, 10 missing fields [compatibilityVerified, imageSha256, rollbackPathVerified, targetDeviceConfirmed, inventory.inventoryId, inventory.inventoriedAt, inventory.serialSha256, observed.serialSha256, inventory.imageSha256, observed.imageSha256], physicalScorePct=0, strictHardwareVerified=false, hardwareGateScore=0, hardwareDrivers<=15; aiueos#559 (30006f06d, 2026-12-29) adds ready-to-fill 10-field Comet Q owner inventory JSON schema/template (docs/schemas/7735hs-cometq-owner-inventory.schema.json & docs/schemas/7735hs-cometq-owner-inventory.template.json; empty template dry-run stays blocked-unverified-inventory, physicalScorePct=0, strictHardwareVerified=false, hardwareGateScore=0, hardwareDrivers<=15) (uncounted)", covers: ["Comet Q 7735HS non-destructive inventory"], source: "item 1172 done-means" });

  // The assembly-free entry has no compat surface of its own, so the rubric gives it no
  // separate points; it is tracked because m3_entry.S grew past its ceiling.
  nodes.push({ id: "os-asm-free-entry", stack: "aiueos", title: "Assembly-free O1 entry: replace m3_entry.S (277 lines after kotoba#1437, ceiling 220) with Amu-emitted entry code", deltas: {}, bp: 0, effort: 8, repo: KOTOBA, lockFiles: [OS_LOCK, "lib/kotoba.aiueos/os/aiueos/m3-zygote-art-kernel-link/m3_entry.S"], prerequisites: ["amu-adr0400-port-allowlist", "amu-x86-system-insns", "os-cfree-o1-c-path"], state: "open", stateRef: "kotoba#1437 f786d5c7 (C 187 -> 0, asm 202 -> 277)", covers: ["C-free kernel: asm part"], source: "coordinator handoff 2026-12-18; kotoba#1437 diff" });
  const surfaceLever = new Map<string, string>();
  const physicalNodes: GapNode[] = [];
  for (const L of OS_LEVERS) for (const s of L.surfaces) surfaceLever.set(s, L.id);
  for (const L of OS_LEVERS) {
    const d: Record<string, number> = {};
    let bp = 0;
    let effort = 0;
    const pre = new Set<string>(L.extraPrereqs ?? []);
    for (const sid of L.surfaces) {
      const s = surfaceById.get(sid);
      if (!s) throw Error(`compat surface ${sid} missing from lang/aiueos-aosp-compat-ontology.kotoba`);
      const x = deltas.get(sid)!;
      const physical = L.physicalParts?.[sid];
      if (physical) {
        physicalNodes.push({
          id: physical, stack: "aiueos", title: `Bare-metal boot part of ${sid} (${L.id}): the same image on a physical board`, deltas: { [x.dimension]: x.delta }, bp: x.remainingBp,
          effort: 4, repo: KOTOBA, lockFiles: [], prerequisites: [L.id], state: "blocked", stateRef: "KOTOBA-296 physicalScorePct=0, requiresOwner=true",
          covers: [`${sid}: bare-metal boot`], source: `lang/aiueos-aosp-compat-ontology.kotoba surface ${sid} (remaining ${x.remainingBp} bp after ${L.id})`, ownerGate: GATE.a64Physical,
        });
        d[x.dimension] = d[x.dimension] ?? 0;
      } else {
        d[x.dimension] = (d[x.dimension] ?? 0) + x.delta;
        bp += x.remainingBp;
      }
      effort += s.effort;
      for (const dep of s.dependsOn) {
        const lever = surfaceLever.get(dep);
        if (lever && lever !== L.id) pre.add(lever);
      }
      const c = CONSTRAINT_NODE[sid];
      if (c) pre.add(c);
    }
    if (L.surfaces.some((s) => s.startsWith("l2-"))) pre.add("os-cfree-o1-c-path");
    nodes.push({
      id: L.id, stack: "aiueos", title: L.title, deltas: d, bp, effort, repo: KOTOBA, lockFiles: L.lockFiles,
      prerequisites: [...pre].sort(), state: L.state, stateRef: L.stateRef, heldBy: L.heldBy, ownerGate: L.ownerGate,
      covers: L.covers ?? L.surfaces, source: `lang/aiueos-aosp-compat-ontology.kotoba surfaces ${L.surfaces.join(", ")}`,
    });
  }
  nodes.push(...physicalNodes);
  nodes.push({
    ...roadmapNode("aiueos", "os-o2-7735hs-p5-baremetal-boot", { repo: KOTOBA, lockFiles: [], state: "blocked", stateRef: "KOTOBA-296 physicalScorePct=0, strictHardwareVerified=false, devicePassCounted=false", covers: ["hardwareGateScore", "locked green boot and PK/KEK/db", "TEE KeyMint", "ACPI", "Radeon 680M", "real NICs", "hardwareDrivers above 15"], ownerGate: GATE.p5Physical }),
    prerequisites: ["os-cfree-pmm-vmm", "os-cometq-7735hs-inventory"],
  });
  nodes.push(roadmapNode("aiueos", "os-o5-external-fleet-ota-slo", { repo: KOTOBA, lockFiles: [], state: "blocked", stateRef: "90-day SLO stays uncounted", covers: ["externalProductionSlo"], ownerGate: GATE.externalHumans, prerequisites: ["os-o2-7735hs-p5-baremetal-boot"] }));

  return nodes.sort((a, b) => a.id.localeCompare(b.id));
}

export function validateGapNodes(nodes: readonly GapNode[]): void {
  const ids = new Set<string>();
  for (const n of nodes) {
    if (ids.has(n.id)) throw Error(`duplicate GapNode ${n.id}`);
    ids.add(n.id);
    if (!/^[a-zA-Z0-9][a-zA-Z0-9_.:-]{0,119}$/.test(n.id)) throw Error(`bad GapNode id ${n.id}`);
    if (!(n.effort >= 0) || !Number.isFinite(n.effort)) throw Error(`bad effort on ${n.id}`);
    if (n.ownerGate && classifyGate(n.ownerGate.features) === "a" && n.ownerGate.route !== "fail-closed-unknown-gate" && n.ownerGate.route !== "owner-gate-until-wave" && n.ownerGate.route !== "owner-hold") {
      throw Error(`${n.id}: a class-a gate is owner-gated only until its wave or while unknown`);
    }
  }
  for (const n of nodes) for (const p of n.prerequisites) if (!ids.has(p)) throw Error(`${n.id}: unknown prerequisite ${p}`);
  // Acyclic.
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const mark = new Map<string, 1 | 2>();
  const visit = (id: string, path: string[]) => {
    if (mark.get(id) === 2) return;
    if (mark.get(id) === 1) throw Error(`prerequisite cycle: ${[...path, id].join(" -> ")}`);
    mark.set(id, 1);
    for (const p of byId.get(id)!.prerequisites) visit(p, [...path, id]);
    mark.set(id, 2);
  };
  for (const n of nodes) visit(n.id, []);
}

// ---------------------------------------------------------------- scoring

export interface StackScore {
  readonly eng: number;
  readonly full: number;
}

/** Apply deltas (capped at 100). KOTOBA-296 caps hold unless the P5 physical gate is applied. */
/**
 * Landed steps whose deltas are already in maturity-data scores, while design decisions are scored as decided:
 * the step is taken back out of the start scores and the node is open again with those deltas (asDecided).
 */
let landedOffsets: readonly { stack: StackId; deltas: Readonly<Record<string, number>> }[] = [];

export function applyNodes(stack: StackId, applied: readonly GapNode[]): Record<string, number> {
  const cur = currentScores(stack);
  for (const o of landedOffsets) if (o.stack === stack) for (const [k, v] of Object.entries(o.deltas)) cur[k] = (cur[k] ?? 0) - v;
  let hw = false;
  for (const n of applied) {
    if (n.stack !== stack) continue;
    if (n.ownerGate?.gateId === GATE.p5Physical.gateId && (n.deltas["hardwareGateScore"] || n.deltas["hardwareValidationSignoff"])) hw = true;
    for (const [k, v] of Object.entries(n.deltas)) cur[k] = Math.min(100, (cur[k] ?? 0) + v);
  }
  if (!hw) {
    if ("hardwareDrivers" in cur) cur["hardwareDrivers"] = Math.min(cur["hardwareDrivers"]!, 15);
    if ("hardwareGateScore" in cur) cur["hardwareGateScore"] = 0;
    if ("hardwareValidationSignoff" in cur) cur["hardwareValidationSignoff"] = 0;
  }
  return cur;
}

export function stackScore(stack: StackId, applied: readonly GapNode[]): StackScore {
  const v = scoreVector(applyNodes(stack, applied), domainFor(stack).rubric);
  return { eng: v.engineeringReadiness, full: v.fullWorldClassMaturity };
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

// ---------------------------------------------------------------- route

/** Penalties added to a node's effort (same unit). */
export const WAIT_PENALTY = 2;
export const CONFLICT_PENALTY = 3;

export interface RouteEntry {
  readonly rank: number;
  readonly nodeId: string;
  readonly stack: StackId;
  readonly repo: string;
  readonly cost: number;
  readonly engDelta: number;
  readonly fullDelta: number;
  readonly cumulative: Readonly<Record<StackId, StackScore>>;
  readonly blockedBy: readonly string[];
  readonly lane: string;
  readonly parallelSafe: boolean;
  readonly heldBy?: string;
  readonly dijkstraWeight: number;
}

export interface GapRoute {
  readonly schema: typeof GAP_TOC_SCHEMA;
  readonly asOf: string;
  readonly adr: "ADR-0012";
  readonly start: Readonly<Record<StackId, StackScore>>;
  readonly route: readonly RouteEntry[];
  readonly lanes: Readonly<Record<string, readonly string[]>>;
  readonly ceiling: Readonly<Record<StackId, StackScore>>;
  readonly withOwnerGates: Readonly<Record<StackId, StackScore>>;
  readonly ownerOnly: Readonly<Record<StackId, { engPointsTo98: number; fullPointsTo98: number; reaches98WithoutOwner: boolean; reaches98WithOwner: boolean }>>;
  readonly ownerGated: readonly { nodeId: string; stack: StackId; gateId: string; gateClass: GateClass; route: GateRoute; engDelta: number; fullDelta: number; ownerOneStep: string }[];
  readonly isolatedByOwnerDependency: readonly string[];
  readonly zeroGainUnrouted: readonly string[];
  readonly isolationVerified: true;
  readonly proposalOnly: true;
  readonly grantsAuthority: false;
}

function closure(id: string, byId: Map<string, GapNode>, out = new Set<string>()): Set<string> {
  if (out.has(id)) return out;
  out.add(id);
  for (const p of byId.get(id)!.prerequisites) closure(p, byId, out);
  return out;
}

function topo(ids: Iterable<string>, byId: Map<string, GapNode>): string[] {
  const want = new Set(ids);
  const out: string[] = [];
  const seen = new Set<string>();
  const visit = (id: string) => {
    if (seen.has(id) || !want.has(id)) return;
    seen.add(id);
    for (const p of [...byId.get(id)!.prerequisites].sort()) visit(p);
    out.push(id);
  };
  for (const id of [...want].sort()) visit(id);
  return out;
}

/** Plain Dijkstra over a weighted digraph (same shape as itonami-toc.mts ADR-0012 dijkstra). */
export function dijkstra(nodeIds: readonly string[], edges: readonly { from: string; to: string; w: number; id: string }[], start: string): Record<string, number> {
  const dist: Record<string, number> = Object.fromEntries(nodeIds.map((n) => [n, Infinity]));
  const done = new Set<string>();
  dist[start] = 0;
  for (const e of edges) if (!(e.w >= 0)) throw Error(`negative or NaN weight on ${e.id}`);
  for (;;) {
    let u: string | undefined;
    for (const n of nodeIds) if (!done.has(n) && dist[n]! < Infinity && (u === undefined || dist[n]! < dist[u]! || (dist[n] === dist[u] && n < u))) u = n;
    if (u === undefined) break;
    done.add(u);
    for (const e of edges.filter((x) => x.from === u).sort((a, b) => a.id.localeCompare(b.id))) {
      const d = dist[u]! + e.w;
      if (d < dist[e.to]! - 1e-12) dist[e.to] = d;
    }
  }
  return dist;
}

function conflicts(a: GapNode, b: GapNode): boolean {
  return a.repo === b.repo && a.lockFiles.some((f) => b.lockFiles.includes(f));
}

/**
 * Multi-path Dijkstra, ADR-0012 style. Each round builds the graph
 * start -> prepare:X -> verify:X for every agent-routable target X, where X's closure
 * is X plus its unfinished prerequisites. Edge weights are cost per point of
 * expected gain: prepare = (cost of the unfinished prerequisites + wait) / gain and
 * execute = (X's own cost + conflict penalty) / gain, where gain is the Eng points the
 * closure adds to its stacks at the scores already reached. The cheapest verify node
 * wins (ties by id), its closure joins the route in prerequisite order, and the next
 * round re-weights on the new scores. Owner-gated nodes and every node with an owner
 * gate in its closure are removed before the first round and never re-enter.
 */
export function computeGapRoute(nodes: readonly GapNode[]): GapRoute {
  validateGapNodes(nodes);
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const ownerTainted = new Set<string>();
  for (const n of nodes) if ([...closure(n.id, byId)].some((c) => requiresOwner(byId.get(c)!) && byId.get(c)!.state !== "done")) ownerTainted.add(n.id);
  const agentNodes = nodes.filter((n) => !ownerTainted.has(n.id));

  const done = nodes.filter((n) => n.state === "done").map((n) => n.id);
  const applied: GapNode[] = [];
  const finished = new Set<string>(done);
  const heldOpen = nodes.filter((n) => n.state === "in-progress");
  const scoresNow = () => Object.fromEntries(STACKS.map((s) => [s, stackScore(s, applied)])) as Record<StackId, StackScore>;
  const start = scoresNow();

  const cost = (n: GapNode): number => {
    let c = n.effort;
    for (const p of n.prerequisites) if (byId.get(p)!.state === "in-progress" && byId.get(p)!.heldBy !== n.heldBy) c += WAIT_PENALTY;
    if (heldOpen.some((h) => h.id !== n.id && h.heldBy !== n.heldBy && conflicts(h, n) && !finished.has(h.id))) c += CONFLICT_PENALTY;
    return c;
  };

  const route: RouteEntry[] = [];
  const remaining = new Set(agentNodes.filter((n) => !finished.has(n.id)).map((n) => n.id));
  for (;;) {
    const before = scoresNow();
    const targets: { id: string; members: string[]; gain: number; prep: number; exec: number }[] = [];
    for (const id of [...remaining].sort()) {
      const members = topo([...closure(id, byId)].filter((c) => !finished.has(c)), byId);
      const trial = [...applied, ...members.map((m) => byId.get(m)!)];
      let gain = 0;
      for (const s of STACKS) gain += stackScore(s, trial).eng - before[s].eng;
      if (gain <= 1e-9) continue;
      const prep = members.filter((m) => m !== id).reduce((a, m) => a + cost(byId.get(m)!), 0);
      targets.push({ id, members, gain, prep: prep / gain, exec: cost(byId.get(id)!) / gain });
    }
    if (targets.length === 0) break;
    const ids = ["start", ...targets.flatMap((t) => [`prepare:${t.id}`, `verify:${t.id}`])];
    const edges = targets.flatMap((t) => [
      { id: `prepare:${t.id}`, from: "start", to: `prepare:${t.id}`, w: t.prep },
      { id: `execute:${t.id}`, from: `prepare:${t.id}`, to: `verify:${t.id}`, w: t.exec },
    ]);
    const dist = dijkstra(ids, edges, "start");
    const best = targets.map((t) => ({ t, d: dist[`verify:${t.id}`]! })).sort((a, b) => a.d - b.d || a.t.id.localeCompare(b.t.id))[0]!;
    for (const m of best.t.members) {
      const n = byId.get(m)!;
      const prev = scoresNow();
      applied.push(n);
      finished.add(m);
      remaining.delete(m);
      const cum = scoresNow();
      route.push({
        rank: route.length + 1,
        nodeId: m,
        stack: n.stack,
        repo: n.repo,
        cost: cost(n),
        engDelta: round2(cum[n.stack].eng - prev[n.stack].eng),
        fullDelta: round2(cum[n.stack].full - prev[n.stack].full),
        cumulative: cum,
        blockedBy: n.prerequisites.filter((p) => byId.get(p)!.state !== "done"),
        lane: "",
        parallelSafe: false,
        heldBy: n.heldBy,
        dijkstraWeight: round2(best.d),
      });
    }
  }

  // Lanes: connected components of the conflict relation among routed nodes.
  const routed = route.map((r) => byId.get(r.nodeId)!);
  const laneOf = new Map<string, string>();
  for (const n of routed) {
    if (laneOf.has(n.id)) continue;
    const lane = `lane:${n.repo.split("/")[1]}:${n.id}`;
    const stack = [n];
    while (stack.length) {
      const x = stack.pop()!;
      if (laneOf.has(x.id)) continue;
      laneOf.set(x.id, lane);
      for (const y of routed) if (!laneOf.has(y.id) && conflicts(x, y)) stack.push(y);
    }
  }
  const lanes: Record<string, string[]> = {};
  const usedLanes = new Set<string>();
  const finalRoute = route.map((r) => {
    const lane = laneOf.get(r.nodeId)!;
    (lanes[lane] ??= []).push(r.nodeId);
    // Parallel-safe (ADR-0012): every prerequisite is done and no earlier ready node holds the lane.
    const parallelSafe = r.blockedBy.length === 0 && !usedLanes.has(lane);
    if (parallelSafe) usedLanes.add(lane);
    return { ...r, lane, parallelSafe };
  });

  const ceiling = scoresNow();
  const withOwner = Object.fromEntries(STACKS.map((s) => [s, stackScore(s, nodes.filter((n) => n.state !== "done"))])) as Record<StackId, StackScore>;
  const ownerOnly = Object.fromEntries(STACKS.map((s) => [s, {
    engPointsTo98: round2(Math.max(0, GOAL_SCORE - ceiling[s].eng)),
    fullPointsTo98: round2(Math.max(0, GOAL_SCORE - ceiling[s].full)),
    reaches98WithoutOwner: ceiling[s].eng >= GOAL_SCORE,
    reaches98WithOwner: withOwner[s].eng >= GOAL_SCORE,
  }])) as GapRoute["ownerOnly"];

  const ownerGated = nodes.filter(requiresOwner).map((n) => {
    const base = stackScore(n.stack, applied);
    const plus = stackScore(n.stack, [...applied, n]);
    return {
      nodeId: n.id, stack: n.stack, gateId: n.ownerGate!.gateId, gateClass: classifyGate(n.ownerGate!.features), route: n.ownerGate!.route,
      engDelta: round2(plus.eng - base.eng), fullDelta: round2(plus.full - base.full), ownerOneStep: n.ownerGate!.ownerOneStep,
    };
  });

  const onRoute = new Set(finalRoute.map((r) => r.nodeId));
  for (const id of onRoute) if (ownerTainted.has(id)) throw Error(`ADR-0012 owner-gate isolation violated by ${id}`);
  return {
    schema: GAP_TOC_SCHEMA,
    asOf: GAP_TOC_AS_OF,
    adr: "ADR-0012",
    start,
    route: finalRoute,
    lanes,
    ceiling,
    withOwnerGates: withOwner,
    ownerOnly,
    ownerGated,
    isolatedByOwnerDependency: [...ownerTainted].filter((id) => !requiresOwner(byId.get(id)!)).sort(),
    zeroGainUnrouted: agentNodes.filter((n) => !finished.has(n.id)).map((n) => n.id).sort(),
    isolationVerified: true,
    proposalOnly: true,
    grantsAuthority: false,
  };
}

// ---------------------------------------------------------------- TOC trees

export type LinkState = "observed" | "hypothesis" | "refuted" | "resolved";
export interface TocLink {
  readonly cause: string;
  readonly effect: string;
  readonly state: LinkState;
  readonly ref: string;
  readonly nodes: readonly string[];
}
export interface EcCloud {
  readonly id: string;
  readonly objective: string;
  readonly needA: string;
  readonly wantA: string;
  readonly needB: string;
  readonly wantB: string;
  readonly injection: string;
  readonly nodes: readonly string[];
}
export interface TocTrees {
  readonly crt: readonly TocLink[];
  readonly ec: readonly EcCloud[];
  readonly frt: readonly TocLink[];
  readonly nbr: readonly { id: string; branch: string; trim: string; nodes: readonly string[] }[];
  readonly prt: readonly { obstacle: string; intermediateObjective: string; nodes: readonly string[] }[];
  readonly tt: readonly { step: number; action: string; nodeId: string; lane: string }[];
}

export function buildTocTrees(nodes: readonly GapNode[], r: GapRoute): TocTrees {
  const crt: TocLink[] = [];
  for (const s of STACKS) {
    const ude = `ude:${s}-eng-${r.start[s].eng}-below-${GOAL_SCORE}`;
    const d = domainFor(s);
    const cur = currentScores(s);
    const worst = d.rubric.filter((x) => x.engineeringControllable).map((x) => ({ id: x.dimensionId, gap: (100 - cur[x.dimensionId]!) * x.weightBp })).sort((a, b) => b.gap - a.gap || a.id.localeCompare(b.id))[0]!;
    crt.push({ cause: `root:${s}:${worst.id}`, effect: ude, state: "observed", ref: "maturity-data.mts + scoreVector", nodes: nodes.filter((n) => n.stack === s && worst.id in n.deltas).map((n) => n.id) });
    if (!r.ownerOnly[s].reaches98WithoutOwner) crt.push({ cause: `root:${s}:owner-gated-ceiling-${r.ceiling[s].eng}`, effect: ude, state: "observed", ref: "gap-toc computeGapRoute ceiling", nodes: r.ownerGated.filter((g) => g.stack === s).map((g) => g.nodeId) });
  }
  crt.push({ cause: "root:aiueos:kotoba-296-hardwareDrivers-cap-15", effect: `root:aiueos:owner-gated-ceiling-${r.ceiling.aiueos.eng}`, state: "observed", ref: "compute.mts KOTOBA-296 caps", nodes: ["os-o2-7735hs-p5-baremetal-boot", "os-virtio-e1000e"] });
  crt.push({ cause: "root:aiueos:m3-entry-asm-277-over-220", effect: "root:aiueos:kernelMemoryIsolation", state: "observed", ref: "kotoba#1437 f786d5c7", nodes: ["os-asm-free-entry"] });

  const ec: EcCloud[] = [
    { id: "ec:cfree-vs-kvm-boot", objective: "An executing C-free AIUEOS kernel", needA: "remove the C/asm TCB", wantA: "replace m3_entry.S and the l2 C now", needB: "keep the KVM boot path green for the oracle lanes", wantB: "freeze the entry until the drivers land", injection: "kotoba#1437 removed C behind the unchanged KVM verifier; asm removal waits on amu lidt/.code32/CR0/CR3", nodes: ["os-cfree-o1-c-path", "os-asm-free-entry", "amu-x86-system-insns"] },
    { id: "ec:allowlist-minimal-vs-asm-free", objective: "An assembly-free entry within the ADR 0400 safety rule", needA: "a minimal literal port allowlist", wantA: "refuse COM1 and 0xf4 (E7107)", needB: "no asm in the entry", wantB: "write COM1 and 0xf4 from Kotoba", injection: "an owner decision amending ADR 0400 with the new real callers, or a GATE_INVENTORY wave entry that routes it to evaluateAdrTransition", nodes: ["amu-adr0400-port-allowlist", "os-asm-free-entry"] },
    { id: "ec:publish-vs-no-credential", objective: "A distributed LSP", needA: "users can install it", wantA: "publish to a marketplace", needB: "zero secrets held by agents (ADR-0093)", wantB: "no publisher token", injection: "owner one-step credential provisioning into the keystore; the agent part (hover, catalog) proceeds", nodes: ["lang-s2-kotoba-988-resident-lsp-diag", "lang-s2-marketplace-publish"] },
  ];

  const frt: TocLink[] = r.route.filter((e) => e.engDelta > 0).map((e) => ({ cause: `inject:${e.nodeId}`, effect: `de:${e.stack}-eng-${e.cumulative[e.stack].eng}`, state: "hypothesis" as const, ref: "gap-toc computeGapRoute", nodes: [e.nodeId] }));

  const nbr = [
    { id: "nbr:asm-growth", branch: "Removing C grew m3_entry.S to 277 lines, above the 220 ceiling", trim: "os-asm-free-entry with amu x86 system instructions; count asm lines in the kernel verifier", nodes: ["os-asm-free-entry"] },
    { id: "nbr:shared-os-lock", branch: "Every AIUEOS lever edits lib/kotoba.aiueos/local-changes.json, so parallel PRs conflict", trim: "one serial OS lane held by one dispatch", nodes: nodes.filter((n) => n.stack === "aiueos" && n.lockFiles.includes(OS_LOCK)).map((n) => n.id) },
    { id: "nbr:inflation", branch: "KVM driver work could be read as hardware qualification", trim: "hardwareDrivers capped at 15 and hardwareGateScore 0 until the P5 receipt; D6, SLO and Comet Q uncounted", nodes: ["os-virtio-e1000e", "os-cometq-7735hs-inventory", "kotoba-d6-slo-kit"] },
  ];

  const prt = [
    ...r.ownerGated.map((g) => ({ obstacle: `owner-gate:${g.gateId} (class ${g.gateClass}, ${g.route})`, intermediateObjective: `prepare ${g.nodeId}; owner step: ${g.ownerOneStep}`, nodes: [g.nodeId] })),
    ...nodes.filter((n) => n.state === "blocked" && !requiresOwner(n)).map((n) => ({ obstacle: `${n.id}: ${n.stateRef}`, intermediateObjective: `clear ${n.prerequisites.join(", ")}`, nodes: [n.id, ...n.prerequisites] })),
  ];

  const tt = r.route.map((e) => ({ step: e.rank, action: `${e.nodeId} (${e.repo})`, nodeId: e.nodeId, lane: e.lane }));
  return { crt, ec, frt, nbr, prt, tt };
}

// ---------------------------------------------------------------- design decisions

/**
 * Owner directive 2026-12-18: "常に設計判断は オントロジー化して、score を計算して判断"
 * (always ontologize a design decision and decide by a computed score).
 *
 * Each decision is emitted in the canonical DesignDecisionInput shape of west-manifest
 * docs/process-cycle/ontology/design-decision-policy.mts (#403, 57f8fede, version
 * 2026-12-18.1): options with a gate, and one integer 0..10 score per option and
 * criterion of the "design-default" set, each with evidence. That module cannot be
 * imported across repositories, so its weights are mirrored below (citing the version)
 * and totals are computed the same way: sum of weight x score, unique highest total wins.
 *
 * The 0..10 scores are not hand-picked. They are derived from gap-model metrics per
 * option by the fixed mapping in canonicalScores:
 *   verified-goal-throughput  clamp(round(5 + P)), P = agent-countable Eng + Full points
 *                             over the baseline option minus points that need an owner gate
 *   reversibility             10 - round(10 * risk)
 *   canonical-source-alignment 10 when the option counts no owner-gated or unreachable
 *                             points (KOTOBA-296 / never-counted rule), else 0
 *   impact-containment        gate class: none 10, a 7, b 4, c 2
 *   operational-simplicity    10 - min(10, round(cost / 2))
 */
export const DESIGN_DECISION_POLICY_REF = "west-manifest design-decision-policy.mts 2026-12-18.1 (#403, 57f8fede)" as const;
export const DESIGN_DEFAULT_WEIGHTS = {
  "verified-goal-throughput": 4,
  reversibility: 3,
  "canonical-source-alignment": 3,
  "impact-containment": 2,
  "operational-simplicity": 1,
} as const;
type CriterionId = keyof typeof DESIGN_DEFAULT_WEIGHTS;
const CRITERION_IDS = Object.keys(DESIGN_DEFAULT_WEIGHTS) as CriterionId[];

export interface GapMetrics {
  /** Agent-countable Eng / Full points over the baseline option, summed over stacks. */
  readonly engPoints: number;
  readonly fullPoints: number;
  /** Points the option would count that only owner gates or unreachable work supply. */
  readonly uncountedPoints: number;
  readonly cost: number;
  readonly risk: number;
  readonly riskRef: string;
  readonly ownerGateClass: GateClass | null;
}

/** Canonical design-decision-policy option and score shapes. */
export type DesignOptionGate = { gateId: string } | { features: GateFeatures };
export interface DesignOption { readonly id: string; readonly title: string; readonly gate: DesignOptionGate }
export interface DesignScore { readonly optionId: string; readonly criterionId: CriterionId; readonly score: number; readonly evidence: readonly string[] }
export interface DesignDecisionInput {
  readonly decisionId: string;
  readonly question: string;
  readonly scope: typeof GAP_TOC_SCOPE;
  readonly criteriaSetId: "design-default";
  readonly options: readonly DesignOption[];
  readonly scores: readonly DesignScore[];
  readonly hold: false;
  readonly secretsLogged: false;
  readonly mutatesPort8788: false;
}

export interface DesignDecision {
  readonly input: DesignDecisionInput;
  readonly metrics: Readonly<Record<string, GapMetrics>>;
  readonly totals: Readonly<Record<string, number>>;
  readonly computedBest: string;
  readonly decidedOption: string;
  /** Totals the owner was shown when asked (owner-question scale), kept beside the recomputed totals. */
  readonly askedTotals?: Readonly<Record<string, number>>;
  readonly source: "owner 2026-12-18";
  readonly linkedNodes: readonly string[];
  readonly effect: string;
  readonly policyRef: typeof DESIGN_DECISION_POLICY_REF;
}

const NO_GATE: GateFeatures = { physicalPresence: false, legalOrContract: false, realMoney: false, thirdPartyImpact: false };
const clamp10 = (n: number) => Math.max(0, Math.min(10, n));

export function canonicalScores(m: GapMetrics): Record<CriterionId, number> {
  const p = m.engPoints + m.fullPoints - m.uncountedPoints;
  return {
    "verified-goal-throughput": clamp10(Math.round(5 + p)),
    reversibility: clamp10(10 - Math.round(10 * m.risk)),
    "canonical-source-alignment": m.uncountedPoints > 0 ? 0 : 10,
    "impact-containment": m.ownerGateClass === null ? 10 : m.ownerGateClass === "a" ? 7 : m.ownerGateClass === "b" ? 4 : 2,
    "operational-simplicity": clamp10(10 - Math.min(10, Math.round(m.cost / 2))),
  };
}

interface OptionSpec { id: string; title: string; gate: DesignOptionGate; metrics: GapMetrics }

function decide(spec: { id: string; question: string; options: OptionSpec[]; decidedOption: string; askedTotals?: Record<string, number>; linkedNodes: string[]; effect: string; evidence: string }): DesignDecision {
  const metrics: Record<string, GapMetrics> = {};
  const totals: Record<string, number> = {};
  const scores: DesignScore[] = [];
  for (const o of spec.options) {
    const m: GapMetrics = { ...o.metrics, engPoints: round2(o.metrics.engPoints), fullPoints: round2(o.metrics.fullPoints), uncountedPoints: round2(o.metrics.uncountedPoints) };
    metrics[o.id] = m;
    const sc = canonicalScores(m);
    totals[o.id] = CRITERION_IDS.reduce((a, c) => a + DESIGN_DEFAULT_WEIGHTS[c] * sc[c], 0);
    for (const c of CRITERION_IDS) scores.push({ optionId: o.id, criterionId: c, score: sc[c], evidence: [`gap-toc.mts canonicalScores(${c}) from ${JSON.stringify(m)}`, spec.evidence] });
  }
  const top = Math.max(...Object.values(totals));
  const leaders = Object.keys(totals).filter((k) => totals[k] === top).sort();
  if (leaders.length !== 1) throw Error(`${spec.id}: tie for the highest total (${leaders.join(", ")}); this goes to the owner, not to the model`);
  return {
    input: {
      decisionId: spec.id, question: spec.question, scope: GAP_TOC_SCOPE, criteriaSetId: "design-default",
      options: spec.options.map((o) => ({ id: o.id, title: o.title, gate: o.gate })), scores,
      hold: false, secretsLogged: false, mutatesPort8788: false,
    },
    metrics, totals, computedBest: leaders[0]!, decidedOption: spec.decidedOption, ...(spec.askedTotals ? { askedTotals: spec.askedTotals } : {}), source: "owner 2026-12-18",
    linkedNodes: spec.linkedNodes, effect: spec.effect, policyRef: DESIGN_DECISION_POLICY_REF,
  };
}

function ceilingSum(r: GapRoute): { eng: number; full: number } {
  return { eng: STACKS.reduce((a, s) => a + r.ceiling[s].eng, 0), full: STACKS.reduce((a, s) => a + r.ceiling[s].full, 0) };
}

/** Wave 7 target: the agent ceiling per stack, recomputed (owner 2026-12-18). */
export function wave7Target(r: GapRoute): Record<StackId, number> {
  return Object.fromEntries(STACKS.map((s) => [s, r.ceiling[s].eng])) as Record<StackId, number>;
}

const UNDECIDED_GATE: OwnerGate = {
  gateId: "compiler-static-capacity-raise-undecided",
  features: NO_GATE,
  route: "fail-closed-unknown-gate",
  ownerOneStep: "Approve the static SIR capacity raise.",
  ref: "counterfactual: the raise left undecided",
};

function withGate(nodes: readonly GapNode[], ids: readonly string[], gate: OwnerGate | undefined): GapNode[] {
  return nodes.map((n) => {
    if (!ids.includes(n.id)) return n;
    if (gate) return { ...n, ownerGate: gate };
    const { ownerGate: _drop, ...rest } = n;
    return { ...rest, state: n.state === "blocked" ? "open" : n.state };
  });
}

const SYSREG_UNDECIDED_GATE: OwnerGate = {
  gateId: "amu-aarch64-sysreg-allowlist-undecided",
  features: NO_GATE,
  route: "fail-closed-unknown-gate",
  ownerOneStep: "Approve the AArch64 system registers the amu compiler may emit.",
  ref: "counterfactual: the register list left with the owner (routeGate before west-manifest #405)",
};

export const AMU_S2_OWNER_PARTS = ["amu-s2-l1-windows-pe32", "amu-s2-l1-ios", "amu-s2-l1-android-physical"] as const;
const AMU_S2_PARTS = ["amu-s2-aarch64-smp-mmio", "amu-s2-wasm32-matrix", ...AMU_S2_OWNER_PARTS] as const;

export function computeDesignDecisions(nodes: readonly GapNode[]): DesignDecision[] {
  const base = computeGapRoute(nodes);
  // Decisions 4 and 5 are scored as decided, with amu-s2-aarch64-smp-mmio still open (it is done
  // since amu#1967). Open, it carried the same share of the step delta as each open owner part.
  const s2Share = nodes.find((n) => n.id === "amu-s2-l1-ios")!.deltas;
  const s2Open = nodes.map((n) => (n.id === "amu-s2-aarch64-smp-mmio" ? { ...n, state: "open" as const, deltas: s2Share } : n));
  const s2BaseSum = ceilingSum(computeGapRoute(s2Open));
  const baseSum = ceilingSum(base);
  const delta = (r: GapRoute) => {
    const s = ceilingSum(r);
    return { engPoints: s.eng - baseSum.eng, fullPoints: s.full - baseSum.full };
  };

  // 1. Wave 7 target. The target changes no work, so only uncounted points differ.
  const targets: [string, string, Record<StackId, number>, GateClass | null][] = [
    ["flat-98", "A flat 98 Eng on every stack", { kotoba: GOAL_SCORE, amu: GOAL_SCORE, aiueos: GOAL_SCORE }, null],
    ["agent-ceiling", "The agent ceiling per stack, recomputed by gap-toc.mts", wave7Target(base), null],
    ["with-owner-ceiling", "The ceiling with every owner gate applied", Object.fromEntries(STACKS.map((s) => [s, base.withOwnerGates[s].eng])) as Record<StackId, number>, "b"],
  ];
  const d1 = decide({
    id: "kotoba-1045-wave7-target",
    question: "What is the Wave 7 maturity target per stack?",
    options: targets.map(([id, title, t, cls]) => ({
      id, title, gate: cls === "b" ? { gateId: "hardware-power-and-cabling" } : { features: NO_GATE },
      metrics: { engPoints: 0, fullPoints: 0, cost: 0, risk: 0, riskRef: "a target changes no work", ownerGateClass: cls,
        uncountedPoints: STACKS.reduce((a, s) => a + Math.max(0, t[s] - base.ceiling[s].eng), 0) },
    })),
    decidedOption: "agent-ceiling",
    linkedNodes: base.ownerGated.map((g) => g.nodeId),
    effect: "target = recomputed agent ceiling; 7735HS P5 / KOTOBA-296, D6 and the 90-day SLO are tracked separately and never counted",
    evidence: "gap-toc.mts computeGapRoute ceiling / withOwnerGates",
  });

  // 2. amu static SIR capacity.
  // Scored as decided, with the node still open (it is done since amu#1953 merged 2520130d).
  const sirOpen = nodes.map((n) => (n.id === "amu-sir-capacity-655360" ? { ...n, state: "open" as const } : n));
  const sirBase = ceilingSum(computeGapRoute(sirOpen));
  const keep = computeGapRoute(withGate(sirOpen, ["amu-sir-capacity-655360"], UNDECIDED_GATE));
  const d2 = decide({
    id: "kotoba-1045-amu-sir-capacity-655360",
    question: "Raise the amu static SIR capacity from 589824 to 655360?",
    options: [
      { id: "raise-655360", title: "Raise to 655360 via seed/MEMORY-MAP; same-kind raises agent-decided under the safety bar", gate: { gateId: "compiler-static-capacity-raise" },
        metrics: { engPoints: sirBase.eng - ceilingSum(keep).eng, fullPoints: sirBase.full - ceilingSum(keep).full, uncountedPoints: 0, cost: 1, risk: 0.05, riskRef: "amu#1953: MM-WORDS 32768000 < 2^25, heap/fuel/24 fixtures unchanged, PASS_NATIVE_TABLE_HEADROOM; prior raise 491520 -> 589824", ownerGateClass: null } },
      { id: "keep-589824", title: "Keep 589824 (unity checks hit E3001 SIR table full)", gate: { features: NO_GATE },
        metrics: { engPoints: 0, fullPoints: 0, uncountedPoints: 0, cost: 0, risk: 0, riskRef: "no change", ownerGateClass: null } },
    ],
    decidedOption: "raise-655360",
    linkedNodes: ["amu-sir-capacity-655360", "amu-s4-opt-regalloc-release-cli-qual"],
    effect: "amu-sir-capacity-655360 carries no owner gate; amu-s4 (Embench) stays on the agent route",
    evidence: "amu#1953; GATE_INVENTORY#compiler-static-capacity-raise (agent-decides-by-rule)",
  });

  // 3. ADR 0400 port allowlist.
  const amended = computeGapRoute(withGate(nodes, ["amu-adr0400-port-allowlist"], undefined));
  const d3 = decide({
    id: "kotoba-1045-adr0400-port-allowlist",
    question: "Add out-u8 COM1 and 0xf4 to the ADR 0400 literal port allowlist now?",
    options: [
      { id: "no-change", title: "No change for now; os-asm-free-entry stays off the agent route", gate: { features: NO_GATE },
        metrics: { engPoints: 0, fullPoints: 0, uncountedPoints: 0, cost: 0, risk: 0, riskRef: "no change", ownerGateClass: null } },
      { id: "amend-allowlist", title: "Amend ADR 0400 with out-u8 COM1 and 0xf4", gate: { gateId: "amu-adr0400-port-allowlist" },
        metrics: { ...delta(amended), uncountedPoints: 0, cost: 2, risk: 0.1, riskRef: "widens the object-route port-write surface ADR 0400 bounded (JUN-600)", ownerGateClass: "a" } },
    ],
    decidedOption: "no-change",
    linkedNodes: ["amu-adr0400-port-allowlist", "os-asm-free-entry"],
    effect: "amu-adr0400-port-allowlist stays owner-hold; os-asm-free-entry stays off the agent route",
    evidence: "GATE_INVENTORY#amu-adr0400-port-allowlist owner-hold (2026-12-18)",
  });

  // 4. amu-s2 split. Counterfactuals: the whole step treated as one owner-gated node
  // (fail closed on its owner targets), or as one agent node counting all five targets.
  const whole = computeGapRoute(withGate(s2Open, ["amu-s2-aarch64-smp-mmio", "amu-s2-wasm32-matrix"], GATE.windowsLicence));
  const allAgent = computeGapRoute(withGate(s2Open, [...AMU_S2_OWNER_PARTS], undefined));
  const s2Delta = (r: GapRoute) => ({ engPoints: ceilingSum(r).eng - s2BaseSum.eng, fullPoints: ceilingSum(r).full - s2BaseSum.full });
  const d4 = decide({
    id: "kotoba-1045-amu-s2-split",
    question: "How is amu-s2 (multi-ISA matrix incl. Windows / iOS / Android L1 and ADR-0410 L1 MMIO) modelled?",
    options: [
      { id: "split-agent-and-owner-l1", title: "Agent nodes aarch64+SMP MMIO and Wasm32; owner-gated L1 nodes Windows (c), iOS (b), Android physical (b)", gate: { features: NO_GATE },
        metrics: { engPoints: 0, fullPoints: 0, uncountedPoints: 0, cost: 0, risk: 0, riskRef: "agent parts verified on gad KVM / QEMU / wasm runtime", ownerGateClass: null } },
      { id: "whole-step-owner-gated", title: "Keep amu-s2 whole; its owner targets gate the whole step", gate: { gateId: "external-contract-or-submission" },
        metrics: { ...s2Delta(whole), uncountedPoints: 0, cost: 0, risk: 0, riskRef: "no new nodes", ownerGateClass: "c" } },
      { id: "whole-step-agent", title: "Keep amu-s2 whole and count all five targets as agent work", gate: { features: NO_GATE },
        metrics: { engPoints: 0, fullPoints: 0, uncountedPoints: ceilingSum(allAgent).eng + ceilingSum(allAgent).full - s2BaseSum.eng - s2BaseSum.full, cost: 0, risk: 0.2, riskRef: "counts contract / credential / physical-device targets the agent cannot verify", ownerGateClass: null } },
    ],
    decidedOption: "split-agent-and-owner-l1",
    linkedNodes: [...AMU_S2_PARTS, "os-aarch64-smp-kernel", "amu-s3-dynamic-elf64-pic-plt-got", "amu-s4-opt-regalloc-release-cli-qual"], // amu-s3 landed later without amu-s2 (amu#1960)
    effect: "os-aarch64-smp-kernel, amu-s3 and amu-s4 depend on amu-s2-aarch64-smp-mmio only; the three L1 owner nodes stay off the route and uncounted",
    evidence: "amu lane B finding 2026-12-18 (handoff msg_51de72afda94); maturity-data amu-s2 verificationGate",
  });

  // 5. amu AArch64 sysreg allowlist (owner item 1172). Counterfactual for "no change": the
  // register list stays with the owner, so routeGate fails closed and amu-s2-aarch64-smp-mmio
  // (and everything behind it, os-aarch64-smp-kernel included) leaves the agent route.
  const sysregHeld = computeGapRoute(withGate(s2Open, ["amu-s2-aarch64-smp-mmio"], SYSREG_UNDECIDED_GATE));
  const sysregGain = { engPoints: s2BaseSum.eng - ceilingSum(sysregHeld).eng, fullPoints: s2BaseSum.full - ceilingSum(sysregHeld).full };
  const d5 = decide({
    id: "kotoba-1045-amu-aarch64-sysreg-allowlist",
    question: "Which AArch64 system registers may the amu compiler emit for the AIUEOS kernel (MMU / W^X, exceptions / EL0 SVC, DAIF, timer, GICv3, SMP), and who decides additions?",
    options: [
      { id: "closed-list-in-adr", title: "A closed list of 23 registers recorded in an amu ADR (no EL2); additions stay an owner decision", gate: { gateId: "amu-aarch64-sysreg-allowlist" },
        metrics: { ...sysregGain, uncountedPoints: 0, cost: 1, risk: 0.05, riskRef: "closed list; EL2 excluded; any other register routes to the owner (evaluateAmuAarch64SysregAllowlist)", ownerGateClass: "a" } },
      { id: "agent-rule", title: "An agent rule decides which system registers the compiler may emit", gate: { features: NO_GATE },
        metrics: { ...sysregGain, uncountedPoints: 0, cost: 2, risk: 0.2, riskRef: "the emitted privileged-register surface grows without an owner-approved bound", ownerGateClass: "a" } },
      { id: "no-change", title: "No change: the register list stays with the owner, routeGate fails closed", gate: { features: NO_GATE },
        metrics: { engPoints: 0, fullPoints: 0, uncountedPoints: 0, cost: 0, risk: 0, riskRef: "no change", ownerGateClass: null } },
    ],
    decidedOption: "closed-list-in-adr",
    askedTotals: { "closed-list-in-adr": 100, "agent-rule": 98, "no-change": 78 },
    linkedNodes: ["amu-s2-aarch64-smp-mmio", "os-aarch64-smp-kernel", "amu-s4-opt-regalloc-release-cli-qual"],
    effect: "the sysreg owner gate is resolved: amu-s2-aarch64-smp-mmio carries no owner gate, and os-aarch64-smp-kernel reaches the sysreg work only through that amu node",
    evidence: "owner decision 2026-12-18 (Orca item 1172); west-manifest #405 a0cc5cc GATE_INVENTORY#amu-aarch64-sysreg-allowlist (agent-decides-by-rule); network-awai-apex #499 9e815d1",
  });

  // 6-11. The open items of amu-frontend-heads and amu-generic-any-result (handoff msg_51f005db5051,
  // owner standing rule: decided by score). Counterfactual for leaving an item open: its node can
  // never be done, so lang-s1 (and lang-s2 / lang-s3 behind it) leave the agent route. Every other
  // option resolves the item, so it keeps those points; the options then differ in cost and risk,
  // each measured on amu main 85fce332 (probes in amu ADR 0417).
  // Scored as decided, with the node still open (both generic nodes are done since amu#1965 merged 6c39b767).
  const itemGain = (node: string) => {
    const open = nodes.map((n) => (n.id === node ? { ...n, state: "open" as const } : n));
    const openSum = ceilingSum(computeGapRoute(open));
    const held = computeGapRoute(withGate(open, [node], ITEM_OPEN_GATE));
    return { engPoints: openSum.eng - ceilingSum(held).eng, fullPoints: openSum.full - ceilingSum(held).full };
  };
  const heads = itemGain("amu-frontend-heads");
  const anyres = itemGain("amu-generic-any-result");
  const open = (what: string): OptionSpec => ({ id: "leave-open", title: `Leave ${what} open as a design question`, gate: { features: NO_GATE },
    metrics: { engPoints: 0, fullPoints: 0, uncountedPoints: 0, cost: 0, risk: 0, riskRef: "no change; the node is never done", ownerGateClass: null } });
  const agent = (gain: { engPoints: number; fullPoints: number }, cost: number, risk: number, riskRef: string): GapMetrics =>
    ({ ...gain, uncountedPoints: 0, cost, risk, riskRef, ownerGateClass: null });
  const ADR0417 = "amu ADR 0417 (generic completion), probes on amu main 85fce332";
  const items = [
    decide({
      id: "kotoba-1045-amu-uncalled-generic-check",
      question: "How is a generic that no call specializes checked (today it is never checked)?",
      options: [
        { id: "element-type-set", title: "Check it in a scratch state at :i64, :symbol, :string and :keyword for every :any parameter; admitted when one checks, refused otherwise; nothing kept or lowered", gate: { features: NO_GATE },
          metrics: agent(anyres, 3, 0.05, "refuses only a body no element type admits; the scratch specializations are dropped, so FN / SIR / output are unchanged (measured in ADR 0417)") },
        { id: "fixed-i64", title: "Check it once at :i64 for every :any parameter", gate: { features: NO_GATE },
          metrics: agent(anyres, 2, 0.25, "refuses valid generics whose body needs another element type, e.g. (string-length (nth s 0)) over [:set :any] (probe in ADR 0417)") },
        open("uncalled-generic checking"),
      ],
      decidedOption: "element-type-set",
      linkedNodes: ["amu-generic-any-result", "lang-s1-kotoba-987-surface-stdlib"],
      effect: "an uncalled generic is checked at the element-type set; a body no element type admits is refused",
      evidence: ADR0417,
    }),
    decide({
      id: "kotoba-1045-amu-element-type-variable",
      question: "What closes :element-type-variable (one definition, many element types, the result tied to the element type)?",
      options: [
        { id: "element-settled-any", title: "A scalar :any result settles to the element type of the first :any collection parameter (pick over [:vector :any]); :any parameters and linker module type parameters (option C) are the element-type polymorphism, and a bare symbol in a type position stays reserved", gate: { features: NO_GATE },
          metrics: agent(heads, 3, 0.05, "extends amu#1962's provisional settling; no grammar change, so no four-repo grammar wave") },
        { id: "type-variables", title: "Type variables ([:set T]) with a unifier and per-call monomorphisation in the frontend (root ADR-2609113100 option A)", gate: { features: NO_GATE },
          metrics: agent(heads, 12, 0.3, "a unifier in an inference engine that derives types from refusals; a sha-pinned grammar wave over four repositories") },
        open(":element-type-variable"),
      ],
      decidedOption: "element-settled-any",
      linkedNodes: ["amu-frontend-heads", "lang-s1-kotoba-987-surface-stdlib"],
      effect: "a generic's scalar :any result is its collection parameter's element type; :element-type-variable leaves :missing",
      evidence: ADR0417,
    }),
    decide({
      id: "kotoba-1045-amu-generic-as-value",
      question: "May a generic (or any named defn) be used as a value (today E2134 / E2102)?",
      options: [
        { id: "eta-expand", title: "Where a [:fn [[P ..] R]] type is expected, a named generic or defn becomes (fn [p ..] (g p ..)), specialized at P", gate: { features: NO_GATE },
          metrics: agent(anyres, 2, 0.05, "the same closure the explicit fn literal already compiles (measured: v6 answers 2); no new runtime form") },
        { id: "spelling-only", title: "Keep E2134 and name the (fn [p ..] (g p ..)) spelling in its message", gate: { features: NO_GATE },
          metrics: agent(anyres, 1, 0.15, "datalog.core's (merge-with set/union ..) shape stays refused as written") },
        open("a generic used as a value"),
      ],
      decidedOption: "eta-expand",
      linkedNodes: ["amu-generic-any-result", "lang-s1-kotoba-987-surface-stdlib"],
      effect: "set/union can be passed as a value where the parameter type is known",
      evidence: ADR0417,
    }),
    decide({
      id: "kotoba-1045-amu-generic-mutual-recursion",
      question: "How does a generic :any result settle in mutual recursion (today E2126)?",
      options: [
        { id: "cycle-provisional", title: "A call to a specialization still being checked takes the same provisional type as a self call (the callee's parameter with the result's poly code); every call must agree", gate: { features: NO_GATE },
          metrics: agent(anyres, 2, 0.05, "amu#1962's check-then-require rule unchanged: a wrong provisional type is refused before lowering") },
        { id: "require-concrete", title: "Keep E2126; mutually recursive generics are written as concrete copies", gate: { features: NO_GATE },
          metrics: agent(anyres, 0, 0.2, "valid mutually recursive generics stay refused") },
        open("mutual recursion in generic :any results"),
      ],
      decidedOption: "cycle-provisional",
      linkedNodes: ["amu-generic-any-result", "lang-s1-kotoba-987-surface-stdlib"],
      effect: "mutually recursive generics settle their :any results",
      evidence: ADR0417,
    }),
    decide({
      id: "kotoba-1045-amu-entry-generic-export",
      question: "May an entry module export a generic (today E2183)?",
      options: [
        { id: "entry-refusal-intentional", title: "No: an entry's caller is outside the program and needs one fixed interface; libraries export generics (amu#1959), and the entry case is recorded as intentional", gate: { features: NO_GATE },
          metrics: agent(heads, 0.5, 0, "no compiler change; E2183 stays with a reason") },
        { id: "fixed-specializations", title: "Export one specialization per element type in a fixed list under derived names", gate: { features: NO_GATE },
          metrics: agent(heads, 4, 0.2, "invents ABI names and exports code no caller asked for") },
        open("entry-module generic export"),
      ],
      decidedOption: "entry-refusal-intentional",
      linkedNodes: ["amu-frontend-heads", "lang-s1-kotoba-987-surface-stdlib"],
      effect: ":exported-generic leaves :missing (library export implemented, entry refusal intentional)",
      evidence: ADR0417,
    }),
    decide({
      id: "kotoba-1045-amu-keyword-set-into",
      question: "Does (into .. s) on a [:set :keyword] need a fix or a probe?",
      options: [
        { id: "probe", title: "Probe it: measured admitted on amu 85fce332 ((into #{:a} #{:b :c}) counts 3); add the probe to the receipt and the suite", gate: { features: NO_GATE },
          metrics: agent(heads, 0.5, 0, "measurement only") },
        { id: "fix", title: "Change the into head for [:set :keyword]", gate: { features: NO_GATE },
          metrics: agent(heads, 2, 0.1, "changes a head that already answers correctly") },
        open("into on [:set :keyword]"),
      ],
      decidedOption: "probe",
      linkedNodes: ["amu-frontend-heads", "lang-s1-kotoba-987-surface-stdlib"],
      effect: ":keyword-set-friendly-heads leaves :missing once nth / first / into are probed",
      evidence: ADR0417,
    }),
  ];

  // amu-nested-collection-element-types (kotoba-lang#998): three open design choices, decided by score.
  // Costs and risks measured on amu main f948a99e with the candidate compiler (amu ADR 0419 probes).
  const nested = itemGain("amu-nested-collection-element-types");
  const ADR0419 = "amu ADR 0419 (nested collection element types), probes on amu main f948a99e";
  const nestedItems = [
    decide({
      id: "kotoba-1045-amu-nested-vector-spelling",
      question: "What does [:vector T] mean when T is not :i64 or :f64 ([:vector [:map ..]], [:vector :string])?",
      options: [
        { id: "vector-as-list", title: "[:vector :i64] is :vector-i64, [:vector :f64] the f64 vector, any other T is [:list T]: the same runtime vector of words, so nth / count / conj keep their heads; a tuple [:vector [:i64 :i64]] keeps its R6D meaning", gate: { features: NO_GATE },
          metrics: agent(nested, 1, 0.05, "no new type constructor, no lowering change; [:vector [:map :keyword :i64]] counts 3 on two maps (probe c4)") },
        { id: "vector-ctor", title: "A new :vector type constructor next to :list, with its own heads, lowering and Definition CID spelling", gate: { features: NO_GATE },
          metrics: agent(nested, 5, 0.15, "a second constructor for the same runtime shape through checker, lowering and CID; every collection head gains a case") },
        open("[:vector T] for other element types"),
      ],
      decidedOption: "vector-as-list",
      linkedNodes: ["amu-nested-collection-element-types", "lang-s1-kotoba-987-surface-stdlib"],
      effect: "[:vector [:map ..]] and [:vector :string] check",
      evidence: ADR0419,
    }),
    decide({
      id: "kotoba-1045-amu-any-fn-param",
      question: "How does a parameter of type [:fn [[:any] :bool]] check (today E2105)?",
      options: [
        { id: "generic-fn-param", title: "An :any inside a fn parameter type makes the defn generic (ADR 0417): each call specializes it at the passed fn's parameter types, and an uncalled one is checked by the element-type trials", gate: { features: NO_GATE },
          metrics: agent(nested, 2, 0.05, "reuses ADR 0417 specialization; (sel (fn-ref big?) #{1 2 3}) counts 2 at :i64 and 2 at :string (probes c5, c6)") },
        { id: "erased-any", title: "Erase :any in fn types to a machine word and call through it unchecked", gate: { features: NO_GATE },
          metrics: agent(nested, 4, 0.3, "a predicate on :string would receive an unchecked word; the checker loses the element type") },
        open("an :any predicate parameter"),
      ],
      decidedOption: "generic-fn-param",
      linkedNodes: ["amu-nested-collection-element-types", "lang-s1-kotoba-987-surface-stdlib"],
      effect: "[:fn [[:any] :bool]] parameters check and specialize per call",
      evidence: ADR0419,
    }),
    decide({
      id: "kotoba-1045-amu-collection-set-items",
      question: "How do sets compare items that are collections ([:set [:map :keyword :i64]], [:set [:vector :i64]])?",
      options: [
        { id: "word-compare-one-level", title: "One level: an item that is :vector-i64, [:list K] or [:map K K] (K keyable) compares by count, then word by word (strings by bytes) in inline loops; order-observing heads on such sets stay E2105", gate: { features: NO_GATE },
          metrics: agent(nested, 3, 0.1, "maps are kept sorted, so equal maps have equal words; conj / disj / contains? / typed-set-equal measured (probes c1, c2, c3); deeper nesting stays E2105") },
        { id: "recursive-structural", title: "Arbitrary depth: a recursive structural compare in a new runtime routine for every backend", gate: { features: NO_GATE },
          metrics: agent(nested, 8, 0.2, "a new runtime entry in the aarch64, x86_64 and wasm runtimes and their pins") },
        { id: "identity", title: "Compare collection items by reference", gate: { features: NO_GATE },
          metrics: agent(nested, 1, 0.6, "two equal maps built separately would both stay in the set") },
        open("collection items in sets"),
      ],
      decidedOption: "word-compare-one-level",
      linkedNodes: ["amu-nested-collection-element-types", "lang-s1-kotoba-987-surface-stdlib"],
      effect: "sets of maps and sets of vectors check and run; clojure.set's relational half has a spelling",
      evidence: ADR0419,
    }),
  ];

  // ADR 0415 slice 2: the 32-bit PVH entry for x86_64-aiueos-kernel-v1.
  const sysinsn = itemGain("amu-x86-system-insns");
  const d6 = decide({
    id: "kotoba-1045-amu-x86-pvh-entry-shape",
    question: "How does Amu emit ADR 0415 slice 2 (.code32, the PVH note, the far jump into long mode and the segment reloads)?",
    options: [
      { id: "closed-entry-artifact", title: "--artifact pvh-entry: a closed, compiler-emitted ET_REL entry (XEN_ELFNOTE_PHYS32_ENTRY note, a fixed 32-bit body that builds the 4 KiB W^X tables from linker-script bounds, CR3 / CR4.PAE / EFER.LME|NXE / CR0.PG|WP|PE, lgdt of an in-object GDT, ljmp, segment reloads) that calls the source's one 64-bit export", gate: { features: NO_GATE },
        metrics: agent(sysinsn, 5, 0.1, "fixed bytes compared to a hosted reference assembler; W^X from the first page-table load; no 32-bit code generation from Kotoba source") },
      { id: "general-code32", title: "A 32-bit code generator, so Kotoba function bodies are emitted as .code32 and build the page tables themselves", gate: { features: NO_GATE },
        metrics: agent(sysinsn, 20, 0.3, "a second x86 code generator (32-bit registers, no REX, different calling convention) inside the adopted compiler core") },
      { id: "identity-2m-then-remap", title: "A closed entry that maps the first 1 GiB RWX with 2 MiB pages, leaving W^X to a later Kotoba CR3 switch", gate: { features: NO_GATE },
        metrics: agent(sysinsn, 3, 0.35, "a window with writable, executable kernel text before the Kotoba remap; weaker than m3_entry.S today") },
      open("the 32-bit entry"),
    ],
    decidedOption: "closed-entry-artifact",
    linkedNodes: ["amu-x86-system-insns", "os-asm-free-entry"],
    effect: "amu emits the PVH entry object; m3_entry.S keeps only what ADR 0400 (COM1 / debug-exit ports, owner decision) and the exception stubs need",
    evidence: "amu ADR 0418 (ADR 0415 slice 2); m3_entry.S on kotoba main",
  });

  // 13. Do lang-s2 / lang-s3 keep the roadmap dependency on lang-s1 (coordinator msg_cc714c096b3c)?
  // lang-s1 now waits on amu-nested-collection-element-types. The dependency is not technical:
  // lang-s2 is LSP / VSIX work (tools/kotoba-lsp, editors/vscode), lang-s3 the registry, and
  // neither reads kotoba.set. Cost of keeping it = the effort that must finish before lang-s2 can
  // start (lang-s1 and its unfinished prerequisites, from the nodes); dropping it costs one edit.
  const S1 = "lang-s1-kotoba-987-surface-stdlib";
  const S2 = "lang-s2-kotoba-988-resident-lsp-diag";
  // Scored as decided (as itemGain does): amu-nested-collection-element-types held open, as it was when this was
  // decided; it is done since amu#1968 merged 4ebbe9a7, which would otherwise erase the wait this decision weighed.
  // amu-map-key-enumeration-and-map-keys (found later, at 4ebbe9a7) was not yet a prerequisite then.
  const asDecided = nodes.map((n) => (n.id === "amu-nested-collection-element-types" ? { ...n, state: "open" as const }
    : n.id === S1 ? { ...n, prerequisites: n.prerequisites.filter((p) => p !== "amu-map-key-enumeration-and-map-keys") } : n));
  const byId = new Map(asDecided.map((n) => [n.id, n]));
  const waitIds = new Set<string>();
  const walk = (id: string): void => {
    const n = byId.get(id)!;
    if (n.state === "done" || waitIds.has(id)) return;
    waitIds.add(id);
    for (const p of n.prerequisites) walk(p);
  };
  walk(S1);
  const waitEffort = [...waitIds].reduce((a, id) => a + byId.get(id)!.effort, 0);
  const kept = asDecided.map((n) => (n.id === S2 && !n.prerequisites.includes(S1) ? { ...n, prerequisites: [...n.prerequisites, S1] } : n));
  const d7 = decide({
    id: "kotoba-1045-lang-s2-s3-roadmap-dependency",
    question: "Do lang-s2 (LSP hover / catalog) and lang-s3 (registry) keep their roadmap dependency on lang-s1 while lang-s1 waits on amu nested element types?",
    options: [
      { id: "drop-dependency", title: "Drop it: lang-s2 depends only on its technical prerequisites; lang-s3 keeps lang-s2", gate: { features: NO_GATE },
        metrics: { engPoints: 0, fullPoints: 0, uncountedPoints: 0, cost: 1, risk: 0.1, riskRef: "hover and the diagnostic catalog are built before amu-nested-collection-element-types lands; codes or hover text it adds need a catalog follow-up", ownerGateClass: null } },
      { id: "keep-dependency", title: "Keep it: lang-s2 and lang-s3 start only after lang-s1", gate: { features: NO_GATE },
        metrics: { ...delta(computeGapRoute(kept)), uncountedPoints: 0, cost: waitEffort, risk: 0, riskRef: `no change; lang-s2 waits on ${[...waitIds].sort().join(", ")} (effort ${waitEffort})`, ownerGateClass: null } },
    ],
    decidedOption: "drop-dependency",
    linkedNodes: [S1, S2, "lang-s3-kotoba-989-io-registry-envelopes", "amu-nested-collection-element-types"],
    effect: "maturity-data lang-s2 dependsOn is empty; lang-s2 and lang-s3 stay on the agent route while lang-s1 waits on amu",
    evidence: "maturity-data.mts roadmap steps lang-s1..s3; amu 6c39b767 E2105 probes (docs/evidence/kotoba-1045-k987-nested-element-types-20261218)",
  });

  // 14. ^:private on defrecord / defprotocol / definterface names (surface-status
  // :declaration-metadata :missing). Measured on amu 6c39b767: the reader skips the metadata
  // without shifting, a record or protocol name in :export is refused E2005 and definterface is
  // not a form (E2003), so no such name crosses a module boundary.
  const recHeld = computeGapRoute(withGate(nodes, [S1], ITEM_OPEN_GATE));
  const recGain = { engPoints: baseSum.eng - ceilingSum(recHeld).eng, fullPoints: baseSum.full - ceilingSum(recHeld).full };
  const d8 = decide({
    id: "kotoba-1045-private-metadata-on-records",
    question: "How is ^:private on defrecord / defprotocol / definterface names closed (surface-status :declaration-metadata)?",
    options: [
      { id: "module-local-by-construction", title: "Record it as not applicable while those names cannot be exported, pinned by a refusal case (record name in :export is E2005); an amu change that admits the export fails the case and reopens the item", gate: { features: NO_GATE },
        metrics: agent(recGain, 1, 0.05, "no compiler change; native/refusal/kotoba/lang/record_name_not_exportable.kotoba fails if amu starts exporting record names") },
      { id: "amu-honours-private-on-records", title: "Have amu mark record / protocol names private in seed/20-names", gate: { features: NO_GATE },
        metrics: agent(recGain, 4, 0.05, "an amu change for a flag with no observable effect while those names cannot be exported") },
      open("^:private on record / protocol names"),
    ],
    decidedOption: "module-local-by-construction",
    linkedNodes: [S1],
    effect: ":declaration-metadata :missing is empty; the refusal case guards the condition",
    evidence: "amu 6c39b767 probes (docs/evidence/kotoba-1045-k987-nested-element-types-20261218)",
  });

  // 15-16. lang-s2 design choices (KOTOBA-988). Gain = the lang-s2 agent node's points: the
  // node held open (counterfactual) against the current nodes.
  const S2N = "lang-s2-kotoba-988-resident-lsp-diag";
  // Scored as decided: before kotoba#1439 closed lang-s2 and before lang-s3's publisher-key gate.
  const ls2Open = withGate(nodes, ["lang-s3-kotoba-989-io-registry-envelopes"], undefined).map((n) => (n.id === S2N ? { ...n, state: "open" as const } : n));
  const ls2Base = ceilingSum(computeGapRoute(ls2Open));
  const ls2Held = ceilingSum(computeGapRoute(withGate(ls2Open, [S2N], ITEM_OPEN_GATE)));
  const ls2Gain = { engPoints: ls2Base.eng - ls2Held.eng, fullPoints: ls2Base.full - ls2Held.full };
  const d9 = decide({
    id: "kotoba-1045-lsp-type-hover-source",
    question: "Where do the LSP's hover types for let / loop bindings and generic calls come from?",
    options: [
      { id: "lsp-inference-adr0417", title: "LSP-side inference: literals, typed calls, typed constructors, core heads and ADR 0417 generic settling; anything else is shown as not inferred", gate: { features: NO_GATE },
        metrics: agent(ls2Gain, 4, 0.1, "the LSP's rules can diverge from the checker's; ADR 0417 settling is mirrored and tested, and an unknown type is said, not guessed") },
      { id: "amu-type-query", title: "Ask amu for the checked types (a new amu CLI type query)", gate: { features: NO_GATE },
        metrics: agent(ls2Gain, 10, 0.05, "amu lane work (a CLI surface the compiler does not have); exact types once it exists") },
      open("let-binding and generic-call types (signatures only)"),
    ],
    decidedOption: "lsp-inference-adr0417",
    linkedNodes: [S2N],
    effect: "kotoba tools/kotoba-lsp-server.mts infers binding and call-site types (KOTOBA-988)",
    evidence: "kotoba tools/kotoba-lsp-type-hover.test.mts",
  });
  const d10 = decide({
    id: "kotoba-1045-lsp-host-catalog-source",
    question: "What is the LSP's host diagnostic catalog generated from?",
    options: [
      { id: "generated-from-pinned-amu", title: "Generated from the pinned amu sources: seed/HEADS :errors, the 90-drv driver tables, route and CLI literals, each source's sha256 recorded and byte-compared", gate: { features: NO_GATE },
        metrics: agent(ls2Gain, 3, 0.05, "a new amu pin needs a regeneration; drift fails --check") },
      { id: "hand-curated", title: "A hand-written list of codes and messages", gate: { features: NO_GATE },
        metrics: agent(ls2Gain, 4, 0.3, "drifts from the compiler with no check") },
      { id: "heads-errors-only", title: "Only seed/HEADS :errors (misses the driver-only codes E2009 / E6027, the route and the CLI codes)", gate: { features: NO_GATE },
        metrics: { engPoints: 0, fullPoints: 0, uncountedPoints: 0, cost: 2, risk: 0.05, riskRef: "not complete, so the catalog clause does not close", ownerGateClass: null } },
    ],
    decidedOption: "generated-from-pinned-amu",
    linkedNodes: [S2N],
    effect: "kotoba tools/kotoba-host-diagnostic-catalog.json is generated from amu 6c39b767 and checked against it",
    evidence: "kotoba tools/kotoba-host-diagnostic-catalog.mts --check",
  });

  // 17. lang-s3 (KOTOBA-989): whose keys sign the public multi-publisher registry? Gain = the
  // lang-s3 node's points (the node held open against it as open agent work). KeyCustody
  // (owner-gates-policy.mts REGISTERED_RELEASE_KEYS, west-manifest 0394dda) holds one release key
  // (awai-release-21mbp, Secure Enclave P-256, ssh-sig) and three Awai Store RSA keys; both were
  // registered on owner approval, no GATE_INVENTORY rule registers a new key, SIGNING_SCHEMES has no
  // Ed25519, and evaluateKeystoreSignedRelease refuses an unregistered key.
  const S3 = "lang-s3-kotoba-989-io-registry-envelopes";
  // Scored as decided, with the node as open agent work (before its gate was recorded).
  const s3Open = withGate(nodes, [S3], undefined);
  const s3Base = ceilingSum(computeGapRoute(s3Open));
  const s3Held = ceilingSum(computeGapRoute(withGate(s3Open, [S3], ITEM_OPEN_GATE)));
  const s3Gain = { engPoints: s3Base.eng - s3Held.eng, fullPoints: s3Base.full - s3Held.full };
  const s3Points = s3Gain.engPoints + s3Gain.fullPoints;
  const d11 = decide({
    id: "kotoba-1045-lang-s3-publisher-keys",
    question: "Which keys sign the public multi-publisher registry's release envelopes (lang-s3)?",
    options: [
      { id: "owner-registered-publisher-keys", title: "Two or more non-exportable publisher keys created on 21mbp and registered in KeyCustody (owner approves), envelopes published as signed Release assets of an owned repo under evaluateKeystoreSignedRelease", gate: { gateId: "credential-provisioning" },
        metrics: { ...s3Gain, uncountedPoints: 0, cost: 10, risk: 0.1, riskRef: "keys never leave the keystore; a release is yanked and restored (prod-signed-release rollback)", ownerGateClass: "b" } },
      { id: "single-registered-key", title: "Sign with the one registered release key (awai-release-21mbp, P-256 ssh-sig) only", gate: { gateId: "prod-signed-release" },
        metrics: { engPoints: 0, fullPoints: 0, uncountedPoints: s3Points, cost: 8, risk: 0.2, riskRef: "one publisher and no Ed25519: the multi-publisher clause does not close, and the Awai release key would sign another org's packages", ownerGateClass: "a" } },
      { id: "agent-file-keys", title: "Agent-generated Ed25519 keys kept outside the keystore", gate: { features: NO_GATE },
        metrics: { engPoints: 0, fullPoints: 0, uncountedPoints: s3Points, cost: 6, risk: 0.6, riskRef: "exportable private keys outside KeyCustody (ADR-0093); evaluateKeystoreSignedRelease refuses them", ownerGateClass: null } },
      open("the publisher keys (lang-s3 stays without a counted agent path)"),
    ],
    decidedOption: "leave-open",
    linkedNodes: [S3, "lang-s5-external-ecosystem-slo"],
    effect: "lang-s3 has no counted agent path: it leaves the agent route with the credential-provisioning gate recorded; the owner is not asked now",
    evidence: "west-manifest 0394dda owner-gates-policy.mts REGISTERED_RELEASE_KEYS / SIGNING_SCHEMES / evaluateKeystoreSignedRelease; autonomous-org-policy.mts GATE_INVENTORY#credential-provisioning (b, owner-one-step)",
  });

  // amu-map-key-enumeration-and-map-keys (kotoba-lang#1003): three open design choices, decided by score.
  // Costs and risks measured on amu main 4ebbe9a7 with the candidate compiler (amu ADR 0420 probes).
  const mapKeys = itemGain("amu-map-key-enumeration-and-map-keys");
  const ADR0420 = "amu ADR 0420 (map key enumeration and collection map keys), probes on amu main 4ebbe9a7";
  const mapKeyItems = [
    decide({
      id: "kotoba-1045-amu-keyword-key-order",
      question: "In which order do typed-map-keys and (keys m) list the keys of a [:map :keyword V] for V other than :string (today E2105 / E2104)?",
      options: [
        { id: "printed-order-library", title: "The reference's printed order (UTF-16), through one library defn per keyable value type, as __r6-kwmkeys already does for :string; (keys m) on a keyword map desugars to the same defn by its checked type", gate: { features: NO_GATE },
          metrics: agent(mapKeys, 2, 0.05, "the [:map :keyword :string] route generalised; keys of {:zeta :beta :alpha :mid} come out :alpha :beta :mid :zeta (probe m1)") },
        { id: "seed-hash-order", title: "The seed's own order (FNV-1a of the spelling), with no library", gate: { features: NO_GATE },
          metrics: agent(mapKeys, 1, 0.5, "keys come out in an order the reference never produces; a program that prints or zips keys diverges") },
        { id: "generic-any-library", title: "One generic library defn over [:map :keyword :any]", gate: { features: NO_GATE },
          metrics: agent(mapKeys, 8, 0.15, "[:map :keyword :any] parameters are E2105 on 4ebbe9a7; needs map poly parameters in ADR 0417 first") },
        open("keyword-map key order"),
      ],
      decidedOption: "printed-order-library",
      linkedNodes: ["amu-map-key-enumeration-and-map-keys", "lang-s1-kotoba-987-surface-stdlib"],
      effect: "typed-map-keys and (keys m) work on [:map :keyword V] for every keyable V, in the reference's order",
      evidence: ADR0420,
    }),
    decide({
      id: "kotoba-1045-amu-collection-map-keys",
      question: "How do maps compare keys that are collections ([:map [:map :keyword :string] [:set ..]], clojure.set/index's shape)?",
      options: [
        { id: "word-compare-one-level", title: "As ADR 0419 set items: one level, :vector-i64 / [:list K] / [:map K K], count then word by word (strings by bytes), through the same lowering loops", gate: { features: NO_GATE },
          metrics: agent(mapKeys, 1, 0.05, "reuses the ADR 0419 compare; get / contains? / assoc on equal maps built in another order hit the same key (probe m3)") },
        { id: "recursive-structural", title: "Arbitrary depth: a recursive structural compare in a new runtime routine", gate: { features: NO_GATE },
          metrics: agent(mapKeys, 8, 0.2, "a new runtime entry in every backend and its pins") },
        open("collection map keys"),
      ],
      decidedOption: "word-compare-one-level",
      linkedNodes: ["amu-map-key-enumeration-and-map-keys", "lang-s1-kotoba-987-surface-stdlib"],
      effect: "[:map [:map :keyword :string] [:set [:map :keyword :string]]] checks and runs",
      evidence: ADR0420,
    }),
    decide({
      id: "kotoba-1045-amu-collection-key-order-reads",
      question: "May keys / vals / typed-map-keys enumerate a map whose keys are collections?",
      options: [
        { id: "refuse-order-reads", title: "No: the reference defines no order for collection keys, so order-observing reads stay E2105 / E2104 (as typed-set-nth on collection items in ADR 0419); get, contains?, assoc, dissoc and count work", gate: { features: NO_GATE },
          metrics: agent(mapKeys, 0.5, 0.05, "index is consumed by lookups (join, get), not by enumerating its keys") },
        { id: "seed-order", title: "Yes, in the seed's count-then-word order", gate: { features: NO_GATE },
          metrics: agent(mapKeys, 0.5, 0.4, "an order the reference does not define becomes observable") },
        open("enumeration of collection keys"),
      ],
      decidedOption: "refuse-order-reads",
      linkedNodes: ["amu-map-key-enumeration-and-map-keys", "lang-s1-kotoba-987-surface-stdlib"],
      effect: "collection-keyed maps are looked up, not enumerated",
      evidence: ADR0420,
    }),
  ];

  // lang-s1 closeout (KOTOBA-987): two open design choices in kotoba.set's relational half, decided by score.
  // Costs and risks measured on the pinned amu 3f4ab7b1 (ADR 0419 + ADR 0420) with the stdlib_set_rel_test suite.
  const s1Gain = itemGain(S1);
  const REL = "kotoba-lang docs/evidence/kotoba-1045-k987-relations-20261218/receipt.json (amu 3f4ab7b1)";
  const relItems = [
    decide({
      id: "kotoba-1045-kotoba-set-relation-value-types",
      question: "Which relation shapes does kotoba.set's relational half (select, project, rename-keys, rename, index, join) cover, given that selfhost refuses template modules (E6023) and [:map :keyword :any] parameters?",
      options: [
        { id: "keyword-keys-keyable-values", title: "[:set [:map :keyword V]] for every keyable V (:i64 :bool :keyword :string :symbol): one concrete copy per V, generated from one template", gate: { features: NO_GATE },
          metrics: agent(s1Gain, 6, 0.05, "every relation shape ADR 0420 enumerates; 1,024-pair join check and 6 mutants caught in stdlib_set_rel_test") },
        { id: "two-value-types", title: "Only [:map :keyword :string] and [:map :keyword :i64] rows", gate: { features: NO_GATE },
          metrics: { ...s1Gain, uncountedPoints: 3, cost: 3, risk: 0.05, riskRef: "keyword, bool and symbol valued relations stay unwritable; Q9 kotoba.set would leave :blocked with a hole", ownerGateClass: null } },
        { id: "all-key-value-types", title: "Every keyable key type times every keyable value type (25 copies)", gate: { features: NO_GATE },
          metrics: agent(s1Gain, 20, 0.15, "typed-map-keys enumerates only keyword-keyed maps (ADR 0420); the non-keyword copies of project / rename / join cannot be written") },
        open("kotoba.set relation value types"),
      ],
      decidedOption: "keyword-keys-keyable-values",
      linkedNodes: [S1, "amu-map-key-enumeration-and-map-keys"],
      effect: "kotoba.set exports select-rel / project / rename-keys / rename / index / join for keyword-keyed rows of every keyable value type",
      evidence: REL,
    }),
    decide({
      id: "kotoba-1045-kotoba-set-select-export",
      question: "How does kotoba.set export select, given that exporting a generic with a [:fn [[:any] :bool]] parameter makes an importer's other calls hang on amu 3f4ab7b1?",
      options: [
        { id: "concrete-over-private-generic", title: "A private generic select* with one concrete export per element type (select-i64 / -keyword / -symbol / -string and select-rel-V); the defect goes to amu as a new node", gate: { features: NO_GATE },
          metrics: agent(s1Gain, 2, 0.1, "importers call concrete exports only; the defect stays recorded as amu-exported-any-fn-param-generic-miscompile and the generic export returns when it lands") },
        { id: "export-generic", title: "Export the generic select", gate: { features: NO_GATE },
          metrics: agent(s1Gain, 0.5, 1, "an importer's unrelated calls hang or trap (repro: lib exporting u / ui / sel; (s/ui ..) times out)") },
        open("the select export (wait for amu)"),
      ],
      decidedOption: "concrete-over-private-generic",
      linkedNodes: [S1, "amu-exported-any-fn-param-generic-miscompile"],
      effect: "kotoba.set's select works for importers today without changing amu",
      evidence: REL,
    }),
  ];

  // amu-x86-kernel-object-string-f64-export (handoff msg_f6510e894d83): how a freestanding kernel object holds
  // :string and passes :f64 across an export, decided by score; measured on the amu candidate over main 4ebbe9a7.
  const kernel = itemGain("amu-x86-kernel-object-string-f64-export");
  const ADR0421 = "amu ADR 0421 (kernel object :string values and :f64 exports), probes on the amu candidate over main 4ebbe9a7";
  const kernelItems = [
    decide({
      id: "kotoba-1045-amu-kernel-string-carrier",
      question: "How does a freestanding x86_64-aiueos-kernel-v1 object hold a :string value (no runtime, no heap)?",
      options: [
        { id: "text-length-prefixed-word", title: "One word: the address of the literal's [length u64][bytes], laid out after the code in read-only .text; string-length is one load, a literal one RIP-relative LEA; operations that allocate (concat, substring) stay refused", gate: { features: NO_GATE },
          metrics: agent(kernel, 3, 0.1, "no relocation and no runtime entry; objects without a string literal keep their bytes; probes klen 403 / 1203 and strp 5 ran linked on gad") },
        { id: "two-word-pair", title: "Two words (pointer, length) in two temps and two argument registers", gate: { features: NO_GATE },
          metrics: agent(kernel, 6, 0.3, "every call, return and temp count of the object ABI changes for one type") },
        { id: "kernel-arena", title: "Runtime pairs in a kernel arena with an allocator", gate: { features: NO_GATE },
          metrics: agent(kernel, 10, 0.4, "an allocator and its bounds in a freestanding object, and a new owner of kernel memory") },
        open("the kernel string carrier"),
      ],
      decidedOption: "text-length-prefixed-word",
      linkedNodes: ["amu-x86-kernel-object-string-f64-export", "os-x86-kernel-codegen"],
      effect: "a kernel object takes, returns and measures :string literals",
      evidence: ADR0421,
    }),
    decide({
      id: "kotoba-1045-amu-kernel-f64-export-abi",
      question: "How does an exported kernel object function take and return :f64?",
      options: [
        { id: "sysv-xmm-wrapper", title: "System V: :f64 parameters in xmm0.., the result in xmm0; the export wrapper moves them to and from the internal bit patterns by movq", gate: { features: NO_GATE },
          metrics: agent(kernel, 2, 0.1, "C callers link it as double; dbl(1.25) = 2.5 and mixed(10, 1.5, 4, 2.0) = 9.0 ran linked on gad") },
        { id: "raw-bits-gpr", title: "The bit pattern in a general register, as inside", gate: { features: NO_GATE },
          metrics: agent(kernel, 1, 0.35, "a C or assembly caller must declare the export as an integer; a double prototype silently reads garbage") },
        open("the :f64 export ABI"),
      ],
      decidedOption: "sysv-xmm-wrapper",
      linkedNodes: ["amu-x86-kernel-object-string-f64-export", "os-x86-kernel-codegen"],
      effect: "an export typed :f64 is callable as double from the kernel's other objects",
      evidence: ADR0421,
    }),
    decide({
      id: "kotoba-1045-amu-kernel-f64-export-scope",
      question: "Which exports may be typed :f64 (the checker exported only i64 / bool / value types)?",
      options: [
        { id: "explicit-export-only", title: "Explicit (:export [..]) names only; a backend without an :f64 export ABI refuses it (wasm32, the et-dyn / pe32 object modes); implicit exports are unchanged", gate: { features: NO_GATE },
          metrics: agent(kernel, 1, 0.05, "no existing program changes its export set; aarch64-macos runs an explicit :f64 export (exit 42), wasm32-wasi refuses E7102") },
        { id: "implicit-too", title: "Also every public defn typed :f64 in a source without an :export clause", gate: { features: NO_GATE },
          metrics: agent(kernel, 1, 0.4, "existing programs with a public :f64 helper gain an export on every target, and wasm refuses programs it compiles today") },
        open("the scope of :f64 exports"),
      ],
      decidedOption: "explicit-export-only",
      linkedNodes: ["amu-x86-kernel-object-string-f64-export", "os-x86-kernel-codegen"],
      effect: "(:export [f]) with f typed :f64 compiles on the kernel object route",
      evidence: ADR0421,
    }),
    decide({
      id: "kotoba-1045-amu-kernel-string-ops",
      question: "Which :string operations does the kernel object route admit besides literals, parameters and results?",
      options: [
        { id: "length-only", title: "string-length only (one load); every other string operation stays E7101", gate: { features: NO_GATE },
          metrics: agent(kernel, 1, 0.1, "the evidence probes use only string-length") },
        { id: "length-and-equality", title: "string-length and string=? (an inline length and byte compare)", gate: { features: NO_GATE },
          metrics: agent(kernel, 3, 0.1, "a second inline sequence no probe of the node needs yet") },
        open("the kernel string operations"),
      ],
      decidedOption: "length-only",
      linkedNodes: ["amu-x86-kernel-object-string-f64-export", "os-x86-kernel-codegen"],
      effect: "string-length works on the kernel object route",
      evidence: ADR0421,
    }),
  ];

  // amu-s4-opt-regalloc-release-cli-qual (dispatch task_ab1e76b69884): which optimisation lever comes first, decided by
  // score from measurements on gad (amu main 3f4ab7b1, 19 release-CLI kernels against clang -O2).
  const s4 = itemGain("amu-s4-opt-regalloc-release-cli-qual");
  const S4M = "amu ADR 0422 measurements on gad (main 3f4ab7b1; perf stat page-faults / instructions / cycles; interleaved A/B wall clock against clang -O2)";
  const s4Items = [
    decide({
      id: "kotoba-1045-amu-s4-first-lever",
      question: "Which optimisation lever does amu-s4 take first toward an Embench geomean of 1.20x clang -O2 on gad?",
      options: [
        { id: "startup-stack-single-touch", title: "Process startup: grow the stack mapping with one touch of its lowest page instead of touching all ~240 pages (the runtime's RLIMIT_AS hardening unchanged)", gate: { features: NO_GATE },
          metrics: agent(s4, 1, 0.15, "measured: an empty program takes 0.405 ms against 0.199 ms for C, 246 page faults against 49, 97.6% of them at the stack pre-touch; one touch leaves 8; removing 0.206 ms per run puts the baseline geomean at 1.69 from 1.76") },
        { id: "in-place-dead-vectors", title: "Update a provably dead vector in place instead of copying it (vector-assoc)", gate: { features: NO_GATE },
          metrics: agent(s4, 4, 0.8, "measured upper bound: vector-assoc! in all four kernels that update vectors in loops gave geomean 1.7979 against 1.7617, within noise; their vectors hold 32 to 256 items") },
        { id: "simd-vectorization", title: "SIMD vectorization of reduction loops over vectors", gate: { features: NO_GATE },
          metrics: agent(s4, 15, 0.5, "applies to edn-fir, matmult-int and picojpeg-dct; every vector-at is bounds-checked per item, so it needs bounds-check hoisting first") },
        { id: "inline-past-48-temps", title: "Inline calls whose callee exceeds the 48-temp limit", gate: { features: NO_GATE },
          metrics: agent(s4, 5, 0.5, "not measured; the hottest calls (idct-cell, find-min-idx) run 8 to 32 iterations of work each, so call overhead is a small share") },
        open("the first s4 lever"),
      ],
      decidedOption: "startup-stack-single-touch",
      linkedNodes: ["amu-s4-opt-regalloc-release-cli-qual"],
      effect: "every amu static executable starts with 8 page faults instead of 246",
      evidence: S4M,
    }),
    decide({
      id: "kotoba-1045-amu-s4-vs-miscompile-order",
      question: "After amu-s4 lever 1 (amu#1971), does the amu worker continue amu-s4 or take amu-exported-any-fn-param-generic-miscompile first? The route ranks only amu-s4 (the defect node carries no points and no dependent).",
      options: [
        { id: "s4-first", title: "Continue amu-s4 levers; take the miscompile node after amu-s4", gate: { features: NO_GATE },
          metrics: agent(s4, 14, 0.15, "the defect is a hang, not a wrong result, and its only known importer (kotoba.set) uses the concrete exports decided in kotoba-1045-kotoba-set-select-export, so leaving it open while s4 runs affects no known program") },
        { id: "miscompile-first", title: "Fix the miscompile first, then continue amu-s4", gate: { features: NO_GATE },
          metrics: agent(itemGain("amu-exported-any-fn-param-generic-miscompile"), 4, 0.05, "repro on amu 3f4ab7b1 (kotoba-lang docs/evidence/kotoba-1045-k987-relations-20261218); no route points; s4 waits, which risks performance only") },
        open("the order of amu-s4 and the miscompile node"),
      ],
      decidedOption: "s4-first",
      linkedNodes: ["amu-s4-opt-regalloc-release-cli-qual", "amu-exported-any-fn-param-generic-miscompile"],
      effect: "amu-s4 continues; the miscompile node follows it",
      evidence: "gap-toc route on kotoba-lang 51c59f41 (amu-s4 rank 1, the defect node unranked); handoff msg_784599b36427",
    }),
    decide({
      id: "kotoba-1045-amu-s4-second-lever",
      question: "Which optimisation lever does amu-s4 take second? (perf stat on gad after lever 1: huff-freq 98.6x and nsichneu-net 238x the branch misses of clang -O2)",
      options: [
        { id: "recur-select-andor", title: "Fold a pure and / or (integer compares of locals / literals, or not of one) to one BIN AND / OR when it is the test of an if whose arms are both recur", gate: { features: NO_GATE },
          metrics: agent(s4, 2, 0.05, "measured: only huff-freq changes (the other 18 binaries byte-identical), its cycles 58.4M -> 49.7M and branch misses 1.01M -> 0.51M; operands cannot trap or charge fuel, so the value is the short-circuit value") },
        { id: "eager-pure-andor", title: "Fold every pure and / or of 2 to 4 operands", gate: { features: NO_GATE },
          metrics: agent(s4, 2, 0.6, "measured: geomean 1.777 -> 1.776; huff-freq 0.876x but nsichneu-net 1.077x, tar-cksum 1.034x and shellsort 1.028x, where the backend's short-circuit threading and cmov diamonds were stronger") },
        { id: "vector-cache-registers", title: "Hold the vector cache's item pointer and length in registers instead of frame slots", gate: { features: NO_GATE },
          metrics: agent(s4, 6, 0.4, "not measured; the fast path reloads both from L1 each access, and the pointer load sits on the item load's address path") },
        { id: "simd-vectorization", title: "SIMD vectorization of reduction loops over vectors", gate: { features: NO_GATE },
          metrics: agent(s4, 15, 0.5, "as for the first lever: needs bounds-check hoisting first") },
        { id: "inline-past-48-temps", title: "Inline calls whose callee exceeds the 48-temp limit", gate: { features: NO_GATE },
          metrics: agent(s4, 5, 0.5, "as for the first lever: not measured") },
        open("the second s4 lever"),
      ],
      decidedOption: "recur-select-andor",
      linkedNodes: ["amu-s4-opt-regalloc-release-cli-qual"],
      effect: "a data-dependent and / or in a loop-carried select branches once instead of once per operand",
      evidence: "amu ADR 0423 measurements on gad (perf stat; abelf2 rotating-order A/B, 15 rounds)",
    }),
  ];

  // amu-x86-kernel-f64-extern-call (owner answer B, item 1172): how a kernel object calls an :f64 extern, decided by
  // score; measured on the amu candidate over main d2048c13.
  const fext = itemGain("amu-x86-kernel-f64-extern-call");
  const ADR0424 = "amu ADR 0424 (kernel object :f64 extern calls), probes on the amu candidate over main d2048c13, linked and run on gad";
  const f64ExternItems = [
    decide({
      id: "kotoba-1045-amu-kernel-f64-extern-abi",
      question: "How does a kernel object pass :f64 arguments to an extern-* and take an :f64 result from it?",
      options: [
        { id: "sysv-xmm-call", title: "System V: each :f64 argument in the next xmm register (movq from its slot), each other argument in the register of its integer position, the result from xmm0 by movq", gate: { features: NO_GATE },
          metrics: agent(fext, 2, 0.05, "C callees declared with double: o1_tsc_ns() 2000.0, fscale(x, k), fmix(a, x, b, y, c) = 22337 and an eight-parameter h6 ran linked on gad; externs without :f64 keep their bytes (sha256 7f960ede of an eight-integer extern object)") },
        { id: "raw-bits-gpr", title: "The bit pattern in the general register of its position, as inside", gate: { features: NO_GATE },
          metrics: agent(fext, 1, 0.35, "every callee must be declared with integer parameters; a double prototype such as the kernel's o1_tsc_ns silently reads the wrong register") },
        open("the :f64 extern ABI"),
      ],
      decidedOption: "sysv-xmm-call",
      linkedNodes: ["amu-x86-kernel-f64-extern-call", "os-x86-kernel-codegen"],
      effect: "a kernel object calls o1_tsc_ns and other :f64 C or Kotoba functions without assembly",
      evidence: ADR0424,
    }),
    decide({
      id: "kotoba-1045-amu-kernel-f64-extern-stack",
      question: "What happens to an :f64 extern whose integer arguments overflow the six System V registers?",
      options: [
        { id: "refuse-past-six-integers", title: "Refuse it (E7102): at most six integer parameters beside an :f64 one, so no stack argument is passed beside an xmm one", gate: { features: NO_GATE },
          metrics: agent(fext, 1, 0.05, "no known callee needs it (o1_tsc_ns takes none); the eight-parameter limit stays; refused with nothing written") },
        { id: "stack-classification", title: "Classify each argument and push the integer overflow on the stack, as System V does", gate: { features: NO_GATE },
          metrics: agent(fext, 4, 0.2, "a second push order beside the existing one, exercised by no probe of the node") },
        open("the overflow rule"),
      ],
      decidedOption: "refuse-past-six-integers",
      linkedNodes: ["amu-x86-kernel-f64-extern-call"],
      effect: "an :f64 extern call never mixes stack and xmm arguments",
      evidence: ADR0424,
    }),
    decide({
      id: "kotoba-1045-amu-kernel-f64-extern-scope",
      question: "Where may an extern-* take or return a float?",
      options: [
        { id: "elf64-rel-f64-only", title: "The x86_64 elf64-rel object only, :f64 only; :f32 externs and :f64 externs on the shared, pe32 and aarch64 object modes stay E7102", gate: { features: NO_GATE },
          metrics: agent(fext, 1, 0.05, "the kernel lane links elf64-rel objects only; the same scope as the ADR 0421 :f64 export wrapper") },
        { id: "all-object-modes", title: "Also the shared and pe32 modes, :f32 too, and the aarch64 object (d0.. / s0..)", gate: { features: NO_GATE },
          metrics: agent(fext, 8, 0.3, "three more calling sequences, each needing its own linked run; no consumer on the route") },
        open("the float extern scope"),
      ],
      decidedOption: "elf64-rel-f64-only",
      linkedNodes: ["amu-x86-kernel-f64-extern-call"],
      effect: "only the route the kernel lane uses gains the call",
      evidence: ADR0424,
    }),
  ];

  // KOTOBA-1045 (amu ADR 0425): a concrete export beside an uncalled generic export hung or was refused E2105. Leaving the
  // defect open is not an option here: the owner chose miscompile-first on item 1172 (2026-12-19, see computeOwnerTies).
  const gmis = itemGain("amu-exported-any-fn-param-generic-miscompile");
  const ADR0425 = "amu ADR 0425 (a concrete export beside an uncalled generic export), the receipt's sel-exported variant and five export-order cases on the amu candidate over main d2048c13, two mutants killed";
  const genericExportItems = [
    decide({
      id: "kotoba-1045-amu-generic-export-fix-or-refuse",
      question: "Does amu fix the importer of a library that exports a generic beside a concrete function, or refuse it at compile time?",
      options: [
        { id: "fix-in-compiler", title: "Fix both causes: emit generic import stubs before clause stubs, and zero what an uncalled-generic trial wrote past its rollback marks", gate: { features: NO_GATE },
          metrics: agent(gmis, 2, 0.05, "two local changes (seed/60-proj pj-trailer, seed/21-check ck-gen-trial); the sel-exported repro prints 2 and five export-order cases print 42; each change alone leaves a hang or E2105") },
        { id: "compile-time-refusal", title: "Refuse an importer of a generic export beside a concrete one at compile time", gate: { features: NO_GATE },
          metrics: agent(gmis, 2, 0.3, "the hang becomes a refusal, but generic exports stay unusable beside concrete ones and the stale node words stay for other trial paths") },
      ],
      decidedOption: "fix-in-compiler",
      linkedNodes: ["amu-exported-any-fn-param-generic-miscompile"],
      effect: "an importer links a concrete export beside an uncalled generic export in either export order",
      evidence: ADR0425,
    }),
    decide({
      id: "kotoba-1045-amu-generic-trial-stale-words",
      question: "Where are the words an uncalled-generic trial wrote past its rollback marks cleared?",
      options: [
        { id: "trial-zeroes-its-window", title: "The trial zeroes the node words, FN records and heap words between the restored marks and its own high-water marks", gate: { features: NO_GATE },
          metrics: agent(gmis, 1, 0.05, "restores the invariant nm-dp-new states (no node past MM-NODE-N was written); only the trial path changes") },
        { id: "reader-clears-all-fields", title: "Every reader node (rd-new) clears all eight fields", gate: { features: NO_GATE },
          metrics: agent(gmis, 1, 0.2, "covers nodes only: FN records and heap words the trial wrote stay dirty, and every parse pays three more stores per node") },
      ],
      decidedOption: "trial-zeroes-its-window",
      linkedNodes: ["amu-exported-any-fn-param-generic-miscompile"],
      effect: "no later parse or allocation reads a rolled-back trial's words",
      evidence: ADR0425,
    }),
  ];

  // amu-s4 lever 3 (amu ADR 0426): the scope of the third lever, decided by score after the owner's miscompile-first order
  const s4l3 = itemGain("amu-s4-opt-regalloc-release-cli-qual");
  const ADR0426 = "amu ADR 0426 (x86_64 loop rotation), abelf2 rotating-order runs on gad (15 and 2 x 41 rounds, one-minute load 7 to 13)";
  const s4Lever3Items = [
    decide({
      id: "kotoba-1045-amu-s4-third-lever-scope",
      question: "The handoff names two parts for amu-s4 lever 3: loop rotation and the vector cache pointer and length in registers. Which goes in this change?",
      options: [
        { id: "loop-rotation-now", title: "Loop rotation now (a back edge repeats the loop test, guarded by a byte comparison); the register vector cache as its own later lever", gate: { features: NO_GATE },
          metrics: agent(s4l3, 2, 0.05, "measured: geomean 1.7543 -> 1.7248, 1.7488 -> 1.7231 and 1.7651 -> 1.7340 (picojpeg-dct about -20 %, sglib-hash about -8 %, four workloads +1 to 3 %); every binary keeps its result; a rotation whose bytes differ from the head is rolled back") },
        { id: "rotation-and-register-cache", title: "Loop rotation and the register-resident vector cache in one change", gate: { features: NO_GATE },
          metrics: agent(s4l3, 8, 0.4, "the register cache needs a local-allocator change: rbx and r12-r15 are all held by locals in the measured hot loops; not measured") },
        { id: "register-cache-first", title: "The register-resident vector cache first, rotation later", gate: { features: NO_GATE },
          metrics: agent(s4l3, 6, 0.4, "not measured; the fast path reloads pointer and length from L1 each access, and the pointer load sits on the item load's address path") },
        open("the third s4 lever"),
      ],
      decidedOption: "loop-rotation-now",
      linkedNodes: ["amu-s4-opt-regalloc-release-cli-qual"],
      effect: "each loop iteration takes one branch instead of a jump plus the test's branch",
      evidence: ADR0426,
    }),
  ];

  // os-aarch64-smp-kernel: how the AArch64 EL1 kernel image is built, and who turns the MMU on, decided by score
  // before the kotoba PR (measured on amu 9d1d20f7: every O1 module and O1 stage compiles for aarch64-aiueos-kernel-v1).
  // Scored before the record, so the gains are the counterfactual of the open node, measured with itemGain on
  // kotoba-lang main 500794d1 (strict 89 bp, kernelMemoryIsolation 83.38). After the record the node is done and
  // itemGain no longer shows what the choice was worth. a64Agent14 is the node with 14 of its 18 bp (the 4 bp
  // bare-metal part held back); a64Agent15 with 15.
  const a64 = { engPoints: 10.8, fullPoints: 4.57 };
  const a64Agent14 = { engPoints: 10.61, fullPoints: 4.49 };
  const a64Agent15 = { engPoints: 10.66, fullPoints: 4.51 };
  const A64EV = "kotoba#1441 (7bc6e262) + kotoba#1442 (7c045923) (KOTOBA-1045 os-aarch64-smp-kernel): KERNEL_A64_O1.ELF e18ab2d8 on QEMU HVF (jacob-lan, Apple M4) and QEMU TCG (gad, local), 4 cores, checks=51, 4/4 mutants";
  const a64Items = [
    decide({
      id: "kotoba-1045-os-a64-kernel-image",
      question: "How is the AArch64 EL1 kernel image of the O1 objects built and booted?",
      options: [
        { id: "kotoba-el1-image", title: "A new image of Amu aarch64 objects (the O1 modules and M3's O1 stages, a Kotoba kernel module, a generated harness) behind a small entry stub, booted with QEMU -kernel on virt with 4 cores and PSCI", gate: { features: NO_GATE },
          metrics: agent(a64, 8, 0.2, "a second entry stub beside m3_entry.S; gad is x86_64, so the aarch64 guest runs on TCG, not KVM") },
        { id: "extend-c-uefi-kernel", title: "Link the Kotoba objects into the existing C UEFI kernel in aarch64/ (kernel.c, boot.c, AAVMF)", gate: { features: NO_GATE },
          metrics: agent(a64, 6, 0.4, "adds callers in 587 lines of C that os-cfree-pmm-vmm has to remove again, and an AAVMF firmware dependency on gad") },
        { id: "objects-only-single-core", title: "Link the O1 objects for aarch64 and run them on one core, without the MMU, SMP or system-register work", gate: { features: NO_GATE },
          metrics: agent({ engPoints: 0, fullPoints: 0 }, 4, 0.2, "leaves l0-amu-smp-mmio-sysreg open, so the node is not done") },
        open("the AArch64 kernel image"),
      ],
      decidedOption: "kotoba-el1-image",
      linkedNodes: ["os-aarch64-smp-kernel"],
      effect: "KERNEL_A64_O1.ELF: Kotoba objects behind a 75-line entry stub; the C UEFI kernel in aarch64/ is not used",
      evidence: A64EV,
    }),
    decide({
      id: "kotoba-1045-os-a64-mmu-owner",
      question: "Who builds the AArch64 page tables and turns the MMU on?",
      options: [
        { id: "kotoba-sysreg", title: "Kotoba: the kernel module writes the tables through a window and MAIR / TCR / TTBR0 / SCTLR through kernel-sysreg-write (amu ADR 0416), with SCTLR.WXN", gate: { features: NO_GATE },
          metrics: agent(a64, 4, 0.15, "the registers are on ADR 0416's closed list; no TLBI on the object route, which QEMU does not need") },
        { id: "asm-stub", title: "The entry stub builds a fixed map and turns the MMU on before calling Kotoba", gate: { features: NO_GATE },
          metrics: agent(a64, 2, 0.3, "the W^X decision would sit in assembly, against os-asm-free-entry") },
        open("the AArch64 MMU owner"),
      ],
      decidedOption: "kotoba-sysreg",
      linkedNodes: ["os-aarch64-smp-kernel"],
      effect: "the MMU, W^X and the per-core system registers are Kotoba; the entry keeps the vector base, stacks, PSCI and exit",
      evidence: A64EV,
    }),
    decide({
      id: "kotoba-1045-os-a64-evidence-class",
      question: "Which run counts os-aarch64-smp-kernel in strict bp, given that QEMU TCG progress is foundation-qemu-bp only and bare-metal AArch64 boot is KOTOBA-296?",
      options: [
        { id: "hvf-split-physical", title: "Count the HVF run (hardware virtualization, 4 vCPUs on real cores, the evidence class of x86 on gad KVM): smp-mmio-sysreg in full, aarch64-kernel-codegen up to its image-link part; its bare-metal boot part becomes an owner-gated class-b node", gate: { features: NO_GATE },
          metrics: agent(a64Agent14, 10, 0.1, "QEMU still provides the virt machine (PL011, PSCI, memory map); the HVF run needs the PSCI exit (semihosting does not run under HVF) and a RAM guard on the Lab LAN host") },
        { id: "tcg-split-physical", title: "Count the TCG runs on gad and locally for the same split", gate: { features: NO_GATE },
          metrics: { ...a64Agent14, uncountedPoints: a64Agent14.engPoints + a64Agent14.fullPoints, cost: 8, risk: 0.2, riskRef: "the ontology puts QEMU TCG progress in foundation-qemu-bp only; counting it in strict changes what counts (JUN-1841, zero inflation)", ownerGateClass: null } },
        { id: "hold-node", title: "Count nothing in strict: the node stays open behind a physical AArch64 boot", gate: { features: NO_GATE },
          metrics: { engPoints: 0, fullPoints: 0, uncountedPoints: 0, cost: 0, risk: 0, riskRef: "no change; the kernel lane after this node stops", ownerGateClass: null } },
      ],
      decidedOption: "hvf-split-physical",
      linkedNodes: ["os-aarch64-smp-kernel", "os-aarch64-baremetal-boot"],
      effect: "os-aarch64-smp-kernel is done on the HVF run; os-aarch64-baremetal-boot holds the bare-metal part, off the agent route and uncounted",
      evidence: A64EV,
    }),
    decide({
      id: "kotoba-1045-os-a64-physical-share",
      question: "How many of l0-amu-aarch64-kernel-codegen's 7 remaining bp does the bare-metal boot part hold, when strict bp are whole numbers?",
      options: [
        { id: "physical-4-agent-3", title: "The equal split 3.5 / 3.5 rounded against the counted side: 3 bp counted (23 -> 26), 4 bp to os-aarch64-baremetal-boot", gate: { features: NO_GATE },
          metrics: agent(a64Agent14, 1, 0.05, "compute.mts reads :strict-compat-bp as an integer; rounding down counts nothing the HVF run did not show") },
        { id: "physical-3-agent-4", title: "Round towards the counted side: 4 bp counted (23 -> 27), 3 bp to the bare-metal part", gate: { features: NO_GATE },
          metrics: { ...a64Agent15, uncountedPoints: round2(a64Agent15.engPoints - a64Agent14.engPoints + a64Agent15.fullPoints - a64Agent14.fullPoints), cost: 1, risk: 0.05, riskRef: "half a bp of the bare-metal part counted on a QEMU run", ownerGateClass: null } },
        { id: "fractional-bp", title: "Allow 26.5 strict bp", gate: { features: NO_GATE },
          metrics: agent(a64Agent14, 8, 0.3, "compute.mts sumCapturedIntegers and the native gap analyzer read whole bp; both need a schema change") },
      ],
      decidedOption: "physical-4-agent-3",
      linkedNodes: ["os-aarch64-smp-kernel", "os-aarch64-baremetal-boot"],
      effect: "l0-amu-aarch64-kernel-codegen strict 23 -> 26 bp; os-aarch64-baremetal-boot holds 4 bp",
      evidence: A64EV,
    }),
  ];

  // os-uefi-pe32-boot: which route builds the C-free UEFI loader. Probed on amu 9d1d20f7 (2026-12-19).
  const uefi = itemGain("os-uefi-pe32-boot");
  const UEFIEV = "amu 9d1d20f7 seed probes (2026-12-19): x86_64-aiueos-uefi-v1 E1; kernel-v1 artifacts object|image|shared|pvh-entry|dll; x86_64-windows dll writes a PE32+ DLL; ADR 0347 (UEFI application on the nbb route only)";
  const uefiItems = [
    decide({
      id: "kotoba-1045-os-uefi-loader-route",
      question: "How is the C-free BOOTX64.EFI loader (the Kotoba loader modules) built on the selfhost route, when the native seed emits no UEFI application?",
      options: [
        { id: "amu-uefi-application-first", title: "A new amu node: the native seed emits x86_64-aiueos-uefi-v1 PE32+ applications with the UEFI intrinsics; os-uefi-pe32-boot waits, then builds the loader from the existing modules", gate: { features: NO_GATE },
          metrics: agent(uefi, 10, 0.05, "the intrinsics and the PE32+ writer exist (nbb route; seed DLL writer); the port has one consumer and a QEMU OVMF receipt on gad KVM") },
        { id: "object-route-asm-thunks", title: "Compile the loader modules as kernel objects and link a PE32+ with zig lld-link, with an assembly Microsoft-x64 thunk for every firmware call", gate: { features: NO_GATE },
          metrics: agent(uefi, 8, 0.4, "the firmware ABI would sit in assembly, one thunk per boot service, against os-asm-free-entry; the uefi intrinsics are gated to the uefi target, so the modules need rewriting") },
        { id: "count-nbb-route", title: "Count the loader the nbb route builds", gate: { features: NO_GATE },
          metrics: { ...uefi, uncountedPoints: uefi.engPoints + uefi.fullPoints, cost: 2, risk: 0.3, riskRef: "Node is a prerequisite of that build; the CDCI rule bars it from the native path, so its points do not count", ownerGateClass: null } },
        open("the UEFI loader route"),
      ],
      decidedOption: "amu-uefi-application-first",
      linkedNodes: ["amu-x86-uefi-pe32-application", "os-uefi-pe32-boot"],
      effect: "os-uefi-pe32-boot waits on amu-x86-uefi-pe32-application; no assembly or Node in the loader's build",
      evidence: UEFIEV,
    }),
  ];

  // amu-s4 lever 4: which lever comes next, decided by score over the register-resident vector cache and every lever
  // measured on gad so far (coordinator dispatch task_389b0a4546e0), before any lever-4 code was written.
  const s4l4 = itemGain("amu-s4-opt-regalloc-release-cli-qual");
  const S4L4 = "gad Embench A/B measurements of ADR 0422, ADR 0423, ADR 0426 and the 2026-12-18 kotoba-1045-s4-backedge branch; edn-fir fir-frame disassembly on amu main 319956a8";
  const s4Lever4Items = [
    decide({
      id: "kotoba-1045-amu-s4-fourth-lever",
      question: "Which optimisation lever does amu-s4 take fourth, after loop rotation (amu#1975)?",
      options: [
        { id: "vector-cache-registers", title: "Hold a cached vector's item pointer in a register of a leaf function, allocated by loop weight against the locals; the vector handle's own weight no longer counts reads the cached fast path never makes", gate: { features: NO_GATE },
          metrics: agent(s4l4, 6, 0.4, "not measured; on main 319956a8 edn-fir's inner loop loads each of its two item pointers from the frame on every access, on the item load's address path, while the two vector handles hold rdi and rsi") },
        { id: "simd-vectorization", title: "SIMD vectorization of reduction loops over vectors", gate: { features: NO_GATE },
          metrics: agent(s4l4, 15, 0.5, "not measured; needs bounds-check hoisting first, as for the first lever") },
        { id: "inline-past-48-temps", title: "Inline calls whose callee exceeds the 48-temp limit", gate: { features: NO_GATE },
          metrics: agent(s4l4, 5, 0.5, "not measured; the hottest calls run 8 to 32 iterations of work each") },
        { id: "in-place-dead-vectors", title: "Update a provably dead vector in place instead of copying it", gate: { features: NO_GATE },
          metrics: agent(s4l4, 4, 0.8, "measured upper bound: geomean 1.7979 against 1.7617, within noise") },
        { id: "eager-pure-andor", title: "Fold every pure and / or of 2 to 4 operands", gate: { features: NO_GATE },
          metrics: agent(s4l4, 2, 0.6, "measured: geomean 1.777 -> 1.776, with nsichneu-net 1.077x, tar-cksum 1.034x and shellsort 1.028x slower") },
        { id: "backedge-fuel-fusion", title: "Fuse the back edge's fuel charge into the loop test", gate: { features: NO_GATE },
          metrics: agent(s4l4, 3, 0.8, "measured 2026-12-18 (kotoba-1045-s4-backedge, not merged): geomean 1.674 -> 1.696, slower") },
        { id: "interval-register-sharing", title: "Share registers between locals whose live intervals do not overlap", gate: { features: NO_GATE },
          metrics: agent(s4l4, 8, 0.8, "measured 2026-12-18 (kotoba-1045-s4-backedge, not merged): geomean 1.762 -> 1.772, slower") },
        open("the fourth s4 lever"),
      ],
      decidedOption: "vector-cache-registers",
      linkedNodes: ["amu-s4-opt-regalloc-release-cli-qual"],
      effect: "the register vector cache was built and measured (kotoba-1045-amu-s4-lever4-adopt); it is not merged",
      evidence: S4L4,
    }),
    decide({
      id: "kotoba-1045-amu-s4-lever4-adopt",
      question: "The register vector cache was built (amu branch kotoba-1045-s4-lever4, not merged) and measured on gad. Is it merged?",
      options: [
        { id: "merge-pointer-and-handle-discount", title: "Merge it as built: the pointer competes for any register, and a cached handle's register weight drops the reads its fast path never makes", gate: { features: NO_GATE },
          metrics: agent({ engPoints: 0, fullPoints: 0 }, 2, 0.6, "measured, 2 x 41 rotating rounds on a quiet gad (load 0.5-1.2): geomean 1.7567 -> 1.7659 and 1.7592 -> 1.7645, slower; matmult-int 1.705 -> 1.410, huff-freq 2.662 -> 2.456, picojpeg-dct 2.330 -> 2.825 (front-end starved dispatch slots 8.7M -> 39.7M at 3.4 % fewer instructions, a layout effect), sglib-hash and shellsort +4 %; all 19 results equal") },
        { id: "merge-pointer-only", title: "Merge the register pointer without the handle weight change", gate: { features: NO_GATE },
          metrics: agent({ engPoints: 0, fullPoints: 0 }, 2, 0.4, "measured in the same runs: geomean 1.7603 and 1.7608 against 1.7567 and 1.7592, no gain; 4 binaries change (huff-freq -8 %, shellsort +4 %)") },
        { id: "park", title: "Park it unmerged with its measurements; retry on top of loop-entry alignment", gate: { features: NO_GATE },
          metrics: agent({ engPoints: 0, fullPoints: 0 }, 1, 0.05, "no change to amu main; the branch and the evidence stay; a 16-byte loop-entry alignment probe measured 1.7566 -> 1.7509 in one 41-round run while gad's load rose to 7") },
      ],
      decidedOption: "park",
      linkedNodes: ["amu-s4-opt-regalloc-release-cli-qual"],
      effect: "amu main is unchanged; lever 4 is parked with its measurements",
      evidence: "gad abelf2 runs l4/ab-DE-41-1, l4/ab-DE-41-2 and l4/ab-F-41 (2026-12-19); perf stat de_no_dispatch_per_slot on picojpeg-dct",
    }),
  ];

  // Order after #1016: the next amu-s4 lever or amu-x86-uefi-pe32-application, which the AIUEOS kernel lane waits on
  // (coordinator handoff msg_688973702ba1). The route ranks amu-s4 first because the UEFI node carries no points of its
  // own; its gain here is the lane it unblocks (itemGain of os-uefi-pe32-boot, as in kotoba-1045-os-uefi-loader-route).
  const orderItems = [
    decide({
      id: "kotoba-1045-amu-uefi-vs-s4-order",
      question: "After lever 4 is parked, does the amu worker take the next amu-s4 lever or amu-x86-uefi-pe32-application?",
      options: [
        { id: "uefi-application-first", title: "amu-x86-uefi-pe32-application next; amu-s4 resumes after it", gate: { features: NO_GATE },
          metrics: agent(uefi, 10, 0.05, "the node's own estimate (effort 10); it unblocks os-uefi-pe32-boot and every later kernel node") },
        { id: "s4-lever-first", title: "The next amu-s4 lever (loop-entry alignment) first", gate: { features: NO_GATE },
          metrics: agent(s4l4, 3, 0.4, "one 41-round probe: 1.7566 -> 1.7509 at load 7; the node needs 1.20x and stands at about 1.75x") },
        open("the order"),
      ],
      decidedOption: "uefi-application-first",
      linkedNodes: ["amu-x86-uefi-pe32-application", "amu-s4-opt-regalloc-release-cli-qual"],
      effect: "the amu worker takes amu-x86-uefi-pe32-application next",
      evidence: "gap-toc route on kotoba-lang 719f02cb (amu-s4 rank 1 at weight 5.53, amu-x86-uefi-pe32-application rank 2 at 23.04)",
    }),
  ];

  // amu-x86-uefi-pe32-application part A (amu ADR 0427): three design choices, decided by score before the PR.
  const UEFIA = "amu kotoba-1045-uefi-app 167fccf8 (ADR 0427): the console example refused E7107 by the ADR 0400 allowlist; the firmware example booted on gad OVMF KVM (six vendor prints, ResetSystem exit 0); llvm-objdump of the image reads only context +8, +0x40 and +0x48";
  const uefiAItems = [
    decide({
      id: "kotoba-1045-amu-uefi-pr-split",
      question: "How does amu-x86-uefi-pe32-application land: one PR, or three PRs each with its own OVMF boot?",
      options: [
        { id: "three-prs", title: "A: target, PE32+ writer, efi-main entry, system-table, load-ptr, uefi-call2/4/6; B: jump-to, scratch / alloc regions, ucs2 / guid / bytes-literal; C: multi-module builds and the loader-probe boot", gate: { features: NO_GATE },
          metrics: agent(uefi, 10, 0.1, "each PR boots on gad OVMF with its own acceptance; a failed slice reverts alone") },
        { id: "one-pr", title: "All of it in one PR, accepted by the loader-probe boot", gate: { features: NO_GATE },
          metrics: agent(uefi, 10, 0.3, "one review over the writer, ten intrinsics and multi-module builds; a failure in the loader probe blocks all of it") },
        open("the node's PR split"),
      ],
      decidedOption: "three-prs",
      linkedNodes: ["amu-x86-uefi-pe32-application"],
      effect: "part A lands first; parts B and C follow on the same node",
      evidence: UEFIA,
    }),
    decide({
      id: "kotoba-1045-amu-uefi-context-slots",
      question: "Where does the EFI entry park ImageHandle and SystemTable for kernel-system-table?",
      options: [
        { id: "context-words", title: "Context words +0x40 / +0x48 of the 80-byte object context", gate: { features: NO_GATE },
          metrics: agent(uefi, 1, 0.05, "the words are zero and unread on the object route (llvm-objdump of the image: only +8, +0x40, +0x48); no data layout changes") },
        { id: "data-cells", title: "Two new data cells after the context", gate: { features: NO_GATE },
          metrics: agent(uefi, 3, 0.1, "every cell offset after +80 moves, so every existing object's data layout changes") },
        { id: "explicit-parameter", title: "No kernel-system-table: pass the table as a parameter", gate: { features: NO_GATE },
          metrics: agent(uefi, 4, 0.3, "the loader modules call (system-table) inside helpers (console, memory, fs, exit) and would need rewriting") },
        open("the context slots"),
      ],
      decidedOption: "context-words",
      linkedNodes: ["amu-x86-uefi-pe32-application"],
      effect: "kernel-system-table reads context +0x48",
      evidence: UEFIA,
    }),
    decide({
      id: "kotoba-1045-amu-uefi-acceptance",
      question: "The ADR 0291 console example marks progress on ports 0xe9 and 0xf4, outside the ADR 0400 allowlist (E7107). What is part A's acceptance boot?",
      options: [
        { id: "firmware-conout-module", title: "A new example reports each check through ConOut->OutputString with the firmware's vendor string and ends with ResetSystem(EfiResetShutdown)", gate: { features: NO_GATE },
          metrics: agent(uefi, 1, 0.05, "booted on gad OVMF KVM: six vendor prints, QEMU exit 0 before its timeout; the allowlist is unchanged") },
        { id: "amend-allowlist", title: "Add 0xe9 and 0xf4 to the ADR 0400 allowlist and boot the console example", gate: { gateId: "amu-adr0400-port-allowlist" },
          metrics: { ...uefi, uncountedPoints: 0, cost: 2, risk: 0.1, riskRef: "widens the port-write surface ADR 0400 bounded; GATE_INVENTORY#amu-adr0400-port-allowlist owner-hold, no change for now", ownerGateClass: "a" } },
        open("part A's acceptance"),
      ],
      decidedOption: "firmware-conout-module",
      linkedNodes: ["amu-x86-uefi-pe32-application", "amu-adr0400-port-allowlist"],
      effect: "the allowlist stays unchanged; examples/aiueos-uefi-firmware.kotoba is part A's acceptance",
      evidence: UEFIA,
    }),
  ];

  return [d1, d2, d3, d4, d5, ...items, d6, d7, d8, d9, d10, ...nestedItems, d11, ...mapKeyItems, ...relItems, ...kernelItems, ...s4Items, ...f64ExternItems, ...genericExportItems, ...s4Lever3Items, ...a64Items, ...uefiItems, ...s4Lever4Items, ...orderItems, ...uefiAItems];
}

const ITEM_OPEN_GATE: OwnerGate = {
  gateId: "amu-generic-item-left-open",
  features: NO_GATE,
  route: "fail-closed-unknown-gate",
  ownerOneStep: "Decide the open frontend / generic item.",
  ref: "counterfactual: the item left open as a design question",
};

/** lang-s1 (kotoba-lang#1006, 4e89b65b) as it stood when its decisions and its prerequisites' were made. */
const LANG_S1_AS_DECIDED = { id: "lang-s1-kotoba-987-surface-stdlib", stack: "kotoba" as StackId,
  deltas: { stdlibCoreLibraries: 6, specFormalSemantics: 9, typeEffectCapability: 4 } };

/** Design decisions scored as decided: landed steps are open again and out of the start scores. */
export function computeDesignDecisionsAsDecided(nodes: readonly GapNode[]): DesignDecision[] {
  const landed = [LANG_S1_AS_DECIDED];
  const asDecided = nodes.map((n) => {
    const l = landed.find((x) => x.id === n.id);
    return l && n.state === "done" ? { ...n, state: "open" as const, deltas: l.deltas } : n;
  });
  const saved = landedOffsets;
  landedOffsets = landed.filter((l) => nodes.some((n) => n.id === l.id && n.state === "done"));
  try {
    return computeDesignDecisions(asDecided);
  } finally {
    landedOffsets = saved;
  }
}

/**
 * A scored decision whose highest total tied. design-decision-policy sends a tie to the owner, asked once with the
 * scores; the owner's answer is recorded here beside the recomputed totals. The answer may be any option, not only a
 * tied one. It grants no authority and changes no gate.
 */
export interface OwnerTieOutcome {
  readonly decisionId: string;
  readonly question: string;
  readonly metrics: Readonly<Record<string, GapMetrics>>;
  readonly totals: Readonly<Record<string, number>>;
  readonly tiedOptions: readonly string[];
  readonly ownerDecidedOption: string;
  readonly ownerAnswer: string;
  readonly source: "owner 2026-12-19 item 1172";
  readonly linkedNodes: readonly string[];
  readonly effect: string;
  readonly policyRef: typeof DESIGN_DECISION_POLICY_REF;
}

function ownerTie(spec: { id: string; question: string; options: { id: string; metrics: GapMetrics }[]; ownerDecidedOption: string; ownerAnswer: string; linkedNodes: string[]; effect: string }): OwnerTieOutcome {
  const metrics: Record<string, GapMetrics> = {};
  const totals: Record<string, number> = {};
  for (const o of spec.options) {
    const m: GapMetrics = { ...o.metrics, engPoints: round2(o.metrics.engPoints), fullPoints: round2(o.metrics.fullPoints), uncountedPoints: round2(o.metrics.uncountedPoints) };
    metrics[o.id] = m;
    const sc = canonicalScores(m);
    totals[o.id] = CRITERION_IDS.reduce((a, c) => a + DESIGN_DEFAULT_WEIGHTS[c] * sc[c], 0);
  }
  const top = Math.max(...Object.values(totals));
  const tiedOptions = Object.keys(totals).filter((k) => totals[k] === top).sort();
  if (tiedOptions.length < 2) throw Error(`${spec.id}: no tie (${tiedOptions[0]}); a unique maximum is an agent decision`);
  if (!(spec.ownerDecidedOption in totals)) throw Error(`${spec.id}: the owner's answer ${spec.ownerDecidedOption} is not an option`);
  return { decisionId: spec.id, question: spec.question, metrics, totals, tiedOptions, ownerDecidedOption: spec.ownerDecidedOption, ownerAnswer: spec.ownerAnswer,
    source: "owner 2026-12-19 item 1172", linkedNodes: spec.linkedNodes, effect: spec.effect, policyRef: DESIGN_DECISION_POLICY_REF };
}

/** The two ties of item 1172 the owner answered on 2026-12-19 (event e22292), with the totals they were asked with. */
export function computeOwnerTies(nodes: readonly GapNode[]): OwnerTieOutcome[] {
  const itemGain = (node: string) => {
    const open = nodes.map((n) => (n.id === node ? { ...n, state: "open" as const } : n));
    const openSum = ceilingSum(computeGapRoute(open));
    const held = computeGapRoute(withGate(open, [node], ITEM_OPEN_GATE));
    return { engPoints: openSum.eng - ceilingSum(held).eng, fullPoints: openSum.full - ceilingSum(held).full };
  };
  const agent = (gain: { engPoints: number; fullPoints: number }, cost: number, risk: number, riskRef: string): GapMetrics =>
    ({ ...gain, uncountedPoints: 0, cost, risk, riskRef, ownerGateClass: null });
  const open: GapMetrics = { engPoints: 0, fullPoints: 0, uncountedPoints: 0, cost: 0, risk: 0, riskRef: "no change; the node is never done", ownerGateClass: null };
  const kernel = itemGain("os-x86-kernel-codegen");
  const s4 = itemGain("amu-s4-opt-regalloc-release-cli-qual");
  return [
    ownerTie({
      id: "kotoba-1045-os-kernel-f64-call-site",
      question: "Inside the all-Kotoba kernel, who calls the :f64 export o1_tsc_ns? (amu c8da87e3 refused an :f64 extern-* with E7102.) A fourth option, counting the node with the :string and :f64 helpers only, scored 119.",
      options: [
        { id: "asm-call-site", metrics: agent(kernel, 4, 0.2, "about 6 lines in m3_entry.S call o1_tsc_ns via xmm0 / xmm1 (210 -> about 216 code lines, ceiling 220), against os-asm-free-entry") },
        { id: "amu-f64-extern-first", metrics: agent(kernel, 10, 0.05, "a new amu node for :f64 extern-* calls; the kernel waits, then the Kotoba harness calls the export with no assembly") },
        { id: "leave-open", metrics: open },
      ],
      ownerDecidedOption: "amu-f64-extern-first",
      ownerAnswer: "B: amu の対応を待ってから進める",
      linkedNodes: ["os-x86-kernel-codegen", "amu-x86-kernel-f64-extern-call"],
      effect: "amu-x86-kernel-f64-extern-call is added before os-x86-kernel-codegen; m3_entry.S gains no :f64 call lines",
    }),
    ownerTie({
      id: "kotoba-1045-amu-s4-vs-miscompile-order-rescored",
      question: "After amu-s4 levers 1 and 2 (geomean 1.7889 -> 1.7650 -> 1.7488 against clang -O2, rotating order), does the amu worker continue amu-s4 or fix amu-exported-any-fn-param-generic-miscompile first? The remaining s4 cost was re-measured at 20 or more (the original 14).",
      options: [
        { id: "s4-first", metrics: agent(s4, 20, 0.15, "each merged lever bought about 1%; the 1.20 target needs about 31% more, through large backend changes (register allocation across the vector cache, recur argument order, bounds-check hoisting, SIMD)") },
        { id: "miscompile-first", metrics: agent(itemGain("amu-exported-any-fn-param-generic-miscompile"), 4, 0.05, "repro on amu 3f4ab7b1 (kotoba-lang docs/evidence/kotoba-1045-k987-relations-20261218); no route points") },
        { id: "leave-open", metrics: open },
      ],
      ownerDecidedOption: "miscompile-first",
      ownerAnswer: "b: 先に不具合を直す",
      linkedNodes: ["amu-s4-opt-regalloc-release-cli-qual", "amu-exported-any-fn-param-generic-miscompile"],
      effect: "the amu worker takes amu-x86-kernel-f64-extern-call, then the miscompile node, then amu-s4 lever 3",
    }),
  ];
}

export function computeGapToc(repoRoot: string): { nodes: GapNode[]; route: GapRoute; trees: TocTrees; decisions: DesignDecision[]; ownerTies: OwnerTieOutcome[] } {
  const nodes = deriveGapNodes(repoRoot);
  const route = computeGapRoute(nodes);
  return { nodes, route, trees: buildTocTrees(nodes, route), decisions: computeDesignDecisionsAsDecided(nodes), ownerTies: computeOwnerTies(nodes) };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const root = join(import.meta.dirname, "..", "..");
  console.log(JSON.stringify(computeGapToc(root), null, 2));
}
