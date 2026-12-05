// Compare and compute the Kotoba and Awai specification objects (KOTOBA-1027).
//   node docs/kotoba-awai-spec-osdk/compute.mts IR.json GITHUB_ROOT
// IR.json is `maker -i ontology.mts -o IR.json`. GITHUB_ROOT holds the clones
// as <org>/<repo>. Every probe reads git objects at the revision pinned in
// objects.json, so the result does not depend on what is checked out. A repo or
// revision that is not available gives "unknown", never a count of 0.
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const ir = JSON.parse(readFileSync(process.argv[2], "utf8"));
const githubRoot = process.argv[3];
if (!githubRoot) throw new Error("usage: compute.mts IR.json GITHUB_ROOT");
const objects = JSON.parse(readFileSync(join(here, "objects.json"), "utf8"));

// Properties that compute.mts fills in; objects.json must not carry them.
const computedProps: Record<string, string[]> = {
  Product: ["hermesProfiles", "itonamiProfiles", "tauriFiles", "classId"],
  CodeCheck: ["result", "observed"],
};

// 1. Objects against the ontology IR: exact property sets, known foreign keys.
for (const [type, rows] of Object.entries(objects) as [string, any[]][]) {
  const ot = ir.ontology.objectTypes[type];
  if (!ot) throw new Error(`no ObjectType ${type} in IR`);
  const declared = new Set(Object.keys(ot.objectType.propertyTypes));
  const required = [...declared].filter((p) => !(computedProps[type] ?? []).includes(p));
  const pk = ot.objectType.primaryKeys[0];
  const seen = new Set<string>();
  for (const row of rows) {
    const keys = Object.keys(row);
    const missing = required.filter((k) => !keys.includes(k));
    const unknown = keys.filter((k) => !declared.has(k) || (computedProps[type] ?? []).includes(k));
    if (missing.length || unknown.length) throw new Error(`${type} ${row[pk]}: missing ${missing} unknown ${unknown}`);
    if (seen.has(row[pk])) throw new Error(`${type}: duplicate ${row[pk]}`);
    seen.add(row[pk]);
  }
}
let linksChecked = 0;
for (const link of Object.values(ir.ontology.linkTypes) as any[]) {
  const def = link.linkType.definition.oneToMany;
  const map = def.oneSidePrimaryKeyToManySidePropertyMapping[0];
  const oneType = def.objectTypeRidOneSide, manyType = def.objectTypeRidManySide;
  const ids = new Set(objects[oneType].map((r: any) => r[map.from.apiName]));
  for (const r of objects[manyType] ?? []) {
    if (!ids.has(r[map.to.apiName]) && !(computedProps[manyType] ?? []).includes(map.to.apiName))
      throw new Error(`${link.linkType.id}: ${manyType} ${map.to.apiName}=${r[map.to.apiName]} has no ${oneType}`);
    linksChecked++;
  }
}

// git helpers over pinned revisions.
const repoDir = (repo: string) => join(githubRoot, repo);
const git = (repo: string, args: string[]): string | null => {
  try { return execFileSync("git", ["-C", repoDir(repo), ...args], { encoding: "utf8", maxBuffer: 1 << 28, stdio: ["ignore", "pipe", "ignore"] }); }
  catch { return null; }
};
const revOf = (repo: string) => objects.SpecDocument.find((d: any) => d.repo === repo)?.revision;
const hasRev = (repo: string, rev: string) => git(repo, ["cat-file", "-e", `${rev}^{commit}`]) !== null;

// 2. Rules: canonical sources, systems spanned, disagreement.
const docById = new Map(objects.SpecDocument.map((d: any) => [d.docId, d]));
const off = new Set(["diverges", "stale", "omits", "scope-differs"]);
const rules = objects.SpecRule.map((r: any) => {
  const st = objects.RuleStatement.filter((s: any) => s.ruleId === r.ruleId);
  const canonicalDocs = [...new Set(st.filter((s: any) => s.role === "canonical").map((s: any) => s.docId))];
  const systems = [...new Set(st.map((s: any) => (docById.get(s.docId) as any).system))].sort();
  const byAgreement: Record<string, number> = {};
  for (const s of st) byAgreement[s.agreement] = (byAgreement[s.agreement] ?? 0) + 1;
  return { ruleId: r.ruleId, summary: r.summary, statements: st.length, canonicalDocs, systems, byAgreement,
    offStatements: st.filter((s: any) => off.has(s.agreement)).map((s: any) => `${s.statementId} ${s.agreement} ${s.docId}:${s.lines}`) };
});
const noCanonical = rules.filter((r: any) => r.canonicalDocs.length === 0).map((r: any) => r.ruleId);
const multiCanonical = rules.filter((r: any) => r.canonicalDocs.length > 1).map((r: any) => ({ ruleId: r.ruleId, docs: r.canonicalDocs }));
// A canonical text outside git cannot be pinned to a revision or reviewed in a PR.
const untrackedCanonical = rules.filter((r: any) => r.canonicalDocs.some((d: string) => (docById.get(d) as any).repo === "workspace")).map((r: any) => r.ruleId);
const overlap = rules.filter((r: any) => r.systems.includes("kotoba") && r.systems.includes("awai")).map((r: any) => r.ruleId);

