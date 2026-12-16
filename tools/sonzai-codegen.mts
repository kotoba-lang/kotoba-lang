#!/usr/bin/env node
// Active Kotoba OaC Design / Implementation / Test Codegen Driver
// (KOTOBA-985, KOTOBA-1046, KOTOBA-1045).
//
// Elevates `kotoba/oac/v1` + `kotoba.sonzai/v1` from measurement-only specs into
// a deterministic codegen pipeline generating:
//   1. Design:         docs/lang/sonzai-sdk.md (from lang/sonzai.kotoba)
//   2. Implementation: docs/stack-maturity-osdk/ontology.mts (from lang/stack-maturity-ontology.kotoba)
//   3. Tests:          docs/stack-maturity-osdk/generated-conformance.test.mts
//
// Zero external dependencies; pure Node 26 erasable TypeScript (.mts).
// Usage:
//   node tools/sonzai-codegen.mts --write [--root <dir>]
//   node tools/sonzai-codegen.mts --check [--root <dir>]

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import {
  SONZAI_CID_KINDS,
  parseOntologyModule,
  sformNodeToJs,
  type ParsedDecl,
  type ParsedOntologyModule,
  type SFormNode,
} from "./sonzai-sdk.mts";

export interface GeneratedArtifact {
  readonly relativePath: string;
  readonly content: string;
}

export interface CodegenOutput {
  readonly sonzaiCid: string;
  readonly maturityCid: string;
  readonly artifacts: readonly GeneratedArtifact[];
}

export interface CodegenCliResult {
  readonly exitCode: number;
  readonly mode: "write" | "check";
  readonly sonzaiCid: string;
  readonly maturityCid: string;
  readonly checkedPaths: readonly string[];
  readonly driftedPaths: readonly string[];
}

function clauseStr(decl: { readonly clauses: Readonly<Record<string, SFormNode>> }, key: string, fallback = ""): string {
  const node = decl.clauses[key];
  if (!node) return fallback;
  const js = sformNodeToJs(node);
  return typeof js === "string" ? js : String(js);
}

function clauseStrArr(decl: { readonly clauses: Readonly<Record<string, SFormNode>> }, key: string): string[] {
  const node = decl.clauses[key];
  if (!node) return [];
  const js = sformNodeToJs(node);
  return Array.isArray(js) ? js.map(String) : [];
}

function clauseBool(decl: { readonly clauses: Readonly<Record<string, SFormNode>> }, key: string, fallback = false): boolean {
  const node = decl.clauses[key];
  if (!node) return fallback;
  const js = sformNodeToJs(node);
  return typeof js === "boolean" ? js : fallback;
}

function headerStr(mod: ParsedOntologyModule, key: string, fallback = ""): string {
  const node = mod.header[key];
  if (!node) return fallback;
  const js = sformNodeToJs(node);
  return typeof js === "string" ? js : String(js);
}

function headerStrArr(mod: ParsedOntologyModule, key: string): string[] {
  const node = mod.header[key];
  if (!node) return [];
  const js = sformNodeToJs(node);
  return Array.isArray(js) ? js.map(String) : [];
}

function escapeMdCell(text: string): string {
  return text.replace(/\|/g, "\\|").replace(/\n/g, " ");
}

