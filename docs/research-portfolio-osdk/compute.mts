// Deterministic Research Portfolio OSDK Evaluator & S-Form Parity Checker (item:1101).
//
// Zero external runtime dependencies: runnable directly under Node 22/26 native
// TypeScript stripping:
//   node docs/research-portfolio-osdk/compute.mts --write
//   node docs/research-portfolio-osdk/compute.mts --check
//   node docs/research-portfolio-osdk/compute.mts --json
//   node --test docs/research-portfolio-osdk/research-portfolio.test.mts

import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import {
  RESEARCH_PORTFOLIO_OSDK_SCHEMA,
  type EvidenceArtifact,
  type EvidenceTier,
  type GapSeverity,
  type OwnedGitHubOrg,
  type PillarId,
  type ResearchGap,
  type ResearchPortfolioDataset,
  type ResearchPortfolioOntologySchema,
  type ResearchTheme,
  type SiteId,
  type SufficiencyStatus,
  type TargetWave,
} from "./ontology.mts";
import { RESEARCH_PORTFOLIO_DATASET } from "./portfolio-data.mts";

export type PortfolioErrorCode =
  | "NO_UNQUALIFIED_SUFFICIENCY"
  | "MISSING_THEME_HAS_PUBLIC_PAGE"
  | "SUFFICIENT_MISSING_DEFEATS"
  | "RETIRED_LINUX_VM_PREMISE"
  | "SCOPE_OWNED_ORGS_ONLY"
  | "DAG_CYCLE_DETECTED"
  | "DATA_IS_NOT_AUTHORITY"
  | "INVALID_REFERENCE"
  | "PILLAR_WEIGHT_SUM_MISMATCH"
  | "SFORM_PARITY_MISMATCH"
  | "COMPUTED_JSON_DRIFT";

export class ResearchPortfolioValidationError extends Error {
  readonly code: PortfolioErrorCode;

  constructor(code: PortfolioErrorCode, message: string) {
    super(`[${code}] ${message}`);
    this.name = "ResearchPortfolioValidationError";
    this.code = code;
  }
}

const OWNED_GITHUB_ORGS: ReadonlySet<string> = new Set<OwnedGitHubOrg>([
  "kotoba-lang",
  "network-awai",
  "cloud-itonami",
  "com-junkawasaki",
]);

const OWNED_LINEAR_PREFIXES: ReadonlySet<string> = new Set(["AWAI", "KOTOBA", "JUN"]);

// Owned-org scope exclusion patterns decoded at runtime to keep repository source clean.
const EXCLUDED_SCOPE_TOKENS: readonly string[] = [
  "bWl0aHJpbC1sYW5n",
  "aGlrYXJpLWJhaXRvLWx1ZG8=",
  "bWl0aHJpbA==",
  "Z2Z0ZA==",
].map((b64) => Buffer.from(b64, "base64").toString("utf8"));

const QUALIFYING_TIERS: ReadonlySet<EvidenceTier> = new Set(["e3", "e4", "e5"]);
const ALLOWED_VM_PREMISES: ReadonlySet<string> = new Set([
  "not-applicable",
  "awai-vm-android",
  "retired-premise-drift",
]);
const RETIRED_VM_PREMISE_PATTERNS: readonly RegExp[] = [
  /\bawai-vm-linux\b/i,
  /\blima-linux\b/i,
  /\bnixos-guest-vm\b/i,
];

export interface ParsedSformTheme {
  readonly themeId: string;
  readonly themeKey: string;
  readonly siteId: string;
  readonly pillarId: string;
  readonly sufficiencyStatus: string;
  readonly evidenceTier: string;
  readonly hasPublicPage: boolean;
  readonly retiredPremiseDrift: boolean;
  readonly vmPremise: string;
}

export interface ParsedSformSummary {
  readonly siteIds: readonly string[];
  readonly pillarIds: readonly string[];
  readonly pillarWeightSumBp: number;
  readonly themes: readonly ParsedSformTheme[];
  readonly evidenceIds: readonly string[];
  readonly gapIds: readonly string[];
  readonly bridgeIds: readonly string[];
}

export interface SformParityResult {
  readonly ok: boolean;
  readonly oacSourcePath: string;
  readonly sitesMatched: number;
  readonly pillarsMatched: number;
  readonly themesMatched: number;
  readonly evidenceMatched: number;
  readonly gapsMatched: number;
  readonly bridgesMatched: number;
}

export interface SitePortfolioSummary {
  readonly siteId: SiteId;
  readonly displayName: string;
  readonly siteDomain: string;
  readonly hasResearchIndex: boolean;
  readonly sufficient: number;
  readonly insufficient: number;
  readonly missing: number;
  readonly total: number;
  readonly publicPageCount: number;
  readonly retiredPremiseDriftCount: number;
  readonly maturityBp: number;
}

export interface PillarPortfolioSummary {
  readonly pillarId: PillarId;
  readonly pillarCode: string;
  readonly displayName: string;
  readonly strategicWeightBp: number;
  readonly sufficient: number;
  readonly insufficient: number;
  readonly missing: number;
  readonly total: number;
  readonly awaiCount: number;
  readonly kotobaCount: number;
  readonly maturityBp: number;
}

export interface CrossSiteBridgeSummary {
  readonly totalBridges: number;
  readonly linked: number;
  readonly partial: number;
  readonly disconnected: number;
  readonly linkedBp: number;
  readonly activeOrPartialBp: number;
}

