/**
 * OaC / SIR Golden Journey v1 — Headless Deterministic E2E Suite (KOTOBA-1103 / AWAI-4729).
 *
 * Implements 2 headless Golden Journeys matching network-awai-apex
 * docs/agent-delivery-research-20261227.ja.md §7.5:
 *   1. gj-kotoba-01-oac-conformance: .kotoba parse -> L0/L1 conformance -> DAG-CBOR CID determinism
 *   2. gj-kotoba-02-compile-sir-kexe: .kotoba -> typed SIR bundle -> OSDK .mts emit -> 2-phase Store smoke
 *      (decoupled AWAI-60 track, KOTOBA-262 zero unapproved deps, zero external network)
 */
import assert from "node:assert/strict";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

import { lintKotoba } from "./kotoba-fmt-lint.mts";
import { generateSonzaiArtifacts, runCodegenCli } from "./sonzai-codegen.mts";
import {
  SonzaiStore,
  SonzaiValidationError,
  cidv1DagCbor,
  encodeDagCbor,
  isValidCidV1,
  parseOntologyModule,
  scanPureFormSyntax,
  sformNodeToJs,
  validateCidSlot,
  validateSonzaiValue,
  type IpldValue,
  type ParsedOntologyModule,
  type SFormNode,
} from "./sonzai-sdk.mts";

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = join(here, "..");
const GJ_FIXTURE_REL = "tools/fixtures/gj-oac-sir-fixture.kotoba";

interface SirDeclaration {
  readonly head: string;
  readonly id: string;
  readonly clauseKeys: readonly string[];
  readonly effectRow: readonly string[];
  readonly capabilities: readonly string[];
}

interface SirBundle {
  readonly schema: "kotoba.sir.oac-bundle.v1";
  readonly moduleName: string;
  readonly sourceModuleCid: string;
  readonly declarationCount: number;
  readonly declarations: readonly SirDeclaration[];
}

function sortedStringList(node: SFormNode | undefined): string[] {
  if (!node) return [];
  const js = sformNodeToJs(node);
  return Array.isArray(js) ? [...new Set(js.map(String))].sort() : [];
}

function lowerModuleToSir(mod: ParsedOntologyModule): { readonly sir: SirBundle; readonly sirBytes: Uint8Array; readonly sirCid: string } {
  const declarations: SirDeclaration[] = [...mod.declarations]
    .map((d) => ({
      head: d.head,
      id: d.id,
      clauseKeys: Object.keys(d.clauses).sort(),
      effectRow: sortedStringList(d.clauses["effect-row"]),
      capabilities: sortedStringList(d.clauses["capabilities"]),
    }))
    .sort((a, b) => (a.head === b.head ? a.id.localeCompare(b.id) : a.head.localeCompare(b.head)));

  const sir: SirBundle = {
    schema: "kotoba.sir.oac-bundle.v1",
    moduleName: mod.moduleName,
    sourceModuleCid: mod.ontologyCid,
    declarationCount: declarations.length,
    declarations,
  };
  const ipld: IpldValue = {
    schema: sir.schema,
    moduleName: sir.moduleName,
    sourceModuleCid: sir.sourceModuleCid,
    declarationCount: BigInt(sir.declarationCount),
    declarations: sir.declarations.map((d) => ({
      head: d.head,
      id: d.id,
      clauseKeys: [...d.clauseKeys],
      effectRow: [...d.effectRow],
      capabilities: [...d.capabilities],
    })),
  };
  const sirBytes = encodeDagCbor(ipld);
  return { sir, sirBytes, sirCid: cidv1DagCbor(sirBytes) };
}

/** Strict L1 contract validator layered over parsed OaC modules for fail-closed negative controls. */
function assertL1Contracts(mod: ParsedOntologyModule): void {
  for (const action of mod.actions.values()) {
    const auth = action.clauses["authority-source"] ? String(sformNodeToJs(action.clauses["authority-source"])) : "";
    const effects = sortedStringList(action.clauses["effect-row"]);
    const caps = sortedStringList(action.clauses["capabilities"]);
    if (auth !== ":host-grant-intersection" && auth !== ":pure-no-authority") {
      throw new Error(`oac/authority-mint-from-cid: action ${action.id} declares invalid :authority-source ${auth}`);
    }
    if (effects.length > 0 && auth !== ":host-grant-intersection") {
      throw new Error(`oac/authority-mint-from-cid: effectful action ${action.id} requires :host-grant-intersection`);
    }
    if (effects.length > 0 && caps.length === 0) {
      throw new Error(`oac/action-missing-capability: action ${action.id} declares effects without capabilities`);
    }
  }
  for (const inst of mod.instances) {
    const defCid = inst.clauses["definition-cid"];
    if (defCid && defCid.kind === "list" && defCid.items.length === 3) {
      const kind = String(sformNodeToJs(defCid.items[1]!)).replace(/^:/, "");
      const value = String(sformNodeToJs(defCid.items[2]!));
      validateCidSlot(":cid/definition-v2", { cidKind: `:cid/${kind.replace(/^cid\//, "")}`, cid: value });
    }
  }
}

