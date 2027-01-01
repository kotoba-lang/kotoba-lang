// Sentences of this repository's specifications that a program can compare with the code (KOTOBA-1131).
// When a case fails, correct the sentence or the code.
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { test } from "node:test";

const read = (p: string): string => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const SPEC = read("lang/specs/ontology-as-code-inc-ripo.kotoba");
const PROFILE = read("lang/ontology-as-code-inc-ripo.kotoba");
const FIXTURES = "lang/ontology-as-code-inc-ripo-conformance";
const HEADS = ["datatype", "interface", "class", "property", "relation", "invariant", "action", "ruleset", "projection", "instance"];
const uses = (source: string) => HEADS.filter((h) => new RegExp(`^\\s*\\(${h} `, "m").test(source));

test("inc-ripo: the profile module uses exactly the heads that the specification lists", () => {
  const listed = SPEC.match(/The profile module uses existing closed heads \(([^;]+); its conformance fixtures also use `action` and `instance`\)/);
  assert.ok(listed, "the specification no longer lists the heads");
  assert.deepEqual(uses(PROFILE), [...listed[1]!.matchAll(/`([a-z]+)`/g)].map((m) => m[1]!));
  const fixtures = ["positive", "negative"].flatMap((d) => readdirSync(new URL(`../${FIXTURES}/${d}`, import.meta.url)).map((f) => read(`${FIXTURES}/${d}/${f}`)));
  assert.deepEqual(uses(fixtures.join("\n")).filter((h) => !uses(PROFILE).includes(h)), ["action", "instance"]);
});

test("inc-ripo: three rejection codes have no negative fixture yet (KOTOBA-1134)", () => {
  assert.match(SPEC, /rejection code \(2027-01-01: three codes have none yet, KOTOBA-1134\)/);
  const expected = new Set([...read(`${FIXTURES}/manifest.kotoba`).matchAll(/\(:expected-reason (:[a-z/-]+)\)/g)].map((m) => m[1]!));
  const codes = [...PROFILE.matchAll(/\(:code (:[a-z/-]+)\)/g)].map((m) => m[1]!);
  assert.deepEqual(codes.filter((c) => !expected.has(c)).sort(), [":inc-ripo/incidence-roles-invalid", ":inc-ripo/invalid-endpoint", ":inc-ripo/security-contract-incomplete"]);
});

test("numbers: the page on promotion and the surface status say the same about loop", () => {
  assert.match(read("docs/lang/spec-promotion.md"), /The gap for `loop` is closed/);
  const status = read("lang/surface-status.edn");
  assert.match(status, /:loop-accumulators "a loop helper has the result type of its non-recur exits/);
  assert.doesNotMatch(status, /:known-gap "loop helpers/);
});