// 3. Dependencies between systems.
const compById = new Map(objects.Component.map((c: any) => [c.componentId, c]));
const deps = objects.Dependency.map((d: any) => {
  const from = compById.get(d.fromComponentId) as any, to = compById.get(d.toComponentId) as any;
  if (!from || !to) throw new Error(`dependency ${d.dependencyId}: unknown component`);
  return { ...d, direction: `${from.system}->${to.system}` };
});
const depDirections: Record<string, number> = {};
for (const d of deps) depDirections[d.direction] = (depDirections[d.direction] ?? 0) + 1;
const depsOnUnimplemented = deps.filter((d: any) => d.toStatus !== "implemented").map((d: any) => d.dependencyId);
const rolesUsed: Record<string, string[]> = {};
for (const c of objects.Component) (rolesUsed[c.role] ??= []).push(c.componentId);

// 4. Code checks (Code first).
const canonicalBroker = { repo: "kotoba-lang/kotoba", path: "lib/kotoba.wasmWebcomponent/src/kotoba-client-runtime.js" };
const codeChecks = objects.CodeCheck.map((c: any) => {
  const rev = revOf(c.repo);
  if (!rev || !hasRev(c.repo, rev)) return { ...c, result: "unknown", observed: `revision ${rev ?? "none"} not available` };
  let present: boolean, observed: string;
  if (c.probe === "path-exists") {
    present = git(c.repo, ["cat-file", "-e", `${rev}:${c.target}`]) !== null;
    observed = present ? "path present" : "path absent";
  } else if (c.probe === "grep") {
    const [path, ...pat] = c.target.split("|");
    const out = git(c.repo, ["grep", "-n", "-E", pat.join("|"), rev, "--", path]) ?? "";
    const hits = out.split("\n").filter(Boolean).map((l) => l.slice(rev.length + 1).split(":").slice(0, 2).join(":"));
    present = hits.length > 0;
    observed = present ? hits.slice(0, 4).join(", ") : "no match";
  } else if (c.probe === "blob-equal") {
    const blob = git(c.repo, ["rev-parse", `${rev}:${c.target}`])?.trim();
    const crev = revOf(canonicalBroker.repo);
    const log = git(canonicalBroker.repo, ["log", "--format=%H %cs", crev, "--", canonicalBroker.path])?.trim().split("\n") ?? [];
    const idx = log.findIndex((l) => git(canonicalBroker.repo, ["rev-parse", `${l.split(" ")[0]}:${canonicalBroker.path}`])?.trim() === blob);
    present = idx >= 0;
    observed = present ? `equals canonical at ${log[idx].slice(0, 9)} (${log[idx].split(" ")[1]}); ${idx} canonical commit(s) behind` : `blob ${blob?.slice(0, 9)} matches no canonical revision`;
  } else throw new Error(`unknown probe ${c.probe}`);
  const holds = (c.expect === "absent" ? !present : present);
  return { ...c, result: holds ? "holds" : "fails", observed };
});

