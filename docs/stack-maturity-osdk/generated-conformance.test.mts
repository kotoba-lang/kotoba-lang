// Generated from lang/sonzai.kotoba & lang/stack-maturity-ontology.kotoba (Sonzai CID: bafyreibthn5ck2mbpaxzj4rygasdnpwvk3m3a5pbe6aekm5xt2s3ps2lf4, Maturity CID: bafyreic7i7oa5pym3llpspfj4zzzmxgx75ee6lpothhaqtmukamsrwevrm); DO NOT EDIT BY HAND.
//
// Active OaC Test Projection driven by tools/sonzai-codegen.mts.
// Verifies Ontology CID alignment, Sonzai S-expr type invariants, positive admission,
// and fail-closed negative rejections (L0 syntax, CID kind, capabilities, Data != Authority, KOTOBA-296).

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

import {
  SONZAI_CID_KINDS,
  SonzaiStore,
  SonzaiValidationError,
  isValidCidV1,
  parseOntologyModule,
  parsePureSForms,
  validateCidSlot,
  validateSonzaiValue,
} from "../../tools/sonzai-sdk.mts";
import {
  STACK_MATURITY_ONTOLOGY_CID,
  STACK_MATURITY_ONTOLOGY_SOURCE,
  STACK_MATURITY_OSDK_SCHEMA,
} from "./ontology.mts";

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = join(here, "../..");
const EXPECTED_SONZAI_CID = "bafyreibthn5ck2mbpaxzj4rygasdnpwvk3m3a5pbe6aekm5xt2s3ps2lf4";
const EXPECTED_MATURITY_CID = "bafyreic7i7oa5pym3llpspfj4zzzmxgx75ee6lpothhaqtmukamsrwevrm";

