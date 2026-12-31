// Network Maturity OSDK module (proposal-only, codex:KOTOBA-1045).
//
// This module closes the measurement gap found in the 2026-12-22 maturity
// audit: docs/stack-maturity-osdk tracks Kotoba / Amu / AIUEOS deterministically
// but had no Network maturity dimensions for inga / engi / grant / dango /
// kotobaProtocol / murakumo / kusanagi / torihiki / kotobase.
//
// It is proposal-only (proposalOnly: true, dataIsNotAuthority: true). It does
// not modify canonical Kotoba / Amu / AIUEOS weights, scores, the compute.mts
// formula, or maturity-data.mts (JUN-1841: the deciding agent never alters
// canonical reward weights). Scores are strictly conservative and
// receipt-grounded; advancement beyond a receipt is never inferred.
//
// Runnable directly under Node 22/26 native TypeScript stripping:
//   node docs/stack-maturity-osdk/network-maturity.mts
//   node docs/stack-maturity-osdk/network-maturity.mts --json
//   node --test docs/stack-maturity-osdk/network-maturity.test.mts

import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

export const NETWORK_MATURITY_SCHEMA = "kotoba.network-maturity-osdk/proposal-v1" as const;
export const NETWORK_MATURITY_AS_OF = "2026-12-22T06:33:51.776Z" as const;
export const NETWORK_MATURITY_SCOPE = "codex:KOTOBA-1045" as const;
export const NETWORK_PROPOSAL_ONLY = true as const;
export const NETWORK_DATA_IS_NOT_AUTHORITY = true as const;

/** Default maximum receipt age. A receipt older than this fails closed. */
export const NETWORK_MAX_RECEIPT_AGE_MS = 30 * 24 * 60 * 60 * 1000;

/**
 * Conservative ceiling for a hypothesis-bounded dimension. A hypothesis is a
 * merged code surface whose live / multi-operator claim has no receipt yet,
 * so it can never be scored as production-proven.
 */
export const NETWORK_HYPOTHESIS_SCORE_CAP = 40;

export type NetworkDimensionId =
  | "murakumo-fleet-live"
  | "murakumo-model-readiness"
  | "kusanagi-single-node-engine"
  | "inga-consensus-core"
  | "engi-gossip-warrants"
  | "grant-dango-delegation"
  | "torihiki-exchange-state"
  | "kotobase-control-plane"
  | "independent-multi-operator"
  | "network-physical-and-slo";

export const NETWORK_DIMENSION_IDS: readonly NetworkDimensionId[] = [
  "murakumo-fleet-live",
  "murakumo-model-readiness",
  "kusanagi-single-node-engine",
  "inga-consensus-core",
  "engi-gossip-warrants",
  "grant-dango-delegation",
  "torihiki-exchange-state",
  "kotobase-control-plane",
  "independent-multi-operator",
  "network-physical-and-slo",
];

/**
 * observed: a live probe or a merged receipt states the claim as-is.
 * hypothesis: the code surface is merged, but the live / multi-operator
 *   production claim is a hypothesis with no receipt yet (capped).
 * requiresOwner: only an owner / external-human / physical receipt can move
 *   it, and the score stays 0 until then.
 */
export type NetworkEvidenceKind = "observed" | "hypothesis" | "requiresOwner";

export interface NetworkReceipt {
  readonly ref: string;
  readonly observedAt: string;
  readonly source: string;
}

export interface NetworkMaturityDimension {
  readonly dimensionId: NetworkDimensionId;
  readonly displayName: string;
  readonly score: number;
  readonly evidenceKind: NetworkEvidenceKind;
  readonly requiresOwner: boolean;
  readonly receipt: NetworkReceipt;
  readonly canonicalLocation: string;
  readonly boundaryNote: string;
}

export interface NetworkComponentLocation {
  readonly componentId: string;
  readonly repo: string;
  readonly path: string;
  readonly note: string;
}

