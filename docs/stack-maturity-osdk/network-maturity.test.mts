// Deterministic fail-closed test suite for the proposal-only Network Maturity
// OSDK module (codex:KOTOBA-1045).
//
// Run with Node 22/26 native TS stripping:
//   node --test docs/stack-maturity-osdk/network-maturity.test.mts

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { computeDomainReport } from "./compute.mts";
import { ALL_DOMAINS } from "./maturity-data.mts";
import {
  computeNetworkMaturityReport,
  NETWORK_COMPONENT_LOCATIONS,
  NETWORK_DIMENSIONS,
  NETWORK_DIMENSION_IDS,
  NETWORK_HYPOTHESIS_SCORE_CAP,
  NETWORK_MATURITY_AS_OF,
  NetworkMaturityValidationError,
  validateNetworkDimensions,
  type NetworkMaturityDimension,
} from "./network-maturity.mts";

function clone(dimensions: readonly NetworkMaturityDimension[]): NetworkMaturityDimension[] {
  return dimensions.map((d) => ({ ...d, receipt: { ...d.receipt } }));
}

function withDimension(id: string, patch: Partial<NetworkMaturityDimension>): NetworkMaturityDimension[] {
  return clone(NETWORK_DIMENSIONS).map((d) => (d.dimensionId === id ? { ...d, ...patch, receipt: { ...d.receipt, ...(patch.receipt ?? {}) } } : d));
}

function expectCode(fn: () => unknown, code: string): void {
  assert.throws(fn, (err: unknown) => err instanceof NetworkMaturityValidationError && err.code === code);
}

describe("Network Maturity OSDK proposal — canonical dimensions and locations", () => {
  it("has exactly the 10 audit dimensions in deterministic order", () => {
    assert.deepEqual(NETWORK_DIMENSIONS.map((d) => d.dimensionId), [...NETWORK_DIMENSION_IDS]);
    assert.equal(NETWORK_DIMENSIONS.length, 10);
  });

  it("records kotoba lib/kotoba.* as canonical for ingaCore, engi, grant, dango, kotobaProtocol", () => {
    const byId = new Map(NETWORK_COMPONENT_LOCATIONS.map((c) => [c.componentId, c]));
    for (const id of ["ingaCore", "engi", "grant", "dango", "kotobaProtocol"]) {
      const loc = byId.get(id)!;
      assert.equal(loc.repo, "kotoba-lang/kotoba", id);
      assert.ok(loc.path.startsWith("lib/kotoba."), `${id} path ${loc.path}`);
    }
    assert.equal(byId.get("ingaCore")!.path, "lib/kotoba.ingaCore");
    assert.equal(byId.get("engi")!.path, "lib/kotoba.engi");
    assert.equal(byId.get("grant")!.path, "lib/kotoba.grant");
    assert.equal(byId.get("dango")!.path, "lib/kotoba.dango");
    assert.equal(byId.get("kotobaProtocol")!.path, "lib/kotoba.kotobaProtocol");
  });

  it("records the 2026-12-16 Murakumo three-way split canonical repos", () => {
    const byId = new Map(NETWORK_COMPONENT_LOCATIONS.map((c) => [c.componentId, c]));
    assert.equal(byId.get("kusanagi")!.repo, "kotoba-lang/kusanagi");
    assert.equal(byId.get("murakumo")!.repo, "kotoba-lang/murakumo");
    assert.equal(byId.get("cloud-murakumo")!.repo, "network-awai/cloud-murakumo");
    assert.equal(byId.get("cloud-murakumo-api")!.repo, "network-awai/cloud-murakumo-api");
    assert.equal(byId.get("app-murakumo")!.repo, "network-awai/app-murakumo");
    assert.equal(byId.get("yamata")!.repo, "network-awai/app-itonami-yamata");
    assert.equal(byId.get("torihiki")!.repo, "kotoba-lang/torihiki");
    assert.equal(byId.get("kotobase-control-plane")!.repo, "network-awai/kotobase-control-plane");
  });

  it("keeps murakumo-model-readiness default-ready with mishima fail-closed and owner gates at zero", () => {
    const byId = new Map(NETWORK_DIMENSIONS.map((d) => [d.dimensionId, d]));
    const readiness = byId.get("murakumo-model-readiness")!;
    assert.ok(readiness.receipt.ref.includes("GET /ready 200"));
    assert.ok(readiness.receipt.ref.includes("requested-model=qwen4-35b-a3b"));
    assert.ok(readiness.receipt.ref.includes("?model=mishima 503"));
    assert.ok(readiness.receipt.ref.includes("configured=8 available=8"));
    for (const id of ["independent-multi-operator", "network-physical-and-slo"]) {
      const dim = byId.get(id)!;
      assert.equal(dim.requiresOwner, true, id);
      assert.equal(dim.evidenceKind, "requiresOwner", id);
      assert.equal(dim.score, 0, id);
    }
    for (const id of ["inga-consensus-core", "engi-gossip-warrants", "grant-dango-delegation", "torihiki-exchange-state", "kotobase-control-plane"]) {
      const dim = byId.get(id)!;
      assert.equal(dim.evidenceKind, "hypothesis", id);
      assert.ok(dim.score <= NETWORK_HYPOTHESIS_SCORE_CAP, `${id} score ${dim.score}`);
    }
  });

  it("records read-only cloud-itonami/app-itonami-torihiki-node#63 verification with zero score change", () => {
    const loc = NETWORK_COMPONENT_LOCATIONS.find((c) => c.componentId === "torihiki")!;
    const dim = NETWORK_DIMENSIONS.find((d) => d.dimensionId === "torihiki-exchange-state")!;
    assert.equal(dim.score, 28);
    for (const s of ["42e6f020", "5/5 git pins resolve", "test:deploy 6/6", "osdk check PASS", "missing bb on gad + nbb_deps.js"]) {
      assert.ok(loc.note.includes(s), `loc.note missing ${s}`);
      assert.ok(dim.boundaryNote.includes(s), `boundaryNote missing ${s}`);
    }
  });
});

