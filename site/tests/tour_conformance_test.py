#!/usr/bin/env python3
"""Conformance suite verifying every /tour/ lesson and checked edit (42 cases).

Compares site/play/amu-play.wasm (inside node:24-slim --network=none, or local
node >=24 if --no-docker is passed) against the native Amu compiler.
"""
import argparse
import json
import subprocess
import sys
import tempfile
from pathlib import Path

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
  const inst = new WebAssembly.Instance(mod, {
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
  });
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

const spec = JSON.parse(fs.readFileSync(process.argv[2], "utf8"));
const mod = new WebAssembly.Module(fs.readFileSync(spec.wasmPath));
const results = [];
for (const [name, src] of spec.cases) {
  const c = runCompiler(mod, src);
  const m = c.out.match(/KOTOBA_PLAY_HEX_BEGIN:out\.wasm:(\d+)\n([\s\S]*?)KOTOBA_PLAY_HEX_END\n/);
  if (!m) {
    results.push({ name, compiled: false, compileErr: c.err.trim(), compileOut: c.out.trim() });
  } else {
    const guest = Buffer.from(m[2].replace(/\s+/g, ""), "hex");
    const g = runGuest(guest);
    results.push({ name, compiled: true, exitCode: g.exitCode, out: g.out, err: g.err });
  }
}
console.log(JSON.stringify(results));
"""


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--tour-json", type=Path, required=True)
    p.add_argument("--wasm", type=Path, required=True)
    p.add_argument("--native-amu", type=Path)
    p.add_argument("--docker-image", default="node:24-slim")
    p.add_argument("--no-docker", action="store_true", help="Run directly with local node (>=24)")
    args = p.parse_args()

    lessons = json.loads(args.tour_json.resolve(strict=True).read_text(encoding="utf-8"))["lessons"]
    cases = []
    for x in lessons:
        cases.append((x["slug"], x["code"], x["expect"]))
        for i, e in enumerate(x.get("checkedEdits", []), 1):
            cases.append((f"{x['slug']}+{i}", e["code"], e["expect"]))

    wasm_path = args.wasm.resolve(strict=True)
    native_amu = args.native_amu.resolve(strict=True) if args.native_amu else None

    with tempfile.TemporaryDirectory(prefix="kotoba-tour-conf-") as td:
        tmp = Path(td)
        runner = tmp / "runner.cjs"
        runner.write_text(JS_RUNNER)
        spec_path = tmp / "spec.json"
        if args.no_docker:
            spec_path.write_text(json.dumps({"wasmPath": str(wasm_path), "cases": [[n, c] for n, c, _ in cases]}))
            cmd = ["node", str(runner), str(spec_path)]
        else:
            spec_path.write_text(json.dumps({"wasmPath": "/wasm/" + wasm_path.name, "cases": [[n, c] for n, c, _ in cases]}))
            cmd = [
                "docker", "run", "--rm", "--network=none",
                "-v", f"{wasm_path.parent}:/wasm:ro",
                "-v", f"{tmp}:/work:ro",
                args.docker_image,
                "node", "/work/runner.cjs", "/work/spec.json",
            ]
        proc = subprocess.run(cmd, capture_output=True, text=True, timeout=300)
        if proc.returncode != 0:
            sys.stderr.write(proc.stderr)
            raise SystemExit(f"node runner failed: {proc.returncode}")
        web = {r["name"]: r for r in json.loads(proc.stdout)}

        bad = 0
        for name, code, ex in cases:
            w = web[name]
            k = ex["kind"]
            why = []
            if k == "compile-error":
                if w["compiled"] or ex["code"] not in w["compileErr"] or ex.get("contains", "") not in w["compileErr"]:
                    why.append(("browser", w))
            elif k == "stopped":
                if not w["compiled"] or ex.get("contains", "") not in w["err"]:
                    why.append(("browser", w))
            else:
                want = f":result {ex['value']} "
                text = ex.get("text", "")
                if not w["compiled"] or w["exitCode"] != 0 or want not in w["out"] or not w["out"].startswith(text):
                    why.append(("browser", w))

            if native_amu:
                cdir = tmp / name.replace("+", "-")
                cdir.mkdir()
                sf = cdir / "main.kotoba"
                sf.write_text(code, encoding="utf-8")
                chk = subprocess.run(
                    [str(native_amu), "check", str(sf)],
                    env={"KEXE_CAP_RESOURCES_35": str(cdir), "PATH": "/usr/bin:/bin"},
                    capture_output=True, text=True, timeout=60,
                )
                if k == "compile-error":
                    if chk.returncode == 0 or ex["code"] not in (chk.stdout + chk.stderr):
                        why.append(("native-check", chk.stdout + chk.stderr))
                else:
                    if chk.returncode != 0:
                        why.append(("native-check", chk.stdout + chk.stderr))

            if why:
                bad += 1
                print(f"FAIL {name}: {why}", file=sys.stderr)
            else:
                print(f"PASS {name} ({k})")

    print(f"\nSUMMARY: {len(cases) - bad}/{len(cases)} passed")
    if bad:
        raise SystemExit(1)


if __name__ == "__main__":
    main()
