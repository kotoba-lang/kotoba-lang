// Generated from lang/stack-maturity-ontology.kotoba (Ontology CID: bafyreic7i7oa5pym3llpspfj4zzzmxgx75ee6lpothhaqtmukamsrwevrm); DO NOT EDIT BY HAND.
//
// Palantir OSDK-aligned TypeScript Ontology for the Kotoba / Amu / AIUEOS
// Stack Maturity 90+ Campaign (KOTOBA-1045, KOTOBA-987, KOTOBA-988, KOTOBA-989).
//
// Zero external runtime dependencies: runnable directly under Node 22/26 native
// TypeScript stripping (`node docs/stack-maturity-osdk/compute.mts`).
// Enforces fail-closed KOTOBA-296 anti-conflation and strict separation of
// Engineering Readiness (PR/CI/KVM controllable) vs Full World-Class Maturity
// (including requiresOwner physical 7735HS boot + D6 external users + production SLOs).

export const STACK_MATURITY_ONTOLOGY_SOURCE = "lang/stack-maturity-ontology.kotoba" as const;
export const STACK_MATURITY_ONTOLOGY_CID = "bafyreic7i7oa5pym3llpspfj4zzzmxgx75ee6lpothhaqtmukamsrwevrm" as const;

export type DomainId =
  | "language"
  | "compiler"
  | "os";

export type GateKind =
  | "engineering-controllable"
  | "physical-hardware"
  | "external-human"
  | "external-production";

export interface OsdkPropertyDef {
  readonly type: "string" | "integer" | "double" | "boolean" | "string[]";
  readonly required: boolean;
  readonly description: string;
}

export interface OsdkObjectTypeDef {
  readonly apiName: string;
  readonly displayName: string;
  readonly pluralDisplayName: string;
  readonly primaryKeyPropertyApiName: string;
  readonly titlePropertyApiName: string;
  readonly properties: Readonly<Record<string, OsdkPropertyDef>>;
}

export interface OsdkLinkTypeDef {
  readonly apiName: string;
  readonly oneObjectApiName: string;
  readonly toManyObjectApiName: string;
  readonly manyForeignKeyProperty: string;
  readonly description: string;
}

export interface OsdkActionTypeDef {
  readonly apiName: string;
  readonly displayName: string;
  readonly modes: readonly ("VALIDATE_ONLY" | "VALIDATE_AND_EXECUTE")[];
  readonly authoritySource: "pure-no-authority" | "host-grant-intersection";
  readonly receiptRequired: boolean;
  readonly description: string;
}

export interface RubricDimension {
  readonly dimensionId: string;
  readonly domain: DomainId;
  readonly displayName: string;
  readonly weightBp: number; // Integer basis points; 8 dimensions MUST sum to exact 1000 bp
  readonly engineeringControllable: boolean;
  readonly requiresOwner: boolean;
  readonly gateKind: GateKind;
  readonly description: string;
}

export interface BenchmarkSubject {
  readonly subjectId: string;
  readonly domain: DomainId;
  readonly displayName: string;
  readonly isTargetStack: boolean;
  readonly category: string;
  readonly strictHardwareVerified: boolean;
  readonly externalUsersVerified: boolean;
  readonly evidenceBasis: string;
  /** Per-dimension score in [0, 100]. Every rubric dimension for the domain MUST be present. */
  readonly scores: Readonly<Record<string, number>>;
}

export type MaturityLevel =
  | "L0"
  | "L1"
  | "L2"
  | "L3"
  | "L4"
  | "L5";

export type TrlLevel =
  | "TRL 1"
  | "TRL 2"
  | "TRL 3"
  | "TRL 4"
  | "TRL 5"
  | "TRL 6"
  | "TRL 7"
  | "TRL 8"
  | "TRL 9";

export interface RoadmapStep {
  readonly stepId: string;
  readonly domain: DomainId;
  readonly title: string;
  readonly dimensionId: string;
  readonly scoreDelta: number; // Delta applied to primary dimension score (capped at 100)
  readonly additionalDeltas?: Readonly<Record<string, number>>; // Optional multi-dimension deltas for phase milestones
  readonly effort: number; // Strictly positive (> 0) engineering effort cost for Dijkstra
  readonly dependsOn: readonly string[];
  readonly requiresOwner: boolean;
  readonly gateKind: GateKind;
  readonly linearRef: string;
  readonly verificationGate: string;
}