// 5. Products classified by the JUN-1416 rule from their trees.
const products = objects.Product.map((p: any) => {
  if (p.revision === "unknown" || !hasRev(p.repo, p.revision))
    return { ...p, hermesProfiles: null, itonamiProfiles: null, tauriFiles: null, classId: "unknown", strayItonamiEdn: [] };
  const files = (git(p.repo, ["ls-tree", "-r", "--name-only", p.revision]) ?? "").split("\n").filter(Boolean);
  const names = (re: RegExp) => new Set(files.map((f) => re.exec(f)?.[1]).filter(Boolean)).size;
  const hermes = names(/(?:^|\/)hermes\/profiles\/([^/]+)\//);
  const itonami = names(/(?:^|\/)itonami\/profiles\/([^/]+)\//) + names(/(?:^|\/)profiles\/([^/]+)\/itonami\.edn$/);
  const tauri = files.filter((f) => /(?:^|\/)tauri\.conf\.json$/.test(f)).length;
  const stray = files.filter((f) => /(?:^|\/)itonami\.edn$/.test(f) && !/(?:^|\/)profiles\/[^/]+\/itonami\.edn$/.test(f));
  const classId = hermes + itonami > 0 ? "itonami-dapp" : tauri > 0 ? "awai-app" : "neither";
  return { ...p, hermesProfiles: hermes, itonamiProfiles: itonami, tauriFiles: tauri, classId, strayItonamiEdn: stray };
});
const classCounts: Record<string, number> = {};
for (const p of products) classCounts[p.classId] = (classCounts[p.classId] ?? 0) + 1;
const dappsWithTauri = products.filter((p: any) => p.classId === "itonami-dapp" && p.tauriFiles > 0).map((p: any) => p.repo);

// 6. lang/*.edn: does each spec name its authority, date and status, and who reads it?
const kRepo = "kotoba-lang/kotoba-lang", kRev = revOf(kRepo);
const langFiles = (git(kRepo, ["ls-tree", "--name-only", kRev, "lang/"]) ?? "").split("\n").filter((f) => f.endsWith(".edn"));
const langSpecs = langFiles.map((f) => {
  const text = git(kRepo, ["show", `${kRev}:${f}`]) ?? "";
  const asOf = /(?:\/as-of|^\s*:as-of)\s+"(\d{4}-\d{2}-\d{2})"/m.exec(text)?.[1] ?? null;
  const status = /\/status\s+(:[\w.-]+)/.exec(text)?.[1] ?? null;
  const authority = /\/authority\s/.test(text) || /^\s*:authority\s/m.test(text);
  const readers = (git(kRepo, ["grep", "-l", "-F", f, kRev, "--", ".", ":!lang", ":!docs/kotoba-awai-spec-osdk"]) ?? "")
    .split("\n").filter(Boolean).length;
  return { path: f, authority, asOf, status, readers };
});
const langSummary = {
  files: langSpecs.length,
  withAuthority: langSpecs.filter((s) => s.authority).length,
  withAsOf: langSpecs.filter((s) => s.asOf).length,
  withStatus: langSpecs.filter((s) => s.status).length,
  withNone: langSpecs.filter((s) => !s.authority && !s.asOf && !s.status).map((s) => s.path),
  unreadOutsideLang: langSpecs.filter((s) => s.readers === 0).map((s) => s.path),
};

const computed = {
  revisions: Object.fromEntries([...new Set(objects.SpecDocument.map((d: any) => d.repo))].map((r: any) => [r, revOf(r)])),
  linksChecked, counts: Object.fromEntries(Object.entries(objects).map(([k, v]: [string, any]) => [k, v.length])),
  rules, noCanonical, multiCanonical, untrackedCanonical, overlap,
  dependencies: { byDirection: depDirections, onUnimplemented: depsOnUnimplemented, rolesUsed },
  codeChecks: codeChecks.map(({ docId, lines, claim, result, observed, checkId, ruleId }: any) => ({ checkId, ruleId, at: `${docId}:${lines}`, claim, result, observed })),
  products: { classCounts, dappsWithTauri, strayItonamiEdn: products.filter((p: any) => p.strayItonamiEdn.length).map((p: any) => [p.repo, p.strayItonamiEdn]),
    rows: products.map(({ strayItonamiEdn, ...p }: any) => p) },
  langSpecs: { summary: langSummary, rows: langSpecs },
};
writeFileSync(join(here, "computed.json"), JSON.stringify(computed, null, 1) + "\n");

console.log("| rule | statements | canonical | systems | off |");
console.log("|---|---|---|---|---|");
for (const r of rules) console.log(`| ${r.ruleId} | ${r.statements} | ${r.canonicalDocs.length} | ${r.systems.join("+")} | ${r.offStatements.length} |`);
console.log("| check | result | observed |\n|---|---|---|");
for (const c of computed.codeChecks) console.log(`| ${c.checkId} | ${c.result} | ${c.observed} |`);
console.log(JSON.stringify({ noCanonical, untrackedCanonical, multiCanonical: multiCanonical.map((m: any) => m.ruleId), overlap, depDirections, depsOnUnimplemented, classCounts, dappsWithTauri: dappsWithTauri.length, langSummary: { ...langSummary, withNone: langSummary.withNone.length, unreadOutsideLang: langSummary.unreadOutsideLang } }));
