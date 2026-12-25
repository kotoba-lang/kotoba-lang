#!/usr/bin/env python3
"""Conformance suite comparing site/play/amu-play.wasm against native bin/x86_64-linux/amu.

Runs 34 cases inside node:24-slim (--network=none) for amu-play.wasm and
compares the compiled guest output, exit status, and compiler error code
against the native Amu compiler on Linux x86_64.
"""
import argparse
import hashlib
import json
import subprocess
import sys
import tempfile
from pathlib import Path

CASES = [
    ("min-42", "ok", "(ns play.ex (:export [main]))\n(defn main [] :i64 42)\n", "42"),
    ("double-21", "ok", "(ns play.ex (:export [main]))\n(defn double [n :i64] :i64 (+ n n))\n(defn main [] :i64 (double 21))\n", "42"),
    ("add", "ok", "(ns play.ex (:export [main]))\n(defn main [] :i64 (+ 19 23))\n", "42"),
    ("sub-neg", "ok", "(ns play.ex (:export [main]))\n(defn main [] :i64 (- 10 52))\n", "-42"),
    ("mul", "ok", "(ns play.ex (:export [main]))\n(defn main [] :i64 (* 6 7))\n", "42"),
    ("quot", "ok", "(ns play.ex (:export [main]))\n(defn main [] :i64 (quot 85 2))\n", "42"),
    ("rem", "ok", "(ns play.ex (:export [main]))\n(defn main [] :i64 (rem 100 58))\n", "42"),
    ("bit-and", "ok", "(ns play.ex (:export [main]))\n(defn main [] :i64 (bit-and 255 42))\n", "42"),
    ("bit-or", "ok", "(ns play.ex (:export [main]))\n(defn main [] :i64 (bit-or 32 10))\n", "42"),
    ("bit-xor", "ok", "(ns play.ex (:export [main]))\n(defn main [] :i64 (bit-xor 63 21))\n", "42"),
    ("shift-left", "ok", "(ns play.ex (:export [main]))\n(defn main [] :i64 (i64-shift-left 21 1))\n", "42"),
    ("shift-right", "ok", "(ns play.ex (:export [main]))\n(defn main [] :i64 (i64-shift-right 84 1))\n", "42"),
    ("overflow-max-plus-1", "ok", "(ns play.ex (:export [main]))\n(defn main [] :i64 (+ 9223372036854775807 1))\n", "-9223372036854775808"),
    ("underflow-min-minus-1", "ok", "(ns play.ex (:export [main]))\n(defn main [] :i64 (- -9223372036854775808 1))\n", "9223372036854775807"),
    ("mul-wrap", "ok", "(ns play.ex (:export [main]))\n(defn main [] :i64 (* 9223372036854775807 2))\n", "-2"),
    ("let-chain", "ok", "(ns play.ex (:export [main]))\n(defn main [] :i64 (let [a 10 b (+ a 11) c (* b 2)] c))\n", "42"),
    ("if-true", "ok", "(ns play.ex (:export [main]))\n(defn main [] :i64 (if (< 1 2) 42 0))\n", "42"),
    ("if-false", "ok", "(ns play.ex (:export [main]))\n(defn main [] :i64 (if (= 1 2) 0 42))\n", "42"),
    ("bool-and-or", "ok", "(ns play.ex (:export [main]))\n(defn main [] :i64 (if (and (<= 1 1) (not (= 2 3))) 42 0))\n", "42"),
    ("cond-branch", "ok", "(ns play.ex (:export [main]))\n(defn- cls [n :i64] :i64 (cond (< n 0) -1 (= n 0) 0 :else 1))\n(defn main [] :i64 (+ (cls -5) (cls 0) (cls 9)))\n", "0"),
    ("recursion-fact-10", "ok", "(ns play.ex (:export [main]))\n(defn- fact [n :i64] :i64 (if (<= n 1) 1 (* n (fact (- n 1)))))\n(defn main [] :i64 (fact 10))\n", "3628800"),
    ("recursion-fib-12", "ok", "(ns play.ex (:export [main]))\n(defn- fib [n :i64] :i64 (if (< n 2) n (+ (fib (- n 1)) (fib (- n 2)))))\n(defn main [] :i64 (fib 12))\n", "144"),
    ("deep-tail-rec", "ok", "(ns play.ex (:export [main]))\n(defn- countdown [n :i64 acc :i64] :i64 (if (= n 0) acc (countdown (- n 1) (+ acc 1))))\n(defn main [] :i64 (countdown 5000 0))\n", "5000"),
    ("loop-recur-sum", "ok", "(ns play.ex (:export [main]))\n(defn main [] :i64 (loop [i 1 s 0] (if (> i 100) s (recur (+ i 1) (+ s i)))))\n", "5050"),
    ("multi-helper", "ok", "(ns play.ex (:export [main]))\n(defn- sq [x :i64] :i64 (* x x))\n(defn- sum-sq [a :i64 b :i64] :i64 (+ (sq a) (sq b)))\n(defn main [] :i64 (sum-sq 3 4))\n", "25"),
    ("vector-at", "ok", "(ns play.ex (:export [main]))\n(defn main [] :i64 (let [v [10 20 12]] (+ (vector-at v 0) (+ (vector-at v 1) (vector-at v 2)))))\n", "42"),
    ("string-len", "ok", "(ns play.ex (:export [main]))\n(defn main [] :i64 (string-length \"kotoba\"))\n", "6"),
    ("io-write", "ok", "(ns play.ex (:export [main]))\n(defn main [] :i64 (let [_ (typed-cap-call :io/write :string :string \"hi\\n\")] 0))\n", "0"),
    ("type-err-plus-str", "compile-err", "(ns play.ex (:export [main]))\n(defn main [] :i64 (+ 1 \"hello\"))\n", "E2104"),
    ("type-err-ret", "compile-err", "(ns play.ex (:export [main]))\n(defn main [] :i64 true)\n", "E2121"),
    ("syntax-err-unclosed", "compile-err", "(ns play.ex (:export [main]))\n(defn main [] :i64 (+ 1 2)\n", "E1102"),
    ("syntax-err-extra-paren", "compile-err", "(ns play.ex (:export [main]))\n(defn main [] :i64 (+ 1 2)))\n", "E1101"),
    ("unbound-sym", "compile-err", "(ns play.ex (:export [main]))\n(defn main [] :i64 nope)\n", "E2102"),
    ("div-zero-trap", "trap", "(ns play.ex (:export [main]))\n(defn- z [] :i64 0)\n(defn main [] :i64 (quot 7 (z)))\n", ":SIG"),
    ("sieve-1m", "ok", "(ns primes (:export [main]))\n(defn- ones [n :i64] :vector-i64\n  (loop [i 0 v (vector-alloc n)] (if (= i n) v (recur (+ i 1) (vector-assoc! v i 1)))))\n(defn- cross-out [marks :vector-i64 step :i64] :vector-i64\n  (loop [i (* step step) v marks] (if (>= i (count v)) v (recur (+ i step) (vector-assoc! v i 0)))))\n(defn main [] :i64\n  (loop [step 2 marks (ones 1000000)]\n    (if (> (* step step) 1000000) (- (reduce + 0 marks) 2)\n      (recur (+ step 1) (cross-out marks step)))))\n", "78498"),
    ("inf-loop-fuel", "fuel-trap", "(ns play.ex (:export [main]))\n(defn main [] :i64 (loop [x 0] (recur (+ x 1))))\n", ":budget/fuel"),
]

