// Zero-Dependency Executable Sonzai (kotoba.sonzai/v1) TypeScript SDK Runtime
// (KOTOBA-985, KOTOBA-1046, KOTOBA-1045).
//
// Pure Node 22/26 erasable TypeScript (.mts): zero external npm dependencies.
// Implements:
//   1. Fail-closed L0 Pure Kotoba S-form lexical scanner & AST parser
//   2. Canonical RFC 8949 / IPLD DAG-CBOR encoder & CIDv1 (sha2-256, 0x71) calculator
//   3. S-expression scalar, 10 disjoint CID-kind, and compound/effect validator
//   4. Immutable content-addressed SonzaiStore with non-destructive branch & scenario
//   5. Lazy ObjectSet query & aggregation builder (where, searchAround, orderBy, limit, aggregate)
//   6. Pure FunctionType registry & deterministic Derivation runner
//   7. 2-phase VALIDATE_ONLY -> VALIDATE_AND_EXECUTE capability-gated Action engine

import { createHash } from "node:crypto";

// ── Error Model ─────────────────────────────────────────────────────────────

export type SonzaiErrorCode =
  | "oac/non-pure-form-syntax"
  | "oac/unknown-declaration-head"
  | "oac/invalid-module-header"
  | "oac/dangling-reference"
  | "sonzai/cid-kind-conflation"
  | "sonzai/type-mismatch"
  | "sonzai/invalid-type-spec"
  | "sonzai/missing-required-field"
  | "sonzai/unexpected-record-field"
  | "sonzai/union-mismatch"
  | "sonzai/invalid-option"
  | "sonzai/invalid-result"
  | "sonzai/invalid-iri"
  | "sonzai/invalid-date"
  | "sonzai/authority-mint-from-cid"
  | "sonzai/missing-capability"
  | "sonzai/missing-validate-only-mode"
  | "sonzai/execute-not-permitted"
  | "sonzai/claim-incomplete-boundary"
  | "sonzai/kotoba-296-hardware-conflation"
  | "sonzai/dangling-reference"
  | "sonzai/unknown-object-type"
  | "sonzai/unknown-link-type"
  | "sonzai/unknown-function"
  | "sonzai/unknown-action"
  | "sonzai/pure-function-violation";

export class SonzaiValidationError extends Error {
  readonly code: SonzaiErrorCode;
  readonly detail: string;
  readonly receipt?: ExecutionReceipt;

  constructor(code: SonzaiErrorCode, message: string, receipt?: ExecutionReceipt) {
    super(`[${code}] ${message}`);
    this.name = "SonzaiValidationError";
    this.code = code;
    this.detail = message;
    if (receipt !== undefined) {
      this.receipt = receipt;
    }
  }
}

// ── L0 Pure Kotoba S-Form AST & Lexical Scanner ─────────────────────────────

export type SFormNode =
  | { readonly kind: "nil" }
  | { readonly kind: "bool"; readonly value: boolean }
  | { readonly kind: "int"; readonly value: bigint }
  | { readonly kind: "f64"; readonly value: number }
  | { readonly kind: "string"; readonly value: string }
  | { readonly kind: "bytes"; readonly value: Uint8Array }
  | { readonly kind: "symbol"; readonly name: string }
  | { readonly kind: "keyword"; readonly name: string }
  | { readonly kind: "list"; readonly items: readonly SFormNode[] }
  | { readonly kind: "vector"; readonly items: readonly SFormNode[] }
  | { readonly kind: "set"; readonly items: readonly SFormNode[] }
  | { readonly kind: "map"; readonly entries: readonly (readonly [SFormNode, SFormNode])[] };

const REFUSED_SINGLE_CHARS = new Set(["'", "`", "~", "@", "^", "\\"]);
const WHITESPACE_OR_COMMA = new Set([" ", "\t", "\r", "\n", "\f", "\v", ","]);
const DELIMS = new Set(["(", ")", "[", "]", "{", "}"]);

export function scanPureFormSyntax(src: string): void {
  const n = src.length;
  let inStr = false;
  let esc = false;
  let inComment = false;

  for (let i = 0; i < n; i++) {
    const ch = src[i]!;
    if (inComment) {
      if (ch === "\n") inComment = false;
      continue;
    }
    if (inStr) {
      if (esc) {
        esc = false;
      } else if (ch === "\\") {
        esc = true;
      } else if (ch === '"') {
        inStr = false;
      }
      continue;
    }
    if (ch === ";") {
      inComment = true;
      continue;
    }
    if (ch === '"') {
      inStr = true;
      continue;
    }
    if (REFUSED_SINGLE_CHARS.has(ch)) {
      throw new SonzaiValidationError(
        "oac/non-pure-form-syntax",
        `Refused token '${ch}' at offset ${i}`,
      );
    }
    if (ch === "#") {
      const next = i + 1 < n ? src[i + 1]! : "<eof>";
      if (next === "{") {
        i += 1;
        continue;
      }
      throw new SonzaiValidationError(
        "oac/non-pure-form-syntax",
        `Refused reader dispatch '#${next}' at offset ${i}`,
      );
    }
  }

  if (inStr) {
    throw new SonzaiValidationError("oac/non-pure-form-syntax", "Unterminated string literal");
  }
}

interface RawToken {
  readonly kind: "lparen" | "rparen" | "lbrack" | "rbrack" | "lbrace" | "rbrace" | "setopen" | "string" | "atom";
  readonly value: string;
  readonly offset: number;
}

function tokenizePureSForms(src: string): RawToken[] {
  scanPureFormSyntax(src);
  const tokens: RawToken[] = [];
  const n = src.length;
  let i = 0;

  while (i < n) {
    const ch = src[i]!;
    if (WHITESPACE_OR_COMMA.has(ch)) {
      i += 1;
      continue;
    }
    if (ch === ";") {
      while (i < n && src[i] !== "\n") i += 1;
      continue;
    }
    if (ch === "(") {
      tokens.push({ kind: "lparen", value: "(", offset: i });
      i += 1;
      continue;
    }
    if (ch === ")") {
      tokens.push({ kind: "rparen", value: ")", offset: i });
      i += 1;
      continue;
    }
    if (ch === "[") {
      tokens.push({ kind: "lbrack", value: "[", offset: i });
      i += 1;
      continue;
    }
    if (ch === "]") {
      tokens.push({ kind: "rbrack", value: "]", offset: i });
      i += 1;
      continue;
    }
    if (ch === "{") {
      tokens.push({ kind: "lbrace", value: "{", offset: i });
      i += 1;
      continue;
    }
    if (ch === "}") {
      tokens.push({ kind: "rbrace", value: "}", offset: i });
      i += 1;
      continue;
    }
    if (ch === "#" && i + 1 < n && src[i + 1] === "{") {
      tokens.push({ kind: "setopen", value: "#{", offset: i });
      i += 2;
      continue;
    }
    if (ch === '"') {
      const start = i;
      i += 1;
      let out = "";
      while (i < n && src[i] !== '"') {
        const c = src[i]!;
        if (c === "\\") {
          i += 1;
          if (i >= n) {
            throw new SonzaiValidationError("oac/non-pure-form-syntax", "Unterminated string escape");
          }
          const escChar = src[i]!;
          if (escChar === "n") out += "\n";
          else if (escChar === "r") out += "\r";
          else if (escChar === "t") out += "\t";
          else if (escChar === '"') out += '"';
          else if (escChar === "\\") out += "\\";
          else if (escChar === "u") {
            const hex = src.slice(i + 1, i + 5);
            if (!/^[0-9a-fA-F]{4}$/.test(hex)) {
              throw new SonzaiValidationError("oac/non-pure-form-syntax", `Invalid unicode escape \\u${hex}`);
            }
            out += String.fromCharCode(Number.parseInt(hex, 16));
            i += 4;
          } else {
            throw new SonzaiValidationError("oac/non-pure-form-syntax", `Unsupported escape \\${escChar}`);
          }
          i += 1;
        } else {
          out += c;
          i += 1;
        }
      }
      if (i >= n || src[i] !== '"') {
        throw new SonzaiValidationError("oac/non-pure-form-syntax", `Unterminated string at offset ${start}`);
      }
      i += 1;
      tokens.push({ kind: "string", value: out, offset: start });
      continue;
    }

    const start = i;
    while (i < n && !WHITESPACE_OR_COMMA.has(src[i]!) && !DELIMS.has(src[i]!) && src[i] !== '"' && src[i] !== ";") {
      i += 1;
    }
    tokens.push({ kind: "atom", value: src.slice(start, i), offset: start });
  }

  return tokens;
}

const I64_MIN = -(1n << 63n);
const I64_MAX = (1n << 63n) - 1n;

function parseAtomToken(atom: string, offset: number): SFormNode {
  if (atom === "nil") return { kind: "nil" };
  if (atom === "true") return { kind: "bool", value: true };
  if (atom === "false") return { kind: "bool", value: false };
  if (/^[+-]?\d+$/.test(atom)) {
    const val = BigInt(atom);
    if (val < I64_MIN || val > I64_MAX) {
      throw new SonzaiValidationError(
        "oac/non-pure-form-syntax",
        `Integer literal ${atom} exceeds signed 64-bit DAG-CBOR range at offset ${offset}`,
      );
    }
    return { kind: "int", value: val };
  }
  if (/^[+-]?(?:\d+\.\d*|\.\d+)(?:[eE][+-]?\d+)?$/.test(atom) || /^[+-]?\d+[eE][+-]?\d+$/.test(atom)) {
    const num = Number.parseFloat(atom);
    if (!Number.isFinite(num)) {
      throw new SonzaiValidationError("oac/non-pure-form-syntax", `Non-finite float literal ${atom}`);
    }
    return { kind: "f64", value: num };
  }
  if (atom.startsWith(":")) {
    if (atom.startsWith("::") || atom.length < 2) {
      throw new SonzaiValidationError("oac/non-pure-form-syntax", `Invalid keyword ${atom} at offset ${offset}`);
    }
    return { kind: "keyword", name: atom.slice(1) };
  }
  if (atom.startsWith(".") || atom.endsWith(".")) {
    throw new SonzaiValidationError(
      "oac/non-pure-form-syntax",
      `Refused host-interop symbol '${atom}' at offset ${offset}`,
    );
  }
  return { kind: "symbol", name: atom };
}

