#!/usr/bin/env node
// Canonical D6 External User Validation & 90-Day Production SLO Ontology Kit
// (KOTOBA-154, KOTOBA-164, KOTOBA-989, KOTOBA-1045).
//
// Pure Node 26 erasable TypeScript (.mts): zero external dependencies.
// Parses and enforces `lang/d6-user-validation-ontology.kotoba` + `docs/user-validation.edn`:
//   - KOTOBA-154: owned-channel recruitment only, withdrawable PII-free opt-in consent
//   - KOTOBA-164: deterministic consent scope, same-origin owned destination, zero 3rd-party analytics
//   - D6 Gate: >= 3 independent external human users on 4-task protocol at >= 8000 bp (80%)
//   - SLO Gate: >= 90 continuous days of external non-synthetic production telemetry
//   - Honest Floor: externalUserValidation=12 & ecosystemProductionSlo=8 remain requiresOwner: true
//     and fail closed on any synthetic / agent-proxy run or premature score inflation.
//
// Usage:
//   node tools/kotoba-d6-slo-kit.mts --verify [--input <bundle.json>]
//   node tools/kotoba-d6-slo-kit.mts --check-readiness [--input <bundle.json>]
//   node --test tools/kotoba-d6-slo-kit.test.mts

import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import {
  CODEC_DAG_CBOR,
  canonicalJson,
  cidv1FromSha256Hex,
  encodeCanonicalDagCbor,
  isValidSha256Hex,
  sha256Hex,
} from "./kotoba-pkg-registry.mts";
import {
  SonzaiStore,
  isValidCidV1,
  parseOntologyModule,
  parsePureSForms,
  sformNodeToJs,
} from "./sonzai-sdk.mts";

export const KOTOBA_D6_SLO_KIT_SCHEMA = "kotoba.d6-slo-kit.receipt.v1";
export const D6_ONTOLOGY_REL_PATH = "lang/d6-user-validation-ontology.kotoba";
export const USER_VALIDATION_EDN_REL_PATH = "docs/user-validation.edn";

export const REQUIRED_D6_TASKS = [
  "install",
  "first-run",
  "capability-denial",
  "error-recovery",
] as const;

export const OWNED_RECRUITMENT_CHANNELS = [
  "kotoba-lang.org",
  "github.com/kotoba-lang",
  "awai.network",
  "itonami.cloud",
] as const;

export const BASELINE_EXTERNAL_USER_VALIDATION_SCORE = 12;
export const BASELINE_ECOSYSTEM_PRODUCTION_SLO_SCORE = 8;
export const MIN_EXTERNAL_USERS = 3;
export const MIN_TASK_PASS_RATE = 0.8;
export const MIN_TASK_PASS_RATE_BP = 8000;
export const MIN_SLO_WINDOW_DAYS = 90;
export const MIN_SLO_AVAILABILITY_BP = 9950;

export type D6TaskId = (typeof REQUIRED_D6_TASKS)[number];
export type OwnedRecruitmentChannel = (typeof OWNED_RECRUITMENT_CHANNELS)[number];

export type D6SloRefusalCode =
  | "D6_SYNTHETIC_OR_AGENT_PROXY_REFUSED"
  | "D6_PII_DETECTED"
  | "D6_CONSENT_INVALID"
  | "D6_RECRUITMENT_POLICY_VIOLATION"
  | "D6_TASK_PROTOCOL_INVALID"
  | "D6_DUPLICATE_PARTICIPANT"
  | "D6_INSUFFICIENT_EXTERNAL_USERS"
  | "SLO_SYNTHETIC_TELEMETRY_REFUSED"
  | "SLO_WINDOW_INSUFFICIENT"
  | "D6_PREMATURE_SCORE_INFLATION_REFUSED";

export class D6SloValidationError extends Error {
  readonly code: D6SloRefusalCode;
  readonly details: Readonly<Record<string, unknown>>;

  constructor(
    code: D6SloRefusalCode,
    message: string,
    details: Readonly<Record<string, unknown>> = {},
  ) {
    super(`[${code}] ${message}`);
    this.name = "D6SloValidationError";
    this.code = code;
    this.details = details;
  }
}

export interface D6OntologySummary {
  readonly moduleName: string;
  readonly ontologyCid: string;
  readonly classCount: number;
  readonly invariantCount: number;
  readonly actionCount: number;
  readonly userValidationDocVerified: boolean;
  readonly requiredTasks: readonly D6TaskId[];
}

export interface ConsentScopeDecision {
  readonly consentScope: "essential-study-telemetry" | "withdrawable-opt-in-study";
  readonly requiresOwner: boolean;
  readonly thirdPartyAnalyticsAllowed: false;
  readonly ownedDestinationOnly: boolean;
}

export interface D6RecruitmentNotice {
  readonly noticeId: string;
  readonly channel: string;
  readonly paidPromotionUsed: boolean;
  readonly individualColdOutreach: boolean;
  readonly optInRequired: boolean;
  readonly piiFreeRecord: boolean;
}

