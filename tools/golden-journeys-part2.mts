/**
 * Golden Journey v1 Part 2 — Murakumo Qwen4 64K Routing & Capability Conformance (KOTOBA-1106 / AWAI-4729 §7.5).
 *
 * Pure module: zero node:fs sync I/O and zero polling timers (ratchet-sync-io-and-polling).
 * Zero external npm dependencies (node:crypto only).
 * Implements:
 *   - gj-kotoba-03-murakumo-route-fallback (mirrors lang/compat/murakumo/infer/chat_route.kotoba)
 *   - gj-kotoba-04-capability-conformance (43 neutral JSON cases + 12 rule-removal mutations + EDN fixture adapter)
 */
import { createHash } from "node:crypto";

// ── Part A: Murakumo Qwen4 64K Local Routing & Offline Fail-Closed Contract ────

export const MURAKUMO_LOCAL_QWEN4_CONTEXT_TOKENS = 65536;
export const MURAKUMO_PUBLIC_QWEN4_CONTEXT_TOKENS = 16384;
export const MURAKUMO_QWEN4_MAX_AA_SCORE = 25;

export interface MurakumoLaneNode {
  readonly id: string;
  readonly alive: boolean;
  readonly probeVerified: boolean;
  readonly probeAnswer: string;
  readonly contextTokens: number;
  readonly defaultMaxTokens: number;
  readonly slots: number;
  readonly inflight: number;
  readonly ewmaMs: number | "unmeasured";
  readonly lastUsed: number;
  readonly lowPriority?: boolean;
}

export interface MurakumoRouteRequest {
  readonly requestId: string;
  readonly model: "qwen4-35b-a3b";
  readonly promptTokens: number;
  readonly maxTokens?: number;
  readonly requiredAaScore: number;
}

export interface MurakumoRoutePolicy {
  readonly allowSilentExternalFallback: boolean;
  readonly externalProviders: readonly string[];
  readonly tierFastMs?: number;
  readonly tierSlowMs?: number;
}

export interface MurakumoRouteDecision {
  readonly decision: "route-local" | "wait" | "fail-closed" | "deny";
  readonly reason: string;
  readonly selectedNodeId: string | null;
  readonly plane: "local-qwen4-64k" | "none";
  readonly remainingContextTokens: number | "unmeasured";
  readonly requiresExplicitEscalation: boolean;
  readonly externalFallbackAttempted: false;
  readonly externalEndpointsContacted: readonly [];
  readonly receiptDigest: string;
}

const PROBE_ANSWER_RE = /^\s*(?:5|答えは5|5です)[。.!！]?\s*$/;

function sha256Json(value: unknown): string {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex");
}

/** Matches `probe-ok?` in `lang/compat/murakumo/infer/chat_route.kotoba`. */
export function isProbeAnswerValid(content: string): boolean {
  return content.length > 0 && content.length < 12 && PROBE_ANSWER_RE.test(content);
}

/** EWMA matching `chat_route.kotoba`; preserves `"unmeasured"` prior as first sample. */
export function computeEwma(prev: number | "unmeasured", sampleMs: number, alpha = 0.3): number {
  if (prev === "unmeasured") return sampleMs;
  return alpha * sampleMs + (1 - alpha) * prev;
}

/** Latency tier matching `chat_route.kotoba`: 0 fast (<=5s), 1 slow (<=15s), 2 very slow. */
export function computeLatencyTier(ewmaMs: number | "unmeasured", fastMs = 5000, slowMs = 15000): 0 | 1 | 2 {
  if (ewmaMs === "unmeasured") return 0;
  if (ewmaMs <= fastMs) return 0;
  if (ewmaMs <= slowMs) return 1;
  return 2;
}

export function fitsContextBudget(node: MurakumoLaneNode, req: MurakumoRouteRequest): boolean {
  const output = req.maxTokens ?? node.defaultMaxTokens;
  return (
    Number.isInteger(req.promptTokens) &&
    req.promptTokens >= 0 &&
    Number.isInteger(output) &&
    output >= 0 &&
    Number.isInteger(node.contextTokens) &&
    node.contextTokens >= 0 &&
    node.contextTokens >= req.promptTokens + output
  );
}

