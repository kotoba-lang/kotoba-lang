// Run the JVM oracle suite (`clojure -M:test`) against ONE kotoba checkout.
//
// Local measurement oracle only (AGENTS.md, "Local reference oracle"): never a
// gate, a build step or a fallback.
//
// deps.edn pins each bundled library by :deps/root in kotoba-lang/kotoba, and
// tools.deps makes one full checkout of that repository per library (530 MB
// each). Two pins also name repositories that no longer exist (kotoba-sema,
// and inga's transitive kotobase-storage), so the alias cannot be resolved as
// written. Here every kotoba-lang coordinate becomes a :local/root into the
// checkout you name.
//
// usage: node scripts/oracle-jvm-suite.mts <kotoba checkout> [-n namespace ...]
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

/** Libraries whose own repository is gone, and where they live now. */
const MOVED: Readonly<Record<string, string>> = {
  "io.github.kotoba-lang/kotoba-sema": "lib/kotoba.kotobaSema",
  "io.github.kotoba-lang/inga": "lib/kotoba.ingaCore",
};

export function localRoots(depsEdn: string): Record<string, string> {
  const source = depsEdn.replace(/;.*/g, "");
  const roots: Record<string, string> = {};
  for (const m of source.matchAll(/(io\.github\.kotoba-lang\/[^\s{}]+)\s+\{([^{}]*)\}/g)) {
    const lib = m[1]!;
    const root = MOVED[lib] ?? m[2]!.match(/:deps\/root "([^"]+)"/)?.[1];
    if (root) roots[lib] = root;
    else if (m[2]!.includes(":git/url")) throw new Error(`${lib}: a kotoba-lang pin without :deps/root; add it to MOVED`);
  }
  return roots;
}

export function extraDeps(depsEdn: string, checkout: string): string {
  const entry = ([lib, root]: [string, string]) => `${lib} {:local/root ${JSON.stringify(join(checkout, root))}}`;
  const all = Object.entries(localRoots(depsEdn));
  const sema = all.filter(([lib]) => lib.endsWith("/kotoba-sema"));
  const runner = 'io.github.cognitect-labs/test-runner {:git/tag "v0.5.1" :git/sha "dfb30dd6605cb6c0efc275e1df1736f6e90d4d73"}';
  return `{:deps {${all.map(entry).join(" ")}} :aliases {:test {:extra-paths ["test"] ` +
    `:main-opts ["-i" "src/kotoba/lang/cljk_loader.cljk" "-m" "kotoba.lang.jvm-test-runner"] ` +
    `:extra-deps {${runner} ${sema.map(entry).join(" ")}}}}}`;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [checkout, ...args] = process.argv.slice(2);
  if (!checkout || !existsSync(join(checkout, "lib/kotoba.kotobaSema/deps.edn"))) {
    console.error("usage: node scripts/oracle-jvm-suite.mts <kotoba checkout with lib/> [-n namespace ...]");
    process.exit(2);
  }
  const deps = extraDeps(readFileSync("deps.edn", "utf8"), resolve(checkout));
  process.exit(spawnSync("clojure", ["-Sdeps", deps, "-M:test", ...args], { stdio: "inherit" }).status ?? 1);
}