export interface D6ConsentRecord {
  readonly consentId: string;
  readonly pseudonymSha256: string;
  readonly consentScope: "essential-study-telemetry" | "withdrawable-opt-in-study";
  readonly withdrawable: boolean;
  readonly withdrawn: boolean;
  readonly piiExcluded: boolean;
  readonly thirdPartyAnalyticsDenied: boolean;
  readonly ownedDestinationOnly: boolean;
  readonly reversible: boolean;
  readonly personalData: boolean;
}

export interface D6ParticipantObservation {
  readonly observationId: string;
  readonly participantClass: string;
  readonly pseudonymSha256: string;
  readonly synthetic: boolean;
  readonly tasksCompleted: readonly string[];
  readonly taskPassRateBp?: number;
  readonly taskPassRate?: number;
  readonly consentId: string;
  readonly noticeId: string;
  readonly observedDate?: string;
}

export interface D6StudyBundle {
  readonly recruitmentNotice: D6RecruitmentNotice;
  readonly consents: readonly D6ConsentRecord[];
  readonly observations: readonly D6ParticipantObservation[];
  readonly claimReady?: boolean;
  readonly ownerVerified?: boolean;
  readonly claimedScores?: {
    readonly externalUserValidation?: number;
    readonly ecosystemProductionSlo?: number;
  };
}

export interface ProductionSloLedger {
  readonly windowId: string;
  readonly status: "pending-owner-gate" | "active-window" | "qualified-90d" | "breached";
  readonly windowDays: number;
  readonly externalDeployments: number;
  readonly externalPackages: number;
  readonly availabilityBp: number;
  readonly sev1Breaches: number;
  readonly synthetic: boolean;
  readonly ownerVerified?: boolean;
  readonly claimedEcosystemProductionSlo?: number;
}

export interface D6SloSubmissionBundle {
  readonly study: D6StudyBundle;
  readonly sloLedger?: ProductionSloLedger;
}

export interface D6NegativeControlResult {
  readonly id: string;
  readonly expectedCode: D6SloRefusalCode;
  readonly actualCode: D6SloRefusalCode | "UNEXPECTED_ACCEPT";
  readonly refused: boolean;
  readonly matched: boolean;
}

export interface D6SloReadinessReceiptBody {
  readonly schema: typeof KOTOBA_D6_SLO_KIT_SCHEMA;
  readonly mode: "verify" | "check-readiness";
  readonly ok: boolean;
  readonly ontology: D6OntologySummary;
  readonly scores: {
    readonly externalUserValidation: number;
    readonly ecosystemProductionSlo: number;
  };
  readonly d6Gate: {
    readonly status: "pending" | "verified";
    readonly requiresOwner: boolean;
    readonly requiredExternalUsers: number;
    readonly verifiedExternalUsers: number;
    readonly requiredTaskPassRateBp: number;
    readonly requiredTasks: readonly D6TaskId[];
  };
  readonly sloGate: {
    readonly status: "pending" | "verified";
    readonly requiresOwner: boolean;
    readonly requiredWindowDays: number;
    readonly verifiedWindowDays: number;
    readonly requiredAvailabilityBp: number;
  };
  readonly maturityDataFloorPreserved: boolean;
  readonly negativeControlsPassed: number;
  readonly negativeControlsTotal: number;
  readonly negativeControls: readonly D6NegativeControlResult[];
}

export interface D6SloReadinessReceipt extends D6SloReadinessReceiptBody {
  readonly digest: {
    readonly dagCborByteLength: number;
    readonly dagCborSha256: string;
    readonly dagCborCid: string;
    readonly canonicalJsonSha256: string;
  };
}

// ── PII & Secret Leakage Guard ──────────────────────────────────────────────

const FORBIDDEN_PII_KEYS = new Set([
  "email",
  "emailaddress",
  "phone",
  "phonenumber",
  "realname",
  "fullname",
  "firstname",
  "lastname",
  "ipaddress",
  "clientip",
  "homeaddress",
  "streetaddress",
  "ssn",
  "passport",
]);

const PII_EMAIL_RE = /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/;
const PII_IPV4_RE = /\b(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)\b/;
const PII_PHONE_RE = /(?:^|\s)\+\d{1,3}[\s-]?\d{2,4}[\s-]?\d{3,4}[\s-]?\d{3,4}(?:$|\s)/;
const SECRET_LEAK_RE =
  /-----BEGIN (?:[A-Z0-9 ]+ )?PRIVATE KEY-----|\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9_]{20,}\b|\bAKIA[0-9A-Z]{16}\b/;

export function assertNoPiiOrSecrets(value: unknown, context: string = "record"): void {
  const walk = (v: unknown, path: string): void => {
    if (v === null || v === undefined || typeof v === "boolean" || typeof v === "number") return;
    if (typeof v === "string") {
      if (
        PII_EMAIL_RE.test(v) ||
        PII_IPV4_RE.test(v) ||
        PII_PHONE_RE.test(v) ||
        SECRET_LEAK_RE.test(v)
      ) {
        throw new D6SloValidationError(
          "D6_PII_DETECTED",
          `Prohibited PII or credential string detected in ${context}.${path}`,
          { context, path },
        );
      }
      return;
    }
    if (Array.isArray(v)) {
      for (let i = 0; i < v.length; i++) {
        walk(v[i], `${path}[${i}]`);
      }
      return;
    }
    if (typeof v === "object") {
      for (const [k, val] of Object.entries(v as Record<string, unknown>)) {
        if (FORBIDDEN_PII_KEYS.has(k.toLowerCase())) {
          throw new D6SloValidationError(
            "D6_PII_DETECTED",
            `Prohibited PII field "${k}" detected in ${context}`,
            { context, field: k },
          );
        }
        walk(val, path ? `${path}.${k}` : k);
      }
    }
  };
  walk(value, "");
}