JS_RUNNER = r"""
const fs = require("node:fs");
const enc = new TextEncoder();
const dec = new TextDecoder("utf-8", { fatal: false });
const FS2 = new Uint8Array([0, 70, 83, 50, 0]);
const isFs2 = (b) => b.length >= 6 && FS2.every((v, i) => b[i] === v);
const cat = (a, b) => { const c = new Uint8Array(a.length + b.length); c.set(a, 0); c.set(b, a.length); return c; };

function runCompiler(mod, source) {
  let memory, exitCode = null;
  const argv = ["amu", "compile", "main.kotoba", "--target", "wasm32-browser", "--output", "out.wasm"].map((s) => enc.encode(s + "\0"));
  const vfs = new Map([["main.kotoba", enc.encode(source)]]);
  const fds = new Map();
  let nextFd = 10;
  const outChunks = [], errChunks = [];
  const u8 = () => new Uint8Array(memory.buffer);
  const dv = () => new DataView(memory.buffer);
  const imports = {
    wasi_snapshot_preview1: {
      fd_write(fd, iovs, n, nw) {
        let total = 0; const d = dv(); const b = u8();
        for (let i = 0; i < n; i++) {
          const p = d.getUint32(iovs + i * 8, true), l = d.getUint32(iovs + i * 8 + 4, true);
          const s = b.slice(p, p + l);
          if (fd === 1) outChunks.push(s); else if (fd === 2) errChunks.push(s);
          total += l;
        }
        d.setUint32(nw, total, true); return 0;
      },
      fd_read() { return 8; },
      fd_pread(fd, iovs, n, off, nr) {
        const e = fds.get(fd); if (!e) return 8;
        const d = dv(); const b = u8(); const o = Number(off); let total = 0;
        for (let i = 0; i < n; i++) {
          const p = d.getUint32(iovs + i * 8, true), l = d.getUint32(iovs + i * 8 + 4, true);
          const k = Math.min(l, Math.max(0, e.length - o - total));
          if (k > 0) b.set(e.subarray(o + total, o + total + k), p);
          total += k;
        }
        d.setUint32(nr, total, true); return 0;
      },
      path_open(_d, _df, pp, pl, _of, _rb, _ri, _ff, out) {
        const raw = u8().slice(pp, pp + pl);
        let data;
        if (isFs2(raw)) {
          const op = raw[5], nul = raw.indexOf(0, 6);
          const name = dec.decode(raw.subarray(6, nul >= 0 ? nul : raw.length));
          const tail = nul >= 0 ? raw.subarray(nul + 1) : new Uint8Array(0);
          if (op === 68) data = cat(FS2, enc.encode(vfs.has(name) ? "1" : "0"));
          else if (op === 65) data = cat(FS2, vfs.get(name) || new Uint8Array(0));
          else if (op === 66) { vfs.set(name, tail); data = cat(FS2, enc.encode(String(tail.length))); }
          else return 28;
        } else {
          const name = dec.decode(raw); if (!vfs.has(name)) return 44; data = vfs.get(name);
        }
        const fd = nextFd++; fds.set(fd, data); dv().setUint32(out, fd, true); return 0;
      },
      fd_close(fd) { fds.delete(fd); return 0; },
      fd_filestat_get(fd, buf) { const e = fds.get(fd); if (!e) return 8; dv().setBigUint64(buf + 32, BigInt(e.length), true); return 0; },
      args_sizes_get(c, b) { const d = dv(); d.setUint32(c, argv.length, true); d.setUint32(b, argv.reduce((a, x) => a + x.length, 0), true); return 0; },
      args_get(ap, bp) { const d = dv(); const b = u8(); let o = bp; for (let i = 0; i < argv.length; i++) { d.setUint32(ap + i * 4, o, true); b.set(argv[i], o); o += argv[i].length; } return 0; },
      clock_time_get(_id, _p, out) { dv().setBigUint64(out, BigInt(Math.round(performance.now() * 1e6)), true); return 0; },
      proc_exit(code) { exitCode = code; throw { __wasiExit: code }; },
    },
  };
  const inst = new WebAssembly.Instance(mod, imports);
  memory = inst.exports.memory;
  try { inst.exports._start(); } catch (e) { if (!e || e.__wasiExit === undefined) throw e; }
  return { exitCode, out: dec.decode(outChunks.reduce(cat, new Uint8Array(0))), err: dec.decode(errChunks.reduce(cat, new Uint8Array(0))) };
}

function runGuest(wasmBytes, fuel = 100000000n) {
  let memory, exitCode = null;
  const outChunks = [], errChunks = [];
  const mod = new WebAssembly.Module(wasmBytes);
  const inst = new WebAssembly.Instance(mod, {
    "kotoba:host": {
      write(fd, ptr, len) {
        const s = new Uint8Array(memory.buffer).slice(Number(ptr), Number(ptr) + Number(len));
        if (fd === 1n) outChunks.push(s); else if (fd === 2n) errChunks.push(s);
        return len;
      },
      cap() { return -1n; },
      now() { return BigInt(Math.round(performance.now() * 1e6)); },
      exit(code) { exitCode = Number(code); throw { __hostExit: exitCode }; },
      input(kind, w) { if (kind === 2n) return (w === 37n || w === 39n) ? 1n : 0n; return -1n; },
    },
  });
  memory = inst.exports.memory;
  try { inst.exports.start(fuel); } catch (e) { if (!e || e.__hostExit === undefined) throw e; }
  return { exitCode, out: dec.decode(outChunks.reduce(cat, new Uint8Array(0))), err: dec.decode(errChunks.reduce(cat, new Uint8Array(0))) };
}

const crypto = require("node:crypto");
const spec = JSON.parse(fs.readFileSync(process.argv[2], "utf8"));
const mod = new WebAssembly.Module(fs.readFileSync(spec.wasmPath));
const results = [];
for (const [name, kind, src, expect] of spec.cases) {
  const c = runCompiler(mod, src);
  const m = c.out.match(/KOTOBA_PLAY_HEX_BEGIN:out\.wasm:(\d+)\n([\s\S]*?)KOTOBA_PLAY_HEX_END\n/);
  if (!m) {
    results.push({ name, kind, compiled: false, compileErr: c.err.trim(), compileOut: c.out.trim() });
  } else {
    const guest = Buffer.from(m[2].replace(/\s+/g, ""), "hex");
    const g = runGuest(guest);
    results.push({
      name, kind, compiled: true,
      wasmSha256: crypto.createHash("sha256").update(guest).digest("hex"),
      wasmBytes: guest.length,
      exitCode: g.exitCode,
      out: g.out.trim(),
      err: g.err.trim(),
    });
  }
}
console.log(JSON.stringify(results));
"""


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--wasm", type=Path, required=True, help="Path to amu-play.wasm")
    p.add_argument("--native-amu", type=Path, required=True, help="Path to native bin/x86_64-linux/amu")
    p.add_argument("--docker-image", default="node:24-slim")
    args = p.parse_args()

    wasm_path = args.wasm.resolve(strict=True)
    native_amu = args.native_amu.resolve(strict=True)

    with tempfile.TemporaryDirectory(prefix="kotoba-play-conf-") as td:
        tmp = Path(td)
        runner = tmp / "runner.cjs"
        runner.write_text(JS_RUNNER)
        spec_path = tmp / "spec.json"
        spec_path.write_text(json.dumps({"wasmPath": "/wasm/amu-play.wasm", "cases": CASES}))

        proc = subprocess.run(
            [
                "docker", "run", "--rm", "--network=none",
                "-v", f"{wasm_path.parent}:/wasm:ro",
                "-v", f"{tmp}:/work:ro",
                args.docker_image,
                "node", "/work/runner.cjs", "/work/spec.json",
            ],
            capture_output=True,
            text=True,
            timeout=300,
        )
        if proc.returncode != 0:
            sys.stderr.write(proc.stderr)
            raise SystemExit(f"node runner failed: {proc.returncode}")
        play_results = {r["name"]: r for r in json.loads(proc.stdout)}

        failures = []
        byte_identical = 0
        passed = 0
        for name, kind, src, expect in CASES:
            case_dir = tmp / name
            case_dir.mkdir()
            src_file = case_dir / "main.kotoba"
            out_file = case_dir / "out.wasm"
            src_file.write_text(src)
            # An error names the file as it was given, so both compilers get "main.kotoba".
            nat = subprocess.run(
                [str(native_amu), "compile", src_file.name, "--target", "wasm32-browser", "--output", str(out_file)],
                cwd=case_dir,
                env={"KEXE_CAP_RESOURCES_35": str(case_dir), "PATH": "/usr/bin:/bin"},
                capture_output=True,
                text=True,
                timeout=60,
            )
            pr = play_results[name]
            if kind == "compile-err":
                ok = (not pr["compiled"] and nat.returncode != 0 and expect in pr["compileErr"] and pr["compileErr"] == nat.stderr.strip())
                if not ok:
                    failures.append((name, f"expected compile error {expect}", {"play": pr, "nativeErr": nat.stderr.strip()}))
                else:
                    passed += 1
                    print(f"PASS {name}: error matches ({expect})")
            else:
                if not pr["compiled"] or nat.returncode != 0:
                    failures.append((name, "unexpected compile failure", {"play": pr, "nativeErr": nat.stderr.strip()}))
                    continue
                nat_sha = hashlib.sha256(out_file.read_bytes()).hexdigest()
                if nat_sha != pr["wasmSha256"]:
                    failures.append((name, f"Wasm byte mismatch: play={pr['wasmSha256']} native={nat_sha}", pr))
                    continue
                byte_identical += 1
                if kind == "ok":
                    ok = pr["exitCode"] == 0 and f":result {expect} " in pr["out"]
                elif kind == "trap":
                    ok = pr["exitCode"] == 120 and expect in pr["err"]
                elif kind == "fuel-trap":
                    ok = pr["exitCode"] == 120 and expect in pr["err"]
                else:
                    ok = False
                if ok:
                    passed += 1
                    print(f"PASS {name}: byte-identical Wasm ({pr['wasmBytes']}B) & {kind}={expect}")
                else:
                    failures.append((name, f"runtime mismatch for {expect}", pr))

    print(f"\nSUMMARY: {passed}/{len(CASES)} passed, {byte_identical} guest Wasm binaries byte-identical to native amu")
    if failures:
        for name, reason, detail in failures:
            print(f"FAIL {name}: {reason} -> {detail}", file=sys.stderr)
        raise SystemExit(1)


if __name__ == "__main__":
    main()
