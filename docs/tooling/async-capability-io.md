# Kotoba Async Capability Host I/O & Wave 6 Native Stdlib Contracts

This guide documents Kotoba's Wave 6 capability-scoped non-blocking host I/O
executor and the three pure-Kotoba Amu-native standard library modules added for
`KOTOBA-987`, `KOTOBA-989`, `KOTOBA-1045`, and `ADR-2608130100` (Green-Cross
security) / `ADR-0093` (credential custody):

- **Pure-Kotoba Amu-native runtime, 4-head contracts & net policy (`native/`):**
  - [`native/src/kotoba/lang/stdlib_async_io_runtime.kotoba`](../../native/src/kotoba/lang/stdlib_async_io_runtime.kotoba)
    and
    [`native/test/kotoba/lang/stdlib_async_io_runtime_test.kotoba`](../../native/test/kotoba/lang/stdlib_async_io_runtime_test.kotoba)
  - [`native/src/kotoba/lang/stdlib_poly_merge_reduce.kotoba`](../../native/src/kotoba/lang/stdlib_poly_merge_reduce.kotoba)
    and
    [`native/test/kotoba/lang/stdlib_poly_merge_reduce_test.kotoba`](../../native/test/kotoba/lang/stdlib_poly_merge_reduce_test.kotoba)
  - [`native/src/kotoba/lang/stdlib_capability_net_http.kotoba`](../../native/src/kotoba/lang/stdlib_capability_net_http.kotoba)
    and
    [`native/test/kotoba/lang/stdlib_capability_net_http_test.kotoba`](../../native/test/kotoba/lang/stdlib_capability_net_http_test.kotoba)
- **Live non-blocking Node 26 capability host I/O executor (`tools/`):**
  - [`tools/kotoba-async-io-host.mts`](../../tools/kotoba-async-io-host.mts)
    and
    [`tools/kotoba-async-io-host.test.mts`](../../tools/kotoba-async-io-host.test.mts)
- **Deterministic conformance matrix integration:**
  - [`tools/kotoba-conformance-runner.mts`](../../tools/kotoba-conformance-runner.mts)
    and
    [`tools/kotoba-conformance-runner.test.mts`](../../tools/kotoba-conformance-runner.test.mts)

## 1. Pure-Kotoba Amu-native stdlib modules (24/24 suites)

All three Wave 6 modules are registered in [`native/native.json`](../../native/native.json)
and verified by the pinned Amu selfhost compiler (`82e89490`) via
[`scripts/native_check.py`](../../scripts/native_check.py):

1. **`stdlib_async_io_runtime` (capability-scoped async runtime model):**
   - **Capability bitmask intersection & admission:** `cap-fs-read` (`1`),
     `cap-fs-write` (`2`), `cap-net-loopback` (`4`), `cap-net-https` (`8`), and
     `cap-timer` (`16`). `cap-intersect` and `cap-admit` intersect parent grant
     masks with requested task masks fail-closed (`:cap/capability-denied`,
     `:cap/unknown-capability-bit`).
   - **Structured-concurrency nursery FSM:** enforces `:init -> :running ->
     :draining -> :cancelled | :completed` with bounded task capacity (`<= 16`)
     and explicit non-blocking task poll statuses (`:pending`, `:ready`,
     `:cancelled`, `:timed-out`, `:capability-denied`).
   - **Deadline-budgeted bounded ring-buffer channels:** `make-io-chan`,
     `io-chan-enqueue`, `io-chan-dequeue`, and `io-chan-close` enforce capacity
     (`1..16`), monotonic deadline expiry (`:io-chan/deadline-exhausted`),
     backpressure (`:io-chan/backpressure-full`), and closed-channel refusals
     (`:io-chan/closed`).