function renderSonzaiDesignMarkdown(sonzaiMod: ParsedOntologyModule): string {
  const lines: string[] = [];
  lines.push(`<!-- Generated from lang/sonzai.kotoba (Ontology CID: ${sonzaiMod.ontologyCid}); DO NOT EDIT BY HAND. -->`);
  lines.push("# Sonzai (`kotoba.sonzai/v1`) Ontology SDK & S-Expr Type Specification");
  lines.push("");
  lines.push(
    `> Generated deterministically from canonical pure Kotoba S-form SSOT [\`lang/sonzai.kotoba\`](../../lang/sonzai.kotoba) (Ontology CID: \`${sonzaiMod.ontologyCid}\`, DAG-CBOR bytes: \`${sonzaiMod.cborBytes.length}\`). Do not edit by hand; regenerate via \`node tools/sonzai-codegen.mts --write\`.`,
  );
  lines.push("");
  lines.push(
    `- **Module**: \`${sonzaiMod.moduleName}\` · **Schema**: \`${headerStr(sonzaiMod, "schema-version")}\` · **Sonzai Version**: \`${headerStr(sonzaiMod, "sonzai-version")}\``,
  );
  lines.push(
    `- **Status**: \`${headerStr(sonzaiMod, "status")}\` · **As-Of**: \`${headerStr(sonzaiMod, "as-of")}\` · **Issue**: \`${headerStr(sonzaiMod, "issue")}\` · **Authority**: \`${headerStr(sonzaiMod, "authority")}\``,
  );
  lines.push("");

  // Section 1: Primitives & Scalars
  const cidDatatypes: ParsedDecl[] = [];
  const scalarDatatypes: ParsedDecl[] = [];
  const compoundDatatypes: ParsedDecl[] = [];
  const compoundNames = new Set([
    ":sonzai/Call",
    ":sonzai/Vector",
    ":sonzai/FormSet",
    ":sonzai/FormMap",
    ":sonzai/Record",
    ":sonzai/Union",
    ":sonzai/Option",
    ":sonzai/Result",
    ":sonzai/EffectRow",
    ":sonzai/CapabilitySet",
  ]);
  for (const d of sonzaiMod.datatypes.values()) {
    if (d.id.startsWith(":cid/")) cidDatatypes.push(d);
    else if (compoundNames.has(d.id)) compoundDatatypes.push(d);
    else scalarDatatypes.push(d);
  }

  lines.push(`## 1. Primitives & IPLD Scalars (${scalarDatatypes.length} Types)`);
  lines.push("");
  lines.push("| Type Tag | IPLD Kind | Arrow Type | Meaning |");
  lines.push("| --- | --- | --- | --- |");
  for (const d of scalarDatatypes) {
    lines.push(
      `| \`${d.id}\` | \`${clauseStr(d, "ipld-kind")}\` | \`${clauseStr(d, "arrow-type", "-")}\` | ${escapeMdCell(clauseStr(d, "meaning"))} |`,
    );
  }
  lines.push("");

  lines.push(`## 2. Disjoint Typed CID Links (${cidDatatypes.length} Kinds)`);
  lines.push("");
  lines.push("| CID Kind | Codec | Multihash | Meaning |");
  lines.push("| --- | --- | --- | --- |");
  for (const d of cidDatatypes) {
    lines.push(
      `| \`${d.id}\` | \`${clauseStr(d, "codec")}\` | \`${clauseStr(d, "multihash")}\` | ${escapeMdCell(clauseStr(d, "meaning"))} |`,
    );
  }
  lines.push("");

  lines.push(`## 3. S-Expression Compound & Effect Types (${compoundDatatypes.length} Types)`);
  lines.push("");
  lines.push("| Type Tag | IPLD Kind | Meaning |");
  lines.push("| --- | --- | --- |");
  for (const d of compoundDatatypes) {
    lines.push(`| \`${d.id}\` | \`${clauseStr(d, "ipld-kind")}\` | ${escapeMdCell(clauseStr(d, "meaning"))} |`);
  }
  lines.push("");

  lines.push(`## 4. Interfaces (${sonzaiMod.interfaces.size})`);
  lines.push("");
  lines.push("| Interface | Extends | Properties | Invariants | Meaning |");
  lines.push("| --- | --- | --- | --- | --- |");
  for (const iface of sonzaiMod.interfaces.values()) {
    lines.push(
      `| \`${iface.id}\` | ${clauseStrArr(iface, "extends").map((x) => `\`${x}\``).join(", ") || "-"} | ${clauseStrArr(iface, "properties").map((x) => `\`${x}\``).join(", ")} | ${clauseStrArr(iface, "invariants").map((x) => `\`${x}\``).join(", ")} | ${escapeMdCell(clauseStr(iface, "meaning"))} |`,
    );
  }
  lines.push("");

  lines.push(`## 5. Ontology SDK Runtime & Computation Classes (${sonzaiMod.classes.size})`);
  lines.push("");
  lines.push("| Class | Identity Kind | Required Properties | Meaning |");
  lines.push("| --- | --- | --- | --- |");
  for (const cls of sonzaiMod.classes.values()) {
    lines.push(
      `| \`${cls.id}\` | \`${clauseStr(cls, "identity-kind")}\` | ${clauseStrArr(cls, "required").map((x) => `\`${x}\``).join(", ")} | ${escapeMdCell(clauseStr(cls, "meaning"))} |`,
    );
  }
  lines.push("");

  lines.push(`## 6. Link Relations (${sonzaiMod.relations.size})`);
  lines.push("");
  lines.push("| Relation | Domain | Range | Cardinality | Meaning |");
  lines.push("| --- | --- | --- | --- | --- |");
  for (const rel of sonzaiMod.relations.values()) {
    lines.push(
      `| \`${rel.id}\` | \`${clauseStr(rel, "domain")}\` | \`${clauseStr(rel, "range")}\` | \`${clauseStr(rel, "cardinality")}\` | ${escapeMdCell(clauseStr(rel, "meaning"))} |`,
    );
  }
  lines.push("");

  lines.push(`## 7. Fail-Closed Invariants (${sonzaiMod.invariants.size})`);
  lines.push("");
  lines.push("| Invariant | Layer | Rejection Code | Meaning |");
  lines.push("| --- | --- | --- | --- |");
  for (const inv of sonzaiMod.invariants.values()) {
    lines.push(
      `| \`${inv.id}\` | \`${clauseStr(inv, "layer")}\` | \`${clauseStr(inv, "code")}\` | ${escapeMdCell(clauseStr(inv, "meaning"))} |`,
    );
  }
  lines.push("");

  lines.push(`## 8. Kinetic Actions & Bounded Claims`);
  lines.push("");
  lines.push("| Action | Modes | Authority Source | Receipt Required | Capabilities |");
  lines.push("| --- | --- | --- | --- | --- |");
  for (const act of sonzaiMod.actions.values()) {
    lines.push(
      `| \`${act.id}\` | ${clauseStrArr(act, "modes").map((x) => `\`${x}\``).join(", ")} | \`${clauseStr(act, "authority-source")}\` | \`${String(clauseBool(act, "receipt-required"))}\` | ${clauseStrArr(act, "capabilities").map((x) => `\`${x}\``).join(", ") || "none"} |`,
    );
  }
  lines.push("");
  for (const cl of sonzaiMod.claims.values()) {
    lines.push(`- **Claim \`${cl.id}\`** (\`${clauseStr(cl, "qualification")}\`): ${clauseStr(cl, "statement")}`);
  }
  lines.push("");

  lines.push(`## 9. Normative Driver Projections (${sonzaiMod.projections.size})`);
  lines.push("");
  lines.push("| Projection | Target | Route | Loss Declaration |");
  lines.push("| --- | --- | --- | --- |");
  for (const prj of sonzaiMod.projections.values()) {
    const losses = clauseStrArr(prj, "loss-declaration").join("; ");
    lines.push(
      `| \`${prj.id}\` | \`${clauseStr(prj, "target")}\` | \`${clauseStr(prj, "route")}\` | ${escapeMdCell(losses)} |`,
    );
  }
  lines.push("");
  return lines.join("\n");
}