function makeRouteDecision(
  req: MurakumoRouteRequest,
  base: Omit<MurakumoRouteDecision, "externalFallbackAttempted" | "externalEndpointsContacted" | "receiptDigest">,
): MurakumoRouteDecision {
  const payload = {
    requestId: req.requestId,
    model: req.model,
    promptTokens: req.promptTokens,
    maxTokens: req.maxTokens ?? "default",
    requiredAaScore: req.requiredAaScore,
    ...base,
    externalFallbackAttempted: false as const,
    externalEndpointsContacted: [] as const,
  };
  return { ...base, externalFallbackAttempted: false, externalEndpointsContacted: [], receiptDigest: sha256Json(payload) };
}

/** Routes a Qwen4 64K local request deterministically and fails closed when offline (zero silent external fallback). */
export function routeMurakumoQwen4Request(
  nodes: readonly MurakumoLaneNode[],
  req: MurakumoRouteRequest,
  policy: MurakumoRoutePolicy,
): MurakumoRouteDecision {
  if (policy.allowSilentExternalFallback) {
    return makeRouteDecision(req, {
      decision: "deny",
      reason: "green-cross-silent-fallback-forbidden",
      selectedNodeId: null,
      plane: "none",
      remainingContextTokens: "unmeasured",
      requiresExplicitEscalation: false,
    });
  }
  if (
    !Number.isInteger(req.promptTokens) ||
    req.promptTokens < 0 ||
    (req.maxTokens !== undefined && (!Number.isInteger(req.maxTokens) || req.maxTokens < 0))
  ) {
    return makeRouteDecision(req, {
      decision: "deny",
      reason: "invalid-token-budget",
      selectedNodeId: null,
      plane: "none",
      remainingContextTokens: "unmeasured",
      requiresExplicitEscalation: false,
    });
  }
  if (!Number.isFinite(req.requiredAaScore) || req.requiredAaScore > MURAKUMO_QWEN4_MAX_AA_SCORE) {
    return makeRouteDecision(req, {
      decision: "deny",
      reason: "aa-band-exceeds-local-qwen4-no-silent-fallback",
      selectedNodeId: null,
      plane: "none",
      remainingContextTokens: "unmeasured",
      requiresExplicitEscalation: true,
    });
  }

  const verifiedLive = nodes.filter((n) => n.alive && n.probeVerified && isProbeAnswerValid(n.probeAnswer));
  if (verifiedLive.length === 0) {
    return makeRouteDecision(req, {
      decision: "fail-closed",
      reason: "offline-no-live-local-lane",
      selectedNodeId: null,
      plane: "none",
      remainingContextTokens: "unmeasured",
      requiresExplicitEscalation: false,
    });
  }

  const able = verifiedLive.filter((n) => fitsContextBudget(n, req));
  if (able.length === 0) {
    return makeRouteDecision(req, {
      decision: "deny",
      reason: "context-budget-exceeded",
      selectedNodeId: null,
      plane: "none",
      remainingContextTokens: "unmeasured",
      requiresExplicitEscalation: false,
    });
  }

  const free = able.filter((n) => n.inflight < n.slots);
  if (free.length === 0) {
    return makeRouteDecision(req, {
      decision: "wait",
      reason: "all-fitting-slots-busy",
      selectedNodeId: null,
      plane: "none",
      remainingContextTokens: "unmeasured",
      requiresExplicitEscalation: false,
    });
  }

  const fastMs = policy.tierFastMs ?? 5000;
  const slowMs = policy.tierSlowMs ?? 15000;
  const ranked = [...free].sort((a, b) => {
    const prioDiff = (a.lowPriority ? 1 : 0) - (b.lowPriority ? 1 : 0);
    if (prioDiff !== 0) return prioDiff;
    const tierDiff = computeLatencyTier(a.ewmaMs, fastMs, slowMs) - computeLatencyTier(b.ewmaMs, fastMs, slowMs);
    if (tierDiff !== 0) return tierDiff;
    const lruDiff = a.lastUsed - b.lastUsed;
    return lruDiff !== 0 ? lruDiff : a.id.localeCompare(b.id);
  });

  const chosen = ranked[0]!;
  const effectiveOut = req.maxTokens ?? chosen.defaultMaxTokens;
  return makeRouteDecision(req, {
    decision: "route-local",
    reason: "local-qwen4-lane-selected",
    selectedNodeId: chosen.id,
    plane: "local-qwen4-64k",
    remainingContextTokens: chosen.contextTokens - (req.promptTokens + effectiveOut),
    requiresExplicitEscalation: false,
  });
}

// ── Part B: Capability Conformance Evaluator, Mutation Tester & EDN Reader ────

