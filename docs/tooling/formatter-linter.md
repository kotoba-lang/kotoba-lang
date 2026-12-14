# Kotoba Canonical Formatter, Static Linter & Diagnostic Code Registry

This guide documents Kotoba's deterministic **canonical S-expression formatter,
static capability/effect/hygiene linter, and stable diagnostic code registry**
(`KOTOBA-1045`, `KOTOBA-988`, `ADR-2608130100`, `ADR-0093`). It covers the
dual-verified implementation:

- **Host tooling CLI & test suite (Node 26 native TypeScript):**
  [`tools/kotoba-fmt-lint.mts`](../../tools/kotoba-fmt-lint.mts) and
  [`tools/kotoba-fmt-lint.test.mts`](../../tools/kotoba-fmt-lint.test.mts).
- **Pure-Kotoba Amu-native validator & conformance suite:**
  [`native/src/kotoba/lang/diag_lint_rules.kotoba`](../../native/src/kotoba/lang/diag_lint_rules.kotoba)
  and
  [`native/test/kotoba/lang/diag_lint_rules_test.kotoba`](../../native/test/kotoba/lang/diag_lint_rules_test.kotoba),
  registered in [`native/native.json`](../../native/native.json) and executed by
  the pinned Amu selfhost compiler via
  [`scripts/native_check.py`](../../scripts/native_check.py).

## Canonical S-expression formatting contract

`formatKotoba` provides a deterministic, strictly idempotent formatter
(`formatKotoba(formatKotoba(src)) === formatKotoba(src)`) designed for lossless
round-tripping over `.kotoba` modules:

1. **Consistent 2-space body indentation:** special and binding forms (`defn`,
   `defn-`, `def`, `def-`, `let`, `letfn`, `loop`, `match`, `if`, `cond`, `do`,
   `module`, `ns`, `fn`, `try`, `catch`) indent child lines by 2 spaces relative
   to their opening delimiter; vector/map bindings align to the first element on
   the opening line.
2. **Comment & string-literal safety:** line comments (`;`, `;;`) and nested
   block comments (`#| ... |#`) are preserved intact, and contents inside string
   literals (`"..."`, including multiline strings and escape sequences) are
   never rewritten.
3. **Whitespace & line-ending normalization:** CRLF/CR line endings normalize to
   LF, trailing horizontal whitespace is stripped outside string literals,
   consecutive blank lines collapse to at most one, and non-empty files end with
   a single trailing newline.

## Stable diagnostic code registry (`KTB-L001`..`KTB-L008`)

Every diagnostic emitted by `--lint --json` and `--check --json` aligns with
Kotoba's [LSP setup and diagnostics guide](./lsp-setup.md) and carries:

- `code` (`"KTB-L001"`..`"KTB-L008"`)
- `severity` (`"error"` | `"warn"` | `"info"`) and `lspSeverity` (`1` | `2` | `3`)
- `range: { start: { line, character }, end: { line, character } }` (0-based LSP coordinates)
- `message`, `hint`, `source: "kotoba-fmt-lint"`, and `file`

Both [`tools/kotoba-fmt-lint.mts`](../../tools/kotoba-fmt-lint.mts) and
[`native/src/kotoba/lang/diag_lint_rules.kotoba`](../../native/src/kotoba/lang/diag_lint_rules.kotoba)
enforce identical code, severity, LSP severity, and category mappings:

| Code | Pure-Kotoba Rule Key | Severity | LSP | Category | Rule |
|---|---|---|---:|---|---|
| `KTB-L001` | `:ktb/l001-unbalanced-delimiter` | `error` | `1` | `syntax` | Unbalanced `()` / `[]` / `{}` delimiter, unclosed string literal, or unterminated `#\|...\|#` block comment |
| `KTB-L002` | `:ktb/l002-duplicate-top-level-def` | `error` | `1` | `hygiene` | Duplicate top-level `defn` / `defn-` / `def` / `def-` symbol in the same module |
| `KTB-L003` | `:ktb/l003-undeclared-capability` | `error` | `1` | `capability` | Undeclared `:io`, `:fs`, `:net`, `:exec`, or `:ipc` effect usage without `(:capabilities [...])` or an explicit capability/grant parameter, or any forbidden `:ambient/*` / wildcard grant (`ADR-2608130100`) |
| `KTB-L004` | `:ktb/l004-ambient-secret-literal` | `error` | `1` | `security` | Ambient secret literal pattern (PEM private key header or token-like credential literal; violates `ADR-0093`) |
| `KTB-L005` | `:ktb/l005-non-canonical-formatting` | `info` | `3` | `format` | Non-canonical formatting drift (`--check` fails with exit code 1 until formatted) |
| `KTB-L006` | `:ktb/l006-empty-defn-or-dead-form` | `warn` | `2` | `hygiene` | Empty/missing `defn`/`defn-` body, discarded inert pure literal, or unreachable trailing form after unconditional `throw` |
| `KTB-L007` | `:ktb/l007-legacy-fallback-or-script-marker` | `error` | `1` | `policy` | Unsafe legacy JVM/NBB/KBB/Node fallback annotation or forbidden `.sh`/`.mjs` inline script generation marker |
| `KTB-L008` | `:ktb/l008-excessive-nesting` | `warn` | `2` | `complexity` | Expression nesting depth exceeds static guardrail (default `32`, configurable via `--max-depth`) |

> **Honest scope boundary:** `tools/kotoba-fmt-lint.mts` is a fast, dependency-free
> host CLI/CI tool aligned with LSP diagnostic schemas, while
> `native/src/kotoba/lang/diag_lint_rules.kotoba` verifies the core registry,
> severity mapping, delimiter balance, capability denylist, and secret/policy
> rules natively inside the pinned Amu selfhost compiler. Whole-program type-directed
> lint rules and live editor quick-fix code actions remain incremental tracks
> alongside [`docs/tooling/lsp-setup.md`](./lsp-setup.md).

## Running the formatter and linter

### 1. Node 26 TypeScript CLI & corpus tests

```text
# Format to stdout or in-place
node tools/kotoba-fmt-lint.mts --format path/to/file.kotoba
node tools/kotoba-fmt-lint.mts --format --write path/to/file.kotoba

# Verify canonical formatting (exit 1 on KTB-L005 drift or KTB-L001 syntax error)
node tools/kotoba-fmt-lint.mts --check --json native/src/kotoba/lang/diag_lint_rules.kotoba

# Static capability/effect/hygiene lint with LSP-aligned JSON output
node tools/kotoba-fmt-lint.mts --lint --json native/src/kotoba/lang/diag_lint_rules.kotoba
node tools/kotoba-fmt-lint.mts --lint --json native/src/kotoba/lang/

# Inspect stable diagnostic code registry
node tools/kotoba-fmt-lint.mts --registry --json

# Run unit tests + full native/src/kotoba/lang/ corpus verification
node --test tools/kotoba-fmt-lint.test.mts
```

### 2. Pure-Kotoba Amu-native conformance suite

Run the pinned Amu selfhost compiler check and execution across all native
suites (including `diag_lint_rules_test.kotoba`):

```text
python3 -I scripts/native_check.py --work "$(mktemp -d)"
```

## Related references

- [LSP setup and diagnostics guide](./lsp-setup.md)
- [DefCID / KSL2 package registry & supply-chain verifier](./package-registry-ksl2.md)
- [Tooling reference](../reference/tooling.md)
- [Generated diagnostics reference](../generated/diagnostics.md)
- [Documentation authority map](../authority-map.edn)