/**
 * Canonical component locations. ingaCore, engi, grant, dango and
 * kotobaProtocol live under kotoba-lang/kotoba lib/kotoba.*. They are not
 * retired or empty independent repositories.
 */
export const NETWORK_COMPONENT_LOCATIONS: readonly NetworkComponentLocation[] = [
  { componentId: "ingaCore", repo: "kotoba-lang/kotoba", path: "lib/kotoba.ingaCore", note: "Canonical consensus core under kotoba lib/kotoba.*; not a retired independent repo. kotoba#1445 also touches lib/kotoba.en finality." },
  { componentId: "engi", repo: "kotoba-lang/kotoba", path: "lib/kotoba.engi", note: "Signed warrant publish/gossip (kotoba#1446) under kotoba lib/kotoba.engi." },
  { componentId: "grant", repo: "kotoba-lang/kotoba", path: "lib/kotoba.grant", note: "Canonical launch-delegation grant kind under kotoba lib/kotoba.grant." },
  { componentId: "dango", repo: "kotoba-lang/kotoba", path: "lib/kotoba.dango", note: "Launch-delegation profile and durable revocation log (kotoba#1443) under kotoba lib/kotoba.dango." },
  { componentId: "kotobaProtocol", repo: "kotoba-lang/kotoba", path: "lib/kotoba.kotobaProtocol", note: "Kotoba protocol definitions under kotoba lib/kotoba.kotobaProtocol." },
  { componentId: "kusanagi", repo: "kotoba-lang/kusanagi", path: "", note: "Inference engine alone, split out of Murakumo on 2026-12-16; main 9b9b91d1c8bf (2026-12-18)." },
  { componentId: "murakumo", repo: "kotoba-lang/murakumo", path: "", note: "Network layer of the 2026-12-16 three-way split; main 2f43d3217cba (kotoba-lang/murakumo#725 ws 8.21.0->8.23.1, 2026-12-22)." },
  { componentId: "cloud-murakumo", repo: "network-awai/cloud-murakumo", path: "", note: "api.murakumo.cloud / x402 D1 deployment surface; main bfa99529defe (network-awai/cloud-murakumo#414, 2026-12-22), production deploy rollback 49ed2789-7aee-4407-8312-06ecbcbcb540." },
  { componentId: "cloud-murakumo-api", repo: "network-awai/cloud-murakumo-api", path: "", note: "Cloudflare Worker (cljs) API for the kotoba WASM lattice fleet, backed by kotobase.net; main e1aeab869d28 (2026-12-18)." },
  { componentId: "app-murakumo", repo: "network-awai/app-murakumo", path: "", note: "Murakumo application surface in the canonical repo list." },
  { componentId: "yamata", repo: "network-awai/app-itonami-yamata", path: "", note: "Fleet router of the 2026-12-16 split; main 99fb809495ad (2026-12-16)." },
  { componentId: "torihiki", repo: "kotoba-lang/torihiki", path: "", note: "Exchange state machine; main 15def5216747 (torihiki#121, 2026-12-22); node guard in cloud-itonami/app-itonami-torihiki-node#58; read-only verification of cloud-itonami/app-itonami-torihiki-node#63 (42e6f020): 5/5 git pins resolve, test:deploy 6/6, osdk check PASS, npm test blocked by missing bb on gad + nbb_deps.js." },
  { componentId: "kotobase-control-plane", repo: "network-awai/kotobase-control-plane", path: "", note: "Single Cloudflare Worker control plane; main 600d49b52c07 (2026-12-21)." },
];

export type NetworkValidationErrorCode =
  | "NETWORK_DIMENSION_MISSING"
  | "NETWORK_DIMENSION_UNKNOWN"
  | "NETWORK_DIMENSION_DUPLICATE"
  | "NETWORK_SCORE_OUT_OF_RANGE"
  | "NETWORK_RECEIPT_MISSING"
  | "NETWORK_RECEIPT_STALE"
  | "NETWORK_RECEIPT_FUTURE"
  | "NETWORK_REQUIRES_OWNER_VIOLATION"
  | "NETWORK_HYPOTHESIS_INFLATION"
  | "NETWORK_PROPOSAL_BOUNDARY_VIOLATION";

