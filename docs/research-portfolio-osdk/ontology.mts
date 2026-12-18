// Palantir OSDK-aligned TypeScript Ontology for the awai.network & kotoba-lang.org
// Research Portfolio Gap Analysis (item:1101).
//
// Zero external runtime dependencies: runnable directly under Node 22/26 native
// TypeScript stripping (`node docs/research-portfolio-osdk/compute.mts --check`).
// 1:1 isomorphic to canonical Kotoba S-form SSOT:
//   lang/research-portfolio-ontology.kotoba (kotoba/oac/v1).
//
// Security & Governance Boundaries:
//   - Data != Authority: declaring themes, gaps, or OSDK actions confers zero
//     execution, publication, deployment, budget, or qualification authority.
//   - Owned Orgs Only: kotoba-lang, network-awai, cloud-itonami, com-junkawasaki
//     (Kotoba Labs Linear workspace: AWAI / KOTOBA / JUN only).
//   - ADR-0011 Compliance: all VMs assume Android OS (awai-vm-android / Cuttlefish).
//     Retired Linux/NixOS guest VM statements are flagged as retiredPremiseDrift.

export type SiteId = "site/awai-network" | "site/kotoba-lang-org";

export type PillarId =
  | "pillar/storage-and-data-layouts"
  | "pillar/benchmarks-and-methodology"
  | "pillar/runtime-and-sandboxes"
  | "pillar/ontology-and-type-systems"
  | "pillar/languages-compilers-and-safety"
  | "pillar/security-capabilities-and-pqc"
  | "pillar/os-and-virtualization"
  | "pillar/consensus-network-and-transport"
  | "pillar/agents-mcp-and-decision-governance"
  | "pillar/models-and-distributed-inference"
  | "pillar/physical-ai-and-edge-economics"
  | "pillar/economy-society-and-epistemics";

export type SufficiencyStatus = "sufficient" | "insufficient" | "missing";

export type EvidenceTier = "e0" | "e1" | "e2" | "e3" | "e4" | "e5";

export type VmPremise = "not-applicable" | "awai-vm-android" | "retired-premise-drift";

export type GapKind =
  | "publication-missing"
  | "benchmark-disqualified"
  | "plan-stub-unmeasured"
  | "missing-research-track"
  | "retired-premise-drift"
  | "cross-site-disconnected"
  | "formal-proof-missing"
  | "owner-approval-or-audit-pending";

export type GapSeverity = "critical" | "high" | "medium" | "low";

export type TargetWave = "wave-1" | "wave-2" | "wave-3";

export type BridgeStatus = "linked" | "partial" | "disconnected";

export type BridgeDirection = "kotoba-to-awai" | "awai-to-kotoba" | "bidirectional";

export type OwnedGitHubOrg =
  | "kotoba-lang"
  | "network-awai"
  | "cloud-itonami"
  | "com-junkawasaki";

export interface OsdkPropertyDef {
  readonly type: "string" | "integer" | "boolean" | "string[]";
  readonly required: boolean;
  readonly description: string;
}

export interface OsdkObjectTypeDef {
  readonly apiName: string;
  readonly oacClass: string;
  readonly displayName: string;
  readonly pluralDisplayName: string;
  readonly primaryKeyPropertyApiName: string;
  readonly titlePropertyApiName: string;
  readonly properties: Readonly<Record<string, OsdkPropertyDef>>;
}

export interface OsdkLinkTypeDef {
  readonly apiName: string;
  readonly oacRelation: string;
  readonly oneObjectApiName: string;
  readonly toManyObjectApiName: string;
  readonly manyForeignKeyProperty: string;
  readonly description: string;
}

export interface OsdkActionTypeDef {
  readonly apiName: string;
  readonly oacAction: string;
  readonly displayName: string;
  readonly modes: readonly ("VALIDATE_ONLY" | "VALIDATE_AND_EXECUTE")[];
  readonly authoritySource: "pure-no-authority" | "host-grant-intersection";
  readonly receiptRequired: boolean;
  readonly capabilities: readonly string[];
  readonly description: string;
}

export interface ResearchInvariantSpec {
  readonly invariantId: string;
  readonly oacCode: string;
  readonly layer: "L1";
  readonly severity: "reject";
  readonly description: string;
}