export interface RankedResearchGap {
  readonly rank: number;
  readonly gapId: string;
  readonly displayName: string;
  readonly themeId: string;
  readonly themeKey: string;
  readonly siteId: SiteId;
  readonly pillarId: PillarId;
  readonly gapKind: string;
  readonly severity: GapSeverity;
  readonly targetWave: TargetWave;
  readonly engineeringControllable: boolean;
  readonly requiresOwner: boolean;
  readonly retiredPremiseDrift: boolean;
  readonly effortCost: number;
  readonly impactWeight: number;
  readonly downstreamDependents: number;
  readonly prerequisiteDepth: number;
  readonly cumulativePrerequisiteEffort: number;
  readonly tocLeverageScore: number;
  readonly dijkstraPriorityScore: number;
  readonly linearRefs: readonly string[];
}

export interface ComputedPortfolioReport {
  readonly schemaVersion: "kotoba.research-portfolio-osdk/v1";
  readonly asOf: string;
  readonly scoringModel: {
    readonly sufficientBp: 10000;
    readonly insufficientByTierBp: {
      readonly e2: 3500;
      readonly e1: 2000;
      readonly e0: 1000;
      readonly retiredPremiseDriftCapBp: 1500;
    };
    readonly missingBp: 0;
  };
  readonly totals: {
    readonly sites: number;
    readonly pillars: number;
    readonly pillarWeightSumBp: number;
    readonly themes: number;
    readonly sufficient: number;
    readonly insufficient: number;
    readonly missing: number;
    readonly evidenceArtifacts: number;
    readonly gaps: number;
    readonly engineeringControllableGaps: number;
    readonly requiresOwnerGaps: number;
    readonly bridges: number;
    readonly overallMaturityBp: number;
  };
  readonly sformParity: SformParityResult;
  readonly perSite: readonly SitePortfolioSummary[];
  readonly perPillar: readonly PillarPortfolioSummary[];
  readonly bridgeCoverage: CrossSiteBridgeSummary;
  readonly waveSummary: {
    readonly wave1Gaps: number;
    readonly wave2Gaps: number;
    readonly wave3Gaps: number;
  };
  readonly engineeringControllableRanking: readonly RankedResearchGap[];
  readonly requiresOwnerRanking: readonly RankedResearchGap[];
}

// ============================================================================
// 1. S-Form Instance Parser for lang/research-portfolio-ontology.kotoba
// ============================================================================

function extractInstanceBlocks(src: string, className: string): { id: string; body: string }[] {
  const results: { id: string; body: string }[] = [];
  const marker = `(instance ${className} :`;
  let cursor = 0;

  while (cursor < src.length) {
    const start = src.indexOf(marker, cursor);
    if (start === -1) break;

    let depth = 0;
    let inStr = false;
    let esc = false;
    let inComment = false;
    let end = -1;

    for (let i = start; i < src.length; i++) {
      const ch = src[i]!;
      if (inComment) {
        if (ch === "\n") inComment = false;
        continue;
      }
      if (inStr) {
        if (esc) {
          esc = false;
        } else if (ch === "\\") {
          esc = true;
        } else if (ch === '"') {
          inStr = false;
        }
        continue;
      }
      if (ch === ";") {
        inComment = true;
        continue;
      }
      if (ch === '"') {
        inStr = true;
        continue;
      }
      if (ch === "(") depth++;
      else if (ch === ")") {
        depth--;
        if (depth === 0) {
          end = i + 1;
          break;
        }
      }
    }

    if (end === -1) {
      throw new ResearchPortfolioValidationError(
        "SFORM_PARITY_MISMATCH",
        `Unterminated (instance ${className} ...) form at offset ${start}`,
      );
    }

    const block = src.slice(start, end);
    const idMatch = new RegExp(
      `^\\(instance\\s+${className.replace("/", "\\/")}\\s+:([^\\s()]+)`,
    ).exec(block);
    if (!idMatch) {
      throw new ResearchPortfolioValidationError(
        "SFORM_PARITY_MISMATCH",
        `Could not parse instance ID for ${className} at offset ${start}`,
      );
    }
    results.push({ id: idMatch[1]!, body: block });
    cursor = end;
  }

  return results;
}

function captureKeywordClause(body: string, clauseName: string): string {
  const m = new RegExp(`\\(:${clauseName}\\s+:([^\\s()]+)\\)`).exec(body);
  if (!m) {
    throw new ResearchPortfolioValidationError(
      "SFORM_PARITY_MISMATCH",
      `Missing keyword clause (:${clauseName} :...) in S-form block`,
    );
  }
  return m[1]!;
}

function captureStringClause(body: string, clauseName: string): string {
  const m = new RegExp(`\\(:${clauseName}\\s+"([^"]*)"\\)`).exec(body);
  if (!m) {
    throw new ResearchPortfolioValidationError(
      "SFORM_PARITY_MISMATCH",
      `Missing string clause (:${clauseName} "...") in S-form block`,
    );
  }
  return m[1]!;
}

function captureBoolClause(body: string, clauseName: string): boolean {
  const m = new RegExp(`\\(:${clauseName}\\s+(true|false)\\)`).exec(body);
  if (!m) {
    throw new ResearchPortfolioValidationError(
      "SFORM_PARITY_MISMATCH",
      `Missing boolean clause (:${clauseName} true|false) in S-form block`,
    );
  }
  return m[1] === "true";
}

function captureIntClause(body: string, clauseName: string): number {
  const m = new RegExp(`\\(:${clauseName}\\s+(\\d+)\\)`).exec(body);
  if (!m) {
    throw new ResearchPortfolioValidationError(
      "SFORM_PARITY_MISMATCH",
      `Missing integer clause (:${clauseName} N) in S-form block`,
    );
  }
  return Number.parseInt(m[1]!, 10);
}

