# Kotoba documentation and language maturity

This assessment compares Kotoba with the documentation products provided by
Rust, Go, and Deno. It is a roadmap, not a claim that those ecosystems have the
same language goals.

Comparison baselines: [Rust documentation bookshelf](https://doc.rust-lang.org/stable/),
[Go documentation and specification index](https://go.dev/doc/), and
[Deno runtime documentation](https://docs.deno.com/runtime/).

## Comparison

| Capability | Rust / Go / Deno baseline | Kotoba now | Status |
|---|---|---|---|
| one stable documentation entrance | integrated documentation portals | [`docs/README.md`](README.md) plus the generated public landing page | implemented |
| first-run learning path | install, tutorial/tour, runnable examples | [getting started](getting-started.md) and checked examples | implemented, narrow |
| language reference | comprehensive syntax and semantic reference | reader map plus semantics SSoT, grammar, surface matrix | implemented, partial |
| executable specification | conformance suites and implementation tests | machine grammar plus positive, negative, type, capability, identity, and adversarial fixtures | strong bounded slice |
| standard-library reference | searchable per-symbol API pages | generated bounded-core symbol reference plus Amu native UTF-8/text, bounded collection, and capability-I/O conformance modules (`native/src/kotoba/lang/`) | implemented, bounded |
| command reference | generated, per-command CLI documentation | generated from `lang/cli.edn` | implemented |
| diagnostics | stable codes with searchable explanations | generated bounded contract registry plus diagnostic workflow in [LSP setup & diagnostics](tooling/lsp-setup.md); compiler/host coverage remains incomplete | implemented, bounded |
| versions and releases | docs bound to shipped versions | signed `v0.7.0` `darwin-arm64` release envelope (`lang/docs-release.edn`, 536 tests / 8,580 assertions) plus verified `x86_64-linux` native compiler/CID-parity/CI observation evidence ([Linux cloud observation](evidence/native-site-linux-cloud-20261105.json), [cross-host 7-pair CID parity](evidence/native-surface-seven-hosts-20261029.json), required `ubuntu-24.04` PR check `site-release-observation`); signed `x86_64-linux` release envelope remains a separate promotion gate | darwin-arm64 released; x86_64-linux verified (envelope pending) |
| editor experience | installable LSP/editor guides | LSP/LSP-RPC substrate plus [end-user LSP setup & diagnostics guide](tooling/lsp-setup.md); signed marketplace plugins remain open | implemented, bounded |
| discoverability | searchable, link-checked public site | generated landing page embeds a local reference search index | implemented, bounded corpus |

## Maturity axes

Do not collapse these into one score:

- **Contract maturity** records whether machine authorities, conformance, and
  compatibility policy exist. The current profile track calls this M6.
- **Documentation-product maturity** records whether a new user can learn,
  look up, troubleshoot, and select the correct released version.
- **Engineering readiness** is the measured repository/reliability model under
  [`docs/system-dynamics/`](system-dynamics/kotoba-lang-maturity.md) and the
  canonical `.mts` stack maturity OSDK model under
  [`docs/stack-maturity-osdk/`](stack-maturity-osdk/README.ja.md), which
  explicitly separates controllable Engineering Readiness from external-world /
  `requiresOwner` gates.
- **Operational maturity** requires release history, production observations,
  incident response, and SLO evidence.
- **Ecosystem maturity** requires external users, packages, integrations,
  support history, and adoption evidence.

The contract M6 label is therefore not equivalent to “as mature as Rust, Go,
or Deno.”

## Documentation-product scale

| Stage | Exit condition | Current |
|---|---|---|
| D0 inventory | existing authorities and gaps are named | complete |
| D1 routes | learn/use/implement/evaluate each has one start page | complete |
| D2 reference | getting started, language, tooling, package, and stdlib routes exist | complete for bounded surface |
| D3 executable integrity | checked documents resolve links and authority/profile drift fails a gate | complete |
| D4 public portal | generated public page exposes the routes without restating the spec | implemented; deployment is a separate operational check |
| D5 release-bound docs | every public page names a shipped implementation/profile pair; CLI/API/diagnostics are generated and searchable | complete for v0.7.0 / profile 6 on `darwin-arm64`; `x86_64-linux` verified native compiler/CID-parity/CI evidence is bound below while its signed release envelope remains pending promotion |
| D6 external validation | task-based user tests, localization, accessibility and search telemetry drive revisions | protocol and automation complete; **external-world / `requiresOwner` observations pending** (`>= 3` external users required) |

## Verified cross-platform evidence (`darwin-arm64` + `x86_64-linux`)

| Platform | Evidence class | Recorded artifacts & verification boundary |
|---|---|---|
| `darwin-arm64` | Signed release envelope (`v0.7.0`, profile 6, package contract 1) | [`lang/docs-release.edn`](../lang/docs-release.edn) (`commit 6d2ad543f483`, 536 tests / 8,580 assertions, verified Ed25519 envelope) + required `macos-latest` PR gate [`native-typed.yml`](../.github/workflows/native-typed.yml). |
| `x86_64-linux` | Verified native compiler, cross-host Definition CID parity, and required Linux PR observation | [`docs/evidence/native-site-linux-cloud-20261105.json`](evidence/native-site-linux-cloud-20261105.json) (189/189 verified files, 52 producer closures, 119 page checks, 4 native checks, `cljkInvoked: false`, compiler SHA-256 `ccc1bf43…0e3`, Actions run `41971823396`), [`docs/evidence/native-surface-seven-hosts-20261029.json`](evidence/native-surface-seven-hosts-20261029.json) (7/7 sugar/pure/control Definition CID matches across `x86_64-linux`, `aarch64-linux`, and `aarch64-macos`, x86 image SHA-256 `1a48ce7e…05c`), and required `ubuntu-24.04` PR gate [`native-site-release-observation.yml`](../.github/workflows/native-site-release-observation.yml). A signed `v0.7.0` `x86_64-linux` release envelope in `lang/docs-release.edn` has not yet been minted and is not inferred from observation evidence. |

## Next maturity gates

1. Mint and sign a profile-6 release envelope for `x86_64-linux` (and
   additional platforms) to promote existing verified observation evidence in
   `lang/docs-release.edn`; do not infer signed release admission from
   `darwin-arm64` or observation-only runs alone.
2. Extend the bounded diagnostic registry as compiler and host codes become
   stable; never infer exhaustive coverage from the initial registry.
3. Run the four tasks in [`user-validation.edn`](user-validation.edn) with at
   least three external users (`requiresOwner` / external-world gate);
   automated and agent-proxy results cannot close D6.
4. Add localization and privacy-preserving search/task telemetry only after its
   collection and retention policy is explicit.

Run `kbb --backend sci scripts/generate-docs-reference.cljk --check` and
`kbb --backend sci scripts/check-docs.cljk` to verify the generated-reference contract.