function mapActionModeToOsdk(modeKw: string): string {
  if (modeKw === ":validate-only") return "VALIDATE_ONLY";
  if (modeKw === ":validate-and-execute") return "VALIDATE_AND_EXECUTE";
  return modeKw.replace(/^:/, "").toUpperCase().replace(/-/g, "_");
}

function stripLeadingColon(kw: string): string {
  return kw.startsWith(":") ? kw.slice(1) : kw;
}

function renderStackMaturityOntologyTs(maturityMod: ParsedOntologyModule): string {
  const schemaVersion = headerStr(maturityMod, "schema-id", "kotoba.stack-maturity-osdk/v1");
  const asOf = headerStr(maturityMod, "as-of", "2026-12-15");
  const trackingIssues = headerStrArr(maturityMod, "tracking-issues");

  const lines: string[] = [];
  lines.push(`// Generated from lang/stack-maturity-ontology.kotoba (Ontology CID: ${maturityMod.ontologyCid}); DO NOT EDIT BY HAND.`);
  lines.push("//");
  lines.push("// Palantir OSDK-aligned TypeScript Ontology for the Kotoba / Amu / AIUEOS");
  lines.push("// Stack Maturity 90+ Campaign (KOTOBA-1045, KOTOBA-987, KOTOBA-988, KOTOBA-989).");
  lines.push("//");
  lines.push("// Zero external runtime dependencies: runnable directly under Node 22/26 native");
  lines.push("// TypeScript stripping (`node docs/stack-maturity-osdk/compute.mts`).");
  lines.push("// Enforces fail-closed KOTOBA-296 anti-conflation and strict separation of");
  lines.push("// Engineering Readiness (PR/CI/KVM controllable) vs Full World-Class Maturity");
  lines.push("// (including requiresOwner physical 7735HS boot + D6 external users + production SLOs).");
  lines.push("");
  lines.push(`export const STACK_MATURITY_ONTOLOGY_SOURCE = "lang/stack-maturity-ontology.kotoba" as const;`);
  lines.push(`export const STACK_MATURITY_ONTOLOGY_CID = ${JSON.stringify(maturityMod.ontologyCid)} as const;`);
  lines.push("");

  const renderUnion = (dtId: string, typeName: string) => {
    const dt = maturityMod.datatypes.get(dtId);
    if (!dt) throw new Error(`Missing datatype ${dtId} in lang/stack-maturity-ontology.kotoba`);
    const members = clauseStrArr(dt, "members");
    lines.push(`export type ${typeName} =`);
    for (let i = 0; i < members.length; i++) {
      const semi = i === members.length - 1 ? ";" : "";
      lines.push(`  | ${JSON.stringify(members[i])}${semi}`);
    }
    lines.push("");
  };

  renderUnion(":maturity/DomainId", "DomainId");
  renderUnion(":maturity/GateKind", "GateKind");

  lines.push("export interface OsdkPropertyDef {");
  lines.push(`  readonly type: "string" | "integer" | "double" | "boolean" | "string[]";`);
  lines.push("  readonly required: boolean;");
  lines.push("  readonly description: string;");
  lines.push("}");
  lines.push("");
  lines.push("export interface OsdkObjectTypeDef {");
  lines.push("  readonly apiName: string;");
  lines.push("  readonly displayName: string;");
  lines.push("  readonly pluralDisplayName: string;");
  lines.push("  readonly primaryKeyPropertyApiName: string;");
  lines.push("  readonly titlePropertyApiName: string;");
  lines.push("  readonly properties: Readonly<Record<string, OsdkPropertyDef>>;");
  lines.push("}");
  lines.push("");
  lines.push("export interface OsdkLinkTypeDef {");
  lines.push("  readonly apiName: string;");
  lines.push("  readonly oneObjectApiName: string;");
  lines.push("  readonly toManyObjectApiName: string;");
  lines.push("  readonly manyForeignKeyProperty: string;");
  lines.push("  readonly description: string;");
  lines.push("}");
  lines.push("");
  lines.push("export interface OsdkActionTypeDef {");
  lines.push("  readonly apiName: string;");
  lines.push("  readonly displayName: string;");
  lines.push(`  readonly modes: readonly ("VALIDATE_ONLY" | "VALIDATE_AND_EXECUTE")[];`);
  lines.push(`  readonly authoritySource: "pure-no-authority" | "host-grant-intersection";`);
  lines.push("  readonly receiptRequired: boolean;");
  lines.push("  readonly description: string;");
  lines.push("}");
  lines.push("");
  lines.push("export interface RubricDimension {");
  lines.push("  readonly dimensionId: string;");
  lines.push("  readonly domain: DomainId;");
  lines.push("  readonly displayName: string;");
  lines.push("  readonly weightBp: number; // Integer basis points; 8 dimensions MUST sum to exact 1000 bp");
  lines.push("  readonly engineeringControllable: boolean;");
  lines.push("  readonly requiresOwner: boolean;");
  lines.push("  readonly gateKind: GateKind;");
  lines.push("  readonly description: string;");
  lines.push("}");
  lines.push("");
  lines.push("export interface BenchmarkSubject {");
  lines.push("  readonly subjectId: string;");
  lines.push("  readonly domain: DomainId;");
  lines.push("  readonly displayName: string;");
  lines.push("  readonly isTargetStack: boolean;");
  lines.push("  readonly category: string;");
  lines.push("  readonly strictHardwareVerified: boolean;");
  lines.push("  readonly externalUsersVerified: boolean;");
  lines.push("  readonly evidenceBasis: string;");
  lines.push("  /** Per-dimension score in [0, 100]. Every rubric dimension for the domain MUST be present. */");
  lines.push("  readonly scores: Readonly<Record<string, number>>;");
  lines.push("}");
  lines.push("");

  renderUnion(":maturity/MaturityLevel", "MaturityLevel");
  renderUnion(":maturity/TrlLevel", "TrlLevel");

  lines.push("export interface RoadmapStep {");
  lines.push("  readonly stepId: string;");
  lines.push("  readonly domain: DomainId;");
  lines.push("  readonly title: string;");
  lines.push("  readonly dimensionId: string;");
  lines.push("  readonly scoreDelta: number; // Delta applied to primary dimension score (capped at 100)");
  lines.push("  readonly additionalDeltas?: Readonly<Record<string, number>>; // Optional multi-dimension deltas for phase milestones");
  lines.push("  readonly effort: number; // Strictly positive (> 0) engineering effort cost for Dijkstra");
  lines.push("  readonly dependsOn: readonly string[];");
  lines.push("  readonly requiresOwner: boolean;");
  lines.push("  readonly gateKind: GateKind;");
  lines.push("  readonly linearRef: string;");
  lines.push("  readonly verificationGate: string;");
  lines.push("}");
  lines.push("");
  lines.push("export interface ReferenceHardwareSpec {");
  lines.push("  readonly machineId: string;");
  lines.push("  readonly ownerConfirmedDate: string;");
  lines.push(`  readonly targetIsa: "x86_64" | "aarch64";`);
  lines.push("  readonly cpuModel: string;");
  lines.push("  readonly gpuModel: string;");
  lines.push("  readonly storageLayout: string;");
  lines.push(`  readonly storageSectorFormat: "512e" | "4kn";`);
  lines.push("  readonly gptPartitionCount: number;");
  lines.push("  readonly nicDrivers: string;");
  lines.push("  readonly secureBootKeys: string;");
  lines.push("  readonly otehonRepo: string;");
  lines.push("  readonly otehonBranch: string;");
  lines.push("  readonly runtimeFallbackAllowed: false;");
  lines.push("  readonly physicalP5Verified: boolean;");
  lines.push("  readonly requiresOwnerPhysicalGate: true;");
  lines.push("}");
  lines.push("");
  lines.push("export interface DomainDataset {");
  lines.push("  readonly domain: DomainId;");
  lines.push("  readonly targetSubjectId: string;");
  lines.push("  readonly targetEngineeringReadiness: number; // >= 90");
  lines.push("  readonly targetFullMaturity: number; // >= 90");
  lines.push("  readonly rubric: readonly RubricDimension[];");
  lines.push("  readonly subjects: readonly BenchmarkSubject[];");
  lines.push("  readonly roadmapSteps: readonly RoadmapStep[];");
  lines.push("}");
  lines.push("");
  lines.push("export interface StackMaturityOntologySchema {");
  lines.push(`  readonly schemaVersion: ${JSON.stringify(schemaVersion)};`);
  lines.push("  readonly asOf: string;");
  lines.push("  readonly trackingIssues: readonly string[];");
  lines.push("  readonly objectTypes: Readonly<Record<string, OsdkObjectTypeDef>>;");
  lines.push("  readonly linkTypes: readonly OsdkLinkTypeDef[];");
  lines.push("  readonly actionTypes: readonly OsdkActionTypeDef[];");
  lines.push("}");
  lines.push("");
  lines.push("const str = (description: string): OsdkPropertyDef => ({ type: \"string\", required: true, description });");
  lines.push("const int = (description: string): OsdkPropertyDef => ({ type: \"integer\", required: true, description });");
  lines.push("const dbl = (description: string): OsdkPropertyDef => ({ type: \"double\", required: true, description });");
  lines.push("const bool = (description: string): OsdkPropertyDef => ({ type: \"boolean\", required: true, description });");
  lines.push("const strArr = (description: string): OsdkPropertyDef => ({ type: \"string[]\", required: true, description });");
  lines.push("");
  lines.push("export const STACK_MATURITY_OSDK_SCHEMA: StackMaturityOntologySchema = {");
  lines.push(`  schemaVersion: ${JSON.stringify(schemaVersion)},`);
  lines.push(`  asOf: ${JSON.stringify(asOf)},`);
  lines.push(`  trackingIssues: ${JSON.stringify(trackingIssues)},`);
  lines.push("  objectTypes: {");

  for (const cls of maturityMod.classes.values()) {
    const apiName = clauseStr(cls, "api-name");
    lines.push(`    ${apiName}: {`);
    lines.push(`      apiName: ${JSON.stringify(apiName)},`);
    lines.push(`      displayName: ${JSON.stringify(clauseStr(cls, "display-name"))},`);
    lines.push(`      pluralDisplayName: ${JSON.stringify(clauseStr(cls, "plural-display-name"))},`);
    lines.push(`      primaryKeyPropertyApiName: ${JSON.stringify(clauseStr(cls, "primary-key"))},`);
    lines.push(`      titlePropertyApiName: ${JSON.stringify(clauseStr(cls, "title-property"))},`);
    lines.push("      properties: {");
    const propIds = clauseStrArr(cls, "required");
    for (const pid of propIds) {
      const prop = maturityMod.properties.get(pid);
      if (!prop) throw new Error(`Missing property ${pid} referenced by class ${cls.id}`);
      const pName = clauseStr(prop, "api-name");
      const osdkType = clauseStr(prop, "osdk-type");
      const meaning = clauseStr(prop, "meaning");
      const fnName =
        osdkType === "integer"
          ? "int"
          : osdkType === "double"
            ? "dbl"
            : osdkType === "boolean"
              ? "bool"
              : osdkType === "string[]"
                ? "strArr"
                : "str";
      lines.push(`        ${pName}: ${fnName}(${JSON.stringify(meaning)}),`);
    }
    lines.push("      },");
    lines.push("    },");
  }

  lines.push("  },");
  lines.push("  linkTypes: [");
  for (const rel of maturityMod.relations.values()) {
    const domCls = maturityMod.classes.get(clauseStr(rel, "domain"));
    const rngCls = maturityMod.classes.get(clauseStr(rel, "range"));
    lines.push("    {");
    lines.push(`      apiName: ${JSON.stringify(clauseStr(rel, "api-name"))},`);
    lines.push(`      oneObjectApiName: ${JSON.stringify(domCls ? clauseStr(domCls, "api-name") : clauseStr(rel, "domain"))},`);
    lines.push(`      toManyObjectApiName: ${JSON.stringify(rngCls ? clauseStr(rngCls, "api-name") : clauseStr(rel, "range"))},`);
    lines.push(`      manyForeignKeyProperty: ${JSON.stringify(clauseStr(rel, "foreign-key-property"))},`);
    lines.push(`      description: ${JSON.stringify(clauseStr(rel, "meaning"))},`);
    lines.push("    },");
  }
  lines.push("  ],");
  lines.push("  actionTypes: [");
  for (const act of maturityMod.actions.values()) {
    const modes = clauseStrArr(act, "modes").map(mapActionModeToOsdk);
    lines.push("    {");
    lines.push(`      apiName: ${JSON.stringify(clauseStr(act, "api-name"))},`);
    lines.push(`      displayName: ${JSON.stringify(clauseStr(act, "display-name"))},`);
    lines.push(`      modes: ${JSON.stringify(modes)},`);
    lines.push(`      authoritySource: ${JSON.stringify(stripLeadingColon(clauseStr(act, "authority-source")))},`);
    lines.push(`      receiptRequired: ${String(clauseBool(act, "receipt-required"))},`);
    lines.push(`      description: ${JSON.stringify(clauseStr(act, "meaning"))},`);
    lines.push("    },");
  }
  lines.push("  ],");
  lines.push("} as const;");
  lines.push("");
  return lines.join("\n");
}

