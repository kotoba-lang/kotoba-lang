// Web Worker that runs a compiled wasm32-browser guest emitted by Amu.
// Only local :io/write (fd 1) and :io/write-error (fd 2) are granted.
// Zero network, zero storage, fuel-metered.
"use strict";

const dec = new TextDecoder("utf-8", { fatal: false });

function concatBytes(chunks) {
  let total = 0;
  for (const c of chunks) total += c.length;
  const out = new Uint8Array(total);
  let off = 0;
  for (const c of chunks) { out.set(c, off); off += c.length; }
  return out;
}

self.onmessage = async (event) => {
  const { guestBytes, fuel } = event.data;
  try {
    const t0 = performance.now();
    const outChunks = [];
    const errChunks = [];
    let memory = null;
    let exitCode = null;
    const imports = {
      "kotoba:host": {
        write(fd, ptr, len) {
          const p = Number(ptr);
          const n = Number(len);
          const slice = new Uint8Array(memory.buffer).slice(p, p + n);
          if (fd === 1n) outChunks.push(slice);
          else if (fd === 2n) errChunks.push(slice);
          else return -9n;
          return len;
        },
        cap() { return -1n; },
        now() { return BigInt(Math.round(performance.now() * 1e6)); },
        exit(code) {
          exitCode = Number(code);
          throw { __hostExit: exitCode };
        },
        input(kind, wire) {
          if (kind === 2n) return (wire === 37n || wire === 39n) ? 1n : 0n;
          return -1n;
        },
      },
    };
    const inst = await WebAssembly.instantiate(new Uint8Array(guestBytes), imports);
    memory = inst.instance.exports.memory;
    const budget = typeof fuel === "number" ? BigInt(fuel) : 100000000n;
    try {
      inst.instance.exports.start(budget);
    } catch (e) {
      if (!e || e.__hostExit === undefined) throw e;
    }
    const runMs = performance.now() - t0;
    const memBytes = memory.buffer.byteLength;
    const stdout = dec.decode(concatBytes(outChunks));
    const stderr = dec.decode(concatBytes(errChunks));
    self.postMessage({
      ok: true,
      exitCode,
      runMs,
      memBytes,
      stdout,
      stderr,
    });
  } catch (err) {
    self.postMessage({
      ok: false,
      error: err && err.message ? err.message : String(err),
    });
  }
};
