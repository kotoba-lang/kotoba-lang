// Web Worker that runs the SHA-256-verified Amu compiler (amu-play.wasm)
// strictly inside an in-memory FS2 WASI shim. Zero network, zero storage.
"use strict";

const EXPECTED_SHA256 = "b8544780ceffab226fda7006b57bfb941f41a6e63595ef567aac21f4196d028d";
const FS2 = new Uint8Array([0, 70, 83, 50, 0]);
const enc = new TextEncoder();
const dec = new TextDecoder("utf-8", { fatal: false });

function concatBytes(chunks) {
  let total = 0;
  for (const c of chunks) total += c.length;
  const out = new Uint8Array(total);
  let off = 0;
  for (const c of chunks) { out.set(c, off); off += c.length; }
  return out;
}

function isFs2(bytes) {
  if (bytes.length < 6) return false;
  for (let i = 0; i < 5; i++) if (bytes[i] !== FS2[i]) return false;
  return true;
}

function makeWasiImports(args, files, getMemory, outChunks, errChunks) {
  const argv = ["amu", ...args].map((s) => enc.encode(s + "\0"));
  const vfs = new Map();
  for (const [k, v] of Object.entries(files)) {
    vfs.set(k, typeof v === "string" ? enc.encode(v) : new Uint8Array(v));
  }
  const fds = new Map();
  let nextFd = 10;
  let exitCode = null;
  const memU8 = () => new Uint8Array(getMemory().buffer);
  const memDV = () => new DataView(getMemory().buffer);

  return {
    getExitCode: () => exitCode,
    imports: {
      wasi_snapshot_preview1: {
        fd_write(fd, iovs, iovsLen, nwritten) {
          let total = 0;
          const dv = memDV();
          const u8 = memU8();
          for (let i = 0; i < iovsLen; i++) {
            const ptr = dv.getUint32(iovs + i * 8, true);
            const len = dv.getUint32(iovs + i * 8 + 4, true);
            const slice = u8.slice(ptr, ptr + len);
            if (fd === 1) outChunks.push(slice);
            else if (fd === 2) errChunks.push(slice);
            total += len;
          }
          dv.setUint32(nwritten, total, true);
          return 0;
        },
        fd_read() { return 8; },
        fd_pread(fd, iovs, iovsLen, offset, nread) {
          const entry = fds.get(fd);
          if (!entry) return 8;
          const dv = memDV();
          const u8 = memU8();
          const off = Number(offset);
          let total = 0;
          for (let i = 0; i < iovsLen; i++) {
            const ptr = dv.getUint32(iovs + i * 8, true);
            const len = dv.getUint32(iovs + i * 8 + 4, true);
            const avail = Math.max(0, entry.length - off - total);
            const n = Math.min(len, avail);
            if (n > 0) u8.set(entry.subarray(off + total, off + total + n), ptr);
            total += n;
          }
          dv.setUint32(nread, total, true);
          return 0;
        },
        path_open(_dirfd, _dirflags, pathPtr, pathLen, _oflags, _rb, _ri, _ff, fdOut) {
          const raw = memU8().slice(pathPtr, pathPtr + pathLen);
          let data;
          if (isFs2(raw)) {
            const op = raw[5];
            const nul = raw.indexOf(0, 6);
            const name = dec.decode(raw.subarray(6, nul >= 0 ? nul : raw.length));
            const tail = nul >= 0 ? raw.subarray(nul + 1) : new Uint8Array(0);
            if (op === 68) {
              data = concatBytes([FS2, enc.encode(vfs.has(name) ? "1" : "0")]);
            } else if (op === 65) {
              data = concatBytes([FS2, vfs.get(name) || new Uint8Array(0)]);
            } else if (op === 66) {
              vfs.set(name, tail);
              data = concatBytes([FS2, enc.encode(String(tail.length))]);
            } else {
              return 28;
            }
          } else {
            const name = dec.decode(raw);
            if (!vfs.has(name)) return 44;
            data = vfs.get(name);
          }
          const fd = nextFd++;
          fds.set(fd, data);
          memDV().setUint32(fdOut, fd, true);
          return 0;
        },
        fd_close(fd) { fds.delete(fd); return 0; },
        fd_filestat_get(fd, buf) {
          const entry = fds.get(fd);
          if (!entry) return 8;
          memDV().setBigUint64(buf + 32, BigInt(entry.length), true);
          return 0;
        },
        args_sizes_get(argcOut, bufSizeOut) {
          const dv = memDV();
          dv.setUint32(argcOut, argv.length, true);
          dv.setUint32(bufSizeOut, argv.reduce((a, b) => a + b.length, 0), true);
          return 0;
        },
        args_get(argvPtr, bufPtr) {
          const dv = memDV();
          const u8 = memU8();
          let off = bufPtr;
          for (let i = 0; i < argv.length; i++) {
            dv.setUint32(argvPtr + i * 4, off, true);
            u8.set(argv[i], off);
            off += argv[i].length;
          }
          return 0;
        },
        clock_time_get(_id, _prec, out) {
          memDV().setBigUint64(out, BigInt(Math.round(performance.now() * 1e6)), true);
          return 0;
        },
        proc_exit(code) {
          exitCode = code;
          throw { __wasiExit: code };
        },
      },
    },
  };
}

function hexToBytes(hex) {
  const clean = hex.replace(/\s+/g, "");
  if (clean.length % 2 !== 0) throw new Error("Invalid hex length from compiler output");
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

self.onmessage = async (event) => {
  const msg = event.data;
  try {
    const t0 = performance.now();
    const outChunks = [];
    const errChunks = [];
    let memory = null;
    const wasi = makeWasiImports(
      ["compile", "main.kotoba", "--target", "wasm32-browser", "--output", "out.wasm"],
      { "main.kotoba": msg.source },
      () => memory,
      outChunks,
      errChunks
    );
    const mod = msg.module;
    const inst = await WebAssembly.instantiate(mod, wasi.imports);
    memory = inst.exports.memory;
    try {
      inst.exports._start();
    } catch (e) {
      if (!e || e.__wasiExit === undefined) throw e;
    }
    const compileMs = performance.now() - t0;
    const memBytes = memory.buffer.byteLength;
    const stdout = dec.decode(concatBytes(outChunks));
    const stderr = dec.decode(concatBytes(errChunks));
    const exitCode = wasi.getExitCode();

    const match = stdout.match(/KOTOBA_PLAY_HEX_BEGIN:out\.wasm:(\d+)\n([\s\S]*?)KOTOBA_PLAY_HEX_END\n/);
    if (!match) {
      self.postMessage({
        ok: false,
        phase: "compile",
        exitCode,
        compileMs,
        memBytes,
        stdout,
        stderr,
      });
      return;
    }
    const expectedLen = Number(match[1]);
    const guestBytes = hexToBytes(match[2]);
    if (guestBytes.length !== expectedLen) {
      throw new Error(`Guest Wasm length mismatch: expected ${expectedLen}, got ${guestBytes.length}`);
    }
    const tail = stdout.slice(match.index + match[0].length).trim();
    self.postMessage(
      {
        ok: true,
        exitCode,
        compileMs,
        memBytes,
        compilerMeta: tail,
        stderr,
        guestBytes: guestBytes.buffer,
        guestSize: guestBytes.length,
        compilerSha256: EXPECTED_SHA256,
      },
      [guestBytes.buffer]
    );
  } catch (err) {
    self.postMessage({
      ok: false,
      phase: "compiler-runtime",
      error: err && err.message ? err.message : String(err),
    });
  }
};
