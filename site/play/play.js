// Client controller for /play/ and /ja/play/.
// - Zero analytics, zero storage (no localStorage/sessionStorage/cookies).
// - Zero external requests (only same-origin static files).
// - Lazy-loads amu-play.wasm on first Run, verifies SHA-256 before WebAssembly.compile.
// - Runs compiler and guest sequentially in separate Web Workers with a 5-second hard timeout.
"use strict";

(function () {
  const WASM_URL = "/play/amu-play.wasm";
  const EXPECTED_SHA256 = "ab97d1f093db7bf93f422c2fe4d85aab2b620c0a3c95775dc8705d0c48fef2b6";
  const COMPILE_TIMEOUT_MS = 10000;
  const RUN_TIMEOUT_MS = 5000;
  const DEFAULT_FUEL = 500000;

  const lang = (document.documentElement.lang || "en").startsWith("ja") ? "ja" : "en";

  const I18N = {
    en: {
      loadingWasm: "Loading Amu compiler (~1.1 MB compressed) and verifying SHA-256…",
      verifying: "Verifying SHA-256 digest…",
      compiling: "Compiling with Amu (wasm32-browser)…",
      running: "Running compiled Wasm in Web Worker (5 s timeout, 500,000 fuel)…",
      hashMismatch: "SHA-256 verification failed. Execution aborted.",
      loadFailed: "Could not load the Amu compiler Wasm.",
      idle: "Ready. Press Run (or Ctrl/Cmd + Enter) to compile and run locally.",
      okTitle: "Result",
      errTitle: "Error",
      timeoutTitle: "Stopped (timeout)",
      fuelTitle: "Stopped (fuel limit)",
      compileTimeoutMsg: "Compiler worker exceeded the 10-second limit and was terminated.",
      runTimeoutMsg: "Execution exceeded 5 seconds. The Web Worker was terminated so the page stays responsive.",
      fuelStoppedMsg: "Execution stopped by the fuel limit (infinite loop or deep computation).",
      locFormat: (line, col, byteOff) => `Line ${line}, column ${col} (byte ${byteOff})`,
      timingFormat: (cMs, rMs, sizeB) => `Measured on this device: compile ${cMs.toFixed(0)} ms, run ${rMs.toFixed(1)} ms (${sizeB.toLocaleString()} B Wasm)`,
      compileOnlyTiming: (cMs) => `Measured on this device: compile ${cMs.toFixed(0)} ms`,
      shareCopied: "Share URL copied (code is stored only after #, never sent to a server).",
      shareReady: "URL updated with #code=… (never sent to a server).",
      themeDark: "Dark theme",
      themeLight: "Light theme",
      examples: [
        {
          id: "forty-two",
          label: "1. Minimal (42)",
          code: `(ns play.ex (:export [main]))\n(defn double [n :i64] :i64\n  (+ n n))\n(defn main [] :i64\n  (double 21))\n`,
        },
        {
          id: "recursion",
          label: "2. Recursion (factorial)",
          code: `(ns play.ex (:export [main]))\n(defn- fact [n :i64] :i64\n  (if (<= n 1)\n    1\n    (* n (fact (- n 1)))))\n(defn main [] :i64\n  (fact 10))\n`,
        },
        {
          id: "overflow",
          label: "3. Integer overflow (i64 wrap)",
          code: `(ns play.ex (:export [main]))\n;; i64 wraps on overflow (max + 1 = min)\n(defn main [] :i64\n  (+ 9223372036854775807 1))\n`,
        },
        {
          id: "type-error",
          label: "4. Type error (caught by Amu)",
          code: `(ns play.ex (:export [main]))\n;; Change "hello" to 41 to fix\n(defn main [] :i64\n  (+ 1 "hello"))\n`,
        },
        {
          id: "hello-io",
          label: "5. Print string (:io/write)",
          code: `(ns play.ex (:export [main]))\n(defn main [] :i64\n  (let [_ (typed-cap-call :io/write :string :string "Hello from Kotoba!\\n")]\n    0))\n`,
        },
        {
          id: "infinite-loop",
          label: "6. Infinite loop (fuel stop)",
          code: `(ns play.ex (:export [main]))\n;; Stopped by fuel limit (500,000) or 5 s Worker timeout\n(defn main [] :i64\n  (loop [x 0]\n    (recur (+ x 1))))\n`,
        },
      ],
    },
    ja: {
      loadingWasm: "Amu コンパイラ（圧縮後 約 1.1 MB）を読み込み、SHA-256 を照合中…",
      verifying: "SHA-256 ハッシュを照合中…",
      compiling: "Amu でコンパイル中（wasm32-browser）…",
      running: "Web Worker で Wasm を実行中（上限 5 秒、fuel 500,000）…",
      hashMismatch: "SHA-256 ハッシュが一致しませんでした。実行を中止しました。",
      loadFailed: "Amu コンパイラの Wasm を読み込めませんでした。",
      idle: "準備完了。実行ボタン（または Ctrl/Cmd + Enter）で、この端末上でコンパイル・実行します。",
      okTitle: "結果",
      errTitle: "エラー",
      timeoutTitle: "停止（時間切れ）",
      fuelTitle: "停止（燃料上限）",
      compileTimeoutMsg: "コンパイルが 10 秒の上限を超えたため、Worker を強制終了しました。",
      runTimeoutMsg: "実行が 5 秒の上限を超えたため、Web Worker を強制終了しました。ページは固まりません。",
      fuelStoppedMsg: "無限ループまたは計算量の上限（fuel 500,000）で停止しました。",
      locFormat: (line, col, byteOff) => `${line} 行目、${col} 桁目（バイト ${byteOff}）`,
      timingFormat: (cMs, rMs, sizeB) => `この端末での実測: コンパイル ${cMs.toFixed(0)} ms、実行 ${rMs.toFixed(1)} ms（生成 Wasm ${sizeB.toLocaleString()} B）`,
      compileOnlyTiming: (cMs) => `この端末での実測: コンパイル ${cMs.toFixed(0)} ms`,
      shareCopied: "共有リンクをコピーしました（コードは # 以降に入り、サーバーには送られません）。",
      shareReady: "URL の #code=… を更新しました（サーバーには送られません）。",
      themeDark: "暗い配色",
      themeLight: "明るい配色",
      examples: [
        {
          id: "forty-two",
          label: "1. 最小の例（42）",
          code: `(ns play.ex (:export [main]))\n(defn double [n :i64] :i64\n  (+ n n))\n(defn main [] :i64\n  (double 21))\n`,
        },
        {
          id: "recursion",
          label: "2. 再帰（階乗）",
          code: `(ns play.ex (:export [main]))\n(defn- fact [n :i64] :i64\n  (if (<= n 1)\n    1\n    (* n (fact (- n 1)))))\n(defn main [] :i64\n  (fact 10))\n`,
        },
        {
          id: "overflow",
          label: "3. 桁あふれ（i64 の回り込み）",
          code: `(ns play.ex (:export [main]))\n;; 最大の整数 + 1 は最小に回り込む\n(defn main [] :i64\n  (+ 9223372036854775807 1))\n`,
        },
        {
          id: "type-error",
          label: "4. 型の誤り（コンパイラが停止）",
          code: `(ns play.ex (:export [main]))\n;; "hello" を 41 に変えると通る\n(defn main [] :i64\n  (+ 1 "hello"))\n`,
        },
        {
          id: "hello-io",
          label: "5. 文字列の出力（:io/write）",
          code: `(ns play.ex (:export [main]))\n(defn main [] :i64\n  (let [_ (typed-cap-call :io/write :string :string "Hello from Kotoba!\\n")]\n    0))\n`,
        },
        {
          id: "infinite-loop",
          label: "6. 無限ループ（fuel で停止）",
          code: `(ns play.ex (:export [main]))\n;; fuel（500,000）または 5 秒で停止\n(defn main [] :i64\n  (loop [x 0]\n    (recur (+ x 1))))\n`,
        },
      ],
    },
  };

  const t = I18N[lang];
  const editor = document.getElementById("play-editor");
  const exampleSel = document.getElementById("play-example");
  const runBtn = document.getElementById("play-run");
  const resetBtn = document.getElementById("play-reset");
  const shareBtn = document.getElementById("play-share");
  const shareMsg = document.getElementById("play-share-msg");
  const statusEl = document.getElementById("play-status");
  const outputPanel = document.getElementById("play-output");
  const outputTitle = document.getElementById("play-output-title");
  const outputMeta = document.getElementById("play-output-meta");
  const outputPre = document.getElementById("play-output-pre");
  const outputLoc = document.getElementById("play-output-loc");
  const nextSteps = document.getElementById("play-next");
  const themeBtn = document.getElementById("theme-toggle");

  // Populate examples
  for (const ex of t.examples) {
    const opt = document.createElement("option");
    opt.value = ex.id;
    opt.textContent = ex.label;
    exampleSel.appendChild(opt);
  }

  let baselineCode = t.examples[0].code;
  let cachedModule = null;
  let activeWorker = null;
  let activeTimer = null;

  // Base64url helpers for #code=... sharing (never sent to server)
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

  // Load initial code from URL hash if present
  function initFromHash() {
    const hash = location.hash || "";
    if (hash.startsWith("#code=")) {
      const decoded = decodeCode(hash.slice(6));
      if (decoded !== null && decoded.length > 0 && decoded.length <= 65536) {
        editor.value = decoded;
        baselineCode = decoded;
        return;
      }
    }
    editor.value = t.examples[0].code;
    baselineCode = t.examples[0].code;
  }

  function byteOffsetToLineCol(source, byteOffset) {
    const bytes = new TextEncoder().encode(source);
    const clamped = Math.max(0, Math.min(byteOffset, bytes.length));
    let line = 1;
    let col = 1;
    const prefix = new TextDecoder("utf-8", { fatal: false }).decode(bytes.subarray(0, clamped));
    for (let i = 0; i < prefix.length; i++) {
      if (prefix[i] === "\n") {
        line++;
        col = 1;
      } else {
        col++;
      }
    }
    return { line, col, byteOffset: clamped };
  }

  function setOutput(state, title, text, meta, locText) {
    outputPanel.setAttribute("data-state", state);
    outputTitle.textContent = title;
    outputMeta.textContent = meta || "";
    outputPre.textContent = text;
    if (locText) {
      outputLoc.textContent = locText;
      outputLoc.hidden = false;
    } else {
      outputLoc.textContent = "";
      outputLoc.hidden = true;
    }
  }

  function bytesToHex(buf) {
    const arr = new Uint8Array(buf);
    let out = "";
    for (let i = 0; i < arr.length; i++) out += arr[i].toString(16).padStart(2, "0");
    return out;
  }

  async function loadCompilerModule() {
    if (cachedModule) return cachedModule;
    statusEl.textContent = t.loadingWasm;
    const resp = await fetch(WASM_URL, { credentials: "omit" });
    if (!resp.ok) throw new Error(`${t.loadFailed} (HTTP ${resp.status})`);
    const rawBytes = await resp.arrayBuffer();
    statusEl.textContent = t.verifying;
    const digest = bytesToHex(await crypto.subtle.digest("SHA-256", rawBytes));
    if (digest !== EXPECTED_SHA256) {
      throw new Error(`${t.hashMismatch} (got ${digest})`);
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

  async function execute() {
    const source = editor.value;
    shareMsg.textContent = "";
    runBtn.disabled = true;
    try {
      const mod = await loadCompilerModule();
      statusEl.textContent = t.compiling;

      let compiled;
      try {
        compiled = await runInWorker("/play/play-worker.js", { source, module: mod }, [], COMPILE_TIMEOUT_MS);
      } catch (e) {
        if (e && e.timeout) {
          setOutput("timeout", t.timeoutTitle, t.compileTimeoutMsg, "", "");
          return;
        }
        throw e;
      }

      if (!compiled.ok) {
        const rawErr = (compiled.stderr || compiled.error || compiled.stdout || "").trim();
        const byteMatch = rawErr.match(/\(byte (\d+)\)/);
        let locText = "";
        if (byteMatch) {
          const loc = byteOffsetToLineCol(source, Number(byteMatch[1]));
          locText = t.locFormat(loc.line, loc.col, loc.byteOffset);
        }
        const meta = typeof compiled.compileMs === "number" ? t.compileOnlyTiming(compiled.compileMs) : "";
        setOutput("error", t.errTitle, rawErr || "Compilation failed.", meta, locText);
        return;
      }

      // Compiler worker has already terminated, freeing its 423 MiB instance memory.
      statusEl.textContent = t.running;
      let runRes;
      try {
        runRes = await runInWorker(
          "/play/guest-worker.js",
          { guestBytes: compiled.guestBytes, fuel: DEFAULT_FUEL },
          [compiled.guestBytes],
          RUN_TIMEOUT_MS
        );
      } catch (e) {
        if (e && e.timeout) {
          setOutput("timeout", t.timeoutTitle, t.runTimeoutMsg, t.compileOnlyTiming(compiled.compileMs), "");
          return;
        }
        throw e;
      }

      const meta = runRes.ok
        ? t.timingFormat(compiled.compileMs, runRes.runMs, compiled.guestSize)
        : t.compileOnlyTiming(compiled.compileMs);

      if (!runRes.ok) {
        setOutput("error", t.errTitle, runRes.error || "Runtime error.", meta, "");
        return;
      }

      const outText = (runRes.stdout || "").trim();
      const errText = (runRes.stderr || "").trim();
      if (runRes.exitCode !== 0) {
        const isFuel = errText.includes(":budget/fuel");
        const title = isFuel ? t.fuelTitle : t.errTitle;
        const body = [isFuel ? t.fuelStoppedMsg : "", errText, outText].filter(Boolean).join("\n");
        setOutput(isFuel ? "timeout" : "error", title, body, meta, "");
      } else {
        setOutput("ok", t.okTitle, outText || "(no output)", meta, "");
      }
      nextSteps.hidden = false;
    } catch (err) {
      setOutput("error", t.errTitle, err && err.message ? err.message : String(err), "", "");
    } finally {
      cancelActive();
      runBtn.disabled = false;
      statusEl.textContent = t.idle;
    }
  }

  exampleSel.addEventListener("change", () => {
    const found = t.examples.find((x) => x.id === exampleSel.value);
    if (found) {
      editor.value = found.code;
      baselineCode = found.code;
      shareMsg.textContent = "";
    }
  });

  runBtn.addEventListener("click", execute);

  resetBtn.addEventListener("click", () => {
    editor.value = baselineCode;
    shareMsg.textContent = "";
    editor.focus();
  });

  shareBtn.addEventListener("click", async () => {
    const url = `${location.origin}${location.pathname}#code=${encodeCode(editor.value)}`;
    history.replaceState(null, "", url);
    if (navigator.clipboard && navigator.clipboard.writeText) {
      try {
        await navigator.clipboard.writeText(url);
        shareMsg.textContent = t.shareCopied;
        return;
      } catch (_) {}
    }
    shareMsg.textContent = t.shareReady;
  });

  editor.addEventListener("keydown", (ev) => {
    if ((ev.ctrlKey || ev.metaKey) && ev.key === "Enter") {
      ev.preventDefault();
      execute();
    }
  });

  // In-memory theme toggle (zero localStorage / cookies)
  function updateThemeLabel() {
    const cur = document.documentElement.getAttribute("data-theme");
    const isDark = cur === "dark" || (!cur && window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches);
    themeBtn.textContent = isDark ? t.themeLight : t.themeDark;
  }

  themeBtn.addEventListener("click", () => {
    const cur = document.documentElement.getAttribute("data-theme");
    const isDark = cur === "dark" || (!cur && window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches);
    document.documentElement.setAttribute("data-theme", isDark ? "light" : "dark");
    updateThemeLabel();
  });

  initFromHash();
  updateThemeLabel();
  statusEl.textContent = t.idle;
})();