// ── Ontology & Protocol SSOT Loader ─────────────────────────────────────────

function findEdnMapValue(mapItems: unknown, key: string): unknown {
  if (!Array.isArray(mapItems)) return undefined;
  return undefined;
}

function ednToPlain(node: ReturnType<typeof parsePureSForms>[number]): unknown {
  if (node.kind === "map") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of node.entries) {
      out[String(sformNodeToJs(k))] = ednToPlain(v);
    }
    return out;
  }
  if (node.kind === "vector" || node.kind === "set" || node.kind === "list") {
    return node.items.map((it) => ednToPlain(it));
  }
  return sformNodeToJs(node);
}
void findEdnMapValue;

export function loadAndVerifyD6Ontology(repoRoot: string): D6OntologySummary {
  const ontPath = join(repoRoot, D6_ONTOLOGY_REL_PATH);
  const ontSrc = readFileSync(ontPath, "utf8");
  const mod = parseOntologyModule(ontSrc, D6_ONTOLOGY_REL_PATH);

  const requiredClasses = [
    ":d6/ConsentRecord",
    ":d6/RecruitmentNotice",
    ":d6/StudyParticipantObservation",
    ":d6/ProductionSloWindow",
    ":d6/ReadinessGateState",
  ];
  for (const clsId of requiredClasses) {
    if (!mod.classes.has(clsId)) {
      throw new D6SloValidationError(
        "D6_TASK_PROTOCOL_INVALID",
        `${D6_ONTOLOGY_REL_PATH} missing required class ${clsId}`,
      );
    }
  }

  const requiredInvariants = [
    ":d6/no-synthetic-or-agent-proxy",
    ":d6/min-three-external-humans",
    ":d6/four-task-80pct-protocol",
    ":d6/withdrawable-pii-free-consent",
    ":d6/owned-channel-recruitment-only",
    ":d6/ninety-day-external-slo",
    ":d6/preserve-honest-baseline-floor",
  ];
  for (const invId of requiredInvariants) {
    if (!mod.invariants.has(invId)) {
      throw new D6SloValidationError(
        "D6_TASK_PROTOCOL_INVALID",
        `${D6_ONTOLOGY_REL_PATH} missing required invariant ${invId}`,
      );
    }
  }

  if (
    !mod.actions.has(":d6/record-external-observation") ||
    !mod.actions.has(":d6/promote-d6-slo-readiness")
  ) {
    throw new D6SloValidationError(
      "D6_TASK_PROTOCOL_INVALID",
      `${D6_ONTOLOGY_REL_PATH} missing required D6/SLO actions`,
    );
  }

  // Verify docs/user-validation.edn matches canonical 4-task D6 >= 3 external-user protocol
  const ednPath = join(repoRoot, USER_VALIDATION_EDN_REL_PATH);
  const ednSrc = readFileSync(ednPath, "utf8");
  const forms = parsePureSForms(ednSrc);
  if (forms.length !== 1) {
    throw new D6SloValidationError(
      "D6_TASK_PROTOCOL_INVALID",
      `${USER_VALIDATION_EDN_REL_PATH} must contain one canonical pure S-form map`,
    );
  }
  const doc = ednToPlain(forms[0]!) as Record<string, unknown>;
  const protocol = (doc[":protocol"] ?? {}) as Record<string, unknown>;
  const reqs = (protocol[":external-completion-requires"] ?? {}) as Record<string, unknown>;
  const gate = (doc[":external-gate"] ?? {}) as Record<string, unknown>;
  const reqTasksRaw = Array.isArray(reqs[":required-tasks"]) ? reqs[":required-tasks"] : [];
  const reqTasks = new Set(reqTasksRaw.map((x) => String(x).replace(/^:/, "")));

  const minParticipantsOk = Number(reqs[":minimum-participants"]) === MIN_EXTERNAL_USERS;
  const reqClassOk = reqs[":required-participant-class"] === ":external-user";
  const passRateOk = Number(reqs[":required-task-pass-rate"]) === MIN_TASK_PASS_RATE;
  const tasksOk = REQUIRED_D6_TASKS.every((t) => reqTasks.has(t));
  const gatePendingOk =
    gate[":status"] === ":pending" && gate[":code"] === ":docs/external-validation-pending";

  if (!minParticipantsOk || !reqClassOk || !passRateOk || !tasksOk || !gatePendingOk) {
    throw new D6SloValidationError(
      "D6_TASK_PROTOCOL_INVALID",
      `${USER_VALIDATION_EDN_REL_PATH} diverges from canonical KOTOBA-154 / D6 protocol`,
    );
  }

  // Exercise SonzaiStore object admission for ReadinessGateState at honest baseline floor
  const store = new SonzaiStore();
  store.registerObjectType({
    apiName: "ReadinessGateState",
    displayName: "D6 and Production SLO Gate State",
    pluralDisplayName: "D6 and Production SLO Gate States",
    primaryKey: "gateId",
    titleProperty: "gateId",
    fields: {
      gateId: ":sonzai/String",
      externalUserValidationScore: ":sonzai/I64",
      ecosystemProductionSloScore: ":sonzai/I64",
      d6RequiresOwner: ":sonzai/Bool",
      sloRequiresOwner: ":sonzai/Bool",
      verifiedExternalUsers: ":sonzai/I64",
      sloWindowDays: ":sonzai/I64",
    },
    required: [
      "gateId",
      "externalUserValidationScore",
      "ecosystemProductionSloScore",
      "d6RequiresOwner",
      "sloRequiresOwner",
      "verifiedExternalUsers",
      "sloWindowDays",
    ],
    closed: true,
  });
  const admitted = store.admitObject("ReadinessGateState", {
    gateId: "kotoba-d6-slo-baseline",
    externalUserValidationScore: BASELINE_EXTERNAL_USER_VALIDATION_SCORE,
    ecosystemProductionSloScore: BASELINE_ECOSYSTEM_PRODUCTION_SLO_SCORE,
    d6RequiresOwner: true,
    sloRequiresOwner: true,
    verifiedExternalUsers: 0,
    sloWindowDays: 0,
  });
  if (!isValidCidV1(admitted.valueCid) || !isValidCidV1(mod.ontologyCid)) {
    throw new D6SloValidationError(
      "D6_TASK_PROTOCOL_INVALID",
      "Failed to seal canonical Sonzai value/ontology CIDv1",
    );
  }

  return {
    moduleName: mod.moduleName,
    ontologyCid: mod.ontologyCid,
    classCount: mod.classes.size,
    invariantCount: mod.invariants.size,
    actionCount: mod.actions.size,
    userValidationDocVerified: true,
    requiredTasks: REQUIRED_D6_TASKS,
  };
}

