import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

import {
  SONZAI_CID_KINDS,
  SonzaiStore,
  SonzaiValidationError,
  cidv1DagCbor,
  encodeDagCbor,
  formToIpld,
  hashJsonValueToCid,
  isValidCidV1,
  parseOntologyModule,
  parsePureSForms,
  scanPureFormSyntax,
  validateCidSlot,
  validateKotoba296Ceiling,
  validateSonzaiValue,
} from "./sonzai-sdk.mts";

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = join(here, "..");

interface ClosureRow {
  readonly path: string;
  readonly module: string;
  readonly bytes: number;
  readonly cid: string;
}

function readClosureTable(): ClosureRow[] {
  const md = readFileSync(join(repoRoot, "docs/lang/ontology-as-code.md"), "utf8");
  const start = md.indexOf("Verified Ontology DAG-CBOR Closure:");
  assert.ok(start >= 0, "closure table heading missing");
  const rows: ClosureRow[] = [];
  for (const line of md.slice(start).split("\n").slice(1)) {
    if (rows.length > 0 && !line.startsWith("|")) break;
    const m = /^\| `([^`]+)` \| `([^`]+)` \| (\d+) \| `(b[a-z2-7]+)` \|$/.exec(line);
    if (m) rows.push({ path: m[1]!, module: m[2]!, bytes: Number(m[3]), cid: m[4]! });
  }
  return rows;
}

