# Kotoba LSP setup and diagnostics guide

This guide explains how to connect an editor to Kotoba's Language Server Protocol
(LSP) substrate, inspect capability-safe diagnostics, and map diagnostic codes
back to the normative language authorities.

## Architecture and trust boundary

Kotoba splits editor tooling into portable, capability-scoped layers so that
opening an untrusted `.kotoba` repository never executes arbitrary build scripts
or host commands:

- **`kotoba-lang/lsp`** owns the pure LSP data contract (positions, ranges,
  diagnostics, completion items, hover payloads, and symbol indices).
- **`kotoba-lang/lsp-rpc`** owns JSON-RPC 2.0 `Content-Length` framing over a
  host-injected transport stream (`stdin`/`stdout` or local IPC) with no ambient
  filesystem or network authority.
- **`kotoba-lang/fmt`** and **`kotoba-lang/lint` / `kotoba-lang/lint-kotoba`**
  provide deterministic formatting and static checks over bounded source inputs.
- **Bounded admission** follows [`lang/surface-status.edn`](../../lang/surface-status.edn)
  (`:max-source-bytes` 8 MiB aggregate, `:max-definition-source-bytes` 1 MiB per
  top-level form, `:max-reader-depth` 512, zero guest macros, zero ambient I/O).

> **Honest scope boundary:** `lsp` and `lsp-rpc` are `M6` contract substrates
> (recorded in [`docs/lang/coverage.edn`](../lang/coverage.edn)). Prebuilt
> third-party editor marketplace extensions and an exhaustive compiler
> diagnostic catalog remain incremental engineering tracks; verify available
> subcommands on your installed binary with `kotoba --help`.

## Prerequisites

1. Install a verified `kotoba` release (see [Getting started](../getting-started.md)
   and [Release binding](../generated/release.md)).
2. Verify the installed selfhost seed and CLI contract:

   ```text
   kotoba --help
   kotoba selfhost check --json
   ```

3. Identify your project root using one of Kotoba's root markers:
   `kotoba.edn`, `native/native.json`, or `.git`.

## Editor configuration

All editor integrations launch the language server over stdio JSON-RPC with an
explicit workspace root and read-only default authority.

### Neovim (`vim.lsp.config` / `nvim-lspconfig`)

```lua
-- Requires Neovim 0.11+ (or adapt to lspconfig.configs for earlier versions)
vim.filetype.add({
  extension = {
    kotoba = "kotoba",
  },
})

vim.lsp.config("kotoba_lsp", {
  cmd = { "kotoba", "lsp", "--stdio" },
  filetypes = { "kotoba" },
  root_markers = { "kotoba.edn", "native/native.json", ".git" },
  settings = {
    kotoba = {
      diagnostics = { enabled = true },
      format = { enabled = true },
      capabilityMode = "read-only",
    },
  },
})

vim.lsp.enable("kotoba_lsp")
```

### Helix (`~/.config/helix/languages.toml`)

```toml
[language-server.kotoba-lsp]
command = "kotoba"
args = ["lsp", "--stdio"]

[[language]]
name = "kotoba"
scope = "source.kotoba"
file-types = ["kotoba"]
roots = ["kotoba.edn", "native/native.json", ".git"]
language-servers = ["kotoba-lsp"]
comment-token = ";"
indent = { tab-width = 2, unit = "  " }
```

### VS Code (`settings.json` with a generic stdio LSP client)

Until a dedicated signed VS Code marketplace extension is published, configure a
generic stdio LSP client extension (or local workspace task) pointing at the
installed `kotoba` executable:

```json
{
  "files.associations": {
    "*.kotoba": "clojure"
  },
  "kotoba.lsp.command": "kotoba",
  "kotoba.lsp.args": ["lsp", "--stdio"],
  "kotoba.lsp.capabilityMode": "read-only"
}
```

### Emacs (`eglot`)

```elisp
(with-eval-after-load 'eglot
  (add-to-list 'auto-mode-alist '("\\.kotoba\\'" . lisp-data-mode))
  (add-to-list 'eglot-server-programs
               '(lisp-data-mode . ("kotoba" "lsp" "--stdio"))))
```

## Working with diagnostics

Kotoba distinguishes **stable contract diagnostic codes** from informational
message wording. Machine-readable codes live in
[`lang/diagnostics.edn`](../../lang/diagnostics.edn) and are projected to the
[generated diagnostics reference](../generated/diagnostics.md).

### Common diagnostic categories and recovery

| Code / Phase | Meaning | Recovery |
|---|---|---|
| `:command/unknown`, `:contract/invalid` (`cli`) | CLI subcommand or flag is outside `lang/cli.edn` | Check the [generated CLI reference](../generated/cli.md) or run `kotoba --help`. |
| `:version/unsupported`, `:version/removed` (`compatibility`) | Requested language profile or package contract is unknown or retired | Pin a supported profile listed in `lang/version-policy.edn` (currently profile 6, package contract 1). |
| `:kotoba.error/ambient-forbidden` (`frontend`) | Source uses a forbidden ambient head (e.g., `load-string`, `defmacro`, host interop `.` / `new`) | Replace with pure canonical `.kotoba` forms or an explicitly declared capability import (`docs/lang/capability-values.md`). |
| `:kotoba.error/numeric-type-mismatch` (`typecheck`) | Mixed `:i64` / `:f64` / `:f32` operands without explicit conversion | Use explicit checked/rounded conversions named in [`lang/surface-status.edn`](../../lang/surface-status.edn). |
| `:docs/link-missing`, `:docs/profile-version-drift` (`documentation`) | Documentation links or profile authorities drifted | Run the documentation integrity gate and reconcile authorities in [`docs/authority-map.edn`](../authority-map.edn). |

### CLI fallback for batch verification

When inspecting diagnostics in CI or outside an editor, run the native compiler
check directly with a pinned source lock:

```text
kotoba selfhost check --json
kotoba wasm safe-policy app.kotoba
python3 -I scripts/native_check.py --work "$(mktemp -d)"
```

## Troubleshooting

- **Server fails to start:** confirm `kotoba` is on `PATH` and verify its digest
  against [`docs/generated/release.md`](../generated/release.md).
- **Capability denial on workspace open:** Kotoba denies ambient writes and
  network egress by default. Confirm your editor passes only the intended
  workspace root and never requests wildcard grants (`*`).
- **Stale diagnostics after editing multi-module sources:** regenerate the lock
  file (`scripts/native_lock.py` or `kotoba lock`) so Definition CIDs match the
  edited `.kotoba` sources.

## Related references

- [Tooling reference](../reference/tooling.md)
- [Generated diagnostics reference](../generated/diagnostics.md)
- [Generated CLI reference](../generated/cli.md)
- [Maturity and comparison](../maturity.md)