function renderGeneratedConformanceTests(
  sonzaiMod: ParsedOntologyModule,
  maturityMod: ParsedOntologyModule,
): string {
  const expectedObjectTypes = [...maturityMod.classes.values()].map((c) => clauseStr(c, "api-name"));
  const expectedLinkTypes = [...maturityMod.relations.values()].map((r) => clauseStr(r, "api-name"));
  const expectedActionTypes = [...maturityMod.actions.values()].map((a) => clauseStr(a, "api-name"));

  const lines: string[] = [];
  lines.push(
    `// Generated from lang/sonzai.kotoba & lang/stack-maturity-ontology.kotoba (Sonzai CID: ${sonzaiMod.ontologyCid}, Maturity CID: ${maturityMod.ontologyCid}); DO NOT EDIT BY HAND.`,
  );
  lines.push("//");
  lines.push("// Active OaC Test Projection driven by tools/sonzai-codegen.mts.");
  lines.push("// Verifies Ontology CID alignment, Sonzai S-expr type invariants, positive admission,");
  lines.push("// and fail-closed negative rejections (L0 syntax, CID kind, capabilities, Data != Authority, KOTOBA-296).");
  lines.push("");
  lines.push(`import assert from "node:assert/strict";`);
  lines.push(`import { readFileSync } from "node:fs";`);
  lines.push(`import { dirname, join } from "node:path";`);
  lines.push(`import { describe, it } from "node:test";`);
  lines.push(`import { fileURLToPath } from "node:url";`);
  lines.push("");
  lines.push(`import {`);
  lines.push(`  SONZAI_CID_KINDS,`);
  lines.push(`  SonzaiStore,`);
  lines.push(`  SonzaiValidationError,`);
  lines.push(`  isValidCidV1,`);
  lines.push(`  parseOntologyModule,`);
  lines.push(`  parsePureSForms,`);
  lines.push(`  validateCidSlot,`);
  lines.push(`  validateSonzaiValue,`);
  lines.push(`} from "../../tools/sonzai-sdk.mts";`);
  lines.push(`import {`);
  lines.push(`  STACK_MATURITY_ONTOLOGY_CID,`);
  lines.push(`  STACK_MATURITY_ONTOLOGY_SOURCE,`);
  lines.push(`  STACK_MATURITY_OSDK_SCHEMA,`);
  lines.push(`} from "./ontology.mts";`);
  lines.push("");
  lines.push(`const here = dirname(fileURLToPath(import.meta.url));`);
  lines.push(`const repoRoot = join(here, "../..");`);
  lines.push(`const EXPECTED_SONZAI_CID = ${JSON.stringify(sonzaiMod.ontologyCid)};`);
  lines.push(`const EXPECTED_MATURITY_CID = ${JSON.stringify(maturityMod.ontologyCid)};`);
  lines.push("");
  lines.push(`describe("Generated OaC Conformance — Sonzai & Stack Maturity Ontology Driver", () => {`);
  lines.push(`  it("aligns canonical Ontology CIDs between .kotoba SSOT and generated artifacts", () => {`);
  lines.push(`    const sonzaiSrc = readFileSync(join(repoRoot, "lang/sonzai.kotoba"), "utf8");`);
  lines.push(`    const maturitySrc = readFileSync(join(repoRoot, STACK_MATURITY_ONTOLOGY_SOURCE), "utf8");`);
  lines.push(`    const liveSonzai = parseOntologyModule(sonzaiSrc, "lang/sonzai.kotoba");`);
  lines.push(`    const liveMaturity = parseOntologyModule(maturitySrc, STACK_MATURITY_ONTOLOGY_SOURCE);`);
  lines.push("");
  lines.push(`    assert.equal(liveSonzai.ontologyCid, EXPECTED_SONZAI_CID);`);
  lines.push(`    assert.equal(liveMaturity.ontologyCid, EXPECTED_MATURITY_CID);`);
  lines.push(`    assert.equal(STACK_MATURITY_ONTOLOGY_CID, EXPECTED_MATURITY_CID);`);
  lines.push(`    assert.deepEqual(Object.keys(STACK_MATURITY_OSDK_SCHEMA.objectTypes), ${JSON.stringify(expectedObjectTypes)});`);
  lines.push(`    assert.deepEqual(STACK_MATURITY_OSDK_SCHEMA.linkTypes.map((l) => l.apiName), ${JSON.stringify(expectedLinkTypes)});`);
  lines.push(`    assert.deepEqual(STACK_MATURITY_OSDK_SCHEMA.actionTypes.map((a) => a.apiName), ${JSON.stringify(expectedActionTypes)});`);
  lines.push(`  });`);
  lines.push("");
  lines.push(`  it("admits canonical Stack Maturity objects and executes 2-phase compute/action receipts", () => {`);
  lines.push(`    const store = new SonzaiStore();`);
  lines.push(`    store.registerObjectType({`);
  lines.push(`      apiName: "BenchmarkSubject",`);
  lines.push(`      displayName: "Benchmark Subject",`);
  lines.push(`      pluralDisplayName: "Benchmark Subjects",`);
  lines.push(`      primaryKey: "subjectId",`);
  lines.push(`      titleProperty: "displayName",`);
  lines.push(`      fields: {`);
  lines.push(`        subjectId: ":sonzai/String",`);
  lines.push(`        domain: ":sonzai/String",`);
  lines.push(`        displayName: ":sonzai/String",`);
  lines.push(`        strictHardwareVerified: ":sonzai/Bool",`);
  lines.push(`        hardwareGateScore: ":sonzai/I64",`);
  lines.push(`        hardwareDrivers: ":sonzai/I64",`);
  lines.push(`        physicalP5Verified: ":sonzai/Bool",`);
  lines.push(`      },`);
  lines.push(`      required: ["subjectId", "domain", "displayName", "strictHardwareVerified", "hardwareGateScore", "hardwareDrivers"],`);
  lines.push(`      closed: true,`);
  lines.push(`    });`);
  lines.push(`    store.registerActionType({`);
  lines.push(`      apiName: "promotePhysicalHardwareGate",`);
  lines.push(`      displayName: "Promote Physical Hardware Gate (7735HS P5)",`);
  lines.push(`      modes: ["VALIDATE_ONLY", "VALIDATE_AND_EXECUTE"],`);
  lines.push(`      authoritySource: "host-grant-intersection",`);
  lines.push(`      receiptRequired: true,`);
  lines.push(`      effectRow: [":maturity/promote-hardware-gate", ":ledger/append"],`);
  lines.push(`      capabilities: [":host/physical-p5-promote", ":host/ledger-append"],`);
  lines.push(`      paramSchema: {`);
  lines.push(`        kind: ":sonzai/Record",`);
  lines.push(`        fields: {`);
  lines.push(`          subjectId: ":sonzai/String",`);
  lines.push(`          strictHardwareVerified: ":sonzai/Bool",`);
  lines.push(`          hardwareGateScore: ":sonzai/I64",`);
  lines.push(`        },`);
  lines.push(`        required: ["subjectId", "strictHardwareVerified", "hardwareGateScore"],`);
  lines.push(`        closed: true,`);
  lines.push(`      },`);
  lines.push(`      execute: (params, ctx) => {`);
  lines.push(`        const cur = ctx.store.objects("BenchmarkSubject").where({ field: "subjectId", op: "eq", value: params.subjectId }).first();`);
  lines.push(`        if (!cur) throw new SonzaiValidationError("sonzai/dangling-reference", "Missing subject");`);
  lines.push(`        ctx.store.admitObject("BenchmarkSubject", { ...cur, hardwareGateScore: params.hardwareGateScore, strictHardwareVerified: params.strictHardwareVerified });`);
  lines.push(`      },`);
  lines.push(`    });`);
  lines.push("");
  lines.push(`    const admitted = store.admitObject("BenchmarkSubject", {`);
  lines.push(`      subjectId: "aiueos",`);
  lines.push(`      domain: "os",`);
  lines.push(`      displayName: "AIUEOS",`);
  lines.push(`      strictHardwareVerified: false,`);
  lines.push(`      hardwareGateScore: 0,`);
  lines.push(`      hardwareDrivers: 14,`);
  lines.push(`      physicalP5Verified: false,`);
  lines.push(`    });`);
  lines.push(`    assert.equal(isValidCidV1(admitted.valueCid), true);`);
  lines.push("");
  lines.push(`    const grant = {`);
  lines.push(`      actor: "owner:7735hs",`);
  lines.push(`      grantSource: "host-grant-intersection" as const,`);
  lines.push(`      grantedCapabilities: [":host/physical-p5-promote", ":host/ledger-append"],`);
  lines.push(`    };`);
  lines.push(`    const val = store.validateAction("promotePhysicalHardwareGate", { subjectId: "aiueos", strictHardwareVerified: false, hardwareGateScore: 0 }, grant);`);
  lines.push(`    assert.equal(val.ok, true);`);
  lines.push(`    const exec = store.executeAction("promotePhysicalHardwareGate", { subjectId: "aiueos", strictHardwareVerified: true, hardwareGateScore: 100 }, grant);`);
  lines.push(`    assert.equal(exec.verdict, "executed");`);
  lines.push(`    assert.equal(exec.ambientAuthorityMinted, false);`);
  lines.push(`    assert.equal(isValidCidV1(exec.receiptCid), true);`);
  lines.push(`  });`);
  lines.push("");
  lines.push(`  it("enforces fail-closed L0 syntax, 10 disjoint CID kinds, capability, Data != Authority, and KOTOBA-296 rejections", () => {`);
  lines.push(`    assert.equal(SONZAI_CID_KINDS.length, 10);`);
  lines.push(`    assert.throws(() => parsePureSForms("(ontology bad (:x #inst \\"2026-12-16\\"))"), (e: unknown) => e instanceof SonzaiValidationError && e.code === "oac/non-pure-form-syntax");`);
  lines.push(`    assert.throws(() => validateCidSlot(":cid/ontology", { cidKind: ":cid/source-form", cid: EXPECTED_MATURITY_CID }), (e: unknown) => e instanceof SonzaiValidationError && e.code === "sonzai/cid-kind-conflation");`);
  lines.push(`    assert.throws(() => validateSonzaiValue(":sonzai/CapabilitySet", [":ambient/all"]), (e: unknown) => e instanceof SonzaiValidationError && e.code === "sonzai/authority-mint-from-cid");`);
  lines.push("");
  lines.push(`    const store = new SonzaiStore();`);
  lines.push(`    store.registerObjectType({`);
  lines.push(`      apiName: "BenchmarkSubject",`);
  lines.push(`      displayName: "Benchmark Subject",`);
  lines.push(`      pluralDisplayName: "Benchmark Subjects",`);
  lines.push(`      primaryKey: "subjectId",`);
  lines.push(`      titleProperty: "displayName",`);
  lines.push(`      fields: {`);
  lines.push(`        subjectId: ":sonzai/String",`);
  lines.push(`        strictHardwareVerified: ":sonzai/Bool",`);
  lines.push(`        hardwareGateScore: ":sonzai/I64",`);
  lines.push(`        hardwareDrivers: ":sonzai/I64",`);
  lines.push(`      },`);
  lines.push(`    });`);
  lines.push(`    assert.throws(() => store.admitObject("BenchmarkSubject", { subjectId: "aiueos", strictHardwareVerified: false, hardwareGateScore: 1, hardwareDrivers: 14 }), (e: unknown) => e instanceof SonzaiValidationError && e.code === "sonzai/kotoba-296-hardware-conflation");`);
  lines.push("");
  lines.push(`    store.registerActionType({`);
  lines.push(`      apiName: "promotePhysicalHardwareGate",`);
  lines.push(`      displayName: "Promote Gate",`);
  lines.push(`      modes: ["VALIDATE_ONLY", "VALIDATE_AND_EXECUTE"],`);
  lines.push(`      authoritySource: "host-grant-intersection",`);
  lines.push(`      receiptRequired: true,`);
  lines.push(`      effectRow: [":maturity/promote-hardware-gate"],`);
  lines.push(`      capabilities: [":host/physical-p5-promote"],`);
  lines.push(`    });`);
  lines.push(`    assert.throws(() => store.executeAction("promotePhysicalHardwareGate", {}, { actor: "a", grantSource: "host-grant-intersection", grantedCapabilities: [] }), (e: unknown) => e instanceof SonzaiValidationError && e.code === "sonzai/missing-capability");`);
  lines.push(`    assert.throws(() => store.executeAction("promotePhysicalHardwareGate", {}, { actor: "a", grantSource: "cid-possession", grantedCapabilities: [":host/physical-p5-promote"] }), (e: unknown) => e instanceof SonzaiValidationError && e.code === "sonzai/authority-mint-from-cid");`);
  lines.push(`  });`);
  lines.push(`});`);
  lines.push("");
  return lines.join("\n");
}

