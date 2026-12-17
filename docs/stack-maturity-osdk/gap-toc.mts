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
export const GAP_TOC_AS_OF = "2026-12-18" as const;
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

/** routeGate results observed against GATE_INVENTORY digest 901663b1… (west-manifest e328d57). */
export type GateRoute = "owner-one-step" | "fail-closed-unknown-gate" | "owner-gate-until-wave";

export interface OwnerGate {
  /** GATE_INVENTORY id, or a proposed id that routeGate does not know (fails closed). */
  readonly gateId: string;
  readonly features: GateFeatures;
  readonly route: GateRoute;
  readonly ownerOneStep: string;
  readonly ref: string;
}

const GATE = {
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
    gateId: "amu-adr0400-port-allowlist-amendment",
    features: { physicalPresence: false, legalOrContract: false, realMoney: false, thirdPartyImpact: false },
    route: "fail-closed-unknown-gate",
    ownerOneStep: "Decide whether out-u8 COM1 (0x3f8..) and 0xf4 join the ADR 0400 literal port allowlist (today E7107).",
    ref: "amu ADR 0400 (owner decision JUN-600); classifyGate=a, routeGate=fail-closed-unknown-gate, evaluateAdrTransition=agent-autonomous-execute (KOTOBA-238)",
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
}