export interface ReferenceHardwareSpec {
  readonly machineId: string;
  readonly ownerConfirmedDate: string;
  readonly targetIsa: "x86_64" | "aarch64";
  readonly cpuModel: string;
  readonly gpuModel: string;
  readonly storageLayout: string;
  readonly storageSectorFormat: "512e" | "4kn";
  readonly gptPartitionCount: number;
  readonly nicDrivers: string;
  readonly secureBootKeys: string;
  readonly otehonRepo: string;
  readonly otehonBranch: string;
  readonly runtimeFallbackAllowed: false;
  readonly physicalP5Verified: boolean;
  readonly requiresOwnerPhysicalGate: true;
}

export interface DomainDataset {
  readonly domain: DomainId;
  readonly targetSubjectId: string;
  readonly targetEngineeringReadiness: number; // >= 90
  readonly targetFullMaturity: number; // >= 90
  readonly rubric: readonly RubricDimension[];
  readonly subjects: readonly BenchmarkSubject[];
  readonly roadmapSteps: readonly RoadmapStep[];
}

export interface StackMaturityOntologySchema {
  readonly schemaVersion: "kotoba.stack-maturity-osdk/v1";
  readonly asOf: string;
  readonly trackingIssues: readonly string[];
  readonly objectTypes: Readonly<Record<string, OsdkObjectTypeDef>>;
  readonly linkTypes: readonly OsdkLinkTypeDef[];
  readonly actionTypes: readonly OsdkActionTypeDef[];
}

const str = (description: string): OsdkPropertyDef => ({ type: "string", required: true, description });
const int = (description: string): OsdkPropertyDef => ({ type: "integer", required: true, description });
const dbl = (description: string): OsdkPropertyDef => ({ type: "double", required: true, description });
const bool = (description: string): OsdkPropertyDef => ({ type: "boolean", required: true, description });
const strArr = (description: string): OsdkPropertyDef => ({ type: "string[]", required: true, description });