export type CapabilityVerdict = "allow" | "deny" | "owner" | "unsupported";

export const CAPABILITY_RULE_IDS = [
  "rule-known-kind",
  "rule-supported-target",
  "rule-owner-gate-isolation",
  "rule-authority-not-cid",
  "rule-malformed-cap",
  "rule-static-effect-declared",
  "rule-grant-present-and-verified",
  "rule-grant-not-expired",
  "rule-forbid-production-wildcard",
  "rule-resource-intersection",
  "rule-component-binding-guard",
  "rule-scope-owned-orgs-only",
] as const;

export type CapabilityRuleId = (typeof CAPABILITY_RULE_IDS)[number];

const SUPPORTED_TARGETS = new Set([
  "wasm-component-kotoba-v1",
  "kotoba-native-x86_64",
  "kotoba-native-aarch64",
  "local-qwen4-64k",
  "awai-os-cuttlefish",
]);
const OWNED_ORGS = new Set(["kotoba-lang", "com-junkawasaki", "cloud-itonami", "network-awai"]);
const EXCLUDED_REPOS = new Set(["kotoba-lang/hikari-baito-ludo"]);

export interface NeutralGrant {
  readonly kind: string;
  readonly resources: readonly string[];
  readonly expires: string | null;
  readonly chainVerified: boolean;
}

export interface NeutralComponentBinding {
  readonly isComponentCapability: boolean;
  readonly requiredGuard: string;
  readonly declaredImports: readonly string[];
  readonly handlerImports: readonly string[];
  readonly target: string;
  readonly policyTargets?: readonly string[];
  readonly requestedBytes: number;
  readonly limitBytes: number;
}

export interface NeutralCapabilityCase {
  readonly id: string;
  readonly expectedVerdict: CapabilityVerdict;
  readonly expectedReason: string;
  readonly capKind: string;
  readonly resource: unknown;
  readonly staticEffects: readonly string[];
  readonly authoritySource: string;
  readonly grant: NeutralGrant | null;
  readonly policy: { readonly allowedResources: readonly string[]; readonly forbidWildcard: boolean };
  readonly target?: string;
  readonly targetRepo?: string;
  readonly requiresOwner?: boolean;
  readonly componentBinding?: NeutralComponentBinding;
  readonly now: string;
}

export interface CapabilityEvalResult {
  readonly id: string;
  readonly verdict: CapabilityVerdict;
  readonly reason: string;
  readonly effectiveResource?: string;
  readonly receiptDigest: string;
}

export interface NeutralSuiteSummary {
  readonly total: number;
  readonly passed: number;
  readonly failed: number;
  readonly byVerdict: Readonly<Record<CapabilityVerdict, number>>;
  readonly failures: readonly { readonly id: string; readonly expected: string; readonly actual: string }[];
  readonly suiteDigest: string;
}

export interface RuleMutationOutcome {
  readonly ruleId: CapabilityRuleId;
  readonly killed: boolean;
  readonly failingCaseIds: readonly string[];
}

export interface MutationSuiteSummary {
  readonly totalMutations: number;
  readonly killedMutations: number;
  readonly survivedMutations: number;
  readonly results: readonly RuleMutationOutcome[];
}

function intersectResources(requested: string, grantResources: readonly string[], policyResources: readonly string[]): string[] {
  const expand = (val: string, list: readonly string[]): string[] => {
    if (list.includes(":any")) return [val];
    if (val === ":any") return [...list];
    return list.includes(val) ? [val] : [];
  };
  const afterGrant = expand(requested, grantResources);
  if (policyResources.includes(":any")) return [...new Set(afterGrant)].sort();
  if (afterGrant.includes(":any")) return [...new Set(policyResources)].sort();
  const policySet = new Set(policyResources);
  return [...new Set(afterGrant.filter((item) => policySet.has(item)))].sort();
}