/** AIUEOS levers: groups of compat surfaces that land as one change in one repo. */
const OS_LEVERS: readonly OsLeverSpec[] = [
  { id: "os-x86-kernel-codegen", title: "Amu x86_64 kernel codegen surface on the AIUEOS route", surfaces: ["l0-amu-x86-64-kernel-codegen"], lockFiles: [OS_LOCK], state: "open", stateRef: "constraint amu-xg-scalar-and-legacy-provenance; :implemented-partial" },
  { id: "os-aarch64-smp-kernel", title: "AArch64 kernel codegen and SMP / MMIO / sysreg on the Amu route", surfaces: ["l0-amu-aarch64-kernel-codegen", "l0-amu-smp-mmio-sysreg"], lockFiles: [OS_LOCK], state: "open", stateRef: "constraint amu-no-aarch64-kernel-et-rel" },
  { id: "os-uefi-pe32-boot", title: "UEFI PE32+ boot on the Amu route", surfaces: ["l1-uefi-pe32-boot"], lockFiles: [OS_LOCK], state: "open", stateRef: "qemu-only today" },
  { id: "os-cfree-pmm-vmm", title: "C-free PMM / VMM / W^X paging", surfaces: ["l2-pmm-vmm-wx-paging"], lockFiles: [OS_LOCK], state: "open", stateRef: "constraint aiueos-c-tcb-62392-loc" },
  // The handoff's "syscall/VFS/SMP" lever is two nodes: the OaC makes l3-vfs depend on
  // l2-storage-net, which depends on l2-sched, so one node would be a cycle.
  { id: "os-smp-sched-syscall", title: "Preemptive SMP scheduler and the Linux syscall ABI", surfaces: ["l2-preemptive-sched-smp-irq", "l3-linux-syscall-compat"], lockFiles: [OS_LOCK], state: "in-progress", stateRef: "handoff msg_aa1d05ba940d (2026-12-18)", heldBy: OS_LANE, covers: ["syscall/VFS/SMP sched: SMP + syscall"] },
  { id: "os-vfs-proc-sys-dev", title: "/proc /sys /dev VFS (after the block drivers, per the OaC)", surfaces: ["l3-vfs-proc-sys-dev-fs"], lockFiles: [OS_LOCK], state: "in-progress", stateRef: "handoff msg_aa1d05ba940d (2026-12-18)", heldBy: OS_LANE, covers: ["syscall/VFS/SMP sched: VFS"] },
  { id: "os-virtio-e1000e", title: "virtio / e1000e storage, net, GPU and input drivers on KVM (capped at hardwareDrivers 15 by KOTOBA-296)", surfaces: ["l2-storage-net-block-drivers", "l2-gpu-input-audio-drivers"], lockFiles: [OS_LOCK], state: "in-progress", stateRef: "unblocked by kotoba#1437; handoff msg_aa1d05ba940d", heldBy: OS_LANE },
  { id: "os-binder-ashmem", title: "Binder IPC driver and ashmem / dma-buf", surfaces: ["l4-binder-ipc-driver", "l4-ashmem-dmabuf-shared-mem"], lockFiles: [OS_LOCK], state: "in-progress", stateRef: "unblocked by kotoba#1437; handoff msg_aa1d05ba940d", heldBy: OS_LANE },
  { id: "os-avb2-ab-kvm", title: "AVB 2.0 verified boot and A/B OTA recovery on KVM", surfaces: ["l1-avb2-verified-boot", "l1-ab-ota-recovery"], lockFiles: [OS_LOCK], state: "in-progress", stateRef: "unblocked by kotoba#1437; handoff msg_aa1d05ba940d", heldBy: OS_LANE },
  { id: "os-init-netstack", title: "Android init.rc and network stack", surfaces: ["l3-android-init-rc-netstack"], lockFiles: [OS_LOCK], state: "open", stateRef: "" },
  { id: "os-selinux-keymint", title: "SELinux grant bridge and Keystore / KeyMint (software, KVM)", surfaces: ["l4-selinux-grant-bridge", "l4-keystore-keymint-trusty"], lockFiles: [OS_LOCK], state: "open", stateRef: "TEE KeyMint on 7735HS stays with the P5 gate" },
  { id: "os-bionic-linker", title: "Bionic libc ABI, dynamic linker namespaces and user-space dynamic ELF", surfaces: ["l0-amu-dynamic-elf-pic", "l6-bionic-libc-musl-abi", "l6-dynamic-linker-namespace"], lockFiles: [OS_LOCK], state: "open", stateRef: "constraint amu-static-elf-only" },
  { id: "os-treble-hal", title: "Treble / VINTF / AIDL, graphics-composer-audio and connectivity HALs", surfaces: ["l5-treble-vintf-aidl-infra", "l5-graphics-composer-audio-hal", "l5-connectivity-sensors-power-hal"], lockFiles: [OS_LOCK], state: "open", stateRef: "" },
  { id: "os-zygote-art-apk", title: "Zygote fork, ART / DEX runtime and APK verifier", surfaces: ["l6-zygote-app-process-fork", "l7-art-dex-runtime", "l7-apk-verifier-package-installer"], lockFiles: [OS_LOCK], state: "open", stateRef: "roadmap os-o4" },
  { id: "os-webview", title: "WebView engine (the Awai VM runs WebView 149; the policy floor is 157)", surfaces: ["l7-webview-browser-engine"], lockFiles: [OS_LOCK], state: "blocked", stateRef: "WebView 149 < 157; constraint amu-xg-scalar-and-legacy-provenance" },
  { id: "os-ext-native-libs", title: "Third-party native libraries", surfaces: ["l7-external-thirdparty-native-libs"], lockFiles: [OS_LOCK], state: "open", stateRef: "" },
  { id: "os-system-server", title: "SurfaceFlinger / InputFlinger, system_server, LineageOS 24 SDK extensions and system apps", surfaces: ["l8-surfaceflinger-inputflinger", "l8-system-server-ams-wms-pms", "l8-lineageos24-sdk-extensions", "l8-aosp-system-apps-providers"], lockFiles: [OS_LOCK], state: "open", stateRef: "" },
  { id: "os-awai-apps", title: "Awai home / store apps and Manimani Bots on Awai FS", surfaces: ["l9-awai-home-store-apps", "l9-manimani-bots-awai-fs"], lockFiles: [OS_LOCK], state: "open", stateRef: "" },
  { id: "os-cts-vts-full", title: "Gate K: full CTS / VTS differential oracle on the Android VM", surfaces: ["l9-cts-vts-android-vm-oracle"], lockFiles: [OS_LOCK], state: "open", stateRef: "kotoba-lang#987..#989 widened subset; full run open" },
  { id: "os-vendor-bsp-7735hs", title: "Vendor BSP on physical devices (7735HS ACPI, Radeon 680M, real NICs)", surfaces: ["l5-vendor-bsp-qcom-moto"], lockFiles: [OS_LOCK], state: "blocked", stateRef: "KOTOBA-296 physicalScorePct=0", ownerGate: GATE.p5Physical },
];

