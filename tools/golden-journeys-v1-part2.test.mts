/**
 * Golden Journey v1 Part 2 — Headless Deterministic E2E Suite (KOTOBA-1106 / AWAI-4729 §7.5).
 *
 *   3. gj-kotoba-03-murakumo-route-fallback: local Qwen4 64K budget routing contract -> fail-closed
 *      when offline (zero silent external fallback)
 *   4. gj-kotoba-04-capability-conformance: 43 neutral JSON cases covering allow/deny/owner/unsupported
 *      + 12/12 rule-removal mutation detection + all 24 existing repo lang/capability-conformance/*.edn fixtures
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

import {
  CAPABILITY_RULE_IDS,
  MURAKUMO_LOCAL_QWEN4_CONTEXT_TOKENS,
  MURAKUMO_PUBLIC_QWEN4_CONTEXT_TOKENS,
  computeEwma,
  computeLatencyTier,
  ednGet,
  evaluateRepoEdnConformanceCase,
  extractCanonicalCapabilityKinds,
  isProbeAnswerValid,
  parseEdn,
  routeMurakumoQwen4Request,
  runNeutralConformanceSuite,
  runRuleRemovalMutationSuite,
  type MurakumoLaneNode,
  type MurakumoRoutePolicy,
  type NeutralCapabilityCase,
} from "./golden-journeys-part2.mts";

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = join(here, "..");

function makeLane(overrides: Partial<MurakumoLaneNode> & { readonly id: string }): MurakumoLaneNode {
  return {
    alive: true,
    probeVerified: true,
    probeAnswer: "5",
    contextTokens: MURAKUMO_LOCAL_QWEN4_CONTEXT_TOKENS,
    defaultMaxTokens: 1024,
    slots: 1,
    inflight: 0,
    ewmaMs: 1200,
    lastUsed: 1,
    ...overrides,
  };
}

const strictPolicy: MurakumoRoutePolicy = {
  allowSilentExternalFallback: false,
  externalProviders: ["https://external.example.com/v1/chat/completions"],
};

describe("gj-kotoba-03-murakumo-route-fallback", () => {
  it("aligns with canonical lang/compat/murakumo/infer/chat_route.kotoba predicates", () => {
    const src = readFileSync(join(repoRoot, "lang/compat/murakumo/infer/chat_route.kotoba"), "utf8");
    for (const sym of ["probe-ok?", "fits?", "eligible?", "order-key", "pick"]) {
      assert.ok(src.includes(`(defn ${sym}`), `Expected ${sym} in chat_route.kotoba`);
    }
    assert.equal(isProbeAnswerValid("5"), true);
    assert.equal(isProbeAnswerValid("答えは5。"), true);
    assert.equal(isProbeAnswerValid("00000"), false);
    assert.equal(isProbeAnswerValid(""), false);
    assert.equal(computeEwma("unmeasured", 1000), 1000);
    assert.equal(computeEwma(1000, 2000, 0.3), 1300);
    assert.equal(computeLatencyTier("unmeasured"), 0);
    assert.equal(computeLatencyTier(5000), 0);
    assert.equal(computeLatencyTier(15000), 1);
    assert.equal(computeLatencyTier(15001), 2);
  });

  it("routes local Qwen4 64K requests deterministically by priority, EWMA tier, LRU, and exact context budget", () => {
    const lanes = [
      makeLane({ id: "lane-low-prio", lowPriority: true, ewmaMs: 500, lastUsed: 0 }),
      makeLane({ id: "lane-slow", ewmaMs: 18000, lastUsed: 0 }),
      makeLane({ id: "lane-fast-recent", ewmaMs: 900, lastUsed: 99 }),
      makeLane({ id: "lane-fast-lru", ewmaMs: 1400, lastUsed: 5 }),
      makeLane({ id: "lane-unprobed-health200", probeVerified: false, probeAnswer: "", ewmaMs: 100, lastUsed: 0 }),
    ];

    const exact64k = routeMurakumoQwen4Request(
      lanes,
      { requestId: "req-64k", model: "qwen4-35b-a3b", promptTokens: 64512, maxTokens: 1024, requiredAaScore: 24 },
      strictPolicy,
    );
    assert.equal(exact64k.decision, "route-local");
    assert.equal(exact64k.selectedNodeId, "lane-fast-lru");
    assert.equal(exact64k.plane, "local-qwen4-64k");
    assert.equal(exact64k.remainingContextTokens, 0);
    assert.equal(exact64k.externalFallbackAttempted, false);
    assert.deepEqual(exact64k.externalEndpointsContacted, []);

    // Repeat determinism
    const exact64kRepeat = routeMurakumoQwen4Request(
      [...lanes].reverse(),
      { requestId: "req-64k", model: "qwen4-35b-a3b", promptTokens: 64512, maxTokens: 1024, requiredAaScore: 24 },
      strictPolicy,
    );
    assert.equal(exact64kRepeat.receiptDigest, exact64k.receiptDigest);

    // 64K + 1 token fails closed without silent external fallback
    const overBudget = routeMurakumoQwen4Request(
      lanes,
      { requestId: "req-64k-plus1", model: "qwen4-35b-a3b", promptTokens: 64513, maxTokens: 1024, requiredAaScore: 24 },
      strictPolicy,
    );
    assert.equal(overBudget.decision, "deny");
    assert.equal(overBudget.reason, "context-budget-exceeded");
    assert.equal(overBudget.externalFallbackAttempted, false);

    // Public-slot-sized (16K) lane rejects 32K prompt while 64K local lane admits it
    const publicOnly = [makeLane({ id: "pub-16k", contextTokens: MURAKUMO_PUBLIC_QWEN4_CONTEXT_TOKENS })];
    const pubDeny = routeMurakumoQwen4Request(
      publicOnly,
      { requestId: "req-32k", model: "qwen4-35b-a3b", promptTokens: 32000, maxTokens: 512, requiredAaScore: 25 },
      strictPolicy,
    );
    assert.equal(pubDeny.decision, "deny");
    assert.equal(pubDeny.reason, "context-budget-exceeded");
  });

  it("fails closed when all local lanes are offline or fail probes with zero silent external fallback", () => {
    const offlineLanes = [
      makeLane({ id: "lane-down", alive: false }),
      makeLane({ id: "lane-degenerate", alive: true, probeVerified: true, probeAnswer: "999999" }),
    ];
    const res = routeMurakumoQwen4Request(
      offlineLanes,
      { requestId: "req-offline", model: "qwen4-35b-a3b", promptTokens: 512, maxTokens: 256, requiredAaScore: 20 },
      strictPolicy,
    );
    assert.equal(res.decision, "fail-closed");
    assert.equal(res.reason, "offline-no-live-local-lane");
    assert.equal(res.selectedNodeId, null);
    assert.equal(res.plane, "none");
    assert.equal(res.externalFallbackAttempted, false);
    assert.deepEqual(res.externalEndpointsContacted, []);
  });

  it("rejects silent-fallback policy flag, high AA-band silent escalation, invalid budgets, and reports wait when busy", () => {
    const lanes = [makeLane({ id: "lane-busy", inflight: 1, slots: 1 })];

    const badPolicy = routeMurakumoQwen4Request(
      lanes,
      { requestId: "req-bad-pol", model: "qwen4-35b-a3b", promptTokens: 100, requiredAaScore: 20 },
      { allowSilentExternalFallback: true, externalProviders: ["https://external.example.com/v1"] },
    );
    assert.equal(badPolicy.decision, "deny");
    assert.equal(badPolicy.reason, "green-cross-silent-fallback-forbidden");
    assert.equal(badPolicy.externalFallbackAttempted, false);

    const highAa = routeMurakumoQwen4Request(
      [makeLane({ id: "lane-free" })],
      { requestId: "req-high-aa", model: "qwen4-35b-a3b", promptTokens: 100, requiredAaScore: 34 },
      strictPolicy,
    );
    assert.equal(highAa.decision, "deny");
    assert.equal(highAa.reason, "aa-band-exceeds-local-qwen4-no-silent-fallback");
    assert.equal(highAa.requiresExplicitEscalation, true);
    assert.equal(highAa.externalFallbackAttempted, false);

    const invalidTokens = routeMurakumoQwen4Request(
      [makeLane({ id: "lane-free" })],
      { requestId: "req-neg", model: "qwen4-35b-a3b", promptTokens: -1, requiredAaScore: 20 },
      strictPolicy,
    );
    assert.equal(invalidTokens.decision, "deny");
    assert.equal(invalidTokens.reason, "invalid-token-budget");

    const waitRes = routeMurakumoQwen4Request(
      lanes,
      { requestId: "req-wait", model: "qwen4-35b-a3b", promptTokens: 512, maxTokens: 512, requiredAaScore: 25 },
      strictPolicy,
    );
    assert.equal(waitRes.decision, "wait");
    assert.equal(waitRes.reason, "all-fitting-slots-busy");
    assert.equal(waitRes.externalFallbackAttempted, false);
  });
});

describe("gj-kotoba-04-capability-conformance", () => {
  const semanticsText = readFileSync(join(repoRoot, "lang/capability-semantics.edn"), "utf8");
  const canonicalKinds = extractCanonicalCapabilityKinds(semanticsText);
  const fixtureRaw = JSON.parse(
    readFileSync(join(repoRoot, "tools/fixtures/gj-capability-conformance-43.json"), "utf8"),
  ) as { readonly schema: string; readonly cases: readonly NeutralCapabilityCase[] };

  it("evaluates all 43 neutral JSON cases covering allow, deny, owner, and unsupported deterministically", () => {
    assert.ok(canonicalKinds.size >= 50, `Expected >=50 canonical capability kinds, got ${canonicalKinds.size}`);
    assert.equal(fixtureRaw.schema, "kotoba.capability-conformance.neutral.v1");
    assert.equal(fixtureRaw.cases.length, 43);

    const run1 = runNeutralConformanceSuite(fixtureRaw.cases, canonicalKinds);
    const run2 = runNeutralConformanceSuite(fixtureRaw.cases, canonicalKinds);

    assert.equal(run1.failed, 0, JSON.stringify(run1.failures));
    assert.equal(run1.passed, 43);
    assert.deepEqual(run1.byVerdict, { allow: 12, deny: 17, owner: 8, unsupported: 6 });
    assert.equal(run1.suiteDigest, run2.suiteDigest);
  });

  it("detects removal of every single one of the 12 authorization rules (mutation score 12/12)", () => {
    const mutation = runRuleRemovalMutationSuite(fixtureRaw.cases, canonicalKinds);
    assert.equal(mutation.totalMutations, CAPABILITY_RULE_IDS.length);
    assert.equal(mutation.totalMutations, 12);
    assert.equal(mutation.survivedMutations, 0, JSON.stringify(mutation.results.filter((r) => !r.killed)));
    assert.equal(mutation.killedMutations, 12);
  });

  it("reuses and passes all 24 existing repo lang/capability-conformance/*.edn fixtures", () => {
    const manifestPath = join(repoRoot, "lang/capability-conformance/manifest.edn");
    const manifest = parseEdn(readFileSync(manifestPath, "utf8"));
    const cases = ednGet(manifest, ":cases");
    assert.ok(Array.isArray(cases), "Expected :cases vector in capability-conformance manifest.edn");
    assert.equal(cases.length, 24);

    const failures: { readonly id: string; readonly detail: string }[] = [];
    for (const tc of cases) {
      const fileRel = ednGet(tc, ":file");
      assert.equal(typeof fileRel, "string");
      const caseData = parseEdn(readFileSync(join(repoRoot, "lang/capability-conformance", fileRel as string), "utf8"));
      const res = evaluateRepoEdnConformanceCase(tc, caseData, canonicalKinds);
      if (!res.ok) failures.push({ id: res.id, detail: res.detail });
    }
    assert.equal(failures.length, 0, `EDN fixture failures: ${JSON.stringify(failures)}`);
  });
});
