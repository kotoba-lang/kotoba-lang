// Client controller for /play/ and /ja/play/.
// Delegates compilation, SHA-256 verification, Web Workers, capability names,
// and user-friendly output formatting to /play/kotoba-runtime.js (shared with /tour/).
// Zero analytics, zero storage, zero external requests.
"use strict";

(function () {
  const KP = window.KotobaPlay;
  if (!KP) return;

  const lang = (document.documentElement.lang || "en").startsWith("ja") ? "ja" : "en";
  const ja = lang === "ja";

  const I18N = {
    en: {
      idle: "Ready. Press Run (or Ctrl/Cmd + Enter) to compile and run locally.",
      shareCopied: "Share URL copied (code is stored only after #, never sent to a server).",
      shareReady: "URL updated with #code=… (never sent to a server).",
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
          code: `(ns play.ex (:export [main]))\n(defn main [] :i64\n  (let [_ (typed-cap-call :io/write :string :string "hello\\n")]\n    0))\n`,
        },
        {
          id: "defrecord",
          label: "6. Record (defrecord)",
          code: `(ns play.ex (:export [main]))\n(defrecord Point [x :i64 y :i64])\n(defn- area [p [:ref :play.ex/Point]] :i64\n  (* (:x p) (:y p)))\n(defn main [] :i64\n  (area (->Point 6 7)))\n`,
        },
        {
          id: "infinite-loop",
          label: "7. Infinite loop (fuel stop)",
          code: `(ns play.ex (:export [main]))\n;; Stopped by fuel limit (500,000) or 5 s Worker timeout\n(defn main [] :i64\n  (loop [x 0]\n    (recur (+ x 1))))\n`,
        },
      ],
    },
    ja: {
      idle: "準備完了。実行ボタン（または Ctrl/Cmd + Enter）で、この端末上でコンパイル・実行します。",
      shareCopied: "共有リンクをコピーしました（コードは # 以降に入り、サーバーには送られません）。",
      shareReady: "URL の #code=… を更新しました（サーバーには送られません）。",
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
          code: `(ns play.ex (:export [main]))\n(defn main [] :i64\n  (let [_ (typed-cap-call :io/write :string :string "hello\\n")]\n    0))\n`,
        },
        {
          id: "defrecord",
          label: "6. レコード（defrecord）",
          code: `(ns play.ex (:export [main]))\n(defrecord Point [x :i64 y :i64])\n(defn- area [p [:ref :play.ex/Point]] :i64\n  (* (:x p) (:y p)))\n(defn main [] :i64\n  (area (->Point 6 7)))\n`,
        },
        {
          id: "infinite-loop",
          label: "7. 無限ループ（fuel で停止）",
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
  const editorErrHint = document.getElementById("play-editor-err-hint");
  const themeBtn = document.getElementById("theme-toggle");

  for (const ex of t.examples) {
    const opt = document.createElement("option");
    opt.value = ex.id;
    opt.textContent = ex.label;
    exampleSel.appendChild(opt);
  }

  let baselineCode = t.examples[0].code;
  const hash = location.hash || "";
  if (hash.startsWith("#code=")) {
    const decoded = KP.decodeCode(hash.slice(6));
    if (decoded !== null && decoded.length > 0 && decoded.length <= 65536) {
      baselineCode = decoded;
    }
  }
  editor.value = baselineCode;

  async function execute() {
    shareMsg.textContent = "";
    runBtn.disabled = true;
    if (editorErrHint) {
      editorErrHint.hidden = true;
      editorErrHint.textContent = "";
    }
    try {
      const res = await KP.compileAndRun(editor.value, {
        lang,
        onStatus: (msg) => { statusEl.textContent = msg; },
      });
      outputPanel.setAttribute("data-state", res.state);
      outputTitle.textContent = res.title;
      outputMeta.textContent = res.meta || "";
      outputPre.textContent = res.text;
      if (res.detail) {
        outputLoc.textContent = res.detail;
        outputLoc.hidden = false;
      } else {
        outputLoc.textContent = "";
        outputLoc.hidden = true;
      }
      if (res.loc && editorErrHint) {
        editorErrHint.hidden = false;
        editorErrHint.textContent = ja
          ? `エラー位置: ${res.loc.line} 行目、${res.loc.col} 桁目 — ${res.loc.lineText.trim()}`
          : `Error location: line ${res.loc.line}, col ${res.loc.col} — ${res.loc.lineText.trim()}`;
      }
    } catch (err) {
      outputPanel.setAttribute("data-state", "error");
      outputTitle.textContent = ja ? "エラー" : "Error";
      outputPre.textContent = err && err.message ? err.message : String(err);
      outputMeta.textContent = "";
      outputLoc.hidden = true;
    } finally {
      KP.cancelActive();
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
    const url = `${location.origin}${location.pathname}#code=${KP.encodeCode(editor.value)}`;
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

  KP.setupThemeToggle(themeBtn, lang);
  statusEl.textContent = t.idle;
})();