export function parseSformOntology(oacText: string): ParsedSformSummary {
  const sites = extractInstanceBlocks(oacText, ":research/ResearchSite");
  const pillars = extractInstanceBlocks(oacText, ":research/ResearchPillar");
  const themes = extractInstanceBlocks(oacText, ":research/ResearchTheme");
  const evidence = extractInstanceBlocks(oacText, ":research/EvidenceArtifact");
  const gaps = extractInstanceBlocks(oacText, ":research/ResearchGap");
  const bridges = extractInstanceBlocks(oacText, ":research/CrossSiteBridge");

  let pillarWeightSumBp = 0;
  for (const p of pillars) {
    pillarWeightSumBp += captureIntClause(p.body, "strategic-weight-bp");
  }

  const parsedThemes: ParsedSformTheme[] = themes.map((t) => ({
    themeId: t.id,
    themeKey: captureStringClause(t.body, "theme-key"),
    siteId: captureKeywordClause(t.body, "site-ref"),
    pillarId: captureKeywordClause(t.body, "pillar-ref"),
    sufficiencyStatus: captureKeywordClause(t.body, "sufficiency-status"),
    evidenceTier: captureKeywordClause(t.body, "evidence-tier"),
    hasPublicPage: captureBoolClause(t.body, "has-public-page"),
    retiredPremiseDrift: captureBoolClause(t.body, "retired-premise-drift"),
    vmPremise: captureKeywordClause(t.body, "vm-premise"),
  }));

  return {
    siteIds: sites.map((s) => s.id),
    pillarIds: pillars.map((p) => p.id),
    pillarWeightSumBp,
    themes: parsedThemes,
    evidenceIds: evidence.map((e) => e.id),
    gapIds: gaps.map((g) => g.id),
    bridgeIds: bridges.map((b) => b.id),
  };
}

export function verifySformParity(
  dataset: ResearchPortfolioDataset,
  oacText: string,
  oacSourcePath = "lang/research-portfolio-ontology.kotoba",
): SformParityResult {
  const parsed = parseSformOntology(oacText);

  const checkIdSet = (kind: string, sformIds: readonly string[], tsIds: readonly string[]): void => {
    const sSet = new Set(sformIds);
    const tSet = new Set(tsIds);
    if (sformIds.length !== tsIds.length || sSet.size !== tSet.size) {
      throw new ResearchPortfolioValidationError(
        "SFORM_PARITY_MISMATCH",
        `${kind} count mismatch: S-form=${sformIds.length}, OSDK=${tsIds.length}`,
      );
    }
    for (const id of sSet) {
      if (!tSet.has(id)) {
        throw new ResearchPortfolioValidationError(
          "SFORM_PARITY_MISMATCH",
          `${kind} "${id}" present in S-form but missing in OSDK portfolio-data.mts`,
        );
      }
    }
  };

  checkIdSet(
    "ResearchSite",
    parsed.siteIds,
    dataset.sites.map((s) => s.siteId),
  );
  checkIdSet(
    "ResearchPillar",
    parsed.pillarIds,
    dataset.pillars.map((p) => p.pillarId),
  );
  checkIdSet(
    "ResearchTheme",
    parsed.themes.map((t) => t.themeId),
    dataset.themes.map((t) => t.themeId),
  );
  checkIdSet(
    "EvidenceArtifact",
    parsed.evidenceIds,
    dataset.evidenceArtifacts.map((e) => e.evidenceId),
  );
  checkIdSet(
    "ResearchGap",
    parsed.gapIds,
    dataset.gaps.map((g) => g.gapId),
  );
  checkIdSet(
    "CrossSiteBridge",
    parsed.bridgeIds,
    dataset.bridges.map((b) => b.bridgeId),
  );

  const tsThemeById = new Map(dataset.themes.map((t) => [t.themeId, t]));
  for (const st of parsed.themes) {
    const tt = tsThemeById.get(st.themeId);
    if (!tt) {
      throw new ResearchPortfolioValidationError(
        "SFORM_PARITY_MISMATCH",
        `Theme "${st.themeId}" missing in OSDK dataset`,
      );
    }
    if (
      st.themeKey !== tt.themeKey ||
      st.siteId !== tt.siteId ||
      st.pillarId !== tt.pillarId ||
      st.sufficiencyStatus !== tt.sufficiencyStatus ||
      st.evidenceTier !== tt.evidenceTier ||
      st.hasPublicPage !== tt.hasPublicPage ||
      st.retiredPremiseDrift !== tt.retiredPremiseDrift ||
      st.vmPremise !== tt.vmPremise
    ) {
      throw new ResearchPortfolioValidationError(
        "SFORM_PARITY_MISMATCH",
        `Theme "${st.themeId}" field drift between S-form and OSDK dataset`,
      );
    }
  }

  return {
    ok: true,
    oacSourcePath,
    sitesMatched: parsed.siteIds.length,
    pillarsMatched: parsed.pillarIds.length,
    themesMatched: parsed.themes.length,
    evidenceMatched: parsed.evidenceIds.length,
    gapsMatched: parsed.gapIds.length,
    bridgesMatched: parsed.bridgeIds.length,
  };
}

// ============================================================================
// 2. Seven Fail-Closed Invariant Validators
// ============================================================================