export function parsePureSForms(src: string): readonly SFormNode[] {
  const tokens = tokenizePureSForms(src);
  let pos = 0;

  function parseOne(): SFormNode {
    if (pos >= tokens.length) {
      throw new SonzaiValidationError("oac/non-pure-form-syntax", "Unexpected end of input");
    }
    const tok = tokens[pos++]!;
    if (tok.kind === "string") return { kind: "string", value: tok.value };
    if (tok.kind === "atom") return parseAtomToken(tok.value, tok.offset);

    if (tok.kind === "lparen") {
      const items: SFormNode[] = [];
      while (pos < tokens.length && tokens[pos]!.kind !== "rparen") {
        items.push(parseOne());
      }
      if (pos >= tokens.length || tokens[pos]!.kind !== "rparen") {
        throw new SonzaiValidationError("oac/non-pure-form-syntax", `Unclosed '(' at offset ${tok.offset}`);
      }
      pos += 1;
      return { kind: "list", items };
    }
    if (tok.kind === "lbrack") {
      const items: SFormNode[] = [];
      while (pos < tokens.length && tokens[pos]!.kind !== "rbrack") {
        items.push(parseOne());
      }
      if (pos >= tokens.length || tokens[pos]!.kind !== "rbrack") {
        throw new SonzaiValidationError("oac/non-pure-form-syntax", `Unclosed '[' at offset ${tok.offset}`);
      }
      pos += 1;
      return { kind: "vector", items };
    }
    if (tok.kind === "setopen") {
      const items: SFormNode[] = [];
      while (pos < tokens.length && tokens[pos]!.kind !== "rbrace") {
        items.push(parseOne());
      }
      if (pos >= tokens.length || tokens[pos]!.kind !== "rbrace") {
        throw new SonzaiValidationError("oac/non-pure-form-syntax", `Unclosed '#{' at offset ${tok.offset}`);
      }
      pos += 1;
      return { kind: "set", items };
    }
    if (tok.kind === "lbrace") {
      const entries: [SFormNode, SFormNode][] = [];
      while (pos < tokens.length && tokens[pos]!.kind !== "rbrace") {
        const k = parseOne();
        if (pos >= tokens.length || tokens[pos]!.kind === "rbrace") {
          throw new SonzaiValidationError(
            "oac/non-pure-form-syntax",
            `Map literal missing value for key at offset ${tok.offset}`,
          );
        }
        const v = parseOne();
        entries.push([k, v]);
      }
      if (pos >= tokens.length || tokens[pos]!.kind !== "rbrace") {
        throw new SonzaiValidationError("oac/non-pure-form-syntax", `Unclosed '{' at offset ${tok.offset}`);
      }
      pos += 1;
      return { kind: "map", entries };
    }

    throw new SonzaiValidationError(
      "oac/non-pure-form-syntax",
      `Unexpected closing delimiter '${tok.value}' at offset ${tok.offset}`,
    );
  }

  const forms: SFormNode[] = [];
  while (pos < tokens.length) {
    const form = parseOne();
    if (form.kind === "nil") {
      throw new SonzaiValidationError(
        "oac/non-pure-form-syntax",
        "Bare top-level nil is refused by lang/pure-form.ipldsch",
      );
    }
    forms.push(form);
  }
  return forms;
}

// ── Base32 / CIDv1 (sha2-256, dag-cbor 0x71) / Canonical DAG-CBOR ───────────

const BASE32_ALPHABET = "abcdefghijklmnopqrstuvwxyz234567";
const CID_VALID_RE = /^b[a-z2-7]{49,}$/;

export function isValidCidV1(cid: string): boolean {
  return typeof cid === "string" && CID_VALID_RE.test(cid);
}

export function encodeBase32Lower(bytes: Uint8Array): string {
  let acc = 0;
  let bits = 0;
  let out = "";
  for (let i = 0; i < bytes.length; i++) {
    acc = (acc << 8) | bytes[i]!;
    bits += 8;
    while (bits >= 5) {
      bits -= 5;
      out += BASE32_ALPHABET[(acc >>> bits) & 31]!;
      acc &= (1 << bits) - 1;
    }
  }
  if (bits > 0) {
    out += BASE32_ALPHABET[(acc << (5 - bits)) & 31]!;
  }
  return out;
}

export function decodeBase32Lower(text: string): Uint8Array {
  const bytes: number[] = [];
  let acc = 0;
  let bits = 0;
  for (let i = 0; i < text.length; i++) {
    const idx = BASE32_ALPHABET.indexOf(text[i]!);
    if (idx < 0) {
      throw new SonzaiValidationError("sonzai/cid-kind-conflation", `Invalid base32 character '${text[i]}'`);
    }
    acc = (acc << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      bits -= 8;
      bytes.push((acc >>> bits) & 0xff);
      acc &= (1 << bits) - 1;
    }
  }
  return Uint8Array.from(bytes);
}

export function cidToBytes(cid: string): Uint8Array {
  if (!isValidCidV1(cid)) {
    throw new SonzaiValidationError("sonzai/cid-kind-conflation", `Invalid CIDv1 base32: "${cid}"`);
  }
  return decodeBase32Lower(cid.slice(1));
}

export function cidv1DagCbor(block: Uint8Array): string {
  const digest = createHash("sha256").update(block).digest();
  const payload = new Uint8Array(4 + digest.length);
  payload[0] = 0x01; // CIDv1
  payload[1] = 0x71; // dag-cbor
  payload[2] = 0x12; // sha2-256
  payload[3] = 0x20; // 32 bytes
  payload.set(digest, 4);
  return `b${encodeBase32Lower(payload)}`;
}

export interface IpldLink {
  readonly "/": string;
}

export type IpldValue =
  | null
  | boolean
  | number
  | bigint
  | string
  | Uint8Array
  | IpldLink
  | readonly IpldValue[]
  | { readonly [key: string]: IpldValue };

function isIpldLink(v: unknown): v is IpldLink {
  if (typeof v !== "object" || v === null || Array.isArray(v) || v instanceof Uint8Array) return false;
  const keys = Object.keys(v);
  return keys.length === 1 && keys[0] === "/" && typeof (v as Record<string, unknown>)["/"] === "string";
}

function compareUnsignedBytes(a: Uint8Array, b: Uint8Array): number {
  const m = Math.min(a.length, b.length);
  for (let i = 0; i < m; i++) {
    if (a[i]! !== b[i]!) return a[i]! - b[i]!;
  }
  return a.length - b.length;
}

const textEncoder = new TextEncoder();

function compareMapKeysDagCbor(a: string, b: string): number {
  const ba = textEncoder.encode(a);
  const bb = textEncoder.encode(b);
  if (ba.length !== bb.length) return ba.length - bb.length;
  return compareUnsignedBytes(ba, bb);
}

function pushCborHead(out: number[], major: number, val: bigint): void {
  const m = major << 5;
  if (val < 24n) {
    out.push(m | Number(val));
  } else if (val < 0x100n) {
    out.push(m | 24, Number(val));
  } else if (val < 0x10000n) {
    const n = Number(val);
    out.push(m | 25, (n >>> 8) & 0xff, n & 0xff);
  } else if (val < 0x100000000n) {
    const n = Number(val);
    out.push(m | 26, (n >>> 24) & 0xff, (n >>> 16) & 0xff, (n >>> 8) & 0xff, n & 0xff);
  } else {
    out.push(m | 27);
    for (let shift = 56n; shift >= 0n; shift -= 8n) {
      out.push(Number((val >> shift) & 0xffn));
    }
  }
}

function encodeDagCborInto(out: number[], v: IpldValue): void {
  if (v === null || v === undefined) {
    out.push(0xf6);
    return;
  }
  if (v === true) {
    out.push(0xf5);
    return;
  }
  if (v === false) {
    out.push(0xf4);
    return;
  }
  if (typeof v === "bigint") {
    if (v >= 0n) pushCborHead(out, 0, v);
    else pushCborHead(out, 1, -1n - v);
    return;
  }
  if (typeof v === "number") {
    if (Number.isInteger(v)) {
      const bv = BigInt(v);
      if (bv >= 0n) pushCborHead(out, 0, bv);
      else pushCborHead(out, 1, -1n - bv);
      return;
    }
    const buf = new ArrayBuffer(8);
    new DataView(buf).setFloat64(0, v, false);
    out.push(0xfb);
    const bytes = new Uint8Array(buf);
    for (let i = 0; i < 8; i++) out.push(bytes[i]!);
    return;
  }
  if (typeof v === "string") {
    const b = textEncoder.encode(v);
    pushCborHead(out, 3, BigInt(b.length));
    for (let i = 0; i < b.length; i++) out.push(b[i]!);
    return;
  }
  if (v instanceof Uint8Array) {
    pushCborHead(out, 2, BigInt(v.length));
    for (let i = 0; i < v.length; i++) out.push(v[i]!);
    return;
  }
  if (isIpldLink(v)) {
    const cb = cidToBytes(v["/"]);
    out.push(0xd8, 42);
    pushCborHead(out, 2, BigInt(1 + cb.length));
    out.push(0);
    for (let i = 0; i < cb.length; i++) out.push(cb[i]!);
    return;
  }
  if (Array.isArray(v)) {
    pushCborHead(out, 4, BigInt(v.length));
    for (const el of v) encodeDagCborInto(out, el);
    return;
  }
  if (typeof v === "object") {
    const obj = v as Record<string, IpldValue>;
    const keys = Object.keys(obj).sort(compareMapKeysDagCbor);
    pushCborHead(out, 5, BigInt(keys.length));
    for (const k of keys) {
      encodeDagCborInto(out, k);
      encodeDagCborInto(out, obj[k]!);
    }
    return;
  }
  throw new SonzaiValidationError("oac/non-pure-form-syntax", `Unsupported IPLD value: ${String(v)}`);
}

