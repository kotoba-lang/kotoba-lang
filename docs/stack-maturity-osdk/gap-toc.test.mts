import { test } from "node:test";
import assert from "node:assert/strict";
import { join } from "node:path";
import { classifyGate, computeGapRoute, computeGapToc, currentScores, deriveGapNodes, osSurfaceDeltas, readCompatSurfaces, requiresOwner, stackScore, surfaceDimension, validateGapNodes, wave7Target, type GapNode } from "./gap-toc.mts";
import { LANGUAGE_DOMAIN } from "./maturity-data.mts";

const ROOT = join(import.meta.dirname, "..", "..");

test("recomputation gives the same nodes, route, scores and trees", () => {
  const a = computeGapToc(ROOT); const b = computeGapToc(ROOT);
  assert.deepEqual(a, b); assert.equal(JSON.stringify(a), JSON.stringify(b));
});

test("start scores are the maturity-data scoreVector values, not copies", () => {
  const r = computeGapToc(ROOT).route;
  assert.deepEqual(r.start, { kotoba: stackScore("kotoba", []), amu: stackScore("amu", []), aiueos: stackScore("aiueos", []) });
  assert.deepEqual(r.start.aiueos, { eng: 63.94, full: 34.27 }); // 63.26 / 33.98 before os-aarch64-smp-kernel, 63.07 / 33.90 before os-x86-kernel-codegen
});

test("an owner-gated node, or one that needs one, never appears on the agent route", () => {
  const { nodes, route } = computeGapToc(ROOT); const byId = new Map(nodes.map((n) => [n.id, n]));
  const needsOwner = (id: string, seen = new Set<string>()): boolean => {
    if (seen.has(id)) return false; seen.add(id); const n = byId.get(id)!;
    return (requiresOwner(n) && n.state !== "done") || n.prerequisites.some((p) => needsOwner(p, seen));
  };
  assert.ok(route.route.length > 0);
  for (const e of route.route) assert.equal(needsOwner(e.nodeId), false, e.nodeId);
  for (const g of route.ownerGated) assert.ok(!route.route.some((e) => e.nodeId === g.nodeId), g.nodeId);
  assert.ok(route.isolatedByOwnerDependency.includes("os-asm-free-entry"));
  assert.equal(route.isolationVerified, true); assert.equal(route.proposalOnly, true); assert.equal(route.grantsAuthority, false);
});

test("the route respects prerequisites: every prerequisite is done or earlier on the route", () => {
  const { nodes, route } = computeGapToc(ROOT); const byId = new Map(nodes.map((n) => [n.id, n])); const pos = new Map(route.route.map((e, i) => [e.nodeId, i]));
  for (const e of route.route) for (const p of byId.get(e.nodeId)!.prerequisites) assert.ok(byId.get(p)!.state === "done" || (pos.has(p) && pos.get(p)! < pos.get(e.nodeId)!), `${e.nodeId} before ${p}`);
});

test("injecting an owner gate on a route node removes it and its dependents", () => {
  const nodes = deriveGapNodes(ROOT);
  const gated: GapNode[] = nodes.map((n) =>
    n.id === "amu-s2-aarch64-smp-mmio" // done since amu#1967; reopened to test gate injection
      ? { ...n, state: "open" as const, ownerGate: { gateId: "test-gate", features: { physicalPresence: true, legalOrContract: false, realMoney: false, thirdPartyImpact: false }, route: "owner-one-step", ownerOneStep: "test", ref: "test" } } : n);
  const r = computeGapRoute(gated); const ids = new Set(r.route.map((e) => e.nodeId));
  for (const gone of ["amu-s2-aarch64-smp-mmio", "amu-s3-dynamic-elf64-pic-plt-got", "amu-s4-opt-regalloc-release-cli-qual", "os-aarch64-smp-kernel"]) assert.equal(ids.has(gone), false, gone);
  const reopened = nodes.map((n) => (n.id === "amu-s2-aarch64-smp-mmio" ? { ...n, state: "open" as const } : n));
  assert.ok(r.ceiling.amu.eng < computeGapRoute(reopened).ceiling.amu.eng);
});

test("no KOTOBA-296 inflation: agent ceiling keeps hardwareDrivers <= 15 and the hardware gates at 0", () => {
  const { nodes, route } = computeGapToc(ROOT); const routed = route.route.map((e) => nodes.find((n) => n.id === e.nodeId)!);
  const ceilingOnly = stackScore("aiueos", routed); assert.deepEqual(ceilingOnly, route.ceiling.aiueos);
  const os = currentScores("aiueos"); assert.equal(os["hardwareGateScore"], 0);
  assert.ok(route.ceiling.aiueos.eng < 98); assert.equal(route.ownerOnly.aiueos.reaches98WithoutOwner, false);
  for (const id of ["kotoba-d6-slo-kit", "os-cometq-7735hs-inventory"]) assert.deepEqual(nodes.find((n) => n.id === id)!.deltas, {});
  for (const id of ["lang-s4-d6-external-human-study", "lang-s5-external-ecosystem-slo", "os-o2-7735hs-p5-baremetal-boot", "os-o5-external-fleet-ota-slo", "amu-s6-7735hs-physical-boot-signoff", "amu-s7-external-compiler-slo"]) assert.ok(requiresOwner(nodes.find((n) => n.id === id)!), id);
});

test("compat surface deltas: 36 surfaces, 897 remaining bp, each dimension's headroom shared exactly", () => {
  const surfaces = readCompatSurfaces(ROOT); assert.equal(surfaces.length, 36);
  assert.equal(surfaces.reduce((a, s) => a + s.weightBp, 0), 1000); assert.equal(surfaces.reduce((a, s) => a + s.strictBp, 0), 103);
  const d = osSurfaceDeltas(surfaces); const os = currentScores("aiueos"); const perDim = new Map<string, number>(); let rem = 0;
  for (const x of d.values()) { perDim.set(x.dimension, (perDim.get(x.dimension) ?? 0) + x.delta); rem += x.remainingBp; }
  assert.equal(rem, 897); for (const [dim, total] of perDim) assert.ok(Math.abs(total - (100 - os[dim]!)) < 1e-9, dim);
  assert.equal(surfaceDimension("l9-cts-vts-android-vm-oracle"), "oracleVerificationCi");
});

test("owner-gate classification mirrors autonomous-org-policy classifyGate", () => {
  assert.equal(classifyGate({ physicalPresence: true, legalOrContract: true, realMoney: true, thirdPartyImpact: true }), "b");
  assert.equal(classifyGate({ physicalPresence: false, legalOrContract: false, realMoney: false, thirdPartyImpact: true }), "c");
  assert.equal(classifyGate({ physicalPresence: false, legalOrContract: false, realMoney: false, thirdPartyImpact: false }), "a");
  const allow = computeGapToc(ROOT).route.ownerGated.find((g) => g.nodeId === "amu-adr0400-port-allowlist")!;
  assert.equal(allow.gateClass, "a"); assert.equal(allow.route, "owner-hold");
});

test("node set: #1437 C part done, the handed-off levers in progress, cycles refused", () => {
  const nodes = deriveGapNodes(ROOT); const by = (id: string) => nodes.find((n) => n.id === id)!;
  assert.equal(by("os-cfree-o1-c-path").state, "done"); assert.equal(by("kotoba-d6-slo-kit").state, "done"); assert.equal(by("os-asm-free-entry").state, "open");
  for (const id of ["os-virtio-e1000e", "os-avb2-ab-kvm", "os-binder-ashmem", "os-smp-sched-syscall", "os-vfs-proc-sys-dev"]) { assert.equal(by(id).state, "in-progress", id); assert.equal(by(id).heldBy, "dispatch:ctx_e91a5597ff43"); }
  const cyc = nodes.map((n) => (n.id === "amu-s2-aarch64-smp-mmio" ? { ...n, prerequisites: ["amu-s4-opt-regalloc-release-cli-qual"] } : n));
  assert.throws(() => validateGapNodes(cyc), /prerequisite cycle/);
});

test("TOC trees link only to known GapNodes and the TT follows the route", () => {
  const { nodes, route, trees } = computeGapToc(ROOT); const ids = new Set(nodes.map((n) => n.id));
  for (const l of [...trees.crt, ...trees.frt]) for (const n of l.nodes) assert.ok(ids.has(n), n);
  for (const c of trees.ec) for (const n of c.nodes) assert.ok(ids.has(n), n);
  for (const b of trees.nbr) for (const n of b.nodes) assert.ok(ids.has(n), n);
  for (const p of trees.prt) for (const n of p.nodes) assert.ok(ids.has(n), n);
  assert.deepEqual(trees.tt.map((t) => t.nodeId), route.route.map((e) => e.nodeId));
});

test("owner decisions 2026-12-18 are scored objects whose computed best is the decided option", () => {
  const { decisions } = computeGapToc(ROOT);
  assert.deepEqual(decisions.map((d) => d.input.decisionId), ["kotoba-1045-wave7-target", "kotoba-1045-amu-sir-capacity-655360", "kotoba-1045-adr0400-port-allowlist", "kotoba-1045-amu-s2-split", "kotoba-1045-amu-aarch64-sysreg-allowlist",
    "kotoba-1045-amu-uncalled-generic-check", "kotoba-1045-amu-element-type-variable", "kotoba-1045-amu-generic-as-value",
    "kotoba-1045-amu-generic-mutual-recursion", "kotoba-1045-amu-entry-generic-export", "kotoba-1045-amu-keyword-set-into",
    "kotoba-1045-amu-x86-pvh-entry-shape", "kotoba-1045-lang-s2-s3-roadmap-dependency", "kotoba-1045-private-metadata-on-records",
    "kotoba-1045-lsp-type-hover-source", "kotoba-1045-lsp-host-catalog-source",
    "kotoba-1045-amu-nested-vector-spelling", "kotoba-1045-amu-any-fn-param", "kotoba-1045-amu-collection-set-items",
    "kotoba-1045-lang-s3-publisher-keys",
    "kotoba-1045-amu-keyword-key-order", "kotoba-1045-amu-collection-map-keys", "kotoba-1045-amu-collection-key-order-reads",
    "kotoba-1045-kotoba-set-relation-value-types", "kotoba-1045-kotoba-set-select-export",
    "kotoba-1045-amu-kernel-string-carrier", "kotoba-1045-amu-kernel-f64-export-abi", "kotoba-1045-amu-kernel-f64-export-scope",
    "kotoba-1045-amu-kernel-string-ops", "kotoba-1045-amu-s4-first-lever", "kotoba-1045-amu-s4-vs-miscompile-order", "kotoba-1045-amu-s4-second-lever",
    "kotoba-1045-amu-kernel-f64-extern-abi", "kotoba-1045-amu-kernel-f64-extern-stack", "kotoba-1045-amu-kernel-f64-extern-scope",
    "kotoba-1045-amu-generic-export-fix-or-refuse", "kotoba-1045-amu-generic-trial-stale-words",
    "kotoba-1045-amu-s4-third-lever-scope",
    "kotoba-1045-os-a64-kernel-image", "kotoba-1045-os-a64-mmu-owner", "kotoba-1045-os-a64-evidence-class", "kotoba-1045-os-a64-physical-share",
    "kotoba-1045-os-uefi-loader-route",
    "kotoba-1045-amu-s4-fourth-lever", "kotoba-1045-amu-s4-lever4-adopt", "kotoba-1045-amu-uefi-vs-s4-order",
    "kotoba-1045-amu-uefi-pr-split", "kotoba-1045-amu-uefi-context-slots", "kotoba-1045-amu-uefi-acceptance"]);
  for (const d of decisions) {
    assert.equal(d.source, "owner 2026-12-18");
    assert.equal(d.input.criteriaSetId, "design-default");
    assert.ok(d.input.options.length >= 2, d.input.decisionId);
    // One integer 0..10 score with evidence per option and criterion (canonical shape).
    assert.equal(d.input.scores.length, d.input.options.length * 5);
    for (const sc of d.input.scores) assert.ok(Number.isInteger(sc.score) && sc.score >= 0 && sc.score <= 10 && sc.evidence.length > 0);
    assert.equal(d.computedBest, d.decidedOption, d.input.decisionId);
    const tops = Object.values(d.totals).filter((t) => t === Math.max(...Object.values(d.totals)));
    assert.equal(tops.length, 1, `${d.input.decisionId}: unique highest total`);
  }
  assert.deepEqual(decisions.map((d) => d.decidedOption), ["agent-ceiling", "raise-655360", "no-change", "split-agent-and-owner-l1", "closed-list-in-adr",
    "element-type-set", "element-settled-any", "eta-expand", "cycle-provisional", "entry-refusal-intentional", "probe",
    "closed-entry-artifact", "drop-dependency", "module-local-by-construction",
    "lsp-inference-adr0417", "generated-from-pinned-amu",
    "vector-as-list", "generic-fn-param", "word-compare-one-level", "leave-open",
    "printed-order-library", "word-compare-one-level", "refuse-order-reads", "keyword-keys-keyable-values", "concrete-over-private-generic",
    "text-length-prefixed-word", "sysv-xmm-wrapper", "explicit-export-only", "length-only", "startup-stack-single-touch", "s4-first", "recur-select-andor",
    "sysv-xmm-call", "refuse-past-six-integers", "elf64-rel-f64-only", "fix-in-compiler", "trial-zeroes-its-window", "loop-rotation-now",
    "kotoba-el1-image", "kotoba-sysreg", "hvf-split-physical", "physical-4-agent-3", "amu-uefi-application-first",
    "vector-cache-registers", "park", "uefi-application-first", "three-prs", "context-words", "firmware-conout-module"]);
});

test("the open frontend / generic items (msg_51f005db5051) are decided by score; leaving one open loses the lang-s1..s3 points", () => {
  const { decisions } = computeGapToc(ROOT);
  const items = decisions.slice(5, 11);
  assert.equal(items.length, 6);
  for (const d of items) {
    assert.ok("leave-open" in d.totals, d.input.decisionId);
    const rank = Object.keys(d.totals).sort((a, b) => d.totals[b]! - d.totals[a]!);
    assert.equal(rank[rank.length - 1], "leave-open", d.input.decisionId);
    assert.ok(d.totals[d.decidedOption]! > d.totals["leave-open"]!, d.input.decisionId);
    assert.ok(d.metrics[d.decidedOption]!.engPoints > 0, d.input.decisionId);
    assert.equal(d.metrics["leave-open"]!.engPoints, 0);
    for (const o of d.input.options) assert.ok("features" in o.gate, `${d.input.decisionId}/${o.id}: no owner gate`);
  }
  assert.deepEqual(Object.fromEntries(items.map((d) => [d.input.decisionId, d.totals])), {
    "kotoba-1045-amu-uncalled-generic-check": { "element-type-set": 125, "fixed-i64": 120, "leave-open": 110 },
    "kotoba-1045-amu-element-type-variable": { "element-settled-any": 125, "type-variables": 115, "leave-open": 110 },
    "kotoba-1045-amu-generic-as-value": { "eta-expand": 126, "spelling-only": 123, "leave-open": 110 },
    "kotoba-1045-amu-generic-mutual-recursion": { "cycle-provisional": 126, "require-concrete": 124, "leave-open": 110 },
    "kotoba-1045-amu-entry-generic-export": { "entry-refusal-intentional": 130, "fixed-specializations": 122, "leave-open": 110 },
    "kotoba-1045-amu-keyword-set-into": { probe: 130, fix: 126, "leave-open": 110 },
  });
});