describe("Network Maturity OSDK proposal — deterministic compute", () => {
  it("recomputes the same report twice and never mutates the input", () => {
    const input = clone(NETWORK_DIMENSIONS);
    const before = JSON.stringify(input);
    const a = computeNetworkMaturityReport(input);
    const b = computeNetworkMaturityReport(input);
    assert.deepEqual(a, b);
    assert.equal(JSON.stringify(a), JSON.stringify(b));
    assert.equal(JSON.stringify(input), before);
  });

  it("returns arithmetic mean, strict geometric mean 0, floored diagnostic and owner-gate isolation", () => {
    const report = computeNetworkMaturityReport();
    assert.equal(report.proposalOnly, true);
    assert.equal(report.dataIsNotAuthority, true);
    assert.equal(report.grantsAuthority, false);
    assert.equal(report.asOf, NETWORK_MATURITY_AS_OF);
    // (55+50+38+28+28+30+28+22+0+0)/10 = 27.9 exactly.
    assert.equal(report.arithmeticMean, 27.9);
    assert.equal(report.geometricMeanStrict, 0);
    assert.equal(report.geometricMeanFloored, 16.52);
    assert.ok(report.geometricMeanStrict <= report.geometricMeanFloored);
    assert.ok(report.geometricMeanFloored <= report.arithmeticMean);
    assert.equal(report.ownerGateCount, 2);
    assert.deepEqual(report.ownerGatedDimensionIds, ["independent-multi-operator", "network-physical-and-slo"]);
    assert.deepEqual(report.zeroDimensions, ["independent-multi-operator", "network-physical-and-slo"]);
    assert.deepEqual(report.staleReceipts, []);
    // Owner gates contribute 0 and never lift the non-owner dimensions.
    const agentOnly = report.dimensions.filter((d) => !d.requiresOwner);
    assert.equal(agentOnly.length, 8);
    assert.ok(agentOnly.every((d) => d.evidenceKind !== "requiresOwner"));
  });

  it("strict geometric mean is non-zero only when no dimension is zero", () => {
    const lifted = clone(NETWORK_DIMENSIONS).map((d) =>
      d.requiresOwner ? { ...d, requiresOwner: false, evidenceKind: "observed" as const, score: 10 } : d,
    );
    const report = computeNetworkMaturityReport(lifted);
    assert.ok(report.geometricMeanStrict > 0);
    assert.equal(report.ownerGateCount, 0);
  });
});