export const STACK_MATURITY_OSDK_SCHEMA: StackMaturityOntologySchema = {
  schemaVersion: "kotoba.stack-maturity-osdk/v1",
  asOf: "2026-12-15",
  trackingIssues: ["KOTOBA-1045","KOTOBA-987","KOTOBA-988","KOTOBA-989"],
  objectTypes: {
    RubricDimension: {
      apiName: "RubricDimension",
      displayName: "Rubric Dimension",
      pluralDisplayName: "Rubric Dimensions",
      primaryKeyPropertyApiName: "dimensionId",
      titlePropertyApiName: "displayName",
      properties: {
        dimensionId: str("Stable dimension identifier within domain"),
        domain: str("language | compiler | os"),
        displayName: str("Human-readable dimension title"),
        weightBp: int("Basis-point weight; 8 dimensions per domain sum strictly to 1000 bp"),
        engineeringControllable: bool("True when improvable purely via PRs/CI/KVM without external human or physical owner gate"),
        requiresOwner: bool("True when advancing requires owner physical-device action or external human/production validation"),
        gateKind: str("engineering-controllable | physical-hardware | external-human | external-production"),
        description: str("Normative scoring criteria"),
      },
    },
    BenchmarkSubject: {
      apiName: "BenchmarkSubject",
      displayName: "Benchmark Subject",
      pluralDisplayName: "Benchmark Subjects",
      primaryKeyPropertyApiName: "subjectId",
      titlePropertyApiName: "displayName",
      properties: {
        subjectId: str("Stable subject identifier"),
        domain: str("language | compiler | os"),
        displayName: str("Language, compiler, or OS name"),
        isTargetStack: bool("True for Kotoba, Amu, or AIUEOS"),
        category: str("Peer comparison grouping"),
        strictHardwareVerified: bool("KOTOBA-296 flag: true only when physical bare-metal boot/driver verification exists"),
        externalUsersVerified: bool("D6 flag: true only when >= 3 external human users have completed validation"),
        evidenceBasis: str("Primary repo or industry reference basis"),
        engineeringReadiness: dbl("Primary score: weighted geometric mean across engineering-controllable dimensions (0..100)"),
        engineeringReadinessArithmetic: dbl("Secondary reference: weighted arithmetic mean across engineering-controllable dimensions (0..100)"),
        fullWorldClassMaturity: dbl("Primary score: weighted geometric mean across all 1000 bp including owner/external gates (0..100)"),
        fullWorldClassMaturityArithmetic: dbl("Secondary reference: weighted arithmetic mean across all 1000 bp (0..100)"),
        maturityLevel: str("L0..L5 derived from weighted geometric Full World-Class Maturity"),
        trl: str("TRL 1..TRL 9 derived from weighted geometric Full World-Class Maturity"),
        zeroDimensions: strArr("Rubric dimensions whose raw stored score is exactly 0 (floored to 1 only inside log-sum)"),
      },
    },
    RoadmapStep: {
      apiName: "RoadmapStep",
      displayName: "Roadmap Step",
      pluralDisplayName: "Roadmap Steps",
      primaryKeyPropertyApiName: "stepId",
      titlePropertyApiName: "title",
      properties: {
        stepId: str("Unique milestone/work-package ID"),
        domain: str("language | compiler | os"),
        title: str("Actionable engineering or owner-gated step"),
        dimensionId: str("RubricDimension advanced by this step"),
        scoreDelta: dbl("Expected dimension score gain upon verified completion"),
        effort: dbl("Strictly positive effort weight for Dijkstra path optimization"),
        dependsOn: strArr("Upstream prerequisite stepIds"),
        requiresOwner: bool("Strict owner/external gate isolation marker"),
        gateKind: str("engineering-controllable | physical-hardware | external-human | external-production"),
        linearRef: str("Tracking Linear issue key"),
        verificationGate: str("Objective exit verification command or receipt requirement"),
      },
    },
    ReferenceHardwareSpec: {
      apiName: "ReferenceHardwareSpec",
      displayName: "Reference Hardware Spec",
      pluralDisplayName: "Reference Hardware Specs",
      primaryKeyPropertyApiName: "machineId",
      titlePropertyApiName: "cpuModel",
      properties: {
        machineId: str("Canonical OaC machine identifier"),
        ownerConfirmedDate: str("ISO-8601 date of owner confirmation"),
        targetIsa: str("x86_64 | aarch64"),
        cpuModel: str("CPU microarchitecture and core/thread topology"),
        gpuModel: str("GPU family and silicon codename"),
        storageLayout: str("NVMe capacity, sector format, and A/B GPT partition count"),
        nicDrivers: str("Wired NIC driver families"),
        secureBootKeys: str("UEFI Secure Boot key hierarchy"),
        otehonRepo: str("Otehon reference repository (specification/oracle only)"),
        runtimeFallbackAllowed: bool("Must always be false (Otehon non-fallback)"),
        physicalP5Verified: bool("KOTOBA-296 bare-metal verification state"),
        requiresOwnerPhysicalGate: bool("Must always be true"),
      },
    },
  },
  linkTypes: [
    {
      apiName: "domainRubricDimensions",
      oneObjectApiName: "BenchmarkSubject",
      toManyObjectApiName: "RubricDimension",
      manyForeignKeyProperty: "domain",
      description: "Binds each subject to its 8 domain rubric dimensions summing to 1000 bp.",
    },
    {
      apiName: "dimensionRoadmapSteps",
      oneObjectApiName: "RubricDimension",
      toManyObjectApiName: "RoadmapStep",
      manyForeignKeyProperty: "dimensionId",
      description: "Links each maturity rubric dimension to its ordered TOC/Dijkstra roadmap steps.",
    },
  ],
  actionTypes: [
    {
      apiName: "computeStackMaturityReport",
      displayName: "Compute Stack Maturity Report",
      modes: ["VALIDATE_ONLY"],
      authoritySource: "pure-no-authority",
      receiptRequired: false,
      description: "Pure deterministic calculation of Engineering Readiness vs Full World-Class Maturity, TOC bottlenecks, Dijkstra paths, and local repository consistency assertions.",
    },
    {
      apiName: "promotePhysicalHardwareGate",
      displayName: "Promote Physical Hardware Gate (7735HS P5)",
      modes: ["VALIDATE_ONLY","VALIDATE_AND_EXECUTE"],
      authoritySource: "host-grant-intersection",
      receiptRequired: true,
      description: "Owner-gated promotion of strictHardwareVerified on AMD Ryzen 7 7735HS after real bare-metal P5 boot receipts are admitted (KOTOBA-296).",
    },
  ],
} as const;