test("amu-nested-collection-element-types (kotoba-lang#998): its three design choices are decided by score (amu ADR 0419)", () => {
  const { decisions } = computeGapToc(ROOT);
  const ids = ["kotoba-1045-amu-nested-vector-spelling", "kotoba-1045-amu-any-fn-param", "kotoba-1045-amu-collection-set-items"];
  const items = ids.map((id) => decisions.find((d) => d.input.decisionId === id)!);
  for (const d of items) {
    assert.ok(d.linkedNodes.includes("amu-nested-collection-element-types"), d.input.decisionId);
    assert.ok(d.totals[d.decidedOption]! > d.totals["leave-open"]!, d.input.decisionId);
    for (const o of d.input.options) assert.ok("features" in o.gate, `${d.input.decisionId}/${o.id}: no owner gate`);
  }
  assert.deepEqual(Object.fromEntries(items.map((d) => [d.input.decisionId, d.totals])), {
    "kotoba-1045-amu-nested-vector-spelling": { "vector-as-list": 126, "vector-ctor": 121, "leave-open": 110 },
    "kotoba-1045-amu-any-fn-param": { "generic-fn-param": 126, "erased-any": 119, "leave-open": 110 },
    "kotoba-1045-amu-collection-set-items": { "word-compare-one-level": 125, "recursive-structural": 120, identity: 111, "leave-open": 110 },
  });
});

test("ADR 0415 slice 2 (the 32-bit PVH entry) is decided by score: a closed entry artifact, W^X from the first table load", () => {
  const { decisions } = computeGapToc(ROOT);
  const d = decisions.find((x) => x.input.decisionId === "kotoba-1045-amu-x86-pvh-entry-shape")!;
  assert.deepEqual(d.totals, { "closed-entry-artifact": 124, "general-code32": 111, "identity-2m-then-remap": 116, "leave-open": 110 });
  assert.equal(d.computedBest, "closed-entry-artifact");
  for (const o of d.input.options) assert.ok("features" in o.gate, o.id);
});

test("sysreg allowlist (owner item 1172): the closed list in an ADR wins both the asked and the recomputed scores; the owner gate is resolved", () => {
  const { nodes, route, decisions } = computeGapToc(ROOT);
  const d = decisions.find((x) => x.input.decisionId === "kotoba-1045-amu-aarch64-sysreg-allowlist")!;
  assert.deepEqual(d.askedTotals, { "closed-list-in-adr": 100, "agent-rule": 98, "no-change": 78 });
  const rank = (t: Readonly<Record<string, number>>) => Object.keys(t).sort((a, b) => t[b]! - t[a]!);
  assert.deepEqual(rank(d.askedTotals!), ["closed-list-in-adr", "agent-rule", "no-change"]); assert.deepEqual(rank(d.totals), ["closed-list-in-adr", "agent-rule", "no-change"]);
  assert.equal(d.decidedOption, "closed-list-in-adr"); assert.deepEqual(d.input.options.find((o) => o.id === "closed-list-in-adr")!.gate, { gateId: "amu-aarch64-sysreg-allowlist" });
  const amu = nodes.find((n) => n.id === "amu-s2-aarch64-smp-mmio")!; const ids = route.route.map((e) => e.nodeId);
  assert.equal(requiresOwner(amu), false); assert.equal(amu.state, "done"); assert.ok(!ids.includes("amu-s2-aarch64-smp-mmio") && !ids.includes("os-aarch64-smp-kernel"));
  const kernel = nodes.find((n) => n.id === "os-aarch64-smp-kernel")!;
  assert.equal(requiresOwner(kernel), false); assert.deepEqual(kernel.prerequisites.filter((p) => p.startsWith("amu-")), ["amu-s2-aarch64-smp-mmio"]); assert.ok(!route.ownerGated.some((g) => g.gateId.startsWith("amu-aarch64-sysreg")));
});

test("the Wave 7 target equals the recomputed agent ceiling and counts no owner-gated points", () => {
  const { route, decisions } = computeGapToc(ROOT);
  assert.deepEqual(wave7Target(route), { kotoba: route.ceiling.kotoba.eng, amu: route.ceiling.amu.eng, aiueos: route.ceiling.aiueos.eng });
  assert.deepEqual(wave7Target(route), { kotoba: 94.78, amu: 97.96, aiueos: 73.87 }); // aiueos 74.06 before os-aarch64-baremetal-boot left the route; kotoba 97.01 before lang-s3 left the route (kotoba-1045-lang-s3-publisher-keys)
  assert.equal(decisions[0]!.metrics["agent-ceiling"]!.uncountedPoints, 0); assert.ok(decisions[0]!.metrics["flat-98"]!.uncountedPoints > 0);
});

test("the SIR capacity node is unblocked and keeps Embench on the agent route; os-asm-free-entry stays off", () => {
  const { nodes, route } = computeGapToc(ROOT); const sir = nodes.find((n) => n.id === "amu-sir-capacity-655360")!; const ids = route.route.map((e) => e.nodeId);
  assert.equal(requiresOwner(sir), false); assert.equal(sir.state, "done");
  assert.ok(!ids.includes("amu-sir-capacity-655360") && ids.includes("amu-s4-opt-regalloc-release-cli-qual"));
  assert.ok(!ids.includes("os-asm-free-entry")); assert.ok(requiresOwner(nodes.find((n) => n.id === "amu-adr0400-port-allowlist")!));
});

test("amu-s2 split: owner L1 targets stay off the route and uncounted; dependents need only the agent part", () => {
  const { nodes, route } = computeGapToc(ROOT); const by = (id: string) => nodes.find((n) => n.id === id)!; const ids = route.route.map((e) => e.nodeId);
  for (const id of ["amu-s2-l1-windows-pe32", "amu-s2-l1-ios", "amu-s2-l1-android-physical"]) { assert.ok(requiresOwner(by(id)), id); assert.ok(!ids.includes(id), id); }
  assert.ok(!ids.includes("amu-s2-aarch64-smp-mmio") && !ids.includes("amu-s2-wasm32-matrix"));
  assert.equal(by("amu-s2-wasm32-matrix").state, "done"); assert.equal(by("amu-s2-aarch64-smp-mmio").state, "done");
  for (const id of ["amu-s4-opt-regalloc-release-cli-qual", "os-aarch64-smp-kernel"]) { assert.ok(by(id).prerequisites.includes("amu-s2-aarch64-smp-mmio"), id); for (const p of by(id).prerequisites) assert.ok(!p.startsWith("amu-s2-l1-"), `${id} -> ${p}`); }
  const parts = nodes.filter((n) => n.id.startsWith("amu-s2-")); assert.equal(parts.length, 5);
  assert.ok(Math.abs(parts.reduce((a, n) => a + (n.deltas["isaTargetCoverage"] ?? 0), 0) - 7.2) < 1e-9);
});