// ── Deterministic KOTOBA-154 / KOTOBA-164 / D6 / SLO Validators ───────────────

export function evaluateConsentScopeK164(input: {
  readonly reversible: boolean;
  readonly impactScope: "local-study" | "cross-repo" | "public-production";
  readonly externalTransmission: boolean;
  readonly personalData: boolean;
  readonly ownedDestinationOnly?: boolean;
}): ConsentScopeDecision {
  const ownedDestinationOnly = input.ownedDestinationOnly !== false;
  const requiresOwner =
    !input.reversible ||
    input.personalData ||
    input.impactScope === "public-production" ||
    !ownedDestinationOnly;
  const consentScope =
    input.personalData || !input.reversible || input.externalTransmission
      ? "withdrawable-opt-in-study"
      : "essential-study-telemetry";
  return {
    consentScope,
    requiresOwner,
    thirdPartyAnalyticsAllowed: false,
    ownedDestinationOnly,
  };
}

export function validateRecruitmentNotice(notice: D6RecruitmentNotice): void {
  assertNoPiiOrSecrets(notice, "recruitmentNotice");
  const ch = notice.channel?.trim().toLowerCase();
  if (!ch || ch.includes("gftd")) {
    throw new D6SloValidationError(
      "D6_RECRUITMENT_POLICY_VIOLATION",
      `Forbidden or invalid recruitment channel "${notice.channel}"`,
      { channel: notice.channel },
    );
  }
  if (!(OWNED_RECRUITMENT_CHANNELS as readonly string[]).includes(ch)) {
    throw new D6SloValidationError(
      "D6_RECRUITMENT_POLICY_VIOLATION",
      `Recruitment channel "${notice.channel}" is outside KOTOBA-154 owned channels [${OWNED_RECRUITMENT_CHANNELS.join(", ")}]`,
      { channel: notice.channel },
    );
  }
  if (notice.paidPromotionUsed) {
    throw new D6SloValidationError(
      "D6_RECRUITMENT_POLICY_VIOLATION",
      "Paid promotion is forbidden without owner gate under KOTOBA-154",
    );
  }
  if (notice.individualColdOutreach) {
    throw new D6SloValidationError(
      "D6_RECRUITMENT_POLICY_VIOLATION",
      "Individual cold outreach requires owner gate under KOTOBA-154",
    );
  }
  if (!notice.optInRequired || !notice.piiFreeRecord) {
    throw new D6SloValidationError(
      "D6_RECRUITMENT_POLICY_VIOLATION",
      "Recruitment notice must enforce optInRequired=true and piiFreeRecord=true",
    );
  }
}