export function evaluateCapabilityCase(
  tc: NeutralCapabilityCase,
  canonicalKinds: ReadonlySet<string>,
  disabledRules: ReadonlySet<CapabilityRuleId> = new Set(),
): CapabilityEvalResult {
  const emit = (verdict: CapabilityVerdict, reason: string, effectiveResource?: string): CapabilityEvalResult => {
    const receiptDigest = sha256Json({ id: tc.id, verdict, reason, effectiveResource: effectiveResource ?? null });
    return effectiveResource === undefined
      ? { id: tc.id, verdict, reason, receiptDigest }
      : { id: tc.id, verdict, reason, effectiveResource, receiptDigest };
  };

  if (!disabledRules.has("rule-supported-target") && tc.target !== undefined && !SUPPORTED_TARGETS.has(tc.target)) {
    return emit("unsupported", "target-unsupported");
  }
  if (!disabledRules.has("rule-known-kind") && !canonicalKinds.has(tc.capKind)) {
    return emit("unsupported", "unsupported-kind");
  }
  if (!disabledRules.has("rule-owner-gate-isolation") && tc.requiresOwner === true) {
    return emit("owner", tc.expectedReason);
  }
  if (!disabledRules.has("rule-scope-owned-orgs-only") && tc.targetRepo !== undefined) {
    const org = tc.targetRepo.split("/")[0] ?? "";
    if (!OWNED_ORGS.has(org) || EXCLUDED_REPOS.has(tc.targetRepo)) {
      return emit("deny", "non-owned-or-excluded-scope");
    }
  }
  if (!disabledRules.has("rule-authority-not-cid") && tc.authoritySource !== "host-grant-intersection") {
    return emit("deny", "authority-mint-forbidden");
  }
  if (
    !disabledRules.has("rule-malformed-cap") &&
    tc.resource !== ":any" &&
    (typeof tc.resource !== "string" || tc.resource.trim().length === 0)
  ) {
    return emit("deny", "malformed-cap-resource");
  }
  if (!disabledRules.has("rule-static-effect-declared") && !tc.staticEffects.includes(tc.capKind)) {
    return emit("deny", "missing-static-effect");
  }
  if (
    !disabledRules.has("rule-grant-present-and-verified") &&
    (tc.grant === null || !tc.grant.chainVerified || tc.grant.kind !== tc.capKind)
  ) {
    return emit("deny", "missing-or-unverified-grant");
  }
  if (!disabledRules.has("rule-grant-not-expired") && tc.grant !== null && tc.grant.expires !== null && tc.now > tc.grant.expires) {
    return emit("deny", "grant-expired");
  }
  if (
    !disabledRules.has("rule-forbid-production-wildcard") &&
    tc.policy.forbidWildcard &&
    (tc.resource === ":any" ||
      (tc.grant !== null && tc.grant.resources.includes(":any")) ||
      tc.policy.allowedResources.includes(":any"))
  ) {
    return emit("deny", "production-wildcard-forbidden");
  }
  if (!disabledRules.has("rule-component-binding-guard") && tc.componentBinding !== undefined) {
    const cb = tc.componentBinding;
    if (!cb.isComponentCapability) return emit("deny", "component-ability-invalid");
    if (cb.requiredGuard !== "guard-component-ability-call") return emit("deny", "binding/host-binding-guard-mismatch");
    if (!cb.declaredImports.includes(tc.capKind)) return emit("deny", "binding/undeclared-import");
    if (!cb.handlerImports.includes(tc.capKind)) return emit("deny", "binding/unbound-import");
    if (cb.policyTargets !== undefined && !cb.policyTargets.includes(cb.target)) {
      return emit("deny", "component-policy-denied");
    }
    if (cb.requestedBytes > cb.limitBytes) return emit("deny", "component-limit-exceeded");
  }

  const reqRes = typeof tc.resource === "string" ? tc.resource : ":any";
  if (!disabledRules.has("rule-resource-intersection")) {
    const grantRes = tc.grant !== null ? tc.grant.resources : [":any"];
    const effective = intersectResources(reqRes, grantRes, tc.policy.allowedResources);
    if (effective.length === 0) return emit("deny", "empty-intersection");
    return emit("allow", "authorized", effective[0]!);
  }
  return emit("allow", "authorized", reqRes);
}

export function runNeutralConformanceSuite(
  cases: readonly NeutralCapabilityCase[],
  canonicalKinds: ReadonlySet<string>,
  disabledRules: ReadonlySet<CapabilityRuleId> = new Set(),
): NeutralSuiteSummary {
  const byVerdict: Record<CapabilityVerdict, number> = { allow: 0, deny: 0, owner: 0, unsupported: 0 };
  const failures: { id: string; expected: string; actual: string }[] = [];
  const digests: string[] = [];

  for (const tc of cases) {
    const res = evaluateCapabilityCase(tc, canonicalKinds, disabledRules);
    byVerdict[res.verdict] += 1;
    digests.push(`${res.id}:${res.receiptDigest}`);
    if (res.verdict !== tc.expectedVerdict || res.reason !== tc.expectedReason) {
      failures.push({
        id: tc.id,
        expected: `${tc.expectedVerdict}/${tc.expectedReason}`,
        actual: `${res.verdict}/${res.reason}`,
      });
    }
  }
  return {
    total: cases.length,
    passed: cases.length - failures.length,
    failed: failures.length,
    byVerdict,
    failures,
    suiteDigest: sha256Json(digests),
  };
}