export interface ResearchSite {
  readonly siteId: SiteId;
  readonly displayName: string;
  readonly siteDomain: string;
  readonly owningOrg: OwnedGitHubOrg;
  readonly researchIndexUrl: string;
  readonly hasResearchIndex: boolean;
  readonly asOfDate: string;
  readonly siteSummary: string;
}

export interface ResearchPillar {
  readonly pillarId: PillarId;
  readonly pillarCode: string;
  readonly displayName: string;
  readonly strategicWeightBp: number;
  readonly pillarSummary: string;
}

export interface ResearchTheme {
  readonly themeId: string; // e.g. "theme/awai-yataverse-storage" (matches S-form keyword without leading ':')
  readonly themeKey: string; // e.g. "awai:yataverse-storage"
  readonly displayName: string;
  readonly siteId: SiteId;
  readonly pillarId: PillarId;
  readonly sufficiencyStatus: SufficiencyStatus;
  readonly evidenceTier: EvidenceTier;
  readonly hasPublicPage: boolean;
  readonly publicUrl: string | null;
  readonly retiredPremiseDrift: boolean;
  readonly vmPremise: VmPremise;
  readonly owningRepos: readonly string[];
  readonly linearRefs: readonly string[];
  readonly observedDate: string;
  readonly knownDefeats: readonly string[];
  readonly dependsOnTheme: readonly string[]; // themeIds
  readonly themeSummary: string;
}

export interface EvidenceArtifact {
  readonly evidenceId: string;
  readonly displayName: string;
  readonly themeId: string;
  readonly evidenceTier: EvidenceTier;
  readonly qualified: boolean;
  readonly observedDate: string;
  readonly sourceRef: string;
  readonly knownDefeats: readonly string[];
  readonly evidenceSummary: string;
}

export interface ResearchGap {
  readonly gapId: string;
  readonly displayName: string;
  readonly themeId: string;
  readonly gapKind: GapKind;
  readonly severity: GapSeverity;
  readonly targetWave: TargetWave;
  readonly engineeringControllable: boolean;
  readonly requiresOwner: boolean;
  readonly retiredPremiseDrift: boolean;
  readonly effortCost: number;
  readonly impactWeight: number;
  readonly linearRefs: readonly string[];
  readonly gapSummary: string;
  readonly exitGate: string;
}

export interface CrossSiteBridge {
  readonly bridgeId: string;
  readonly displayName: string;
  readonly sourceThemeId: string;
  readonly targetThemeId: string;
  readonly bridgeStatus: BridgeStatus;
  readonly bridgeDirection: BridgeDirection;
  readonly bridgeSummary: string;
}

export interface ResearchPortfolioDataset {
  readonly schemaVersion: "kotoba.research-portfolio-osdk/v1";
  readonly asOf: string;
  readonly sites: readonly ResearchSite[];
  readonly pillars: readonly ResearchPillar[];
  readonly themes: readonly ResearchTheme[];
  readonly evidenceArtifacts: readonly EvidenceArtifact[];
  readonly gaps: readonly ResearchGap[];
  readonly bridges: readonly CrossSiteBridge[];
}

export interface ResearchPortfolioOntologySchema {
  readonly schemaVersion: "kotoba.research-portfolio-osdk/v1";
  readonly oacSourcePath: "lang/research-portfolio-ontology.kotoba";
  readonly asOf: string;
  readonly typedCidKinds: readonly string[];
  readonly objectTypes: Readonly<Record<string, OsdkObjectTypeDef>>;
  readonly linkTypes: readonly OsdkLinkTypeDef[];
  readonly actionTypes: readonly OsdkActionTypeDef[];
  readonly invariants: readonly ResearchInvariantSpec[];
}

const reqStr = (description: string): OsdkPropertyDef => ({ type: "string", required: true, description });
const optStr = (description: string): OsdkPropertyDef => ({ type: "string", required: false, description });
const reqInt = (description: string): OsdkPropertyDef => ({ type: "integer", required: true, description });
const reqBool = (description: string): OsdkPropertyDef => ({ type: "boolean", required: true, description });
const reqStrArr = (description: string): OsdkPropertyDef => ({ type: "string[]", required: true, description });