export function validateConsentRecord(consent: D6ConsentRecord): void {
  assertNoPiiOrSecrets(consent, `consent(${consent.consentId})`);
  if (!consent.consentId || !isValidSha256Hex(consent.pseudonymSha256)) {
    throw new D6SloValidationError(
      "D6_CONSENT_INVALID",
      `Consent "${consent.consentId}" must carry a valid 64-hex pseudonymSha256`,
      { consentId: consent.consentId },
    );
  }
  if (!consent.withdrawable || consent.withdrawn) {
    throw new D6SloValidationError(
      "D6_CONSENT_INVALID",
      `Consent "${consent.consentId}" must be withdrawable and active (withdrawn=false)`,
      { consentId: consent.consentId, withdrawable: consent.withdrawable, withdrawn: consent.withdrawn },
    );
  }
  if (
    !consent.piiExcluded ||
    !consent.thirdPartyAnalyticsDenied ||
    !consent.ownedDestinationOnly
  ) {
    throw new D6SloValidationError(
      "D6_CONSENT_INVALID",
      `Consent "${consent.consentId}" violates KOTOBA-164 (requires piiExcluded, thirdPartyAnalyticsDenied, ownedDestinationOnly)`,
      { consentId: consent.consentId },
    );
  }
  if (consent.personalData) {
    throw new D6SloValidationError(
      "D6_PII_DETECTED",
      `Consent "${consent.consentId}" declares personalData=true which cannot enter D6 ledger`,
      { consentId: consent.consentId },
    );
  }
}

export function validateD6StudyBundle(bundle: D6StudyBundle): {
  readonly qualifiedExternalUsers: number;
  readonly d6GateSatisfied: boolean;
} {
  validateRecruitmentNotice(bundle.recruitmentNotice);

  const consentMap = new Map<string, D6ConsentRecord>();
  for (const c of bundle.consents) {
    validateConsentRecord(c);
    consentMap.set(c.consentId, c);
  }

  const seenPseudonyms = new Set<string>();
  let qualifiedExternalUsers = 0;

  for (const obs of bundle.observations) {
    assertNoPiiOrSecrets(obs, `observation(${obs.observationId})`);

    if (obs.synthetic || obs.participantClass !== "external-user") {
      throw new D6SloValidationError(
        "D6_SYNTHETIC_OR_AGENT_PROXY_REFUSED",
        `Observation "${obs.observationId}" refused: synthetic=${String(obs.synthetic)}, participantClass="${obs.participantClass}" cannot satisfy D6`,
        {
          observationId: obs.observationId,
          synthetic: obs.synthetic,
          participantClass: obs.participantClass,
        },
      );
    }

    if (obs.noticeId !== bundle.recruitmentNotice.noticeId) {
      throw new D6SloValidationError(
        "D6_RECRUITMENT_POLICY_VIOLATION",
        `Observation "${obs.observationId}" references unknown recruitment notice "${obs.noticeId}"`,
      );
    }

    const consent = consentMap.get(obs.consentId);
    if (!consent || consent.pseudonymSha256 !== obs.pseudonymSha256) {
      throw new D6SloValidationError(
        "D6_CONSENT_INVALID",
        `Observation "${obs.observationId}" lacks matching active consent record "${obs.consentId}"`,
      );
    }

    if (seenPseudonyms.has(obs.pseudonymSha256)) {
      throw new D6SloValidationError(
        "D6_DUPLICATE_PARTICIPANT",
        `Duplicate pseudonymous participant "${obs.pseudonymSha256}" cannot inflate D6 count`,
        { pseudonymSha256: obs.pseudonymSha256 },
      );
    }
    seenPseudonyms.add(obs.pseudonymSha256);

    const taskSet = new Set(obs.tasksCompleted);
    const missingTasks = REQUIRED_D6_TASKS.filter((t) => !taskSet.has(t));
    const passRateBp =
      obs.taskPassRateBp !== undefined
        ? obs.taskPassRateBp
        : Math.round((obs.taskPassRate ?? 0) * 10000);

    if (missingTasks.length > 0 || passRateBp < MIN_TASK_PASS_RATE_BP || passRateBp > 10000) {
      throw new D6SloValidationError(
        "D6_TASK_PROTOCOL_INVALID",
        `Observation "${obs.observationId}" failed 4-task >= 80% protocol (missing=[${missingTasks.join(",")}], passRateBp=${passRateBp})`,
        { observationId: obs.observationId, missingTasks, passRateBp },
      );
    }

    qualifiedExternalUsers++;
  }

  const d6GateSatisfied =
    qualifiedExternalUsers >= MIN_EXTERNAL_USERS && bundle.ownerVerified === true;

  if (bundle.claimReady === true && qualifiedExternalUsers < MIN_EXTERNAL_USERS) {
    throw new D6SloValidationError(
      "D6_INSUFFICIENT_EXTERNAL_USERS",
      `D6 completion requires >= ${MIN_EXTERNAL_USERS} independent external users, got ${qualifiedExternalUsers}`,
      { qualifiedExternalUsers, required: MIN_EXTERNAL_USERS },
    );
  }

  const claimedD6 = bundle.claimedScores?.externalUserValidation;
  if (
    claimedD6 !== undefined &&
    claimedD6 > BASELINE_EXTERNAL_USER_VALIDATION_SCORE &&
    !d6GateSatisfied
  ) {
    throw new D6SloValidationError(
      "D6_PREMATURE_SCORE_INFLATION_REFUSED",
      `Refused externalUserValidation=${claimedD6} > baseline ${BASELINE_EXTERNAL_USER_VALIDATION_SCORE} without verified >= 3 external humans & ownerVerified=true`,
      { claimedD6, qualifiedExternalUsers, ownerVerified: Boolean(bundle.ownerVerified) },
    );
  }

  const claimedSlo = bundle.claimedScores?.ecosystemProductionSlo;
  if (claimedSlo !== undefined && claimedSlo > BASELINE_ECOSYSTEM_PRODUCTION_SLO_SCORE) {
    throw new D6SloValidationError(
      "D6_PREMATURE_SCORE_INFLATION_REFUSED",
      `Refused ecosystemProductionSlo=${claimedSlo} > baseline ${BASELINE_ECOSYSTEM_PRODUCTION_SLO_SCORE} without verified 90-day external SLO ledger`,
      { claimedSlo },
    );
  }

  return { qualifiedExternalUsers, d6GateSatisfied };
}