describe("Generated OaC Conformance — Sonzai & Stack Maturity Ontology Driver", () => {
  it("aligns canonical Ontology CIDs between .kotoba SSOT and generated artifacts", () => {
    const sonzaiSrc = readFileSync(join(repoRoot, "lang/sonzai.kotoba"), "utf8");
    const maturitySrc = readFileSync(join(repoRoot, STACK_MATURITY_ONTOLOGY_SOURCE), "utf8");
    const liveSonzai = parseOntologyModule(sonzaiSrc, "lang/sonzai.kotoba");
    const liveMaturity = parseOntologyModule(maturitySrc, STACK_MATURITY_ONTOLOGY_SOURCE);

    assert.equal(liveSonzai.ontologyCid, EXPECTED_SONZAI_CID);
    assert.equal(liveMaturity.ontologyCid, EXPECTED_MATURITY_CID);
    assert.equal(STACK_MATURITY_ONTOLOGY_CID, EXPECTED_MATURITY_CID);
    assert.deepEqual(Object.keys(STACK_MATURITY_OSDK_SCHEMA.objectTypes), ["RubricDimension","BenchmarkSubject","RoadmapStep","ReferenceHardwareSpec"]);
    assert.deepEqual(STACK_MATURITY_OSDK_SCHEMA.linkTypes.map((l) => l.apiName), ["domainRubricDimensions","dimensionRoadmapSteps"]);
    assert.deepEqual(STACK_MATURITY_OSDK_SCHEMA.actionTypes.map((a) => a.apiName), ["computeStackMaturityReport","promotePhysicalHardwareGate"]);
  });

  it("admits canonical Stack Maturity objects and executes 2-phase compute/action receipts", () => {
    const store = new SonzaiStore();
    store.registerObjectType({
      apiName: "BenchmarkSubject",
      displayName: "Benchmark Subject",
      pluralDisplayName: "Benchmark Subjects",
      primaryKey: "subjectId",
      titleProperty: "displayName",
      fields: {
        subjectId: ":sonzai/String",
        domain: ":sonzai/String",
        displayName: ":sonzai/String",
        strictHardwareVerified: ":sonzai/Bool",
        hardwareGateScore: ":sonzai/I64",
        hardwareDrivers: ":sonzai/I64",
        physicalP5Verified: ":sonzai/Bool",
      },
      required: ["subjectId", "domain", "displayName", "strictHardwareVerified", "hardwareGateScore", "hardwareDrivers"],
      closed: true,
    });
    store.registerActionType({
      apiName: "promotePhysicalHardwareGate",
      displayName: "Promote Physical Hardware Gate (7735HS P5)",
      modes: ["VALIDATE_ONLY", "VALIDATE_AND_EXECUTE"],
      authoritySource: "host-grant-intersection",
      receiptRequired: true,
      effectRow: [":maturity/promote-hardware-gate", ":ledger/append"],
      capabilities: [":host/physical-p5-promote", ":host/ledger-append"],
      paramSchema: {
        kind: ":sonzai/Record",
        fields: {
          subjectId: ":sonzai/String",
          strictHardwareVerified: ":sonzai/Bool",
          hardwareGateScore: ":sonzai/I64",
        },
        required: ["subjectId", "strictHardwareVerified", "hardwareGateScore"],
        closed: true,
      },
      execute: (params, ctx) => {
        const cur = ctx.store.objects("BenchmarkSubject").where({ field: "subjectId", op: "eq", value: params.subjectId }).first();
        if (!cur) throw new SonzaiValidationError("sonzai/dangling-reference", "Missing subject");
        ctx.store.admitObject("BenchmarkSubject", { ...cur, hardwareGateScore: params.hardwareGateScore, strictHardwareVerified: params.strictHardwareVerified });
      },
    });

    const admitted = store.admitObject("BenchmarkSubject", {
      subjectId: "aiueos",
      domain: "os",
      displayName: "AIUEOS",
      strictHardwareVerified: false,
      hardwareGateScore: 0,
      hardwareDrivers: 14,
      physicalP5Verified: false,
    });
    assert.equal(isValidCidV1(admitted.valueCid), true);

    const grant = {
      actor: "owner:7735hs",
      grantSource: "host-grant-intersection" as const,
      grantedCapabilities: [":host/physical-p5-promote", ":host/ledger-append"],
    };
    const val = store.validateAction("promotePhysicalHardwareGate", { subjectId: "aiueos", strictHardwareVerified: false, hardwareGateScore: 0 }, grant);
    assert.equal(val.ok, true);
    const exec = store.executeAction("promotePhysicalHardwareGate", { subjectId: "aiueos", strictHardwareVerified: true, hardwareGateScore: 100 }, grant);
    assert.equal(exec.verdict, "executed");
    assert.equal(exec.ambientAuthorityMinted, false);
    assert.equal(isValidCidV1(exec.receiptCid), true);
  });

  it("enforces fail-closed L0 syntax, 10 disjoint CID kinds, capability, Data != Authority, and KOTOBA-296 rejections", () => {
    assert.equal(SONZAI_CID_KINDS.length, 10);
    assert.throws(() => parsePureSForms("(ontology bad (:x #inst \"2026-12-16\"))"), (e: unknown) => e instanceof SonzaiValidationError && e.code === "oac/non-pure-form-syntax");
    assert.throws(() => validateCidSlot(":cid/ontology", { cidKind: ":cid/source-form", cid: EXPECTED_MATURITY_CID }), (e: unknown) => e instanceof SonzaiValidationError && e.code === "sonzai/cid-kind-conflation");
    assert.throws(() => validateSonzaiValue(":sonzai/CapabilitySet", [":ambient/all"]), (e: unknown) => e instanceof SonzaiValidationError && e.code === "sonzai/authority-mint-from-cid");

    const store = new SonzaiStore();
    store.registerObjectType({
      apiName: "BenchmarkSubject",
      displayName: "Benchmark Subject",
      pluralDisplayName: "Benchmark Subjects",
      primaryKey: "subjectId",
      titleProperty: "displayName",
      fields: {
        subjectId: ":sonzai/String",
        strictHardwareVerified: ":sonzai/Bool",
        hardwareGateScore: ":sonzai/I64",
        hardwareDrivers: ":sonzai/I64",
      },
    });
    assert.throws(() => store.admitObject("BenchmarkSubject", { subjectId: "aiueos", strictHardwareVerified: false, hardwareGateScore: 1, hardwareDrivers: 14 }), (e: unknown) => e instanceof SonzaiValidationError && e.code === "sonzai/kotoba-296-hardware-conflation");

    store.registerActionType({
      apiName: "promotePhysicalHardwareGate",
      displayName: "Promote Gate",
      modes: ["VALIDATE_ONLY", "VALIDATE_AND_EXECUTE"],
      authoritySource: "host-grant-intersection",
      receiptRequired: true,
      effectRow: [":maturity/promote-hardware-gate"],
      capabilities: [":host/physical-p5-promote"],
    });
    assert.throws(() => store.executeAction("promotePhysicalHardwareGate", {}, { actor: "a", grantSource: "host-grant-intersection", grantedCapabilities: [] }), (e: unknown) => e instanceof SonzaiValidationError && e.code === "sonzai/missing-capability");
    assert.throws(() => store.executeAction("promotePhysicalHardwareGate", {}, { actor: "a", grantSource: "cid-possession", grantedCapabilities: [":host/physical-p5-promote"] }), (e: unknown) => e instanceof SonzaiValidationError && e.code === "sonzai/authority-mint-from-cid");
  });
});