export function encodeDagCbor(v: IpldValue): Uint8Array {
  const out: number[] = [];
  encodeDagCborInto(out, v);
  return Uint8Array.from(out);
}

export function formToIpld(node: SFormNode): IpldValue {
  switch (node.kind) {
    case "nil":
      return null;
    case "bool":
      return node.value;
    case "int":
      return node.value;
    case "string":
      return node.value;
    case "bytes":
      return node.value;
    case "f64": {
      const buf = new ArrayBuffer(8);
      new DataView(buf).setFloat64(0, node.value, false);
      return { f64: new Uint8Array(buf) };
    }
    case "symbol":
      return { sym: node.name };
    case "keyword":
      return { kw: node.name };
    case "list": {
      if (
        node.items.length === 2 &&
        node.items[0]!.kind === "symbol" &&
        node.items[0]!.name === "ref" &&
        node.items[1]!.kind === "string" &&
        isValidCidV1(node.items[1]!.value)
      ) {
        return { "/": node.items[1]!.value };
      }
      return node.items.map(formToIpld);
    }
    case "vector":
      return { vec: node.items.map(formToIpld) };
    case "set": {
      const items = node.items.map((el) => {
        const ir = formToIpld(el);
        return { bytes: encodeDagCbor(ir), ir };
      });
      items.sort((a, b) => compareUnsignedBytes(a.bytes, b.bytes));
      return { set: items.map((x) => x.ir) };
    }
    case "map": {
      const entries = node.entries.map(([k, v]) => {
        const kr = formToIpld(k);
        const vr = formToIpld(v);
        return { bytes: encodeDagCbor(kr), pair: [kr, vr] as const };
      });
      entries.sort((a, b) => compareUnsignedBytes(a.bytes, b.bytes));
      return { map: entries.map((x) => x.pair) };
    }
  }
}

export function hashJsonValueToCid(value: unknown): string {
  function toPlainIpld(v: unknown): IpldValue {
    if (v === null || v === undefined) return null;
    if (typeof v === "boolean" || typeof v === "number" || typeof v === "bigint" || typeof v === "string") {
      return v;
    }
    if (v instanceof Uint8Array) return v;
    if (Array.isArray(v)) return v.map(toPlainIpld);
    if (v instanceof Set) {
      const arr = [...v].map(toPlainIpld).map((ir) => ({ bytes: encodeDagCbor(ir), ir }));
      arr.sort((a, b) => compareUnsignedBytes(a.bytes, b.bytes));
      return arr.map((x) => x.ir);
    }
    if (typeof v === "object") {
      const out: Record<string, IpldValue> = {};
      for (const [k, val] of Object.entries(v as Record<string, unknown>)) {
        if (val !== undefined) out[k] = toPlainIpld(val);
      }
      return out;
    }
    return String(v);
  }
  return cidv1DagCbor(encodeDagCbor(toPlainIpld(value)));
}

// ── OaC / Sonzai Ontology Parser ────────────────────────────────────────────

export const ALLOWED_OAC_DECL_HEADS = new Set([
  "datatype",
  "interface",
  "class",
  "property",
  "relation",
  "qualification-state",
  "forbidden-claim",
  "claim",
  "evidence-locator",
  "instance",
  "invariant",
  "action",
  "ruleset",
  "projection",
  "spec-document",
  "spec-section",
  "decision-record",
  "non-goal",
  "migration-phase",
]);

export interface ParsedDecl {
  readonly head: string;
  readonly id: string;
  readonly clauses: Readonly<Record<string, SFormNode>>;
}

export interface ParsedOntologyModule {
  readonly moduleName: string;
  readonly path?: string;
  readonly ontologyCid: string;
  readonly cborBytes: Uint8Array;
  readonly header: Readonly<Record<string, SFormNode>>;
  readonly declarations: readonly ParsedDecl[];
  readonly datatypes: ReadonlyMap<string, ParsedDecl>;
  readonly interfaces: ReadonlyMap<string, ParsedDecl>;
  readonly classes: ReadonlyMap<string, ParsedDecl>;
  readonly properties: ReadonlyMap<string, ParsedDecl>;
  readonly relations: ReadonlyMap<string, ParsedDecl>;
  readonly invariants: ReadonlyMap<string, ParsedDecl>;
  readonly actions: ReadonlyMap<string, ParsedDecl>;
  readonly rulesets: ReadonlyMap<string, ParsedDecl>;
  readonly claims: ReadonlyMap<string, ParsedDecl>;
  readonly projections: ReadonlyMap<string, ParsedDecl>;
  readonly instances: readonly ParsedDecl[];
}

export function sformNodeToJs(node: SFormNode): unknown {
  switch (node.kind) {
    case "nil":
      return null;
    case "bool":
      return node.value;
    case "int":
      return Number(node.value);
    case "f64":
      return node.value;
    case "string":
      return node.value;
    case "bytes":
      return node.value;
    case "symbol":
      return node.name;
    case "keyword":
      return `:${node.name}`;
    case "list":
      return node.items.map(sformNodeToJs);
    case "vector":
      return node.items.map(sformNodeToJs);
    case "set":
      return node.items.map(sformNodeToJs);
    case "map": {
      const rec: Record<string, unknown> = {};
      for (const [k, v] of node.entries) {
        const keyStr = k.kind === "keyword" ? `:${k.name}` : k.kind === "string" ? k.value : String(sformNodeToJs(k));
        rec[keyStr] = sformNodeToJs(v);
      }
      return rec;
    }
  }
}

export function extractClauses(items: readonly SFormNode[]): Readonly<Record<string, SFormNode>> {
  const out: Record<string, SFormNode> = {};
  for (const item of items) {
    if (item.kind === "list" && item.items.length === 2 && item.items[0]!.kind === "keyword") {
      out[item.items[0]!.name] = item.items[1]!;
    }
  }
  return out;
}

export function parseOntologyModule(src: string, path?: string): ParsedOntologyModule {
  const forms = parsePureSForms(src);
  if (forms.length !== 1) {
    throw new SonzaiValidationError(
      "oac/invalid-module-header",
      `Ontology module must contain exactly 1 top-level (ontology ...) form, got ${forms.length}`,
    );
  }
  const root = forms[0]!;
  if (
    root.kind !== "list" ||
    root.items.length < 2 ||
    root.items[0]!.kind !== "symbol" ||
    root.items[0]!.name !== "ontology" ||
    root.items[1]!.kind !== "symbol"
  ) {
    throw new SonzaiValidationError(
      "oac/invalid-module-header",
      "Top-level form must be (ontology <module-symbol> ...)",
    );
  }

  const cborBytes = encodeDagCbor(formToIpld(root));
  const ontologyCid = cidv1DagCbor(cborBytes);
  const body = root.items.slice(2);
  const headerItems: SFormNode[] = [];
  let declStart = 0;
  while (declStart < body.length) {
    const cur = body[declStart]!;
    if (cur.kind === "list" && cur.items.length > 0 && cur.items[0]!.kind === "keyword") {
      headerItems.push(cur);
      declStart += 1;
    } else {
      break;
    }
  }
  const header = extractClauses(headerItems);

  const declarations: ParsedDecl[] = [];
  const datatypes = new Map<string, ParsedDecl>();
  const interfaces = new Map<string, ParsedDecl>();
  const classes = new Map<string, ParsedDecl>();
  const properties = new Map<string, ParsedDecl>();
  const relations = new Map<string, ParsedDecl>();
  const invariants = new Map<string, ParsedDecl>();
  const actions = new Map<string, ParsedDecl>();
  const rulesets = new Map<string, ParsedDecl>();
  const claims = new Map<string, ParsedDecl>();
  const projections = new Map<string, ParsedDecl>();
  const instances: ParsedDecl[] = [];

  for (const node of body.slice(declStart)) {
    if (node.kind !== "list" || node.items.length < 2 || node.items[0]!.kind !== "symbol") {
      throw new SonzaiValidationError("oac/unknown-declaration-head", "Expected list declaration with symbol head");
    }
    const head = node.items[0]!.name;
    if (!ALLOWED_OAC_DECL_HEADS.has(head)) {
      throw new SonzaiValidationError("oac/unknown-declaration-head", `Unrecognized declaration head '${head}'`);
    }
    const idNode = head === "instance" && node.items.length >= 3 ? node.items[2]! : node.items[1]!;
    const id =
      idNode.kind === "keyword"
        ? `:${idNode.name}`
        : idNode.kind === "symbol"
          ? idNode.name
          : String(sformNodeToJs(idNode));
    const clauseSlice = head === "instance" ? node.items.slice(3) : node.items.slice(2);
    const decl: ParsedDecl = { head, id, clauses: extractClauses(clauseSlice) };
    declarations.push(decl);

    if (head === "datatype") datatypes.set(id, decl);
    else if (head === "interface") interfaces.set(id, decl);
    else if (head === "class") classes.set(id, decl);
    else if (head === "property") properties.set(id, decl);
    else if (head === "relation") relations.set(id, decl);
    else if (head === "invariant") invariants.set(id, decl);
    else if (head === "action") actions.set(id, decl);
    else if (head === "ruleset") rulesets.set(id, decl);
    else if (head === "claim") claims.set(id, decl);
    else if (head === "projection") projections.set(id, decl);
    else if (head === "instance") instances.push(decl);
  }

  return {
    moduleName: root.items[1]!.name,
    ...(path !== undefined ? { path } : {}),
    ontologyCid,
    cborBytes,
    header,
    declarations,
    datatypes,
    interfaces,
    classes,
    properties,
    relations,
    invariants,
    actions,
    rulesets,
    claims,
    projections,
    instances,
  };
}