describe("Network Maturity OSDK proposal — fail-closed negatives", () => {
  it("rejects a missing dimension", () => {
    const missing = clone(NETWORK_DIMENSIONS).filter((d) => d.dimensionId !== "engi-gossip-warrants");
    expectCode(() => computeNetworkMaturityReport(missing), "NETWORK_DIMENSION_MISSING");
  });

  it("rejects an unknown or duplicate dimension", () => {
    const unknown = [...clone(NETWORK_DIMENSIONS), { ...clone(NETWORK_DIMENSIONS)[0]!, dimensionId: "bogus-dimension" as never }];
    expectCode(() => computeNetworkMaturityReport(unknown), "NETWORK_DIMENSION_UNKNOWN");
    const dup = [...clone(NETWORK_DIMENSIONS), clone(NETWORK_DIMENSIONS)[0]!];
    expectCode(() => computeNetworkMaturityReport(dup), "NETWORK_DIMENSION_DUPLICATE");
  });

  it("rejects out-of-range scores (below 0, above 100, NaN)", () => {
    for (const bad of [-1, 101, Number.NaN]) {
      expectCode(() => computeNetworkMaturityReport(withDimension("murakumo-fleet-live", { score: bad })), "NETWORK_SCORE_OUT_OF_RANGE");
    }
  });

  it("rejects a missing receipt (empty ref or empty observedAt)", () => {
    expectCode(
      () => computeNetworkMaturityReport(withDimension("inga-consensus-core", { receipt: { ref: "", observedAt: "2026-12-21T08:48:12Z", source: "test" } })),
      "NETWORK_RECEIPT_MISSING",
    );
    expectCode(
      () => computeNetworkMaturityReport(withDimension("inga-consensus-core", { receipt: { ref: "x", observedAt: "", source: "test" } })),
      "NETWORK_RECEIPT_MISSING",
    );
  });

  it("rejects a stale receipt relative to asOf", () => {
    expectCode(
      () => computeNetworkMaturityReport(withDimension("murakumo-fleet-live", { receipt: { ref: "old", observedAt: "2026-01-01T00:00:00Z", source: "test" } })),
      "NETWORK_RECEIPT_STALE",
    );
  });

  it("rejects a future receipt relative to asOf", () => {
    expectCode(
      () => computeNetworkMaturityReport(withDimension("murakumo-fleet-live", { receipt: { ref: "future", observedAt: "2027-01-01T00:00:00Z", source: "test" } })),
      "NETWORK_RECEIPT_FUTURE",
    );
  });

  it("rejects requiresOwner violations (positive score or wrong evidence kind)", () => {
    expectCode(
      () => computeNetworkMaturityReport(withDimension("independent-multi-operator", { score: 1 })),
      "NETWORK_REQUIRES_OWNER_VIOLATION",
    );
    expectCode(
      () => computeNetworkMaturityReport(withDimension("network-physical-and-slo", { evidenceKind: "observed" })),
      "NETWORK_REQUIRES_OWNER_VIOLATION",
    );
    expectCode(
      () => computeNetworkMaturityReport(withDimension("murakumo-fleet-live", { evidenceKind: "requiresOwner" })),
      "NETWORK_REQUIRES_OWNER_VIOLATION",
    );
  });

  it("rejects hypothesis inflation above the cap", () => {
    expectCode(
      () => computeNetworkMaturityReport(withDimension("inga-consensus-core", { score: NETWORK_HYPOTHESIS_SCORE_CAP + 1 })),
      "NETWORK_HYPOTHESIS_INFLATION",
    );
  });

  it("validates the canonical dimensions directly", () => {
    const { asOfMs, maxReceiptAgeMs } = validateNetworkDimensions(NETWORK_DIMENSIONS);
    assert.ok(Number.isFinite(asOfMs));
    assert.ok(maxReceiptAgeMs > 0);
  });
});

describe("Network Maturity OSDK proposal — canonical scores untouched", () => {
  it("does not mutate canonical Kotoba / Amu / AIUEOS scores", () => {
    const before = ALL_DOMAINS.map((d) => {
      const target = d.subjects.find((s) => s.subjectId === d.targetSubjectId)!;
      const report = computeDomainReport(d);
      return { domain: d.domain, scores: { ...target.scores }, engineering: report.targetScore.engineeringReadiness, full: report.targetScore.fullWorldClassMaturity };
    });
    const snapshot = JSON.stringify(before);
    void computeNetworkMaturityReport();
    void computeNetworkMaturityReport(clone(NETWORK_DIMENSIONS));
    const after = ALL_DOMAINS.map((d) => {
      const target = d.subjects.find((s) => s.subjectId === d.targetSubjectId)!;
      const report = computeDomainReport(d);
      return { domain: d.domain, scores: { ...target.scores }, engineering: report.targetScore.engineeringReadiness, full: report.targetScore.fullWorldClassMaturity };
    });
    assert.equal(JSON.stringify(after), snapshot);
    // Canonical anchors stay exact (compute.mts / maturity-data.mts untouched).
    assert.equal(after.find((x) => x.domain === "language")!.engineering, 94.78);
    assert.equal(after.find((x) => x.domain === "compiler")!.engineering, 95.43);
    assert.equal(after.find((x) => x.domain === "os")!.engineering, 63.94);
  });
});