function readClosureTable(): readonly { readonly path: string; readonly bytes: number; readonly cid: string }[] {
  const md = readFileSync(join(repoRoot, "docs/lang/ontology-as-code.md"), "utf8");
  const start = md.indexOf("Verified Ontology DAG-CBOR Closure:");
  assert.ok(start >= 0, "Verified Ontology DAG-CBOR Closure heading missing");
  const rows: { path: string; bytes: number; cid: string }[] = [];
  for (const line of md.slice(start).split("\n").slice(1)) {
    if (rows.length > 0 && !line.startsWith("|")) break;
    const m = /^\| `([^`]+)` \| `[^`]+` \| (\d+) \| `(b[a-z2-7]+)` \|$/.exec(line);
    if (m) rows.push({ path: m[1]!, bytes: Number(m[2]), cid: m[3]! });
  }
  return rows;
}

describe("gj-kotoba-01-oac-conformance", () => {
  it("parses canonical and positive .kotoba modules cleanly with deterministic comment-invariant DAG-CBOR CIDs", () => {
    const positives = [
      GJ_FIXTURE_REL,
      "lang/ontology-as-code.kotoba",
      "lang/sonzai.kotoba",
      "lang/stack-maturity-ontology.kotoba",
      "lang/ontology-as-code-conformance/positive/minimal_ontology_module.kotoba",
      "lang/ontology-as-code-conformance/positive/action_validate_and_execute.kotoba",
      "lang/ontology-as-code-conformance/positive/program_version_and_review.kotoba",
      "lang/ontology-as-code-conformance/positive/safety_and_product_claims.kotoba",
      "lang/ontology-as-code-conformance/positive/schema_optimization_extensions.kotoba",
      "lang/ontology-as-code-conformance/positive/spec_document_and_adr.kotoba",
    ];
    for (const rel of positives) {
      const src = readFileSync(join(repoRoot, rel), "utf8");
      scanPureFormSyntax(src);
      const lint = lintKotoba(src, { file: rel });
      assert.equal(lint.errorCount, 0, `${rel} had lint errors: ${JSON.stringify(lint.diagnostics)}`);
      const run1 = parseOntologyModule(src, rel);
      const run2 = parseOntologyModule(`; deterministic repeat-run comment\n${src}\n; trailing\n`, rel);
      assert.equal(isValidCidV1(run1.ontologyCid), true);
      assert.equal(run1.ontologyCid, run2.ontologyCid, `CID must be invariant to comments in ${rel}`);
      assert.deepEqual(run1.cborBytes, run2.cborBytes);
      assertL1Contracts(run1);
    }

    const closure = readClosureTable();
    assert.ok(closure.length >= 1, "closure table must be non-empty");
    for (const row of closure) {
      const parsed = parseOntologyModule(readFileSync(join(repoRoot, row.path), "utf8"), row.path);
      assert.equal(parsed.ontologyCid, row.cid, `closure CID mismatch for ${row.path}`);
      assert.equal(parsed.cborBytes.length, row.bytes, `closure byte length mismatch for ${row.path}`);
    }
  });

  it("fails closed with exact reason codes on canonical negative OaC fixtures", () => {
    const readNeg = (name: string): string =>
      readFileSync(join(repoRoot, "lang/ontology-as-code-conformance/negative", name), "utf8");

    assert.throws(
      () => parseOntologyModule(readNeg("non_pure_form_syntax.kotoba")),
      (err: unknown) => err instanceof SonzaiValidationError && err.code === "oac/non-pure-form-syntax",
    );
    assert.throws(
      () => parseOntologyModule(readNeg("unknown_declaration_head.kotoba")),
      (err: unknown) => err instanceof SonzaiValidationError && err.code === "oac/unknown-declaration-head",
    );
    assert.throws(
      () => assertL1Contracts(parseOntologyModule(readNeg("authority_mint_from_cid.kotoba"))),
      /oac\/authority-mint-from-cid/,
    );
    assert.throws(
      () => assertL1Contracts(parseOntologyModule(readNeg("action_missing_capability.kotoba"))),
      /oac\/action-missing-capability/,
    );
    assert.throws(
      () => assertL1Contracts(parseOntologyModule(readNeg("cid_kind_conflation.kotoba"))),
      (err: unknown) => err instanceof SonzaiValidationError && err.code === "sonzai/cid-kind-conflation",
    );
  });
});