export function generateSonzaiArtifacts(repoRoot: string): CodegenOutput {
  const sonzaiSrc = readFileSync(join(repoRoot, "lang/sonzai.kotoba"), "utf8");
  const maturitySrc = readFileSync(join(repoRoot, "lang/stack-maturity-ontology.kotoba"), "utf8");
  const sonzaiMod = parseOntologyModule(sonzaiSrc, "lang/sonzai.kotoba");
  const maturityMod = parseOntologyModule(maturitySrc, "lang/stack-maturity-ontology.kotoba");

  const artifacts: GeneratedArtifact[] = [
    {
      relativePath: "docs/lang/sonzai-sdk.md",
      content: renderSonzaiDesignMarkdown(sonzaiMod),
    },
    {
      relativePath: "docs/stack-maturity-osdk/ontology.mts",
      content: renderStackMaturityOntologyTs(maturityMod),
    },
    {
      relativePath: "docs/stack-maturity-osdk/generated-conformance.test.mts",
      content: renderGeneratedConformanceTests(sonzaiMod, maturityMod),
    },
  ];

  return {
    sonzaiCid: sonzaiMod.ontologyCid,
    maturityCid: maturityMod.ontologyCid,
    artifacts,
  };
}

export function runCodegenCli(args: readonly string[], defaultRoot?: string): CodegenCliResult {
  let mode: "write" | "check" = "check";
  if (args.includes("--write")) mode = "write";
  else if (args.includes("--check")) mode = "check";

  const rootIdx = args.indexOf("--root");
  const repoRoot =
    rootIdx >= 0 && args[rootIdx + 1]
      ? resolve(args[rootIdx + 1]!)
      : defaultRoot ?? resolve(dirname(fileURLToPath(import.meta.url)), "..");

  const output = generateSonzaiArtifacts(repoRoot);
  const checkedPaths: string[] = [];
  const driftedPaths: string[] = [];

  for (const art of output.artifacts) {
    const absPath = join(repoRoot, art.relativePath);
    checkedPaths.push(art.relativePath);
    if (mode === "write") {
      mkdirSync(dirname(absPath), { recursive: true });
      writeFileSync(absPath, art.content, "utf8");
    } else {
      if (!existsSync(absPath)) {
        driftedPaths.push(art.relativePath);
      } else {
        const existing = readFileSync(absPath, "utf8");
        if (existing !== art.content) {
          driftedPaths.push(art.relativePath);
        }
      }
    }
  }

  return {
    exitCode: mode === "check" && driftedPaths.length > 0 ? 1 : 0,
    mode,
    sonzaiCid: output.sonzaiCid,
    maturityCid: output.maturityCid,
    checkedPaths,
    driftedPaths,
  };
}

const isMain = process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isMain) {
  const res = runCodegenCli(process.argv.slice(2));
  if (res.mode === "write") {
    console.log(
      `PASS sonzai-codegen --write (sonzaiCid=${res.sonzaiCid}, maturityCid=${res.maturityCid}, files=${res.checkedPaths.join(", ")})`,
    );
  } else if (res.exitCode === 0) {
    console.log(
      `PASS sonzai-codegen --check (zero drift across ${res.checkedPaths.length} artifacts; sonzaiCid=${res.sonzaiCid}, maturityCid=${res.maturityCid})`,
    );
  } else {
    console.error(
      `FAIL sonzai-codegen --check: drift detected in ${res.driftedPaths.join(", ")} (run 'node tools/sonzai-codegen.mts --write')`,
    );
  }
  process.exit(res.exitCode);
}