export class NetworkMaturityValidationError extends Error {
  readonly code: NetworkValidationErrorCode;
  constructor(code: NetworkValidationErrorCode, message: string) {
    super(`[${code}] ${message}`);
    this.name = "NetworkMaturityValidationError";
    this.code = code;
  }
}

function receipt(ref: string, observedAt: string, source: string): NetworkReceipt {
  return { ref, observedAt, source };
}

/**
 * Canonical proposal-only dimensions, as of the 2026-12-22 audit receipt.
 * Scores are deliberately conservative: a live health probe and merged code
 * surfaces are counted once, live multi-operator / physical / SLO claims are
 * not counted at all.
 */
export const NETWORK_DIMENSIONS: readonly NetworkMaturityDimension[] = [
  {
    dimensionId: "murakumo-fleet-live",
    displayName: "Murakumo fleet live",
    score: 55,
    evidenceKind: "observed",
    requiresOwner: false,
    receipt: receipt(
      "api.murakumo.cloud/health 200; GET /ready 200 requested-model=qwen4-35b-a3b configured=8 available=8 gateways-ready=1 checked 2026-12-22T06:33:51.776Z; GET /v1/models 200 in 5.06s (was ~10.1s) after network-awai/cloud-murakumo#414 bfa99529",
      "2026-12-22T06:33:51.776Z",
      "https://api.murakumo.cloud/health and https://api.murakumo.cloud/ready (live probe 2026-12-22)",
    ),
    canonicalLocation: "kotoba-lang/murakumo; network-awai/cloud-murakumo",
    boundaryNote: "Observed health, default-model readiness and /v1/models latency only. Fleet liveness does not prove an independent multi-operator fleet or a physical/SLO claim (see owner-gated dimensions).",
  },
  {
    dimensionId: "murakumo-model-readiness",
    displayName: "Murakumo model readiness",
    score: 50,
    evidenceKind: "observed",
    requiresOwner: false,
    receipt: receipt(
      "network-awai/cloud-murakumo#413 9396448bf9e9 default /ready -> qwen4-35b-a3b; live GET /ready 200 requested-model=qwen4-35b-a3b configured=8 available=8 checked 2026-12-22T06:33:51.776Z; GET /ready?model=mishima 503 fail-closed retained",
      "2026-12-22T06:33:51.776Z",
      "https://api.murakumo.cloud/ready (live probe 2026-12-22)",
    ),
    canonicalLocation: "kotoba-lang/murakumo; kotoba-lang/kusanagi",
    boundaryNote: "Default readiness is observed ready after #413. An explicit ?model=mishima request still fails closed with 503, so non-default model readiness is not scored as ready.",
  },
  {
    dimensionId: "kusanagi-single-node-engine",
    displayName: "Kusanagi single-node engine",
    score: 38,
    evidenceKind: "observed",
    requiresOwner: false,
    receipt: receipt(
      "kotoba-lang/kusanagi main 9b9b91d1c8bf 2026-12-18T12:41:10Z; inference engine split out of Murakumo 2026-12-16",
      "2026-12-18T12:41:10Z",
      "kotoba-lang/kusanagi main",
    ),
    canonicalLocation: "kotoba-lang/kusanagi",
    boundaryNote: "Selfhost single-machine engine (loopback / Vulkan / Wasm scope). Single-node operation is observed; fleet production is not claimed.",
  },
  {
    dimensionId: "inga-consensus-core",
    displayName: "Inga consensus core",
    score: 28,
    evidenceKind: "hypothesis",
    requiresOwner: false,
    receipt: receipt(
      "kotoba#1445 merged f44999878642b908248661097e03e93461f78de5 2026-12-21T08:48:12Z; pure 2f+1 quorum decision surface",
      "2026-12-21T08:48:12Z",
      "kotoba-lang/kotoba#1445; lib/kotoba.ingaCore",
    ),
    canonicalLocation: "kotoba-lang/kotoba lib/kotoba.ingaCore",
    boundaryNote: "Merged decision surface is observed. A live multi-operator quorum receipt does not exist yet, so production consensus stays a hypothesis and is capped.",
  },
  {
    dimensionId: "engi-gossip-warrants",
    displayName: "Engi gossip warrants",
    score: 28,
    evidenceKind: "hypothesis",
    requiresOwner: false,
    receipt: receipt(
      "kotoba#1446 merged 79213f562a3e708264bee8cab6e7fc44663a42b0 2026-12-21T03:36:25Z; signed warrant publish and gossip",
      "2026-12-21T03:36:25Z",
      "kotoba-lang/kotoba#1446; lib/kotoba.engi",
    ),
    canonicalLocation: "kotoba-lang/kotoba lib/kotoba.engi",
    boundaryNote: "Signed publish/gossip code is merged. AWAI-4496 cljs path is pending and there is no public multi-operator proof, so live gossip production stays a hypothesis and is capped.",
  },
  {
    dimensionId: "grant-dango-delegation",
    displayName: "Grant / dango delegation",
    score: 30,
    evidenceKind: "hypothesis",
    requiresOwner: false,
    receipt: receipt(
      "kotoba#1443 merged 198d5829a20e0bc9003bec305fd28cc2146f36a6 2026-12-19T06:27:45Z; launch-delegation profile and durable revocation log",
      "2026-12-19T06:27:45Z",
      "kotoba-lang/kotoba#1443; lib/kotoba.dango; lib/kotoba.grant",
    ),
    canonicalLocation: "kotoba-lang/kotoba lib/kotoba.dango; lib/kotoba.grant",
    boundaryNote: "Launch-delegation and revocation log code is merged at single-host scope. Cross-host delegation production is a hypothesis and is capped.",
  },
  {
    dimensionId: "torihiki-exchange-state",
    displayName: "Torihiki exchange state",
    score: 28,
    evidenceKind: "hypothesis",
    requiresOwner: false,
    receipt: receipt(
      "kotoba-lang/torihiki#121 merged 15def5216747e0e7e5c334e2b41c7a6f3790a106 2026-12-22T06:31:04Z; ctr-x402-v1 escrow 13 kinds wired into validate/store-tx-shape, apply-tx*, canonical-bytes section 10 and snapshot round-trip (JVM/nbb 719 tests / 5810 assertions PASS); cloud-itonami/app-itonami-torihiki-node#58 fa85151c SEED_PATH 0600/64hex single-seed guard, operators-independent=false retained",
      "2026-12-22T06:31:04Z",
      "kotoba-lang/torihiki#121; cloud-itonami/app-itonami-torihiki-node#58",
    ),
    canonicalLocation: "kotoba-lang/torihiki; cloud-itonami/app-itonami-torihiki-node",
    boundaryNote: "Agent-resolvable escrow wiring is observed. Real external operators, production genesis signing, production W*_KEY removal and payout bridge / real money remain requiresOwner: true, so decentralized production exchange stays a hypothesis and is capped; decentralization is not claimed. Read-only verification of cloud-itonami/app-itonami-torihiki-node (42e6f020, PR #63): 5/5 git pins resolve, test:deploy 6/6, osdk check PASS; npm test blocked by missing bb on gad + nbb_deps.js (uncounted).",
  },
  {
    dimensionId: "kotobase-control-plane",
    displayName: "Kotobase control plane",
    score: 22,
    evidenceKind: "hypothesis",
    requiresOwner: false,
    receipt: receipt(
      "network-awai/kotobase-control-plane main 600d49b52c07 2026-12-21T11:37:47Z; single Cloudflare Worker",
      "2026-12-21T11:37:47Z",
      "network-awai/kotobase-control-plane main",
    ),
    canonicalLocation: "network-awai/kotobase-control-plane",
    boundaryNote: "Single-worker control plane is observed. P2P production control plane is a hypothesis and is capped.",
  },
  {
    dimensionId: "independent-multi-operator",
    displayName: "Independent multi-operator",
    score: 0,
    evidenceKind: "requiresOwner",
    requiresOwner: true,
    receipt: receipt(
      "zero independent-operator BFT receipt as of the 2026-12-22 audit; independent operators are an owner/external gate",
      "2026-12-22T06:33:51.776Z",
      "2026-12-22 maturity audit (this module)",
    ),
    canonicalLocation: "kotoba-lang/kotoba lib/kotoba.ingaCore (target surface)",
    boundaryNote: "requiresOwner: true. No independent-operator BFT receipt exists, so the score stays 0 and any positive score fails closed.",
  },
  {
    dimensionId: "network-physical-and-slo",
    displayName: "Network physical and SLO",
    score: 0,
    evidenceKind: "requiresOwner",
    requiresOwner: true,
    receipt: receipt(
      "KOTOBA-296 physical score 0; D6 unmet; 90-day external SLO unsealed as of the 2026-12-22 audit",
      "2026-12-22T06:33:51.776Z",
      "KOTOBA-296; 2026-12-22 maturity audit (this module)",
    ),
    canonicalLocation: "network-wide (physical fleet and external SLO)",
    boundaryNote: "requiresOwner: true. Physical fleet, D6 external users and the 90-day SLO are unsealed, so the score stays 0 and any positive score fails closed.",
  },
];

