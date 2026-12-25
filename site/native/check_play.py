#!/usr/bin/env python3
"""Verify /play/ and /ja/play/ assets, SHA-256 bindings, privacy and accessibility invariants."""
import argparse
import hashlib
import json
import re
import shutil
import subprocess
from pathlib import Path
from build_support import ROOT, sha
from play_build import PLAY_ASSETS, PLAY_FILES, PLAY_PAGES

MAX_START_MEMORY_BYTES = 192 * 1024 * 1024  # 192 MiB ceiling for compiler + guest


def measure_wasm_start_memory(wasm_path: Path):
    """Return (compiler_bytes, guest_bytes) using Node, or None if node is unavailable."""
    node = shutil.which("node")
    if not node:
        return None
    script = r"""
const fs = require("fs");
const mod = new WebAssembly.Module(fs.readFileSync(process.argv[1]));
const enc = new TextEncoder(), dec = new TextDecoder();
const FS2 = new Uint8Array([0, 70, 83, 50, 0]);
const cat = (cs) => { const n = cs.reduce((a,c)=>a+c.length,0), o = new Uint8Array(n); let k=0; for (const c of cs){o.set(c,k);k+=c.length;} return o; };
const hex2b = (h) => { const s = h.replace(/\s+/g,""); const o = new Uint8Array(s.length/2); for (let i=0;i<o.length;i++) o[i]=parseInt(s.slice(i*2,i*2+2),16); return o; };
const argv = ["amu","compile","main.kotoba","--target","wasm32-browser","--output","out.wasm"].map(s=>enc.encode(s+"\0"));
const vfs = new Map([["main.kotoba", enc.encode("(ns h (:export [main]))\n(defn main [] :i64 (+ 40 2))\n")]]);
const oC = []; let mem, fds = new Map(), nf = 3;
const dv = () => new DataView(mem.buffer), u8 = () => new Uint8Array(mem.buffer);
const inst = new WebAssembly.Instance(mod, { wasi_snapshot_preview1: {
  fd_write: (fd, iov, cnt, nW) => { let t=0; for (let i=0;i<cnt;i++){const p=dv().getUint32(iov+i*8,true),l=dv().getUint32(iov+i*8+4,true),ch=u8().slice(p,p+l); if(fd===1)oC.push(ch); t+=l;} dv().setUint32(nW,t,true); return 0; },
  fd_read: () => 52,
  fd_pread: (fd,iov,cnt,off,nR) => { const e=vfs.get(fds.get(fd)); if(!e)return 8; const no=Number(off); let t=0; for(let i=0;i<cnt;i++){const p=dv().getUint32(iov+i*8,true),l=dv().getUint32(iov+i*8+4,true),av=Math.max(0,e.length-no-t),tk=Math.min(l,av); if(tk>0)u8().set(e.subarray(no+t,no+t+tk),p); t+=tk;} dv().setUint32(nR,t,true); return 0; },
  path_open: (df,dfl,pp,pl,of,rb,ri,ff,fdo) => { const nm=dec.decode(u8().subarray(pp,pp+pl)); if(nm.startsWith("\0FS2\0")){const r=u8().slice(pp,pp+pl),op=r[5],z=r.indexOf(0,6),fn=dec.decode(r.subarray(6,z>=0?z:r.length)); const d=op===68?cat([FS2,enc.encode(vfs.has(fn)?"1":"0")]):op===65?cat([FS2,vfs.get(fn)||new Uint8Array(0)]):cat([FS2,enc.encode("0")]); if(op===66)vfs.set(fn,new Uint8Array(0)); const fd=nf++; vfs.set("__f"+fd,d); fds.set(fd,"__f"+fd); dv().setUint32(fdo,fd,true); return 0;} if(!vfs.has(nm))return 44; const fd=nf++; fds.set(fd,nm); dv().setUint32(fdo,fd,true); return 0; },
  fd_close: (fd) => { fds.delete(fd); return 0; },
  fd_filestat_get: (fd,b) => { const e=vfs.get(fds.get(fd)); if(!e)return 8; u8().fill(0,b,b+64); dv().setBigUint64(b+32,BigInt(e.length),true); return 0; },
  args_sizes_get: (a,b) => { dv().setUint32(a,argv.length,true); dv().setUint32(b,argv.reduce((x,y)=>x+y.length,0),true); return 0; },
  args_get: (av,b) => { let o=b; for(let i=0;i<argv.length;i++){dv().setUint32(av+i*4,o,true); u8().set(argv[i],o); o+=argv[i].length;} return 0; },
  clock_time_get: (id,pr,o) => { dv().setBigUint64(o,0n,true); return 0; },
  proc_exit: (c) => { throw { __exit: c }; },
}});
mem = inst.exports.memory;
try { inst.exports._start(); } catch (e) { if (e.__exit === undefined) throw e; }
const m = dec.decode(cat(oC)).match(/KOTOBA_PLAY_HEX_BEGIN:[^\n]+\n([\s\S]*?)KOTOBA_PLAY_HEX_END/);
if (!m) throw new Error("missing compiled guest hex");
const gi = new WebAssembly.Instance(new WebAssembly.Module(hex2b(m[1])), { "kotoba:host": { write: (fd,p,l)=>l, cap: ()=>-1n, now: ()=>0n, input: ()=>-1n, exit: (c)=>{throw {__exit:c};} }});
try { gi.exports.start(100000000n); } catch (e) { if (e.__exit === undefined) throw e; }
console.log(JSON.stringify([mem.buffer.byteLength, gi.exports.memory.buffer.byteLength]));
"""
    raw = subprocess.check_output([node, "-e", script, str(wasm_path)], text=True, timeout=60)
    comp, guest = json.loads(raw.strip())
    return comp, guest


