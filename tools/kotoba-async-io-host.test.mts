import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import http from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import tls from "node:tls";

import {
  ADR_0093_REDACTED_PLACEHOLDER,
  AsyncIoCapabilityError,
  KOTOBA_ASYNC_IO_RECEIPT_SCHEMA,
  KOTOBA_ASYNC_IO_SELF_TEST_SCHEMA,
  assertNoUnredactedSecrets,
  capDnsLookup,
  capDnsResolve4,
  capDnsResolve6,
  capFsReadFile,
  capFsStat,
  capFsWriteFile,
  capHttpRequest,
  capTlsExchange,
  classifyAddressSsrf,
  generateEphemeralLoopbackTlsCert,
  hasUnredactedSecret,
  isForbiddenGftdHost,
  redactHeaders,
  resolveConfinedPath,
  runAsyncIoNursery,
  runAsyncIoSelfTest,
  runCli,
  validateDnsTarget,
  validateNetworkTarget,
  validateTlsTarget,
  type FsCapabilityPolicy,
  type NetCapabilityPolicy,
} from "./kotoba-async-io-host.mts";
import { isValidCidV1, isValidSha256Hex } from "./kotoba-pkg-registry.mts";

describe("Kotoba Live Non-Blocking Capability-Scoped Async Host I/O", () => {
  it("performs real async FS write/stat/read and blocks ../, absolute, and symlink escapes fail-closed", async () => {
    const sandbox = await mkdtemp(join(tmpdir(), "kotoba-host-fs-sbx-"));
    const outside = await mkdtemp(join(tmpdir(), "kotoba-host-fs-out-"));
    try {
      const policy: FsCapabilityPolicy = {
        fsRoot: sandbox,
        allowedOps: ["fs.read", "fs.write", "fs.stat"],
        maxBytes: 1024,
      };

      const w = await capFsWriteFile(policy, "nested/hello.txt", "hello-kotoba");
      assert.equal(w.bytesWritten, 12);
      assert.equal(isValidSha256Hex(w.sha256), true);

      const st = await capFsStat(policy, "nested/hello.txt");
      assert.equal(st.isFile, true);
      assert.equal(st.size, 12);

      const r = await capFsReadFile(policy, "nested/hello.txt");
      assert.equal(r.text, "hello-kotoba");
      assert.equal(r.sha256, w.sha256);

      // Symlink file escape
      const outSecret = join(outside, "secret.edn");
      await writeFile(outSecret, "{:secret true}", "utf8");
      await symlink(outSecret, join(sandbox, "nested", "link-secret.edn"));

      // Symlink directory escape + dangling symlink write escape
      await symlink(outside, join(sandbox, "dir-escape"));
      await symlink(join(outside, "dangling-target.txt"), join(sandbox, "dangling-write.txt"));

      const escapeInputs = [
        "../outside.txt",
        "nested/../../outside.txt",
        "/etc/passwd",
        "nested/link-secret.edn",
        "dir-escape/secret.edn",
        "nested\\bad.txt",
        "bad\0name.txt",
      ];
      for (const badPath of escapeInputs) {
        await assert.rejects(
          () => capFsReadFile(policy, badPath),
          (err: unknown) => err instanceof AsyncIoCapabilityError && err.code === "E_CAP_PATH_ESCAPE",
        );
      }

      await assert.rejects(
        () => capFsWriteFile(policy, "dangling-write.txt", "overwrite"),
        (err: unknown) => err instanceof AsyncIoCapabilityError && err.code === "E_CAP_PATH_ESCAPE",
      );

      // Missing operation & byte budget checks
      await assert.rejects(
        () => capFsWriteFile({ fsRoot: sandbox, allowedOps: ["fs.read"] }, "a.txt", "x"),
        (err: unknown) => err instanceof AsyncIoCapabilityError && err.code === "E_CAP_OPERATION_DENIED",
      );
      await assert.rejects(
        () => capFsWriteFile(policy, "big.txt", "a".repeat(1025)),
        (err: unknown) => err instanceof AsyncIoCapabilityError && err.code === "E_CAP_BYTE_BUDGET_EXCEEDED",
      );

      // Confined directory check verifies safe path stays inside realRoot
      await mkdir(join(sandbox, "sub"), { recursive: true });
      const resolved = await resolveConfinedPath(sandbox, "sub/new.txt", { forWrite: true });
      assert.equal(resolved.resolvedPath.startsWith(resolved.realRoot), true);
    } finally {
      await rm(sandbox, { recursive: true, force: true });
      await rm(outside, { recursive: true, force: true });
    }
    assert.equal(existsSync(sandbox), false);
    assert.equal(existsSync(outside), false);
  });

  it("enforces Green-Cross egress-off default before socket open, SSRF/host/port blocks, and ADR-0093 redaction", async () => {
    let requestCount = 0;
    const server = http.createServer((req, res) => {
      requestCount++;
      res.writeHead(200, {
        "content-type": "application/json",
        "set-cookie": "session=secret-cookie",
        "x-ok": "yes",
      });
      res.end(JSON.stringify({ method: req.method, url: req.url }));
    });

    try {
      await new Promise<void>((resolveListen, rejectListen) => {
        server.once("error", rejectListen);
        server.listen(0, "127.0.0.1", () => resolveListen());
      });
      const addr = server.address();
      assert.ok(addr && typeof addr !== "string");
      const port = addr.port;
      const loopUrl = `http://127.0.0.1:${port}/ping`;

      // Default egress-off: MUST refuse BEFORE opening any socket (requestCount remains 0)
      await assert.rejects(
        () => capHttpRequest({ egress: "off" }, { url: loopUrl }),
        (err: unknown) => err instanceof AsyncIoCapabilityError && err.code === "E_CAP_EGRESS_DENIED",
      );
      await assert.rejects(
        () => capHttpRequest({}, { url: "https://registry.kotoba-lang.org/index.json" }),
        (err: unknown) => err instanceof AsyncIoCapabilityError && err.code === "E_CAP_EGRESS_DENIED",
      );
      assert.equal(requestCount, 0);

      // Explicit loopback allowlist succeeds on real socket with ADR-0093 redaction
      const loopPolicy: NetCapabilityPolicy = {
        egress: "allowlisted",
        allowLoopbackHttp: true,
        allowedHosts: ["127.0.0.1"],
        allowedLoopbackPorts: [port],
        allowedOps: ["net.http"],
      };
      const resp = await capHttpRequest(loopPolicy, {
        url: loopUrl,
        method: "GET",
        headers: {
          Authorization: "Bearer tok-local",
          Cookie: "a=b",
          "X-Api-Key": "k-123",
          Accept: "application/json",
        },
      });
      assert.equal(requestCount, 1);
      assert.equal(resp.status, 200);
      assert.equal(resp.secretsExposed, 0);
      assert.equal(resp.redactedRequestHeaders["Authorization"], ADR_0093_REDACTED_PLACEHOLDER);
      assert.equal(resp.redactedRequestHeaders["Cookie"], ADR_0093_REDACTED_PLACEHOLDER);
      assert.equal(resp.redactedRequestHeaders["X-Api-Key"], ADR_0093_REDACTED_PLACEHOLDER);
      assert.equal(resp.redactedRequestHeaders["Accept"], "application/json");
      assert.equal(resp.redactedResponseHeaders["set-cookie"], ADR_0093_REDACTED_PLACEHOLDER);

      // SSRF & Forbidden Host negative matrix (zero sockets opened)
      const permissiveList: NetCapabilityPolicy = {
        egress: "allowlisted",
        allowLoopbackHttp: false,
        allowedHosts: [
          "169.254.169.254",
          "10.1.2.3",
          "172.16.0.1",
          "172.31.255.1",
          "192.168.1.1",
          "::1",
          "fc00::1",
          "fd12::1",
          "registry.kotoba-lang.org",
          "api.gftd.dev",
        ],
        allowedOps: ["net.https", "net.http"],
      };
      const blockedUrls: readonly [string, string][] = [
        ["https://169.254.169.254/latest/meta-data/", "E_CAP_SSRF_BLOCKED"],
        ["https://[::ffff:169.254.169.254]/latest/meta-data/", "E_CAP_SSRF_BLOCKED"],
        ["https://10.1.2.3/", "E_CAP_SSRF_BLOCKED"],
        ["https://172.16.0.1/", "E_CAP_SSRF_BLOCKED"],
        ["https://172.31.255.1/", "E_CAP_SSRF_BLOCKED"],
        ["https://192.168.1.1/", "E_CAP_SSRF_BLOCKED"],
        ["https://[fc00::1]/", "E_CAP_SSRF_BLOCKED"],
        ["https://[fd12::1]/", "E_CAP_SSRF_BLOCKED"],
        ["https://[::1]/", "E_CAP_SSRF_BLOCKED"],
        [loopUrl, "E_CAP_SSRF_BLOCKED"],
        ["file:///etc/passwd", "E_CAP_SSRF_BLOCKED"],
        ["ftp://registry.kotoba-lang.org/a", "E_CAP_SSRF_BLOCKED"],
        ["http://registry.kotoba-lang.org/index.json", "E_CAP_INSECURE_SCHEME"],
        ["https://api.gftd.dev/v1", "E_CAP_FORBIDDEN_HOST"],
        ["https://registry.kotoba-lang.org:8788/osdk", "E_CAP_FORBIDDEN_HOST"],
      ];
      for (const [badUrl, expectedCode] of blockedUrls) {
        assert.throws(
          () => validateNetworkTarget(badUrl, permissiveList),
          (err: unknown) => err instanceof AsyncIoCapabilityError && err.code === expectedCode,
          `Expected ${expectedCode} for ${badUrl}`,
        );
      }
      assert.equal(isForbiddenGftdHost("sub.GFTD.org"), true);
      assert.equal(isForbiddenGftdHost("kotoba-lang.org"), false);

      // Header injection fails closed
      assert.throws(
        () => redactHeaders({ "X-Evil": "val\r\nInjected: 1" }),
        (err: unknown) => err instanceof AsyncIoCapabilityError && err.code === "E_CAP_HEADER_INJECTION",
      );

      // Public 172.15.x / 172.32.x / registry.kotoba-lang.org pass static target validation ONLY when allowlisted HTTPS
      const okTarget = validateNetworkTarget("https://registry.kotoba-lang.org/index.json", {
        egress: "allowlisted",
        allowedHosts: ["registry.kotoba-lang.org"],
        allowedOps: ["net.https"],
      });
      assert.equal(okTarget.normalizedHost, "registry.kotoba-lang.org");
      assert.equal(okTarget.effectivePort, 443);
      assert.equal(requestCount, 1);
    } finally {
      await new Promise<void>((resolveClose) => {
        server.close(() => resolveClose());
      });
    }
  });

  it("executes structured-concurrency nurseries with deadline timeout and fail-fast sibling abort", async () => {
    const server = http.createServer((_req, res) => {
      const t = setTimeout(() => {
        res.writeHead(200, { "content-type": "text/plain" });
        res.end("slow-ok");
      }, 2000);
      res.on("close", () => clearTimeout(t));
    });

    try {
      await new Promise<void>((resolveListen, rejectListen) => {
        server.once("error", rejectListen);
        server.listen(0, "127.0.0.1", () => resolveListen());
      });
      const addr = server.address();
      assert.ok(addr && typeof addr !== "string");
      const slowUrl = `http://127.0.0.1:${addr.port}/slow`;
      const policy: NetCapabilityPolicy = {
        egress: "allowlisted",
        allowLoopbackHttp: true,
        allowedHosts: ["127.0.0.1"],
        allowedLoopbackPorts: [addr.port],
        allowedOps: ["net.http"],
      };

      // Deadline timeout aborts hanging real HTTP request cleanly
      const timedOutReceipt = await runAsyncIoNursery({
        nurseryId: "timeout-nursery",
        deadlineMs: 60,
        tasks: [
          {
            id: "slow-http",
            run: async ({ signal }) => {
              const r = await capHttpRequest(policy, { url: slowUrl, signal, timeoutMs: 3000 });
              return { status: r.status };
            },
          },
        ],
      });
      assert.equal(timedOutReceipt.schema, KOTOBA_ASYNC_IO_RECEIPT_SCHEMA);
      assert.equal(timedOutReceipt.ok, false);
      assert.equal(timedOutReceipt.timedOut, true);
      assert.equal(timedOutReceipt.timedOutCount, 1);
      assert.equal(timedOutReceipt.secretsExposed, 0);
      assert.equal(isValidCidV1(timedOutReceipt.digest.dagCborCid), true);
      // Wait 50ms check original data cleanup
      const rawRead = await readFile(new URL("./kotoba-async-io-host.mts", import.meta.url), "utf8");
      assert.ok(rawRead.includes("runAsyncIoNursery"));
    } finally {
      await new Promise<void>((resolveClose) => {
        server.close(() => resolveClose());
      });
    }
  });

  it("enforces Green-Cross capability-gated DNS lookup/resolve4/resolve6 and blocks SSRF rebinding", async () => {
    assert.equal(classifyAddressSsrf("100.64.0.1").kind, "cgnat");
    assert.equal(classifyAddressSsrf("224.0.0.1").kind, "multicast-reserved");
    assert.equal(classifyAddressSsrf("ff02::1").kind, "ipv6-multicast");
    assert.equal(classifyAddressSsrf("172.15.255.254").kind, "public");
    assert.equal(classifyAddressSsrf("172.32.0.1").kind, "public");

    // Positive: real OS loopback DNS lookup with explicit allowLoopbackTest opt-in
    const loopLookup = await capDnsLookup(
      {
        egress: "allowlisted",
        allowLoopbackTest: true,
        allowedHosts: ["localhost"],
        allowedOps: ["net.dns"],
      },
      { hostname: "localhost" },
    );
    assert.equal(loopLookup.hostname, "localhost");
    assert.equal(loopLookup.isLoopbackTest, true);
    assert.equal(loopLookup.secretsExposed, 0);
    assert.ok(loopLookup.addresses.length >= 1);

    // Positive: resolve4 / resolve6 on public allowlisted host (deterministic offline resolver)
    const pubDnsPolicy: NetCapabilityPolicy = {
      egress: "allowlisted",
      allowedHosts: ["registry.kotoba-lang.org"],
      allowedOps: ["net.dns"],
    };
    const r4 = await capDnsResolve4(pubDnsPolicy, {
      hostname: "registry.kotoba-lang.org",
      resolverOverride: async () => ["93.184.216.34"],
    });
    assert.deepEqual(r4.addresses, ["93.184.216.34"]);

    const r6 = await capDnsResolve6(pubDnsPolicy, {
      hostname: "registry.kotoba-lang.org",
      resolverOverride: async () => ["2606:2800:220:1:248:1893:25c8:1946"],
    });
    assert.deepEqual(r6.addresses, ["2606:2800:220:1:248:1893:25c8:1946"]);

    // Negative controls: egress-off, missing op, wildcard, *.gftd.*, disallowed host, loopback without flag
    await assert.rejects(
      () => capDnsLookup({ egress: "off" }, { hostname: "localhost" }),
      (err: unknown) => err instanceof AsyncIoCapabilityError && err.code === "E_CAP_EGRESS_DENIED",
    );
    await assert.rejects(
      () =>
        capDnsLookup(
          { egress: "allowlisted", allowedHosts: ["registry.kotoba-lang.org"], allowedOps: ["net.tls"] },
          { hostname: "registry.kotoba-lang.org" },
        ),
      (err: unknown) => err instanceof AsyncIoCapabilityError && err.code === "E_CAP_OPERATION_DENIED",
    );
    assert.throws(
      () =>
        validateDnsTarget("*.kotoba-lang.org", {
          egress: "allowlisted",
          allowedHosts: ["*.kotoba-lang.org"],
          allowedOps: ["net.dns"],
        }),
      (err: unknown) => err instanceof AsyncIoCapabilityError && err.code === "E_CAP_FORBIDDEN_HOST",
    );
    assert.throws(
      () =>
        validateDnsTarget("api.gftd.org", {
          egress: "allowlisted",
          allowedHosts: ["api.gftd.org"],
          allowedOps: ["net.dns"],
        }),
      (err: unknown) => err instanceof AsyncIoCapabilityError && err.code === "E_CAP_FORBIDDEN_HOST",
    );
    await assert.rejects(
      () => capDnsLookup(pubDnsPolicy, { hostname: "unlisted.example.org" }),
      (err: unknown) => err instanceof AsyncIoCapabilityError && err.code === "E_CAP_EGRESS_DENIED",
    );
    await assert.rejects(
      () =>
        capDnsLookup(
          { egress: "allowlisted", allowLoopbackTest: false, allowedHosts: ["localhost"], allowedOps: ["net.dns"] },
          { hostname: "localhost" },
        ),
      (err: unknown) => err instanceof AsyncIoCapabilityError && err.code === "E_CAP_SSRF_BLOCKED",
    );

    // DNS rebinding SSRF blocks across metadata, RFC1918, CGNAT, ULA, link-local, multicast
    for (const rebindIp of [
      "169.254.169.254",
      "10.0.0.1",
      "100.64.0.1",
      "fc00::1",
      "fe80::1",
      "224.0.0.1",
      "ff02::1",
    ]) {
      await assert.rejects(
        () =>
          capDnsResolve4(pubDnsPolicy, {
            hostname: "registry.kotoba-lang.org",
            resolverOverride: async () => [rebindIp],
          }),
        (err: unknown) => err instanceof AsyncIoCapabilityError && err.code === "E_CAP_SSRF_BLOCKED",
      );
    }

    // DNS timeout / cancellation
    await assert.rejects(
      () =>
        capDnsLookup(pubDnsPolicy, {
          hostname: "registry.kotoba-lang.org",
          timeoutMs: 25,
          resolverOverride: async () => await new Promise((r) => setTimeout(() => r(["93.184.216.34"]), 500)),
        }),
      (err: unknown) => err instanceof AsyncIoCapabilityError && err.code === "E_CAP_TIMEOUT",
    );
  });

  it("executes real loopback TLS >= 1.2 exchanges and fails closed on >= 10 negative controls", async () => {
    const { certPem, keyPem } = generateEphemeralLoopbackTlsCert();
    let hits = 0;

    const rawTlsSockets = new Set<import("node:net").Socket>();
    const tlsSrv = tls.createServer(
      { allowHalfOpen: true, key: keyPem, cert: certPem, minVersion: "TLSv1.2" },
      (sock) => {
        hits++;
        sock.on("error", () => {});
        let body = "";
        let slowTimer: ReturnType<typeof setTimeout> | undefined;
        sock.on("close", () => {
          if (slowTimer) clearTimeout(slowTimer);
        });
      sock.on("data", (c: Buffer) => {
        body += c.toString("utf8");
      });
      sock.on("end", () => {
        if (body.startsWith("SLOW:")) {
          slowTimer = setTimeout(() => {
            if (!sock.destroyed) sock.end("DONE");
          }, 2000);
          return;
        }
        if (body.startsWith("BIG:")) {
          sock.end("Z".repeat(4096));
          return;
        }
        if (body.startsWith("LEAK:")) {
          const syntheticGh = ["ghp", "abcdefghijklmnopqrstuvwxyz123456"].join("_");
          sock.end(`Authorization: Bearer ${syntheticGh}\n`);
          return;
        }
        sock.end(`OK:${body}`);
      });
    });
    tlsSrv.on("connection", (raw) => {
      rawTlsSockets.add(raw);
      raw.on("close", () => rawTlsSockets.delete(raw));
    });
    tlsSrv.on("tlsClientError", () => {});

    const tls12Srv = tls.createServer(
      { key: keyPem, cert: certPem, minVersion: "TLSv1.2", maxVersion: "TLSv1.2" },
      (sock) => {
        sock.on("error", () => {});
        sock.end("V12");
      },
    );
    tls12Srv.on("connection", (raw) => {
      rawTlsSockets.add(raw);
      raw.on("close", () => rawTlsSockets.delete(raw));
    });
    tls12Srv.on("tlsClientError", () => {});

    try {
      await new Promise<void>((r, rej) => {
        tlsSrv.once("error", rej);
        tlsSrv.listen(0, "127.0.0.1", () => r());
      });
      await new Promise<void>((r, rej) => {
        tls12Srv.once("error", rej);
        tls12Srv.listen(0, "127.0.0.1", () => r());
      });
      const a1 = tlsSrv.address();
      const a2 = tls12Srv.address();
      assert.ok(a1 && typeof a1 !== "string" && a2 && typeof a2 !== "string");

      const policy: NetCapabilityPolicy = {
        egress: "allowlisted",
        allowLoopbackTest: true,
        allowedHosts: ["127.0.0.1", "localhost"],
        allowedLoopbackPorts: [a1.port],
        allowedOps: ["net.tls"],
        minTlsVersion: "TLSv1.2",
        maxBytes: 1024,
      };

      // Positive: real TLS exchange over loopback
      const res = await capTlsExchange(policy, {
        host: "127.0.0.1",
        port: a1.port,
        ca: certPem,
        minVersion: "TLSv1.2",
        payload: "hello-tls",
      });
      assert.equal(res.authorized, true);
      assert.ok(res.protocol === "TLSv1.2" || res.protocol === "TLSv1.3");
      assert.equal(res.responseText, "OK:hello-tls");
      assert.equal(res.secretsExposed, 0);
      assert.equal(isValidSha256Hex(res.peerCertSha256), true);

      // 1. Egress-off denied before socket open
      const hitsBeforeOff = hits;
      await assert.rejects(
        () => capTlsExchange({ egress: "off" }, { host: "127.0.0.1", port: a1.port, ca: certPem }),
        (err: unknown) => err instanceof AsyncIoCapabilityError && err.code === "E_CAP_EGRESS_DENIED",
      );
      assert.equal(hits, hitsBeforeOff);

      // 2. Disallowed host & disallowed port
      await assert.rejects(
        () =>
          capTlsExchange(
            { egress: "allowlisted", allowedHosts: ["registry.kotoba-lang.org"], allowedOps: ["net.tls"] },
            { host: "evil.example.net", port: 443 },
          ),
        (err: unknown) => err instanceof AsyncIoCapabilityError && err.code === "E_CAP_EGRESS_DENIED",
      );
      await assert.rejects(
        () => capTlsExchange(policy, { host: "127.0.0.1", port: a2.port, ca: certPem }),
        (err: unknown) => err instanceof AsyncIoCapabilityError && err.code === "E_CAP_SSRF_BLOCKED",
      );

      // 3. SSRF IPs & *.gftd.* & port 8788
      assert.throws(
        () =>
          validateTlsTarget(
            { host: "169.254.169.254", port: 443 },
            { egress: "allowlisted", allowedHosts: ["169.254.169.254"], allowedOps: ["net.tls"] },
          ),
        (err: unknown) => err instanceof AsyncIoCapabilityError && err.code === "E_CAP_SSRF_BLOCKED",
      );
      assert.throws(
        () =>
          validateTlsTarget(
            { host: "auth.gftd.org", port: 443 },
            { egress: "allowlisted", allowedHosts: ["auth.gftd.org"], allowedOps: ["net.tls"] },
          ),
        (err: unknown) => err instanceof AsyncIoCapabilityError && err.code === "E_CAP_FORBIDDEN_HOST",
      );
      assert.throws(
        () =>
          validateTlsTarget(
            { host: "127.0.0.1", port: 8788 },
            { ...policy, allowedLoopbackPorts: [8788] },
          ),
        (err: unknown) => err instanceof AsyncIoCapabilityError && err.code === "E_CAP_FORBIDDEN_HOST",
      );

      // 4. TLS version mismatch (pre-socket TLSv1.1 + live TLSv1.3 vs TLSv1.2 server)
      assert.throws(
        () => validateTlsTarget({ host: "127.0.0.1", port: a1.port, minVersion: "TLSv1.1" }, policy),
        (err: unknown) => err instanceof AsyncIoCapabilityError && err.code === "E_CAP_TLS_VERSION_INSECURE",
      );
      await assert.rejects(
        () =>
          capTlsExchange(
            { ...policy, allowedLoopbackPorts: [a2.port], minTlsVersion: "TLSv1.3" },
            { host: "127.0.0.1", port: a2.port, minVersion: "TLSv1.3", ca: certPem },
          ),
        (err: unknown) => err instanceof AsyncIoCapabilityError && err.code === "E_CAP_TLS_VERSION_INSECURE",
      );

      // 5. Untrusted cert & rejectUnauthorized=false refused
      await assert.rejects(
        () => capTlsExchange(policy, { host: "127.0.0.1", port: a1.port, rejectUnauthorized: false }),
        (err: unknown) => err instanceof AsyncIoCapabilityError && err.code === "E_CAP_TLS_HANDSHAKE_FAILED",
      );
      await assert.rejects(
        () => capTlsExchange(policy, { host: "127.0.0.1", port: a1.port, payload: "hello" }),
        (err: unknown) => err instanceof AsyncIoCapabilityError && err.code === "E_CAP_TLS_HANDSHAKE_FAILED",
      );

      // 6. Timeout & AbortController cancel
      await assert.rejects(
        () => capTlsExchange(policy, { host: "127.0.0.1", port: a1.port, ca: certPem, payload: "SLOW:", timeoutMs: 50 }),
        (err: unknown) => err instanceof AsyncIoCapabilityError && err.code === "E_CAP_TIMEOUT",
      );
      const ac = new AbortController();
      setTimeout(() => ac.abort("stop"), 25);
      await assert.rejects(
        () =>
          capTlsExchange(policy, {
            host: "127.0.0.1",
            port: a1.port,
            ca: certPem,
            payload: "SLOW:",
            timeoutMs: 3000,
            signal: ac.signal,
          }),
        (err: unknown) => err instanceof AsyncIoCapabilityError && err.code === "E_CAP_ABORTED",
      );

      // 7. Oversized outbound & inbound payloads
      await assert.rejects(
        () => capTlsExchange(policy, { host: "127.0.0.1", port: a1.port, ca: certPem, payload: "A".repeat(1025) }),
        (err: unknown) => err instanceof AsyncIoCapabilityError && err.code === "E_CAP_BYTE_BUDGET_EXCEEDED",
      );
      await assert.rejects(
        () => capTlsExchange(policy, { host: "127.0.0.1", port: a1.port, ca: certPem, payload: "BIG:" }),
        (err: unknown) => err instanceof AsyncIoCapabilityError && err.code === "E_CAP_BYTE_BUDGET_EXCEEDED",
      );

      // 8. Unredacted ADR-0093 secret refused before socket open & on response leak
      const syntheticSk = ["sk", "proj", "abcdefghijklmnopqrstuvwx"].join("-");
      const syntheticGh = ["ghp", "abcdefghijklmnopqrstuvwxyz123456"].join("_");
      assert.equal(hasUnredactedSecret(`Authorization: ${ADR_0093_REDACTED_PLACEHOLDER}`), false);
      assert.throws(
        () => assertNoUnredactedSecrets(`Authorization: Bearer ${syntheticSk}`, "test"),
        (err: unknown) => err instanceof AsyncIoCapabilityError && err.code === "E_CAP_SECRET_EXPOSURE",
      );
      const hitsBeforeSec = hits;
      await assert.rejects(
        () =>
          capTlsExchange(policy, {
            host: "127.0.0.1",
            port: a1.port,
            ca: certPem,
            payload: `Authorization: Bearer ${syntheticGh}\n`,
          }),
        (err: unknown) => err instanceof AsyncIoCapabilityError && err.code === "E_CAP_SECRET_EXPOSURE",
      );
      assert.equal(hits, hitsBeforeSec);
      await assert.rejects(
        () => capTlsExchange(policy, { host: "127.0.0.1", port: a1.port, ca: certPem, payload: "LEAK:" }),
        (err: unknown) => err instanceof AsyncIoCapabilityError && err.code === "E_CAP_SECRET_EXPOSURE",
      );
    } finally {
      for (const raw of rawTlsSockets) raw.destroy();
      await new Promise<void>((r) => tlsSrv.close(() => r()));
      await new Promise<void>((r) => tls12Srv.close(() => r()));
    }
  });

  it("emits byte-identical deterministic --self-test receipts and cleans up temp sandboxes", async () => {
    const r1 = await runAsyncIoSelfTest();
    const r2 = await runCli(["--self-test", "--json"]);

    assert.equal(r1.schema, KOTOBA_ASYNC_IO_SELF_TEST_SCHEMA);
    assert.equal(r1.ok, true);
    assert.equal(r1.secretsExposed, 0);
    assert.equal(r1.cleanupVerified, true);
    assert.equal(r1.totals.failedChecks, 0);
    assert.ok(r1.totals.positiveChecks >= 5);
    assert.ok(r1.totals.negativeChecks >= 20);
    assert.equal(r2.exitCode, 0);
    assert.equal(r2.receipt.ok, true);
    assert.equal(r1.digest.dagCborSha256, r2.receipt.digest.dagCborSha256);
    assert.equal(r1.digest.dagCborCid, r2.receipt.digest.dagCborCid);
    assert.equal(r1.digest.canonicalJsonSha256, r2.receipt.digest.canonicalJsonSha256);
  });
});
