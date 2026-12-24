// Shared runtime for /play/ and /tour/ (and their /ja/ variants).
// Zero analytics, zero storage (no localStorage/sessionStorage/cookies),
// zero external requests (same-origin static files only).
"use strict";

window.KotobaPlay = (function () {
  const WASM_URL = "/play/amu-play.wasm";
  const CAP_MAP_URL = "/play/capability-names.json";
  const EXPECTED_SHA256 = "ab97d1f093db7bf93f422c2fe4d85aab2b620c0a3c95775dc8705d0c48fef2b6";
  const COMPILE_TIMEOUT_MS = 10000;
  const RUN_TIMEOUT_MS = 5000;
  const DEFAULT_FUEL = 500000;

  let cachedModule = null;
  let cachedCapNames = null;
  let activeWorker = null;
  let activeTimer = null;

  function encodeCode(str) {
    const bytes = new TextEncoder().encode(str);
    let bin = "";
    for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  }

  function decodeCode(b64u) {
    try {
      const b64 = b64u.replace(/-/g, "+").replace(/_/g, "/");
      const pad = b64.length % 4 === 0 ? "" : "=".repeat(4 - (b64.length % 4));
      const bin = atob(b64 + pad);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    } catch (_) {
      return null;
    }
  }

  function bytesToHex(buf) {
    const arr = new Uint8Array(buf);
    let out = "";
    for (let i = 0; i < arr.length; i++) out += arr[i].toString(16).padStart(2, "0");
    return out;
  }

  function byteOffsetToLineCol(source, byteOffset) {
    const bytes = new TextEncoder().encode(source);
    const clamped = Math.max(0, Math.min(byteOffset, bytes.length));
    const prefix = new TextDecoder("utf-8", { fatal: false }).decode(bytes.subarray(0, clamped));
    let line = 1;
    let col = 1;
    for (let i = 0; i < prefix.length; i++) {
      if (prefix[i] === "\n") {
        line++;
        col = 1;
      } else {
        col++;
      }
    }
    const lines = source.split("\n");
    const lineText = lines[line - 1] !== undefined ? lines[line - 1] : "";
    return { line, col, byteOffset: clamped, lineText };
  }

  function caretBlock(loc) {
    const pad = " ".repeat(Math.max(0, loc.col - 1));
    return `${loc.line} | ${loc.lineText}\n${" ".repeat(String(loc.line).length)} | ${pad}^`;
  }

  async function loadCapabilityNames() {
    if (cachedCapNames) return cachedCapNames;
    try {
      const resp = await fetch(CAP_MAP_URL, { credentials: "omit" });
      if (resp.ok) {
        cachedCapNames = await resp.json();
        return cachedCapNames;
      }
    } catch (_) {}
    cachedCapNames = {};
    return cachedCapNames;
  }

  async function loadCompilerModule(onStatus, lang) {
    if (cachedModule) return cachedModule;
    if (onStatus) {
      onStatus(lang === "ja"
        ? "Amu コンパイラ（圧縮後 約 1.1 MB）を読み込み、SHA-256 を照合中…"
        : "Loading Amu compiler (~1.1 MB compressed) and verifying SHA-256…");
    }
    const [resp, _caps] = await Promise.all([
      fetch(WASM_URL, { credentials: "omit" }),
      loadCapabilityNames(),
    ]);
    if (!resp.ok) {
      throw new Error(lang === "ja"
        ? `Amu コンパイラを読み込めませんでした (HTTP ${resp.status})。`
        : `Could not load the Amu compiler Wasm (HTTP ${resp.status}).`);
    }
    const rawBytes = await resp.arrayBuffer();
    if (onStatus) {
      onStatus(lang === "ja" ? "SHA-256 ハッシュを照合中…" : "Verifying SHA-256 digest…");
    }
    const digest = bytesToHex(await crypto.subtle.digest("SHA-256", rawBytes));
    if (digest !== EXPECTED_SHA256) {
      throw new Error(lang === "ja"
        ? `SHA-256 ハッシュが一致しませんでした。実行を中止しました (got ${digest})。`
        : `SHA-256 verification failed. Execution aborted (got ${digest}).`);
    }
    cachedModule = await WebAssembly.compile(rawBytes);
    return cachedModule;
  }

  function cancelActive() {
    if (activeTimer !== null) {
      clearTimeout(activeTimer);
      activeTimer = null;
    }
    if (activeWorker !== null) {
      activeWorker.terminate();
      activeWorker = null;
    }
  }

  function runInWorker(scriptUrl, payload, transferList, timeoutMs) {
    return new Promise((resolve, reject) => {
      cancelActive();
      const worker = new Worker(scriptUrl);
      activeWorker = worker;
      activeTimer = setTimeout(() => {
        cancelActive();
        reject({ timeout: true });
      }, timeoutMs);
      worker.onmessage = (ev) => {
        cancelActive();
        resolve(ev.data);
      };
      worker.onerror = (ev) => {
        cancelActive();
        reject({ message: ev.message || "Worker error" });
      };
      worker.postMessage(payload, transferList || []);
    });
  }

  function parseStructuredReport(stdout) {
    const m = stdout.match(/\{:status :(ok|trap) ([^}]*(?:\{[^}]*\}[^}]*)*)\}/);
    if (!m) return { printed: stdout.trim(), report: null };
    const printed = stdout.slice(0, m.index).trim();
    const kind = m[1];
    const body = m[2];
    const resMatch = body.match(/:result (-?\d+)/);
    const initMatch = body.match(/:initial (\d+)/);
    const remMatch = body.match(/:remaining (\d+)/);
    const initial = initMatch ? Number(initMatch[1]) : DEFAULT_FUEL;
    const remaining = remMatch ? Number(remMatch[1]) : null;
    return {
      printed,
      report: {
        kind,
        result: resMatch ? resMatch[1] : null,
        initial,
        remaining,
        fuelUsed: remaining !== null ? initial - remaining : null,
      },
    };
  }

  function formatTrap(errText, printed, report, capNames, lang) {
    const ja = lang === "ja";
    const capMatch = errText.match(/KEXE_CAP \{:wire (\d+)/);
    if (capMatch) {
      const wireId = capMatch[1];
      const capName = capNames[wireId] || `wire ${wireId}`;
      return {
        state: "error",
        title: ja ? "止まりました（許可なし）" : "Stopped (permission required)",
        text: ja
          ? `止まりました。このページは ${capName} を許可していません。`
          : `Stopped. This page does not allow ${capName}.`,
        detail: `wire ${wireId}`,
      };
    }
    if (errText.includes(":budget/fuel")) {
      const limit = (report && report.initial ? report.initial : DEFAULT_FUEL).toLocaleString();
      return {
        state: "timeout",
        title: ja ? "止まりました（燃料切れ）" : "Stopped (out of fuel)",
        text: ja
          ? `止まりました。${limit} の燃料を使い切りました。`
          : `Stopped. Ran out of ${limit} fuel.`,
        detail: printed || "",
      };
    }
    if (errText.includes(":SIGFPE")) {
      return {
        state: "error",
        title: ja ? "止まりました（0 で割る計算）" : "Stopped (division by zero)",
        text: ja
          ? "止まりました。0 で割るか、表現できない除算（最小の整数 ÷ -1 など）が起きました。"
          : "Stopped. Division by zero or signed overflow during division.",
        detail: errText,
      };
    }
    if (errText.includes(":SIGSEGV") || errText.includes(":bounds")) {
      return {
        state: "error",
        title: ja ? "止まりました（範囲外）" : "Stopped (out of bounds)",
        text: ja
          ? "止まりました。ベクタや文字列の範囲外を読みました。"
          : "Stopped. Tried to read outside the bounds of a vector or string.",
        detail: errText,
      };
    }
    if (errText.includes(":SIGTRAP") || errText.includes(":SIGILL")) {
      return {
        state: "error",
        title: ja ? "止まりました" : "Stopped (runtime trap)",
        text: ja
          ? "止まりました。実行時に安全チェックで停止しました。"
          : "Stopped. Execution hit a runtime trap.",
        detail: errText,
      };
    }
    return {
      state: "error",
      title: ja ? "エラー" : "Error",
      text: errText || printed || (ja ? "実行中にエラーが起きました。" : "Runtime error."),
      detail: "",
    };
  }

  async function compileAndRun(source, opts) {
    const lang = opts && opts.lang === "ja" ? "ja" : "en";
    const ja = lang === "ja";
    const fuel = (opts && typeof opts.fuel === "number") ? opts.fuel : DEFAULT_FUEL;
    const onStatus = opts && opts.onStatus;

    const mod = await loadCompilerModule(onStatus, lang);
    const capNames = await loadCapabilityNames();

    if (onStatus) {
      onStatus(ja ? "Amu でコンパイル中（wasm32-browser）…" : "Compiling with Amu (wasm32-browser)…");
    }
    let compiled;
    try {
      compiled = await runInWorker("/play/play-worker.js", { source, module: mod }, [], COMPILE_TIMEOUT_MS);
    } catch (e) {
      if (e && e.timeout) {
        return {
          state: "timeout",
          title: ja ? "止まりました（時間切れ）" : "Stopped (timeout)",
          text: ja
            ? "コンパイルが 10 秒を超えたため、Worker を終了しました。"
            : "Compiler worker exceeded the 10-second limit and was terminated.",
          detail: "",
          meta: "",
          loc: null,
        };
      }
      throw e;
    }

    if (!compiled.ok) {
      const rawErr = (compiled.stderr || compiled.error || compiled.stdout || "").trim();
      const byteMatch = rawErr.match(/\(byte (\d+)\)/);
      const loc = byteMatch ? byteOffsetToLineCol(source, Number(byteMatch[1])) : null;
      const locLabel = loc
        ? (ja
          ? `${loc.line} 行目、${loc.col} 桁目（バイト ${loc.byteOffset}）`
          : `Line ${loc.line}, column ${loc.col} (byte ${loc.byteOffset})`)
        : "";
      const body = loc ? `${rawErr}\n\n${caretBlock(loc)}` : (rawErr || (ja ? "コンパイルに失敗しました。" : "Compilation failed."));
      const meta = typeof compiled.compileMs === "number"
        ? (ja
          ? `この端末での実測: コンパイル ${compiled.compileMs.toFixed(0)} ms`
          : `Measured on this device: compile ${compiled.compileMs.toFixed(0)} ms`)
        : "";
      return {
        state: "error",
        title: ja ? "コンパイルエラー" : "Compile error",
        text: body,
        detail: locLabel,
        meta,
        loc,
      };
    }

    if (onStatus) {
      onStatus(ja
        ? "Web Worker で Wasm を実行中（上限 5 秒、fuel 500,000）…"
        : "Running compiled Wasm in Web Worker (5 s timeout, 500,000 fuel)…");
    }
    let runRes;
    try {
      runRes = await runInWorker(
        "/play/guest-worker.js",
        { guestBytes: compiled.guestBytes, fuel },
        [compiled.guestBytes],
        RUN_TIMEOUT_MS
      );
    } catch (e) {
      if (e && e.timeout) {
        return {
          state: "timeout",
          title: ja ? "止まりました（時間切れ）" : "Stopped (timeout)",
          text: ja
            ? "実行が 5 秒を超えたため、Web Worker を終了しました。ページは固まりません。"
            : "Execution exceeded 5 seconds. The Web Worker was terminated so the page stays responsive.",
          detail: "",
          meta: ja
            ? `この端末での実測: コンパイル ${compiled.compileMs.toFixed(0)} ms`
            : `Measured on this device: compile ${compiled.compileMs.toFixed(0)} ms`,
          loc: null,
        };
      }
      throw e;
    }

    const meta = runRes.ok
      ? (ja
        ? `この端末での実測: コンパイル ${compiled.compileMs.toFixed(0)} ms、実行 ${runRes.runMs.toFixed(1)} ms（生成 Wasm ${compiled.guestSize.toLocaleString()} B）`
        : `Measured on this device: compile ${compiled.compileMs.toFixed(0)} ms, run ${runRes.runMs.toFixed(1)} ms (${compiled.guestSize.toLocaleString()} B Wasm)`)
      : "";

    if (!runRes.ok) {
      return {
        state: "error",
        title: ja ? "エラー" : "Error",
        text: runRes.error || (ja ? "実行エラー" : "Runtime error."),
        detail: "",
        meta,
        loc: null,
      };
    }

    const { printed, report } = parseStructuredReport(runRes.stdout || "");
    const errText = (runRes.stderr || "").trim();
    if (runRes.exitCode !== 0) {
      const trap = formatTrap(errText, printed, report, capNames, lang);
      return { ...trap, meta, loc: null };
    }

    const lines = [];
    if (printed) lines.push(printed);
    if (report && report.result !== null) {
      lines.push(ja ? `結果: ${report.result}` : `Result: ${report.result}`);
    } else if (!printed) {
      lines.push(ja ? "（出力なし）" : "(no output)");
    }
    const fuelText = report && report.fuelUsed !== null
      ? (ja
        ? `燃料: ${report.fuelUsed.toLocaleString()} / ${report.initial.toLocaleString()}`
        : `Fuel: ${report.fuelUsed.toLocaleString()} / ${report.initial.toLocaleString()}`)
      : "";
    return {
      state: "ok",
      title: ja ? "結果" : "Result",
      text: lines.join("\n"),
      detail: fuelText,
      meta,
      loc: null,
    };
  }

  function setupThemeToggle(btn, lang) {
    if (!btn) return;
    const ja = lang === "ja";
    const update = () => {
      const cur = document.documentElement.getAttribute("data-theme");
      const isDark = cur === "dark" || (!cur && window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches);
      btn.textContent = isDark ? (ja ? "明るい配色" : "Light theme") : (ja ? "暗い配色" : "Dark theme");
    };
    btn.addEventListener("click", () => {
      const cur = document.documentElement.getAttribute("data-theme");
      const isDark = cur === "dark" || (!cur && window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches);
      document.documentElement.setAttribute("data-theme", isDark ? "light" : "dark");
      update();
    });
    update();
  }

  return {
    EXPECTED_SHA256,
    DEFAULT_FUEL,
    encodeCode,
    decodeCode,
    byteOffsetToLineCol,
    loadCompilerModule,
    loadCapabilityNames,
    compileAndRun,
    cancelActive,
    setupThemeToggle,
  };
})();