def check_source_tree():
    play_dir = ROOT / "site/play"
    prov = json.loads((play_dir / "amu-play.wasm.provenance.json").read_text())
    expected_sha = prov["output"]["sha256"]
    actual_sha = sha(play_dir / "amu-play.wasm")
    if actual_sha != expected_sha:
        raise ValueError(f"amu-play.wasm sha mismatch: {actual_sha} != {expected_sha}")
    if (play_dir / "amu-play.wasm").stat().st_size != prov["output"]["bytes"]:
        raise ValueError("amu-play.wasm byte size mismatch")

    js = (play_dir / "play.js").read_text(encoding="utf-8")
    rt = (play_dir / "kotoba-runtime.js").read_text(encoding="utf-8")
    worker = (play_dir / "play-worker.js").read_text(encoding="utf-8")
    guest = (play_dir / "guest-worker.js").read_text(encoding="utf-8")
    css = (play_dir / "play.css").read_text(encoding="utf-8")

    # Hash pinned in shared runtime JS and worker JS and HTML pages
    for label, text in (("kotoba-runtime.js", rt), ("play-worker.js", worker)):
        if expected_sha not in text:
            raise ValueError(f"{label} missing pinned sha256 {expected_sha}")

    # Privacy invariants: zero storage, zero analytics, zero third-party requests
    forbidden_patterns = (
        r"\blocalStorage\b",
        r"\bsessionStorage\b",
        r"\bindexedDB\b",
        r"\bdocument\.cookie\b",
        r"\bsendBeacon\b",
        r"googletagmanager|google-analytics|plausible|posthog|sentry",
        r"https?://(?!kotoba-lang\.org|github\.com)",
    )
    for label, text in (("play.js", js), ("kotoba-runtime.js", rt), ("play-worker.js", worker), ("guest-worker.js", guest)):
        code_only = re.sub(r"//.*", "", text)
        for pat in forbidden_patterns:
            if re.search(pat, code_only):
                raise ValueError(f"{label} matched forbidden pattern: {pat}")

    # Verify 16px+ editor font size rule (prevents mobile iOS auto-zoom)
    if not re.search(r"\.editor\s*\{[^}]*font-size:\s*16px", css, re.S):
        raise ValueError("play.css .editor must set font-size: 16px")
    if "prefers-color-scheme: dark" not in css:
        raise ValueError("play.css missing dark color scheme support")

    # Verify EN and JA HTML invariants
    for rel in ("site/play/index.html", "site/play/ja/index.html"):
        html = (ROOT / rel).read_text(encoding="utf-8")
        if expected_sha not in html:
            raise ValueError(f"{rel} missing pinned sha256")
        if re.search(r"<script[^>]+src=\"https?://", html):
            raise ValueError(f"{rel} has external script")
        if "play-editor" not in html or "play-run" not in html or "play-reset" not in html or "play-share" not in html:
            raise ValueError(f"{rel} missing core editor controls")
        if "/docs/amu/" not in html or "https://github.com/kotoba-lang/amu" not in html or "https://github.com/kotoba-lang/kotoba-lang" not in html:
            raise ValueError(f"{rel} missing required next-step links")
        if "viewport" not in html or "aria-live" not in html or "skip-link" not in html:
            raise ValueError(f"{rel} missing accessibility/mobile metadata")
        for tag in ("og:title", "og:description", "og:url", "og:image", "og:image:alt", "twitter:card"):
            if tag not in html:
                raise ValueError(f"{rel} missing social meta tag {tag}")

    # Verify every example is <= 10 lines
    for block in re.findall(r'code:\s*`([^`]+)`', js):
        lines = block.rstrip("\n").split("\n")
        if len(lines) > 10:
            raise ValueError(f"example exceeds 10 lines ({len(lines)}): {lines[0]}")

    # Linear memory guard: fail if compiler + guest exceed 192 MiB at start
    comp_mem = prov["linearMemoryBytesOnStart"]
    guest_mem = prov["guestLinearMemoryBytesOnStart"]
    if comp_mem + guest_mem > MAX_START_MEMORY_BYTES:
        raise ValueError(
            f"provenance start memory exceeds 192 MiB: compiler={comp_mem} + guest={guest_mem} > {MAX_START_MEMORY_BYTES}"
        )
    measured = measure_wasm_start_memory(play_dir / "amu-play.wasm")
    if measured is not None:
        m_comp, m_guest = measured
        if m_comp != comp_mem or m_guest != guest_mem:
            raise ValueError(
                f"measured start memory differs from provenance: got ({m_comp}, {m_guest}), provenance ({comp_mem}, {guest_mem})"
            )
        if m_comp + m_guest > MAX_START_MEMORY_BYTES:
            raise ValueError(
                f"measured start memory exceeds 192 MiB: compiler={m_comp} + guest={m_guest} > {MAX_START_MEMORY_BYTES}"
            )

    return {
        "wasmSha256": actual_sha,
        "wasmBytes": (play_dir / "amu-play.wasm").stat().st_size,
        "linearMemoryBytesOnStart": comp_mem,
        "guestLinearMemoryBytesOnStart": guest_mem,
        "combinedStartMemoryMiB": round((comp_mem + guest_mem) / 1048576, 1),
        "memoryLimitChecked": True,
        "memoryMeasuredWithNode": measured is not None,
        "privacyChecks": "passed",
        "accessibilityChecks": "passed",
        "examplesMaxLinesChecked": True,
    }