/** Selfhost constraints with an owning repo become prerequisites on the node that removes them. */
const CONSTRAINT_NODE: Readonly<Record<string, string>> = {
  "l0-amu-aarch64-kernel-codegen": "amu-s2-multi-isa-targets-and-smp-mmio",
  "l0-amu-smp-mmio-sysreg": "amu-s2-multi-isa-targets-and-smp-mmio",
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
  nodes.push(roadmapNode("kotoba", "lang-s1-kotoba-987-surface-stdlib", { repo: LANG, lockFiles: ["lang/surface-status.edn", "lang/q9-migration.edn", "native/native.json"], state: "open", stateRef: "kotoba-lang#986 landed kotoba.lang.stdlib-set; Q9 kotoba.set relations and exported generics open", covers: ["Q9 kotoba.set relations", "exported generics"], prerequisites: ["amu-frontend-heads", "amu-generic-any-result"] }));
  nodes.push(roadmapNode("kotoba", "lang-s2-kotoba-988-resident-lsp-diag", { repo: LANG, lockFiles: ["editors/vscode", "tools/kotoba-lsp"], state: "open", stateRef: "LSP v2.2 VSIX built; hover / catalog open", covers: ["LSP full type hover", "diagnostic catalog"] }, 2 / 3));
  nodes.push({ ...roadmapNode("kotoba", "lang-s2-kotoba-988-resident-lsp-diag", { repo: LANG, lockFiles: ["editors/vscode"], state: "blocked", stateRef: "publisher token not provisioned", covers: ["LSP Marketplace publish"] }, 1 / 3), id: "lang-s2-marketplace-publish", title: "Publish the LSP VSIX to an IDE marketplace", prerequisites: ["lang-s2-kotoba-988-resident-lsp-diag"], ownerGate: GATE.marketplaceCredential });
  nodes.push(roadmapNode("kotoba", "lang-s3-kotoba-989-io-registry-envelopes", { repo: LANG, lockFiles: ["registry", "lang/capabilities"], state: "open", stateRef: "kotoba-lang#978 9351c2bd landed the external DNS/TLS host and federated k-of-n envelopes; the public hosted multi-publisher registry is open", covers: ["external DNS/TLS Capability (host landed in #978)", "multi-publisher signed registry"] }));
  nodes.push({ id: "kotoba-d6-slo-kit", stack: "kotoba", title: "D6 study kit and SLO telemetry kit (tools/kotoba-d6-slo-kit.mts; counts nothing until humans run it)", deltas: {}, bp: 0, effort: 4, repo: LANG, lockFiles: ["docs/user-validation.edn"], prerequisites: [], state: "done", stateRef: "kotoba-lang#978 9351c2bd", covers: ["D6/SLO kit"], source: "item 1172 done-means" });
  const d6 = roadmapNode("kotoba", "lang-s4-d6-external-human-study", { repo: LANG, lockFiles: ["docs/user-validation.edn"], state: "blocked", stateRef: "D6 stays uncounted", covers: ["D6 external humans"], ownerGate: GATE.externalHumans });
  nodes.push({ ...d6, prerequisites: [...d6.prerequisites, "kotoba-d6-slo-kit"] });
  nodes.push(roadmapNode("kotoba", "lang-s5-external-ecosystem-slo", { repo: LANG, lockFiles: ["registry"], state: "blocked", stateRef: "90-day SLO stays uncounted", covers: ["90-day SLO"], ownerGate: GATE.externalHumans }));

  // Amu (compiler).
  nodes.push({ id: "amu-frontend-heads", stack: "amu", title: "The two remaining Amu frontend heads (KOTOBA-987, :implemented-partial at the pinned amu)", deltas: {}, bp: 0, effort: 6, repo: AMU, lockFiles: ["seed/checker"], prerequisites: [], state: "open", stateRef: "lang/surface-status.edn :implemented-partial", covers: ["2 Amu frontend heads"], source: "item 1172 done-means; lang/surface-status.edn" });
  nodes.push({ id: "amu-generic-any-result", stack: "amu", title: "Self-recursive generic :any result settling and checking of uncalled generics", deltas: {}, bp: 0, effort: 5, repo: AMU, lockFiles: ["seed/checker"], prerequisites: [], state: "open", stateRef: "amu#1951 settles non-recursive :any results only", covers: ["amu self-recursive generic :any result", "uncalled-generic checking"], source: "kotoba-lang#986 stdlib-set header" });
  nodes.push({ id: "amu-x86-system-insns", stack: "amu", title: "Amu x86_64 system instructions for the kernel entry: lidt, .code32 and CR0 / CR3 writes", deltas: {}, bp: 0, effort: 8, repo: AMU, lockFiles: ["seed/x86_64"], prerequisites: [], state: "open", stateRef: "handoff msg_aa1d05ba940d", covers: ["assembly-free entry: amu support"], source: "coordinator handoff 2026-12-18" });
  nodes.push({ id: "amu-adr0400-port-allowlist", stack: "amu", title: "Add out-u8 COM1 (0x3f8..) and 0xf4 to the ADR 0400 literal port allowlist (saves about 25 asm lines)", deltas: {}, bp: 0, effort: 2, repo: AMU, lockFiles: ["docs/adr/0400-literal-output-ports-for-the-aiueos-object-route.md"], prerequisites: [], state: "blocked", stateRef: "E7107 today", covers: ["assembly-free entry: port allowlist decision"], source: "coordinator handoff 2026-12-18", ownerGate: GATE.portAllowlist });
  nodes.push(roadmapNode("amu", "amu-s1-f1f2f3-and-lean4-verify", { repo: AMU, lockFiles: ["proofs/lean", "seed/bootstrap"], state: "open", stateRef: "per-host fixed points at amu#1939", covers: ["F1=F2=F3", "Lean4 10pkg"] }));
  nodes.push(roadmapNode("amu", "amu-s2-multi-isa-targets-and-smp-mmio", { repo: AMU, lockFiles: ["seed/emit"], state: "open", stateRef: "in-seed emitters at amu#1939", covers: ["seed PE32+"] }));
  nodes.push(roadmapNode("amu", "amu-s3-dynamic-elf64-pic-plt-got", { repo: AMU, lockFiles: ["seed/emit"], state: "open", stateRef: "in-seed ET_DYN at amu#1939", covers: ["seed ET_DYN"] }));
  // Owner decision 2026-12-18 (DECISIONS[1]): the static SIR capacity raise is approved
  // and same-kind raises are agent-decided under the safety bar, so this node has no gate.
  nodes.push({ id: "amu-sir-capacity-655360", stack: "amu", title: "Raise the amu static SIR capacity 589824 -> 655360 (seed/MEMORY-MAP override; MM-WORDS 32768000 < 2^25)", deltas: {}, bp: 0, effort: 1, repo: AMU, lockFiles: ["seed/MEMORY-MAP", "seed/00-ns-static.kotoba"], prerequisites: [], state: "in-progress", stateRef: "amu#1953 (open); E3001 SIR table full without it", heldBy: "dispatch:ctx_f154b66e1ebb", covers: ["static SIR capacity"], source: "amu#1953; owner decision 2026-12-18" });
  const s4 = roadmapNode("amu", "amu-s4-opt-regalloc-release-cli-qual", { repo: AMU, lockFiles: ["seed/opt", "bench/embench"], state: "in-progress", stateRef: "round 2 amu#1953 open: 1.725878x / 1.753916x (19) and 1.587083x / 1.589406x (14) paired vs <= 1.20x, not reached", heldBy: "dispatch:ctx_f154b66e1ebb", covers: ["x86_64 Embench <=1.20x"] });
  nodes.push({ ...s4, prerequisites: [...s4.prerequisites, "amu-sir-capacity-655360"] });
  nodes.push(roadmapNode("amu", "amu-s5-dwarf-defcid-cache-ksl2", { repo: AMU, lockFiles: ["cli/dwarf", "cli/cache"], state: "open", stateRef: "--dwarf / --cache-dir at amu#1939", covers: ["seed DWARF", "DefCID cache"] }));
  nodes.push(roadmapNode("amu", "amu-s6-7735hs-physical-boot-signoff", { repo: AMU, lockFiles: [], state: "blocked", stateRef: "KOTOBA-296", covers: ["hardwareValidationSignoff"], ownerGate: GATE.p5Physical }));
  nodes.push(roadmapNode("amu", "amu-s7-external-compiler-slo", { repo: AMU, lockFiles: [], state: "blocked", stateRef: "90-day SLO stays uncounted", covers: ["releaseEcosystemSlo"], ownerGate: GATE.externalHumans }));

  // AIUEOS (os). The O1 C part is done (kotoba#1437); it carries no points here
  // because maturity-data.mts has not been recomputed for it.
  nodes.push({ id: "os-cfree-o1-c-path", stack: "aiueos", title: "C-free O1 path: m3_harness.c (187 lines) replaced by Amu-compiled Kotoba", deltas: {}, bp: 0, effort: 16, repo: KOTOBA, lockFiles: [OS_LOCK], prerequisites: [], state: "done", stateRef: "kotoba#1437 merged f786d5c7", covers: ["C-free kernel: C part"], source: "kotoba#1437" });
  nodes.push({ id: "os-cometq-7735hs-inventory", stack: "aiueos", title: "Comet Q 7735HS non-destructive inventory (serial, ABI, image hash); uncounted", deltas: {}, bp: 0, effort: 3, repo: KOTOBA, lockFiles: ["docs/7735hs-inventory"], prerequisites: [], state: "open", stateRef: "owner-gates rule 16 inventory", covers: ["Comet Q 7735HS non-destructive inventory"], source: "item 1172 done-means" });

  // The assembly-free entry has no compat surface of its own, so the rubric gives it no
  // separate points; it is tracked because m3_entry.S grew past its ceiling.
  nodes.push({ id: "os-asm-free-entry", stack: "aiueos", title: "Assembly-free O1 entry: replace m3_entry.S (277 lines after kotoba#1437, ceiling 220) with Amu-emitted entry code", deltas: {}, bp: 0, effort: 8, repo: KOTOBA, lockFiles: [OS_LOCK, "lib/kotoba.aiueos/os/aiueos/m3-zygote-art-kernel-link/m3_entry.S"], prerequisites: ["amu-adr0400-port-allowlist", "amu-x86-system-insns", "os-cfree-o1-c-path"], state: "open", stateRef: "kotoba#1437 f786d5c7 (C 187 -> 0, asm 202 -> 277)", covers: ["C-free kernel: asm part"], source: "coordinator handoff 2026-12-18; kotoba#1437 diff" });
  const surfaceLever = new Map<string, string>();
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
      d[x.dimension] = (d[x.dimension] ?? 0) + x.delta;
      bp += x.remainingBp;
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
    if (n.ownerGate && classifyGate(n.ownerGate.features) === "a" && n.ownerGate.route !== "fail-closed-unknown-gate" && n.ownerGate.route !== "owner-gate-until-wave") {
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
export function applyNodes(stack: StackId, applied: readonly GapNode[]): Record<string, number> {
  const cur = currentScores(stack);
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
 * Local shape. west-manifest has no DesignDecision object type on main yet (checked at
 * e328d57, no open PR); a worker is adding it in parallel. Field names follow the
 * expected shape (id, options, criteria, decidedOption, source) so a later projection
 * is a rename at most.
 */
export interface DecisionOptionScore {
  readonly optionId: string;
  readonly label: string;
  /** Agent-countable Eng / Full points the option adds over the baseline option, summed over stacks. */
  readonly engPoints: number;
  readonly fullPoints: number;
  /** Agent effort the option adds (gap-model units). */
  readonly cost: number;
  /** Risk in [0, 1] with its evidence. */
  readonly risk: number;
  readonly riskRef: string;
  /** Owner-gate class the option needs, or null when the agent can decide it. */
  readonly ownerGateClass: GateClass | null;
  /** Points the option would count that only owner gates or unreachable work can supply. */
  readonly uncountedPoints: number;
  readonly score: number;
}

export interface DesignDecision {
  readonly id: string;
  readonly title: string;
  readonly criteria: readonly { id: string; weight: number; description: string }[];
  readonly options: readonly DecisionOptionScore[];
  readonly computedBest: string;
  readonly decidedOption: string;
  readonly source: "owner 2026-12-18";
  readonly linkedNodes: readonly string[];
  readonly effect: string;
  readonly shape: "local (west-manifest DesignDecision not merged)";
}

export const DECISION_CRITERIA = [
  { id: "eng-points", weight: 1, description: "agent-countable Eng points added" },
  { id: "full-points", weight: 1, description: "agent-countable Full points added" },
  { id: "cost", weight: -0.05, description: "agent effort added" },
  { id: "risk", weight: -10, description: "risk in [0, 1]" },
  { id: "uncounted", weight: -1, description: "points the option counts that need an owner gate or are unreachable (never counted)" },
] as const;

function scoreOption(o: Omit<DecisionOptionScore, "score">): DecisionOptionScore {
  const score = o.engPoints + o.fullPoints - 0.05 * o.cost - 10 * o.risk - o.uncountedPoints;
  return { ...o, engPoints: round2(o.engPoints), fullPoints: round2(o.fullPoints), uncountedPoints: round2(o.uncountedPoints), score: round2(score) };
}

function ceilingSum(r: GapRoute): { eng: number; full: number } {
  return { eng: STACKS.reduce((a, s) => a + r.ceiling[s].eng, 0), full: STACKS.reduce((a, s) => a + r.ceiling[s].full, 0) };
}

function decide(d: Omit<DesignDecision, "computedBest" | "source" | "criteria" | "shape">): DesignDecision {
  const best = [...d.options].sort((a, b) => b.score - a.score || a.optionId.localeCompare(b.optionId))[0]!;
  return { ...d, criteria: DECISION_CRITERIA, computedBest: best.optionId, source: "owner 2026-12-18", shape: "local (west-manifest DesignDecision not merged)" };
}

/** Wave 7 target: the agent ceiling per stack, recomputed (owner 2026-12-18). */
export function wave7Target(r: GapRoute): Record<StackId, number> {
  return Object.fromEntries(STACKS.map((s) => [s, r.ceiling[s].eng])) as Record<StackId, number>;
}

const OPEN_GATE: OwnerGate = {
  gateId: "amu-static-sir-capacity-raise",
  features: { physicalPresence: false, legalOrContract: false, realMoney: false, thirdPartyImpact: false },
  route: "fail-closed-unknown-gate",
  ownerOneStep: "Approve the static SIR capacity raise.",
  ref: "counterfactual: the raise left undecided",
};

export function computeDesignDecisions(nodes: readonly GapNode[]): DesignDecision[] {
  const base = computeGapRoute(nodes);
  const baseSum = ceilingSum(base);

  // 1. Wave 7 target.
  const targets: [string, string, Record<StackId, number>][] = [
    ["flat-98", "A flat 98 Eng on every stack", { kotoba: GOAL_SCORE, amu: GOAL_SCORE, aiueos: GOAL_SCORE }],
    ["agent-ceiling", "The agent ceiling per stack, recomputed by gap-toc.mts", wave7Target(base)],
    ["with-owner-ceiling", "The ceiling with every owner gate applied", Object.fromEntries(STACKS.map((s) => [s, base.withOwnerGates[s].eng])) as Record<StackId, number>],
  ];
  const d1 = decide({
    id: "decision:wave7-target",
    title: "Wave 7 maturity target",
    options: targets.map(([optionId, label, t]) => scoreOption({
      optionId, label, engPoints: 0, fullPoints: 0, cost: 0, risk: 0, riskRef: "target choice changes no work",
      ownerGateClass: optionId === "with-owner-ceiling" ? "b" : null,
      uncountedPoints: STACKS.reduce((a, s) => a + Math.max(0, t[s] - base.ceiling[s].eng), 0),
    })),
    decidedOption: "agent-ceiling",
    linkedNodes: base.ownerGated.map((g) => g.nodeId),
    effect: "target = recomputed agent ceiling; 7735HS P5 / KOTOBA-296, D6 and the 90-day SLO are tracked separately and never counted",
  });

  // 2. amu static SIR capacity.
  const keep = computeGapRoute(nodes.map((n) => (n.id === "amu-sir-capacity-655360" ? { ...n, ownerGate: OPEN_GATE } : n)));
  const keepSum = ceilingSum(keep);
  const d2 = decide({
    id: "decision:amu-sir-capacity-655360",
    title: "amu static SIR capacity 589824 -> 655360",
    options: [
      scoreOption({ optionId: "raise-655360", label: "Raise to 655360 via seed/MEMORY-MAP; same-kind raises agent-decided under the safety bar", engPoints: baseSum.eng - keepSum.eng, fullPoints: baseSum.full - keepSum.full, cost: 1, risk: 0.05, riskRef: "amu#1953: MM-WORDS 32768000 < 2^25, heap/fuel/24 fixtures unchanged, PASS_NATIVE_TABLE_HEADROOM; prior raise 491520 -> 589824", ownerGateClass: null, uncountedPoints: 0 }),
      scoreOption({ optionId: "keep-589824", label: "Keep 589824 (unity checks hit E3001 SIR table full)", engPoints: 0, fullPoints: 0, cost: 0, risk: 0, riskRef: "no change", ownerGateClass: null, uncountedPoints: 0 }),
    ],
    decidedOption: "raise-655360",
    linkedNodes: ["amu-sir-capacity-655360", "amu-s4-opt-regalloc-release-cli-qual"],
    effect: "amu-sir-capacity-655360 has no owner gate; amu-s4 (Embench) stays on the agent route",
  });

  // 3. ADR 0400 port allowlist.
  const amended = computeGapRoute(nodes.map((n) => (n.id === "amu-adr0400-port-allowlist" ? (({ ownerGate: _g, ...rest }) => ({ ...rest, state: "open" as const }))(n) : n)));
  const amSum = ceilingSum(amended);
  const d3 = decide({
    id: "decision:adr0400-port-allowlist",
    title: "ADR 0400 literal port allowlist: add COM1 and 0xf4",
    options: [
      scoreOption({ optionId: "no-change", label: "No change for now; os-asm-free-entry stays off the agent route", engPoints: 0, fullPoints: 0, cost: 0, risk: 0, riskRef: "no change", ownerGateClass: null, uncountedPoints: 0 }),
      scoreOption({ optionId: "amend-allowlist", label: "Amend ADR 0400 with out-u8 COM1 and 0xf4", engPoints: amSum.eng - baseSum.eng, fullPoints: amSum.full - baseSum.full, cost: 2, risk: 0.1, riskRef: "widens the object-route port-write surface ADR 0400 bounded (JUN-600)", ownerGateClass: "a", uncountedPoints: 0 }),
    ],
    decidedOption: "no-change",
    linkedNodes: ["amu-adr0400-port-allowlist", "os-asm-free-entry"],
    effect: "amu-adr0400-port-allowlist stays owner-gated; os-asm-free-entry stays off the agent route",
  });

  return [d1, d2, d3];
}

export function computeGapToc(repoRoot: string): { nodes: GapNode[]; route: GapRoute; trees: TocTrees; decisions: DesignDecision[] } {
  const nodes = deriveGapNodes(repoRoot);
  const route = computeGapRoute(nodes);
  return { nodes, route, trees: buildTocTrees(nodes, route), decisions: computeDesignDecisions(nodes) };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const root = join(import.meta.dirname, "..", "..");
  console.log(JSON.stringify(computeGapToc(root), null, 2));
}
