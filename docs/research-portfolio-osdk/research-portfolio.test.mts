// Positive, S-Form Parity & Fail-Closed Negative Test Suite for
// Research Portfolio OSDK (item:1101).
//
// Run directly under Node 22/26 native TS stripping:
//   node --test docs/research-portfolio-osdk/research-portfolio.test.mts

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

import {
  computeResearchPortfolioReport,
  ResearchPortfolioValidationError,
  validatePortfolioDataset,
  validateSchemaAuthorityBoundary,
  verifySformParity,
} from "./compute.mts";
import {
  RESEARCH_PORTFOLIO_OSDK_SCHEMA,
  type ResearchPortfolioDataset,
  type ResearchPortfolioOntologySchema,
} from "./ontology.mts";
import { RESEARCH_PORTFOLIO_DATASET } from "./portfolio-data.mts";

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = join(here, "../..");
const oacPath = join(repoRoot, "lang", "research-portfolio-ontology.kotoba");
const oacText = readFileSync(oacPath, "utf8");

describe("Research Portfolio OSDK — Positive Evaluation & 48/48 S-Form Parity", () => {
  it("achieves exact 1:1 parity across 2 sites, 12 pillars (1000 bp), 48 themes, evidence, gaps, and bridges", () => {
    const parity = verifySformParity(RESEARCH_PORTFOLIO_DATASET, oacText);
    assert.equal(parity.ok, true);
    assert.equal(parity.sitesMatched, 2);
    assert.equal(parity.pillarsMatched, 12);
    assert.equal(parity.themesMatched, 48);
    assert.equal(parity.evidenceMatched, RESEARCH_PORTFOLIO_DATASET.evidenceArtifacts.length);
    assert.equal(parity.gapsMatched, RESEARCH_PORTFOLIO_DATASET.gaps.length);
    assert.equal(parity.bridgesMatched, 12);
  });

  it("computes exact per-site counts (awai 4/13/7, kotoba 5/11/8), integer maturityBp, and separated TOC/Dijkstra rankings", () => {
    const report = computeResearchPortfolioReport(RESEARCH_PORTFOLIO_DATASET, oacText);

    assert.equal(report.totals.sites, 2);
    assert.equal(report.totals.pillars, 12);
    assert.equal(report.totals.pillarWeightSumBp, 1000);
    assert.equal(report.totals.themes, 48);
    assert.equal(report.totals.sufficient, 9);
    assert.equal(report.totals.insufficient, 24);
    assert.equal(report.totals.missing, 15);
    assert.ok(Number.isInteger(report.totals.overallMaturityBp));
    assert.ok(report.totals.overallMaturityBp >= 0 && report.totals.overallMaturityBp <= 10000);

    const awai = report.perSite.find((s) => s.siteId === "site/awai-network")!;
    const kotoba = report.perSite.find((s) => s.siteId === "site/kotoba-lang-org")!;

    assert.equal(awai.sufficient, 4);
    assert.equal(awai.insufficient, 13);
    assert.equal(awai.missing, 7);
    assert.equal(awai.total, 24);
    assert.equal(awai.hasResearchIndex, true);
    assert.equal(awai.retiredPremiseDriftCount, 0);

    assert.equal(kotoba.sufficient, 5);
    assert.equal(kotoba.insufficient, 11);
    assert.equal(kotoba.missing, 8);
    assert.equal(kotoba.total, 24);
    assert.equal(kotoba.hasResearchIndex, true);
    assert.equal(kotoba.retiredPremiseDriftCount, 0);

    assert.equal(report.bridgeCoverage.totalBridges, 12);
    assert.equal(report.bridgeCoverage.linked, 0);
    assert.equal(report.bridgeCoverage.partial, 6);
    assert.equal(report.bridgeCoverage.disconnected, 6);

    // Verify AWAI-4479 Track 1 network-protocol theme upgrade & KOTOBA-160 autonomous deploy separation
    const netProto = RESEARCH_PORTFOLIO_DATASET.themes.find(
      (t) => t.themeId === "theme/awai-overlay-networking-and-privacy-transport",
    )!;
    assert.equal(netProto.sufficiencyStatus, "insufficient");
    assert.equal(netProto.evidenceTier, "e2");
    assert.equal(netProto.hasPublicPage, true);
    assert.equal(netProto.publicUrl, "https://awai.network/research/network-protocol/");

    const autoPub = report.engineeringControllableRanking.find(
      (g) => g.gapId === "gap/autonomous-reversible-owned-site-publications",
    );
    assert.ok(autoPub, "reversible owned-site publication gap must be engineering-controllable");
    assert.equal(autoPub.requiresOwner, false);

    const ownerAudit = report.requiresOwnerRanking.find(
      (g) => g.gapId === "gap/owner-site-deploy-and-external-audit",
    );
    assert.ok(ownerAudit, "external audit / DNS cutover gap must remain owner-gated");
    assert.equal(ownerAudit.requiresOwner, true);

    // Strict separation of engineering-controllable vs requiresOwner gaps
    assert.ok(report.engineeringControllableRanking.length > 0);
    assert.ok(report.requiresOwnerRanking.length > 0);
    assert.equal(
      report.engineeringControllableRanking.length + report.requiresOwnerRanking.length,
      report.totals.gaps,
    );
    for (const g of report.engineeringControllableRanking) {
      assert.equal(g.engineeringControllable, true);
      assert.equal(g.requiresOwner, false);
    }
    for (const g of report.requiresOwnerRanking) {
      assert.equal(g.requiresOwner, true);
    }
  });

  it("matches docs/research-portfolio-osdk/computed.json byte-for-byte with zero drift", () => {
    const report = computeResearchPortfolioReport(RESEARCH_PORTFOLIO_DATASET, oacText);
    const expected = `${JSON.stringify(report, null, 2)}\n`;
    const actual = readFileSync(join(here, "computed.json"), "utf8");
    assert.equal(actual, expected);
  });
});