export function validateProductionSloLedger(ledger: ProductionSloLedger): {
  readonly sloGateSatisfied: boolean;
} {
  assertNoPiiOrSecrets(ledger, `sloLedger(${ledger.windowId})`);

  if (ledger.synthetic || ledger.externalDeployments < 1 || ledger.externalPackages < 1) {
    throw new D6SloValidationError(
      "SLO_SYNTHETIC_TELEMETRY_REFUSED",
      `Production SLO ledger "${ledger.windowId}" refused: synthetic=${String(ledger.synthetic)}, externalDeployments=${ledger.externalDeployments}, externalPackages=${ledger.externalPackages}`,
      { windowId: ledger.windowId },
    );
  }

  if (
    ledger.windowDays < MIN_SLO_WINDOW_DAYS ||
    ledger.availabilityBp < MIN_SLO_AVAILABILITY_BP ||
    ledger.sev1Breaches > 0
  ) {
    throw new D6SloValidationError(
      "SLO_WINDOW_INSUFFICIENT",
      `Production SLO ledger "${ledger.windowId}" does not meet >= ${MIN_SLO_WINDOW_DAYS}d, >= ${MIN_SLO_AVAILABILITY_BP}bp, 0 Sev1 breaches`,
      {
        windowDays: ledger.windowDays,
        availabilityBp: ledger.availabilityBp,
        sev1Breaches: ledger.sev1Breaches,
      },
    );
  }

  const sloGateSatisfied = ledger.ownerVerified === true && ledger.status === "qualified-90d";
  if (
    ledger.claimedEcosystemProductionSlo !== undefined &&
    ledger.claimedEcosystemProductionSlo > BASELINE_ECOSYSTEM_PRODUCTION_SLO_SCORE &&
    !sloGateSatisfied
  ) {
    throw new D6SloValidationError(
      "D6_PREMATURE_SCORE_INFLATION_REFUSED",
      `Refused ecosystemProductionSlo=${ledger.claimedEcosystemProductionSlo} > baseline ${BASELINE_ECOSYSTEM_PRODUCTION_SLO_SCORE} without ownerVerified=true & status="qualified-90d"`,
      { claimedSlo: ledger.claimedEcosystemProductionSlo },
    );
  }

  return { sloGateSatisfied };
}

// ── Canonical Synthetic-Refusal Negative Controls ───────────────────────────

export function createSampleValidExternalStudyFixture(opts?: {
  readonly ownerVerified?: boolean;
}): D6SloSubmissionBundle {
  const notice: D6RecruitmentNotice = {
    noticeId: "notice-kotoba-d6-2026",
    channel: "kotoba-lang.org",
    paidPromotionUsed: false,
    individualColdOutreach: false,
    optInRequired: true,
    piiFreeRecord: true,
  };
  const ids = ["ext-user-1", "ext-user-2", "ext-user-3"].map((id) => ({
    consentId: `c-${id}`,
    obsId: `obs-${id}`,
    pseudo: sha256Hex(`kotoba-d6-pseudo:${id}`),
  }));
  const consents: D6ConsentRecord[] = ids.map((x) => ({
    consentId: x.consentId,
    pseudonymSha256: x.pseudo,
    consentScope: "withdrawable-opt-in-study",
    withdrawable: true,
    withdrawn: false,
    piiExcluded: true,
    thirdPartyAnalyticsDenied: true,
    ownedDestinationOnly: true,
    reversible: true,
    personalData: false,
  }));
  const observations: D6ParticipantObservation[] = ids.map((x) => ({
    observationId: x.obsId,
    participantClass: "external-user",
    pseudonymSha256: x.pseudo,
    synthetic: false,
    tasksCompleted: [...REQUIRED_D6_TASKS],
    taskPassRateBp: 10000,
    consentId: x.consentId,
    noticeId: notice.noticeId,
    observedDate: "2026-12-16",
  }));
  const sloLedger: ProductionSloLedger = {
    windowId: "slo-90d-ext-2026",
    status: "qualified-90d",
    windowDays: 90,
    externalDeployments: 5,
    externalPackages: 4,
    availabilityBp: 9990,
    sev1Breaches: 0,
    synthetic: false,
    ownerVerified: opts?.ownerVerified ?? false,
  };
  return {
    study: {
      recruitmentNotice: notice,
      consents,
      observations,
      claimReady: true,
      ownerVerified: opts?.ownerVerified ?? false,
    },
    sloLedger,
  };
}

