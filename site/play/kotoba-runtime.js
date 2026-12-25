// Shared runtime for /play/ and /tour/ (and their /ja/ variants).
// Zero analytics, zero storage (no localStorage/sessionStorage/cookies),
// zero external requests (same-origin static files only).
"use strict";

window.KotobaPlay = (function () {
  const WASM_URL = "/play/amu-play.wasm";
  const CAP_MAP_URL = "/play/capability-names.json";
  const EXPECTED_SHA256 = "b8544780ceffab226fda7006b57bfb941f41a6e63595ef567aac21f4196d028d";
  const COMPILE_TIMEOUT_MS = 30000;
  const SLOW_COMPILE_NOTICE_MS = 3000;
  const RUN_TIMEOUT_MS = 5000;
  const DEFAULT_FUEL = 100000000;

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

  // Known workaround for kotoba-lang/amu#1988 (remove this single helper once fixed upstream).
  function formatKnownCompileCrash(rawErr, lang) {
    if (!rawErr.includes(":SIGILL")) return null;
    const ja = lang === "ja";
    return {
      text: ja
        ? "このブラウザ版コンパイラの既知の不具合です。引数に型を書くと動きます（例: [p [:ref :tour/Point]]）。"
        : "Known bug in this browser compiler build. Add a type annotation to the parameter to work around it (for example [p [:ref :tour/Point]]).",
      linkUrl: "https://github.com/kotoba-lang/amu/issues/1988",
      linkLabel: "kotoba-lang/amu#1988",
    };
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
    const [resp] = await Promise.all([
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
    if (!m) return { printed: stdout.trim(), report: null, raw: stdout.trim() };
    const printed = stdout.slice(0, m.index).trim();
    const raw = m[0];
    const kind = m[1];
    const body = m[2];
    const resMatch = body.match(/:result (-?\d+)/);
    const initMatch = body.match(/:initial (\d+)/);
    const remMatch = body.match(/:remaining (\d+)/);
    const initial = initMatch ? Number(initMatch[1]) : DEFAULT_FUEL;
    const remaining = remMatch ? Number(remMatch[1]) : null;
    return {
      printed,
      raw,
      report: {
        kind,
        result: resMatch ? resMatch[1] : null,
        initial,
        remaining,
        fuelUsed: remaining !== null ? initial - remaining : null,
      },
    };
  }

  function formatTrap(errText, printed, rawReport, report, capNames, lang, source) {
    const ja = lang === "ja";
    const capMatch = errText.match(/KEXE_CAP \{:wire (\d+)/);
    if (capMatch) {
      const wireId = capMatch[1];
      const capName = capNames[wireId] || `wire ${wireId}`;
      return {
        state: "refused",
        statusText: ja ? "拒否" : "Refused",
        title: ja ? "拒否" : "Refused",
        bigValue: "",
        text: ja
          ? `止まりました。このページは ${capName} を許可していません。`
          : `Stopped. This page does not allow ${capName}.`,
        detail: `${capName} (wire ${wireId})`,
        raw: [errText, rawReport].filter(Boolean).join("\n"),
      };
    }
    if (errText.includes(":budget/fuel")) {
      const limit = (report && report.initial ? report.initial : DEFAULT_FUEL).toLocaleString();
      return {
        state: "timeout",
        statusText: ja ? "停止" : "Stopped",
        title: ja ? "停止（燃料切れ）" : "Stopped (out of fuel)",
        bigValue: "",
        text: ja
          ? `止まりました。${limit} の燃料を使い切りました。`
          : `Stopped. Ran out of ${limit} fuel.`,
        detail: printed || "",
        raw: [errText, rawReport].filter(Boolean).join("\n"),
      };
    }
    // ADR-0430: show the program's own "program stopped: ..." sentence as it is.
    const stopMatch = errText.match(/^(program stopped:\s*.+)$/m);
    if (stopMatch) {
      const sentence = stopMatch[1].trim();
      const lineMatch = errText.match(/(?:^|\n)([^\s:]+\.kotoba:(\d+):(\d+):?)/);
      const byteMatch = errText.match(/\(byte (\d+)\)/);
      const loc = source && byteMatch ? byteOffsetToLineCol(source, Number(byteMatch[1])) : null;
      const locLabel = loc
        ? (ja
          ? `${loc.line} 行目、${loc.col} 桁目（バイト ${loc.byteOffset}）`
          : `Line ${loc.line}, column ${loc.col} (byte ${loc.byteOffset})`)
        : (lineMatch
          ? (ja ? `${lineMatch[2]} 行目、${lineMatch[3]} 桁目` : `Line ${lineMatch[2]}, column ${lineMatch[3]}`)
          : "");
      const body = loc ? `${sentence}\n\n${caretBlock(loc)}` : sentence;
      return {
        state: "error",
        statusText: ja ? "停止" : "Stopped",
        title: ja ? "停止" : "Stopped",
        bigValue: "",
        text: body,
        detail: [locLabel, printed].filter(Boolean).join("\n"),
        raw: [errText, rawReport].filter(Boolean).join("\n"),
        loc,
      };
    }
    if (errText.includes(":SIGFPE")) {
      return {
        state: "error",
        statusText: ja ? "停止" : "Stopped",
        title: ja ? "停止（0 で割る計算）" : "Stopped (division by zero)",
        bigValue: "",
        text: ja
          ? "止まりました。0 で割るか、表現できない除算（最小の整数 ÷ -1 など）が起きました。"
          : "Stopped. Division by zero or signed overflow during division.",
        detail: "",
        raw: [errText, rawReport].filter(Boolean).join("\n"),
      };
    }
    if (errText.includes(":SIGSEGV") || errText.includes(":bounds")) {
      return {
        state: "error",
        statusText: ja ? "停止" : "Stopped",
        title: ja ? "停止（範囲外）" : "Stopped (out of bounds)",
        bigValue: "",
        text: ja
          ? "止まりました。ベクタや文字列の範囲外を読みました。"
          : "Stopped. Tried to read outside the bounds of a vector or string.",
        detail: "",
        raw: [errText, rawReport].filter(Boolean).join("\n"),
      };
    }
    if (errText.includes(":SIGTRAP") || errText.includes(":SIGILL")) {
      return {
        state: "error",
        statusText: ja ? "停止" : "Stopped",
        title: ja ? "停止" : "Stopped (runtime trap)",
        bigValue: "",
        text: ja
          ? "止まりました。実行時に安全チェックで停止しました。"
          : "Stopped. Execution hit a runtime trap.",
        detail: "",
        raw: [errText, rawReport].filter(Boolean).join("\n"),
      };
    }
    return {
      state: "error",
      statusText: ja ? "エラー" : "Error",
      title: ja ? "エラー" : "Error",
      bigValue: "",
      text: errText || printed || (ja ? "実行中にエラーが起きました。" : "Runtime error."),
      detail: "",
      raw: [errText, rawReport].filter(Boolean).join("\n"),
    };
  }

  function renderResult(els, res, lang) {
    const ja = lang === "ja";
    els.panel.classList.remove("is-stale");
    els.panel.setAttribute("data-state", res.state);
    els.title.textContent = res.title;
    els.meta.textContent = res.meta || "";
    if (els.staleNote) els.staleNote.hidden = true;
    if (els.bigValue) {
      if (res.bigValue) {
        els.bigValue.textContent = res.bigValue;
        els.bigValue.hidden = false;
      } else {
        els.bigValue.textContent = "";
        els.bigValue.hidden = true;
      }
    }
    els.pre.textContent = res.text;
    els.pre.hidden = !res.text;
    if (els.link) {
      if (res.linkUrl) {
        els.link.href = res.linkUrl;
        els.link.textContent = res.linkLabel || res.linkUrl;
        els.link.hidden = false;
      } else {
        els.link.hidden = true;
        els.link.textContent = "";
      }
    }
    if (els.detail) {
      if (res.detail) {
        els.detail.textContent = res.detail;
        els.detail.hidden = false;
      } else {
        els.detail.textContent = "";
        els.detail.hidden = true;
      }
    }
    if (els.rawWrap && els.rawPre) {
      if (res.raw) {
        els.rawPre.textContent = res.raw;
        els.rawWrap.open = false;
        els.rawWrap.hidden = false;
      } else {
        els.rawPre.textContent = "";
        els.rawWrap.hidden = true;
      }
    }
    if (els.errHint) {
      if (res.loc) {
        els.errHint.hidden = false;
        els.errHint.textContent = ja
          ? `エラー位置: ${res.loc.line} 行目、${res.loc.col} 桁目 — ${res.loc.lineText.trim()}`
          : `Error location: line ${res.loc.line}, col ${res.loc.col} — ${res.loc.lineText.trim()}`;
      } else {
        els.errHint.hidden = true;
        els.errHint.textContent = "";
      }
    }
    if (els.status) {
      els.status.textContent = res.statusText || (ja ? "完了" : "Done");
    }
  }

  function markStale(els, lang) {
    if (!els.panel) return;
    const state = els.panel.getAttribute("data-state");
    if (!state || state === "idle") return;
    els.panel.classList.add("is-stale");
    if (els.staleNote) {
      els.staleNote.textContent = lang === "ja"
        ? "※ コードが変更されました。これは前のコードの結果です。"
        : "Code changed — this output is from the previous run.";
      els.staleNote.hidden = false;
    }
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
    const slowTimer = onStatus ? setTimeout(() => {
      onStatus(ja
        ? "この端末では時間がかかっています…"
        : "Taking a little longer on this device…");
    }, SLOW_COMPILE_NOTICE_MS) : null;
    try {
      compiled = await runInWorker("/play/play-worker.js", { source, module: mod }, [], COMPILE_TIMEOUT_MS);
    } catch (e) {
      if (e && e.timeout) {
        return {
          state: "timeout",
          statusText: ja ? "停止" : "Stopped",
          title: ja ? "停止（時間切れ）" : "Stopped (timeout)",
          bigValue: "",
          text: ja
            ? "コンパイルが 30 秒を超えたため、Worker を終了しました。もう一度「実行」を押してください。"
            : "Compiler worker exceeded the 30-second limit and was terminated. Please try pressing Run again.",
          detail: "",
          raw: "",
          meta: "",
          loc: null,
        };
      }
      throw e;
    } finally {
      if (slowTimer !== null) clearTimeout(slowTimer);
    }

    if (!compiled.ok) {
      const rawErr = (compiled.stderr || compiled.error || compiled.stdout || "").trim();
      const meta = typeof compiled.compileMs === "number"
        ? (ja
          ? `この端末での実測: コンパイル ${compiled.compileMs.toFixed(0)} ms`
          : `Measured on this device: compile ${compiled.compileMs.toFixed(0)} ms`)
        : "";
      const known = formatKnownCompileCrash(rawErr, lang);
      if (known) {
        return {
          state: "error",
          statusText: ja ? "エラー" : "Error",
          title: ja ? "コンパイラの既知の不具合" : "Known compiler issue",
          bigValue: "",
          text: known.text,
          linkUrl: known.linkUrl,
          linkLabel: known.linkLabel,
          detail: "",
          raw: rawErr,
          meta,
          loc: null,
        };
      }
      const byteMatch = rawErr.match(/\(byte (\d+)\)/);
      const loc = byteMatch ? byteOffsetToLineCol(source, Number(byteMatch[1])) : null;
      const locLabel = loc
        ? (ja
          ? `${loc.line} 行目、${loc.col} 桁目（バイト ${loc.byteOffset}）`
          : `Line ${loc.line}, column ${loc.col} (byte ${loc.byteOffset})`)
        : "";
      const body = loc ? `${rawErr}\n\n${caretBlock(loc)}` : (rawErr || (ja ? "コンパイルに失敗しました。" : "Compilation failed."));
      return {
        state: "error",
        statusText: ja ? "エラー" : "Error",
        title: ja ? "コンパイルエラー" : "Compile error",
        bigValue: "",
        text: body,
        detail: locLabel,
        raw: rawErr,
        meta,
        loc,
      };
    }

    if (onStatus) {
      onStatus(ja
        ? `Web Worker で Wasm を実行中（上限 5 秒、fuel ${fuel.toLocaleString()}）…`
        : `Running compiled Wasm in Web Worker (5 s timeout, ${fuel.toLocaleString()} fuel)…`);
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
          statusText: ja ? "停止" : "Stopped",
          title: ja ? "停止（時間切れ）" : "Stopped (timeout)",
          bigValue: "",
          text: ja
            ? "実行が 5 秒を超えたため、Web Worker を終了しました。ページは固まりません。"
            : "Execution exceeded 5 seconds. The Web Worker was terminated so the page stays responsive.",
          detail: "",
          raw: "",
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
      const rawError = runRes.error || "";
      // ADR-0430 Decision 4: on Wasm the JS engine notices stack overflow first;
      // the Worker host presents the standard "program stopped: recursion too deep" sentence.
      if (/Maximum call stack size exceeded/i.test(rawError)) {
        return {
          state: "error",
          statusText: ja ? "停止" : "Stopped",
          title: ja ? "停止（再帰が深すぎます）" : "Stopped (recursion too deep)",
          bigValue: "",
          text: ja
            ? "止まりました。再帰が深すぎます。\nprogram stopped: recursion too deep"
            : "program stopped: recursion too deep",
          detail: "",
          raw: rawError,
          meta,
          loc: null,
        };
      }
      return {
        state: "error",
        statusText: ja ? "エラー" : "Error",
        title: ja ? "エラー" : "Error",
        bigValue: "",
        text: rawError || (ja ? "実行エラー" : "Runtime error."),
        detail: "",
        raw: rawError,
        meta,
        loc: null,
      };
    }

    const { printed, raw, report } = parseStructuredReport(runRes.stdout || "");
    const errText = (runRes.stderr || "").trim();
    if (runRes.exitCode !== 0) {
      const trap = formatTrap(errText, printed, raw, report, capNames, lang, source);
      return { ...trap, meta, loc: trap.loc || null };
    }

    const fuelText = report && report.fuelUsed !== null
      ? (ja
        ? `使った量 ${report.fuelUsed.toLocaleString()} / ${report.initial.toLocaleString()}`
        : `Fuel used ${report.fuelUsed.toLocaleString()} / ${report.initial.toLocaleString()}`)
      : "";
    return {
      state: "ok",
      statusText: ja ? "完了" : "Done",
      title: ja ? "結果" : "Result",
      bigValue: report && report.result !== null ? report.result : "",
      text: printed || (report && report.result !== null ? "" : (ja ? "（出力なし）" : "(no output)")),
      detail: fuelText,
      raw: raw || "",
      meta,
      loc: null,
    };
  }

  function autoSizeEditor(el) {
    if (!el || el.dataset.userResized === "1") return;
    const lines = Math.max(5, Math.min(24, el.value.split("\n").length));
    el.rows = lines;
    el.style.height = "";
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
    formatKnownCompileCrash,
    loadCompilerModule,
    loadCapabilityNames,
    compileAndRun,
    renderResult,
    markStale,
    cancelActive,
    autoSizeEditor,
    setupThemeToggle,
  };
})();