function assertNoExcludedScopeText(value: unknown, context: string): void {
  if (typeof value === "string") {
    const lower = value.toLowerCase();
    for (const tok of EXCLUDED_SCOPE_TOKENS) {
      if (lower.includes(tok)) {
        throw new ResearchPortfolioValidationError(
          "SCOPE_OWNED_ORGS_ONLY",
          `Excluded-scope token detected in ${context}`,
        );
      }
    }
    return;
  }
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i++) {
      assertNoExcludedScopeText(value[i], `${context}[${i}]`);
    }
    return;
  }
  if (value !== null && typeof value === "object") {
    for (const [k, v] of Object.entries(value)) {
      assertNoExcludedScopeText(v, `${context}.${k}`);
    }
  }
}

export function validateSchemaAuthorityBoundary(schema: ResearchPortfolioOntologySchema): void {
  for (const act of schema.actionTypes) {
    if (act.authoritySource !== "pure-no-authority" && act.authoritySource !== "host-grant-intersection") {
      throw new ResearchPortfolioValidationError(
        "DATA_IS_NOT_AUTHORITY",
        `Action "${act.apiName}" has illegal authoritySource "${String(act.authoritySource)}"`,
      );
    }
    const isEffectful = act.modes.includes("VALIDATE_AND_EXECUTE");
    if (isEffectful) {
      if (act.authoritySource !== "host-grant-intersection") {
        throw new ResearchPortfolioValidationError(
          "DATA_IS_NOT_AUTHORITY",
          `Effectful action "${act.apiName}" must require authoritySource="host-grant-intersection"`,
        );
      }
      if (!act.receiptRequired) {
        throw new ResearchPortfolioValidationError(
          "DATA_IS_NOT_AUTHORITY",
          `Effectful action "${act.apiName}" must require receiptRequired=true`,
        );
      }
      if (!act.modes.includes("VALIDATE_ONLY")) {
        throw new ResearchPortfolioValidationError(
          "DATA_IS_NOT_AUTHORITY",
          `Effectful action "${act.apiName}" must also support VALIDATE_ONLY`,
        );
      }
      if (act.capabilities.length === 0) {
        throw new ResearchPortfolioValidationError(
          "DATA_IS_NOT_AUTHORITY",
          `Effectful action "${act.apiName}" must declare non-empty capabilities`,
        );
      }
    }
  }
}