function runD6NegControl(
  id: string,
  expectedCode: D6SloRefusalCode,
  fn: () => unknown,
): D6NegativeControlResult {
  try {
    fn();
    return {
      id,
      expectedCode,
      actualCode: "UNEXPECTED_ACCEPT",
      refused: false,
      matched: false,
    };
  } catch (err) {
    if (err instanceof D6SloValidationError) {
      return {
        id,
        expectedCode,
        actualCode: err.code,
        refused: true,
        matched: err.code === expectedCode,
      };
    }
    throw err;
  }
}

export function runD6SloNegativeControls(): readonly D6NegativeControlResult[] {
  const base = createSampleValidExternalStudyFixture({ ownerVerified: false });

  return [
    runD6NegControl("d6.neg.agent-proxy-refused", "D6_SYNTHETIC_OR_AGENT_PROXY_REFUSED", () => {
      validateD6StudyBundle({
        ...base.study,
        observations: base.study.observations.map((o, idx) =>
          idx === 0 ? { ...o, participantClass: "agent-proxy" } : o,
        ),
      });
    }),
    runD6NegControl("d6.neg.synthetic-flag-refused", "D6_SYNTHETIC_OR_AGENT_PROXY_REFUSED", () => {
      validateD6StudyBundle({
        ...base.study,
        observations: base.study.observations.map((o, idx) =>
          idx === 0 ? { ...o, synthetic: true } : o,
        ),
      });
    }),
    runD6NegControl("d6.neg.maintainer-not-external-user", "D6_SYNTHETIC_OR_AGENT_PROXY_REFUSED", () => {
      validateD6StudyBundle({
        ...base.study,
        observations: base.study.observations.map((o, idx) =>
          idx === 0 ? { ...o, participantClass: "maintainer" } : o,
        ),
      });
    }),
    runD6NegControl("d6.neg.pii-email-rejected", "D6_PII_DETECTED", () => {
      validateD6StudyBundle({
        ...base.study,
        observations: base.study.observations.map((o, idx) =>
          idx === 0 ? { ...o, observationId: "user@example.com" } : o,
        ),
      });
    }),
    runD6NegControl("d6.neg.withdrawn-consent-refused", "D6_CONSENT_INVALID", () => {
      validateD6StudyBundle({
        ...base.study,
        consents: base.study.consents.map((c, idx) =>
          idx === 0 ? { ...c, withdrawn: true } : c,
        ),
      });
    }),
    runD6NegControl("d6.neg.unowned-channel-and-cold-outreach", "D6_RECRUITMENT_POLICY_VIOLATION", () => {
      validateRecruitmentNotice({
        ...base.study.recruitmentNotice,
        channel: "third-party-ad-network.example",
      });
    }),
    runD6NegControl("d6.neg.duplicate-participant-stuffing", "D6_DUPLICATE_PARTICIPANT", () => {
      const dupPseudo = base.study.consents[0]!.pseudonymSha256;
      const dupConsentId = base.study.consents[0]!.consentId;
      validateD6StudyBundle({
        ...base.study,
        observations: base.study.observations.map((o, idx) =>
          idx === 1 ? { ...o, pseudonymSha256: dupPseudo, consentId: dupConsentId } : o,
        ),
      });
    }),
    runD6NegControl("d6.neg.insufficient-external-users", "D6_INSUFFICIENT_EXTERNAL_USERS", () => {
      validateD6StudyBundle({
        ...base.study,
        observations: base.study.observations.slice(0, 2),
        claimReady: true,
      });
    }),
    runD6NegControl("d6.neg.slo-synthetic-and-under-90d", "SLO_WINDOW_INSUFFICIENT", () => {
      validateProductionSloLedger({
        ...base.sloLedger!,
        windowDays: 30,
      });
    }),
    runD6NegControl("d6.neg.premature-score-inflation", "D6_PREMATURE_SCORE_INFLATION_REFUSED", () => {
      validateD6StudyBundle({
        ...base.study,
        observations: [],
        claimReady: false,
        ownerVerified: false,
        claimedScores: { externalUserValidation: 90, ecosystemProductionSlo: 80 },
      });
    }),
  ];
}

// ── Readiness Checker & Deterministic DAG-CBOR Receipt ──────────────────────

function verifyMaturityDataBaselineFloor(repoRoot: string): boolean {
  const matPath = join(repoRoot, "docs", "stack-maturity-osdk", "maturity-data.mts");
  if (!existsSync(matPath)) return true;
  const text = readFileSync(matPath, "utf8");
  const d6Match = /externalUserValidation:\s*(\d+)/.exec(text);
  const sloMatch = /ecosystemProductionSlo:\s*(\d+)/.exec(text);
  const d6Score = d6Match ? Number.parseInt(d6Match[1]!, 10) : -1;
  const sloScore = sloMatch ? Number.parseInt(sloMatch[1]!, 10) : -1;
  if (
    d6Score !== BASELINE_EXTERNAL_USER_VALIDATION_SCORE ||
    sloScore !== BASELINE_ECOSYSTEM_PRODUCTION_SLO_SCORE
  ) {
    throw new D6SloValidationError(
      "D6_PREMATURE_SCORE_INFLATION_REFUSED",
      `docs/stack-maturity-osdk/maturity-data.mts drifted from honest baseline (expected D6=${BASELINE_EXTERNAL_USER_VALIDATION_SCORE}, SLO=${BASELINE_ECOSYSTEM_PRODUCTION_SLO_SCORE}; got D6=${d6Score}, SLO=${sloScore})`,
      { d6Score, sloScore },
    );
  }
  return true;
}

