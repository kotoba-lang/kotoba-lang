#!/usr/bin/env node
// Canonical S-Expression Formatter, Static Capability/Effect Linter &
// Stable Diagnostic Code Registry for Kotoba (KOTOBA-1045, KOTOBA-988).
//
// Pure Node 26 native TypeScript (.mts): zero external npm dependencies,
// zero ambient authority, LSP-aligned structured diagnostics.
//
// Usage:
//   node tools/kotoba-fmt-lint.mts --format <file.kotoba>
//   node tools/kotoba-fmt-lint.mts --format --write <file.kotoba>
//   node tools/kotoba-fmt-lint.mts --check [--json] <file-or-dir...>
//   node tools/kotoba-fmt-lint.mts --lint [--json] [--strict] [--max-depth 32] <file-or-dir...>
//   node tools/kotoba-fmt-lint.mts --registry [--json]
//   node --test tools/kotoba-fmt-lint.test.mts

import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { extname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

export const KOTOBA_FMT_LINT_SCHEMA = "kotoba.fmt-lint.report.v1";
export const KOTOBA_DIAG_REGISTRY_SCHEMA = "kotoba.diag-registry.v1";
export const DIAGNOSTIC_SOURCE = "kotoba-fmt-lint";
export const DEFAULT_MAX_NESTING_DEPTH = 32;

export type DiagnosticCode =
  | "KTB-L001"
  | "KTB-L002"
  | "KTB-L003"
  | "KTB-L004"
  | "KTB-L005"
  | "KTB-L006"
  | "KTB-L007"
  | "KTB-L008";

export type DiagnosticSeverity = "error" | "warn" | "info";
export type LspDiagnosticSeverity = 1 | 2 | 3;

export type DiagnosticCategory =
  | "syntax"
  | "hygiene"
  | "capability"
  | "security"
  | "format"
  | "policy"
  | "complexity";

export interface LspPosition {
  readonly line: number;
  readonly character: number;
}

export interface LspRange {
  readonly start: LspPosition;
  readonly end: LspPosition;
}

export interface DiagnosticRegistryEntry {
  readonly code: DiagnosticCode;
  readonly kotobaKey: string;
  readonly severity: DiagnosticSeverity;
  readonly lspSeverity: LspDiagnosticSeverity;
  readonly category: DiagnosticCategory;
  readonly title: string;
  readonly description: string;
  readonly defaultHint: string;
}

export interface LintDiagnostic {
  readonly code: DiagnosticCode;
  readonly severity: DiagnosticSeverity;
  readonly lspSeverity: LspDiagnosticSeverity;
  readonly range: LspRange;
  readonly message: string;
  readonly hint: string;
  readonly source: typeof DIAGNOSTIC_SOURCE;
  readonly file?: string;
}

export interface LintOptions {
  readonly file?: string;
  readonly maxNestingDepth?: number;
  readonly includeFormatDrift?: boolean;
}

export interface FileLintResult {
  readonly file: string;
  readonly ok: boolean;
  readonly errorCount: number;
  readonly warnCount: number;
  readonly infoCount: number;
  readonly formatted: boolean;
  readonly diagnostics: readonly LintDiagnostic[];
}

export interface BatchLintReport {
  readonly schema: typeof KOTOBA_FMT_LINT_SCHEMA;
  readonly mode: "lint" | "check" | "format";
  readonly ok: boolean;
  readonly filesChecked: number;
  readonly errorCount: number;
  readonly warnCount: number;
  readonly infoCount: number;
  readonly diagnostics: readonly LintDiagnostic[];
  readonly files: readonly FileLintResult[];
}

// ── Stable Diagnostic Code Registry (parity with native diag_lint_rules.kotoba)

export function severityToLspCode(severity: DiagnosticSeverity): LspDiagnosticSeverity {
  if (severity === "error") return 1;
  if (severity === "warn") return 2;
  return 3;
}

export const DIAGNOSTIC_REGISTRY: readonly DiagnosticRegistryEntry[] = [
  {
    code: "KTB-L001",
    kotobaKey: ":ktb/l001-unbalanced-delimiter",
    severity: "error",
    lspSeverity: 1,
    category: "syntax",
    title: "Unbalanced delimiter or unclosed string/comment",
    description:
      "Opening and closing delimiters (), [], {} must match and every string literal or #|...|# block comment must terminate before EOF.",
    defaultHint: "Balance matching (), [], {} delimiters and close all string literals and block comments.",
  },
  {
    code: "KTB-L002",
    kotobaKey: ":ktb/l002-duplicate-top-level-def",
    severity: "error",
    lspSeverity: 1,
    category: "hygiene",
    title: "Duplicate top-level symbol definition",
    description:
      "A module must not define the same top-level defn/defn-/def/def- symbol more than once.",
    defaultHint: "Rename or consolidate duplicate top-level definitions within the module.",
  },
  {
    code: "KTB-L003",
    kotobaKey: ":ktb/l003-undeclared-capability",
    severity: "error",
    lspSeverity: 1,
    category: "capability",
    title: "Undeclared or forbidden capability/effect usage",
    description:
      "Operations targeting :io, :fs, :net, :exec, or :ipc require an explicit module (:capabilities [...]) declaration or an explicit capability/grant/envelope parameter; ambient and wildcard capabilities are unconditionally denied (ADR-2608130100).",
    defaultHint:
      "Declare the least-privilege capability in (:capabilities [...]) or accept an explicit capability grant parameter; remove any :ambient/* or wildcard grant.",
  },
  {
    code: "KTB-L004",
    kotobaKey: ":ktb/l004-ambient-secret-literal",
    severity: "error",
    lspSeverity: 1,
    category: "security",
    title: "Ambient secret literal pattern (ADR-0093)",
    description:
      "Private key PEM headers and token-like credential literals must never be embedded directly in Kotoba source code.",
    defaultHint:
      "Move credentials to an ADR-0093 Credential Card / host keystore handle (:net/credential-card) and remove the literal from source.",
  },
  {
    code: "KTB-L005",
    kotobaKey: ":ktb/l005-non-canonical-formatting",
    severity: "info",
    lspSeverity: 3,
    category: "format",
    title: "Non-canonical formatting drift",
    description:
      "Source text diverges from canonical Kotoba S-expression formatting (2-space body indentation, normalized spacing, no trailing whitespace, single trailing newline).",
    defaultHint: "Run 'node tools/kotoba-fmt-lint.mts --format --write <file>' to normalize formatting.",
  },
  {
    code: "KTB-L006",
    kotobaKey: ":ktb/l006-empty-defn-or-dead-form",
    severity: "warn",
    lspSeverity: 2,
    category: "hygiene",
    title: "Empty/missing defn body or trailing dead form",
    description:
      "Every defn/defn- must provide a body expression after its parameter vector, and blocks must not discard inert pure literals or keep unreachable forms after an unconditional throw.",
    defaultHint:
      "Provide a concrete body expression for defn/defn- and remove unused pure literal statements or unreachable trailing forms.",
  },
  {
    code: "KTB-L007",
    kotobaKey: ":ktb/l007-legacy-fallback-or-script-marker",
    severity: "error",
    lspSeverity: 1,
    category: "policy",
    title: "Unsafe legacy fallback annotation or forbidden .sh/.mjs marker",
    description:
      "Kotoba selfhost sources must not declare silent legacy JVM/NBB/KBB/Node fallbacks or inline .sh/.mjs script generation markers.",
    defaultHint:
      "Remove unsafe legacy fallback annotations and replace any .sh/.mjs generation marker with pure Kotoba or typed TypeScript/Rust tooling.",
  },
  {
    code: "KTB-L008",
    kotobaKey: ":ktb/l008-excessive-nesting",
    severity: "warn",
    lspSeverity: 2,
    category: "complexity",
    title: "Exceeds static expression nesting guardrail",
    description:
      "Deeply nested expressions reduce readability and reviewability; extract cohesive helper functions to stay within the static nesting guardrail.",
    defaultHint: "Extract inner branches into small private (defn- ...) helper functions.",
  },
] as const;

export const DIAGNOSTIC_CODES: readonly DiagnosticCode[] = DIAGNOSTIC_REGISTRY.map((e) => e.code);

const REGISTRY_BY_CODE = new Map<DiagnosticCode, DiagnosticRegistryEntry>(
  DIAGNOSTIC_REGISTRY.map((entry) => [entry.code, entry]),
);

export function getDiagnosticRegistryEntry(code: DiagnosticCode): DiagnosticRegistryEntry {
  const entry = REGISTRY_BY_CODE.get(code);
  if (!entry) {
    throw new Error(`Unknown diagnostic code: ${code}`);
  }
  return entry;
}

export function createDiagnostic(
  code: DiagnosticCode,
  range: LspRange,
  message: string,
  hint?: string,
  file?: string,
): LintDiagnostic {
  const entry = getDiagnosticRegistryEntry(code);
  const base: LintDiagnostic = {
    code,
    severity: entry.severity,
    lspSeverity: entry.lspSeverity,
    range,
    message,
    hint: hint ?? entry.defaultHint,
    source: DIAGNOSTIC_SOURCE,
    ...(file !== undefined ? { file } : {}),
  };
  return base;
}

// ── Tokenizer (Lossless with Exact 0-based LSP Positions) ───────────────────

export type TokenKind =
  | "open"
  | "close"
  | "string"
  | "line-comment"
  | "block-comment"
  | "reader-prefix"
  | "keyword"
  | "atom"
  | "newline"
  | "ws";

export interface Token {
  readonly kind: TokenKind;
  readonly text: string;
  readonly startOffset: number;
  readonly endOffset: number;
  readonly start: LspPosition;
  readonly end: LspPosition;
  readonly unterminated?: boolean;
}

const DELIM_CHARS = new Set(["(", ")", "[", "]", "{", "}"]);

function isWhitespaceChar(ch: string): boolean {
  return ch === " " || ch === "\t" || ch === "\f" || ch === "\v" || ch === ",";
}

function isLineBreakChar(ch: string): boolean {
  return ch === "\n" || ch === "\r";
}

function isTokenBoundary(ch: string): boolean {
  return (
    isWhitespaceChar(ch) ||
    isLineBreakChar(ch) ||
    DELIM_CHARS.has(ch) ||
    ch === '"' ||
    ch === ";"
  );
}

export function tokenizeKotoba(source: string): Token[] {
  const tokens: Token[] = [];
  const len = source.length;
  let i = 0;
  let line = 0;
  let col = 0;

  while (i < len) {
    const startOffset = i;
    const start: LspPosition = { line, character: col };
    const ch = source[i]!;

    // Newline (\r\n, \r, or \n)
    if (ch === "\r" || ch === "\n") {
      if (ch === "\r" && i + 1 < len && source[i + 1] === "\n") {
        i += 2;
      } else {
        i += 1;
      }
      line += 1;
      col = 0;
      tokens.push({
        kind: "newline",
        text: source.slice(startOffset, i),
        startOffset,
        endOffset: i,
        start,
        end: { line, character: col },
      });
      continue;
    }

    // Horizontal whitespace (spaces, tabs, commas treated as whitespace in Clojure/Kotoba)
    if (ch === " " || ch === "\t" || ch === "\f" || ch === "\v") {
      while (i < len) {
        const c = source[i]!;
        if (c === " " || c === "\t" || c === "\f" || c === "\v") {
          i += 1;
          col += 1;
        } else {
          break;
        }
      }
      tokens.push({
        kind: "ws",
        text: source.slice(startOffset, i),
        startOffset,
        endOffset: i,
        start,
        end: { line, character: col },
      });
      continue;
    }

    // Line comment ; ...
    if (ch === ";") {
      while (i < len && source[i] !== "\n" && source[i] !== "\r") {
        i += 1;
        col += 1;
      }
      tokens.push({
        kind: "line-comment",
        text: source.slice(startOffset, i),
        startOffset,
        endOffset: i,
        start,
        end: { line, character: col },
      });
      continue;
    }

    // Block comment #| ... |# (supports nested block comments)
    if (ch === "#" && i + 1 < len && source[i + 1] === "|") {
      i += 2;
      col += 2;
      let nest = 1;
      while (i < len && nest > 0) {
        const c = source[i]!;
        if (c === "#" && i + 1 < len && source[i + 1] === "|") {
          nest += 1;
          i += 2;
          col += 2;
        } else if (c === "|" && i + 1 < len && source[i + 1] === "#") {
          nest -= 1;
          i += 2;
          col += 2;
        } else if (c === "\r" || c === "\n") {
          if (c === "\r" && i + 1 < len && source[i + 1] === "\n") i += 2;
          else i += 1;
          line += 1;
          col = 0;
        } else {
          i += 1;
          col += 1;
        }
      }
      tokens.push({
        kind: "block-comment",
        text: source.slice(startOffset, i),
        startOffset,
        endOffset: i,
        start,
        end: { line, character: col },
        unterminated: nest > 0,
      });
      continue;
    }

    // String literal "..."
    if (ch === '"') {
      i += 1;
      col += 1;
      let closed = false;
      while (i < len) {
        const c = source[i]!;
        if (c === "\\") {
          if (i + 1 < len) {
            const next = source[i + 1]!;
            if (next === "\r" || next === "\n") {
              if (next === "\r" && i + 2 < len && source[i + 2] === "\n") i += 3;
              else i += 2;
              line += 1;
              col = 0;
            } else {
              i += 2;
              col += 2;
            }
          } else {
            i += 1;
            col += 1;
          }
          continue;
        }
        if (c === '"') {
          i += 1;
          col += 1;
          closed = true;
          break;
        }
        if (c === "\r" || c === "\n") {
          if (c === "\r" && i + 1 < len && source[i + 1] === "\n") i += 2;
          else i += 1;
          line += 1;
          col = 0;
        } else {
          i += 1;
          col += 1;
        }
      }
      tokens.push({
        kind: "string",
        text: source.slice(startOffset, i),
        startOffset,
        endOffset: i,
        start,
        end: { line, character: col },
        unterminated: !closed,
      });
      continue;
    }

    // Set literal #{
    if (ch === "#" && i + 1 < len && source[i + 1] === "{") {
      i += 2;
      col += 2;
      tokens.push({
        kind: "open",
        text: "#{",
        startOffset,
        endOffset: i,
        start,
        end: { line, character: col },
      });
      continue;
    }

    // Reader prefixes: #_, #?@, #?, ~@, ', `, ~, @, ^
    if (ch === "#" && i + 1 < len && (source[i + 1] === "_" || source[i + 1] === "?")) {
      if (source[i + 1] === "?" && i + 2 < len && source[i + 2] === "@") {
        i += 3;
        col += 3;
      } else {
        i += 2;
        col += 2;
      }
      tokens.push({
        kind: "reader-prefix",
        text: source.slice(startOffset, i),
        startOffset,
        endOffset: i,
        start,
        end: { line, character: col },
      });
      continue;
    }

    if (ch === "~" && i + 1 < len && source[i + 1] === "@") {
      i += 2;
      col += 2;
      tokens.push({
        kind: "reader-prefix",
        text: "~@",
        startOffset,
        endOffset: i,
        start,
        end: { line, character: col },
      });
      continue;
    }

    if (ch === "'" || ch === "`" || ch === "~" || ch === "@" || ch === "^") {
      i += 1;
      col += 1;
      tokens.push({
        kind: "reader-prefix",
        text: ch,
        startOffset,
        endOffset: i,
        start,
        end: { line, character: col },
      });
      continue;
    }

    // Open delimiters (, [, {
    if (ch === "(" || ch === "[" || ch === "{") {
      i += 1;
      col += 1;
      tokens.push({
        kind: "open",
        text: ch,
        startOffset,
        endOffset: i,
        start,
        end: { line, character: col },
      });
      continue;
    }

    // Close delimiters ), ], }
    if (ch === ")" || ch === "]" || ch === "}") {
      i += 1;
      col += 1;
      tokens.push({
        kind: "close",
        text: ch,
        startOffset,
        endOffset: i,
        start,
        end: { line, character: col },
      });
      continue;
    }

    // Comma treated as whitespace separator
    if (ch === ",") {
      i += 1;
      col += 1;
      tokens.push({
        kind: "ws",
        text: ",",
        startOffset,
        endOffset: i,
        start,
        end: { line, character: col },
      });
      continue;
    }

    // Keyword or Atom
    while (i < len && !isTokenBoundary(source[i]!)) {
      i += 1;
      col += 1;
    }
    const text = source.slice(startOffset, i);
    tokens.push({
      kind: text.startsWith(":") ? "keyword" : "atom",
      text,
      startOffset,
      endOffset: i,
      start,
      end: { line, character: col },
    });
  }

  return tokens;
}

// ── AST Parser (For Static Analysis & Linting) ──────────────────────────────

export type SExprNode =
  | {
      readonly kind: "list" | "vector" | "map" | "set";
      readonly openText: string;
      readonly closeText: string;
      readonly items: readonly SExprNode[];
      readonly range: LspRange;
      readonly depth: number;
    }
  | {
      readonly kind: "atom" | "keyword" | "string";
      readonly text: string;
      readonly range: LspRange;
      readonly depth: number;
    };

export interface ParseResult {
  readonly forms: readonly SExprNode[];
  readonly tokens: readonly Token[];
  readonly syntaxDiagnostics: readonly LintDiagnostic[];
  readonly maxDepth: number;
}

function expectedCloser(openText: string): string {
  if (openText === "(") return ")";
  if (openText === "[") return "]";
  return "}";
}

function containerKind(openText: string): "list" | "vector" | "map" | "set" {
  if (openText === "(") return "list";
  if (openText === "[") return "vector";
  if (openText === "#{") return "set";
  return "map";
}

interface ParseFrame {
  readonly openToken: Token;
  readonly items: SExprNode[];
  readonly depth: number;
}

export function parseKotoba(source: string, file?: string): ParseResult {
  const tokens = tokenizeKotoba(source);
  const syntaxDiagnostics: LintDiagnostic[] = [];
  const rootForms: SExprNode[] = [];
  const stack: ParseFrame[] = [];
  let maxDepth = 0;

  const pushNode = (node: SExprNode): void => {
    if (stack.length > 0) {
      stack[stack.length - 1]!.items.push(node);
    } else {
      rootForms.push(node);
    }
  };

  for (const tok of tokens) {
    if (tok.kind === "ws" || tok.kind === "newline" || tok.kind === "line-comment" || tok.kind === "reader-prefix") {
      continue;
    }

    if (tok.kind === "block-comment") {
      if (tok.unterminated) {
        syntaxDiagnostics.push(
          createDiagnostic(
            "KTB-L001",
            { start: tok.start, end: tok.end },
            `Unterminated block comment '#|' starting at line ${tok.start.line + 1}, col ${tok.start.character + 1}.`,
            undefined,
            file,
          ),
        );
      }
      continue;
    }

    if (tok.kind === "string") {
      if (tok.unterminated) {
        syntaxDiagnostics.push(
          createDiagnostic(
            "KTB-L001",
            { start: tok.start, end: tok.end },
            `Unclosed string literal starting at line ${tok.start.line + 1}, col ${tok.start.character + 1}.`,
            undefined,
            file,
          ),
        );
      }
      pushNode({
        kind: "string",
        text: tok.text,
        range: { start: tok.start, end: tok.end },
        depth: stack.length,
      });
      continue;
    }

    if (tok.kind === "open") {
      const nextDepth = stack.length + 1;
      if (nextDepth > maxDepth) maxDepth = nextDepth;
      stack.push({ openToken: tok, items: [], depth: nextDepth });
      continue;
    }

    if (tok.kind === "close") {
      if (stack.length === 0) {
        syntaxDiagnostics.push(
          createDiagnostic(
            "KTB-L001",
            { start: tok.start, end: tok.end },
            `Unexpected closing delimiter '${tok.text}' with no matching opening delimiter.`,
            undefined,
            file,
          ),
        );
        continue;
      }
      const top = stack[stack.length - 1]!;
      const expected = expectedCloser(top.openToken.text);
      if (tok.text !== expected) {
        syntaxDiagnostics.push(
          createDiagnostic(
            "KTB-L001",
            { start: tok.start, end: tok.end },
            `Mismatched closing delimiter '${tok.text}': expected '${expected}' to close '${top.openToken.text}' opened at line ${top.openToken.start.line + 1}.`,
            undefined,
            file,
          ),
        );
        // Recover by popping if an ancestor matches; otherwise leave frame open.
        let matchIdx = -1;
        for (let k = stack.length - 2; k >= 0; k--) {
          if (expectedCloser(stack[k]!.openToken.text) === tok.text) {
            matchIdx = k;
            break;
          }
        }
        if (matchIdx >= 0) {
          while (stack.length > matchIdx) {
            const popped = stack.pop()!;
            pushNode({
              kind: containerKind(popped.openToken.text),
              openText: popped.openToken.text,
              closeText: tok.text,
              items: popped.items,
              range: { start: popped.openToken.start, end: tok.end },
              depth: popped.depth,
            });
          }
        }
        continue;
      }

      stack.pop();
      pushNode({
        kind: containerKind(top.openToken.text),
        openText: top.openToken.text,
        closeText: tok.text,
        items: top.items,
        range: { start: top.openToken.start, end: tok.end },
        depth: top.depth,
      });
      continue;
    }

    // keyword or atom
    pushNode({
      kind: tok.kind,
      text: tok.text,
      range: { start: tok.start, end: tok.end },
      depth: stack.length,
    });
  }

  // Any remaining unclosed openers
  for (const unclosed of stack) {
    const expected = expectedCloser(unclosed.openToken.text);
    syntaxDiagnostics.push(
      createDiagnostic(
        "KTB-L001",
        { start: unclosed.openToken.start, end: unclosed.openToken.end },
        `Unclosed delimiter '${unclosed.openToken.text}' opened at line ${unclosed.openToken.start.line + 1} (missing '${expected}').`,
        undefined,
        file,
      ),
    );
  }

  return { forms: rootForms, tokens, syntaxDiagnostics, maxDepth };
}

// ── Canonical S-Expression Formatter ────────────────────────────────────────

const BODY_INDENT_FORMS = new Set([
  "defn",
  "defn-",
  "def",
  "def-",
  "let",
  "letfn",
  "loop",
  "match",
  "if",
  "if-let",
  "when",
  "when-let",
  "cond",
  "condp",
  "case",
  "do",
  "module",
  "ns",
  "fn",
  "try",
  "catch",
  "finally",
  "result-match-of",
  "option-match-of",
]);

interface FormatFrame {
  readonly openText: string;
  readonly openCol: number;
  head: string | null;
  hasItemOnOpenLine: boolean;
  firstArgCol: number | null;
  tokensSeenInFrame: number;
  readonly openLineIndex: number;
}

function computeFrameIndent(frame: FormatFrame): number {
  if (frame.openText === "(") {
    if (frame.head !== null && BODY_INDENT_FORMS.has(frame.head)) {
      return frame.openCol + 2;
    }
    if (frame.firstArgCol !== null) {
      return frame.firstArgCol;
    }
    return frame.openCol + 2;
  }
  if (frame.openText === "#{") {
    return frame.hasItemOnOpenLine ? frame.openCol + 2 : frame.openCol + 2;
  }
  // '[' or '{': align vertically with first element on the opening line (+1), or +2 if opened on its own line
  return frame.hasItemOnOpenLine ? frame.openCol + 1 : frame.openCol + 2;
}

function splitTokensIntoLogicalLines(tokens: readonly Token[]): Token[][] {
  const lines: Token[][] = [[]];
  for (const tok of tokens) {
    if (tok.kind === "newline") {
      lines.push([]);
    } else {
      lines[lines.length - 1]!.push(tok);
    }
  }
  return lines;
}

function trimTrailingSpaces(text: string): string {
  let end = text.length;
  while (end > 0 && (text[end - 1] === " " || text[end - 1] === "\t")) {
    end -= 1;
  }
  return text.slice(0, end);
}

/**
 * Deterministic, idempotent canonical S-expression formatter for Kotoba.
 * Preserves all line and block comments and never rewrites inside string literals.
 */
export function formatKotoba(source: string): string {
  if (source.length === 0) return "";
  const tokens = tokenizeKotoba(source);
  const logicalLines = splitTokensIntoLogicalLines(tokens);

  const stack: FormatFrame[] = [];
  const outLines: string[] = [];
  let consecutiveBlanks = 0;

  for (let lineIdx = 0; lineIdx < logicalLines.length; lineIdx++) {
    const rawLineTokens = logicalLines[lineIdx]!;

    // Strip leading/trailing horizontal whitespace tokens
    let firstIdx = 0;
    while (firstIdx < rawLineTokens.length && rawLineTokens[firstIdx]!.kind === "ws") {
      firstIdx += 1;
    }
    let lastIdx = rawLineTokens.length - 1;
    while (lastIdx >= firstIdx && rawLineTokens[lastIdx]!.kind === "ws") {
      lastIdx -= 1;
    }

    // Blank line handling: collapse multiple blank lines to at most one, skip leading blank lines
    if (firstIdx > lastIdx) {
      if (outLines.length > 0 && consecutiveBlanks === 0) {
        outLines.push("");
        consecutiveBlanks += 1;
      }
      continue;
    }
    consecutiveBlanks = 0;

    const lineTokens = rawLineTokens.slice(firstIdx, lastIdx + 1);
    const firstTok = lineTokens[0]!;

    // Compute canonical indentation for this line
    let indentCols = 0;
    if (stack.length > 0) {
      const top = stack[stack.length - 1]!;
      if (firstTok.kind === "close" && expectedCloser(top.openText) === firstTok.text) {
        indentCols = top.openCol;
      } else {
        indentCols = computeFrameIndent(top);
      }
    }

    let lineOut = " ".repeat(indentCols);
    let col = indentCols;
    let prevSig: Token | null = null;
    let sawWsSincePrev = false;

    for (let k = 0; k < lineTokens.length; k++) {
      const tok = lineTokens[k]!;
      if (tok.kind === "ws") {
        sawWsSincePrev = true;
        continue;
      }

      // Determine canonical single-space separator before this token
      let needSpace = false;
      if (prevSig !== null) {
        if (tok.kind === "close") {
          needSpace = false;
        } else if (prevSig.kind === "open") {
          needSpace = false;
        } else if (prevSig.kind === "reader-prefix") {
          // Keep space after #_ only if user did not attach tightly? Canonical: no space after reader prefix
          needSpace = false;
        } else if (tok.kind === "line-comment" || tok.kind === "block-comment") {
          needSpace = true;
        } else if (sawWsSincePrev || prevSig.kind === "close" || tok.kind === "open") {
          needSpace = true;
        } else {
          needSpace = true;
        }
      }

      if (needSpace) {
        lineOut += " ";
        col += 1;
      }

      const tokenStartCol = col;

      // Update current top-of-stack metadata for tokens inside an open frame (excluding comments)
      if (
        stack.length > 0 &&
        tok.kind !== "line-comment" &&
        tok.kind !== "block-comment" &&
        tok.kind !== "close"
      ) {
        const parent = stack[stack.length - 1]!;
        if (parent.openLineIndex === lineIdx) {
          parent.hasItemOnOpenLine = true;
        }
        if (parent.openText === "(") {
          if (parent.tokensSeenInFrame === 0) {
            if (tok.kind === "atom" || tok.kind === "keyword") {
              parent.head = tok.text;
            }
          } else if (
            parent.tokensSeenInFrame === 1 &&
            parent.openLineIndex === lineIdx &&
            parent.firstArgCol === null
          ) {
            parent.firstArgCol = tokenStartCol;
          }
        }
        parent.tokensSeenInFrame += 1;
      }

      // Emit token text safely (never touch inside string literals; trim trailing spaces on line comments)
      let emittedText = tok.text;
      if (tok.kind === "line-comment") {
        emittedText = trimTrailingSpaces(tok.text);
      } else if (tok.kind === "block-comment") {
        // Normalize CRLF -> LF inside block comments without altering content
        emittedText = tok.text.replace(/\r\n?/g, "\n");
      }

      lineOut += emittedText;

      // Advance output column accurately (handling multiline strings & multiline block comments)
      const lastNl = emittedText.lastIndexOf("\n");
      if (lastNl >= 0) {
        col = emittedText.length - lastNl - 1;
      } else {
        col += emittedText.length;
      }

      // Push/pop delimiter stack
      if (tok.kind === "open") {
        stack.push({
          openText: tok.text,
          openCol: tokenStartCol,
          head: null,
          hasItemOnOpenLine: false,
          firstArgCol: null,
          tokensSeenInFrame: 0,
          openLineIndex: lineIdx,
        });
      } else if (tok.kind === "close") {
        if (stack.length > 0 && expectedCloser(stack[stack.length - 1]!.openText) === tok.text) {
          stack.pop();
        } else if (stack.length > 0) {
          // Best-effort recovery on mismatched closer
          for (let s = stack.length - 1; s >= 0; s--) {
            if (expectedCloser(stack[s]!.openText) === tok.text) {
              stack.length = s;
              break;
            }
          }
        }
      }

      prevSig = tok;
      sawWsSincePrev = false;
    }

    // Do not strip spaces inside the final line of a multiline string; otherwise trim trailing ws
    if (prevSig !== null && prevSig.kind === "string") {
      outLines.push(lineOut);
    } else {
      outLines.push(trimTrailingSpaces(lineOut));
    }
  }

  // Remove trailing blank lines
  while (outLines.length > 0 && outLines[outLines.length - 1] === "") {
    outLines.pop();
  }

  if (outLines.length === 0) return "";
  return outLines.join("\n") + "\n";
}

// ── Static Capability, Effect & Hygiene Linter (KTB-L001 .. KTB-L008) ───────

const EFFECT_CAP_DOMAINS = new Set(["io", "fs", "net", "exec", "ipc", "http", "egress", "host"]);
const CAP_CALL_HEADS = new Set([
  "typed-cap-call",
  "cap-call",
  "host-call",
  "effect-call",
  "perform",
  "invoke-cap",
]);
const DIRECT_EFFECT_PREFIXES = new Set(["io", "fs", "net", "exec", "ipc"]);

const CAP_PARAM_EXACT = new Set([
  "cap",
  "caps",
  "capability",
  "capabilities",
  "grant",
  "grants",
  "envelope",
  "cap-env",
  "cap-envelope",
  "policy",
  "io",
  "fs",
  "net",
  "exec",
  "ipc",
]);

const CAP_PARAM_SUFFIXES = ["-cap", "-caps", "-grant", "-grants", "-envelope", "-policy"];
const CAP_TYPE_KEYWORDS = new Set([
  ":capability",
  ":cap",
  ":grant",
  ":cap-envelope",
  ":io-cap",
  ":fs-cap",
  ":net-cap",
  ":exec-cap",
  ":ipc-cap",
]);

const FORBIDDEN_CAP_EXACT = new Set([
  ":ambient",
  ":ambient/all",
  ":ambient/fs",
  ":ambient/net",
  ":ambient/io",
  ":ambient/exec",
  ":ambient/ipc",
  ":cap/wildcard",
  ":*",
  ":all",
  ":fs/all",
  ":net/all",
  ":io/all",
  ":exec/all",
  ":ipc/all",
]);

const LEGACY_FALLBACK_HEADS = new Set([
  "fallback-to-jvm",
  "fallback-to-nbb",
  "fallback-to-kbb",
  "fallback-to-node",
  "fallback-to-c",
  "unsafe-fallback",
  "legacy-fallback",
  "emit-sh",
  "emit-bash",
  "emit-mjs",
  "gen-sh",
  "gen-shell",
  "gen-mjs",
  "write-sh",
  "write-mjs",
]);

const LEGACY_FALLBACK_KEYWORDS = new Set([
  ":unsafe/legacy-fallback",
  ":fallback/jvm",
  ":fallback/nbb",
  ":fallback/kbb",
  ":fallback/node",
  ":fallback/c",
  ":fallback/legacy",
]);

const RETURN_TYPE_KEYWORDS = new Set([
  ":i64",
  ":i32",
  ":u64",
  ":f64",
  ":f32",
  ":bool",
  ":string",
  ":keyword",
  ":document",
  ":bytes",
  ":vector-i64",
  ":unit",
  ":void",
  ":any",
]);

interface SecretPattern {
  readonly label: string;
  readonly regex: RegExp;
}

const SECRET_PATTERNS: readonly SecretPattern[] = [
  {
    label: "PEM private key header",
    regex: /-----BEGIN (?:[A-Z0-9 ]+ )?PRIVATE KEY-----/,
  },
  {
    label: "GitHub access token literal",
    regex: /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9_]{20,}\b|\bgithub_pat_[A-Za-z0-9_]{22,}\b/,
  },
  {
    label: "API secret key literal (sk-...)",
    regex: /\bsk-(?:proj-|ant-|live-|test-)?[A-Za-z0-9_-]{20,}\b/,
  },
  {
    label: "AWS access key ID literal",
    regex: /\bAKIA[0-9A-Z]{16}\b/,
  },
  {
    label: "Slack token literal",
    regex: /\bxox[baprs]-[A-Za-z0-9-]{10,}\b/,
  },
  {
    label: "JWT Bearer token literal",
    regex: /\bBearer\s+eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/,
  },
  {
    label: "High-entropy Bearer token literal",
    regex: /\bBearer\s+(?=[A-Za-z0-9._-]{24,}\b)(?=.*[0-9])(?=.*[A-Za-z])[A-Za-z0-9._-]{24,}\b/,
  },
];

