import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { extraDeps, localRoots } from "./oracle-jvm-suite.mts";

test("every kotoba-lang pin of deps.edn maps into one checkout", () => {
  const deps = readFileSync(new URL("../deps.edn", import.meta.url), "utf8");
  const roots = localRoots(deps);
  assert.equal(roots["io.github.kotoba-lang/kotoba-sema"], "lib/kotoba.kotobaSema");
  assert.equal(roots["io.github.kotoba-lang/inga"], "lib/kotoba.ingaCore");
  assert.ok(Object.keys(roots).length >= 20);
  assert.doesNotMatch(extraDeps(deps, "/k"), /git\/url/);
});

test("a pin to a repository of its own is refused, not dropped", () => {
  assert.throws(() => localRoots('{:deps {io.github.kotoba-lang/new {:git/url "https://github.com/kotoba-lang/new.git" :git/sha "a"}}}'), /without :deps\/root/);
});