function independentCidV1DagCbor(block: Uint8Array): string {
  const digest = createHash("sha256").update(block).digest();
  const bytes = [0x01, 0x71, 0x12, 0x20, ...digest];
  const alphabet = "abcdefghijklmnopqrstuvwxyz234567";
  let out = "b";
  let buffer = 0;
  let bits = 0;
  for (const b of bytes) {
    buffer = (buffer << 8) | b;
    bits += 8;
    while (bits >= 5) {
      out += alphabet[(buffer >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += alphabet[(buffer << (5 - bits)) & 31];
  return out;
}

// Strict DAG-CBOR decoder: minimal-length heads, definite lengths only, map keys
// are text strings in length-first then bytewise order with no duplicates, the
// only tag is 42 (CID), floats are 64-bit and finite, and nothing trails the item.
function assertCanonicalDagCbor(bytes: Uint8Array): void {
  let pos = 0;
  const head = (): { major: number; value: bigint } => {
    assert.ok(pos < bytes.length, "truncated");
    const ib = bytes[pos++]!;
    const major = ib >> 5;
    const info = ib & 31;
    if (info < 24) return { major, value: BigInt(info) };
    const width = info === 24 ? 1 : info === 25 ? 2 : info === 26 ? 4 : info === 27 ? 8 : 0;
    assert.ok(width > 0 || (major === 7 && info === 27), `invalid additional info ${info}`);
    let value = 0n;
    for (let i = 0; i < width; i++) value = (value << 8n) | BigInt(bytes[pos++]!);
    if (major !== 7) {
      const min = width === 1 ? 24n : width === 2 ? 0x100n : width === 4 ? 0x10000n : 0x100000000n;
      assert.ok(value >= min, `non-minimal head at ${pos}`);
    }
    return { major, value };
  };
  const item = (): void => {
    const start = pos;
    const ib = bytes[pos]!;
    if (ib === 0xfb) {
      pos++;
      const f = new DataView(bytes.buffer, bytes.byteOffset + pos, 8).getFloat64(0, false);
      assert.ok(Number.isFinite(f), "non-finite float");
      pos += 8;
      return;
    }
    if (ib === 0xf4 || ib === 0xf5 || ib === 0xf6) {
      pos++;
      return;
    }
    const { major, value } = head();
    const n = Number(value);
    switch (major) {
      case 0:
      case 1:
        return;
      case 2:
      case 3:
        pos += n;
        assert.ok(pos <= bytes.length, "truncated string");
        if (major === 3) new TextDecoder("utf-8", { fatal: true }).decode(bytes.subarray(pos - n, pos));
        return;
      case 4:
        for (let i = 0; i < n; i++) item();
        return;
      case 5: {
        let prev: Uint8Array | null = null;
        for (let i = 0; i < n; i++) {
          const k = head();
          assert.equal(k.major, 3, "map key must be a text string");
          const key = bytes.subarray(pos, pos + Number(k.value));
          pos += Number(k.value);
          if (prev) {
            const order = prev.length !== key.length ? prev.length - key.length : Buffer.compare(prev, key);
            assert.ok(order < 0, "map keys out of DAG-CBOR order or duplicated");
          }
          prev = key;
          item();
        }
        return;
      }
      case 6:
        assert.equal(value, 42n, `unexpected tag ${value}`);
        assert.equal(bytes[pos]! >> 5, 2, "tag 42 must wrap bytes");
        assert.equal(bytes[pos + 1 + ((bytes[pos]! & 31) < 24 ? 0 : 1)], 0x00, "CID needs identity multibase prefix");
        item();
        return;
      default:
        assert.fail(`unexpected major type ${major} at ${start}`);
    }
  };
  item();
  assert.equal(pos, bytes.length, "trailing bytes after the top-level item");
}

describe("Sonzai SDK — L0 Pure S-Form, DAG-CBOR & CIDv1 Determinism", () => {
  it("matches the published DAG-CBOR closure table in docs/lang/ontology-as-code.md", () => {
    // The golden values live once, in the spec's "Verified Ontology DAG-CBOR Closure"
    // table. A second hand-copied golden here drifted when #983 edited the source and
    // the table but not this test (41462 -> 41777); reading the table keeps them as one.
    const rows = readClosureTable();
    assert.deepEqual(
      rows.map((r) => r.path),
      [
        "lang/ontology-as-code.kotoba",
        "lang/ontology-as-code-docs.kotoba",
        "lang/ontology-as-code-examples.kotoba",
        "lang/specs/ontology-as-code.kotoba",
      ],
    );
    for (const row of rows) {
      const parsed = parseOntologyModule(readFileSync(join(repoRoot, row.path), "utf8"), row.path);
      assert.equal(parsed.moduleName, row.module, row.path);
      assert.equal(parsed.cborBytes.length, row.bytes, row.path);
      assert.equal(parsed.ontologyCid, row.cid, row.path);
      // Independent of the encoder under test: a strict decoder checks DAG-CBOR
      // canonical form, and node:crypto recomputes the CIDv1 multihash.
      assertCanonicalDagCbor(parsed.cborBytes);
      assert.equal(independentCidV1DagCbor(parsed.cborBytes), row.cid, row.path);
    }
  });

  it("detects a stale closure-table golden (negative control)", () => {
    const coreSrc = readFileSync(join(repoRoot, "lang/ontology-as-code.kotoba"), "utf8");
    const parsed = parseOntologyModule(coreSrc, "lang/ontology-as-code.kotoba");
    // Pre-#983 golden for the :proposed source; the :accepted source must not match it.
    assert.notEqual(parsed.cborBytes.length, 41462);
    assert.notEqual(parsed.ontologyCid, "bafyreiemkeqic326xq3piqhwvhgvylx5guujy2okcmdkx6cy33crh2yflq");
    const mutated = new Uint8Array(parsed.cborBytes);
    mutated[mutated.length - 1] ^= 0x01;
    assert.notEqual(independentCidV1DagCbor(mutated), parsed.ontologyCid);
  });

  it("keeps :cid/ontology invariant under comments for lang/ontology-as-code.kotoba", () => {
    const coreSrc = readFileSync(join(repoRoot, "lang/ontology-as-code.kotoba"), "utf8");
    const parsed = parseOntologyModule(coreSrc, "lang/ontology-as-code.kotoba");
    assert.equal(parsed.moduleName, "kotoba.ontology.core");

    const withComments = `; leading comment\n\n${coreSrc}\n; trailing comment\n`;
    const reparsed = parseOntologyModule(withComments);
    assert.equal(reparsed.ontologyCid, parsed.ontologyCid);
    assert.equal(reparsed.cborBytes.length, parsed.cborBytes.length);
  });

  it("parses canonical lang/sonzai.kotoba cleanly with comment/whitespace CID invariance", () => {
    const sonzaiSrc = readFileSync(join(repoRoot, "lang/sonzai.kotoba"), "utf8");
    const mod = parseOntologyModule(sonzaiSrc, "lang/sonzai.kotoba");
    assert.equal(mod.moduleName, "kotoba.sonzai.core");
    assert.equal(isValidCidV1(mod.ontologyCid), true);
    assert.equal(mod.datatypes.size, 32); // 12 scalars + 10 disjoint CIDs + 10 compound/effect types
    assert.equal(mod.classes.size, 12);
    assert.equal(mod.invariants.size, 6);
    assert.equal(mod.projections.size, 4);
    assert.ok(mod.projections.has(":sonzai/design-markdown"));
    assert.ok(mod.projections.has(":sonzai/osdk-ts"));
    assert.ok(mod.projections.has(":sonzai/kotoba-types"));
    assert.ok(mod.projections.has(":sonzai/test-suite"));

    const withComments = `; comment ;#\n${sonzaiSrc}\n; eof\n`;
    const mod2 = parseOntologyModule(withComments);
    assert.equal(mod2.ontologyCid, mod.ontologyCid);
  });

  it("rejects non-pure-form syntax and bare nil at L0 fail-closed", () => {
    const badInputs = [
      "(ontology demo (:t #inst \"2026-12-16\"))",
      "(ontology demo (:x 'quoted))",
      "(ontology demo #?(:kotoba 1))",
      "(ontology demo ^:private (class :c))",
      "(ontology demo (:sym .hostCall))",
      "(ontology demo (:m {:a}))",
      "nil",
    ];
    for (const bad of badInputs) {
      assert.throws(
        () => {
          scanPureFormSyntax(bad);
          parsePureSForms(bad);
        },
        (err: unknown) => err instanceof SonzaiValidationError && err.code === "oac/non-pure-form-syntax",
      );
    }

    const forms = parsePureSForms('(ref "bafyreiemkeqic326xq3piqhwvhgvylx5guujy2okcmdkx6cy33crh2yflq")');
    assert.equal(forms.length, 1);
    const ipld = formToIpld(forms[0]!);
    assert.deepEqual(ipld, { "/": "bafyreiemkeqic326xq3piqhwvhgvylx5guujy2okcmdkx6cy33crh2yflq" });
    const linkCid = cidv1DagCbor(encodeDagCbor(ipld));
    assert.equal(isValidCidV1(linkCid), true);
  });
});

describe("Sonzai SDK — S-Expression Type Validation & Disjoint CID Kinds", () => {
  it("validates all 12 scalar types, 10 compound/effect types, and 10 disjoint CID kinds", () => {
    const sampleCid = "bafyreidurzpnqfjdxzxnzeipdebipkmkushheiu7t5mm24sba6xu6b7cwy";
    validateSonzaiValue(":sonzai/Nil", null);
    validateSonzaiValue(":sonzai/Bool", true);
    validateSonzaiValue(":sonzai/I64", 9007199254740993n);
    validateSonzaiValue(":sonzai/F64", 86.54);
    validateSonzaiValue(":sonzai/F32", new Uint8Array([0, 0, 128, 63]));
    validateSonzaiValue(":sonzai/Decimal128", new Uint8Array(16));
    validateSonzaiValue(":sonzai/String", "sonzai");
    validateSonzaiValue(":sonzai/Bytes", new Uint8Array([1, 2, 3]));
    validateSonzaiValue(":sonzai/Keyword", ":kotoba/oac");
    validateSonzaiValue(":sonzai/Symbol", "kotoba.sonzai.core");
    validateSonzaiValue(":sonzai/Iri", "https://kotoba-lang.org/ns/sonzai#ObjectType");
    validateSonzaiValue(":sonzai/Iso8601Date", "2026-12-16");
    validateSonzaiValue(":sonzai/Call", ["+", 1, 2]);
    validateSonzaiValue({ kind: ":sonzai/Vector", elem: ":sonzai/I64" }, [1, 2, 3]);
    validateSonzaiValue({ kind: ":sonzai/FormSet", elem: ":sonzai/Keyword" }, new Set([":a", ":b"]));
    validateSonzaiValue({ kind: ":sonzai/FormMap", key: ":sonzai/String", val: ":sonzai/I64" }, { a: 1, b: 2 });
    validateSonzaiValue(":sonzai/EffectRow", new Set([":sonzai/state-transition"]));
    validateSonzaiValue(":sonzai/CapabilitySet", new Set([":host/sonzai-execute"]));

    for (const kind of SONZAI_CID_KINDS) {
      validateCidSlot(kind, { cidKind: kind, cid: sampleCid });
    }

    assert.throws(
      () => validateCidSlot(":cid/definition-v2", { cidKind: ":cid/source-form", cid: sampleCid }),
      (err: unknown) => err instanceof SonzaiValidationError && err.code === "sonzai/cid-kind-conflation",
    );
    assert.throws(
      () => validateCidSlot(":cid/receipt", { cidKind: ":cid/receipt", cid: "not-a-cid" }),
      (err: unknown) => err instanceof SonzaiValidationError && err.code === "sonzai/cid-kind-conflation",
    );
    assert.throws(
      () => validateSonzaiValue(":sonzai/CapabilitySet", [":ambient/all"]),
      (err: unknown) => err instanceof SonzaiValidationError && err.code === "sonzai/authority-mint-from-cid",
    );
  });

  it("validates Record, Union, Option, Result and rejects violations fail-closed", () => {
    const recSpec = {
      kind: ":sonzai/Record" as const,
      fields: {
        id: ":sonzai/String" as const,
        score: ":sonzai/I64" as const,
        note: { kind: ":sonzai/Option" as const, inner: ":sonzai/String" as const },
      },
      required: ["id", "score"],
      closed: true,
    };
    validateSonzaiValue(recSpec, { id: "kotoba", score: 86, note: null });
    validateSonzaiValue(recSpec, { id: "kotoba", score: 86, note: { some: "verified" } });

    assert.throws(
      () => validateSonzaiValue(recSpec, { id: "kotoba" }),
      (err: unknown) => err instanceof SonzaiValidationError && err.code === "sonzai/missing-required-field",
    );
    assert.throws(
      () => validateSonzaiValue(recSpec, { id: "kotoba", score: 86, extra: 1 }),
      (err: unknown) => err instanceof SonzaiValidationError && err.code === "sonzai/unexpected-record-field",
    );

    const unionSpec = { kind: ":sonzai/Union" as const, members: [":sonzai/I64" as const, ":sonzai/String" as const] };
    validateSonzaiValue(unionSpec, 42);
    validateSonzaiValue(unionSpec, "ok");
    assert.throws(
      () => validateSonzaiValue(unionSpec, false),
      (err: unknown) => err instanceof SonzaiValidationError && err.code === "sonzai/union-mismatch",
    );

    const resSpec = { kind: ":sonzai/Result" as const, ok: ":sonzai/I64" as const, err: ":sonzai/Keyword" as const };
    validateSonzaiValue(resSpec, { ok: 10 });
    validateSonzaiValue(resSpec, { err: ":sonzai/fail" });
    assert.throws(
      () => validateSonzaiValue(resSpec, { ok: 10, err: ":x" }),
      (err: unknown) => err instanceof SonzaiValidationError && err.code === "sonzai/invalid-result",
    );
  });
});

describe("Sonzai SDK — Store, Branch/Scenario Isolation, ObjectSet, Compute & 2-Phase Actions", () => {
  function createFixtureStore(): SonzaiStore {
    const store = new SonzaiStore();
    store.registerObjectType({
      apiName: "RubricDimension",
      displayName: "Rubric Dimension",
      pluralDisplayName: "Rubric Dimensions",
      primaryKey: "dimensionId",
      titleProperty: "displayName",
      fields: {
        dimensionId: ":sonzai/String",
        domain: ":sonzai/String",
        weightBp: ":sonzai/I64",
        score: ":sonzai/I64",
        requiresOwner: ":sonzai/Bool",
      },
    });
    store.registerObjectType({
      apiName: "BenchmarkSubject",
      displayName: "Benchmark Subject",
      pluralDisplayName: "Benchmark Subjects",
      primaryKey: "subjectId",
      titleProperty: "displayName",
      fields: {
        subjectId: ":sonzai/String",
        displayName: ":sonzai/String",
        domain: ":sonzai/String",
        strictHardwareVerified: ":sonzai/Bool",
        hardwareGateScore: ":sonzai/I64",
        hardwareDrivers: ":sonzai/I64",
        physicalP5Verified: ":sonzai/Bool",
      },
      required: ["subjectId", "displayName", "domain", "strictHardwareVerified", "hardwareGateScore", "hardwareDrivers"],
      closed: true,
    });
    store.registerLinkType({
      apiName: "subjectDimensions",
      sourceType: "BenchmarkSubject",
      targetType: "RubricDimension",
      foreignKeyProperty: "domain",
      cardinality: "one-to-many",
    });

    store.admitObject("BenchmarkSubject", {
      subjectId: "aiueos",
      displayName: "AIUEOS",
      domain: "os",
      strictHardwareVerified: false,
      hardwareGateScore: 0,
      hardwareDrivers: 14,
      physicalP5Verified: false,
    });
    store.admitObject("RubricDimension", {
      dimensionId: "kernelMemoryIsolation",
      domain: "os",
      weightBp: 150,
      score: 78,
      requiresOwner: false,
    });
    store.admitObject("RubricDimension", {
      dimensionId: "hardwareDrivers",
      domain: "os",
      weightBp: 125,
      score: 14,
      requiresOwner: false,
    });
    store.admitObject("RubricDimension", {
      dimensionId: "hardwareGateScore",
      domain: "os",
      weightBp: 100,
      score: 0,
      requiresOwner: true,
    });
    store.admitLink("subjectDimensions", "aiueos", "kernelMemoryIsolation");
    store.admitLink("subjectDimensions", "aiueos", "hardwareDrivers");
    store.admitLink("subjectDimensions", "aiueos", "hardwareGateScore");

    store.registerFunction({
      apiName: "computeTocBottleneck",
      effectRow: [],
      authoritySource: "pure-no-authority",
      impl: (_input, view) => {
        const dims = view.objects("RubricDimension").all();
        let topId = "";
        let topGap = -1;
        for (const d of dims) {
          const gap = ((100 - Number(d.score)) * Number(d.weightBp)) / 100;
          if (gap > topGap) {
            topGap = gap;
            topId = String(d.dimensionId);
          }
        }
        return { topDimension: topId, topGapBp: topGap, count: dims.length };
      },
    });

    store.registerActionType({
      apiName: "updateDimensionScore",
      displayName: "Update Dimension Score",
      modes: ["VALIDATE_ONLY", "VALIDATE_AND_EXECUTE"],
      authoritySource: "host-grant-intersection",
      receiptRequired: true,
      effectRow: [":sonzai/state-transition", ":ledger/append"],
      capabilities: [":host/sonzai-execute", ":host/ledger-append"],
      paramSchema: {
        kind: ":sonzai/Record",
        fields: {
          dimensionId: ":sonzai/String",
          newScore: ":sonzai/I64",
          strictHardwareVerified: ":sonzai/Bool",
          hardwareGateScore: ":sonzai/I64",
        },
        required: ["dimensionId", "newScore"],
        closed: false,
      },
      execute: (params, ctx) => {
        const existing = ctx.store
          .objects("RubricDimension")
          .where({ field: "dimensionId", op: "eq", value: params.dimensionId })
          .first();
        if (!existing) {
          throw new SonzaiValidationError("sonzai/dangling-reference", `Missing dimension ${String(params.dimensionId)}`);
        }
        ctx.store.admitObject("RubricDimension", {
          ...existing,
          score: params.newScore,
        });
      },
    });

    return store;
  }

  it("supports ObjectSet filtering, searchAround traversal, sorting, limits, and aggregations", () => {
    const store = createFixtureStore();
    const dims = store
      .objects("BenchmarkSubject")
      .where({ field: "subjectId", op: "eq", value: "aiueos" })
      .searchAround("subjectDimensions")
      .where({ field: "requiresOwner", op: "eq", value: false })
      .orderBy("score", "desc");

    assert.equal(dims.count(), 2);
    assert.equal(dims.first()!["dimensionId"], "kernelMemoryIsolation");
    assert.equal(dims.limit(1).count(), 1);
    assert.equal(dims.aggregate({ op: "sum", field: "score" }), 92);
    assert.equal(dims.aggregate({ op: "min", field: "score" }), 14);
    assert.equal(dims.aggregate({ op: "max", field: "score" }), 78);
    assert.equal(dims.aggregate({ op: "weightedBp", field: "score", weightField: "weightBp" }), 13.45);
    assert.ok(dims.aggregate({ op: "geometricMean", field: "score" }) > 0);
  });

  it("maintains non-destructive immutable branches and scenario diffs without mutating parent", () => {
    const base = createFixtureStore();
    const baseRootBefore = base.dataRootCid;

    const featBranch = base.branch("wave7-sim");
    featBranch.admitObject("RubricDimension", {
      dimensionId: "oracleVerificationCi",
      domain: "os",
      weightBp: 100,
      score: 95,
      requiresOwner: false,
    });
    assert.equal(base.dataRootCid, baseRootBefore);
    assert.equal(base.objects("RubricDimension").count(), 3);
    assert.equal(featBranch.objects("RubricDimension").count(), 4);
    assert.notEqual(featBranch.dataRootCid, baseRootBefore);

    const scenario = base.scenario("what-if-smp");
    scenario.admitObject("RubricDimension", {
      dimensionId: "kernelMemoryIsolation",
      domain: "os",
      weightBp: 150,
      score: 88,
      requiresOwner: false,
    });
    scenario.admitObject("RubricDimension", {
      dimensionId: "schedIpcSyscallAbi",
      domain: "os",
      weightBp: 150,
      score: 80,
      requiresOwner: false,
    });
    const diff = scenario.diffFromBase();
    assert.equal(diff.baseDataRootCid, baseRootBefore);
    assert.notEqual(diff.scenarioDataRootCid, baseRootBefore);
    assert.equal(diff.added.length, 1);
    assert.equal(diff.updated.length, 1);
    assert.equal(diff.removed.length, 0);
    assert.equal(base.dataRootCid, baseRootBefore);
    assert.equal(base.objects("RubricDimension").where({ field: "dimensionId", op: "eq", value: "kernelMemoryIsolation" }).first()!["score"], 78);
  });

  it("executes pure functions into content-addressed Derivations and enforces 2-phase capability-gated Actions", () => {
    const store = createFixtureStore();
    const deriv = store.compute("computeTocBottleneck", { domain: "os" });
    assert.equal(isValidCidV1(deriv.derivationCid), true);
    assert.equal(isValidCidV1(deriv.inputCid), true);
    assert.equal(isValidCidV1(deriv.outputCid), true);
    assert.deepEqual(deriv.output, { topDimension: "hardwareDrivers", topGapBp: 107.5, count: 3 });

    const validGrant = {
      actor: "agent:w1",
      grantSource: "host-grant-intersection" as const,
      grantedCapabilities: [":host/sonzai-execute", ":host/ledger-append"],
    };

    const rootBefore = store.dataRootCid;
    const valRes = store.validateAction("updateDimensionScore", { dimensionId: "kernelMemoryIsolation", newScore: 84 }, validGrant);
    assert.equal(valRes.ok, true);
    assert.equal(valRes.receipt.verdict, "validated");
    assert.equal(valRes.receipt.phase, "VALIDATE_ONLY");
    assert.equal(valRes.receipt.ambientAuthorityMinted, false);
    assert.equal(store.dataRootCid, rootBefore);

    const execReceipt = store.executeAction("updateDimensionScore", { dimensionId: "kernelMemoryIsolation", newScore: 84 }, validGrant);
    assert.equal(execReceipt.verdict, "executed");
    assert.equal(execReceipt.phase, "VALIDATE_AND_EXECUTE");
    assert.equal(execReceipt.ambientAuthorityMinted, false);
    assert.equal(execReceipt.baseDataRootCid, rootBefore);
    assert.notEqual(execReceipt.nextDataRootCid, rootBefore);
    assert.equal(isValidCidV1(execReceipt.receiptCid), true);
    assert.equal(
      store.objects("RubricDimension").where({ field: "dimensionId", op: "eq", value: "kernelMemoryIsolation" }).first()!["score"],
      84,
    );
  });

  it("enforces fail-closed negative controls: KOTOBA-296, missing capability, CID-as-authority, impure fn, bad modes", () => {
    const store = createFixtureStore();

    assert.throws(
      () =>
        store.admitObject("BenchmarkSubject", {
          subjectId: "bad-hw",
          displayName: "Bad",
          domain: "os",
          strictHardwareVerified: false,
          hardwareGateScore: 1,
          hardwareDrivers: 14,
          physicalP5Verified: false,
        }),
      (err: unknown) => err instanceof SonzaiValidationError && err.code === "sonzai/kotoba-296-hardware-conflation",
    );

    assert.throws(
      () => validateKotoba296Ceiling({ strictHardwareVerified: false, hardwareDrivers: 16 }),
      (err: unknown) => err instanceof SonzaiValidationError && err.code === "sonzai/kotoba-296-hardware-conflation",
    );

    assert.throws(
      () =>
        store.registerFunction({
          apiName: "impureFn",
          effectRow: [":io/write"],
          authoritySource: "pure-no-authority",
          impl: () => 1,
        }),
      (err: unknown) => err instanceof SonzaiValidationError && err.code === "sonzai/pure-function-violation",
    );

    assert.throws(
      () =>
        store.registerActionType({
          apiName: "missingValidateOnly",
          displayName: "Bad",
          modes: ["VALIDATE_AND_EXECUTE"],
          authoritySource: "host-grant-intersection",
          receiptRequired: true,
          effectRow: [":sonzai/state-transition"],
          capabilities: [":host/sonzai-execute"],
        }),
      (err: unknown) => err instanceof SonzaiValidationError && err.code === "sonzai/missing-validate-only-mode",
    );

    const cidGrant = {
      actor: "agent:w1",
      grantSource: "cid-possession" as const,
      grantedCapabilities: [":host/sonzai-execute", ":host/ledger-append"],
    };
    const cidVal = store.validateAction("updateDimensionScore", { dimensionId: "kernelMemoryIsolation", newScore: 84 }, cidGrant);
    assert.equal(cidVal.ok, false);
    assert.equal(cidVal.errorCode, "sonzai/authority-mint-from-cid");
    assert.equal(cidVal.receipt.verdict, "denied");

    assert.throws(
      () => store.executeAction("updateDimensionScore", { dimensionId: "kernelMemoryIsolation", newScore: 84 }, cidGrant),
      (err: unknown) =>
        err instanceof SonzaiValidationError &&
        err.code === "sonzai/authority-mint-from-cid" &&
        err.receipt?.verdict === "denied",
    );

    const missingCapGrant = {
      actor: "agent:w1",
      grantSource: "host-grant-intersection" as const,
      grantedCapabilities: [":host/sonzai-execute"],
    };
    assert.throws(
      () => store.executeAction("updateDimensionScore", { dimensionId: "kernelMemoryIsolation", newScore: 84 }, missingCapGrant),
      (err: unknown) => err instanceof SonzaiValidationError && err.code === "sonzai/missing-capability",
    );

    assert.throws(
      () =>
        store.executeAction(
          "updateDimensionScore",
          { dimensionId: "kernelMemoryIsolation", newScore: 84, strictHardwareVerified: false, hardwareGateScore: 5 },
          {
            actor: "agent:w1",
            grantSource: "host-grant-intersection",
            grantedCapabilities: [":host/sonzai-execute", ":host/ledger-append"],
          },
        ),
      (err: unknown) => err instanceof SonzaiValidationError && err.code === "sonzai/kotoba-296-hardware-conflation",
    );

    const deterministicHashA = hashJsonValueToCid({ a: 1, b: [2, 3] });
    const deterministicHashB = hashJsonValueToCid({ b: [2, 3], a: 1 });
    assert.equal(deterministicHashA, deterministicHashB);
  });
});