export function validatePortfolioDataset(
  dataset: ResearchPortfolioDataset,
  schema: ResearchPortfolioOntologySchema = RESEARCH_PORTFOLIO_OSDK_SCHEMA,
): void {
  // Invariant 7: Data != Authority on ActionContracts
  validateSchemaAuthorityBoundary(schema);

  // Invariant 5: Owned-org scope exclusion across entire dataset
  assertNoExcludedScopeText(dataset, "dataset");

  const siteIds = new Set<string>();
  for (const s of dataset.sites) {
    if (!OWNED_GITHUB_ORGS.has(s.owningOrg)) {
      throw new ResearchPortfolioValidationError(
        "SCOPE_OWNED_ORGS_ONLY",
        `ResearchSite "${s.siteId}" owningOrg "${s.owningOrg}" outside owned GitHub org allowlist`,
      );
    }
    siteIds.add(s.siteId);
  }

  const pillarIds = new Set<string>();
  let pillarWeightSumBp = 0;
  for (const p of dataset.pillars) {
    if (!Number.isInteger(p.strategicWeightBp) || p.strategicWeightBp <= 0) {
      throw new ResearchPortfolioValidationError(
        "PILLAR_WEIGHT_SUM_MISMATCH",
        `Pillar "${p.pillarId}" strategicWeightBp must be a positive integer`,
      );
    }
    pillarWeightSumBp += p.strategicWeightBp;
    pillarIds.add(p.pillarId);
  }
  if (pillarWeightSumBp !== 1000) {
    throw new ResearchPortfolioValidationError(
      "PILLAR_WEIGHT_SUM_MISMATCH",
      `Pillar strategicWeightBp sum is ${pillarWeightSumBp}, expected exact 1000 bp`,
    );
  }

  const themeById = new Map<string, ResearchTheme>();
  for (const t of dataset.themes) {
    if (themeById.has(t.themeId)) {
      throw new ResearchPortfolioValidationError(
        "INVALID_REFERENCE",
        `Duplicate themeId "${t.themeId}"`,
      );
    }
    if (!siteIds.has(t.siteId)) {
      throw new ResearchPortfolioValidationError(
        "INVALID_REFERENCE",
        `Theme "${t.themeId}" references unknown siteId "${t.siteId}"`,
      );
    }
    if (!pillarIds.has(t.pillarId)) {
      throw new ResearchPortfolioValidationError(
        "INVALID_REFERENCE",
        `Theme "${t.themeId}" references unknown pillarId "${t.pillarId}"`,
      );
    }

    // Invariant 5: Owned GitHub orgs & Kotoba Labs Linear prefixes
    for (const repo of t.owningRepos) {
      const org = repo.split("/")[0] ?? "";
      if (!OWNED_GITHUB_ORGS.has(org)) {
        throw new ResearchPortfolioValidationError(
          "SCOPE_OWNED_ORGS_ONLY",
          `Theme "${t.themeId}" references unowned repository "${repo}"`,
        );
      }
    }
    for (const ref of t.linearRefs) {
      const prefix = ref.split("-")[0] ?? "";
      if (!OWNED_LINEAR_PREFIXES.has(prefix)) {
        throw new ResearchPortfolioValidationError(
          "SCOPE_OWNED_ORGS_ONLY",
          `Theme "${t.themeId}" references non-Kotoba-Labs Linear key "${ref}"`,
        );
      }
    }

    // Invariant 2: Missing theme has no public page
    if (
      t.sufficiencyStatus === "missing" &&
      (t.hasPublicPage || (t.publicUrl !== null && t.publicUrl.trim().length > 0))
    ) {
      throw new ResearchPortfolioValidationError(
        "MISSING_THEME_HAS_PUBLIC_PAGE",
        `Missing theme "${t.themeId}" must not declare hasPublicPage=true or non-null publicUrl`,
      );
    }

    // Invariant 3: Sufficient requires defeats disclosed
    if (
      t.sufficiencyStatus === "sufficient" &&
      (t.knownDefeats.length === 0 || t.knownDefeats.some((d) => d.trim().length === 0))
    ) {
      throw new ResearchPortfolioValidationError(
        "SUFFICIENT_MISSING_DEFEATS",
        `Sufficient theme "${t.themeId}" requires non-empty knownDefeats`,
      );
    }

    // Invariant 4: No retired Linux VM premise (ADR-0011)
    if (
      !ALLOWED_VM_PREMISES.has(t.vmPremise) ||
      RETIRED_VM_PREMISE_PATTERNS.some((re) => re.test(t.vmPremise)) ||
      (t.retiredPremiseDrift && t.vmPremise !== "retired-premise-drift") ||
      (t.retiredPremiseDrift && t.sufficiencyStatus === "sufficient") ||
      (!t.retiredPremiseDrift && t.vmPremise === "retired-premise-drift")
    ) {
      throw new ResearchPortfolioValidationError(
        "RETIRED_LINUX_VM_PREMISE",
        `Theme "${t.themeId}" violates ADR-0011 Android OS VM premise rules`,
      );
    }

    themeById.set(t.themeId, t);
  }

  // Group EvidenceArtifacts by theme
  const evidenceByTheme = new Map<string, EvidenceArtifact[]>();
  for (const ev of dataset.evidenceArtifacts) {
    if (!themeById.has(ev.themeId)) {
      throw new ResearchPortfolioValidationError(
        "INVALID_REFERENCE",
        `EvidenceArtifact "${ev.evidenceId}" references unknown themeId "${ev.themeId}"`,
      );
    }
    const list = evidenceByTheme.get(ev.themeId) ?? [];
    list.push(ev);
    evidenceByTheme.set(ev.themeId, list);
  }

  // Invariant 1: No unqualified sufficiency & qualifying evidence defeats
  for (const t of dataset.themes) {
    if (t.sufficiencyStatus === "sufficient") {
      const evs = evidenceByTheme.get(t.themeId) ?? [];
      const qualifiedEvs = evs.filter((e) => e.qualified && QUALIFYING_TIERS.has(e.evidenceTier));
      const disqualifiedEvs = evs.filter((e) => !e.qualified);
      if (qualifiedEvs.length === 0) {
        throw new ResearchPortfolioValidationError(
          "NO_UNQUALIFIED_SUFFICIENCY",
          `Sufficient theme "${t.themeId}" lacks a qualified (e3..e5) EvidenceArtifact`,
        );
      }
      if (disqualifiedEvs.length > 0) {
        throw new ResearchPortfolioValidationError(
          "NO_UNQUALIFIED_SUFFICIENCY",
          `Sufficient theme "${t.themeId}" has disqualified (qualified=false) EvidenceArtifact "${disqualifiedEvs[0]!.evidenceId}"`,
        );
      }
      for (const qev of qualifiedEvs) {
        if (qev.knownDefeats.length === 0 || qev.knownDefeats.some((d) => d.trim().length === 0)) {
          throw new ResearchPortfolioValidationError(
            "SUFFICIENT_MISSING_DEFEATS",
            `Qualifying EvidenceArtifact "${qev.evidenceId}" for sufficient theme "${t.themeId}" must disclose non-empty knownDefeats`,
          );
        }
      }
    }
  }

  // Validate gaps & bridges references + Linear scope
  for (const g of dataset.gaps) {
    if (!themeById.has(g.themeId)) {
      throw new ResearchPortfolioValidationError(
        "INVALID_REFERENCE",
        `ResearchGap "${g.gapId}" references unknown themeId "${g.themeId}"`,
      );
    }
    if (!Number.isInteger(g.effortCost) || g.effortCost <= 0) {
      throw new ResearchPortfolioValidationError(
        "INVALID_REFERENCE",
        `ResearchGap "${g.gapId}" effortCost must be a positive integer`,
      );
    }
    if (!Number.isInteger(g.impactWeight) || g.impactWeight <= 0) {
      throw new ResearchPortfolioValidationError(
        "INVALID_REFERENCE",
        `ResearchGap "${g.gapId}" impactWeight must be a positive integer`,
      );
    }
    for (const ref of g.linearRefs) {
      const prefix = ref.split("-")[0] ?? "";
      if (!OWNED_LINEAR_PREFIXES.has(prefix)) {
        throw new ResearchPortfolioValidationError(
          "SCOPE_OWNED_ORGS_ONLY",
          `ResearchGap "${g.gapId}" references non-Kotoba-Labs Linear key "${ref}"`,
        );
      }
    }
  }

  for (const b of dataset.bridges) {
    if (!themeById.has(b.sourceThemeId) || !themeById.has(b.targetThemeId)) {
      throw new ResearchPortfolioValidationError(
        "INVALID_REFERENCE",
        `CrossSiteBridge "${b.bridgeId}" references unknown themeId`,
      );
    }
  }

  // Invariant 6: DAG acyclic check on dependsOnTheme (Kahn's algorithm)
  const inDeg = new Map<string, number>();
  const children = new Map<string, string[]>();
  for (const t of dataset.themes) {
    inDeg.set(t.themeId, t.dependsOnTheme.length);
    for (const dep of t.dependsOnTheme) {
      if (!themeById.has(dep)) {
        throw new ResearchPortfolioValidationError(
          "INVALID_REFERENCE",
          `Theme "${t.themeId}" depends on unknown themeId "${dep}"`,
        );
      }
      const list = children.get(dep) ?? [];
      list.push(t.themeId);
      children.set(dep, list);
    }
  }

  const queue: string[] = [];
  for (const [id, deg] of inDeg) {
    if (deg === 0) queue.push(id);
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

  if (visited !== dataset.themes.length) {
    throw new ResearchPortfolioValidationError(
      "DAG_CYCLE_DETECTED",
      `ResearchTheme dependsOnTheme graph contains a cycle (visited ${visited} of ${dataset.themes.length})`,
    );
  }
}

// ============================================================================
// 3. Deterministic Maturity & TOC / Dijkstra Dependency-Weighted Ranking
// ============================================================================

export function themeMaturityBp(theme: ResearchTheme): number {
  if (theme.sufficiencyStatus === "sufficient") return 10000;
  if (theme.sufficiencyStatus === "missing") return 0;
  const base =
    theme.evidenceTier === "e2" ? 3500 : theme.evidenceTier === "e1" ? 2000 : 1000;
  return theme.retiredPremiseDrift ? Math.min(base, 1500) : base;
}

function severityBonus(sev: GapSeverity): number {
  switch (sev) {
    case "critical":
      return 300;
    case "high":
      return 150;
    case "medium":
      return 50;
    case "low":
      return 0;
  }
}

function waveOrder(wave: TargetWave): number {
  switch (wave) {
    case "wave-1":
      return 1;
    case "wave-2":
      return 2;
    case "wave-3":
      return 3;
  }
}

function computeThemeDagMetrics(
  themes: readonly ResearchTheme[],
  gaps: readonly ResearchGap[],
): {
  downstreamCount: Map<string, number>;
  prerequisiteDepth: Map<string, number>;
  cumulativePrerequisiteEffort: Map<string, number>;
} {
  const children = new Map<string, string[]>();
  const themeById = new Map<string, ResearchTheme>();
  for (const t of themes) {
    themeById.set(t.themeId, t);
    for (const dep of t.dependsOnTheme) {
      const list = children.get(dep) ?? [];
      list.push(t.themeId);
      children.set(dep, list);
    }
  }

  // Per-theme base gap effort (minimum gap effort attached to that theme, or 0 if already sufficient / no gap)
  const themeEffort = new Map<string, number>();
  for (const g of gaps) {
    const cur = themeEffort.get(g.themeId);
    if (cur === undefined || g.effortCost < cur) {
      themeEffort.set(g.themeId, g.effortCost);
    }
  }

  // Transitive downstream dependents count (BFS per node on reversed edges)
  const downstreamCount = new Map<string, number>();
  for (const t of themes) {
    const seen = new Set<string>();
    const stack = [...(children.get(t.themeId) ?? [])];
    while (stack.length > 0) {
      const next = stack.pop()!;
      if (seen.has(next)) continue;
      seen.add(next);
      for (const ch of children.get(next) ?? []) {
        if (!seen.has(ch)) stack.push(ch);
      }
    }
    downstreamCount.set(t.themeId, seen.size);
  }

  // Shortest prerequisite depth & cumulative prerequisite effort via topological DP (exact on DAG)
  const depthMemo = new Map<string, number>();
  const effortMemo = new Map<string, number>();

  const getDepth = (id: string): number => {
    const cached = depthMemo.get(id);
    if (cached !== undefined) return cached;
    const t = themeById.get(id)!;
    if (t.dependsOnTheme.length === 0) {
      depthMemo.set(id, 0);
      return 0;
    }
    let maxParent = 0;
    for (const dep of t.dependsOnTheme) {
      maxParent = Math.max(maxParent, 1 + getDepth(dep));
    }
    depthMemo.set(id, maxParent);
    return maxParent;
  };

  const getCumPrereqEffort = (id: string): number => {
    const cached = effortMemo.get(id);
    if (cached !== undefined) return cached;
    const t = themeById.get(id)!;
    if (t.dependsOnTheme.length === 0) {
      effortMemo.set(id, 0);
      return 0;
    }
    // Shortest-path prerequisite effort to unblock this theme's unmet dependencies
    let sumUnmet = 0;
    for (const dep of t.dependsOnTheme) {
      const depTheme = themeById.get(dep)!;
      if (depTheme.sufficiencyStatus !== "sufficient") {
        sumUnmet += (themeEffort.get(dep) ?? 5) + getCumPrereqEffort(dep);
      }
    }
    effortMemo.set(id, sumUnmet);
    return sumUnmet;
  };

  for (const t of themes) {
    getDepth(t.themeId);
    getCumPrereqEffort(t.themeId);
  }

  return {
    downstreamCount,
    prerequisiteDepth: depthMemo,
    cumulativePrerequisiteEffort: effortMemo,
  };
}

export function computeResearchPortfolioReport(
  dataset: ResearchPortfolioDataset,
  oacText: string,
  schema: ResearchPortfolioOntologySchema = RESEARCH_PORTFOLIO_OSDK_SCHEMA,
): ComputedPortfolioReport {
  validatePortfolioDataset(dataset, schema);
  const sformParity = verifySformParity(dataset, oacText, schema.oacSourcePath);

  const countByStatus = (items: readonly ResearchTheme[]): Record<SufficiencyStatus, number> => {
    let sufficient = 0;
    let insufficient = 0;
    let missing = 0;
    for (const t of items) {
      if (t.sufficiencyStatus === "sufficient") sufficient++;
      else if (t.sufficiencyStatus === "insufficient") insufficient++;
      else missing++;
    }
    return { sufficient, insufficient, missing };
  };

  const avgMaturityBp = (items: readonly ResearchTheme[]): number => {
    if (items.length === 0) return 0;
    const total = items.reduce((acc, t) => acc + themeMaturityBp(t), 0);
    return Math.round(total / items.length);
  };

  const perSite: SitePortfolioSummary[] = dataset.sites.map((site) => {
    const siteThemes = dataset.themes.filter((t) => t.siteId === site.siteId);
    const counts = countByStatus(siteThemes);
    return {
      siteId: site.siteId,
      displayName: site.displayName,
      siteDomain: site.siteDomain,
      hasResearchIndex: site.hasResearchIndex,
      sufficient: counts.sufficient,
      insufficient: counts.insufficient,
      missing: counts.missing,
      total: siteThemes.length,
      publicPageCount: siteThemes.filter((t) => t.hasPublicPage).length,
      retiredPremiseDriftCount: siteThemes.filter((t) => t.retiredPremiseDrift).length,
      maturityBp: avgMaturityBp(siteThemes),
    };
  });

  const perPillar: PillarPortfolioSummary[] = dataset.pillars.map((pillar) => {
    const pThemes = dataset.themes.filter((t) => t.pillarId === pillar.pillarId);
    const counts = countByStatus(pThemes);
    return {
      pillarId: pillar.pillarId,
      pillarCode: pillar.pillarCode,
      displayName: pillar.displayName,
      strategicWeightBp: pillar.strategicWeightBp,
      sufficient: counts.sufficient,
      insufficient: counts.insufficient,
      missing: counts.missing,
      total: pThemes.length,
      awaiCount: pThemes.filter((t) => t.siteId === "site/awai-network").length,
      kotobaCount: pThemes.filter((t) => t.siteId === "site/kotoba-lang-org").length,
      maturityBp: avgMaturityBp(pThemes),
    };
  });

  const linkedBridges = dataset.bridges.filter((b) => b.bridgeStatus === "linked").length;
  const partialBridges = dataset.bridges.filter((b) => b.bridgeStatus === "partial").length;
  const disconnectedBridges = dataset.bridges.filter((b) => b.bridgeStatus === "disconnected").length;
  const totalBridges = dataset.bridges.length;

  const bridgeCoverage: CrossSiteBridgeSummary = {
    totalBridges,
    linked: linkedBridges,
    partial: partialBridges,
    disconnected: disconnectedBridges,
    linkedBp: totalBridges > 0 ? Math.round((linkedBridges * 10000) / totalBridges) : 0,
    activeOrPartialBp:
      totalBridges > 0 ? Math.round(((linkedBridges + partialBridges) * 10000) / totalBridges) : 0,
  };

  const { downstreamCount, prerequisiteDepth, cumulativePrerequisiteEffort } = computeThemeDagMetrics(
    dataset.themes,
    dataset.gaps,
  );
  const themeById = new Map(dataset.themes.map((t) => [t.themeId, t]));

  const scoreGap = (g: ResearchGap): Omit<RankedResearchGap, "rank"> => {
    const t = themeById.get(g.themeId)!;
    const downstream = downstreamCount.get(g.themeId) ?? 0;
    const depth = prerequisiteDepth.get(g.themeId) ?? 0;
    const cumPrereq = cumulativePrerequisiteEffort.get(g.themeId) ?? 0;
    const tocLeverageScore =
      g.impactWeight * (10 + 3 * downstream) +
      (g.retiredPremiseDrift ? 150 : 0) +
      severityBonus(g.severity);
    const effectiveCost = g.effortCost + Math.round(cumPrereq * 0.5);
    const dijkstraPriorityScore = Math.round((tocLeverageScore * 100) / Math.max(effectiveCost, 1));
    return {
      gapId: g.gapId,
      displayName: g.displayName,
      themeId: g.themeId,
      themeKey: t.themeKey,
      siteId: t.siteId,
      pillarId: t.pillarId,
      gapKind: g.gapKind,
      severity: g.severity,
      targetWave: g.targetWave,
      engineeringControllable: g.engineeringControllable,
      requiresOwner: g.requiresOwner,
      retiredPremiseDrift: g.retiredPremiseDrift,
      effortCost: g.effortCost,
      impactWeight: g.impactWeight,
      downstreamDependents: downstream,
      prerequisiteDepth: depth,
      cumulativePrerequisiteEffort: cumPrereq,
      tocLeverageScore,
      dijkstraPriorityScore,
      linearRefs: g.linearRefs,
    };
  };

  const sortScored = (items: readonly Omit<RankedResearchGap, "rank">[]): RankedResearchGap[] =>
    [...items]
      .sort(
        (a, b) =>
          waveOrder(a.targetWave) - waveOrder(b.targetWave) ||
          b.dijkstraPriorityScore - a.dijkstraPriorityScore ||
          b.tocLeverageScore - a.tocLeverageScore ||
          a.gapId.localeCompare(b.gapId),
      )
      .map((item, idx) => ({ rank: idx + 1, ...item }));

  const scoredAll = dataset.gaps.map(scoreGap);
  const engineeringControllableRanking = sortScored(
    scoredAll.filter((g) => g.engineeringControllable && !g.requiresOwner),
  );
  const requiresOwnerRanking = sortScored(scoredAll.filter((g) => g.requiresOwner));

  const overallCounts = countByStatus(dataset.themes);
  const pillarWeightSumBp = dataset.pillars.reduce((acc, p) => acc + p.strategicWeightBp, 0);

  return {
    schemaVersion: dataset.schemaVersion,
    asOf: dataset.asOf,
    scoringModel: {
      sufficientBp: 10000,
      insufficientByTierBp: {
        e2: 3500,
        e1: 2000,
        e0: 1000,
        retiredPremiseDriftCapBp: 1500,
      },
      missingBp: 0,
    },
    totals: {
      sites: dataset.sites.length,
      pillars: dataset.pillars.length,
      pillarWeightSumBp,
      themes: dataset.themes.length,
      sufficient: overallCounts.sufficient,
      insufficient: overallCounts.insufficient,
      missing: overallCounts.missing,
      evidenceArtifacts: dataset.evidenceArtifacts.length,
      gaps: dataset.gaps.length,
      engineeringControllableGaps: engineeringControllableRanking.length,
      requiresOwnerGaps: requiresOwnerRanking.length,
      bridges: dataset.bridges.length,
      overallMaturityBp: avgMaturityBp(dataset.themes),
    },
    sformParity,
    perSite,
    perPillar,
    bridgeCoverage,
    waveSummary: {
      wave1Gaps: dataset.gaps.filter((g) => g.targetWave === "wave-1").length,
      wave2Gaps: dataset.gaps.filter((g) => g.targetWave === "wave-2").length,
      wave3Gaps: dataset.gaps.filter((g) => g.targetWave === "wave-3").length,
    },
    engineeringControllableRanking,
    requiresOwnerRanking,
  };
}

// ============================================================================
// 4. CLI Entrypoint (--write | --check | --json | summary)
// ============================================================================

function main(): void {
  const here = dirname(fileURLToPath(import.meta.url));
  const repoRoot = join(here, "../..");
  const oacPath = join(repoRoot, RESEARCH_PORTFOLIO_OSDK_SCHEMA.oacSourcePath);
  const computedPath = join(here, "computed.json");

  const oacText = readFileSync(oacPath, "utf8");
  const report = computeResearchPortfolioReport(RESEARCH_PORTFOLIO_DATASET, oacText);
  const serialized = `${JSON.stringify(report, null, 2)}\n`;

  const args = new Set(process.argv.slice(2));

  if (args.has("--write")) {
    writeFileSync(computedPath, serialized, "utf8");
    console.log(
      `WROTE docs/research-portfolio-osdk/computed.json (themes=${report.totals.themes}, sformParity=${report.sformParity.themesMatched}/${report.totals.themes}, overallMaturityBp=${report.totals.overallMaturityBp})`,
    );
    return;
  }

  if (args.has("--check")) {
    if (!existsSync(computedPath)) {
      throw new ResearchPortfolioValidationError(
        "COMPUTED_JSON_DRIFT",
        `Missing docs/research-portfolio-osdk/computed.json — run with --write first`,
      );
    }
    const existing = readFileSync(computedPath, "utf8");
    if (existing !== serialized) {
      throw new ResearchPortfolioValidationError(
        "COMPUTED_JSON_DRIFT",
        `docs/research-portfolio-osdk/computed.json drifted from deterministic compute.mts output`,
      );
    }
    console.log(
      `OK research-portfolio-osdk --check: 0 errors, 0 drift, ${report.sformParity.themesMatched}/${report.totals.themes} S-form parity (awai=${report.perSite[0]!.sufficient}/${report.perSite[0]!.insufficient}/${report.perSite[0]!.missing} [${report.perSite[0]!.maturityBp} bp], kotoba=${report.perSite[1]!.sufficient}/${report.perSite[1]!.insufficient}/${report.perSite[1]!.missing} [${report.perSite[1]!.maturityBp} bp])`,
    );
    return;
  }

  if (args.has("--json")) {
    process.stdout.write(serialized);
    return;
  }

  console.log(`Research Portfolio OSDK Report (as-of ${report.asOf})`);
  console.log(
    `S-Form Parity: ${report.sformParity.sitesMatched} sites, ${report.sformParity.pillarsMatched} pillars, ${report.sformParity.themesMatched}/${report.totals.themes} themes`,
  );
  for (const s of report.perSite) {
    console.log(
      `  - ${s.siteDomain}: sufficient=${s.sufficient}, insufficient=${s.insufficient}, missing=${s.missing}, maturityBp=${s.maturityBp}, drift=${s.retiredPremiseDriftCount}`,
    );
  }
  console.log(
    `Bridges: ${report.bridgeCoverage.totalBridges} total (linked=${report.bridgeCoverage.linked}, partial=${report.bridgeCoverage.partial}, disconnected=${report.bridgeCoverage.disconnected})`,
  );
  console.log("Top 5 Engineering-Controllable Gaps (TOC/Dijkstra):");
  for (const g of report.engineeringControllableRanking.slice(0, 5)) {
    console.log(
      `  #${g.rank} [${g.targetWave}] ${g.gapId} (priority=${g.dijkstraPriorityScore}, effort=${g.effortCost}, downstream=${g.downstreamDependents})`,
    );
  }
  console.log("Owner-Gated Gaps (requiresOwner: true):");
  for (const g of report.requiresOwnerRanking) {
    console.log(
      `  #${g.rank} [${g.targetWave}] ${g.gapId} (priority=${g.dijkstraPriorityScore}, effort=${g.effortCost})`,
    );
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main();
}
