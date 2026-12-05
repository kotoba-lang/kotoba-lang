// Compute the amu constraint comparison from the OSDK objects (KOTOBA-1017).
//   node docs/amu-constraints-osdk/compute.mts IR.json
// IR.json is `maker -i ontology.mts -o IR.json`. Every object in objects.json
// must carry exactly the properties its ObjectType declares (plus the probe and
// function lists this script reads), or the script stops.
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "../..");
const ir = JSON.parse(readFileSync(process.argv[2], "utf8"));
const objects = JSON.parse(readFileSync(join(here, "objects.json"), "utf8"));
const results: any[] = JSON.parse(readFileSync(join(here, "probe-results.json"), "utf8"));
const extra: Record<string, string[]> = { AmuConstraint: ["probes"], Workaround: ["functions"] };

// 1. Objects against the ontology IR.
for (const [type, rows] of Object.entries(objects) as [string, any[]][]) {
  const ot = ir.ontology.objectTypes[type];
  if (!ot) throw new Error(`no ObjectType ${type} in IR`);
  const declared = new Set(ot.objectType.propertyTypes ? Object.keys(ot.objectType.propertyTypes) : []);
  const allowed = new Set([...declared].filter((p) => p !== "sourceLines"));
  for (const row of rows) {
    const keys = Object.keys(row).filter((k) => !(extra[type] ?? []).includes(k));
    const missing = [...allowed].filter((k) => !keys.includes(k));
    const unknown = keys.filter((k) => !declared.has(k));
    if (missing.length || unknown.length) throw new Error(`${type} ${JSON.stringify(row).slice(0, 40)}: missing ${missing} unknown ${unknown}`);
  }
}

// 2. ConstraintProbe objects from the measured runs; does each constraint hold?
const revs = [...new Set(results.map((r) => r.amu))];
const holds = (r: any, expect: any) =>
  ("check" in expect ? new RegExp(expect.check).test(r.check) : true) &&
  ("runExit" in expect ? r.run_exit === expect.runExit : true) &&
  ("runOut" in expect ? r.run === expect.runOut : true);
const probes: any[] = [];
for (const c of objects.AmuConstraint)
  for (const [probe, expect] of Object.entries(c.probes))
    for (const rev of revs) {
      const r = results.find((x) => x.amu === rev && x.probe === probe);
      if (!r) throw new Error(`no result for ${rev}/${probe}`);
      probes.push({ probeRunId: `${rev}/${probe}`, probe, constraintId: c.constraintId, amuRevision: rev,
        cliSha256: r.cli_sha256, checkResult: r.check, runResult: r.run ?? "", constraintHolds: holds(r, expect) });
    }

// 3. Workaround cost: lines of the named top-level forms.
const forms = (file: string) => {
  const text = readFileSync(join(root, file), "utf8");
  const out = new Map<string, number>();
  for (const f of text.split(/\n(?=\(defn)/)) {
    const m = /^\(defn-? (\S+)/.exec(f);
    if (m) out.set(m[1], f.replace(/\n+$/, "").split("\n").filter((l) => l.trim() && !l.trim().startsWith(";;")).length);
  }
  return { out, total: text.split("\n").filter((l) => l.trim() && !l.trim().startsWith(";;")).length };
};
const workarounds = objects.Workaround.map((w: any) => {
  if (!w.functions.length) {
    const t = readFileSync(join(root, w.location), "utf8");
    return { ...w, sourceLines: t.split("\n").filter((l) => l.trim() && !l.trim().startsWith("#")).length };
  }
  const { out } = forms(w.location);
  const missing = w.functions.filter((f: string) => !out.has(f));
  if (missing.length) throw new Error(`${w.workaroundId}: no forms ${missing}`);
  return { ...w, sourceLines: w.functions.reduce((s: number, f: string) => s + out.get(f)!, 0) };
});
const moduleLines = forms("native/src/kotoba/lang/incidence.kotoba").total;

// 4. AC1 arithmetic: container depth of the frozen vector's tagged tree, from its CBOR.
const vec = readFileSync(join(root, "lang/incidence-vectors.edn"), "utf8");
const bytes = Buffer.from(/:canonical-hex\s+"([0-9a-f]+)"/.exec(vec)![1], "hex");
let i = 0;
const item = (d: number): number => {
  const ib = bytes[i++], mt = ib >> 5, ai = ib & 31;
  const n = ai < 24 ? ai : ai === 24 ? bytes[i++] : (i += 2, bytes.readUInt16BE(i - 2));
  if (mt === 3) { i += n; return d; }
  if (mt === 7) return d;
  let m = d + 1; for (let k = 0; k < n; k++) m = Math.max(m, item(d + 1)); return m;
};
const taggedDepth = item(0);
// Source path payload > roles > set > ref > string. A map adds 3 levels to the
// tagged tree (tag pair, entries, entry pair), a set or vector 2, a scalar 1.
const cost: Record<string, number> = { map: 3, set: 2, vec: 2, scalar: 1 };
const rolesPath = ["map", "map", "set", "map", "scalar"].reduce((s, k) => s + cost[k], 0);
const depthLimit = 8;

const summary = revs.map((rev) => ({ rev, holding: probes.filter((p) => p.amuRevision === rev && p.constraintHolds).length,
  total: probes.filter((p) => p.amuRevision === rev).length }));
const changed = objects.AmuConstraint.map((c: any) => c.constraintId).filter((id: string) =>
  new Set(revs.map((rev) => probes.filter((p) => p.constraintId === id && p.amuRevision === rev).every((p) => p.constraintHolds))).size > 1);
const computed = { revs, summary, changedBetweenRevisions: changed, taggedDepth, rolesPathDepth: rolesPath, depthLimit,
  moduleLines, workaroundLines: workarounds.reduce((s: number, w: any) => s + (w.location.endsWith(".kotoba") && w.location.includes("/src/") ? w.sourceLines : 0), 0),
  workarounds: workarounds.map(({ functions, ...w }: any) => w), probes };
writeFileSync(join(here, "computed.json"), JSON.stringify(computed, null, 1) + "\n");

console.log(`| constraint | verdict | ${revs.join(" | ")} |`);
console.log(`|---|---|${revs.map(() => "---").join("|")}|`);
for (const c of objects.AmuConstraint)
  console.log(`| ${c.constraintId} ${c.summary} | ${c.verdict} | ${revs.map((rev) => {
    const ps = probes.filter((p) => p.constraintId === c.constraintId && p.amuRevision === rev);
    return `${ps.filter((p) => p.constraintHolds).length}/${ps.length}`; }).join(" | ")} |`);
console.log(JSON.stringify({ summary, changed, taggedDepth, rolesPath, depthLimit, moduleLines,
  workarounds: workarounds.map((w: any) => [w.workaroundId, w.sourceLines]) }));