const FORBIDDEN_SHEBANG_RE = /#!\s*\/(?:usr\/bin\/env\s+)?(?:bin\/)?(?:sh|bash|zsh)\b/;
const FORBIDDEN_SCRIPT_EXT_RE = /(?:^|[\s/"'=])[^\s/"']+\.(?:sh|mjs)(?:$|[\s"'`])/;
const LEGACY_FALLBACK_COMMENT_RE = /@\s*(?:kotoba-)?(?:unsafe-|legacy-)?fallback\b/i;

export function isForbiddenCapabilityKeyword(kw: string): boolean {
  const norm = kw.trim().toLowerCase();
  if (FORBIDDEN_CAP_EXACT.has(norm)) return true;
  if (norm.startsWith(":ambient/")) return true;
  if (norm.includes("*")) return true;
  return false;
}

function capabilityDomain(kw: string): string | null {
  if (!kw.startsWith(":")) return null;
  const body = kw.slice(1);
  const slash = body.indexOf("/");
  return slash >= 0 ? body.slice(0, slash) : body;
}

function isCapabilityDeclared(declaredCaps: ReadonlySet<string>, capKw: string): boolean {
  if (declaredCaps.has(capKw)) return true;
  const dom = capabilityDomain(capKw);
  if (dom && declaredCaps.has(`:${dom}`)) return true;
  return false;
}

function hasExplicitCapParam(paramVector: SExprNode): boolean {
  if (paramVector.kind !== "vector") return false;
  for (const item of paramVector.items) {
    if (item.kind === "atom") {
      const lower = item.text.toLowerCase();
      if (CAP_PARAM_EXACT.has(lower)) return true;
      for (const suffix of CAP_PARAM_SUFFIXES) {
        if (lower.endsWith(suffix)) return true;
      }
    } else if (item.kind === "keyword") {
      if (CAP_TYPE_KEYWORDS.has(item.text.toLowerCase())) return true;
    } else if (item.kind === "vector" && item.items.length > 0) {
      const head = item.items[0]!;
      if (head.kind === "keyword" && (head.text === ":cap" || head.text === ":capability" || head.text === ":grant")) {
        return true;
      }
    }
  }
  return false;
}

function isPureInertLiteral(node: SExprNode): boolean {
  if (node.kind === "string" || node.kind === "keyword") return true;
  if (node.kind === "atom") {
    if (node.text === "true" || node.text === "false" || node.text === "nil") return true;
    if (/^[+-]?\d+(?:\.\d+)?$/.test(node.text)) return true;
  }
  if ((node.kind === "vector" || node.kind === "map" || node.kind === "set") && node.items.length === 0) {
    return true;
  }
  return false;
}

function isUnconditionalThrow(node: SExprNode): boolean {
  return (
    node.kind === "list" &&
    node.items.length >= 2 &&
    node.items[0]!.kind === "atom" &&
    node.items[0]!.text === "throw"
  );
}

function isReturnTypeAnnotation(node: SExprNode): boolean {
  if (node.kind === "keyword" && RETURN_TYPE_KEYWORDS.has(node.text)) return true;
  if (node.kind === "vector" && node.items.length >= 2 && node.items[0]!.kind === "keyword") {
    const k = node.items[0]!.text;
    if (k === ":result" || k === ":option" || k === ":vector" || k === ":map" || k === ":fn") {
      return true;
    }
  }
  return false;
}

function extractModuleMetadata(
  forms: readonly SExprNode[],
  diagnostics: LintDiagnostic[],
  file?: string,
): { declaredCaps: Set<string>; requireAliases: Set<string> } {
  const declaredCaps = new Set<string>();
  const requireAliases = new Set<string>();

  for (const form of forms) {
    if (form.kind !== "list" || form.items.length < 2) continue;
    const head = form.items[0]!;
    if (head.kind !== "atom" || (head.text !== "ns" && head.text !== "module")) continue;

    for (let idx = 2; idx < form.items.length; idx++) {
      const clause = form.items[idx]!;
      if (clause.kind !== "list" || clause.items.length < 2) continue;
      const clauseHead = clause.items[0]!;
      if (clauseHead.kind !== "keyword") continue;

      if (clauseHead.text === ":capabilities") {
        const capContainer = clause.items[1]!;
        if (capContainer.kind === "vector" || capContainer.kind === "set") {
          for (const capNode of capContainer.items) {
            if (capNode.kind === "keyword") {
              if (isForbiddenCapabilityKeyword(capNode.text)) {
                diagnostics.push(
                  createDiagnostic(
                    "KTB-L003",
                    capNode.range,
                    `Forbidden ambient or wildcard capability '${capNode.text}' declared in (:capabilities ...).`,
                    undefined,
                    file,
                  ),
                );
              } else {
                declaredCaps.add(capNode.text);
              }
            }
          }
        }
      } else if (clauseHead.text === ":require") {
        for (let r = 1; r < clause.items.length; r++) {
          const spec = clause.items[r]!;
          if (spec.kind === "vector") {
            for (let j = 0; j + 1 < spec.items.length; j++) {
              const cur = spec.items[j]!;
              const next = spec.items[j + 1]!;
              if (cur.kind === "keyword" && cur.text === ":as" && next.kind === "atom") {
                requireAliases.add(next.text);
              }
            }
          }
        }
      }
    }
  }

  return { declaredCaps, requireAliases };
}

function unquoteStringContent(raw: string): string {
  if (raw.length >= 2 && raw.startsWith('"') && raw.endsWith('"')) {
    return raw.slice(1, -1);
  }
  return raw;
}

function findFirstDiffLineRange(a: string, b: string): LspRange {
  const aLines = a.split("\n");
  const bLines = b.split("\n");
  const maxLen = Math.max(aLines.length, bLines.length);
  for (let i = 0; i < maxLen; i++) {
    const la = aLines[i] ?? "";
    const lb = bLines[i] ?? "";
    if (la !== lb) {
      return {
        start: { line: i, character: 0 },
        end: { line: i, character: la.length },
      };
    }
  }
  return { start: { line: 0, character: 0 }, end: { line: 0, character: 0 } };
}

export function lintKotoba(source: string, options: LintOptions = {}): FileLintResult {
  const file = options.file ?? "<memory>";
  const maxNestingDepth = options.maxNestingDepth ?? DEFAULT_MAX_NESTING_DEPTH;
  const includeFormatDrift = options.includeFormatDrift ?? true;

  const parsed = parseKotoba(source, options.file);
  const diagnostics: LintDiagnostic[] = [...parsed.syntaxDiagnostics];

  // Extract module-level (:capabilities [...]) and (:require [... :as alias])
  const { declaredCaps, requireAliases } = extractModuleMetadata(parsed.forms, diagnostics, options.file);

  // KTB-L002: Duplicate top-level definitions (defn / defn- / def / def-)
  const seenTopLevel = new Map<string, { line: number; kind: string }>();
  for (const form of parsed.forms) {
    if (form.kind !== "list" || form.items.length < 2) continue;
    const head = form.items[0]!;
    if (
      head.kind === "atom" &&
      (head.text === "defn" || head.text === "defn-" || head.text === "def" || head.text === "def-")
    ) {
      const nameNode = form.items[1]!;
      if (nameNode.kind === "atom") {
        const prev = seenTopLevel.get(nameNode.text);
        if (prev) {
          diagnostics.push(
            createDiagnostic(
              "KTB-L002",
              nameNode.range,
              `Duplicate top-level definition '${nameNode.text}' (previously defined by '${prev.kind}' at line ${prev.line + 1}).`,
              undefined,
              options.file,
            ),
          );
        } else {
          seenTopLevel.set(nameNode.text, { line: nameNode.range.start.line, kind: head.text });
        }
      }
    }
  }

  // Token-level checks: KTB-L004 (secret literals) & KTB-L007 (comment directives & script markers)
  for (const tok of parsed.tokens) {
    if (tok.kind === "string") {
      const content = unquoteStringContent(tok.text);
      for (const pat of SECRET_PATTERNS) {
        if (pat.regex.test(content)) {
          diagnostics.push(
            createDiagnostic(
              "KTB-L004",
              { start: tok.start, end: tok.end },
              `Ambient secret literal detected (${pat.label}) violates ADR-0093 credential custody.`,
              undefined,
              options.file,
            ),
          );
          break;
        }
      }
      if (FORBIDDEN_SHEBANG_RE.test(content)) {
        diagnostics.push(
          createDiagnostic(
            "KTB-L007",
            { start: tok.start, end: tok.end },
            "Forbidden inline shell script shebang marker detected inside Kotoba string literal.",
            undefined,
            options.file,
          ),
        );
      } else if (FORBIDDEN_SCRIPT_EXT_RE.test(content)) {
        diagnostics.push(
          createDiagnostic(
            "KTB-L007",
            { start: tok.start, end: tok.end },
            "Forbidden '.sh' or '.mjs' script reference/generation marker detected in Kotoba source.",
            undefined,
            options.file,
          ),
        );
      }
    } else if (tok.kind === "line-comment" || tok.kind === "block-comment") {
      if (SECRET_PATTERNS[0]!.regex.test(tok.text)) {
        diagnostics.push(
          createDiagnostic(
            "KTB-L004",
            { start: tok.start, end: tok.end },
            "PEM private key header detected in comment (ADR-0093 forbids secrets in source).",
            undefined,
            options.file,
          ),
        );
      }
      if (LEGACY_FALLBACK_COMMENT_RE.test(tok.text)) {
        diagnostics.push(
          createDiagnostic(
            "KTB-L007",
            { start: tok.start, end: tok.end },
            `Unsafe legacy fallback annotation detected in comment: '${tok.text.trim()}'.`,
            undefined,
            options.file,
          ),
        );
      }
    }
  }

  // AST walk for KTB-L003, KTB-L006, KTB-L007, KTB-L008
  let reportedNestingForTopForm = false;

  const checkBodySequence = (bodyNodes: readonly SExprNode[], contextLabel: string): void => {
    for (let idx = 0; idx < bodyNodes.length; idx++) {
      const node = bodyNodes[idx]!;
      const isLast = idx === bodyNodes.length - 1;
      if (!isLast && isPureInertLiteral(node)) {
        diagnostics.push(
          createDiagnostic(
            "KTB-L006",
            node.range,
            `Dead pure literal expression in ${contextLabel} whose value is discarded before the final return expression.`,
            undefined,
            options.file,
          ),
        );
      }
      if (!isLast && isUnconditionalThrow(node)) {
        const trailing = bodyNodes[idx + 1]!;
        diagnostics.push(
          createDiagnostic(
            "KTB-L006",
            trailing.range,
            `Unreachable trailing dead form in ${contextLabel} after unconditional (throw ...).`,
            undefined,
            options.file,
          ),
        );
        break;
      }
    }
  };

  const walk = (node: SExprNode, enclosingHasCapParam: boolean): void => {
    // KTB-L008: Nesting depth guardrail
    if (
      (node.kind === "list" || node.kind === "vector" || node.kind === "map" || node.kind === "set") &&
      node.depth > maxNestingDepth &&
      !reportedNestingForTopForm
    ) {
      reportedNestingForTopForm = true;
      diagnostics.push(
        createDiagnostic(
          "KTB-L008",
          node.range,
          `Expression nesting depth ${node.depth} exceeds static guardrail (${maxNestingDepth}).`,
          undefined,
          options.file,
        ),
      );
    }

    // KTB-L007: Forbidden legacy fallback keyword anywhere in code
    if (node.kind === "keyword" && LEGACY_FALLBACK_KEYWORDS.has(node.text)) {
      diagnostics.push(
        createDiagnostic(
          "KTB-L007",
          node.range,
          `Unsafe legacy fallback keyword '${node.text}' is forbidden in selfhost Kotoba modules.`,
          undefined,
          options.file,
        ),
      );
      return;
    }

    if (node.kind !== "list") {
      if (node.kind === "vector" || node.kind === "map" || node.kind === "set") {
        for (const child of node.items) {
          walk(child, enclosingHasCapParam);
        }
      }
      return;
    }

    if (node.items.length === 0) return;
    const head = node.items[0]!;

    // Determine if this form introduces a function scope with explicit capability parameters
    let nextHasCapParam = enclosingHasCapParam;

    if (head.kind === "atom") {
      const headName = head.text;

      // KTB-L007: Forbidden legacy fallback or inline .sh/.mjs generator calls
      if (LEGACY_FALLBACK_HEADS.has(headName)) {
        diagnostics.push(
          createDiagnostic(
            "KTB-L007",
            head.range,
            `Forbidden legacy fallback or shell/mjs generation form '(${headName} ...)'.`,
            undefined,
            options.file,
          ),
        );
      }

      // KTB-L006: defn / defn- body validation + capability param detection
      if (headName === "defn" || headName === "defn-") {
        let idx = 2; // skip head & name
        // Optional docstring only if followed by a parameter vector
        if (
          idx + 1 < node.items.length &&
          node.items[idx]!.kind === "string" &&
          node.items[idx + 1]!.kind === "vector"
        ) {
          idx += 1;
        }
        // A multi-arity defn: every remaining form is an arity clause ([params] ret? body..).
        const clauses = node.items.slice(idx);
        const isClause = (c: (typeof node.items)[number]) =>
          c.kind === "list" && c.items.length > 0 && c.items[0]!.kind === "vector";
        const checkArity = (forms: readonly (typeof node.items)[number][], range: typeof node.range) => {
          const paramVec = forms[0]!;
          if (hasExplicitCapParam(paramVec)) {
            nextHasCapParam = true;
          }
          let bodyStart = 1;
          // Optional return type annotation before body
          if (bodyStart < forms.length && isReturnTypeAnnotation(forms[bodyStart]!)) {
            bodyStart += 1;
          }
          const bodyForms = forms.slice(bodyStart);
          if (bodyForms.length === 0) {
            diagnostics.push(
              createDiagnostic(
                "KTB-L006",
                range,
                `Empty or missing body in '${headName}' definition.`,
                undefined,
                options.file,
              ),
            );
          } else {
            checkBodySequence(bodyForms, `${headName} body`);
          }
        };
        const paramVec = idx < node.items.length ? node.items[idx]! : undefined;
        if (clauses.length > 0 && clauses.every(isClause)) {
          for (const c of clauses) if (c.kind === "list") checkArity(c.items, c.range);
        } else if (!paramVec || paramVec.kind !== "vector") {
          diagnostics.push(
            createDiagnostic(
              "KTB-L006",
              node.range,
              `Malformed '${headName}' form: missing parameter vector and body.`,
              undefined,
              options.file,
            ),
          );
        } else {
          checkArity(node.items.slice(idx), node.range);
        }
      } else if (headName === "fn" && node.items.length >= 2) {
        const paramIdx = node.items[1]!.kind === "vector" ? 1 : node.items.length >= 3 && node.items[2]!.kind === "vector" ? 2 : -1;
        if (paramIdx >= 0 && hasExplicitCapParam(node.items[paramIdx]!)) {
          nextHasCapParam = true;
        }
      } else if (headName === "do" && node.items.length > 1) {
        checkBodySequence(node.items.slice(1), "do block");
      } else if ((headName === "let" || headName === "loop") && node.items.length > 2) {
        checkBodySequence(node.items.slice(2), `${headName} body`);
      }

      // KTB-L003: Explicit capability call forms (typed-cap-call, cap-call, host-call, etc.)
      if (CAP_CALL_HEADS.has(headName) && node.items.length >= 2) {
        const capArg = node.items[1]!;
        if (capArg.kind === "keyword") {
          const dom = capabilityDomain(capArg.text);
          if (isForbiddenCapabilityKeyword(capArg.text)) {
            diagnostics.push(
              createDiagnostic(
                "KTB-L003",
                capArg.range,
                `Forbidden ambient or wildcard capability '${capArg.text}' invoked via '${headName}'.`,
                undefined,
                options.file,
              ),
            );
          } else if (
            dom !== null &&
            EFFECT_CAP_DOMAINS.has(dom) &&
            !isCapabilityDeclared(declaredCaps, capArg.text) &&
            !nextHasCapParam
          ) {
            diagnostics.push(
              createDiagnostic(
                "KTB-L003",
                capArg.range,
                `Undeclared capability '${capArg.text}' invoked via '${headName}' without (:capabilities [${capArg.text}]) or an explicit capability/grant parameter.`,
                undefined,
                options.file,
              ),
            );
          }
        }
      }

      // KTB-L003: Direct namespaced effect calls: (io/...), (fs/...), (net/...), (exec/...), (ipc/...)
      const slashIdx = headName.indexOf("/");
      if (slashIdx > 0) {
        const prefix = headName.slice(0, slashIdx);
        const opName = headName.slice(slashIdx + 1);
        if (DIRECT_EFFECT_PREFIXES.has(prefix) && !requireAliases.has(prefix)) {
          const exactCap = `:${prefix}/${opName}`;
          const domainCap = `:${prefix}`;
          if (
            !isCapabilityDeclared(declaredCaps, exactCap) &&
            !declaredCaps.has(domainCap) &&
            !nextHasCapParam
          ) {
            diagnostics.push(
              createDiagnostic(
                "KTB-L003",
                head.range,
                `Undeclared '${domainCap}' effect operation '${headName}' invoked without (:capabilities [${domainCap}]) or an explicit capability/grant parameter.`,
                undefined,
                options.file,
              ),
            );
          }
        }
      }
    }

    for (const child of node.items) {
      walk(child, nextHasCapParam);
    }
  };

  for (const topForm of parsed.forms) {
    reportedNestingForTopForm = false;
    walk(topForm, false);
  }

  // KTB-L005: Non-canonical formatting drift (only checked when syntax is balanced)
  let formatted = true;
  if (parsed.syntaxDiagnostics.length === 0) {
    const canonical = formatKotoba(source);
    formatted = canonical === source;
    if (!formatted && includeFormatDrift) {
      const diffRange = findFirstDiffLineRange(source, canonical);
      diagnostics.push(
        createDiagnostic(
          "KTB-L005",
          diffRange,
          `Non-canonical formatting drift first detected at line ${diffRange.start.line + 1}.`,
          undefined,
          options.file,
        ),
      );
    }
  } else {
    formatted = false;
  }

  // Sort diagnostics deterministically by line, character, code
  diagnostics.sort((a, b) => {
    if (a.range.start.line !== b.range.start.line) {
      return a.range.start.line - b.range.start.line;
    }
    if (a.range.start.character !== b.range.start.character) {
      return a.range.start.character - b.range.start.character;
    }
    return a.code < b.code ? -1 : a.code > b.code ? 1 : 0;
  });

  const errorCount = diagnostics.filter((d) => d.severity === "error").length;
  const warnCount = diagnostics.filter((d) => d.severity === "warn").length;
  const infoCount = diagnostics.filter((d) => d.severity === "info").length;

  return {
    file,
    ok: errorCount === 0,
    errorCount,
    warnCount,
    infoCount,
    formatted,
    diagnostics,
  };
}

export function lintFile(filePath: string, options: Omit<LintOptions, "file"> = {}): FileLintResult {
  const source = readFileSync(filePath, "utf8");
  return lintKotoba(source, { ...options, file: filePath });
}

export function collectKotobaFiles(targets: readonly string[]): string[] {
  const files: string[] = [];
  const walkDir = (dir: string): void => {
    const entries = readdirSync(dir).sort();
    for (const name of entries) {
      const full = join(dir, name);
      const st = statSync(full);
      if (st.isDirectory()) {
        walkDir(full);
      } else if (st.isFile() && extname(full) === ".kotoba") {
        files.push(full);
      }
    }
  };
  for (const target of targets) {
    const abs = resolve(target);
    if (!existsSync(abs)) {
      throw new Error(`Path does not exist: ${target}`);
    }
    const st = statSync(abs);
    if (st.isDirectory()) {
      walkDir(abs);
    } else {
      files.push(abs);
    }
  }
  return files;
}

// ── CLI Entrypoint ──────────────────────────────────────────────────────────

export interface CliResult {
  readonly exitCode: number;
  readonly stdout: string;
  readonly stderr: string;
}

function usageText(): string {
  return [
    "Kotoba Canonical S-Expression Formatter, Static Linter & Diagnostic Registry",
    "",
    "Usage:",
    "  node tools/kotoba-fmt-lint.mts --format [--write] <file.kotoba...>",
    "  node tools/kotoba-fmt-lint.mts --check [--json] <file-or-dir...>",
    "  node tools/kotoba-fmt-lint.mts --lint [--json] [--strict] [--max-depth 32] <file-or-dir...>",
    "  node tools/kotoba-fmt-lint.mts --registry [--json]",
  ].join("\n");
}

function formatDiagnosticHuman(d: LintDiagnostic): string {
  const loc = `${d.file ?? "<memory>"}:${d.range.start.line + 1}:${d.range.start.character + 1}`;
  return `${loc} [${d.severity}] ${d.code}: ${d.message}\n  hint: ${d.hint}`;
}

export function runCli(argv: readonly string[]): CliResult {
  let mode: "lint" | "check" | "format" | "registry" | null = null;
  let jsonOutput = false;
  let writeInPlace = false;
  let strict = false;
  let maxNestingDepth = DEFAULT_MAX_NESTING_DEPTH;
  const targets: string[] = [];

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!;
    if (arg === "--help" || arg === "-h") {
      return { exitCode: 0, stdout: usageText() + "\n", stderr: "" };
    } else if (arg === "--format") {
      mode = "format";
    } else if (arg === "--check") {
      mode = "check";
    } else if (arg === "--lint") {
      mode = "lint";
    } else if (arg === "--registry") {
      mode = "registry";
    } else if (arg === "--json") {
      jsonOutput = true;
    } else if (arg === "--write" || arg === "-w") {
      writeInPlace = true;
    } else if (arg === "--strict") {
      strict = true;
    } else if (arg === "--max-depth") {
      const next = argv[++i];
      const parsed = next ? Number.parseInt(next, 10) : Number.NaN;
      if (!Number.isInteger(parsed) || parsed < 1) {
        return { exitCode: 2, stdout: "", stderr: `Invalid --max-depth value: ${String(next)}\n` };
      }
      maxNestingDepth = parsed;
    } else if (arg.startsWith("-")) {
      return { exitCode: 2, stdout: "", stderr: `Unknown flag: ${arg}\n${usageText()}\n` };
    } else {
      targets.push(arg);
    }
  }

  if (mode === "registry") {
    const payload = {
      schema: KOTOBA_DIAG_REGISTRY_SCHEMA,
      count: DIAGNOSTIC_REGISTRY.length,
      diagnostics: DIAGNOSTIC_REGISTRY,
    };
    const stdout = jsonOutput
      ? JSON.stringify(payload, null, 2) + "\n"
      : DIAGNOSTIC_REGISTRY.map(
          (e) => `${e.code} [${e.severity}/${e.category}] ${e.title}`,
        ).join("\n") + "\n";
    return { exitCode: 0, stdout, stderr: "" };
  }

  if (!mode) {
    return { exitCode: 2, stdout: "", stderr: `Missing mode (--format, --check, --lint, or --registry).\n${usageText()}\n` };
  }

  if (targets.length === 0) {
    return { exitCode: 2, stdout: "", stderr: `No target files or directories provided.\n${usageText()}\n` };
  }

  let files: string[];
  try {
    files = collectKotobaFiles(targets);
  } catch (err) {
    return { exitCode: 2, stdout: "", stderr: `${err instanceof Error ? err.message : String(err)}\n` };
  }

  if (mode === "format") {
    const outputs: string[] = [];
    for (const file of files) {
      const raw = readFileSync(file, "utf8");
      const formatted = formatKotoba(raw);
      if (writeInPlace) {
        if (formatted !== raw) {
          writeFileSync(file, formatted, "utf8");
        }
        outputs.push(`${formatted === raw ? "unchanged" : "formatted"}: ${file}`);
      } else {
        outputs.push(formatted);
      }
    }
    return {
      exitCode: 0,
      stdout: writeInPlace ? outputs.join("\n") + "\n" : outputs.join(""),
      stderr: "",
    };
  }

  const fileResults: FileLintResult[] = [];
  const allDiagnostics: LintDiagnostic[] = [];
  let totalErrors = 0;
  let totalWarns = 0;
  let totalInfos = 0;
  let allFormatted = true;

  for (const file of files) {
    const raw = readFileSync(file, "utf8");
    const res = lintKotoba(raw, {
      file,
      maxNestingDepth,
      includeFormatDrift: true,
    });
    fileResults.push(res);
    allDiagnostics.push(...res.diagnostics);
    totalErrors += res.errorCount;
    totalWarns += res.warnCount;
    totalInfos += res.infoCount;
    if (!res.formatted) allFormatted = false;
  }

  const ok =
    mode === "check"
      ? totalErrors === 0 && allFormatted
      : strict
        ? totalErrors === 0 && totalWarns === 0
        : totalErrors === 0;

  const report: BatchLintReport = {
    schema: KOTOBA_FMT_LINT_SCHEMA,
    mode,
    ok,
    filesChecked: fileResults.length,
    errorCount: totalErrors,
    warnCount: totalWarns,
    infoCount: totalInfos,
    diagnostics: allDiagnostics,
    files: fileResults,
  };

  const stdout = jsonOutput
    ? JSON.stringify(report, null, 2) + "\n"
    : allDiagnostics.length === 0
      ? `OK: ${fileResults.length} file(s) checked, 0 diagnostics.\n`
      : allDiagnostics.map(formatDiagnosticHuman).join("\n") +
        `\nSummary: ${fileResults.length} file(s), ${totalErrors} error(s), ${totalWarns} warning(s), ${totalInfos} info(s).\n`;

  return { exitCode: ok ? 0 : 1, stdout, stderr: "" };
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const result = runCli(process.argv.slice(2));
  if (result.stdout) process.stdout.write(result.stdout);
  if (result.stderr) process.stderr.write(result.stderr);
  process.exit(result.exitCode);
}
