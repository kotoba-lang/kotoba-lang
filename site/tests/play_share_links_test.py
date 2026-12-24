#!/usr/bin/env python3
"""Verify the 6 pinned #code= share links used by https://github.com/kotoba-lang."""
import argparse
import base64
import json
import subprocess
import sys
import tempfile
from pathlib import Path

PINNED_LINKS = [
    ("hello", "KG5zIGhlbGxvICg6ZXhwb3J0IFttYWluXSkpCgooZGVmbiBtYWluIFtdIDppNjQKICAoKyA0MCAyKSkK", "result", "42"),
    ("ask", "OzsgUmVhZGluZyBhIGZpbGUgaXMgYSByZXF1ZXN0IHRvIHRoZSBob3N0Lgo7OyBUaGlzIHBhZ2UgbmV2ZXIgZ3JhbnRzIGl0LCBzbyB0aGUgcHJvZ3JhbSBpcyByZWZ1c2VkLgoobnMgYXNrICg6ZXhwb3J0IFttYWluXSkpCgooZGVmbiBtYWluIFtdIDppNjQKICAoc3RyaW5nLWxlbmd0aAogICAgKHR5cGVkLWNhcC1jYWxsIDpmcy9hcHAtZGF0YSA6c3RyaW5nIDpzdHJpbmcgIm5vdGVzLnR4dCIpKSkK", "refused", ":wire 35"),
    ("mistake", "OzsgKDwgMSAyKSBpcyBhIDpib29sLCBub3QgYSBudW1iZXIsIHNvIHRoaXMgZG9lcyBub3QgY29tcGlsZS4KOzsgVHJ5IChpZiAoPCAxIDIpIDQxIDApIGluIGl0cyBwbGFjZS4KKG5zIG1pc3Rha2UgKDpleHBvcnQgW21haW5dKSkKCihkZWZuIG1haW4gW10gOmk2NAogICgrIDEgKDwgMSAyKSkpCg", "compile-error", "E2104"),
    ("missing", "OzsgaGFsZiByZXR1cm5zIGFuIG9wdGlvbiwgc28gbWFpbiBoYXMgdG8gc2F5IHdoYXQgYW4gb2RkIG51bWJlciBnaXZlcy4KOzsgVHJ5IDg1IGluIHBsYWNlIG9mIDg0LgoobnMgbWlzc2luZyAoOmV4cG9ydCBbbWFpbl0pKQoKKGRlZm4tIGhhbGYgW24gOmk2NF0gWzpvcHRpb24gOmk2NF0KICAoaWYgKD0gMCAocmVtIG4gMikpCiAgICAob3B0aW9uLXNvbWUtb2YgWzpvcHRpb24gOmk2NF0gKHF1b3QgbiAyKSkKICAgIChvcHRpb24tbm9uZS1vZiBbOm9wdGlvbiA6aTY0XSkpKQoKKGRlZm4gbWFpbiBbXSA6aTY0CiAgKGlmLXNvbWUgW2ggKGhhbGYgODQpXSBoIC0xKSkK", "result", "42"),
    ("overflow", "OzsgVGhlIGxhcmdlc3QgOmk2NCBwbHVzIG9uZSBpcyB0aGUgc21hbGxlc3QgOmk2NCwgb24gZXZlcnkgdGFyZ2V0LgoobnMgb3ZlcmZsb3cgKDpleHBvcnQgW21haW5dKSkKCihkZWZuIG1haW4gW10gOmk2NAogICgrIDkyMjMzNzIwMzY4NTQ3NzU4MDcgMSkpCg", "result", "-9223372036854775808"),
    ("fuel", "OzsgVGhpcyBsb29wIG5ldmVyIGVuZHMuIFRoZSBwcm9ncmFtIHN0b3BzIHdoZW4gaXRzIGZ1ZWwgaXMgdXNlZCB1cC4KKG5zIGZvcmV2ZXIgKDpleHBvcnQgW21haW5dKSkKCihkZWZuIG1haW4gW10gOmk2NAogIChsb29wIFtuIDBdCiAgICAocmVjdXIgKCsgbiAxKSkpKQo", "fuel", ":budget/fuel"),
]


def decode_b64url(s: str) -> str:
    pad = "" if len(s) % 4 == 0 else "=" * (4 - len(s) % 4)
    return base64.urlsafe_b64decode(s + pad).decode("utf-8")


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--wasm", type=Path, required=True)
    p.add_argument("--no-docker", action="store_true")
    p.add_argument("--docker-image", default="node:24-slim")
    args = p.parse_args()

    # Reuse the shared runner from tour_conformance_test.py
    import importlib.util
    spec_mod = importlib.util.spec_from_file_location("tct", Path(__file__).with_name("tour_conformance_test.py"))
    tct = importlib.util.module_from_spec(spec_mod)
    spec_mod.loader.exec_module(tct)

    cases = [[name, decode_b64url(code)] for name, code, _, _ in PINNED_LINKS]
    wasm_path = args.wasm.resolve(strict=True)
    with tempfile.TemporaryDirectory(prefix="kotoba-share-test-") as td:
        tmp = Path(td)
        runner = tmp / "runner.cjs"
        runner.write_text(tct.JS_RUNNER)
        sp = tmp / "spec.json"
        if args.no_docker:
            sp.write_text(json.dumps({"wasmPath": str(wasm_path), "cases": cases}))
            cmd = ["node", str(runner), str(sp)]
        else:
            sp.write_text(json.dumps({"wasmPath": "/wasm/" + wasm_path.name, "cases": cases}))
            cmd = ["docker", "run", "--rm", "--network=none", "-v", f"{wasm_path.parent}:/wasm:ro", "-v", f"{tmp}:/work:ro", args.docker_image, "node", "/work/runner.cjs", "/work/spec.json"]
        proc = subprocess.run(cmd, capture_output=True, text=True, timeout=180)
        if proc.returncode != 0:
            sys.stderr.write(proc.stderr)
            raise SystemExit(proc.returncode)
        got = {r["name"]: r for r in json.loads(proc.stdout)}

    bad = 0
    for name, _, kind, expected in PINNED_LINKS:
        r = got[name]
        ok = False
        if kind == "result":
            ok = r["compiled"] and r["exitCode"] == 0 and f":result {expected} " in r["out"]
        elif kind == "refused":
            ok = r["compiled"] and r["exitCode"] == 126 and expected in r["err"]
        elif kind == "compile-error":
            ok = (not r["compiled"]) and expected in r["compileErr"]
        elif kind == "fuel":
            ok = r["compiled"] and r["exitCode"] == 120 and expected in r["err"]
        if not ok:
            bad += 1
            print(f"FAIL {name}: expected {kind}={expected}, got {r}", file=sys.stderr)
        else:
            print(f"PASS {name}: {kind}={expected}")
    print(f"SUMMARY: {len(PINNED_LINKS) - bad}/{len(PINNED_LINKS)} pinned share links passed")
    if bad:
        raise SystemExit(1)


if __name__ == "__main__":
    main()