test("lang-s1 waited on amu nested element types; lang-s2 / lang-s3 drop the roadmap dependency on it by score (msg_cc714c096b3c)", () => {
  const { nodes, route, decisions } = computeGapToc(ROOT); const byId = new Map(nodes.map((n) => [n.id, n]));
  const s1 = byId.get("lang-s1-kotoba-987-surface-stdlib")!; const amu = byId.get("amu-nested-collection-element-types")!;
  assert.equal(s1.state, "done"); assert.ok(s1.prerequisites.includes("amu-nested-collection-element-types")); // kotoba-lang#1006 (4e89b65b)
  // amu#1968 merged 4ebbe9a7 (ADR 0419); lang-s1 itself is closed by the Kotoba worker.
  assert.equal(amu.stack, "amu"); assert.equal(amu.state, "done"); assert.match(amu.stateRef, /amu#1968 merged 4ebbe9a7/); assert.equal(amu.ownerGate, undefined);
  assert.ok(!byId.get("lang-s2-kotoba-988-resident-lsp-diag")!.prerequisites.includes(s1.id));
  assert.deepEqual(byId.get("lang-s3-kotoba-989-io-registry-envelopes")!.prerequisites, ["lang-s2-kotoba-988-resident-lsp-diag"]);
  assert.ok(!route.route.some((r) => r.nodeId === s1.id)); assert.equal(route.ceiling.kotoba.eng, 94.78);
  const dep = decisions.find((d) => d.input.decisionId === "kotoba-1045-lang-s2-s3-roadmap-dependency")!;
  assert.deepEqual(dep.totals, { "drop-dependency": 106, "keep-dependency": 102 }); assert.equal(dep.metrics["keep-dependency"]!.cost, 16);
  const rec = decisions.find((d) => d.input.decisionId === "kotoba-1045-private-metadata-on-records")!;
  assert.deepEqual(rec.totals, { "module-local-by-construction": 126, "amu-honours-private-on-records": 125, "leave-open": 110 });
  for (const d of [dep, rec]) for (const o of d.input.options) assert.ok("features" in o.gate, `${d.input.decisionId}/${o.id}: no owner gate`);
});

test("lang-s2 hover and catalog are done (kotoba#1439); the Marketplace third stays owner-gated and off the route", () => {
  const { nodes, route, decisions } = computeGapToc(ROOT); const byId = new Map(nodes.map((n) => [n.id, n]));
  const s2 = byId.get("lang-s2-kotoba-988-resident-lsp-diag")!; const mp = byId.get("lang-s2-marketplace-publish")!;
  assert.equal(s2.state, "done"); assert.deepEqual(s2.deltas, {}); assert.equal(s2.repo, "kotoba-lang/kotoba"); assert.ok(s2.stateRef.includes("34c9a89c70c2917c0c4edf81741c5fa9dac88498"));
  assert.equal(mp.ownerGate?.gateId, "credential-provisioning"); assert.ok(Math.abs((mp.deltas["diagnosticsToolingLsp"] ?? 0) - 2.67) < 1e-9);
  assert.ok(!route.route.some((r) => r.nodeId === s2.id || r.nodeId === mp.id)); assert.deepEqual(route.start.kotoba, { eng: 94.78, full: 60.2 });
  const hover = decisions.find((d) => d.input.decisionId === "kotoba-1045-lsp-type-hover-source")!; const cat = decisions.find((d) => d.input.decisionId === "kotoba-1045-lsp-host-catalog-source")!;
  assert.deepEqual(hover.totals, { "lsp-inference-adr0417": 117, "amu-type-query": 114, "leave-open": 110 }); assert.deepEqual(cat.totals, { "generated-from-pinned-amu": 117, "hand-curated": 111, "heads-errors-only": 106 });
  for (const d of [hover, cat]) { assert.equal(d.decidedOption, d.computedBest); for (const o of d.input.options) assert.ok("features" in o.gate, `${d.input.decisionId}/${o.id}: no owner gate`); }
});

test("lang-s3 has no counted agent path: publisher keys are a credential-provisioning owner gate (KOTOBA-989)", () => {
  const { nodes, route, decisions } = computeGapToc(ROOT);
  const s3 = nodes.find((n) => n.id === "lang-s3-kotoba-989-io-registry-envelopes")!;
  assert.equal(s3.state, "blocked"); assert.equal(s3.ownerGate?.gateId, "credential-provisioning");
  assert.equal(classifyGate(s3.ownerGate!.features), "b"); assert.equal(s3.ownerGate?.route, "owner-one-step");
  assert.ok(!route.route.some((r) => r.nodeId === s3.id));
  assert.ok(route.ownerGated.some((g) => g.nodeId === s3.id && g.engDelta === 2.23 && g.fullDelta === 1.13));
  assert.deepEqual(route.ceiling.kotoba, { eng: 94.78, full: 60.2 }); assert.equal(route.isolationVerified, true);
  const d = decisions.find((x) => x.input.decisionId === "kotoba-1045-lang-s3-publisher-keys")!;
  assert.deepEqual(d.totals, { "owner-registered-publisher-keys": 102, "single-registered-key": 52, "agent-file-keys": 47, "leave-open": 110 });
  assert.equal(d.computedBest, "leave-open"); assert.equal(d.decidedOption, d.computedBest);
  // The score does not set requiresOwner: the keys option carries the inventory gate.
  const keys = d.input.options.find((o) => o.id === "owner-registered-publisher-keys")!;
  assert.deepEqual(keys.gate, { gateId: "credential-provisioning" });
});

test("amu-map-key-enumeration-and-map-keys is done (amu#1969 3f4ab7b1, ADR 0420): every amu prerequisite of lang-s1 is done", () => {
  const { nodes, route } = computeGapToc(ROOT);
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const s1 = byId.get("lang-s1-kotoba-987-surface-stdlib")!; const amu = byId.get("amu-map-key-enumeration-and-map-keys")!;
  assert.equal(s1.state, "done"); assert.ok(s1.prerequisites.includes("amu-map-key-enumeration-and-map-keys"));
  assert.equal(amu.stack, "amu"); assert.equal(amu.state, "done"); assert.match(amu.stateRef, /amu#1969 merged 3f4ab7b1/);
  assert.equal(amu.repo, "kotoba-lang/amu"); assert.equal(amu.ownerGate, undefined);
  for (const p of s1.prerequisites) assert.equal(byId.get(p)!.state, "done", p);
  assert.equal(route.route.findIndex((r) => r.nodeId === amu.id), -1); assert.equal(route.route.findIndex((r) => r.nodeId === s1.id), -1);
  assert.deepEqual(route.ceiling.kotoba, { eng: 94.78, full: 60.2 });
});

test("lang-s1 is done (kotoba-lang#1006 4e89b65b): its deltas are in the Kotoba scores and Kotoba starts at its agent ceiling", () => {
  const { nodes, route } = computeGapToc(ROOT);
  const s1 = nodes.find((n) => n.id === "lang-s1-kotoba-987-surface-stdlib")!;
  assert.equal(s1.state, "done"); assert.deepEqual(s1.deltas, {}); assert.match(s1.stateRef, /kotoba-lang#1006 merged 4e89b65b/);
  assert.equal(s1.repo, "kotoba-lang/kotoba-lang"); assert.deepEqual(route.start.kotoba, { eng: 94.78, full: 60.2 });
  assert.deepEqual(route.start.kotoba, route.ceiling.kotoba); assert.ok(!route.route.some((r) => r.stack === "kotoba"));
  assert.ok(!LANGUAGE_DOMAIN.roadmapSteps.some((s) => s.stepId === s1.id));
});

test("amu-map-key-enumeration-and-map-keys: its three design choices are decided by score (amu ADR 0420)", () => {
  const { decisions } = computeGapToc(ROOT);
  const ids = ["kotoba-1045-amu-keyword-key-order", "kotoba-1045-amu-collection-map-keys", "kotoba-1045-amu-collection-key-order-reads"];
  const items = ids.map((id) => decisions.find((d) => d.input.decisionId === id)!);
  for (const d of items) {
    assert.ok(d.linkedNodes.includes("amu-map-key-enumeration-and-map-keys"), d.input.decisionId);
    assert.equal(d.computedBest, d.decidedOption, d.input.decisionId);
    for (const o of d.input.options) assert.ok("features" in o.gate, `${d.input.decisionId}/${o.id}: no owner gate`);
  }
  assert.deepEqual(Object.fromEntries(items.map((d) => [d.input.decisionId, d.totals])), {
    "kotoba-1045-amu-keyword-key-order": { "printed-order-library": 126, "seed-hash-order": 114, "generic-any-library": 120, "leave-open": 110 },
    "kotoba-1045-amu-collection-map-keys": { "word-compare-one-level": 126, "recursive-structural": 120, "leave-open": 110 },
    "kotoba-1045-amu-collection-key-order-reads": { "refuse-order-reads": 127, "seed-order": 118, "leave-open": 110 },
  });
});

test("lang-s1 closeout: kotoba.set's relational half has two design choices decided by score (amu 3f4ab7b1)", () => {
  const { decisions } = computeGapToc(ROOT);
  const ids = ["kotoba-1045-kotoba-set-relation-value-types", "kotoba-1045-kotoba-set-select-export"];
  const items = ids.map((id) => decisions.find((d) => d.input.decisionId === id)!);
  for (const d of items) {
    assert.ok(d.linkedNodes.includes("lang-s1-kotoba-987-surface-stdlib"), d.input.decisionId);
    assert.equal(d.computedBest, d.decidedOption, d.input.decisionId);
    for (const o of d.input.options) assert.ok("features" in o.gate, `${d.input.decisionId}/${o.id}: no owner gate`);
    // A unique maximum: a tie would go to the owner.
    const totals = Object.values(d.totals);
    assert.equal(totals.filter((t) => t === Math.max(...totals)).length, 1, d.input.decisionId);
  }
  assert.deepEqual(Object.fromEntries(items.map((d) => [d.input.decisionId, d.totals])), {
    "kotoba-1045-kotoba-set-relation-value-types": { "keyword-keys-keyable-values": 124, "two-value-types": 83, "all-key-value-types": 114, "leave-open": 110 },
    "kotoba-1045-kotoba-set-select-export": { "concrete-over-private-generic": 126, "export-generic": 100, "leave-open": 110 },
  });
});

test("amu-exported-any-fn-param-generic-miscompile is a done amu node (ADR 0425) and not a lang-s1 prerequisite", () => {
  const { nodes } = computeGapToc(ROOT); const byId = new Map(nodes.map((n) => [n.id, n]));
  const n = byId.get("amu-exported-any-fn-param-generic-miscompile")!;
  assert.equal(n.stack, "amu"); assert.equal(n.state, "done"); assert.match(n.stateRef, /ADR 0425/); assert.equal(n.repo, "kotoba-lang/amu");
  assert.equal(n.ownerGate, undefined); assert.deepEqual(n.deltas, {}); assert.match(n.stateRef, /3f4ab7b1/);
  assert.ok(!byId.get("lang-s1-kotoba-987-surface-stdlib")!.prerequisites.includes(n.id));
});

test("amu-x86-kernel-object-string-f64-export is done (amu#1970 c8da87e3, ADR 0421); os-x86-kernel-codegen no longer waits on amu", () => {
  const { nodes, decisions } = computeGapToc(ROOT); const byId = new Map(nodes.map((n) => [n.id, n]));
  const amu = byId.get("amu-x86-kernel-object-string-f64-export")!; const os = byId.get("os-x86-kernel-codegen")!;
  assert.equal(amu.state, "done"); assert.match(amu.stateRef, /amu#1970 merged c8da87e3/); assert.ok(os.prerequisites.includes(amu.id)); assert.equal(os.state, "done");
  const ids = ["kotoba-1045-amu-kernel-string-carrier", "kotoba-1045-amu-kernel-f64-export-abi", "kotoba-1045-amu-kernel-f64-export-scope", "kotoba-1045-amu-kernel-string-ops"];
  const items = ids.map((id) => decisions.find((d) => d.input.decisionId === id)!);
  for (const d of items) { assert.ok(d.linkedNodes.includes(amu.id), d.input.decisionId); assert.equal(d.computedBest, d.decidedOption, d.input.decisionId); }
  assert.deepEqual(Object.fromEntries(items.map((d) => [d.input.decisionId, d.totals])), {
    "kotoba-1045-amu-kernel-string-carrier": { "text-length-prefixed-word": 125, "two-word-pair": 118, "kernel-arena": 113, "leave-open": 110 },
    "kotoba-1045-amu-kernel-f64-export-abi": { "sysv-xmm-wrapper": 126, "raw-bits-gpr": 117, "leave-open": 110 },
    "kotoba-1045-amu-kernel-f64-export-scope": { "explicit-export-only": 126, "implicit-too": 117, "leave-open": 110 },
    "kotoba-1045-amu-kernel-string-ops": { "length-only": 126, "length-and-equality": 125, "leave-open": 110 },
  });
});

test("amu-s4: the first lever is decided by score (amu ADR 0422); the node stays open", () => {
  const { nodes, decisions } = computeGapToc(ROOT);
  const d = decisions.find((x) => x.input.decisionId === "kotoba-1045-amu-s4-first-lever")!;
  assert.equal(d.computedBest, "startup-stack-single-touch"); assert.equal(d.decidedOption, "startup-stack-single-touch");
  assert.deepEqual(d.totals, { "startup-stack-single-touch": 119, "in-place-dead-vectors": 100, "simd-vectorization": 103, "inline-past-48-temps": 108, "leave-open": 110 });
  assert.notEqual(nodes.find((n) => n.id === "amu-s4-opt-regalloc-release-cli-qual")!.state, "done");
});

test("amu-s4 lever 1 merged (amu#1971 eac9068b); s4 goes before the miscompile node by a unique score", () => {
  const { nodes, decisions } = computeGapToc(ROOT); const s4 = nodes.find((n) => n.id === "amu-s4-opt-regalloc-release-cli-qual")!;
  assert.match(s4.stateRef, /amu#1971 merged eac9068b/); assert.notEqual(s4.state, "done");
  const d = decisions.find((x) => x.input.decisionId === "kotoba-1045-amu-s4-vs-miscompile-order")!;
  assert.equal(d.computedBest, "s4-first"); assert.deepEqual(d.totals, { "s4-first": 113, "miscompile-first": 105, "leave-open": 110 });
});

test("amu-s4 lever 2 merged (amu#1972 d2048c13, ADR 0423), chosen by a unique score", () => {
  const { nodes, decisions } = computeGapToc(ROOT); const s4 = nodes.find((n) => n.id === "amu-s4-opt-regalloc-release-cli-qual")!;
  assert.match(s4.stateRef, /amu#1972 merged d2048c13/); assert.notEqual(s4.state, "done");
  const d = decisions.find((x) => x.input.decisionId === "kotoba-1045-amu-s4-second-lever")!;
  assert.equal(d.computedBest, "recur-select-andor"); assert.deepEqual(d.totals, { "recur-select-andor": 122, "eager-pure-andor": 107, "vector-cache-registers": 111, "simd-vectorization": 103, "inline-past-48-temps": 108, "leave-open": 110 });
});

test("os-x86-kernel-codegen is done (kotoba#1440 1e229ac2); the owner's B answer is the outcome of its 122 / 122 tie", () => {
  const { nodes, route, ownerTies } = computeGapToc(ROOT);
  const os = nodes.find((n) => n.id === "os-x86-kernel-codegen")!;
  assert.equal(os.state, "done");
  assert.match(os.stateRef, /kotoba#1440 merged 1e229ac2/);
  assert.match(os.stateRef, /kotoba-1045-os-kernel-f64-call-site/);
  assert.deepEqual(os.deltas, { kernelMemoryIsolation: 0 });
  assert.equal(os.bp, 0);
  const tie = ownerTies.find((t) => t.decisionId === "kotoba-1045-os-kernel-f64-call-site")!;
  assert.equal(tie.ownerDecidedOption, "amu-f64-extern-first");
  assert.deepEqual([...tie.tiedOptions].sort(), ["amu-f64-extern-first", "asm-call-site"]);
  assert.ok(!route.route.some((s) => s.nodeId === "os-x86-kernel-codegen"));
  assert.equal(nodes.find((n) => n.id === "os-aarch64-smp-kernel")!.state, "done"); // the next node; done since kotoba#1441
});

test("os-aarch64-smp-kernel is done on the HVF run, chosen by unique scores; its bare-metal part is owner-gated and uncounted", () => {
  const { nodes, route, decisions } = computeGapToc(ROOT);
  const os = nodes.find((n) => n.id === "os-aarch64-smp-kernel")!;
  assert.equal(os.state, "done"); assert.match(os.stateRef, /kotoba#1441 merged 7bc6e262/); assert.match(os.stateRef, /QEMU HVF on jacob-lan/);
  assert.deepEqual(os.deltas, { kernelMemoryIsolation: 0 }); assert.equal(os.bp, 0);
  const bare = nodes.find((n) => n.id === "os-aarch64-baremetal-boot")!;
  assert.equal(bare.state, "blocked"); assert.equal(bare.bp, 4); assert.deepEqual(bare.prerequisites, ["os-aarch64-smp-kernel"]);
  assert.equal(requiresOwner(bare), true); assert.equal(classifyGate(bare.ownerGate!.features), "b"); assert.ok(bare.deltas.kernelMemoryIsolation! > 0);
  assert.ok(!route.route.some((s) => s.nodeId === "os-aarch64-baremetal-boot" || s.nodeId === "os-aarch64-smp-kernel"));
  // No node on the agent route waits on the bare-metal part.
  for (const n of nodes) if (n.id !== bare.id) assert.ok(!n.prerequisites.includes(bare.id), n.id);
  const next = route.route.find((s) => s.nodeId === "os-uefi-pe32-boot")!;
  assert.deepEqual(next.blockedBy, []); // unblocked once amu-x86-uefi-pe32-application finished (parts A #1976, B #2053, C #2055)
  assert.deepEqual(route.ceiling.aiueos, { eng: 73.87, full: 38.47 }); // 74.06 / 38.55 before the bare-metal part left the agent route
  const ev = decisions.find((d) => d.input.decisionId === "kotoba-1045-os-a64-evidence-class")!;
  assert.deepEqual(ev.totals, { "hvf-split-physical": 122, "tcg-split-physical": 70, "hold-node": 110 });
  assert.equal(ev.computedBest, "hvf-split-physical"); assert.equal(ev.decidedOption, ev.computedBest); assert.ok(ev.metrics["tcg-split-physical"]!.uncountedPoints > 0, "TCG in strict is scored as uncounted");
  const share = decisions.find((d) => d.input.decisionId === "kotoba-1045-os-a64-physical-share")!;
  assert.deepEqual(share.totals, { "physical-4-agent-3": 126, "physical-3-agent-4": 96, "fractional-bp": 117 }); assert.equal(share.decidedOption, share.computedBest);
});

test("amu-x86-kernel-f64-extern-call is done (ADR 0424), decided by unique scores; os-x86-kernel-codegen waits on it (owner answer B)", () => {
  const { nodes, decisions } = computeGapToc(ROOT);
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const amu = byId.get("amu-x86-kernel-f64-extern-call")!;
  assert.equal(amu.state, "done");
  assert.equal(amu.repo, "kotoba-lang/amu");
  assert.equal(amu.ownerGate, undefined);
  assert.match(amu.stateRef, /ADR 0424/);
  const os = byId.get("os-x86-kernel-codegen")!;
  assert.ok(os.prerequisites.includes(amu.id));
  assert.equal(os.state, "done");
  const ids = ["kotoba-1045-amu-kernel-f64-extern-abi", "kotoba-1045-amu-kernel-f64-extern-stack", "kotoba-1045-amu-kernel-f64-extern-scope"];
  const items = ids.map((id) => decisions.find((d) => d.input.decisionId === id)!);
  for (const d of items) {
    assert.ok(d.linkedNodes.includes(amu.id), d.input.decisionId);
    assert.equal(d.computedBest, d.decidedOption, d.input.decisionId);
    for (const o of d.input.options) assert.ok("features" in o.gate, `${d.input.decisionId}/${o.id}: no owner gate`);
  }
  assert.deepEqual(Object.fromEntries(items.map((d) => [d.input.decisionId, d.totals])), {
    "kotoba-1045-amu-kernel-f64-extern-abi": { "sysv-xmm-call": 126, "raw-bits-gpr": 117, "leave-open": 110 },
    "kotoba-1045-amu-kernel-f64-extern-stack": { "refuse-past-six-integers": 126, "stack-classification": 122, "leave-open": 110 },
    "kotoba-1045-amu-kernel-f64-extern-scope": { "elf64-rel-f64-only": 126, "all-object-modes": 117, "leave-open": 110 },
  });
});

test("the two ties of item 1172 are recorded with the owner's answers (2026-12-19) and the totals they were asked with", () => {
  const { ownerTies } = computeGapToc(ROOT);
  assert.deepEqual(ownerTies.map((t) => t.decisionId), ["kotoba-1045-os-kernel-f64-call-site", "kotoba-1045-amu-s4-vs-miscompile-order-rescored"]);
  const [kernel, order] = ownerTies;
  assert.deepEqual(kernel!.totals, { "asm-call-site": 122, "amu-f64-extern-first": 122, "leave-open": 110 });
  assert.deepEqual(kernel!.tiedOptions, ["amu-f64-extern-first", "asm-call-site"]);
  assert.equal(kernel!.ownerDecidedOption, "amu-f64-extern-first");
  assert.deepEqual(order!.totals, { "s4-first": 110, "miscompile-first": 105, "leave-open": 110 });
  assert.deepEqual(order!.tiedOptions, ["leave-open", "s4-first"]);
  // the owner may answer with an option outside the tie
  assert.equal(order!.ownerDecidedOption, "miscompile-first");
  for (const t of ownerTies) {
    assert.equal(t.source, "owner 2026-12-19 item 1172");
    assert.ok(t.tiedOptions.length >= 2);
    assert.ok(t.ownerDecidedOption in t.totals);
  }
});

test("the generic export defect's two decisions are scored without a leave-open option (owner chose miscompile-first, item 1172)", () => {
  const { decisions } = computeGapToc(ROOT);
  const ids = ["kotoba-1045-amu-generic-export-fix-or-refuse", "kotoba-1045-amu-generic-trial-stale-words"];
  const items = ids.map((id) => decisions.find((d) => d.input.decisionId === id)!);
  for (const d of items) {
    assert.ok(d.linkedNodes.includes("amu-exported-any-fn-param-generic-miscompile"), d.input.decisionId);
    assert.equal(d.computedBest, d.decidedOption, d.input.decisionId);
    assert.ok(!d.input.options.some((o) => o.id === "leave-open"), d.input.decisionId);
  }
  assert.deepEqual(Object.fromEntries(items.map((d) => [d.input.decisionId, d.totals])), {
    "kotoba-1045-amu-generic-export-fix-or-refuse": { "fix-in-compiler": 106, "compile-time-refusal": 100 },
    "kotoba-1045-amu-generic-trial-stale-words": { "trial-zeroes-its-window": 106, "reader-clears-all-fields": 103 },
  });
});

test("amu-s4 lever 3 is scored: loop rotation now, the register vector cache later (ADR 0426)", () => {
  const { decisions, nodes } = computeGapToc(ROOT);
  const d = decisions.find((x) => x.input.decisionId === "kotoba-1045-amu-s4-third-lever-scope")!;
  assert.equal(d.computedBest, "loop-rotation-now");
  assert.deepEqual(d.totals, { "loop-rotation-now": 122, "rotation-and-register-cache": 110, "register-cache-first": 111, "leave-open": 110 });
  const s4 = nodes.find((n) => n.id === "amu-s4-opt-regalloc-release-cli-qual")!;
  assert.equal(s4.state, "in-progress");
  assert.match(s4.stateRef, /ADR 0426/);
});

test("os-uefi-pe32-boot waits on amu-x86-uefi-pe32-application, chosen by a unique score", () => {
  const { nodes, route, decisions } = computeGapToc(ROOT);
  const amu = nodes.find((n) => n.id === "amu-x86-uefi-pe32-application")!;
  assert.equal(amu.stack, "amu"); assert.equal(amu.state, "done"); assert.equal(requiresOwner(amu), false);
  assert.match(amu.stateRef, /x86_64-aiueos-uefi-v1 -> E1/); assert.match(amu.stateRef, /part A amu#1976 merged 0061f0c9/);
  const os = nodes.find((n) => n.id === "os-uefi-pe32-boot")!;
  assert.ok(os.prerequisites.includes(amu.id)); assert.equal(os.state, "open");
  const ids = route.route.map((s) => s.nodeId); assert.ok(!ids.includes(amu.id) && ids.includes(os.id));
  assert.deepEqual(route.route.find((s) => s.nodeId === os.id)!.blockedBy, []);
  const d = decisions.find((x) => x.input.decisionId === "kotoba-1045-os-uefi-loader-route")!;
  assert.deepEqual(d.totals, { "amu-uefi-application-first": 122, "object-route-asm-thunks": 114, "count-nbb-route": 70, "leave-open": 110 });
  assert.equal(d.decidedOption, d.computedBest); assert.ok(d.metrics["count-nbb-route"]!.uncountedPoints > 0, "a Node-built loader scores as uncounted");
  assert.deepEqual(route.ceiling.aiueos, { eng: 73.87, full: 38.47 });
});

test("amu-s4 lever 4 is parked by score and amu-x86-uefi-pe32-application goes before the next s4 lever", () => {
  const { decisions } = computeGapToc(ROOT);
  const get = (id: string) => decisions.find((x) => x.input.decisionId === id)!;
  assert.equal(get("kotoba-1045-amu-s4-fourth-lever").computedBest, "vector-cache-registers");
  assert.deepEqual(get("kotoba-1045-amu-s4-lever4-adopt").totals, { "merge-pointer-and-handle-discount": 91, "merge-pointer-only": 97, park: 106 });
  assert.deepEqual(get("kotoba-1045-amu-uefi-vs-s4-order").totals, { "uefi-application-first": 122, "s4-lever-first": 112, "leave-open": 110 });
});

test("amu-x86-uefi-pe32-application part A: three design choices are decided by unique scores (amu ADR 0427)", () => {
  const { nodes, decisions } = computeGapToc(ROOT);
  const get = (id: string) => decisions.find((x) => x.input.decisionId === id)!;
  assert.deepEqual(get("kotoba-1045-amu-uefi-pr-split").totals, { "three-prs": 122, "one-pr": 116, "leave-open": 110 });
  assert.deepEqual(get("kotoba-1045-amu-uefi-context-slots").totals, { "context-words": 126, "data-cells": 125, "explicit-parameter": 119, "leave-open": 110 });
  assert.deepEqual(get("kotoba-1045-amu-uefi-acceptance").totals, { "firmware-conout-module": 126, "amend-allowlist": 120, "leave-open": 110 });
  for (const id of ["kotoba-1045-amu-uefi-pr-split", "kotoba-1045-amu-uefi-context-slots", "kotoba-1045-amu-uefi-acceptance"]) {
    assert.equal(get(id).decidedOption, get(id).computedBest, id);
  }
  // the allowlist option is owner-gated and loses; the allowlist node stays blocked
  assert.equal(get("kotoba-1045-amu-uefi-acceptance").metrics["amend-allowlist"]!.ownerGateClass, "a");
  assert.equal(nodes.find((n) => n.id === "amu-adr0400-port-allowlist")!.state, "blocked");
});

const assertWaveRoute = (route: ReturnType<typeof computeGapToc>["route"]) => {
  assert.deepEqual(route.ceiling, { kotoba: { eng: 94.78, full: 60.2 }, amu: { eng: 97.96, full: 52.28 }, aiueos: { eng: 73.87, full: 38.47 } });
  assert.equal(route.route.length, 17);
  assert.equal(route.ownerGated.length, 14);
  assert.equal(route.ownerGated.find((g) => g.nodeId === "amu-adr0400-port-allowlist")?.route, "owner-hold");
};

test("2026-12-29 reconciliation records amu#1910/#1976/#1977/#2049/#2051, kotoba#1451/#1466/#1467 and aiueos#554-#557 with zero score inflation", () => {
  const { nodes, route } = computeGapToc(ROOT);
  const byId = new Map(nodes.map((n) => [n.id, n]));
  for (const [id, re] of [
    ["amu-s1-f1f2f3-and-lean4-verify", /amu#1910 merged a4c3bed6b/], ["amu-s4-opt-regalloc-release-cli-qual", /amu#1910 merged a4c3bed6b/],
    ["amu-s4-opt-regalloc-release-cli-qual", /amu#1977 b0e2fba2/], ["amu-s4-opt-regalloc-release-cli-qual", /amu#2049 merged d7254d11e/],
    ["amu-s5-dwarf-defcid-cache-ksl2", /amu#2051 merged bf3a44ef3/], ["amu-x86-uefi-pe32-application", /part A amu#1976 merged 0061f0c9/],
    ["amu-s7-external-compiler-slo", /amu#2049 \(d7254d11e/], ["os-cfree-pmm-vmm", /kotoba#1451 MERGED caf7aa3c/],
    ["os-smp-sched-syscall", /kotoba#1466 merged 80c00a4bb/], ["os-uefi-pe32-boot", /kotoba#1466 merged 80c00a4bb/],
    ["os-x86-kernel-codegen", /kotoba#1467 merged dcee7880d/],
  ] as const) assert.match(byId.get(id)!.stateRef, re);
  assert.equal(byId.get("amu-x86-uefi-pe32-application")!.state, "done");
  const cts = byId.get("os-cts-vts-full")!.stateRef;
  for (const ref of ["aiueos#554", "aiueos#555", "aiueos#556", "aiueos#557"]) assert.ok(cts.includes(ref), `os-cts-vts-full missing ${ref}`);
  assertWaveRoute(route);
  assert.deepEqual(route.isolatedByOwnerDependency, ["os-asm-free-entry", "os-cts-vts-full"]);
});

test("2026-12-29 aiueos#558 sync records all 5 receipts, os-webview oracle distinction, and Comet Q 10 missing fields with zero score inflation", () => {
  const { nodes, route } = computeGapToc(ROOT);
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const cts = byId.get("os-cts-vts-full")!.stateRef;
  for (const needle of ["aiueos#558", "b8fdc461e", "8/0/0", "33/0/5", "2/0/58", "countedAsCtsVts=false", "23 child receipts", "liveCtsVtsVerifiedSurfaceCount=17", "bafyreidqrxqvus25qiy3vkctddw75znyi72lq5vhxzykrt4gpkxs4gc5p4", "bafyreifuiv3glhv2kg3rcbhzipzd5x7j6n7acr3hykerj76ttqftomnnzi", "bafyreidy5tsfnateal45upqxjq6gro5luknzirwtl4fl67dshem7rdhhgy", "bafyreibkqppzpwn3te5s2nmpe4s6uisgfhsqg6vggcvcihnp5fodv5o3iu"]) assert.ok(cts.includes(needle), `os-cts-vts-full missing ${needle}`);
  const webview = byId.get("os-webview")!;
  assert.equal(webview.state, "blocked");
  for (const needle of ["157.0.8103.78", "17174557", "149", "amu-xg-scalar-and-legacy-provenance"]) { assert.ok(webview.title.includes(needle), needle); assert.ok(webview.stateRef.includes(needle), needle); }
  const cometQ = byId.get("os-cometq-7735hs-inventory")!;
  assert.equal(cometQ.state, "open");
  assert.equal(cometQ.bp, 0);
  for (const needle of ["aiueos#558", "bafyreib4hh6iw7xroph65dzyjtnnvbvysvmsynlwwudcrfz3g3e7oulmz4", "blocked-unverified-inventory", "compatibilityVerified", "imageSha256", "rollbackPathVerified", "targetDeviceConfirmed", "inventory.inventoryId", "inventory.inventoriedAt", "inventory.serialSha256", "observed.serialSha256", "inventory.imageSha256", "observed.imageSha256"]) assert.ok(cometQ.stateRef.includes(needle), needle);
  assertWaveRoute(route);
  assert.deepEqual(route.isolatedByOwnerDependency, ["os-asm-free-entry", "os-cts-vts-full"]);
  assert.deepEqual(route.zeroGainUnrouted, ["os-cometq-7735hs-inventory"]);
});

test("2026-12-29 aiueos#559 and kotoba#1485 sync with zero score inflation", () => {
  const { nodes, route } = computeGapToc(ROOT);
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const cts = byId.get("os-cts-vts-full")!.stateRef;
  for (const s of ["aiueos#559", "30006f06d", "9/0/1", "7/7 APEX", "5/5 features", "4/4 swcodec MIMEs", "GLES 196609", "Seccomp=2", "bafyreiaaxpipbtqhx7ljaf7hgfrwcxqhqooehgae7uenrkizzk6gdq4fym", "24 child receipts", "bafyreiglv5qz3wzi5j7wlveacxi6vsk4op74s5ymkohllmoaowg7hxkpy4", "aiueos#144/#148/#320/#406", "a6116ec6b"]) assert.ok(cts.includes(s), s);
  for (const s of ["aiueos#559", "docs/schemas/7735hs-cometq-owner-inventory.template.json", "hardwareDrivers<=15"]) assert.ok(byId.get("os-cometq-7735hs-inventory")!.stateRef.includes(s), s);
  for (const s of ["aiueos#559", "aiueos#148", "aiueos#320", "aiueos#406"]) assert.ok(byId.get("os-x86-kernel-codegen")!.stateRef.includes(s), s);
  const pmm = byId.get("os-cfree-pmm-vmm")!;
  assert.equal(pmm.state, "open");
  for (const s of ["kotoba#1485 MERGED c0bb0c1b", "checks=206", "602,512 B", "99.83%", "14/14 mutants trapped"]) assert.ok(pmm.stateRef.includes(s), s);
  assertWaveRoute(route);
});

test("2026-12-29 amu#2053 UEFI part B and kotoba#1486 os-smp-sched-syscall sync with zero score inflation", () => {
  const { nodes, route } = computeGapToc(ROOT);
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const uefi = byId.get("amu-x86-uefi-pe32-application")!;
  assert.equal(uefi.state, "done");
  for (const s of ["part A amu#1976 merged 0061f0c9", "part B amu#2053 MERGED 1b18b5aa7", "ADR 0433", "kernel-jump-to", "11/11 non-UEFI byte-identity", "status=0", "72/72 CI", "part C amu#2055 MERGED c8e7c5f89"]) assert.ok(uefi.stateRef.includes(s), s);
  const boot = byId.get("os-uefi-pe32-boot")!;
  assert.equal(boot.state, "open");
  assert.ok(boot.stateRef.includes("amu#2053 merged 1b18b5aa7"));
  const sxs = byId.get("os-smp-sched-syscall")!;
  assert.equal(sxs.state, "in-progress");
  for (const s of ["kotoba#1486 MERGED b2568c8ac", "native/o1_smp_sched_live.kotoba", "checks=247", "676,864 B", "99.85%", "16/16 mutants trapped", "E7102 detail 1", "vec 14"]) assert.ok(sxs.stateRef.includes(s), s);
  assertWaveRoute(route);
});

test("2026-12-29 amu#2055 UEFI part C unblocks os-uefi-pe32-boot and kotoba#1487 records os-binder-ashmem with zero score inflation", () => {
  const { nodes, route } = computeGapToc(ROOT);
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const uefi = byId.get("amu-x86-uefi-pe32-application")!;
  assert.equal(uefi.state, "done");
  assert.equal(uefi.heldBy, undefined);
  for (const s of ["part C amu#2055 MERGED c8e7c5f89", "ADR 0434", "5/5 mutants killed", "s3/s5 parity", "unblocks os-uefi-pe32-boot"]) assert.ok(uefi.stateRef.includes(s), s);
  assert.ok(!route.route.some((r) => r.nodeId === uefi.id));
  const bootEntry = route.route.find((r) => r.nodeId === "os-uefi-pe32-boot")!;
  assert.deepEqual(bootEntry.blockedBy, []);
  assert.equal(bootEntry.parallelSafe, true);
  assert.equal(byId.get("os-uefi-pe32-boot")!.state, "open");
  const bnd = byId.get("os-binder-ashmem")!;
  assert.equal(bnd.state, "in-progress");
  for (const s of ["kotoba#1487 MERGED 81e2bfcf8", "native/o1_binder_ashmem_live.kotoba", "checks=287", "759,432 B", "aiueos_m3_bss_end=0x1cfb00", "99.86%", "18/18 mutants trapped", "bafyreihm4wdtadnjb35qsiwsmeybvk6qcc4f5pj2pvtivrj2eatvjllfly", "E7102 detail 1", "vec 14"]) assert.ok(bnd.stateRef.includes(s), s);
  assertWaveRoute(route);
});

test("2026-12-29 aiueos#560 Gate K11 (8/4/0) and P5 25 child receipts sync with zero score inflation", () => {
  const { nodes, route } = computeGapToc(ROOT);
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const cts = byId.get("os-cts-vts-full")!;
  assert.equal(cts.state, "open");
  for (const s of ["aiueos#560", "764d9a7ff", "8 pass / 4 fail / 0 not-run", "bafyreidlp4a32bvv3uasiyhhzqzoip3itc72mn74kpiv5heizune4xstci", "25 child receipts", "31/36 oracle surfaces", "bafyreigtyx4xyt4vl4nfqvexus2lk7fvmnpev2ajvaoef44353due3mzom", "162/162 tests", "9/9 receipt checks green"]) assert.ok(cts.stateRef.includes(s), s);
  const sys = byId.get("os-system-server")!;
  assert.equal(sys.state, "open");
  for (const s of ["aiueos#560", "bafyreidlp4a32bvv3uasiyhhzqzoip3itc72mn74kpiv5heizune4xstci"]) assert.ok(sys.stateRef.includes(s), s);
  const apps = byId.get("os-awai-apps")!;
  assert.equal(apps.state, "open");
  for (const s of ["aiueos#560", "network.awai.home", "network.awai.store", "network.itonami.app", "Awai FS/WNFS"]) assert.ok(apps.stateRef.includes(s), s);
  assertWaveRoute(route);
});

test("2026-12-29 kotoba#1489 os-selinux-keymint, amu#2050 preview.5 and amu#2054 sync with zero score inflation", () => {
  const { nodes, route } = computeGapToc(ROOT);
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const skm = byId.get("os-selinux-keymint")!;
  assert.equal(skm.state, "open");
  for (const s of ["kotoba#1489 MERGED d3ce9ee67", "o1_selinux_keymint_live.kotoba", "bit 15", "checks=329", "817,432 B", "0x1dfb00", "99.88%", "20/20 mutants trapped", "bafyreif7je5ai6ag7oxm7movizeouzsxizp7nm3ksz5f6jd44exqjvne7u", "E7102 detail 1", "vec 14"]) assert.ok(skm.stateRef.includes(s), s);
  const s4 = byId.get("amu-s4-opt-regalloc-release-cli-qual")!;
  assert.equal(s4.state, "in-progress");
  assert.ok(!s4.stateRef.includes("#2050 open"));
  for (const s of ["amu#2050 MERGED cac604cad", "v0.1.0-preview.5", "1.5460x", "1.2935x"]) assert.ok(s4.stateRef.includes(s), s);
  assert.match(byId.get("amu-s7-external-compiler-slo")!.stateRef, /amu#2050 \(cac604cad, v0\.1\.0-preview\.5\)/);
  for (const s of ["amu#2054 merged 1ec244c06", "KOTOBA-1105", "tools/typed-mts/"]) assert.ok(byId.get("amu-s5-dwarf-defcid-cache-ksl2")!.stateRef.includes(s), s);
  assertWaveRoute(route);
});

test("2026-12-29 aiueos#561 Wave 4 10-GHSA triage audit receipt sync with zero score inflation", () => {
  const { nodes, route } = computeGapToc(ROOT);
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const cts = byId.get("os-cts-vts-full")!;
  const net = byId.get("os-init-netstack")!;
  assert.equal(cts.state, "open");
  assert.equal(net.state, "open");
  for (const s of ["aiueos#561", "be55dec4a5465bee051ee66ecc9287648d1e4f67", "docs/evidence/aiueos-ghsa-triage-20261229.json", "aa2c8d9426f888c3df5028aefa21e371b9c963fd61b0a6ff36a0e818b1fe3603", "bafyreidmltgufaqagwhru3f6csr6adt67cerncii3zxyine5dwzrwq3wvm", "165/165 pass on gad", "0 live in aiueos", "GHSA-ggpq-3qpq-qpjq", "kotoba#1036", "9 still live upstream in kotoba-lang/kotoba", "High 3 TLS 1.3", "Medium 4 DHCP/TCP/DNS/ECDSA", "Low 2 WM/Virtio", "zero external disclosure", "zero advisory state mutation"]) assert.ok(cts.stateRef.includes(s), s);
  for (const s of ["aiueos#561", "bafyreidmltgufaqagwhru3f6csr6adt67cerncii3zxyine5dwzrwq3wvm", "GHSA-ggpq-3qpq-qpjq", "High 3 TLS 1.3", "Medium 4 DHCP/TCP/DNS/ECDSA", "Low 2 WM/Virtio"]) assert.ok(net.stateRef.includes(s), s);
  assertWaveRoute(route);
});

test("2026-12-31 Wave 10+ mega-sync records kotoba#1492-#1497 and amu#2056-#2058 with zero score inflation", () => {
  const { nodes, route } = computeGapToc(ROOT);
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const chk = (id: string, state: string, needles: readonly string[]) => {
    const n = byId.get(id)!;
    assert.equal(n.state, state, id);
    for (const s of needles) assert.ok(n.stateRef.includes(s), `${id} missing ${s}`);
  };
  chk("os-vfs-proc-sys-dev", "in-progress", ["kotoba#1492 MERGED e8b3b1ba3", "stage bit 16", "checks=377", "879,504 B", "0x1f1000", "60.00 KiB", "99.88%", "22/22 mutants trapped", "bafyreiaahab3fvqqymybge6v674lt4lggifedtwu6up3ilyg7oskrw6bj4"]);
  for (const id of ["os-init-netstack", "os-cts-vts-full"]) chk(id, "open", ["kotoba#1493", "7762b59a8", "VULN-001/002/006/009", "72/72 host+QEMU", "2,092,768 B", "repro 136/27", "kotoba#1495", "92b370caa", "VULN-003/004/005/007/008", "2,093,360 B", "ALL 10/10 aiueos#561 GHSAs now code-fixed"]);
  chk("os-uefi-pe32-boot", "open", ["kotoba#1494 MERGED 64bb1bdda", "7f0cc5bf", "QEMU_RC=0", "corrupt-ELF fail-closed", "kotoba#1496 MERGED 6867078b4", "7f96480c", "repro 155/155", "PASS_SOURCE_PIN_AUDIT 1869+26"]);
  chk("os-avb2-ab-kvm", "in-progress", ["kotoba#1497 MERGED c52c6ac4a", "stage bit 17", "checks=398", "929,712 B", "99.89%", "0x1ff000", "4.00 KiB", "24/24 mutants trapped", "6/6 tampered/missing disk negative controls trapped"]);
  chk("amu-s4-opt-regalloc-release-cli-qual", "in-progress", ["amu#2056 MERGED 7f0cc5bfe", "KOTOBA-1088 #4", "amu#2057 MERGED 7f96480cd", "KOTOBA-1088 4/4 Done", "amu#2058 MERGED dcc41f838", "amu-s4 Lever 5", "1.5679x -> 1.4410x", "-8.1%", "0.9059x", "0.8827x", "1856/1856 + 224/224"]);
  assertWaveRoute(route);
});

test("2026-12-31 amu#2060 amu-s4 Lever 6 sync with zero score inflation", () => {
  const { nodes, route } = computeGapToc(ROOT);
  const s4 = nodes.find((n) => n.id === "amu-s4-opt-regalloc-release-cli-qual")!;
  assert.equal(s4.state, "in-progress");
  assert.ok(!s4.stateRef.includes("Lever 6 deferred"));
  for (const s of ["amu#2060 MERGED 7f9c67a8b", "amu-s4 Lever 6", "MM-NODE-CAP 884736", "7e32959b79402abb80757a0f0531dd0d75a17c2059fbf8c29f8b47ec0026e560", "1.4519x -> 1.4042x", "1.4041x -> 1.3686x", "0.9347x", "0.7454x", "edn-fir 0.8449x", "picojpeg-dct 0.8890x", "statemate-fsm 0.8938x", "sglib-hash 0.9293x", "aes-mix 0.9321x", "1856/1856 linux & 224/224 kx64", "F1=F2=F3 edcbd621", "s3/s5 resealed", "68/68 PR + 7/7 merge_group green", "x86_64 <= 1.20x still unmet"]) assert.ok(s4.stateRef.includes(s), s);
  assertWaveRoute(route);
});

function assertNodeRefs(checks: ReadonlyArray<readonly [string, string, readonly string[]]>) {
  const { nodes, route } = computeGapToc(ROOT);
  const byId = new Map(nodes.map((n) => [n.id, n]));
  for (const [id, st, needles] of checks) {
    const n = byId.get(id)!;
    assert.equal(n.state, st, id);
    for (const s of needles) assert.ok(n.stateRef.includes(s), `${id} missing ${s}`);
  }
  assertWaveRoute(route);
}

test("2026-12-31 amu#2063 amu-s4 Lever 7 sync with zero score inflation", () => assertNodeRefs([["amu-s4-opt-regalloc-release-cli-qual", "in-progress", ["amu#2063 MERGED 963366c7c", "amu-s4 Lever 7", "slot 209", "4x counted loop unroll", "OP-CMP NOT AND/OR fusion", "Shape 3 dropped", "19ef826f617c911af9d9c5d0c518e06661ace15b332f9e561a106db649d84a61", "e14b74ad071fd24a1788d6e63edc9790eb99bf44f05c7b7993efabcd9e19a586", "MM-WORDS 33128448", "1.4740x -> 1.4113x", "1.4570x -> 1.3980x", "0.9338x", "0.9162x", "cycles:u 1.0045x", "huff-freq 0.6808x", "shellsort 0.7150x", "sglib-hash 0.8580x", "edn-fir 0.9745x", "8/8 merge_group green", "53011664582", "PASS_X86_BC_SAFETY", "receipt_privacy Findings {}", "seed/70-x86_64-linux.kotoba 2808 vs 2977 main / 3454"]]]));
test("2026-12-31 kotoba#1501-#1503 (aiueos#320/#144 CLOSED, aiueos#406/#148 OPEN) sync with zero score inflation", () => assertNodeRefs([["os-x86-kernel-codegen", "done", ["kotoba#1501 MERGED 1fa693ba7fc06220f4910c9a5d8fe85ceee6dfc4", "aiueos#320 CLOSED", "19 TCB diffs reviewed, digests updated, native CI verifier added", "kotoba#1503 MERGED 8b86452e0e46abd9cb3442eddcbbe16b2f42b071", "aiueos#406 progress, kept OPEN honestly", "scripts/ci/check-aiueos-contract-vectors.mts", "aiueos-contract-vectors.yml", "7 reproduced kernel objects", "100 vectors, 129 steps, 65 memory assertions, 0 errors", "3 blockedByCompiler", "cid-v1-admit E2004, value-runtime-cas-verify E2004, value-handle-arena E2101", "3 non-standalone", "148/155 remaining unwired", "aiueos#148 re-measured on Amu 7f96480c", "2/10 compile (incl. value-handle-plan.kotoba)", "6/10 E2004", "2/10 E2101", "kept OPEN honestly"]], ["os-init-netstack", "open", ["kotoba#1502 MERGED 350208366ddb0b55d7ec9612145132d76c1c7634", "aiueos#144 CLOSED", "forbid-effects derived from imports & grant.net/allow-url? enforced fail-closed in provider.http/object-transport"]], ["os-cts-vts-full", "open", ["kotoba#1501 MERGED 1fa693ba7", "aiueos#320 CLOSED", "kotoba#1502 MERGED 350208366", "aiueos#144 CLOSED", "kotoba#1503 MERGED 8b86452e0", "aiueos#406 progress, kept OPEN honestly", "100 vectors, 129 steps, 65 memory assertions, 0 errors", "148/155 remaining unwired", "aiueos#148 re-measured on Amu 7f96480c", "2/10 compile (incl. value-handle-plan.kotoba)", "6/10 E2004", "2/10 E2101"]]]));
test("2026-12-31 kotoba#1504 (4 MiB M3/UEFI ceiling) and kotoba#1505 (aiueos#406 31 objects / 577 vectors) sync with zero score inflation", () => {
  const m1504 = ["kotoba#1504 MERGED e97acec935e6985964d1b68d95c0e457ac46ca47", "M3 and UEFI ceilings raised from 2 MiB to 4 MiB", "4.00 KiB .bss / 3,792 B ELF ceiling bottleneck"];
  const m1505 = ["kotoba#1505 MERGED f4de01296d05cc2586d80e0ea3edb76aab34fd0a", "expanded 7 -> 31 standalone reproduced kernel objects", "577 vectors, 698 steps, 290 memory assertions", "7/7 tests with 6 negative controls on gad in 1.61s", "9/9 merge_group green", "ADR-0250..0268", "browser-reduce-v1, browser-frame2-v1, browser-ime-v2", "cid-v1-admit E2004, value_runtime_cas_verify E2004, value_handle_arena E2101", "aiueos#406 kept OPEN honestly"];
  assertNodeRefs([["os-uefi-pe32-boot", "open", m1504], ["os-avb2-ab-kvm", "in-progress", m1504], ["os-x86-kernel-codegen", "done", m1505], ["os-cts-vts-full", "open", [...m1504, ...m1505]]]);
});
test("2026-12-31 kotoba#1506 os-init-netstack stage bit 18 sync with zero score inflation", () => assertNodeRefs([["os-init-netstack", "open", ["kotoba#1506 MERGED ae4fc53f63f4ed6ac282eea20375e126dcf7b0cb", "PID 1 init supervisor", "write-once ro.* store", "Green-Cross default-egress-off", "SSRF/metadata block", "privileged-port guard", "monotonic-generation loopback TCP/UDP engine", "stage bit 18", "requiredMask=524287", "57 checks, total checks=455", "987,744 B", "b321484071c38fdd18303b28f1d3a848b1a1edc83b5526b13d16fcbb68f69771", "bss_end=0x210000 with 1,984.00 KiB headroom below 0x400000", "99.90% pure-Kotoba .text", "26/26 mutants trapped on gad KVM", "no-NIC exit=87", "bafyreibaxkahve5wuy2ybbv3qkok2443uazwasctm7imy43udlkuqvxahe", "zero C/asm edits"]]]));
test("2026-12-31 kotoba#1507 aiueos#406 batch 3 (52 objects / 977 vectors / 0 drift) sync with zero score inflation", () => {
  const m1507 = ["kotoba#1507 MERGED 214694fe0ba6359c9b16480a67273f38037f674c", "resolved all 3 ADR-0250..0270 browser contract drifts (zero assertion weakening)", "31 -> 52 reproduced kernel objects", "42 .edn + 10 standalone RFC/algo / 11 symbols, 977 vectors, 1,357 steps, 822 memory assertions, 0 remaining drift", "8/8 gad tests, 7/7 static ratchets, 17/17 PR + 9/9 merge_group green", "aiueos#406 stays OPEN honestly (3 blockedByCompiler, 4 notReproducedByteDrift, 2 missingExternalFixture, 3 notStandaloneKernelObjects, 103 other reproduced objects without .edn contracts)"];
  assertNodeRefs([["os-x86-kernel-codegen", "done", m1507], ["os-cts-vts-full", "open", [...m1507, "Handan ontology.fresh=false root cause", "2026-12-30T21:49:51.983Z", "ageMinutes=1410, hold preserved honestly"]]]);
});
test("2026-12-31 kotoba#1508 os-bionic-linker stage bit 19 sync with zero score inflation", () => assertNodeRefs([["os-bionic-linker", "open", ["constraint amu-static-elf-only", "kotoba#1508 MERGED 1c09c09de6268972336a3f0e2c5483709af57ac8", "stage bit 19", "59 checks, total checks=514", "ELF 1,049,840 B SHA-256 ed441bb1ce91bb7c93f03796d7b125f3cd99ed72504999e00ffd4583e2c94171", "bss_end=0x221000 with 1,916.00 KiB headroom below 0x400000", "99.90% pure-Kotoba .text", "28/28 mutants trapped on gad@gad KVM", "no-NIC exit=87", "Dual-ISA O1 3/3", "static-ratchets 7/7", "bafyreibkoosyksx6o6oe4s6rf5ppai5cdhsth2t3wa22ujzw5cikiwr7oi", "zero C/asm edits"]]]));
test("2026-12-31 kotoba#1509 aiueos#406 batch 4 (73/155 objects / 1,080 vectors / missingExternalFixture 0) sync with zero score inflation", () => {
  const m1509 = ["kotoba#1509 MERGED 4020c24e4d077046488ac9f24b8ba2e18812d33d", "52 -> 73/155 distinct reproduced objects", "44 .edn + 29 standalone across 31 symbols, 1,080 vectors, 1,460 steps, 830 memory assertions", "9/9 gad tests, 7/7 static ratchets, 14/14 PR + 9/9 merge_group green", "missingExternalFixture cleared 2 -> 0", "make_qwen35_header_fixture.py", "qwen35-matvec.o proven byte-identical (delta 0, 216,584 B) at fuel 16777216 under Amu 7f96480c", "aiueos#406 stays OPEN honestly (3 compiler-blocked, 4 byte-drift, 3 non-standalone, 82 unwired reproduced objects)"];
  assertNodeRefs([["os-x86-kernel-codegen", "done", m1509], ["os-cts-vts-full", "open", [...m1509, "Handan ontologyFresh=true, replan=false, fresh=true restored on gad@gad (CRT v139 / trees v113"]]]);
});
test("2026-12-31 kotoba#1511 os-zygote-art-apk stage bit 20 sync with zero score inflation", () => assertNodeRefs([["os-zygote-art-apk", "open", ["roadmap os-o4", "kotoba#1511 MERGED e6988007dac601d96957b06cdbb303137ca594d1", "stage bit 20", "62 checks, total checks=576", "ELF 1,116,040 B SHA-256 337d9a7783c78eace9db26dd6d0e212b5d0d565469593204dfeeb72be35d6d33", "bss_end=0x233000 with 1,844.00 KiB headroom below 0x400000", "99.91% pure-Kotoba .text", "30/30 mutants trapped on gad@gad KVM", "no-NIC exit=87", "Dual-ISA O1 3/3", "9/9 merge_group green", "bafyreibthyjfdqiqxsplogg5bavu7iuh66a23ncmp6bt6w43syk2hwrvea", "zero C/asm edits", "x86_64-only under Amu 7f96480c due to aarch64 E7102 detail 1"]]]));
test("2026-12-31 kotoba#1512 os-treble-hal stage bit 21 sync with zero score inflation", () => assertNodeRefs([["os-treble-hal", "open", ["kotoba#1512 MERGED 19a58d3b7e11f1efdc960d4c523025cb5a6aeacf", "stage bit 21", "65 checks, total checks=641", "ELF 1,178,128 B SHA-256 1ec8d6472c28b1d0ae6d7aa4cafa31b88025aa1af32a9982f081eb86dec1706d", "bss_end=0x244000 with 1,776.00 KiB headroom below 0x400000", "99.91% pure-Kotoba .text", "32/32 mutants trapped on gad@gad KVM", "no-NIC exit=87", "Dual-ISA O1 3/3", "9/9 merge_group green", "bafyreidmw2zillf4ulxwokcheaebsvensq7nnskioa5bdoqadtwzv7wu2y", "zero C/asm edits", "x86_64-only under Amu 7f96480c due to aarch64 E7102 detail 1"]]]));
test("2026-12-31 kotoba#1510 aiueos#406 batch 5 (73 -> 127 objects) sync with zero score inflation", () => {
  const m1510 = ["kotoba#1510 MERGED 047bf8e9c45c848b1a8a6d25ff1ad57083c77531", "73 -> 127 total .o objects", "126 distinct reproduced: 44 .edn + 82 standalone / 104 symbols + provenance-pinned qwen35-matvec.o at fuel 16777216", "1,310 vectors (+230), 1,724 steps (+264), 906 memory assertions (+76)", "qwen35-matvec-v1.edn moved NOT_REPRODUCED_BYTE_DRIFT 4 -> 3 to PROVENANCE_PINNED_FUEL_FOLLOWUP", "37 vectors, 71 steps, 34 bit-exact f32 row assertions, all 11 refusal codes -1..-11 + 0", "aiueos#406 stays OPEN honestly (~29 remaining unwired reproduced objects, 3 byte-drift, 3 compiler-blocked, 3 non-standalone"];
  assertNodeRefs([["os-x86-kernel-codegen", "done", m1510], ["os-cts-vts-full", "open", m1510]]);
});
test("2026-12-31 amu#2067 amu-s4 Lever 8 sync with zero score inflation", () => assertNodeRefs([["amu-s4-opt-regalloc-release-cli-qual", "in-progress", ["amu#2067 MERGED 1ebb9af9338f831ba6f17fe8c069d0ab0066915e", "amu-s4 Lever 8", "OP-BIN 11 xg-mulhi64-fn?", "xg-lh-wrap + mulc LICM", "xg-il-fn param aliasing + Cval const-arg propagation", "5/7-op %rcx shift-or fusion", "S[1]=2 post-setup leaf", "bot-u4? bottom-tested 4x unroll", "xg-rdia2 dropped after A/B regression", "seed/70-x86_64-linux.kotoba: 4271 + 5 stale #2062 entries synced, count: 65", "1.3356x -> 1.2628x", "0.9455x, -5.45%, only 0.0628x from <= 1.20x", "wall 1.3265x -> 1.2581x", "cycles 1.3990x -> 1.3166x", "instructions 0.8158x [-18.42%]", "branches 0.7829x [-21.71%]", "aha-mont64 1.4592x->1.0452x [ins -54.45%]", "huff-freq 1.4320x->1.0563x", "matmult-int 1.3753x->1.1780x", "ud-modinv 1.3709x, picojpeg-dct 1.6719x, qrduino-gf 1.5034x", "next Lever 9 targets: picojpeg-dct [1.6719x], aes-mix [1.6222x], sglib-hash [1.5121x], qrduino-gf [1.5034x], edn-fir [1.4898x]"]]]));
test("2026-12-31 kotoba#1513 os-system-server stage id ssl bit 22 sync with zero score inflation", () => assertNodeRefs([["os-system-server", "open", ["kotoba#1513 MERGED ff2129e892b2d35fccf320159598e2a1fa46cc6a", "stage id ssl bit 22", "total checks=703", "ELF 1,236,120 B SHA-256 7c96dede9973ec8deac43f81e6ccb637125504cf7294660084168eb9047c6269", "bss_end=0x254000 with 1,712.00 KiB headroom below 0x400000", "99.92% pure-Kotoba .text", "34/34 mutants trapped on gad@gad KVM incl. sys-pms-dangerous-bypass and sys-wms-tapjack-bypass", "no-NIC exit=87", "Dual-ISA O1 3/3", "9/9 merge_group green", "bafyreigtyf7tpg4jd4y4wvdx2zpvwr3ikjk4ngyo2adyl7af5dr6itleru", "zero C/asm edits", "x86_64-only under Amu 7f96480c due to aarch64 E7102 detail 1"]]]));
test("2026-12-31 kotoba#1514 aiueos#406 Wave 10 (155/155 accounted, zero unwired) sync with zero score inflation", () => {
  const m1514 = ["kotoba#1514 MERGED c03f463fc6ab249421aede6c00313b1a9331753e", "wired final 23 Ring-3 reproduced kernel objects (7 TLS 1.3, 7 parser/crypto, 9 sys/CPU, zero-mock sha256_region bridge) + 6 Ring-0-only accounted fail-closed entries", "all 155/155 reproduced x86_64 ELF64 objects accounted with ZERO unwired objects (otherReproducedObjectsNotYetWired: 0)", "150 live objects executed natively on gad@gad", "1,407 vectors, 1,821 steps, 932 memory assertions, 12/12 tests, 7/7 static ratchets, 14/14 PR + 9/9 merge_group green", "aiueos#406 stays OPEN honestly for external blockers (3 compiler-blocked contracts, 1 qwen35-matvec fuel pin followup, 3 byte-drift tokenizer objects [2 MiB limit], 3 non-standalone contracts"];
  assertNodeRefs([["os-x86-kernel-codegen", "done", m1514], ["os-cts-vts-full", "open", m1514]]);
});
test("2027-01-01 kotoba#1515 os-webview stage id wvw bit 23 sync with zero score inflation", () => assertNodeRefs([["os-webview", "blocked", ["Awai OS RC147 oracle runs WebView 157.0.8103.78", "stock AOSP 17174557 runs WebView 149 < 157", "amu-xg-scalar-and-legacy-provenance", "kotoba#1515 MERGED 5fc548c0678afbadbaef831e519f8b19431ee6c2", "policy/sandbox/origin/Green-Cross egress/SSRF/IPC layer on stage id wvw bit 23", "70 checks, total checks=773", "ELF 1,302,296 B SHA-256 070b7f60f6c76bdb90d3c8e9074b581ff59213d0baa568a95759e64148b63b22", "bss_end=0x266000 with 1,640.00 KiB headroom below 0x400000", "99.92% pure-Kotoba .text", "36/36 mutants trapped on gad@gad KVM incl. wvw-egress-default-bypass and wvw-ssrf-private-bypass", "no-NIC exit=87", "Dual-ISA O1 3/3", "16/16 PR + 8/9 merge_group green", "bafyreihe2nuccyerq6ivn6ptz2y2rx6b3xhlixkgqbnmngimy27uymidsm", "zero C/asm edits", "x86_64-only under Amu 7f96480c due to aarch64 E7102 detail 1", "not Chromium/Blink/V8, explicitly distinct from Awai OS RC147 WebView 157.0.8103.78 and stock AOSP WebView 149"]]]));
test("2027-01-01 kotoba#1516 os-awai-apps stage id awa bit 24 sync with zero score inflation", () => assertNodeRefs([["os-awai-apps", "open", ["missing network.awai.home, network.awai.store, network.itonami.app, and Awai FS/WNFS mounts", "kotoba#1516 MERGED 6410575f6c21cef0696e12fa00dc06338aa28b3f", "Awai/Meiji app admission, Gate K11 catalog, PQ-hybrid signature, Grant isolation, Home pinning & ConfirmationPolicy router on stage id awa bit 24", "69 checks, total checks=842", "ELF 1,364,368 B SHA-256 465d692eef489734368d07d3d11e5a95f5ac46976112295440cf7942426e8b4c", "bss_end=0x277000 with 1,572.00 KiB headroom below 0x400000", "99.93% pure-Kotoba .text", "38/38 mutants trapped on gad@gad KVM incl. awa-pq-sig-bypass and awa-grant-isolation-bypass", "no-NIC exit=87", "Dual-ISA O1 3/3", "16/16 PR + 9/9 merge_group green", "bafyreib4snblgogsvhnh24c2lovph7nzpha7z7q6wrpdc43rpe3e4phc3m", "zero C/asm edits", "x86_64-only under Amu 7f96480c due to aarch64 E7102 detail 1", "explicitly distinct from missing RC147 Android APKs caught by Gate K11"]]]));
test("2027-01-01 kotoba#1517 os-ext-native-libs stage id enl bit 25 sync with zero score inflation", () => assertNodeRefs([["os-ext-native-libs", "open", ["kotoba#1517 MERGED 5a25dca150afb361ad2740e124a2c7e3de791b50", "final unblocked rank 29 M3 stage os-ext-native-libs", "stage id enl bit 25", "requiredMask=67108863, 65 checks, total checks=907, objects=17, exports=133", "ELF 1,422,344 B SHA-256 30e1beb26edb87707bdbc9d6cd8d25c1411d8c13e338b7c679b8772d7243f7f8", "bss_end=0x287000 with 1,508.00 KiB headroom below 0x400000", "99.93% pure-Kotoba .text", "40/40 mutants trapped on gad@gad KVM incl. enl-hardening-bypass and enl-seccomp-escape-bypass", "KOTOBA-262 Hermes hard-deny, 7-bit ELF hardening, ADR-0093 secret guards", "no-NIC exit=87, Dual-ISA O1 3/3, static-ratchets 7/7", "bafyreiffqselfoqvq6svz2n42pdy4mjwxos7btlrfb3bah4bactt345e6q", "zero C/asm edits", "x86_64-only under Amu 7f96480c due to aarch64 E7102 detail 1", "explicitly distinct from loading real third-party C/C++/Rust .so binaries"]]]));
test("2027-01-01 amu#2068 amu-s4 Lever 9 + repin cleanup sync with zero score inflation", () => assertNodeRefs([["amu-s4-opt-regalloc-release-cli-qual", "in-progress", ["amu#2068 MERGED 82ca08ccff611789fca24fcb090d844c1f3ff35d", "2027-01-01T03:34:44Z", "merged #2066 0ccfc386f cleanly with zero additional Rule 32 raise [MM-WORDS 33390592 < 2^25]", "contracts/ratchet-baseline.json seed/70=4782 [+5 stale #2066 entries]", "repin-all-pins.cljc try/finally temp cleanup [--keep-tmp, 0 leaks]", "CPU vs C 1.2558x -> 1.1895x [l9/b=0.9472]", "wall 1.2430x -> 1.1891x [contention caveat: load 46.16->45.58, pinIdleInitPct=6.12%]", "v6 [load 15.74->14.75] 1.3062x->1.2345x [l9/b=0.9451]", "7084a981 [load 27.51->28.93] 1.3216x->1.2587x [l9/b=0.9524]", "7c88e91c [load 49.22->43.39] 1.3772x->1.2875x [l9/b=0.9349]", "diff-fuzz 5/5 [4000/4000 Linux fuel, 654/654 fold+cases, 600/600+24/24 kx64, 150/150 maps/model, 196 ok maps/projects, 71/71 last_check]", "s3/s5 resealed, receipt_privacy Findings {}, evidence.py check PASS, lever{5..9} 10/10, 74/74 PR + 8/8 merge_group green", "stays in-progress honestly until quiet-core [load < 12] confirmatory 24R Embench validates <= 1.20x without contention"]]]));
test("2027-01-01 amu#2069 amu-s4 Lever 9 quiet-core <= 1.20x confirmation sync with zero score inflation", () => assertNodeRefs([["amu-s4-opt-regalloc-release-cli-qual", "in-progress", ["amu#2069 MERGED 7dd94ac3b2a63e596be33eb6f97925769bcd2eb3", "2027-01-01T04:13:12Z", "docs/qualification/kotoba1045-s4-lever9-embench-quiet-confirm-20270101.json", "gad core pair 9 & 25 [98.99%->96.52% idle, loadavg 46.36->47.48, 19/19 parity, 0 discarded, perf_event_paranoid=4]", "baseline 0ccfc386f = 1.2631x [matches Lever 8 quiet 1.2628x within 0.0003x]", "Lever 9 82ca08cc [d9f018d2] = 1.1826x CPU, 1.1798x wall, 1.1735x min [l9/b=0.9363, -6.37%]", "x86_64 <= 1.20x Embench sub-gate ACHIEVED on quiet core", "receipt_privacy Findings {}, evidence.py check PASS, static-ratchets 7/7 PASS, perf-contract-amu PASS, 8/8 merge_group green", "ONLY x86_64 <= 1.20x Embench sub-gate achieved — amu-s4 stays in-progress for separate aarch64-macos <= 1.00x / full M104 cross-ISA release-CLI qualification [native-product.json requiresOwner: true] and KOTOBA-296 physical sub-gates"]]]));
test("2027-01-01 kotoba#1518 amu pin 82ca08cc + qwen35-matvec.o 156/7 sync with zero score inflation", () => { const m1518 = ["kotoba#1518 MERGED 358e5d6c45121e5314f6a4c663c1ebde1013f32a", "2027-01-01T04:21:35Z", "bumped kotoba pinned amu 7f96480c -> 82ca08ccff611789fca24fcb090d844c1f3ff35d (AMU_PINNED_OK files=41, amu#2068 Lever 9 + #2066 auto-release + repin cleanup)", "promoted qwen35-matvec.o (fuel=16777216, 216,584 B, SHA-256 96ba0beb09cbc338a0bc1ae93323f0847090290710cfe4200c6c1c9a7029f927) into reproduced in native-reproduction.json (155/8 -> 156/7), clearing PROVENANCE_PINNED_FUEL_FOLLOWUP 1 -> 0 (totalReproducedObjectsVerified=150, ring0PrivilegedCount=6, otherReproducedObjectsNotYetWired=0)", "gad@gad KVM M3 byte-identical ELF (1,422,344 B, SHA-256 30e1beb26edb87707bdbc9d6cd8d25c1411d8c13e338b7c679b8772d7243f7f8, exit=85, checks=907, objects=17, exports=133, 40/40 mutants trapped, 99.93% Kotoba .text, 1,508.00 KiB headroom, no-NIC exit=87)", "x86_64 contract vectors 13/13 PASS", "honest remaining limits under 82ca08cc: cid-v1-admit/value_runtime_cas_verify E2004, value_handle_arena E2101, sha256 E2108, aarch64 E7102 detail 1 on live .bss engines, 3 byte-drift tokenizer files [2 MiB limit]"]; assertNodeRefs([["os-x86-kernel-codegen", "done", m1518], ["os-uefi-pe32-boot", "open", m1518], ["os-cts-vts-full", "open", m1518]]); });
test("2027-01-01 amu#2070 and amu#2072 sync with zero score inflation", () => { const m = ["amu#2070 MERGED f434f144df794e96bf3f3115137e9e560a394c74", "2027-01-01T06:05:17Z", "resolving E7102 detail 1 across 13/13 M3 live .bss engines", "amu#2072 MERGED 2d0978c2e6fb4fa7a0b649defef31cf0d5dcbcac", "2027-01-01T09:31:18Z", "dual-ISA kernel-try-lock-u32/unlock-u32 on standalone --artifact object", "dual-ISA locked multi-module --artifact object", "profile-0 dynamic outgoing stack slot bug fixed live on gad@gad", "sum12 ms=76/mr=100", "Rule 32 MM-NODE-CAP 917504->933888 (digest ec4980d6b0e973d67f3d6517605f1bd026ff44bd7e8efec8ab60f9a2ddd00837", "MM-WORDS 33521664 < 2^25", "e3bc4819460ddcbf14a17d597ec4d24964212f8ad48418d6abc6eab75803111d", "mldsa_verify LOCK(4) & mldsa_sample LOCK(2) PASS dual-ISA", "value_runtime_syscall_plan & value-handle-plan PASS dual-ISA", "value_handle_arena cleared E2101 -> ADR 0373 E7106 detail 7", "cid-v1-admit & value_runtime_* cleared E2004", "ADR 0400 E7107", "ADR 0384 sha256:252 E2108", "o1_pmm_vmm_live kernel-fence-full on aarch64", "kotoba pinned amu bump 82ca08cc -> 2d0978c2 not yet landed"]; assertNodeRefs([["os-x86-kernel-codegen", "done", m], ["os-uefi-pe32-boot", "open", m], ["os-cts-vts-full", "open", m], ["amu-s4-opt-regalloc-release-cli-qual", "in-progress", m]]); });
test("2027-01-01 kotoba#1527 amu pin 2d0978c2e6fb + full dual-ISA M3 matrix sync with zero score inflation", () => { const m1527 = ["kotoba#1527 MERGED 1c3d646b495ef5470ff20f8f04c8ee4ecd33bcd7", "2027-01-01T11:03:13Z", "9/9 merge_group green", "bumped kotoba pinned amu 82ca08cc -> 2d0978c2e6fb4fa7a0b649defef31cf0d5dcbcac (AMU_PINNED_OK files=41, amu#2070 + #2072)", "17/17 M3_MODULES, 15/18 DRIVER_SOURCES, 13/14 live .bss engines, 32/35 linked sources PASS both x86_64 & aarch64-aiueos-kernel-v1", "o1_pmm_vmm_live (E2101 kernel-fence-full), o1_e1000e_driver (E2101 kernel-out-u32), o1_kernel_codegen (E7101 detail 16)", "ML-DSA-65 locked multi-mod --artifact object: 3/3 dual-ISA PASS", "reproduced=156/7", "value_handle_arena cleared E2101 -> ADR 0373 E7106 detail 7", "cid-v1-admit & value_runtime_{cas_verify,provider_transport,dispatch,entry} cleared E2004 -> aiueos/sha256.kotoba:192 E2101 kernel-load-u8-64k", "digest_equal E7106 detail 20; sha256 E2108 >8 params"]; assertNodeRefs([["os-x86-kernel-codegen", "done", m1527], ["os-uefi-pe32-boot", "open", m1527], ["os-cts-vts-full", "open", m1527], ["amu-s4-opt-regalloc-release-cli-qual", "in-progress", m1527]]); });
test("2027-01-01 kotoba#1529 os-uefi-pe32-boot 12-module pure-Kotoba PE32+ hardening sync with zero score inflation", () => { const m1529 = ["kotoba#1529 MERGED d6bd3efdc4d0afedd53c6a1556259175913bd0c1", "2027-01-01T22:45:31Z", "uncounted, zero score change", "12-module pure-Kotoba PE32+ UEFI loader hardening (KOTOBA-1048)", "acpi.kotoba, gop.kotoba, boot_info.kotoba (232 B aiueos_boot_info), update_gate.kotoba (KOTOBA-1129 fail-closed, zero embedded public/test keys), and model_slots.kotoba", "loader-firmware.kotoba (7->12 modules) with fail-closed pre-read klen<=114688 guard & live ESP header SHA-256 esphdr check", "main.c 1,805 L, model_slots.c/h 397+79 L unchanged", "BOOTX64.EFI 223,232 B sha256=f2dda14924c813c2f43a588d89f0ea4e50e2f11557ed2e9491578ac51fac3a2d", "OVMF 2024.02 KVM 2/2 pass (QEMU_RC=0, zero xstat, 3 live negative controls: corrupt magic, tampered header SHA, oversized 114,689 B)", "7/7 mutants killed", "PASS_SOURCE_PIN_AUDIT 1,902 paths", "physicalScorePct=0, strictHardwareVerified=false, hardwareGateScore=0, hardwareDrivers<=15"]; assertNodeRefs([["os-uefi-pe32-boot", "open", m1529]]); });
test("2027-01-02 kotoba#1530 and kotoba#1531 ADR 0373/0384 object bounds sync with zero score inflation", () => { const m = ["kotoba#1530 MERGED fc2153c0f68348979d83d1581d20fe79fdadcdf0", "2027-01-01T22:47:30Z", "value_handle_arena (5-param ABI kept, kernel-subregion 0..4096 after lock, cleared E7106 detail 7, Dual-ISA PASS 16,572 B/10,922 B, LIVE_VHA_OK 12/12)", "digest_equal (paired extents, cleared E7106 detail 20, 3,045 B/2,084 B, LIVE_DE_OK 4/4)", "sha512 (dropped unused main, 8-export cap, kernel-subregion, cleared E7106 detail 31, 32,102 B/23,826 B, LIVE_SHA512_OK 3/3)", "sha512_stream + 4 callers (explicit 4096/64 extents, cleared E7106 detail 1407, 45,041 B/33,648 B, LIVE_SHA512_STREAM_OK 4/4)", "kotoba#1531 MERGED dee09c399a4332c59f460ceb2f7d02b61fab75df", "2027-01-01T23:26:41Z", "ADR 0384 sha256_llm split", "sha256 (6 paired params, cleared E2108 >8 params & E2101 kernel-load-u8-64k, 29,083 B/23,150 B, LIVE_SHA256_OK 4/4)", "cid-v1-admit & aiueos/cid_v1_admit (byte-identical, kernel-subregion + scratch-length 6th param <416 -> reason 7, cleared E2101 sha256:192, 34,366 B/26,908 B, LIVE_CID_V1_ADMIT_OK 13/13 reasons 0..8)", "value_runtime_cas_verify (8 paired params <=8 cap, cleared E2101 sha256:192, 34,247 B/26,472 B, LIVE_CAS_VERIFY_OK 8/8; updated provider_transport + 37 native/*-entry.kotoba 5-param wrappers)", "aiueos#148 dual-ISA matrix: 4/10 dual-ISA PASS", "6/10 image-tier only", "ed25519_verify remains E7106 detail 9 in imported gf25519:ld via legacy un-lengthed ed25519.kotoba (118 call sites)", "ML-DSA-65 3/3 dual-ISA PASS", "physicalScorePct=0, strictHardwareVerified=false, hardwareGateScore=0, hardwareDrivers<=15"]; assertNodeRefs([["os-x86-kernel-codegen", "done", m], ["os-cts-vts-full", "open", m]]); });
test("2027-01-02 kotoba#1533, #1534, and #1535 sync with zero score inflation", () => { const m1533 = ["kotoba#1533 MERGED d11688b04e27e69b7c60c0c06438c560817187a5", "2027-01-02T07:04:48Z", "virtio-blk (1af4:1042)", "VIRTIO_BLK_TEST.ELF (68,160 B, sha256 77be9aa5d1a602a96e71062f20adf362d9446feed730ebc870ce1a10fcc809e1", "AIUEOS_O1_VIRTIO_BLK_OK cap=64 fnv0/fnv7 checks=17", "4/4 negative controls exit 87", "7/7 mutants killed", "driver aarch64 E2101 kernel-out-u32", "hardwareDrivers<=15"]; const m1534 = ["kotoba#1534 MERGED b84ace4c1d5b256dadc45b339d9567c2bd26e2db", "2027-01-02T07:04:48Z", "streaming SHA-256 (espsha)", "BOOTX64.EFI (237,568 B, sha256 d82326c24d0cef673fe2514e809ca2a1dd5abb0e57455f837c8665ee2fdfa6e5", "8/8 fail-closed negative controls", "12/12 mutants killed", "E7107/E6015 refusals", "PASS_SOURCE_PIN_AUDIT"]; const m1535 = ["kotoba#1535 MERGED e969b503099878fc17bd31fa392522453333b906", "2027-01-02T07:14:07Z", "resolved E7106 detail 9 in gf25519 / ed25519 / ed25519_verify + 10 callers", "gf25519 23555/16781 B live 9/9", "ed25519_verify 141473/107695 B live 18/18 (ee-scalar mutant caught)", "ed_api_probe 129223/97647 B live 23/23", "kernel-v3 5/5 (5,505,304 B)", "ED_MUTATIONS 11/11 count=1", "ed25519 standalone 19 exports > XO-MAX-DSYMS 16 (E7102 detail 0)", "ed25519_region image-tier (E2101 kernel-load-u8-64k)", "usb-update-test-entry pre-existing storage_state separate", "aiueos#406#issuecomment-8301577891", "14 files +468/-366", "duplicate #1536 closed as superseded", "52 modules each", "PASS_SOURCE_PIN_AUDIT 1934 unique paths", "check-kernel-objects-reproduce.py 156/7", "check-aiueos-contract-vectors.test.mts 13/13 156/156", "6/10 value_runtime_* image-tier", "aiueos/sha256_llm.kotoba", "qwen35-{vocab-index-build,tokenize,detokenize}.o", "legacy *.o ABI retention [sha256.o, digest-equal.o, cid-v1-admit.o, value-runtime-cas-verify.o]"]; assertNodeRefs([["os-virtio-e1000e", "in-progress", m1533], ["os-uefi-pe32-boot", "open", m1534], ["os-x86-kernel-codegen", "done", m1535], ["os-cts-vts-full", "open", m1535]]); });
test("2027-01-02 amu#2078, kotoba#1538, kotoba#1539, and aiueos#563 sync with zero score inflation", () => { const m2078 = ["amu#2078 MERGED 4ca9a625ac38b53ef312ce60d9d8c11c724257a6", "2027-01-02T07:49:56Z", "kernel-fence-load/store/full", "dmb ld 0xD5033DBF / dmb st 0xD5033EBF / dmb sy 0xD5033FBF", "OP-STR", "RT-STRING-LENGTH-VIA", "AAPCS64 :f64", "15/18 -> 17/18 PASS", "14/14 live .bss", "o1_e1000e_driver honestly fail-closed E2101 kernel-out-u32"]; const m1539 = ["kotoba#1539 MERGED e12671e9a335ec37ab872a0e1fc585da2e8055b5", "2027-01-02T08:33:49Z", "AMU_PINNED_OK files=41", "942585354a72cd85511db05146952a97fc59d4e452d187553bc9f374b951bbfd", "exit=85", "checks=907", "no-NIC exit=87", "156/7", "PASS_SOURCE_PIN_AUDIT 1943+26"]; const m1538 = ["kotoba#1538 MERGED b9402a5cbd9246418da2df1cabc42c15eb22eb48", "2027-01-02T07:50:51Z", "AIUEOS_UPDATE_REFUSED_no_key", "AIUEOS_ALLOW_TEST_UPDATE_KEY=1", "BOOTX64.EFI untouched", "AIUEOS_UEFI_UPDATE_KEY_QEMU_OK", "AIUEOS_UEFI_ROLLBACK_QEMU_OK"]; const m563 = ["aiueos#563 MERGED 7916546869829a4c18d692363029e3ed6454d2a7", "2027-01-02T08:16:28Z", "WIDENED_DEFAULT_SSH_HOST=gad@gad", "resolveK11RemoteNodeBin", "~/.local/bin/node v22.23.3", "169/169 tests", "K4 8/0/0", "K5-K9 33/0/5", "K11 8/4/0", "2/0/58", "targetSdk 37", "1797949180 missing on gad@gad", "awai-fs macOS ARM64 only"]; assertNodeRefs([["os-x86-kernel-codegen", "done", [...m2078, ...m1539]], ["os-aarch64-smp-kernel", "done", ["26/30 bp", "os-aarch64-baremetal-boot", "15/18 -> 17/18 PASS"]], ["os-cfree-pmm-vmm", "open", ["amu#2078 4ca9a625ac38", "kotoba#1539 e12671e9a335", "o1_pmm_vmm_live", "31,777 B"]], ["os-virtio-e1000e", "in-progress", ["o1_e1000e_driver.kotoba:51:12 E2101 kernel-out-u32", "hardwareDrivers<=15"]], ["os-uefi-pe32-boot", "open", [...m1538, "kotoba#1539 MERGED e12671e9a335ec37ab872a0e1fc585da2e8055b5"]], ["os-cts-vts-full", "open", [...m563, "kotoba#1539 MERGED e12671e9a335ec37ab872a0e1fc585da2e8055b5"]], ["amu-s4-opt-regalloc-release-cli-qual", "in-progress", ["amu#2078 MERGED 4ca9a625ac38b53ef312ce60d9d8c11c724257a6", "kotoba#1539 MERGED e12671e9a335ec37ab872a0e1fc585da2e8055b5"]]]); });
test("2027-01-02 kotoba#1542 and kotoba#1548 sync with zero score inflation", () => { const m1542 = ["kotoba#1542 MERGED d87e81aa0c53c6fd9e97fcc3d759a555a94523bb", "2027-01-02T08:44:36Z", "liveacpi 1 0 0 6 1", "livegop 1 0 0 1280 800 1280 1", "0xafafafaf00000001 -> dver=1", "261,632 B sha256=0f162d879464cf08bfc4b16219a9da1a39d976f7f8827d7790d8916ff5a70638", "110,872 B sha256=f26c3536deabfd5abfed76a831d42e2d054abedcf685c1d2e5ff508f5a647b9e", "rip=0x000000000010104b", "rax=0x414955454f534f4b", "rdi=0x000000000dfbfa00", "8/8 live neg controls", "4/4 compile-time controls", "16/16 mutants killed", "uniquePaths=1944"]; const m1548 = ["kotoba#1548 MERGED b815e78f9d63671566be345dd8b8801d4b1cfca1", "2027-01-02T09:09:52Z", "4 MiB (4,194,304 B, 1,024 pages)", "require-initrd=1", "pinned amu 4ca9a625ac38", "264,704 B sha256=e956d82daaf4cd40f4e02d67c822033c3c079eed453691d1cd4a78b0ed2d8d29", "INITRD.IMG 4,194,304 B test payload sha256=d6b734cd2581e7fccc799deeca2267ab031370be8355002f02527277935eaf28", "initrd=0xd7dc000/4194304", "13/13 live neg controls", "4/4 compile-time controls", "7/7 Slice 3 mutants killed live", "uniquePaths=1945", "stays honestly open pending real ~2.1 MiB KERNEL.ELF segment loading/boot"]; assertNodeRefs([["os-uefi-pe32-boot", "open", [...m1542, ...m1548]]]); });
test("2027-01-02 kotoba#1540, #1541, #1543, #1544, #1545, and #1546 sync with zero score inflation", () => { const m1540 = ["kotoba#1540 MERGED 7556dba0ac6870c2388041c7607ff7be489e7e76", "2027-01-02T08:44:35Z", "o1_virtio_blk_op", "checks=38", "61b59f28b6db439d161a1fbf95319a9cfbb2f26212ead6742c276597b14f9c11", "6/6 fail-closed negatives rc=87", "15/16 live mutants killed", "skip-flush-feature-check survived honestly"]; const m1541 = ["kotoba#1541 MERGED 3bc952665510bb9c7c6be9aa30cd060a212039b7", "2027-01-02T08:44:36Z", "o1_native_dma", "o1_nvme_admit", "o1_ethernet_admit", "o1_xhci_admit", "715/715 live differential parity", "8/8 mutants killed", "2/2 node tests"]; const m1546 = ["kotoba#1546 MERGED b1e77001ab7a31c4a4e77fc182c2a7c38554a853", "2027-01-02T08:54:07Z", "virtio-net (1af4:1041)", "52:54:00:12:34:56", "52:55:0a:00:02:02", "checks=18", "7/7 negatives rc=87", "8/8 mutants killed", "1947 uniquePaths", "os-virtio-e1000e stays in-progress"]; const m1543 = ["kotoba#1543 MERGED a08408ecc4f1149e6ca0f93fff9f99733c559270", "2027-01-02T08:49:42Z", "ed25519_region", "164,852 B", "125,098 B", "storage_state", "remote_cmd", "ed25519_api", "132,638 B", "100,331 B", "LIVE_RING3_SUMMARY pass=63 fail=0", "6/6 mutants caught", "11/11 ED_MUTATIONS anchors", "aiueos.ed25519 (19 exports"]; const m1544 = ["kotoba#1544 MERGED e67d58738fa6f4013fcab507fba467ae0d4dbcad", "2027-01-02T09:26:57Z", "block_io.kotoba", "spage+3328..3583", "live-bio-ok", "BOOTX64.EFI 308,224 B", "KOTOBA-1129 clean", "13/13 live negatives", "4/4 compile refusals", "8/8 combined mutants killed", "1954 uniquePaths", "os-uefi-pe32-boot stays open"]; const m1545 = ["kotoba#1545 MERGED 4df20f7c6d2fd8af98b1f2279160eaa63e92c857", "2027-01-02T08:57:04Z", "o1_device_poll_scheduler.kotoba", "21,632 B", "15,616 B", "DIFF_PARITY_OK checks=1055 fails=0", "smp-selftest-magic", "8/8 mutants killed"]; assertNodeRefs([["os-virtio-e1000e", "in-progress", [...m1540, ...m1541, ...m1546]], ["os-uefi-pe32-boot", "open", m1544], ["os-x86-kernel-codegen", "done", [...m1543, ...m1545]], ["os-cts-vts-full", "open", m1543]]); });
test("2027-01-02 amu#2079 and kotoba#1549 sync with zero score inflation", () => assertNodeRefs([["amu-s4-opt-regalloc-release-cli-qual", "in-progress", ["amu#2079 MERGED 679d7eff20ad93707d83b6bb81e05c33f4a5d53b", "2027-01-02T10:28:07Z", "t2-limm-rep", "a64-va-opt (RT-VECTOR-ASSOC 184->208", "OP-RT 160 Sbad[src]=1", "MM-SIR-CAP 720896->753664", "MM-OUT-CAP 11534336->11403264", "MM-SIR-CAP 491520->524288", "edn 27,304->27,296 -8 B bf5330d9->073f1326", "picojpeg 113,728->113,720 -8 B 998d3880->d85837af", "GEO19 CPU p50 1.2569x -> 1.2011x (opt/base 0.9557x, -4.43%)", "wall p50 1.2228x -> 1.1775x", "huff-freq 1.9182x->1.2788x", "shellsort 1.3527x->1.0007x", "bitcount 1.4651x->1.2568x", "5d8a20c5e70b2903b81d1a475bd70ec3483b2b5c0b6df27f919bf21ed5a1f985", "078ae0d2992fd233b31d09576a3086dca1563a5d9749ce0a251bc864fed9c765", "f1479bd66c2cf0a9396929da65927d4c3485c97433db42c3827e255cf01800a3", "aarch64-macos <= 1.00x remains unmet"]], ["os-uefi-pe32-boot", "open", ["kotoba#1549 MERGED 605ded0eab01c277927cd30655596e18a401f06e", "2027-01-02T10:28:11Z", "BOOTX64.EFI 346,624 B sha256=d9d5245ca4f43516c2eb288206a378840ac3991f72d944c28fa2201c9d0fed29", "KERNEL.ELF 2,203,648 B 6-PHDR", "eeafce4caecd83eae66bd01e3aab85fd1268e65fa00551569c59ac4e4a125b9c", "d6b734cd2581e7fccc799deeca2267ab031370be8355002f02527277935eaf28", "RIP=0x10104b", "RAX=0x414955454f534f4b", "bssZero=true", "highBssZero=true", "18/18 live neg controls", "15/15 built-in kneg", "4/4 compile-time", "10/10 mutants killed (M20-M29", "uniquePaths=1956", "EFI_NOT_FOUND (14", "os-uefi-pe32-boot stays open"]]]));
test("2027-01-02 amu#2080 and kotoba#1550 sync with zero score inflation", () => assertNodeRefs([["amu-x86-uefi-pe32-application", "done", ["amu#2080 MERGED e6aa4c7d7845e05dc93901a720fd221113da47de", "2027-01-02T11:13:11Z", "0x00400000 -> 0x05000000", "3484 L", "seed/84-aiueos-boot.kotoba eb-image-base untouched", "3c246488f3ea1bf952d94d8e319a5e2589586d19ca0bbf5f5dd7dbc76ff1d33c", "3f38f8683727c499fcbca5ba0bd257827bdd37d4a6fc60be9eb3dbc7d91d28db", "4c11d0a8a9c6", "OVMF_KERNEL_HANDOFF_OK", "rax=0x414955454f534f4b", "bssZero=true", "highBssZero=true", "14/14 neg", "15/15 kneg"]], ["os-uefi-pe32-boot", "open", ["amu#2080 MERGED e6aa4c7d7845e05dc93901a720fd221113da47de", "kotoba#1550 MERGED 71b3e824ceb15a6c0f4e1cb76111cddf0210a96e", "avb2_ab.kotoba (499 L)", "422,912 B", "6b36303d25c696637bff9918a468ed11c1a30bf151ed20b2f4abf0b9eadf172b", "os-uefi-pe32-boot stays open"]], ["os-avb2-ab-kvm", "in-progress", ["kotoba#1550 MERGED 71b3e824ceb15a6c0f4e1cb76111cddf0210a96e", "2027-01-02T11:48:53Z", "AIUEAB01", "53,248 B", "model_slots/crc32-range", "sha256_stream", "-1450", "KOTOBA-1129", "10/10 live neg controls", "8/8 live mutants killed (M30-M37)", "18/18 neg", "4/4 compile refusals", "aosp_avb2_ab.kotoba", "uniquePaths=1957", "os-avb2-ab-kvm stays in-progress"]]]));
test("2027-01-02 kotoba#1551-#1556 M2 Wave 1+2 sync with zero score inflation", () => assertNodeRefs([["os-vfs-proc-sys-dev", "in-progress", ["kotoba#1551 MERGED 4266929b412327d702ffe8872b030b6862d460f4", "2027-01-02T11:48:53Z", "o1_fat32_fs.kotoba", "40,201 B", "30,445 B", "o1_virtio_blk_driver.o", "142,296 B", "AIUEOS_O1_FAT32_OK", "fsck.vfat -n exit 0", "FAT1==FAT2 across all 567 sectors", "5ec4eb4eeae5f8cc817a497f618d0098ed125c5381b12643ef45efd60c724f1f", "26e81303f0bed3a3c008eb918d9c88416f5fa3cccbacc7a7add5c70c38c60548", "8/8 fail-closed negatives", "8/8 live mutants killed", "os-vfs-proc-sys-dev stays in-progress"]], ["os-virtio-e1000e", "in-progress", ["kotoba#1552 MERGED 80bbbf4c951c6192589cd04b91364ab20b454f9c", "2027-01-02T11:48:53Z", "o1_virtio_gpu_driver.kotoba", "1af4:1050", "KERNEL_VGPU.ELF 92,784 B", "checks=26", "exactMismatches=0", "f8ddcebdc4ef261fb957ed48b51f09151c6a158503e42e4970c9102bee706b9f", "8/8 negatives", "10/10 live mutants killed", "hardwareDrivers<=15", "os-virtio-e1000e stays in-progress"]], ["os-bionic-linker", "open", ["kotoba#1553 MERGED bd9301e2b51cf66283d97cd49ce6faa840145a4b", "2027-01-02T12:03:31Z", "o1_elf_dyn_linker.kotoba", "53,702 B", "39,568 B", "12,304 B", "base 0xC0000000", "checks=29", "16/16 negatives", "8/8 live mutants killed", "os-bionic-linker stays open"]], ["os-init-netstack", "open", ["kotoba#1554 MERGED 0c2eb64d602052b9603b7acad99a574bc23af89b", "2027-01-02T12:03:31Z", "o1_netstack_tcpip.kotoba", "77,088 B", "55,879 B", "o1_virtio_net_raw.kotoba", "restrict=on", "checks=42", "UDP_PROBE=DROP", "18/18 negatives", "10/10 live mutants killed", "os-init-netstack stays open"]], ["os-binder-ashmem", "in-progress", ["kotoba#1555 MERGED 573bbed82750c1a9ff8d963fec64516b0e3add7b", "2027-01-02T12:03:48Z", "o1_binder_grant_engine.kotoba", "119,807 B", "88,982 B", "checks=65 fails=0", "19 negative controls", "8/8 live mutants killed", "7/7 static ratchets", "os-binder-ashmem stays in-progress"]], ["os-zygote-art-apk", "open", ["kotoba#1556 MERGED efe6d1f22ccdc437a90899175661b525d45b2bfd", "2027-01-02T12:03:48Z", "o1_dex_vm_apk.kotoba", "99,073 B", "74,761 B", "APK Sig Block 42", "13/13 DEX checks", "5/5 APK checks", "20/20 negatives", "10/10 live mutants killed", "3/3", "dalvikvm64 absent on gad@gad", "os-zygote-art-apk stays open"]]]));