// ── Sonzai S-Expression Type System & KOTOBA-296 Guardrails ─────────────────

export const SONZAI_CID_KINDS = [
  ":cid/source-form",
  ":cid/ontology",
  ":cid/definition-v2",
  ":cid/admission",
  ":cid/value",
  ":cid/evidence",
  ":cid/rule-set",
  ":cid/data-root",
  ":cid/derivation",
  ":cid/receipt",
] as const;

export type SonzaiCidKind = (typeof SONZAI_CID_KINDS)[number];

export interface SonzaiCidRef {
  readonly cidKind: SonzaiCidKind;
  readonly cid: string;
}

export type SonzaiTypeTag =
  | ":sonzai/Nil"
  | ":sonzai/Bool"
  | ":sonzai/I64"
  | ":sonzai/F64"
  | ":sonzai/F32"
  | ":sonzai/Decimal128"
  | ":sonzai/String"
  | ":sonzai/Bytes"
  | ":sonzai/Keyword"
  | ":sonzai/Symbol"
  | ":sonzai/Iri"
  | ":sonzai/Iso8601Date"
  | ":sonzai/Call"
  | ":sonzai/Vector"
  | ":sonzai/FormSet"
  | ":sonzai/FormMap"
  | ":sonzai/Record"
  | ":sonzai/Union"
  | ":sonzai/Option"
  | ":sonzai/Result"
  | ":sonzai/EffectRow"
  | ":sonzai/CapabilitySet"
  | SonzaiCidKind;

export type SonzaiTypeSpec =
  | SonzaiTypeTag
  | { readonly kind: ":sonzai/Vector"; readonly elem?: SonzaiTypeSpec }
  | { readonly kind: ":sonzai/FormSet"; readonly elem?: SonzaiTypeSpec }
  | { readonly kind: ":sonzai/FormMap"; readonly key?: SonzaiTypeSpec; readonly val?: SonzaiTypeSpec }
  | {
      readonly kind: ":sonzai/Record";
      readonly fields: Readonly<Record<string, SonzaiTypeSpec>>;
      readonly required?: readonly string[];
      readonly closed?: boolean;
    }
  | { readonly kind: ":sonzai/Union"; readonly members: readonly SonzaiTypeSpec[] }
  | { readonly kind: ":sonzai/Option"; readonly inner: SonzaiTypeSpec }
  | { readonly kind: ":sonzai/Result"; readonly ok: SonzaiTypeSpec; readonly err: SonzaiTypeSpec };

const CID_KIND_SET = new Set<string>(SONZAI_CID_KINDS);
const FORBIDDEN_CAPS = new Set([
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
]);

function isValidIri(s: string): boolean {
  return /^[A-Za-z][A-Za-z0-9+.-]*:[^\s]+$/.test(s);
}

function isValidIso8601Date(s: string): boolean {
  return /^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z)?$/.test(s);
}

export function validateCidSlot(expectedKind: SonzaiCidKind, val: unknown): void {
  if (!CID_KIND_SET.has(expectedKind)) {
    throw new SonzaiValidationError("sonzai/cid-kind-conflation", `Unknown CID kind ${expectedKind}`);
  }
  if (typeof val !== "object" || val === null) {
    throw new SonzaiValidationError(
      "sonzai/cid-kind-conflation",
      `Expected typed CID object for ${expectedKind}, got ${typeof val}`,
    );
  }
  const rec = val as Record<string, unknown>;
  if (rec.cidKind !== expectedKind || typeof rec.cid !== "string" || !isValidCidV1(rec.cid)) {
    throw new SonzaiValidationError(
      "sonzai/cid-kind-conflation",
      `CID kind mismatch: expected ${expectedKind}, got ${String(rec.cidKind)} (${String(rec.cid)})`,
    );
  }
}

export function validateSonzaiValue(spec: SonzaiTypeSpec, val: unknown, depth = 0): void {
  if (depth > 16) {
    throw new SonzaiValidationError("sonzai/invalid-type-spec", "Maximum Sonzai validation recursion depth exceeded");
  }
  if (typeof spec === "string") {
    if (CID_KIND_SET.has(spec)) {
      validateCidSlot(spec as SonzaiCidKind, val);
      return;
    }
    switch (spec) {
      case ":sonzai/Nil":
        if (val !== null) throw new SonzaiValidationError("sonzai/type-mismatch", "Expected nil");
        return;
      case ":sonzai/Bool":
        if (typeof val !== "boolean") throw new SonzaiValidationError("sonzai/type-mismatch", "Expected bool");
        return;
      case ":sonzai/I64":
        if (
          !(typeof val === "bigint" && val >= I64_MIN && val <= I64_MAX) &&
          !(typeof val === "number" && Number.isSafeInteger(val))
        ) {
          throw new SonzaiValidationError("sonzai/type-mismatch", `Expected signed 64-bit integer, got ${String(val)}`);
        }
        return;
      case ":sonzai/F64":
        if (typeof val !== "number" || !Number.isFinite(val)) {
          throw new SonzaiValidationError("sonzai/type-mismatch", `Expected finite F64, got ${String(val)}`);
        }
        return;
      case ":sonzai/F32":
        if (!(val instanceof Uint8Array && val.length === 4) && !(typeof val === "number" && Number.isFinite(val))) {
          throw new SonzaiValidationError("sonzai/type-mismatch", "Expected 4-byte F32 or finite float");
        }
        return;
      case ":sonzai/Decimal128":
        if (!(val instanceof Uint8Array && val.length === 16)) {
          throw new SonzaiValidationError("sonzai/type-mismatch", "Expected 16-byte Decimal128");
        }
        return;
      case ":sonzai/String":
        if (typeof val !== "string") throw new SonzaiValidationError("sonzai/type-mismatch", "Expected string");
        return;
      case ":sonzai/Bytes":
        if (!(val instanceof Uint8Array)) throw new SonzaiValidationError("sonzai/type-mismatch", "Expected Uint8Array");
        return;
      case ":sonzai/Keyword":
        if (typeof val !== "string" || !val.startsWith(":") || val.length < 2) {
          throw new SonzaiValidationError("sonzai/type-mismatch", `Expected keyword ':...', got ${String(val)}`);
        }
        return;
      case ":sonzai/Symbol":
        if (typeof val !== "string" || val.length === 0 || val.startsWith(":")) {
          throw new SonzaiValidationError("sonzai/type-mismatch", `Expected symbol, got ${String(val)}`);
        }
        return;
      case ":sonzai/Iri":
        if (typeof val !== "string" || !isValidIri(val)) {
          throw new SonzaiValidationError("sonzai/invalid-iri", `Invalid RFC 3987 IRI: ${String(val)}`);
        }
        return;
      case ":sonzai/Iso8601Date":
        if (typeof val !== "string" || !isValidIso8601Date(val)) {
          throw new SonzaiValidationError("sonzai/invalid-date", `Invalid ISO-8601 date: ${String(val)}`);
        }
        return;
      case ":sonzai/Call":
      case ":sonzai/Vector":
        if (!Array.isArray(val)) throw new SonzaiValidationError("sonzai/type-mismatch", `Expected array for ${spec}`);
        return;
      case ":sonzai/FormSet":
        if (!(val instanceof Set) && !Array.isArray(val)) {
          throw new SonzaiValidationError("sonzai/type-mismatch", "Expected Set or Array for :sonzai/FormSet");
        }
        return;
      case ":sonzai/FormMap":
      case ":sonzai/Record":
        if (typeof val !== "object" || val === null || Array.isArray(val) || val instanceof Uint8Array) {
          throw new SonzaiValidationError("sonzai/type-mismatch", `Expected record object for ${spec}`);
        }
        return;
      case ":sonzai/EffectRow":
      case ":sonzai/CapabilitySet": {
        const items = val instanceof Set ? [...val] : Array.isArray(val) ? val : null;
        if (!items) throw new SonzaiValidationError("sonzai/type-mismatch", `Expected set/array for ${spec}`);
        for (const item of items) {
          if (typeof item !== "string" || !item.startsWith(":")) {
            throw new SonzaiValidationError("sonzai/type-mismatch", `Expected keyword element in ${spec}`);
          }
          if (spec === ":sonzai/CapabilitySet" && (FORBIDDEN_CAPS.has(item) || item.startsWith(":ambient/") || item.includes("*"))) {
            throw new SonzaiValidationError(
              "sonzai/authority-mint-from-cid",
              `Forbidden ambient or wildcard capability '${item}'`,
            );
          }
        }
        return;
      }
      case ":sonzai/Union":
      case ":sonzai/Option":
      case ":sonzai/Result":
        return;
      default:
        throw new SonzaiValidationError("sonzai/invalid-type-spec", `Unknown Sonzai type tag ${String(spec)}`);
    }
  }

  switch (spec.kind) {
    case ":sonzai/Vector":
      if (!Array.isArray(val)) throw new SonzaiValidationError("sonzai/type-mismatch", "Expected array");
      if (spec.elem !== undefined) {
        for (const el of val) validateSonzaiValue(spec.elem, el, depth + 1);
      }
      return;
    case ":sonzai/FormSet": {
      const items = val instanceof Set ? [...val] : Array.isArray(val) ? val : null;
      if (!items) throw new SonzaiValidationError("sonzai/type-mismatch", "Expected Set or Array");
      if (spec.elem !== undefined) {
        for (const el of items) validateSonzaiValue(spec.elem, el, depth + 1);
      }
      return;
    }
    case ":sonzai/FormMap": {
      if (typeof val !== "object" || val === null || Array.isArray(val) || val instanceof Uint8Array) {
        throw new SonzaiValidationError("sonzai/type-mismatch", "Expected map object");
      }
      for (const [k, fv] of Object.entries(val as Record<string, unknown>)) {
        if (spec.key !== undefined) validateSonzaiValue(spec.key, k, depth + 1);
        if (spec.val !== undefined) validateSonzaiValue(spec.val, fv, depth + 1);
      }
      return;
    }
    case ":sonzai/Record": {
      if (typeof val !== "object" || val === null || Array.isArray(val) || val instanceof Uint8Array) {
        throw new SonzaiValidationError("sonzai/type-mismatch", "Expected record object");
      }
      const rec = val as Record<string, unknown>;
      const reqFields = spec.required ?? Object.keys(spec.fields);
      const closed = spec.closed ?? true;
      for (const rk of reqFields) {
        if (!(rk in rec) || rec[rk] === undefined) {
          throw new SonzaiValidationError("sonzai/missing-required-field", `Missing required record field '${rk}'`);
        }
      }
      for (const [fk, fv] of Object.entries(rec)) {
        if (fv === undefined) continue;
        if (!(fk in spec.fields)) {
          if (closed) {
            throw new SonzaiValidationError("sonzai/unexpected-record-field", `Unexpected closed record field '${fk}'`);
          }
          continue;
        }
        validateSonzaiValue(spec.fields[fk]!, fv, depth + 1);
      }
      return;
    }
    case ":sonzai/Union": {
      for (const mem of spec.members) {
        try {
          validateSonzaiValue(mem, val, depth + 1);
          return;
        } catch {
          // try next union member
        }
      }
      throw new SonzaiValidationError("sonzai/union-mismatch", "Value matched no member of :sonzai/Union");
    }
    case ":sonzai/Option": {
      if (val === null || val === undefined || val === ":none") return;
      if (typeof val === "object" && val !== null && !Array.isArray(val)) {
        const obj = val as Record<string, unknown>;
        if ("some" in obj) {
          if (Object.keys(obj).length !== 1) {
            throw new SonzaiValidationError("sonzai/invalid-option", "Tagged option {:some ...} must have 1 key");
          }
          validateSonzaiValue(spec.inner, obj.some, depth + 1);
          return;
        }
      }
      validateSonzaiValue(spec.inner, val, depth + 1);
      return;
    }
    case ":sonzai/Result": {
      if (typeof val !== "object" || val === null || Array.isArray(val)) {
        throw new SonzaiValidationError("sonzai/invalid-result", "Expected result map {:ok ...} or {:err ...}");
      }
      const obj = val as Record<string, unknown>;
      const keys = Object.keys(obj);
      if (keys.length !== 1 || !("ok" in obj || "err" in obj)) {
        throw new SonzaiValidationError("sonzai/invalid-result", "Result must carry exactly one of :ok or :err");
      }
      if ("ok" in obj) validateSonzaiValue(spec.ok, obj.ok, depth + 1);
      else validateSonzaiValue(spec.err, obj.err, depth + 1);
      return;
    }
  }
}