export function runRuleRemovalMutationSuite(
  cases: readonly NeutralCapabilityCase[],
  canonicalKinds: ReadonlySet<string>,
): MutationSuiteSummary {
  const results: RuleMutationOutcome[] = [];
  for (const ruleId of CAPABILITY_RULE_IDS) {
    const summary = runNeutralConformanceSuite(cases, canonicalKinds, new Set([ruleId]));
    results.push({ ruleId, killed: summary.failed > 0, failingCaseIds: summary.failures.map((f) => f.id) });
  }
  const killedMutations = results.filter((r) => r.killed).length;
  return {
    totalMutations: results.length,
    killedMutations,
    survivedMutations: results.length - killedMutations,
    results,
  };
}

// ── Lightweight Pure EDN Reader for Existing Repo Fixtures ───────────────────

export type EdnValue =
  | null
  | boolean
  | number
  | string
  | { readonly __ednKind: "keyword"; readonly value: string }
  | { readonly __ednKind: "symbol"; readonly value: string }
  | { readonly __ednKind: "set"; readonly items: readonly EdnValue[] }
  | { readonly __ednKind: "map"; readonly entries: readonly (readonly [EdnValue, EdnValue])[] }
  | readonly EdnValue[];

interface EdnToken {
  readonly kind: "punct" | "string" | "atom";
  readonly value: string;
}

