import assert from "node:assert/strict";
import { test } from "node:test";
import hosts from "./fixtures/private-hosts.json" with { type: "json" };
import { classifyAddressSsrf, validateNetworkTarget } from "./kotoba-async-io-host.mts";

/** Whether a program that is granted this very host may connect to it. */
const connects = (host: string) => {
  const name = new URL(`https://${host}/`).hostname.replace(/^\[|\]$/g, "");
  try {
    return validateNetworkTarget(`https://${host}/`, { egress: "allowlisted", allowedOps: ["net.https"], allowedHosts: [name] }).normalizedHost === name;
  } catch {
    return false;
  }
};

for (const host of [...hosts.private, ...hosts.translated]) {
  test(`never connects to ${host}`, () => {
    assert.notEqual(classifyAddressSsrf(host).kind, "public");
    assert.equal(connects(host), false);
  });
}

for (const host of hosts.public) {
  test(`still connects to ${host}`, () => {
    assert.equal(classifyAddressSsrf(host).kind, "public");
    assert.equal(connects(host), true);
  });
}