export function validateKotoba296Ceiling(record: Readonly<Record<string, unknown>>): void {
  const strictHw = record.strictHardwareVerified;
  if (strictHw === true) return;
  if (strictHw === false || "hardwareGateScore" in record || "hardwareValidationSignoff" in record || "physicalP5Verified" in record) {
    const hwGate = record.hardwareGateScore;
    if (typeof hwGate === "number" && hwGate > 0) {
      throw new SonzaiValidationError(
        "sonzai/kotoba-296-hardware-conflation",
        `KOTOBA-296 ceiling breach: hardwareGateScore=${hwGate} > 0 while strictHardwareVerified !== true`,
      );
    }
    const signoff = record.hardwareValidationSignoff;
    if (typeof signoff === "number" && signoff > 0) {
      throw new SonzaiValidationError(
        "sonzai/kotoba-296-hardware-conflation",
        `KOTOBA-296 ceiling breach: hardwareValidationSignoff=${signoff} > 0 while strictHardwareVerified !== true`,
      );
    }
    const drivers = record.hardwareDrivers;
    if (typeof drivers === "number" && drivers > 15) {
      throw new SonzaiValidationError(
        "sonzai/kotoba-296-hardware-conflation",
        `KOTOBA-296 ceiling breach: hardwareDrivers=${drivers} > 15 while strictHardwareVerified !== true`,
      );
    }
    if (record.physicalP5Verified === true) {
      throw new SonzaiValidationError(
        "sonzai/kotoba-296-hardware-conflation",
        "KOTOBA-296 ceiling breach: physicalP5Verified=true while strictHardwareVerified !== true",
      );
    }
  }
}

// ── Sonzai SDK Store, ObjectSet, Pure Functions & 2-Phase Actions ───────────

export interface SonzaiObjectTypeDef {
  readonly apiName: string;
  readonly displayName: string;
  readonly pluralDisplayName: string;
  readonly primaryKey: string;
  readonly titleProperty: string;
  readonly fields: Readonly<Record<string, SonzaiTypeSpec>>;
  readonly required?: readonly string[];
  readonly closed?: boolean;
}

export interface SonzaiLinkTypeDef {
  readonly apiName: string;
  readonly sourceType: string;
  readonly targetType: string;
  readonly foreignKeyProperty?: string;
  readonly cardinality: "one-to-one" | "one-to-many" | "many-to-one" | "many-to-many";
}

export interface SonzaiFunctionDef<I = Record<string, unknown>, O = unknown> {
  readonly apiName: string;
  readonly effectRow: readonly string[];
  readonly authoritySource: "pure-no-authority" | "host-grant-intersection";
  readonly inputSchema?: SonzaiTypeSpec;
  readonly outputSchema?: SonzaiTypeSpec;
  readonly impl: (input: I, view: ReadonlySonzaiView) => O;
}

export interface ActionGrantContext {
  readonly actor: string;
  readonly grantSource: "host-grant-intersection" | "pure-no-authority" | "cid-possession" | "ambient";
  readonly grantedCapabilities: readonly string[];
}

export interface ActionContext {
  readonly store: SonzaiStore;
  readonly grant: ActionGrantContext;
  readonly baseDataRootCid: string;
}

export interface SonzaiActionDef<P = Record<string, unknown>> {
  readonly apiName: string;
  readonly displayName: string;
  readonly modes: readonly ("VALIDATE_ONLY" | "VALIDATE_AND_EXECUTE")[];
  readonly authoritySource: "host-grant-intersection" | "pure-no-authority" | "cid-possession";
  readonly receiptRequired: boolean;
  readonly effectRow: readonly string[];
  readonly capabilities: readonly string[];
  readonly paramSchema?: SonzaiTypeSpec;
  readonly execute?: (params: P, ctx: ActionContext) => void;
}

export interface AdmittedObjectRecord<T = Record<string, unknown>> {
  readonly typeApiName: string;
  readonly primaryKey: string;
  readonly valueCid: string;
  readonly value: T;
}

export interface AdmittedLinkRecord {
  readonly linkApiName: string;
  readonly sourceType: string;
  readonly sourceId: string;
  readonly targetType: string;
  readonly targetId: string;
  readonly linkCid: string;
}

export interface ExecutionReceipt {
  readonly schema: "kotoba.sonzai.receipt/v1";
  readonly receiptCid: string;
  readonly actionApiName: string;
  readonly phase: "VALIDATE_ONLY" | "VALIDATE_AND_EXECUTE";
  readonly verdict: "validated" | "executed" | "denied";
  readonly actor: string;
  readonly authoritySource: string;
  readonly intersectedCapabilities: readonly string[];
  readonly baseDataRootCid: string;
  readonly nextDataRootCid: string;
  readonly ambientAuthorityMinted: false;
  readonly errorCode?: SonzaiErrorCode;
  readonly reason?: string;
}

export interface ActionValidationResult {
  readonly ok: boolean;
  readonly errorCode?: SonzaiErrorCode;
  readonly reason?: string;
  readonly receipt: ExecutionReceipt;
}

export interface DerivationRecord<O = unknown> {
  readonly schema: "kotoba.sonzai.derivation/v1";
  readonly derivationCid: string;
  readonly functionApiName: string;
  readonly dataRootCid: string;
  readonly inputCid: string;
  readonly outputCid: string;
  readonly output: O;
}

export interface StoreSnapshot {
  readonly branchName: string;
  readonly dataRootCid: string;
  readonly objectsByType: ReadonlyMap<string, ReadonlyMap<string, AdmittedObjectRecord>>;
  readonly linksByType: ReadonlyMap<string, readonly AdmittedLinkRecord[]>;
}

export interface ScenarioDiff {
  readonly scenarioName: string;
  readonly baseDataRootCid: string;
  readonly scenarioDataRootCid: string;
  readonly added: readonly { readonly typeApiName: string; readonly primaryKey: string; readonly valueCid: string }[];
  readonly updated: readonly { readonly typeApiName: string; readonly primaryKey: string; readonly oldCid: string; readonly newCid: string }[];
  readonly removed: readonly { readonly typeApiName: string; readonly primaryKey: string; readonly valueCid: string }[];
}

export type WhereFilter =
  | {
      readonly field: string;
      readonly op: "eq" | "neq" | "gt" | "gte" | "lt" | "lte" | "in" | "contains";
      readonly value: unknown;
    }
  | { readonly and: readonly WhereFilter[] }
  | { readonly or: readonly WhereFilter[] }
  | { readonly not: WhereFilter }
  | ((obj: Record<string, unknown>) => boolean);