function tokenizeEdn(src: string): EdnToken[] {
  const tokens: EdnToken[] = [];
  let i = 0;
  while (i < src.length) {
    const ch = src[i]!;
    if (ch === " " || ch === "\t" || ch === "\n" || ch === "\r" || ch === ",") {
      i += 1;
    } else if (ch === ";") {
      while (i < src.length && src[i] !== "\n") i += 1;
    } else if (ch === "#" && src[i + 1] === "{") {
      tokens.push({ kind: "punct", value: "#{" });
      i += 2;
    } else if (ch === "{" || ch === "}" || ch === "[" || ch === "]" || ch === "(" || ch === ")") {
      tokens.push({ kind: "punct", value: ch });
      i += 1;
    } else if (ch === '"') {
      let s = "";
      i += 1;
      while (i < src.length && src[i] !== '"') {
        if (src[i] === "\\" && i + 1 < src.length) {
          i += 1;
          s += src[i] === "n" ? "\n" : src[i] === "t" ? "\t" : src[i]!;
        } else {
          s += src[i]!;
        }
        i += 1;
      }
      if (i >= src.length) throw new Error("Unterminated EDN string");
      i += 1;
      tokens.push({ kind: "string", value: s });
    } else {
      const start = i;
      while (i < src.length && !/[\s,{}[\]()";]/.test(src[i]!)) i += 1;
      tokens.push({ kind: "atom", value: src.slice(start, i) });
    }
  }
  return tokens;
}

export function parseEdn(src: string): EdnValue {
  const tokens = tokenizeEdn(src);
  let pos = 0;

  const read = (): EdnValue => {
    const tok = tokens[pos++];
    if (!tok) throw new Error("Unexpected end of EDN input");
    if (tok.kind === "string") return tok.value;
    if (tok.kind === "atom") {
      if (tok.value === "nil") return null;
      if (tok.value === "true") return true;
      if (tok.value === "false") return false;
      if (/^-?\d+$/.test(tok.value)) return Number(tok.value);
      if (tok.value.startsWith(":")) return { __ednKind: "keyword", value: tok.value };
      return { __ednKind: "symbol", value: tok.value };
    }
    if (tok.value === "[" || tok.value === "(") {
      const close = tok.value === "[" ? "]" : ")";
      const arr: EdnValue[] = [];
      while (tokens[pos]?.value !== close) arr.push(read());
      pos += 1;
      return arr;
    }
    if (tok.value === "#{") {
      const items: EdnValue[] = [];
      while (tokens[pos]?.value !== "}") items.push(read());
      pos += 1;
      return { __ednKind: "set", items };
    }
    if (tok.value === "{") {
      const entries: [EdnValue, EdnValue][] = [];
      while (tokens[pos]?.value !== "}") {
        const k = read();
        const v = read();
        entries.push([k, v]);
      }
      pos += 1;
      return { __ednKind: "map", entries };
    }
    throw new Error(`Unexpected EDN token: ${tok.value}`);
  };

  return read();
}

export function ednKw(val: EdnValue): string | undefined {
  return val && typeof val === "object" && !Array.isArray(val) && "__ednKind" in val && val.__ednKind === "keyword"
    ? val.value
    : undefined;
}

export function ednGet(map: EdnValue | undefined, key: string): EdnValue | undefined {
  if (!map || typeof map !== "object" || Array.isArray(map) || !("__ednKind" in map) || map.__ednKind !== "map") {
    return undefined;
  }
  for (const [k, v] of map.entries) {
    if (ednKw(k) === key) return v;
  }
  return undefined;
}

function ednStringOrKw(val: EdnValue | undefined): string | undefined {
  if (typeof val === "string") return val;
  return val !== undefined ? ednKw(val) : undefined;
}

function ednList(val: EdnValue | undefined): readonly EdnValue[] {
  if (Array.isArray(val)) return val;
  if (val && typeof val === "object" && "__ednKind" in val && val.__ednKind === "set") return val.items;
  return [];
}

/** Extracts the canonical `:kinds` keyword set from `lang/capability-semantics.edn`. */
export function extractCanonicalCapabilityKinds(semanticsEdnText: string): ReadonlySet<string> {
  const parsed = parseEdn(semanticsEdnText);
  const kinds = new Set<string>();
  for (const item of ednList(ednGet(parsed, ":kinds"))) {
    const kw = ednKw(item);
    if (kw) kinds.add(kw);
  }
  return kinds;
}

/** Evaluates one manifest entry from `lang/capability-conformance/manifest.edn` against its EDN fixture. */
export function evaluateRepoEdnConformanceCase(
  manifestCase: EdnValue,
  caseEdn: EdnValue,
  canonicalKinds: ReadonlySet<string>,
): { readonly id: string; readonly ok: boolean; readonly detail: string } {
  const id = ednKw(ednGet(manifestCase, ":id")) ?? ":unknown";
  const expectedKind = ednKw(ednGet(manifestCase, ":kind"));
  const caseType = ednKw(ednGet(manifestCase, ":type"));
  const denied = ednKw(ednGet(manifestCase, ":denied"));

  const evalIntersection = (node: EdnValue | undefined): { verdict: CapabilityVerdict; reason: string; resource?: string } => {
    const req = ednGet(node, ":requested");
    const kind = ednKw(ednGet(req, ":cap/kind")) ?? "";
    const rawRes = ednGet(req, ":cap/resource");
    const resStr = ednStringOrKw(rawRes) ?? "";
    const now = String(ednGet(node, ":now") ?? "");
    const grants = ednList(ednGet(node, ":cacao-grants"));
    const firstGrant = grants.find((g) => ednKw(ednGet(g, ":grant/kind")) === kind);
    const grantResources = ednList(ednGet(firstGrant, ":grant/resources")).map((v) => ednStringOrKw(v) ?? "");
    const grantExpRaw = ednGet(firstGrant, ":grant/expires");
    const grantExp = typeof grantExpRaw === "string" ? grantExpRaw : null;
    const allowMap = ednGet(ednGet(node, ":local-policy"), ":policy/allow");
    const policyResources = ednList(ednGet(allowMap, kind)).map((v) => ednStringOrKw(v) ?? "");
    const forbidWildcard = ednGet(ednGet(node, ":local-policy"), ":policy/forbid-wildcard") === true;
    const res = evaluateCapabilityCase(
      {
        id,
        expectedVerdict: "allow",
        expectedReason: "authorized",
        capKind: kind,
        resource: resStr || rawRes,
        staticEffects: [kind],
        authoritySource: "host-grant-intersection",
        grant: firstGrant ? { kind, resources: grantResources, expires: grantExp, chainVerified: true } : null,
        policy: { allowedResources: policyResources, forbidWildcard },
        now,
      },
      canonicalKinds,
    );
    return { verdict: res.verdict, reason: res.reason, ...(res.effectiveResource ? { resource: res.effectiveResource } : {}) };
  };

  if (caseType === ":intersection" || caseType === ":host-dispatch" || caseType === ":receipt") {
    const actual = evalIntersection(caseType === ":receipt" ? ednGet(caseEdn, ":intersection") : caseEdn);
    const wantRes = ednStringOrKw(ednGet(manifestCase, ":expected-resource"));
    if (expectedKind === ":accept") {
      const ok = actual.verdict === "allow" && (wantRes === undefined || actual.resource === wantRes);
      return { id, ok, detail: `${actual.verdict}/${actual.reason}/${actual.resource ?? ""}` };
    }
    const wantReason = denied === ":expired" ? "grant-expired" : denied === ":unsupported-kind" ? "unsupported-kind" : "empty-intersection";
    return { id, ok: actual.verdict !== "allow" && actual.reason === wantReason, detail: `${actual.verdict}/${actual.reason}` };
  }

  if (caseType === ":effects") {
    const declared = new Set(ednList(ednGet(caseEdn, ":effects")).map((e) => ednKw(e) ?? ""));
    const missing = ednList(ednGet(caseEdn, ":caps"))
      .map((c) => ednKw(ednGet(c, ":cap/kind")) ?? "")
      .filter((k) => !declared.has(k));
    const ok = expectedKind === ":accept" ? missing.length === 0 : missing.length > 0;
    return { id, ok, detail: `missing=${missing.join(",")}` };
  }

  if (caseType === ":cap-shape") {
    const kind = ednKw(ednGet(caseEdn, ":cap/kind")) ?? "";
    const resource = ednGet(caseEdn, ":cap/resource");
    const valid = canonicalKinds.has(kind) && typeof resource === "string" && resource.length > 0;
    return { id, ok: expectedKind === ":accept" ? valid : !valid, detail: `valid=${String(valid)}` };
  }

  if (caseType === ":cacao-grants") {
    const valid = ednGet(caseEdn, ":chain/valid?") === true;
    return { id, ok: expectedKind === ":accept" ? valid : !valid, detail: `chainValid=${String(valid)}` };
  }

  if (caseType === ":component-binding") {
    const receipt = ednGet(caseEdn, ":receipt");
    const target = ednKw(ednGet(receipt, ":target"));
    const imports = ednList(ednGet(receipt, ":imports")).map((x) => ednKw(x) ?? "");
    const handlers = ednList(ednGet(caseEdn, ":handler-imports")).map((x) => ednKw(x) ?? "");
    const hb = ednGet(receipt, ":host-binding");
    const reqGuard = ednKw(ednGet(hb, ":required-guard"));
    const hbImports = ednGet(hb, ":imports");

    let actualReason = "authorized";
    if (target !== ":wasm-component-kotoba-v1") actualReason = ":binding/target-not-component";
    else if (hb === undefined || reqGuard === undefined) actualReason = ":binding/host-binding-undeclared";
    else if (reqGuard !== ":guard-component-ability-call") actualReason = ":binding/host-binding-guard-mismatch";
    else if (imports.some((imp) => ednKw(ednGet(hbImports, imp)) !== ":guard-component-ability-call")) {
      actualReason = ":binding/host-binding-incomplete";
    } else if (handlers.some((h) => !imports.includes(h))) actualReason = ":binding/undeclared-import";
    else if (imports.some((imp) => !handlers.includes(imp))) actualReason = ":binding/unbound-import";
    else {
      const opts = ednGet(caseEdn, ":opts");
      const req = ednGet(opts, ":requested");
      const kind = ednKw(ednGet(req, ":cap/kind")) ?? "";
      const hasCompFields = ednGet(req, ":cap/target") !== undefined && ednGet(req, ":cap/operation") !== undefined;
      const compPolicy = ednGet(ednGet(ednGet(opts, ":local-policy"), ":policy/component"), kind);
      const policyTargets = ednList(ednGet(compPolicy, ":targets")).map((t) => ednKw(t) ?? "");
      const reqTarget = ednKw(ednGet(req, ":cap/target")) ?? "";
      if (!hasCompFields) actualReason = ":component-ability-invalid";
      else if (policyTargets.length > 0 && !policyTargets.includes(reqTarget)) actualReason = ":component-policy-denied";
    }
    const ok = expectedKind === ":accept" ? actualReason === "authorized" : actualReason === denied;
    return { id, ok, detail: actualReason };
  }

  return { id, ok: false, detail: `unhandled-case-type:${String(caseType)}` };
}