def check_build(build: Path):
    receipt = json.loads((build / "receipt.json").read_text())
    candidate = build / "candidate"
    if receipt.get("playFiles") != list(PLAY_FILES) or receipt.get("playPages") != list(PLAY_PAGES):
        raise ValueError("play route set mismatch in receipt")
    for dest, src_rel in PLAY_ASSETS:
        c_path = candidate / dest
        if not c_path.is_file():
            raise ValueError(f"missing candidate play asset: {dest}")
        if sha(c_path) != sha(ROOT / src_rel) or sha(c_path) != receipt["files"].get(dest):
            raise ValueError(f"play asset hash drift: {dest}")
    headers = (candidate / "_headers").read_text(encoding="utf-8")
    for needed in ("/play/amu-play.wasm", "Content-Type: application/wasm", "/ja/play/"):
        if needed not in headers:
            raise ValueError(f"_headers missing play rule: {needed}")
    # Ensure /play/ rules appear BEFORE the catch-all /*
    if headers.index("/play/amu-play.wasm") > headers.rindex("\n/*\n"):
        raise ValueError("/play/ headers appear after catch-all /*")
    sitemap = (candidate / "sitemap.xml").read_text(encoding="utf-8")
    for url in ("https://kotoba-lang.org/play/", "https://kotoba-lang.org/ja/play/"):
        if url not in sitemap:
            raise ValueError(f"sitemap.xml missing {url}")
    return True


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--build", type=Path, help="Optional native site build directory to verify")
    args = p.parse_args()
    summary = check_source_tree()
    result = {"status": "PASS_PLAY", "source": summary, "buildChecked": False}
    if args.build:
        build = args.build.resolve(strict=True)
        check_build(build)
        result["buildChecked"] = True
        result["buildReceiptSha256"] = sha(build / "receipt.json")
        (build / "play-validation.json").write_text(json.dumps(result, indent=2) + "\n")
    print(json.dumps(result, indent=2))


if __name__ == "__main__":
    main()