export interface NetworkMaturityReport {
  readonly schemaVersion: typeof NETWORK_MATURITY_SCHEMA;
  readonly scope: typeof NETWORK_MATURITY_SCOPE;
  readonly asOf: string;
  readonly proposalOnly: true;
  readonly dataIsNotAuthority: true;
  readonly grantsAuthority: false;
  readonly dimensions: readonly NetworkMaturityDimension[];
  /** Arithmetic mean across all 10 dimensions. Proposal-only diagnostic. */
  readonly arithmeticMean: number;
  /** Strict geometric mean. Exactly 0 when any dimension is 0. */
  readonly geometricMeanStrict: number;
  /** Diagnostic geometric mean with 0 floored to 1 inside the log-sum. */
  readonly geometricMeanFloored: number;
  readonly ownerGateCount: number;
  readonly ownerGatedDimensionIds: readonly string[];
  readonly zeroDimensions: readonly string[];
  /** Empty on success: a stale receipt fails closed instead of being scored. */
  readonly staleReceipts: readonly string[];
  readonly maxReceiptAgeMs: number;
}

export interface NetworkValidationOptions {
  readonly asOf?: string;
  readonly maxReceiptAgeMs?: number;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function parseTimeMs(value: string, label: string): number {
  const ms = Date.parse(value);
  if (!Number.isFinite(ms)) {
    throw new NetworkMaturityValidationError(
      "NETWORK_RECEIPT_MISSING",
      `${label} is not a parseable ISO timestamp: ${value}`,
    );
  }
  return ms;
}

export function validateNetworkDimensions(
  dimensions: readonly NetworkMaturityDimension[],
  options: NetworkValidationOptions = {},
): { asOfMs: number; maxReceiptAgeMs: number } {
  const asOf = options.asOf ?? NETWORK_MATURITY_AS_OF;
  const maxReceiptAgeMs = options.maxReceiptAgeMs ?? NETWORK_MAX_RECEIPT_AGE_MS;
  const asOfMs = parseTimeMs(asOf, "asOf");
  if (!Number.isFinite(maxReceiptAgeMs) || maxReceiptAgeMs < 0) {
    throw new NetworkMaturityValidationError(
      "NETWORK_RECEIPT_STALE",
      `maxReceiptAgeMs must be finite and >= 0, got ${String(maxReceiptAgeMs)}`,
    );
  }

  const expected = new Set<string>(NETWORK_DIMENSION_IDS);
  const seen = new Set<string>();
  for (const dim of dimensions) {
    if (!expected.has(dim.dimensionId)) {
      throw new NetworkMaturityValidationError(
        "NETWORK_DIMENSION_UNKNOWN",
        `Unknown network dimension "${dim.dimensionId}"`,
      );
    }
    if (seen.has(dim.dimensionId)) {
      throw new NetworkMaturityValidationError(
        "NETWORK_DIMENSION_DUPLICATE",
        `Duplicate network dimension "${dim.dimensionId}"`,
      );
    }
    seen.add(dim.dimensionId);
  }
  for (const id of NETWORK_DIMENSION_IDS) {
    if (!seen.has(id)) {
      throw new NetworkMaturityValidationError(
        "NETWORK_DIMENSION_MISSING",
        `Missing network dimension "${id}"`,
      );
    }
  }

  for (const dim of dimensions) {
    if (typeof dim.score !== "number" || !Number.isFinite(dim.score) || dim.score < 0 || dim.score > 100) {
      throw new NetworkMaturityValidationError(
        "NETWORK_SCORE_OUT_OF_RANGE",
        `Dimension "${dim.dimensionId}" score ${String(dim.score)} outside [0, 100]`,
      );
    }
    if (!dim.receipt || typeof dim.receipt.ref !== "string" || dim.receipt.ref.trim() === "" || typeof dim.receipt.observedAt !== "string" || dim.receipt.observedAt.trim() === "") {
      throw new NetworkMaturityValidationError(
        "NETWORK_RECEIPT_MISSING",
        `Dimension "${dim.dimensionId}" has no receipt (ref and observedAt are required)`,
      );
    }
    const observedMs = parseTimeMs(dim.receipt.observedAt, `receipt for "${dim.dimensionId}"`);
    const ageMs = asOfMs - observedMs;
    if (ageMs < 0) {
      throw new NetworkMaturityValidationError(
        "NETWORK_RECEIPT_FUTURE",
        `Dimension "${dim.dimensionId}" receipt ${dim.receipt.observedAt} is in the future relative to asOf ${asOf}`,
      );
    }
    if (ageMs > maxReceiptAgeMs) {
      throw new NetworkMaturityValidationError(
        "NETWORK_RECEIPT_STALE",
        `Dimension "${dim.dimensionId}" receipt ${dim.receipt.observedAt} is stale (age ${ageMs} ms exceeds max ${maxReceiptAgeMs} ms at asOf ${asOf})`,
      );
    }
    if (dim.requiresOwner) {
      if (dim.evidenceKind !== "requiresOwner" || dim.score !== 0) {
        throw new NetworkMaturityValidationError(
          "NETWORK_REQUIRES_OWNER_VIOLATION",
          `Dimension "${dim.dimensionId}" is requiresOwner and must have evidenceKind=requiresOwner and score=0, got evidenceKind=${dim.evidenceKind} score=${dim.score}`,
        );
      }
    } else if (dim.evidenceKind === "requiresOwner") {
      throw new NetworkMaturityValidationError(
        "NETWORK_REQUIRES_OWNER_VIOLATION",
        `Dimension "${dim.dimensionId}" claims evidenceKind=requiresOwner but requiresOwner=false`,
      );
    }
    if (dim.evidenceKind === "hypothesis" && dim.score > NETWORK_HYPOTHESIS_SCORE_CAP) {
      throw new NetworkMaturityValidationError(
        "NETWORK_HYPOTHESIS_INFLATION",
        `Dimension "${dim.dimensionId}" is hypothesis-bounded and capped at ${NETWORK_HYPOTHESIS_SCORE_CAP}, got ${dim.score}`,
      );
    }
  }
  return { asOfMs, maxReceiptAgeMs };
}

/**
 * Deterministic fail-closed compute. The input array is never mutated.
 * Throws NetworkMaturityValidationError on any missing / stale / future
 * receipt, duplicate or missing dimension, out-of-range score, hypothesis
 * inflation, or requiresOwner violation.
 */
export function computeNetworkMaturityReport(
  dimensions: readonly NetworkMaturityDimension[] = NETWORK_DIMENSIONS,
  options: NetworkValidationOptions = {},
): NetworkMaturityReport {
  const { maxReceiptAgeMs } = validateNetworkDimensions(dimensions, options);
  const asOf = options.asOf ?? NETWORK_MATURITY_AS_OF;
  const ordered = NETWORK_DIMENSION_IDS.map((id) => dimensions.find((d) => d.dimensionId === id)!);
  const scores = ordered.map((d) => d.score);
  const arithmeticMean = round2(scores.reduce((a, b) => a + b, 0) / scores.length);
  const geometricMeanStrict = scores.some((s) => s === 0)
    ? 0
    : round2(Math.exp(scores.reduce((a, s) => a + Math.log(s), 0) / scores.length));
  const geometricMeanFloored = round2(
    Math.exp(scores.reduce((a, s) => a + Math.log(Math.max(s, 1)), 0) / scores.length),
  );
  const ownerGated = ordered.filter((d) => d.requiresOwner);
  return {
    schemaVersion: NETWORK_MATURITY_SCHEMA,
    scope: NETWORK_MATURITY_SCOPE,
    asOf,
    proposalOnly: true,
    dataIsNotAuthority: true,
    grantsAuthority: false,
    dimensions: ordered.map((d) => ({ ...d, receipt: { ...d.receipt } })),
    arithmeticMean,
    geometricMeanStrict,
    geometricMeanFloored,
    ownerGateCount: ownerGated.length,
    ownerGatedDimensionIds: ownerGated.map((d) => d.dimensionId),
    zeroDimensions: ordered.filter((d) => d.score === 0).map((d) => d.dimensionId),
    staleReceipts: [],
    maxReceiptAgeMs,
  };
}

function formatSummary(report: NetworkMaturityReport): string {
  const lines: string[] = [];
  lines.push(`# Network Maturity OSDK (proposal-only, ${report.schemaVersion}, as-of ${report.asOf})`);
  lines.push("proposalOnly=true dataIsNotAuthority=true grantsAuthority=false (canonical Kotoba/Amu/AIUEOS scores are untouched)");
  lines.push("");
  lines.push("| Dimension | Score | Evidence | requiresOwner | Receipt (observedAt) |");
  lines.push("|---|---:|---|---|---|");
  for (const d of report.dimensions) {
    lines.push(`| ${d.dimensionId} | ${d.score} | ${d.evidenceKind} | ${d.requiresOwner} | ${d.receipt.observedAt} ${d.receipt.ref} |`);
  }
  lines.push("");
  lines.push(`arithmeticMean=${report.arithmeticMean} geometricMeanStrict=${report.geometricMeanStrict} geometricMeanFloored=${report.geometricMeanFloored} ownerGateCount=${report.ownerGateCount} ownerGated=${report.ownerGatedDimensionIds.join(",")} zeroDimensions=${report.zeroDimensions.join(",") || "none"} staleReceipts=${report.staleReceipts.length}`);
  lines.push("");
  lines.push("Canonical locations: ingaCore/engi/grant/dango/kotobaProtocol under kotoba-lang/kotoba lib/kotoba.*; kusanagi=kotoba-lang/kusanagi; murakumo=kotoba-lang/murakumo + network-awai/cloud-murakumo + network-awai/cloud-murakumo-api + network-awai/app-murakumo; yamata=network-awai/app-itonami-yamata; torihiki=kotoba-lang/torihiki; kotobase=network-awai/kotobase-control-plane.");
  return lines.join("\n");
}

const isMain = process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href;

if (isMain) {
  const here = dirname(fileURLToPath(import.meta.url));
  void join(here);
  const report = computeNetworkMaturityReport();
  console.log(formatSummary(report));
  if (process.argv.includes("--json")) {
    console.log(JSON.stringify(report, null, 2));
  }
}