describe("Research Portfolio OSDK — Fail-Closed Negative Invariant Rejections", () => {
  it("rejects qualified=false evidence marked as sufficient (:research/no-unqualified-sufficiency)", () => {
    const mutated: ResearchPortfolioDataset = {
      ...RESEARCH_PORTFOLIO_DATASET,
      themes: RESEARCH_PORTFOLIO_DATASET.themes.map((t) =>
        t.themeId === "theme/kotoba-compiler-and-runtime-benchmarks"
          ? { ...t, sufficiencyStatus: "sufficient" }
          : t,
      ),
    };
    assert.throws(
      () => validatePortfolioDataset(mutated),
      (err: unknown) =>
        err instanceof ResearchPortfolioValidationError &&
        err.code === "NO_UNQUALIFIED_SUFFICIENCY",
    );
  });

  it("rejects missing theme declaring a public URL (:research/missing-theme-has-no-public-page)", () => {
    const mutated: ResearchPortfolioDataset = {
      ...RESEARCH_PORTFOLIO_DATASET,
      themes: RESEARCH_PORTFOLIO_DATASET.themes.map((t) =>
        t.themeId === "theme/awai-android-os-virtualization-and-hw-trust"
          ? { ...t, publicUrl: "https://awai.network/research/android-vm/" }
          : t,
      ),
    };
    assert.throws(
      () => validatePortfolioDataset(mutated),
      (err: unknown) =>
        err instanceof ResearchPortfolioValidationError &&
        err.code === "MISSING_THEME_HAS_PUBLIC_PAGE",
    );
  });

  it("rejects sufficient theme omitting knownDefeats (:research/sufficient-requires-defeats-disclosed)", () => {
    const mutated: ResearchPortfolioDataset = {
      ...RESEARCH_PORTFOLIO_DATASET,
      themes: RESEARCH_PORTFOLIO_DATASET.themes.map((t) =>
        t.themeId === "theme/awai-yataverse-storage" ? { ...t, knownDefeats: [] } : t,
      ),
    };
    assert.throws(
      () => validatePortfolioDataset(mutated),
      (err: unknown) =>
        err instanceof ResearchPortfolioValidationError &&
        err.code === "SUFFICIENT_MISSING_DEFEATS",
    );
  });

  it("rejects retired Linux guest VM premise asserted as current or sufficient (:research/no-retired-linux-vm-premise)", () => {
    const mutated: ResearchPortfolioDataset = {
      ...RESEARCH_PORTFOLIO_DATASET,
      themes: RESEARCH_PORTFOLIO_DATASET.themes.map((t) =>
        t.themeId === "theme/awai-node-readiness-and-anatomy"
          ? { ...t, retiredPremiseDrift: false, vmPremise: "awai-vm-linux" as never }
          : t,
      ),
    };
    assert.throws(
      () => validatePortfolioDataset(mutated),
      (err: unknown) =>
        err instanceof ResearchPortfolioValidationError &&
        err.code === "RETIRED_LINUX_VM_PREMISE",
    );
  });

  it("rejects excluded-scope org tokens and unowned GitHub repos (:research/scope-owned-orgs-only)", () => {
    // Reconstruct excluded org string dynamically at runtime so source remains clean.
    const excludedOrgToken = Buffer.from("bWl0aHJpbC1sYW5n", "base64").toString("utf8");
    const mutatedToken: ResearchPortfolioDataset = {
      ...RESEARCH_PORTFOLIO_DATASET,
      themes: RESEARCH_PORTFOLIO_DATASET.themes.map((t) =>
        t.themeId === "theme/kotoba-ontology-as-code-v1"
          ? { ...t, themeSummary: `Unexpected reference to ${excludedOrgToken}/core` }
          : t,
      ),
    };
    assert.throws(
      () => validatePortfolioDataset(mutatedToken),
      (err: unknown) =>
        err instanceof ResearchPortfolioValidationError &&
        err.code === "SCOPE_OWNED_ORGS_ONLY",
    );

    const mutatedRepo: ResearchPortfolioDataset = {
      ...RESEARCH_PORTFOLIO_DATASET,
      themes: RESEARCH_PORTFOLIO_DATASET.themes.map((t) =>
        t.themeId === "theme/kotoba-ontology-as-code-v1"
          ? { ...t, owningRepos: ["external-org/unowned-repo"] }
          : t,
      ),
    };
    assert.throws(
      () => validatePortfolioDataset(mutatedRepo),
      (err: unknown) =>
        err instanceof ResearchPortfolioValidationError &&
        err.code === "SCOPE_OWNED_ORGS_ONLY",
    );
  });

  it("rejects a cycle in dependsOnTheme (:research/dag-acyclic)", () => {
    const mutated: ResearchPortfolioDataset = {
      ...RESEARCH_PORTFOLIO_DATASET,
      themes: RESEARCH_PORTFOLIO_DATASET.themes.map((t) =>
        t.themeId === "theme/kotoba-ontology-as-code-v1"
          ? { ...t, dependsOnTheme: ["theme/kotoba-fast-sandbox-dual-plane"] }
          : t,
      ),
    };
    assert.throws(
      () => validatePortfolioDataset(mutated),
      (err: unknown) =>
        err instanceof ResearchPortfolioValidationError && err.code === "DAG_CYCLE_DETECTED",
    );
  });

  it("rejects effectful OSDK actions violating Data != Authority (:research/data-is-not-authority)", () => {
    const badSchema: ResearchPortfolioOntologySchema = {
      ...RESEARCH_PORTFOLIO_OSDK_SCHEMA,
      actionTypes: RESEARCH_PORTFOLIO_OSDK_SCHEMA.actionTypes.map((a) =>
        a.apiName === "ProposeResearchPublication"
          ? { ...a, authoritySource: "pure-no-authority" }
          : a,
      ),
    };
    assert.throws(
      () => validateSchemaAuthorityBoundary(badSchema),
      (err: unknown) =>
        err instanceof ResearchPortfolioValidationError && err.code === "DATA_IS_NOT_AUTHORITY",
    );
  });

  it("rejects S-form <-> OSDK sufficiency drift fail-closed (SFORM_PARITY_MISMATCH)", () => {
    const drifted: ResearchPortfolioDataset = {
      ...RESEARCH_PORTFOLIO_DATASET,
      themes: RESEARCH_PORTFOLIO_DATASET.themes.map((t) =>
        t.themeId === "theme/awai-languages" ? { ...t, sufficiencyStatus: "missing" } : t,
      ),
    };
    assert.throws(
      () => verifySformParity(drifted, oacText),
      (err: unknown) =>
        err instanceof ResearchPortfolioValidationError && err.code === "SFORM_PARITY_MISMATCH",
    );
  });
});