export function checkD6SloReadiness(
  repoRoot: string,
  opts?: {
    readonly mode?: "verify" | "check-readiness";
    readonly bundle?: D6SloSubmissionBundle;
  },
): D6SloReadinessReceipt {
  const mode = opts?.mode ?? "check-readiness";
  const ontology = loadAndVerifyD6Ontology(repoRoot);
  const maturityDataFloorPreserved = verifyMaturityDataBaselineFloor(repoRoot);
  const negativeControls = runD6SloNegativeControls();
  const negPassed = negativeControls.filter((c) => c.matched).length;

  let verifiedExternalUsers = 0;
  let verifiedWindowDays = 0;
  let d6Satisfied = false;
  let sloSatisfied = false;

  if (opts?.bundle) {
    const studyRes = validateD6StudyBundle(opts.bundle.study);
    verifiedExternalUsers = studyRes.qualifiedExternalUsers;
    d6Satisfied = studyRes.d6GateSatisfied;
    if (opts.bundle.sloLedger) {
      const sloRes = validateProductionSloLedger(opts.bundle.sloLedger);
      verifiedWindowDays = opts.bundle.sloLedger.windowDays;
      sloSatisfied = sloRes.sloGateSatisfied;
    }
  }

  const allNegOk = negPassed === negativeControls.length;
  const ok = allNegOk && maturityDataFloorPreserved && ontology.userValidationDocVerified;

  const body: D6SloReadinessReceiptBody = {
    schema: KOTOBA_D6_SLO_KIT_SCHEMA,
    mode,
    ok,
    ontology,
    scores: {
      externalUserValidation: BASELINE_EXTERNAL_USER_VALIDATION_SCORE,
      ecosystemProductionSlo: BASELINE_ECOSYSTEM_PRODUCTION_SLO_SCORE,
    },
    d6Gate: {
      status: d6Satisfied ? "verified" : "pending",
      requiresOwner: true,
      requiredExternalUsers: MIN_EXTERNAL_USERS,
      verifiedExternalUsers,
      requiredTaskPassRateBp: MIN_TASK_PASS_RATE_BP,
      requiredTasks: REQUIRED_D6_TASKS,
    },
    sloGate: {
      status: sloSatisfied ? "verified" : "pending",
      requiresOwner: true,
      requiredWindowDays: MIN_SLO_WINDOW_DAYS,
      verifiedWindowDays,
      requiredAvailabilityBp: MIN_SLO_AVAILABILITY_BP,
    },
    maturityDataFloorPreserved,
    negativeControlsPassed: negPassed,
    negativeControlsTotal: negativeControls.length,
    negativeControls,
  };

  const cborBytes = encodeCanonicalDagCbor(body);
  const dagCborSha256 = sha256Hex(cborBytes);
  const dagCborCid = cidv1FromSha256Hex(dagCborSha256, CODEC_DAG_CBOR);
  const canonicalJsonSha256 = sha256Hex(canonicalJson(body));

  return {
    ...body,
    digest: {
      dagCborByteLength: cborBytes.length,
      dagCborSha256,
      dagCborCid,
      canonicalJsonSha256,
    },
  };
}

// ── CLI Entrypoint ──────────────────────────────────────────────────────────

export function runD6SloCli(
  argv: readonly string[],
  repoRoot: string,
): { readonly exitCode: number; readonly output: unknown } {
  const verify = argv.includes("--verify");
  const checkReadiness = argv.includes("--check-readiness");
  if (!verify && !checkReadiness) {
    throw new Error(
      "Usage: node tools/kotoba-d6-slo-kit.mts (--verify | --check-readiness) [--input <bundle.json>]",
    );
  }
  const inIdx = argv.indexOf("--input");
  const inputPath = inIdx >= 0 ? argv[inIdx + 1] : undefined;

  try {
    const bundle = inputPath
      ? (JSON.parse(readFileSync(resolve(inputPath), "utf8")) as D6SloSubmissionBundle)
      : undefined;
    const receipt = checkD6SloReadiness(repoRoot, {
      mode: verify ? "verify" : "check-readiness",
      bundle,
    });
    return { exitCode: receipt.ok ? 0 : 1, output: receipt };
  } catch (err) {
    if (err instanceof D6SloValidationError) {
      return {
        exitCode: 1,
        output: {
          schema: KOTOBA_D6_SLO_KIT_SCHEMA,
          ok: false,
          refusal: {
            code: err.code,
            message: err.message,
            details: err.details,
          },
        },
      };
    }
    throw err;
  }
}

const isDirectRun =
  process.argv[1] !== undefined && import.meta.url === pathToFileURL(resolve(process.argv[1])).href;

if (isDirectRun) {
  const here = dirname(fileURLToPath(import.meta.url));
  const repoRoot = resolve(here, "..");
  const { exitCode, output } = runD6SloCli(process.argv.slice(2), repoRoot);
  process.stdout.write(JSON.stringify(output, null, 2) + "\n");
  process.exitCode = exitCode;
}