export type AggregateSpec =
  | { readonly op: "count" }
  | { readonly op: "sum" | "min" | "max" | "avg" | "geometricMean"; readonly field: string }
  | { readonly op: "weightedBp"; readonly field: string; readonly weightField: string };

export interface ReadonlySonzaiView {
  readonly dataRootCid: string;
  objects<T extends Record<string, unknown> = Record<string, unknown>>(typeApiName: string): ObjectSet<T>;
}

function evalWhereFilter(obj: Record<string, unknown>, filter: WhereFilter): boolean {
  if (typeof filter === "function") return filter(obj);
  if ("and" in filter) return filter.and.every((f) => evalWhereFilter(obj, f));
  if ("or" in filter) return filter.or.some((f) => evalWhereFilter(obj, f));
  if ("not" in filter) return !evalWhereFilter(obj, filter.not);

  const actual = obj[filter.field];
  switch (filter.op) {
    case "eq":
      return actual === filter.value;
    case "neq":
      return actual !== filter.value;
    case "gt":
      return typeof actual === "number" && typeof filter.value === "number" && actual > filter.value;
    case "gte":
      return typeof actual === "number" && typeof filter.value === "number" && actual >= filter.value;
    case "lt":
      return typeof actual === "number" && typeof filter.value === "number" && actual < filter.value;
    case "lte":
      return typeof actual === "number" && typeof filter.value === "number" && actual <= filter.value;
    case "in":
      return Array.isArray(filter.value) && filter.value.includes(actual);
    case "contains":
      return (
        (typeof actual === "string" && typeof filter.value === "string" && actual.includes(filter.value)) ||
        (Array.isArray(actual) && actual.includes(filter.value))
      );
  }
}

export class ObjectSet<T extends Record<string, unknown> = Record<string, unknown>> {
  private readonly store: SonzaiStore;
  readonly typeApiName: string;
  private readonly records: readonly AdmittedObjectRecord<T>[];

  constructor(store: SonzaiStore, typeApiName: string, records: readonly AdmittedObjectRecord<T>[]) {
    this.store = store;
    this.typeApiName = typeApiName;
    this.records = records;
  }

  where(filter: WhereFilter): ObjectSet<T> {
    const filtered = this.records.filter((r) => evalWhereFilter(r.value, filter));
    return new ObjectSet<T>(this.store, this.typeApiName, filtered);
  }

  searchAround<U extends Record<string, unknown> = Record<string, unknown>>(
    linkApiName: string,
    direction: "out" | "in" = "out",
  ): ObjectSet<U> {
    const linkDef = this.store.getLinkType(linkApiName);
    const links = this.store.getLinks(linkApiName);
    const keySet = new Set(this.records.map((r) => r.primaryKey));
    const targetType = direction === "out" ? linkDef.targetType : linkDef.sourceType;
    const expectedCurrentType = direction === "out" ? linkDef.sourceType : linkDef.targetType;
    if (this.typeApiName !== expectedCurrentType) {
      throw new SonzaiValidationError(
        "sonzai/dangling-reference",
        `LinkType '${linkApiName}' (${direction}) expects '${expectedCurrentType}', got '${this.typeApiName}'`,
      );
    }

    const nextIds = new Set<string>();
    for (const l of links) {
      if (direction === "out" && keySet.has(l.sourceId)) nextIds.add(l.targetId);
      if (direction === "in" && keySet.has(l.targetId)) nextIds.add(l.sourceId);
    }
    const targetMap = this.store.getObjectMap(targetType);
    const nextRecords: AdmittedObjectRecord<U>[] = [];
    for (const id of nextIds) {
      const hit = targetMap.get(id);
      if (hit) nextRecords.push(hit as AdmittedObjectRecord<U>);
    }
    return new ObjectSet<U>(this.store, targetType, nextRecords);
  }

  orderBy(field: string, direction: "asc" | "desc" = "asc"): ObjectSet<T> {
    const mult = direction === "asc" ? 1 : -1;
    const sorted = [...this.records].sort((a, b) => {
      const av = a.value[field];
      const bv = b.value[field];
      if (av === bv) return a.primaryKey.localeCompare(b.primaryKey);
      if (typeof av === "number" && typeof bv === "number") return (av - bv) * mult;
      return String(av ?? "").localeCompare(String(bv ?? "")) * mult;
    });
    return new ObjectSet<T>(this.store, this.typeApiName, sorted);
  }

  limit(n: number): ObjectSet<T> {
    if (!Number.isInteger(n) || n < 0) {
      throw new SonzaiValidationError("sonzai/invalid-type-spec", `ObjectSet limit must be >= 0, got ${n}`);
    }
    return new ObjectSet<T>(this.store, this.typeApiName, this.records.slice(0, n));
  }

  all(): readonly T[] {
    return this.records.map((r) => r.value);
  }

  first(): T | undefined {
    return this.records[0]?.value;
  }

  count(): number {
    return this.records.length;
  }

  aggregate(spec: AggregateSpec): number {
    if (spec.op === "count") return this.records.length;
    if (this.records.length === 0) return 0;

    if (spec.op === "weightedBp") {
      let weightedSum = 0;
      for (const r of this.records) {
        const v = Number(r.value[spec.field] ?? 0);
        const w = Number(r.value[spec.weightField] ?? 0);
        weightedSum += v * w;
      }
      return Math.round((weightedSum / 1000) * 100) / 100;
    }

    const nums = this.records.map((r) => Number(r.value[spec.field] ?? 0));
    if (spec.op === "sum") return nums.reduce((a, b) => a + b, 0);
    if (spec.op === "min") return Math.min(...nums);
    if (spec.op === "max") return Math.max(...nums);
    if (spec.op === "avg") return Math.round((nums.reduce((a, b) => a + b, 0) / nums.length) * 100) / 100;
    const logSum = nums.reduce((acc, v) => acc + Math.log(Math.max(v, 1)), 0);
    return Math.round(Math.exp(logSum / nums.length) * 100) / 100;
  }
}

export class SonzaiStore implements ReadonlySonzaiView {
  readonly branchName: string;
  private readonly objectTypes: Map<string, SonzaiObjectTypeDef>;
  private readonly linkTypes: Map<string, SonzaiLinkTypeDef>;
  private readonly functions: Map<string, SonzaiFunctionDef<any, any>>;
  private readonly actions: Map<string, SonzaiActionDef<any>>;
  private objectsByType: Map<string, Map<string, AdmittedObjectRecord>>;
  private linksByType: Map<string, AdmittedLinkRecord[]>;
  private history: StoreSnapshot[];
  private currentRootCid: string;
  private readonly baseSnapshot?: StoreSnapshot;

  constructor(options?: {
    branchName?: string;
    objectTypes?: Map<string, SonzaiObjectTypeDef>;
    linkTypes?: Map<string, SonzaiLinkTypeDef>;
    functions?: Map<string, SonzaiFunctionDef<any, any>>;
    actions?: Map<string, SonzaiActionDef<any>>;
    objectsByType?: Map<string, Map<string, AdmittedObjectRecord>>;
    linksByType?: Map<string, AdmittedLinkRecord[]>;
    baseSnapshot?: StoreSnapshot;
  }) {
    this.branchName = options?.branchName ?? "main";
    this.objectTypes = options?.objectTypes ? new Map(options.objectTypes) : new Map();
    this.linkTypes = options?.linkTypes ? new Map(options.linkTypes) : new Map();
    this.functions = options?.functions ? new Map(options.functions) : new Map();
    this.actions = options?.actions ? new Map(options.actions) : new Map();
    this.objectsByType = cloneObjectsMap(options?.objectsByType);
    this.linksByType = cloneLinksMap(options?.linksByType);
    this.baseSnapshot = options?.baseSnapshot;
    this.currentRootCid = computeDataRootCid(this.branchName, this.objectsByType, this.linksByType);
    this.history = [this.captureSnapshot()];
  }

  get dataRootCid(): string {
    return this.currentRootCid;
  }

  get snapshots(): readonly StoreSnapshot[] {
    return this.history;
  }

  registerObjectType(def: SonzaiObjectTypeDef): this {
    this.objectTypes.set(def.apiName, def);
    if (!this.objectsByType.has(def.apiName)) {
      this.objectsByType.set(def.apiName, new Map());
    }
    return this;
  }

  registerLinkType(def: SonzaiLinkTypeDef): this {
    if (!this.objectTypes.has(def.sourceType) || !this.objectTypes.has(def.targetType)) {
      throw new SonzaiValidationError(
        "sonzai/dangling-reference",
        `LinkType '${def.apiName}' references unknown source '${def.sourceType}' or target '${def.targetType}'`,
      );
    }
    this.linkTypes.set(def.apiName, def);
    if (!this.linksByType.has(def.apiName)) {
      this.linksByType.set(def.apiName, []);
    }
    return this;
  }

  registerFunction<I, O>(def: SonzaiFunctionDef<I, O>): this {
    if (def.effectRow.length > 0 || def.authoritySource !== "pure-no-authority") {
      throw new SonzaiValidationError(
        "sonzai/pure-function-violation",
        `FunctionType '${def.apiName}' must have empty effectRow and authoritySource='pure-no-authority'`,
      );
    }
    this.functions.set(def.apiName, def);
    return this;
  }

