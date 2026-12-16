import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

import {
  BASELINE_ECOSYSTEM_PRODUCTION_SLO_SCORE,
  BASELINE_EXTERNAL_USER_VALIDATION_SCORE,
  D6SloValidationError,
  KOTOBA_D6_SLO_KIT_SCHEMA,
  checkD6SloReadiness,
  createSampleValidExternalStudyFixture,
  evaluateConsentScopeK164,
  loadAndVerifyD6Ontology,
  runD6SloCli,
  runD6SloNegativeControls,
  validateD6StudyBundle,
  validateProductionSloLedger,
  validateRecruitmentNotice,
  type D6SloRefusalCode,
} from "./kotoba-d6-slo-kit.mts";
import { isValidCidV1, isValidSha256Hex } from "./kotoba-pkg-registry.mts";

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");

function assertD6Refusal(fn: () => unknown, expectedCode: D6SloRefusalCode): void {
  let caught: unknown;
  try {
    fn();
  } catch (err) {
    caught = err;
  }
  assert.ok(
    caught instanceof D6SloValidationError,
    `Expected D6SloValidationError(${expectedCode}), got ${String(caught)}`,
  );
  assert.equal(caught.code, expectedCode);
}

describe("Kotoba D6 External User Validation & 90-Day Production SLO Ontology Kit", () => {
  it("parses lang/d6-user-validation-ontology.kotoba, enforces docs/user-validation.edn parity, and keeps scores at 12 & 8 (requiresOwner: true)", () => {
    const ont = loadAndVerifyD6Ontology(REPO_ROOT);
    assert.equal(ont.moduleName, "kotoba.d6-slo.ontology");
    assert.equal(isValidCidV1(ont.ontologyCid), true);
    assert.equal(ont.classCount, 5);
    assert.equal(ont.invariantCount, 7);
    assert.equal(ont.actionCount, 2);
    assert.equal(ont.userValidationDocVerified, true);

    const r1 = checkD6SloReadiness(REPO_ROOT, { mode: "check-readiness" });
    const r2 = checkD6SloReadiness(REPO_ROOT, { mode: "check-readiness" });
    assert.equal(r1.schema, KOTOBA_D6_SLO_KIT_SCHEMA);
    assert.equal(r1.ok, true);
    assert.equal(r1.scores.externalUserValidation, BASELINE_EXTERNAL_USER_VALIDATION_SCORE);
    assert.equal(r1.scores.ecosystemProductionSlo, BASELINE_ECOSYSTEM_PRODUCTION_SLO_SCORE);
    assert.equal(r1.scores.externalUserValidation, 12);
    assert.equal(r1.scores.ecosystemProductionSlo, 8);
    assert.equal(r1.d6Gate.status, "pending");
    assert.equal(r1.d6Gate.requiresOwner, true);
    assert.equal(r1.d6Gate.verifiedExternalUsers, 0);
    assert.equal(r1.sloGate.status, "pending");
    assert.equal(r1.sloGate.requiresOwner, true);
    assert.equal(r1.sloGate.verifiedWindowDays, 0);
    assert.equal(r1.maturityDataFloorPreserved, true);
    assert.equal(isValidSha256Hex(r1.digest.dagCborSha256), true);
    assert.equal(isValidCidV1(r1.digest.dagCborCid), true);
    assert.equal(r1.digest.dagCborSha256, r2.digest.dagCborSha256);
    assert.equal(r1.digest.dagCborCid, r2.digest.dagCborCid);
  });

  it("computes KOTOBA-164 consent scope deterministically and validates genuine 3-user + 90-day external schemas", () => {
    const kLocal = evaluateConsentScopeK164({
      reversible: true,
      impactScope: "local-study",
      externalTransmission: false,
      personalData: false,
      ownedDestinationOnly: true,
    });
    assert.equal(kLocal.consentScope, "essential-study-telemetry");
    assert.equal(kLocal.requiresOwner, false);
    assert.equal(kLocal.thirdPartyAnalyticsAllowed, false);

    const kPersonal = evaluateConsentScopeK164({
      reversible: true,
      impactScope: "cross-repo",
      externalTransmission: true,
      personalData: true,
      ownedDestinationOnly: true,
    });
    assert.equal(kPersonal.consentScope, "withdrawable-opt-in-study");
    assert.equal(kPersonal.requiresOwner, true);

    // Positive 3-external-human + 90d SLO schema check (still requiresOwner: true in readiness receipt)
    const fx = createSampleValidExternalStudyFixture({ ownerVerified: true });
    const studyVer = validateD6StudyBundle(fx.study);
    assert.equal(studyVer.qualifiedExternalUsers, 3);
    assert.equal(studyVer.d6GateSatisfied, true);
    const sloVer = validateProductionSloLedger(fx.sloLedger!);
    assert.equal(sloVer.sloGateSatisfied, true);

    const readinessWithSample = checkD6SloReadiness(REPO_ROOT, {
      mode: "verify",
      bundle: fx,
    });
    assert.equal(readinessWithSample.ok, true);
    assert.equal(readinessWithSample.d6Gate.status, "verified");
    assert.equal(readinessWithSample.d6Gate.requiresOwner, true);
    assert.equal(readinessWithSample.sloGate.status, "verified");
    assert.equal(readinessWithSample.sloGate.requiresOwner, true);
    assert.equal(readinessWithSample.scores.externalUserValidation, 12);
    assert.equal(readinessWithSample.scores.ecosystemProductionSlo, 8);
  });

  it("fails closed against synthetic/agent-proxy runs, PII leaks, policy violations, and premature score inflation", () => {
    const negs = runD6SloNegativeControls();
    assert.ok(negs.length >= 10);
    for (const c of negs) {
      assert.equal(c.refused, true, `${c.id} must refuse`);
      assert.equal(c.matched, true, `${c.id}: expected ${c.expectedCode}, got ${c.actualCode}`);
    }

    const fx = createSampleValidExternalStudyFixture();
    assertD6Refusal(
      () => validateRecruitmentNotice({ ...fx.study.recruitmentNotice, paidPromotionUsed: true }),
      "D6_RECRUITMENT_POLICY_VIOLATION",
    );
    assertD6Refusal(
      () => validateRecruitmentNotice({ ...fx.study.recruitmentNotice, individualColdOutreach: true }),
      "D6_RECRUITMENT_POLICY_VIOLATION",
    );
    assertD6Refusal(
      () =>
        validateD6StudyBundle({
          ...fx.study,
          observations: fx.study.observations.map((o, i) =>
            i === 0 ? { ...o, taskPassRateBp: 5000 } : o,
          ),
        }),
      "D6_TASK_PROTOCOL_INVALID",
    );
    assertD6Refusal(
      () => validateProductionSloLedger({ ...fx.sloLedger!, synthetic: true }),
      "SLO_SYNTHETIC_TELEMETRY_REFUSED",
    );
    assertD6Refusal(
      () => validateProductionSloLedger({ ...fx.sloLedger!, externalDeployments: 0 }),
      "SLO_SYNTHETIC_TELEMETRY_REFUSED",
    );
    assertD6Refusal(
      () => validateProductionSloLedger({ ...fx.sloLedger!, sev1Breaches: 1 }),
      "SLO_WINDOW_INSUFFICIENT",
    );
    assertD6Refusal(
      () =>
        validateProductionSloLedger({
          ...fx.sloLedger!,
          ownerVerified: false,
          claimedEcosystemProductionSlo: 85,
        }),
      "D6_PREMATURE_SCORE_INFLATION_REFUSED",
    );
  });

  it("supports CLI --verify and --check-readiness and fails closed with exitCode 1 on synthetic --input", () => {
    const cliReady = runD6SloCli(["--check-readiness"], REPO_ROOT);
    const cliVerify = runD6SloCli(["--verify"], REPO_ROOT);
    assert.equal(cliReady.exitCode, 0);
    assert.equal(cliVerify.exitCode, 0);

    const tmp = mkdtempSync(join(tmpdir(), "kotoba-d6-slo-cli-"));
    try {
      const badBundle = createSampleValidExternalStudyFixture();
      const syntheticBundle = {
        ...badBundle,
        study: {
          ...badBundle.study,
          observations: badBundle.study.observations.map((o, i) =>
            i === 0 ? { ...o, participantClass: "agent-proxy" } : o,
          ),
        },
      };
      const inPath = join(tmp, "synthetic-d6.json");
      writeFileSync(inPath, JSON.stringify(syntheticBundle, null, 2), "utf8");
      const badCli = runD6SloCli(["--verify", "--input", inPath], REPO_ROOT);
      assert.equal(badCli.exitCode, 1);
      assert.equal(
        (badCli.output as { refusal?: { code?: string } }).refusal?.code,
        "D6_SYNTHETIC_OR_AGENT_PROXY_REFUSED",
      );
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });
});