export const RESEARCH_PORTFOLIO_OSDK_SCHEMA: ResearchPortfolioOntologySchema = {
  schemaVersion: "kotoba.research-portfolio-osdk/v1",
  oacSourcePath: "lang/research-portfolio-ontology.kotoba",
  asOf: "2026-12-16",
  typedCidKinds: [":cid/research-theme", ":cid/research-gap", ":cid/research-snapshot"],
  objectTypes: {
    ResearchSite: {
      apiName: "ResearchSite",
      oacClass: ":research/ResearchSite",
      displayName: "Research Site",
      pluralDisplayName: "Research Sites",
      primaryKeyPropertyApiName: "siteId",
      titlePropertyApiName: "displayName",
      properties: {
        siteId: reqStr("Canonical site identifier (site/awai-network | site/kotoba-lang-org)"),
        displayName: reqStr("Human-readable site name"),
        siteDomain: reqStr("Public domain name"),
        owningOrg: reqStr("Allowlisted owning GitHub organization"),
        researchIndexUrl: reqStr("Canonical /research/ index URL"),
        hasResearchIndex: reqBool("Observed reachability of /research/ index page"),
        asOfDate: reqStr("ISO-8601 observation date"),
        siteSummary: reqStr("Observed site research summary"),
      },
    },
    ResearchPillar: {
      apiName: "ResearchPillar",
      oacClass: ":research/ResearchPillar",
      displayName: "Research Pillar",
      pluralDisplayName: "Research Pillars",
      primaryKeyPropertyApiName: "pillarId",
      titlePropertyApiName: "displayName",
      properties: {
        pillarId: reqStr("Canonical pillar identifier"),
        pillarCode: reqStr("P01..P12 pillar code"),
        displayName: reqStr("Human-readable pillar title"),
        strategicWeightBp: reqInt("Basis-point strategic weight; 12 pillars sum to 1000 bp"),
        pillarSummary: reqStr("Pillar scope description"),
      },
    },
    ResearchTheme: {
      apiName: "ResearchTheme",
      oacClass: ":research/ResearchTheme",
      displayName: "Research Theme",
      pluralDisplayName: "Research Themes",
      primaryKeyPropertyApiName: "themeId",
      titlePropertyApiName: "displayName",
      properties: {
        themeId: reqStr("Canonical OaC keyword identifier without leading colon"),
        themeKey: reqStr("Canonical colon-delimited theme key (e.g. awai:yataverse-storage)"),
        displayName: reqStr("Theme title"),
        siteId: reqStr("Owning ResearchSite identifier"),
        pillarId: reqStr("Owning ResearchPillar identifier"),
        sufficiencyStatus: reqStr("sufficient | insufficient | missing"),
        evidenceTier: reqStr("e0 | e1 | e2 | e3 | e4 | e5"),
        hasPublicPage: reqBool("True if a live public page exists on the owning site"),
        publicUrl: optStr("Observed live public URL; MUST be null for missing themes"),
        retiredPremiseDrift: reqBool("True when live page states retired Linux/NixOS guest VM premise (ADR-0011)"),
        vmPremise: reqStr("not-applicable | awai-vm-android | retired-premise-drift"),
        owningRepos: reqStrArr("Allowlisted owned-org repositories"),
        linearRefs: reqStrArr("Kotoba Labs Linear issue keys (AWAI / KOTOBA / JUN only)"),
        observedDate: reqStr("ISO-8601 observation date"),
        knownDefeats: reqStrArr("Explicitly disclosed defeats and boundary limits"),
        dependsOnTheme: reqStrArr("Prerequisite themeIds forming an acyclic DAG"),
        themeSummary: reqStr("Observed status and limits summary"),
      },
    },
    EvidenceArtifact: {
      apiName: "EvidenceArtifact",
      oacClass: ":research/EvidenceArtifact",
      displayName: "Evidence Artifact",
      pluralDisplayName: "Evidence Artifacts",
      primaryKeyPropertyApiName: "evidenceId",
      titlePropertyApiName: "displayName",
      properties: {
        evidenceId: reqStr("Canonical evidence identifier"),
        displayName: reqStr("Artifact title"),
        themeId: reqStr("Target ResearchTheme identifier"),
        evidenceTier: reqStr("e0..e5 tier"),
        qualified: reqBool("True only when measurement/spec passed qualification gates"),
        observedDate: reqStr("ISO-8601 observation date"),
        sourceRef: reqStr("Exact observed repo/PR/site path"),
        knownDefeats: reqStrArr("Explicit defeats or boundary disclosures"),
        evidenceSummary: reqStr("Measured values or normative summary"),
      },
    },
    ResearchGap: {
      apiName: "ResearchGap",
      oacClass: ":research/ResearchGap",
      displayName: "Research Gap",
      pluralDisplayName: "Research Gaps",
      primaryKeyPropertyApiName: "gapId",
      titlePropertyApiName: "displayName",
      properties: {
        gapId: reqStr("Canonical gap identifier"),
        displayName: reqStr("Actionable gap title"),
        themeId: reqStr("Primary ResearchTheme identifier"),
        gapKind: reqStr("Categorized gap root cause"),
        severity: reqStr("critical | high | medium | low"),
        targetWave: reqStr("wave-1 | wave-2 | wave-3"),
        engineeringControllable: reqBool("True when autonomously closable via PR/CI/benchmarks"),
        requiresOwner: reqBool("True when closing requires owner approval, physical hardware, or external audit"),
        retiredPremiseDrift: reqBool("True if gap remediates retired Linux/NixOS VM premise drift"),
        effortCost: reqInt("Positive integer effort estimate for Dijkstra ranking"),
        impactWeight: reqInt("Positive integer TOC impact weight"),
        linearRefs: reqStrArr("Kotoba Labs Linear issue keys"),
        gapSummary: reqStr("Grounded gap diagnosis"),
        exitGate: reqStr("Objective verification gate"),
      },
    },
    CrossSiteBridge: {
      apiName: "CrossSiteBridge",
      oacClass: ":research/CrossSiteBridge",
      displayName: "Cross-Site Bridge",
      pluralDisplayName: "Cross-Site Bridges",
      primaryKeyPropertyApiName: "bridgeId",
      titlePropertyApiName: "displayName",
      properties: {
        bridgeId: reqStr("Canonical bridge identifier"),
        displayName: reqStr("Bridge title"),
        sourceThemeId: reqStr("Source ResearchTheme identifier"),
        targetThemeId: reqStr("Target ResearchTheme identifier"),
        bridgeStatus: reqStr("linked | partial | disconnected"),
        bridgeDirection: reqStr("kotoba-to-awai | awai-to-kotoba | bidirectional"),
        bridgeSummary: reqStr("Observed cross-site alignment or disconnect"),
      },
    },
  },
  linkTypes: [
    {
      apiName: "belongsToSite",
      oacRelation: ":research/belongs-to-site",
      oneObjectApiName: "ResearchSite",
      toManyObjectApiName: "ResearchTheme",
      manyForeignKeyProperty: "siteId",
      description: "Assigns each ResearchTheme to awai.network or kotoba-lang.org.",
    },
    {
      apiName: "inPillar",
      oacRelation: ":research/in-pillar",
      oneObjectApiName: "ResearchPillar",
      toManyObjectApiName: "ResearchTheme",
      manyForeignKeyProperty: "pillarId",
      description: "Groups each ResearchTheme under one of the 12 ResearchPillars.",
    },
    {
      apiName: "supportedBy",
      oacRelation: ":research/supported-by",
      oneObjectApiName: "ResearchTheme",
      toManyObjectApiName: "EvidenceArtifact",
      manyForeignKeyProperty: "themeId",
      description: "Links a ResearchTheme to observed EvidenceArtifacts.",
    },
    {
      apiName: "hasGap",
      oacRelation: ":research/has-gap",
      oneObjectApiName: "ResearchTheme",
      toManyObjectApiName: "ResearchGap",
      manyForeignKeyProperty: "themeId",
      description: "Links a ResearchTheme to prioritized ResearchGap records.",
    },
    {
      apiName: "bridgesTo",
      oacRelation: ":research/bridges-to",
      oneObjectApiName: "ResearchTheme",
      toManyObjectApiName: "CrossSiteBridge",
      manyForeignKeyProperty: "sourceThemeId",
      description: "Connects counterpart themes across awai.network and kotoba-lang.org.",
    },
    {
      apiName: "dependsOnTheme",
      oacRelation: ":research/depends-on-theme",
      oneObjectApiName: "ResearchTheme",
      toManyObjectApiName: "ResearchTheme",
      manyForeignKeyProperty: "dependsOnTheme",
      description: "Acyclic dependency DAG across ResearchThemes.",
    },
  ],
  actionTypes: [
    {
      apiName: "RegisterResearchTheme",
      oacAction: ":research/RegisterResearchTheme",
      displayName: "Register Research Theme",
      modes: ["VALIDATE_ONLY", "VALIDATE_AND_EXECUTE"],
      authoritySource: "host-grant-intersection",
      receiptRequired: true,
      capabilities: ["host/research-portfolio-write", "host/ledger-append"],
      description: "Registers a new ResearchTheme under owned-org scope, ADR-0011, and acyclic DAG guards.",
    },
    {
      apiName: "RecordEvidenceArtifact",
      oacAction: ":research/RecordEvidenceArtifact",
      displayName: "Record Evidence Artifact",
      modes: ["VALIDATE_ONLY", "VALIDATE_AND_EXECUTE"],
      authoritySource: "host-grant-intersection",
      receiptRequired: true,
      capabilities: ["host/research-evidence-write", "host/ledger-append"],
      description: "Records an observed EvidenceArtifact with explicit qualified flag and defeat disclosures.",
    },
    {
      apiName: "EvaluateSufficiencyAndGaps",
      oacAction: ":research/EvaluateSufficiencyAndGaps",
      displayName: "Evaluate Sufficiency & Gaps",
      modes: ["VALIDATE_ONLY"],
      authoritySource: "pure-no-authority",
      receiptRequired: false,
      capabilities: [],
      description: "Pure deterministic evaluator computing per-site/per-pillar maturityBp and TOC/Dijkstra gap rankings. Confers zero authority.",
    },
    {
      apiName: "ProposeResearchPublication",
      oacAction: ":research/ProposeResearchPublication",
      displayName: "Propose Research Publication",
      modes: ["VALIDATE_ONLY", "VALIDATE_AND_EXECUTE"],
      authoritySource: "host-grant-intersection",
      receiptRequired: true,
      capabilities: ["host/research-publication-propose", "host/ledger-append"],
      description: "Emits a proposal-only publication receipt; reversible owned-site publications on existing routes follow handan-deploy-policy.mts / KOTOBA-160 (requiresOwner: false), while DNS or custom-domain cutovers stay requiresOwner: true.",
    },
  ],
  invariants: [
    {
      invariantId: "noUnqualifiedSufficiency",
      oacCode: ":research/no-unqualified-sufficiency",
      layer: "L1",
      severity: "reject",
      description: "Sufficient themes must have >= 1 qualified (e3..e5) EvidenceArtifact and zero disqualified (qualified=false) artifacts.",
    },
    {
      invariantId: "missingThemeHasNoPublicPage",
      oacCode: ":research/missing-theme-has-no-public-page",
      layer: "L1",
      severity: "reject",
      description: "Missing themes must keep hasPublicPage=false and publicUrl=null.",
    },
    {
      invariantId: "sufficientRequiresDefeatsDisclosed",
      oacCode: ":research/sufficient-requires-defeats-disclosed",
      layer: "L1",
      severity: "reject",
      description: "Every sufficient theme and its qualifying evidence artifacts must disclose non-empty knownDefeats.",
    },
    {
      invariantId: "noRetiredLinuxVmPremise",
      oacCode: ":research/no-retired-linux-vm-premise",
      layer: "L1",
      severity: "reject",
      description: "ADR-0011: VMs assume awai-vm-android; retired Linux/NixOS guest VM drift must be explicitly flagged and never marked sufficient.",
    },
    {
      invariantId: "scopeOwnedOrgsOnly",
      oacCode: ":research/scope-owned-orgs-only",
      layer: "L1",
      severity: "reject",
      description: "All repos, Linear refs, and metadata must remain strictly within owned orgs and Kotoba Labs Linear prefixes.",
    },
    {
      invariantId: "dagAcyclic",
      oacCode: ":research/dag-acyclic",
      layer: "L1",
      severity: "reject",
      description: "The dependsOnTheme graph across ResearchThemes must reference only declared themes and be strictly acyclic.",
    },
    {
      invariantId: "dataIsNotAuthority",
      oacCode: ":research/data-is-not-authority",
      layer: "L1",
      severity: "reject",
      description: "Ontology/OSDK declarations confer zero execution, deploy, or qualification authority; effectful actions require host-grant-intersection and receipts.",
    },
  ],
} as const;