  registerActionType<P>(def: SonzaiActionDef<P>): this {
    if (def.authoritySource !== "host-grant-intersection" && def.authoritySource !== "pure-no-authority") {
      throw new SonzaiValidationError(
        "sonzai/authority-mint-from-cid",
        `ActionType '${def.apiName}' illegal authoritySource '${def.authoritySource}'`,
      );
    }
    if (def.modes.includes("VALIDATE_AND_EXECUTE") && !def.modes.includes("VALIDATE_ONLY")) {
      throw new SonzaiValidationError(
        "sonzai/missing-validate-only-mode",
        `ActionType '${def.apiName}' supporting VALIDATE_AND_EXECUTE must also support VALIDATE_ONLY`,
      );
    }
    if (def.effectRow.length > 0) {
      if (def.authoritySource !== "host-grant-intersection" || !def.receiptRequired) {
        throw new SonzaiValidationError(
          "sonzai/authority-mint-from-cid",
          `Effectful ActionType '${def.apiName}' requires host-grant-intersection and receiptRequired=true`,
        );
      }
      if (def.capabilities.length === 0) {
        throw new SonzaiValidationError(
          "sonzai/missing-capability",
          `Effectful ActionType '${def.apiName}' requires non-empty capabilities`,
        );
      }
    }
    this.actions.set(def.apiName, def);
    return this;
  }

  admitObject<T extends Record<string, unknown>>(typeApiName: string, obj: T): AdmittedObjectRecord<T> {
    const def = this.objectTypes.get(typeApiName);
    if (!def) {
      throw new SonzaiValidationError("sonzai/unknown-object-type", `Unknown ObjectType '${typeApiName}'`);
    }
    validateSonzaiValue(
      {
        kind: ":sonzai/Record",
        fields: def.fields,
        ...(def.required !== undefined ? { required: def.required } : {}),
        ...(def.closed !== undefined ? { closed: def.closed } : {}),
      },
      obj,
    );
    validateKotoba296Ceiling(obj);
    if ("tcb" in obj || "residualRisk" in obj) {
      const tcb = obj.tcb;
      const risk = obj.residualRisk;
      if (!Array.isArray(tcb) || tcb.length === 0 || !Array.isArray(risk) || risk.length === 0) {
        throw new SonzaiValidationError(
          "sonzai/claim-incomplete-boundary",
          `Object '${typeApiName}' must provide non-empty tcb and residualRisk`,
        );
      }
    }

    const pkRaw = obj[def.primaryKey];
    if (pkRaw === undefined || pkRaw === null || String(pkRaw).length === 0) {
      throw new SonzaiValidationError(
        "sonzai/missing-required-field",
        `Object '${typeApiName}' missing primary key '${def.primaryKey}'`,
      );
    }
    const primaryKey = String(pkRaw);
    const frozenVal = structuredClone(obj);
    const valueCid = hashJsonValueToCid({ typeApiName, primaryKey, value: frozenVal });
    const record: AdmittedObjectRecord<T> = {
      typeApiName,
      primaryKey,
      valueCid,
      value: frozenVal,
    };

    const nextObjects = cloneObjectsMap(this.objectsByType);
    const typeMap = nextObjects.get(typeApiName) ?? new Map<string, AdmittedObjectRecord>();
    typeMap.set(primaryKey, record);
    nextObjects.set(typeApiName, typeMap);
    this.objectsByType = nextObjects;
    this.advanceRoot();
    return record;
  }

  removeObject(typeApiName: string, primaryKey: string): boolean {
    const existing = this.objectsByType.get(typeApiName)?.get(primaryKey);
    if (!existing) return false;
    const nextObjects = cloneObjectsMap(this.objectsByType);
    nextObjects.get(typeApiName)!.delete(primaryKey);
    this.objectsByType = nextObjects;
    this.advanceRoot();
    return true;
  }

  admitLink(linkApiName: string, sourceId: string, targetId: string): AdmittedLinkRecord {
    const def = this.linkTypes.get(linkApiName);
    if (!def) {
      throw new SonzaiValidationError("sonzai/unknown-link-type", `Unknown LinkType '${linkApiName}'`);
    }
    if (!this.objectsByType.get(def.sourceType)?.has(sourceId)) {
      throw new SonzaiValidationError(
        "sonzai/dangling-reference",
        `Link '${linkApiName}' missing source object ${def.sourceType}#${sourceId}`,
      );
    }
    if (!this.objectsByType.get(def.targetType)?.has(targetId)) {
      throw new SonzaiValidationError(
        "sonzai/dangling-reference",
        `Link '${linkApiName}' missing target object ${def.targetType}#${targetId}`,
      );
    }

    const linkCid = hashJsonValueToCid({ linkApiName, sourceType: def.sourceType, sourceId, targetType: def.targetType, targetId });
    const rec: AdmittedLinkRecord = {
      linkApiName,
      sourceType: def.sourceType,
      sourceId,
      targetType: def.targetType,
      targetId,
      linkCid,
    };
    const nextLinks = cloneLinksMap(this.linksByType);
    const arr = nextLinks.get(linkApiName) ?? [];
    if (!arr.some((x) => x.sourceId === sourceId && x.targetId === targetId)) {
      arr.push(rec);
    }
    nextLinks.set(linkApiName, arr);
    this.linksByType = nextLinks;
    this.advanceRoot();
    return rec;
  }

  objects<T extends Record<string, unknown> = Record<string, unknown>>(typeApiName: string): ObjectSet<T> {
    if (!this.objectTypes.has(typeApiName)) {
      throw new SonzaiValidationError("sonzai/unknown-object-type", `Unknown ObjectType '${typeApiName}'`);
    }
    const map = this.objectsByType.get(typeApiName) ?? new Map<string, AdmittedObjectRecord>();
    const list = [...map.values()] as AdmittedObjectRecord<T>[];
    return new ObjectSet<T>(this, typeApiName, list);
  }

  getLinkType(linkApiName: string): SonzaiLinkTypeDef {
    const def = this.linkTypes.get(linkApiName);
    if (!def) {
      throw new SonzaiValidationError("sonzai/unknown-link-type", `Unknown LinkType '${linkApiName}'`);
    }
    return def;
  }

  getLinks(linkApiName: string): readonly AdmittedLinkRecord[] {
    return this.linksByType.get(linkApiName) ?? [];
  }

  getObjectMap(typeApiName: string): ReadonlyMap<string, AdmittedObjectRecord> {
    return this.objectsByType.get(typeApiName) ?? new Map();
  }

  branch(branchName: string): SonzaiStore {
    return new SonzaiStore({
      branchName,
      objectTypes: this.objectTypes,
      linkTypes: this.linkTypes,
      functions: this.functions,
      actions: this.actions,
      objectsByType: this.objectsByType,
      linksByType: this.linksByType,
    });
  }

  scenario(scenarioName: string): SonzaiStore {
    return new SonzaiStore({
      branchName: `scenario:${scenarioName}`,
      objectTypes: this.objectTypes,
      linkTypes: this.linkTypes,
      functions: this.functions,
      actions: this.actions,
      objectsByType: this.objectsByType,
      linksByType: this.linksByType,
      baseSnapshot: this.captureSnapshot(),
    });
  }

  diffFromBase(): ScenarioDiff {
    const base = this.baseSnapshot ?? this.history[0]!;
    const added: { typeApiName: string; primaryKey: string; valueCid: string }[] = [];
    const updated: { typeApiName: string; primaryKey: string; oldCid: string; newCid: string }[] = [];
    const removed: { typeApiName: string; primaryKey: string; valueCid: string }[] = [];

    const allTypes = new Set([...base.objectsByType.keys(), ...this.objectsByType.keys()]);
    for (const typeApiName of allTypes) {
      const baseMap = base.objectsByType.get(typeApiName) ?? new Map<string, AdmittedObjectRecord>();
      const curMap = this.objectsByType.get(typeApiName) ?? new Map<string, AdmittedObjectRecord>();
      for (const [pk, rec] of curMap) {
        const oldRec = baseMap.get(pk);
        if (!oldRec) {
          added.push({ typeApiName, primaryKey: pk, valueCid: rec.valueCid });
        } else if (oldRec.valueCid !== rec.valueCid) {
          updated.push({ typeApiName, primaryKey: pk, oldCid: oldRec.valueCid, newCid: rec.valueCid });
        }
      }
      for (const [pk, oldRec] of baseMap) {
        if (!curMap.has(pk)) {
          removed.push({ typeApiName, primaryKey: pk, valueCid: oldRec.valueCid });
        }
      }
    }

    return {
      scenarioName: this.branchName,
      baseDataRootCid: base.dataRootCid,
      scenarioDataRootCid: this.currentRootCid,
      added,
      updated,
      removed,
    };
  }

  compute<I, O>(fnApiName: string, input: I): DerivationRecord<O> {
    const fn = this.functions.get(fnApiName);
    if (!fn) {
      throw new SonzaiValidationError("sonzai/unknown-function", `Unknown FunctionType '${fnApiName}'`);
    }
    if (fn.inputSchema !== undefined) {
      validateSonzaiValue(fn.inputSchema, input);
    }
    if (typeof input === "object" && input !== null && !Array.isArray(input)) {
      validateKotoba296Ceiling(input as Record<string, unknown>);
    }
    const output = fn.impl(input, this) as O;
    if (fn.outputSchema !== undefined) {
      validateSonzaiValue(fn.outputSchema, output);
    }
    const inputCid = hashJsonValueToCid(input);
    const outputCid = hashJsonValueToCid(output);
    const derivationCid = hashJsonValueToCid({
      schema: "kotoba.sonzai.derivation/v1",
      fnApiName,
      dataRootCid: this.currentRootCid,
      inputCid,
      outputCid,
    });
    return {
      schema: "kotoba.sonzai.derivation/v1",
      derivationCid,
      functionApiName: fnApiName,
      dataRootCid: this.currentRootCid,
      inputCid,
      outputCid,
      output,
    };
  }