2. **`stdlib_poly_merge_reduce` (bounded 4-head library contracts):**
   - **Sorted-KV `merge-with` combinators:** `kv-validate-sorted`,
     `map-to-sorted-kv`, and `kv-merge-with` support `:add`, `:max`,
     `:right-wins`, `:left-wins`, and `:conflict-refuse` over strictly
     key-sorted KV pairs (`<= 32`).
   - **Typed sets & set reduce:** `make-typed-set`, `typed-set-invariant-valid?`,
     `typed-set-union`, `typed-set-intersection`, `typed-set-difference`,
     `typed-set-reduce`, and `typed-set-reduce-join` preserve sorted uniqueness
     and element homogeneity (`:i64`, `:string`, `:keyword`).
   - **Metadata descriptor envelope validator:** `validate-meta-descriptor`
     checks closed keys `#{:doc :since :capability :pure? :deprecated?}` and
     rejects ambient/wildcard capability grants or impure/pure inconsistencies.
   - **Bounded pair & sequence helpers:** `pair-make`, `pair-fst`, `pair-snd`,
     `pair-swap`, `pair-map-i64`, `seq-map-bounded`, and `seq-fold-bounded`.

   > **Honest scope boundary:** `stdlib_poly_merge_reduce` provides bounded
   > (`<= 32`) Amu-native library contracts verified on `amu 82e89490`. They are
   > intentionally distinct from compiler frontend syntax heads and type-variable
   > inference tracked as `:not-yet-implemented` in
   > [`lang/surface-status.edn`](../../lang/surface-status.edn)
   > (`:merge-with-head`, `:reduce-over-typed-set`, `:declaration-metadata`,
   > `:element-type-polymorphism`).

3. **`stdlib_capability_net_http` (Green-Cross HTTP/HTTPS policy engine):**
   - Default `egress-mode :off` refuses all requests (`:net/egress-denied`).
   - Enforces HTTPS-only for external hosts while admitting plain `http` only on
     verified loopback hosts when `allow-loopback-http` is explicitly enabled.
   - Classifies and blocks SSRF targets (`127.0.0.0/8`, `10.0.0.0/8`,
     `172.16.0.0/12`, `192.168.0.0/16`, `169.254.0.0/16` including
     `169.254.169.254`, `::1`, `fc00::/7`, `fe80::/10`, `::ffff:*`), forbidden
     `*.gftd.*` domains, and forbidden port `8788`.
   - Enforces `ADR-0093` redaction (`[REDACTED:ADR-0093]`) on sensitive headers
     (`Authorization`, `Cookie`, `Set-Cookie`, `X-Api-Key`,
     `Proxy-Authorization`) and rejects CR/LF/NUL header injection.

## 2. Live non-blocking host I/O executor (`tools/kotoba-async-io-host.mts`)

[`tools/kotoba-async-io-host.mts`](../../tools/kotoba-async-io-host.mts) enforces
the host-side capability runtime over real `node:fs/promises`, `node:http` /
`node:https`, and `AbortController` / `AbortSignal.timeout`:

- **Default egress off (`E_CAP_EGRESS_DENIED`):** any network call with
  `egress !== "allowlisted"` fails closed *before* opening any socket.
- **SSRF & forbidden target guards (`E_CAP_SSRF_BLOCKED`, `E_CAP_FORBIDDEN_HOST`,
  `E_CAP_INSECURE_SCHEME`):** blocks metadata IP `169.254.169.254`, RFC1918
  ranges, IPv6 ULA (`fc00::/7`), IPv6 link-local (`fe80::/10`), IPv4-mapped
  IPv6 (`::ffff:*` in dotted or hex form), `file://`, `ftp://`, unlisted
  loopback, `*.gftd.*`, and port `8788`.
- **Canonical `realpath` FS confinement (`E_CAP_PATH_ESCAPE`):** `capFsReadFile`,
  `capFsWriteFile`, and `capFsStat` verify `lstat` + `realpath` across every
  path component, rejecting `../` traversal, backslashes, NUL bytes, and live or
  dangling symlink escapes outside `fsRoot`.
- **Structured-concurrency nursery (`runAsyncIoNursery`):** executes concurrent
  async tasks under an `AbortController` deadline budget with fail-fast sibling
  cancellation (`E_CAP_ABORTED` / `E_CAP_TIMEOUT`) and emits deterministic
  DAG-CBOR + SHA-256 + CIDv1 receipts with `secretsExposed: 0`.

## 3. Running verification locally

Run all live async host I/O tests, conformance matrix runner, and all 24 native
Amu suites:

```text
node tools/kotoba-async-io-host.mts --self-test --json
node --test tools/kotoba-async-io-host.test.mts tools/kotoba-conformance-runner.test.mts
node tools/kotoba-conformance-runner.mts --dry-run
python3 -I scripts/native_check.py --work /tmp/kotoba-w27-native
```

## Related references

- [Effect and runtime authority](../lang/logic-authority.md)
- [DefCID / KSL2 package registry](./package-registry-ksl2.md)
- [Canonical formatter & linter](./formatter-linter.md)
- [LSP setup & diagnostics](./lsp-setup.md)
- [Maturity and comparison](../maturity.md)
- [Documentation authority map](../authority-map.edn)