describe("gj-kotoba-02-compile-sir-kexe", () => {
  it("lowers pure .kotoba modules to deterministic DAG-CBOR SIR and verifies zero-drift OSDK .mts emit", () => {
    const fxSrc = readFileSync(join(repoRoot, GJ_FIXTURE_REL), "utf8");
    const fx1 = parseOntologyModule(fxSrc, GJ_FIXTURE_REL);
    const fx2 = parseOntologyModule(`; SIR invariance comment\n${fxSrc}`, GJ_FIXTURE_REL);
    const sir1 = lowerModuleToSir(fx1);
    const sir2 = lowerModuleToSir(fx2);

    assert.equal(sir1.sir.schema, "kotoba.sir.oac-bundle.v1");
    assert.equal(sir1.sir.declarationCount, 6);
    assert.equal(isValidCidV1(sir1.sirCid), true);
    assert.equal(sir1.sirCid, sir2.sirCid);
    assert.deepEqual(sir1.sirBytes, sir2.sirBytes);

    // Verify repo-committed OSDK artifacts match S-form SSOT with zero drift
    const repoCheck = runCodegenCli(["--check"], repoRoot);
    assert.equal(repoCheck.exitCode, 0);
    assert.equal(repoCheck.driftedPaths.length, 0);

    // Verify KOTOBA-262 & typed-mts-osdk boundaries on emitted .mts output
    const out = generateSonzaiArtifacts(repoRoot);
    const mtsArtifacts = out.artifacts.filter((a) => a.relativePath.endsWith(".mts"));
    assert.ok(mtsArtifacts.length >= 2, "expected emitted .mts OSDK and test artifacts");
    const forbiddenHermes = new RegExp(["herm", "es"].join(""), "i");
    for (const art of mtsArtifacts) {
      assert.equal(art.relativePath.endsWith(".mjs"), false);
      assert.equal(forbiddenHermes.test(art.content), false, `${art.relativePath} must not reference Hermes`);
      assert.equal(/\bglobalThis\b|\bfetch\s*\(|\beval\s*\(/.test(art.content), false, `${art.relativePath} must not use ambient globals`);
    }

    // Verify isolated temp --write / --check round-trip & drift fail-closed
    const tmp = mkdtempSync(join(tmpdir(), "gj-kotoba-02-"));
    try {
      mkdirSync(join(tmp, "lang"), { recursive: true });
      cpSync(join(repoRoot, "lang/sonzai.kotoba"), join(tmp, "lang/sonzai.kotoba"));
      cpSync(join(repoRoot, "lang/stack-maturity-ontology.kotoba"), join(tmp, "lang/stack-maturity-ontology.kotoba"));
      assert.equal(runCodegenCli(["--write", "--root", tmp]).exitCode, 0);
      assert.equal(runCodegenCli(["--check", "--root", tmp]).exitCode, 0);
      const target = join(tmp, mtsArtifacts[0]!.relativePath);
      writeFileSync(target, `${readFileSync(target, "utf8")}\n// drift\n`, "utf8");
      assert.equal(runCodegenCli(["--check", "--root", tmp]).exitCode, 1);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }

    // Verify sealed contract files remain intact (AWAI-60 decoupled track)
    const pipelineEdn = readFileSync(join(repoRoot, "lang/elaboration-pipeline.edn"), "utf8");
    const manifestEdn = readFileSync(join(repoRoot, "lang/typed-mts-osdk-conformance/manifest.edn"), "utf8");
    assert.match(pipelineEdn, /:desugar-contract 2/);
    assert.match(pipelineEdn, /:typed-kir 1/);
    assert.match(manifestEdn, /:positive-parity/);
  });

  it("executes deterministic SonzaiStore derivation and 2-phase VALIDATE_ONLY -> VALIDATE_AND_EXECUTE action smoke", () => {
    const fxSrc = readFileSync(join(repoRoot, GJ_FIXTURE_REL), "utf8");
    const sir = lowerModuleToSir(parseOntologyModule(fxSrc, GJ_FIXTURE_REL));
    validateSonzaiValue(":sonzai/String", sir.sir.schema);
    validateCidSlot(":cid/definition-v2", { cidKind: ":cid/definition-v2", cid: sir.sirCid });

    const store = new SonzaiStore();
    store.registerObjectType({
      apiName: ":gj/SirArtifact",
      displayName: "SirArtifact",
      pluralDisplayName: "SirArtifacts",
      primaryKey: "id",
      titleProperty: "sirSchema",
      fields: {
        id: ":sonzai/String",
        sirSchema: ":sonzai/String",
        sourceModuleCid: ":cid/ontology",
      },
      closed: true,
    });
    store.registerObjectType({
      apiName: ":kotoba/Review",
      displayName: "Review",
      pluralDisplayName: "Reviews",
      primaryKey: "id",
      titleProperty: "status",
      fields: {
        id: ":sonzai/String",
        artifactCid: ":sonzai/String",
        status: ":sonzai/String",
      },
      closed: true,
    });
    store.registerFunction<{ readonly artifactId: string }, string>({
      apiName: ":gj/summarize-sir",
      effectRow: [],
      authoritySource: "pure-no-authority",
      inputSchema: { kind: ":sonzai/Record", fields: { artifactId: ":sonzai/String" }, closed: true },
      outputSchema: ":sonzai/String",
      impl: (input, view) => {
        const rec = view.getObjectMap(":gj/SirArtifact").get(input.artifactId);
        return `${String(rec?.value.sirSchema)}:${input.artifactId}`;
      },
    });
    store.registerActionType<{ readonly id: string; readonly artifactCid: string }>({
      apiName: ":gj/record-sir-receipt",
      displayName: "RecordSirReceipt",
      modes: ["VALIDATE_ONLY", "VALIDATE_AND_EXECUTE"],
      authoritySource: "host-grant-intersection",
      receiptRequired: true,
      effectRow: [":graph/assert", ":ledger/append"],
      capabilities: [":host/graph-assert", ":host/ledger-append"],
      paramSchema: { kind: ":sonzai/Record", fields: { id: ":sonzai/String", artifactCid: ":sonzai/String" }, closed: true },
      execute: (params, ctx) => {
        ctx.store.admitObject(":kotoba/Review", { id: params.id, artifactCid: params.artifactCid, status: "verified" });
      },
    });

    store.admitObject(":gj/SirArtifact", {
      id: "sir-001",
      sirSchema: sir.sir.schema,
      sourceModuleCid: { cidKind: ":cid/ontology", cid: sir.sir.sourceModuleCid },
    });

    // Pure function derivation determinism
    const drv1 = store.compute<{ readonly artifactId: string }, string>(":gj/summarize-sir", { artifactId: "sir-001" });
    const drv2 = store.compute<{ readonly artifactId: string }, string>(":gj/summarize-sir", { artifactId: "sir-001" });
    assert.equal(drv1.derivationCid, drv2.derivationCid);
    assert.equal(drv1.output, "kotoba.sir.oac-bundle.v1:sir-001");

    // Missing capability fails closed in VALIDATE_ONLY and VALIDATE_AND_EXECUTE
    const deniedVal = store.validateAction(
      ":gj/record-sir-receipt",
      { id: "rev-denied", artifactCid: sir.sirCid },
      { actor: "agent", grantSource: "host-grant-intersection", grantedCapabilities: [":host/graph-assert"] },
    );
    assert.equal(deniedVal.ok, false);
    assert.equal(deniedVal.errorCode, "sonzai/missing-capability");

    // CID possession cannot mint authority (Data != Authority)
    const cidAuthVal = store.validateAction(
      ":gj/record-sir-receipt",
      { id: "rev-cid", artifactCid: sir.sirCid },
      { actor: "agent", grantSource: "cid-possession", grantedCapabilities: [":host/graph-assert", ":host/ledger-append"] },
    );
    assert.equal(cidAuthVal.ok, false);
    assert.equal(cidAuthVal.errorCode, "sonzai/authority-mint-from-cid");

    // 2-phase VALIDATE_ONLY -> VALIDATE_AND_EXECUTE
    const grant = {
      actor: "agent",
      grantSource: "host-grant-intersection" as const,
      grantedCapabilities: [":host/graph-assert", ":host/ledger-append"],
    };
    const dryRun = store.validateAction(":gj/record-sir-receipt", { id: "rev-001", artifactCid: sir.sirCid }, grant);
    assert.equal(dryRun.ok, true);
    assert.equal(dryRun.receipt.phase, "VALIDATE_ONLY");
    assert.equal(store.getObjectMap(":kotoba/Review").get("rev-001"), undefined);

    const receipt = store.executeAction(":gj/record-sir-receipt", { id: "rev-001", artifactCid: sir.sirCid }, grant);
    assert.equal(receipt.phase, "VALIDATE_AND_EXECUTE");
    assert.equal(receipt.verdict, "executed");
    assert.equal(receipt.ambientAuthorityMinted, false);
    assert.equal(isValidCidV1(receipt.receiptCid), true);
    assert.equal(store.getObjectMap(":kotoba/Review").get("rev-001")?.value.status, "verified");
  });
});