  validateAction<P>(
    actionApiName: string,
    params: P,
    grantCtx: ActionGrantContext,
  ): ActionValidationResult {
    const action = this.actions.get(actionApiName);
    const baseDataRootCid = this.currentRootCid;
    const makeReceipt = (
      verdict: "validated" | "executed" | "denied",
      phase: "VALIDATE_ONLY" | "VALIDATE_AND_EXECUTE",
      nextRoot: string,
      caps: readonly string[],
      errorCode?: SonzaiErrorCode,
      reason?: string,
    ): ExecutionReceipt => {
      const body = {
        schema: "kotoba.sonzai.receipt/v1" as const,
        actionApiName,
        phase,
        verdict,
        actor: grantCtx.actor,
        authoritySource: grantCtx.grantSource,
        intersectedCapabilities: caps,
        baseDataRootCid,
        nextDataRootCid: nextRoot,
        ambientAuthorityMinted: false as const,
        ...(errorCode !== undefined ? { errorCode } : {}),
        ...(reason !== undefined ? { reason } : {}),
      };
      return {
        ...body,
        receiptCid: hashJsonValueToCid(body),
      };
    };

    if (!action) {
      const code: SonzaiErrorCode = "sonzai/unknown-action";
      const msg = `Unknown ActionType '${actionApiName}'`;
      return {
        ok: false,
        errorCode: code,
        reason: msg,
        receipt: makeReceipt("denied", "VALIDATE_ONLY", baseDataRootCid, [], code, msg),
      };
    }

    try {
      if (grantCtx.grantSource === "cid-possession" || grantCtx.grantSource === "ambient") {
        throw new SonzaiValidationError(
          "sonzai/authority-mint-from-cid",
          `Illegal grantSource '${grantCtx.grantSource}': CID possession and ambient authority are refused`,
        );
      }
      if (!action.modes.includes("VALIDATE_ONLY")) {
        throw new SonzaiValidationError(
          "sonzai/missing-validate-only-mode",
          `Action '${actionApiName}' lacks required VALIDATE_ONLY mode`,
        );
      }

      const grantedSet = new Set(grantCtx.grantedCapabilities);
      for (const g of grantedSet) {
        if (FORBIDDEN_CAPS.has(g) || g.startsWith(":ambient/") || g.includes("*")) {
          throw new SonzaiValidationError(
            "sonzai/authority-mint-from-cid",
            `Forbidden ambient or wildcard granted capability '${g}'`,
          );
        }
      }

      const intersected = action.capabilities.filter((cap) => grantedSet.has(cap));
      if (action.effectRow.length > 0 && action.authoritySource !== "host-grant-intersection") {
        throw new SonzaiValidationError(
          "sonzai/authority-mint-from-cid",
          `Effectful action '${actionApiName}' requires host-grant-intersection`,
        );
      }
      if (action.effectRow.length > 0 && grantCtx.grantSource !== "host-grant-intersection") {
        throw new SonzaiValidationError(
          "sonzai/authority-mint-from-cid",
          `Effectful action '${actionApiName}' requires grantSource='host-grant-intersection'`,
        );
      }
      if (intersected.length !== action.capabilities.length) {
        const missing = action.capabilities.filter((c) => !grantedSet.has(c));
        throw new SonzaiValidationError(
          "sonzai/missing-capability",
          `Missing host-granted capabilities for '${actionApiName}': ${missing.join(", ")}`,
        );
      }
      if (action.paramSchema !== undefined) {
        validateSonzaiValue(action.paramSchema, params);
      }
      if (typeof params === "object" && params !== null && !Array.isArray(params)) {
        validateKotoba296Ceiling(params as Record<string, unknown>);
      }

      return {
        ok: true,
        receipt: makeReceipt("validated", "VALIDATE_ONLY", baseDataRootCid, intersected),
      };
    } catch (err) {
      const sErr =
        err instanceof SonzaiValidationError
          ? err
          : new SonzaiValidationError("sonzai/invalid-type-spec", String(err));
      return {
        ok: false,
        errorCode: sErr.code,
        reason: sErr.detail,
        receipt: makeReceipt("denied", "VALIDATE_ONLY", baseDataRootCid, [], sErr.code, sErr.detail),
      };
    }
  }

  executeAction<P>(actionApiName: string, params: P, grantCtx: ActionGrantContext): ExecutionReceipt {
    const action = this.actions.get(actionApiName);
    const baseDataRootCid = this.currentRootCid;
    if (!action) {
      const deniedBody = {
        schema: "kotoba.sonzai.receipt/v1" as const,
        actionApiName,
        phase: "VALIDATE_AND_EXECUTE" as const,
        verdict: "denied" as const,
        actor: grantCtx.actor,
        authoritySource: grantCtx.grantSource,
        intersectedCapabilities: [] as string[],
        baseDataRootCid,
        nextDataRootCid: baseDataRootCid,
        ambientAuthorityMinted: false as const,
        errorCode: "sonzai/unknown-action" as const,
        reason: `Unknown ActionType '${actionApiName}'`,
      };
      const receipt: ExecutionReceipt = { ...deniedBody, receiptCid: hashJsonValueToCid(deniedBody) };
      throw new SonzaiValidationError("sonzai/unknown-action", deniedBody.reason, receipt);
    }

    if (!action.modes.includes("VALIDATE_AND_EXECUTE")) {
      const deniedBody = {
        schema: "kotoba.sonzai.receipt/v1" as const,
        actionApiName,
        phase: "VALIDATE_AND_EXECUTE" as const,
        verdict: "denied" as const,
        actor: grantCtx.actor,
        authoritySource: grantCtx.grantSource,
        intersectedCapabilities: [] as string[],
        baseDataRootCid,
        nextDataRootCid: baseDataRootCid,
        ambientAuthorityMinted: false as const,
        errorCode: "sonzai/execute-not-permitted" as const,
        reason: `Action '${actionApiName}' does not permit VALIDATE_AND_EXECUTE`,
      };
      const receipt: ExecutionReceipt = { ...deniedBody, receiptCid: hashJsonValueToCid(deniedBody) };
      throw new SonzaiValidationError("sonzai/execute-not-permitted", deniedBody.reason, receipt);
    }

    const validation = this.validateAction(actionApiName, params, grantCtx);
    if (!validation.ok) {
      const code = validation.errorCode ?? "sonzai/invalid-type-spec";
      const reason = validation.reason ?? "Action validation failed";
      const deniedBody = {
        schema: "kotoba.sonzai.receipt/v1" as const,
        actionApiName,
        phase: "VALIDATE_AND_EXECUTE" as const,
        verdict: "denied" as const,
        actor: grantCtx.actor,
        authoritySource: grantCtx.grantSource,
        intersectedCapabilities: [] as string[],
        baseDataRootCid,
        nextDataRootCid: baseDataRootCid,
        ambientAuthorityMinted: false as const,
        errorCode: code,
        reason,
      };
      const receipt: ExecutionReceipt = { ...deniedBody, receiptCid: hashJsonValueToCid(deniedBody) };
      throw new SonzaiValidationError(code, reason, receipt);
    }

    if (action.execute) {
      action.execute(params, { store: this, grant: grantCtx, baseDataRootCid });
    }
    const nextDataRootCid = this.currentRootCid;
    const execBody = {
      schema: "kotoba.sonzai.receipt/v1" as const,
      actionApiName,
      phase: "VALIDATE_AND_EXECUTE" as const,
      verdict: "executed" as const,
      actor: grantCtx.actor,
      authoritySource: grantCtx.grantSource,
      intersectedCapabilities: validation.receipt.intersectedCapabilities,
      baseDataRootCid,
      nextDataRootCid,
      ambientAuthorityMinted: false as const,
    };
    return {
      ...execBody,
      receiptCid: hashJsonValueToCid(execBody),
    };
  }

  private captureSnapshot(): StoreSnapshot {
    return {
      branchName: this.branchName,
      dataRootCid: this.currentRootCid,
      objectsByType: cloneObjectsMap(this.objectsByType),
      linksByType: cloneLinksMap(this.linksByType),
    };
  }

  private advanceRoot(): void {
    this.currentRootCid = computeDataRootCid(this.branchName, this.objectsByType, this.linksByType);
    this.history.push(this.captureSnapshot());
  }
}

function cloneObjectsMap(
  src?: ReadonlyMap<string, ReadonlyMap<string, AdmittedObjectRecord>>,
): Map<string, Map<string, AdmittedObjectRecord>> {
  const out = new Map<string, Map<string, AdmittedObjectRecord>>();
  if (!src) return out;
  for (const [k, inner] of src) {
    out.set(k, new Map(inner));
  }
  return out;
}

function cloneLinksMap(
  src?: ReadonlyMap<string, readonly AdmittedLinkRecord[]>,
): Map<string, AdmittedLinkRecord[]> {
  const out = new Map<string, AdmittedLinkRecord[]>();
  if (!src) return out;
  for (const [k, list] of src) {
    out.set(k, [...list]);
  }
  return out;
}

function computeDataRootCid(
  branchName: string,
  objectsByType: ReadonlyMap<string, ReadonlyMap<string, AdmittedObjectRecord>>,
  linksByType: ReadonlyMap<string, readonly AdmittedLinkRecord[]>,
): string {
  const objectsCanon: Record<string, Record<string, string>> = {};
  for (const typeName of [...objectsByType.keys()].sort()) {
    const typeMap = objectsByType.get(typeName)!;
    const rec: Record<string, string> = {};
    for (const pk of [...typeMap.keys()].sort()) {
      rec[pk] = typeMap.get(pk)!.valueCid;
    }
    objectsCanon[typeName] = rec;
  }
  const linksCanon: Record<string, readonly string[]> = {};
  for (const linkName of [...linksByType.keys()].sort()) {
    linksCanon[linkName] = linksByType
      .get(linkName)!
      .map((l) => l.linkCid)
      .sort();
  }
  return hashJsonValueToCid({ branchName, objectsCanon, linksCanon });
}
