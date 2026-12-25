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
          id: "words",
          label: "1. Print and sort words",
          code: `(ns words (:export [main]))\n(defn main [] :i64\n  (let [words (string-split "pear fig apple" " ")]\n    (println (string-join ", " (sort words)))\n    (println (reduce + 0 (for [w words] (string-length w))) "letters")\n    0))\n`,
        },
        {
          id: "network",
          label: "2. Ask for the network (refused)",
          code: `(ns shout (:export [main]))\n\n(defn- shout [text :string] :string\n  (typed-cap-call :net/dial :string :string "example.com:443")\n  (string-upper text))\n\n(defn main [] :i64\n  (println (shout "hello"))\n  0)\n`,
        },
        {
          id: "recursion",
          label: "3. Recursion (factorial)",
          code: `(ns play.ex (:export [main]))\n(defn- fact [n :i64] :i64\n  (if (<= n 1)\n    1\n    (* n (fact (- n 1)))))\n(defn main [] :i64\n  (fact 10))\n`,
        },
        {
          id: "overflow",
          label: "4. Integer overflow (i64 wrap)",
          code: `(ns play.ex (:export [main]))\n;; i64 wraps on overflow (max + 1 = min)\n(defn main [] :i64\n  (+ 9223372036854775807 1))\n`,
        },
        {
          id: "type-error",
          label: "5. Type error (caught by Amu)",
          code: `(ns play.ex (:export [main]))\n;; Change "hello" to 41 to fix\n(defn main [] :i64\n  (+ 1 "hello"))\n`,
        },
        {
          id: "defrecord",
          label: "6. Record (defrecord)",
          code: `(ns play.ex (:export [main]))\n(defrecord Point [x :i64 y :i64])\n(defn- area [p [:ref :play.ex/Point]] :i64\n  (* (:x p) (:y p)))\n(defn main [] :i64\n  (area (->Point 6 7)))\n`,
        },
        {
          id: "infinite-loop",
          label: "7. Infinite loop (fuel stop)",
          code: `(ns play.ex (:export [main]))\n;; Stopped by fuel limit (100,000,000) or 5 s Worker timeout\n(defn main [] :i64\n  (loop [x 0]\n    (recur (+ x 1))))\n`,
        },
        {
          id: "sieve-1m",
          label: "8. Sieve to 1,000,000 (78498)",
          code: `(ns primes (:export [main]))\n;; vector-assoc! changes the vector in place; pass the result on and do not reuse the old name.\n(defn- ones [n :i64] :vector-i64\n  (loop [i 0 v (vector-alloc n)] (if (= i n) v (recur (+ i 1) (vector-assoc! v i 1)))))\n(defn- cross-out [marks :vector-i64 step :i64] :vector-i64\n  (loop [i (* step step) v marks] (if (>= i (count v)) v (recur (+ i step) (vector-assoc! v i 0)))))\n(defn main [] :i64\n  (loop [step 2 marks (ones 1000000)]\n    (if (> (* step step) 1000000) (- (reduce + 0 marks) 2)\n      (recur (+ step 1) (cross-out marks step)))))\n`,
        },
      ],
    },
    ja: {
      idle: "準備完了。実行ボタン（または Ctrl/Cmd + Enter）で、この端末上でコンパイル・実行します。",
      shareCopied: "共有リンクをコピーしました（コードは # 以降に入り、サーバーには送られません）。",
      shareReady: "URL の #code=… を更新しました（サーバーには送られません）。",
      examples: [
        {
          id: "words",
          label: "1. 単語を並べ替えて表示",
          code: `(ns words (:export [main]))\n(defn main [] :i64\n  (let [words (string-split "pear fig apple" " ")]\n    (println (string-join ", " (sort words)))\n    (println (reduce + 0 (for [w words] (string-length w))) "letters")\n    0))\n`,
        },
        {
          id: "network",
          label: "2. ネットワークを求める（許可なしで停止）",
          code: `(ns shout (:export [main]))\n\n(defn- shout [text :string] :string\n  (typed-cap-call :net/dial :string :string "example.com:443")\n  (string-upper text))\n\n(defn main [] :i64\n  (println (shout "hello"))\n  0)\n`,
        },
        {
          id: "recursion",
          label: "3. 再帰（階乗）",
          code: `(ns play.ex (:export [main]))\n(defn- fact [n :i64] :i64\n  (if (<= n 1)\n    1\n    (* n (fact (- n 1)))))\n(defn main [] :i64\n  (fact 10))\n`,
        },
        {
          id: "overflow",
          label: "4. 桁あふれ（i64 の回り込み）",
          code: `(ns play.ex (:export [main]))\n;; 最大の整数 + 1 は最小に回り込む\n(defn main [] :i64\n  (+ 9223372036854775807 1))\n`,
        },
        {
          id: "type-error",
          label: "5. 型の誤り（コンパイラが停止）",
          code: `(ns play.ex (:export [main]))\n;; "hello" を 41 に変えると通る\n(defn main [] :i64\n  (+ 1 "hello"))\n`,
        },
        {
          id: "defrecord",
          label: "6. レコード（defrecord）",
          code: `(ns play.ex (:export [main]))\n(defrecord Point [x :i64 y :i64])\n(defn- area [p [:ref :play.ex/Point]] :i64\n  (* (:x p) (:y p)))\n(defn main [] :i64\n  (area (->Point 6 7)))\n`,
        },
        {
          id: "infinite-loop",
          label: "7. 無限ループ（fuel で停止）",
          code: `(ns play.ex (:export [main]))\n;; fuel（100,000,000）または 5 秒で停止\n(defn main [] :i64\n  (loop [x 0]\n    (recur (+ x 1))))\n`,
        },
        {
          id: "sieve-1m",
          label: "8. 1,000,000 までの素数（78498）",
          code: `(ns primes (:export [main]))\n;; vector-assoc! はベクタをその場で書き換えます。結果を渡し続け、古い名前は再利用しないでください。\n(defn- ones [n :i64] :vector-i64\n  (loop [i 0 v (vector-alloc n)] (if (= i n) v (recur (+ i 1) (vector-assoc! v i 1)))))\n(defn- cross-out [marks :vector-i64 step :i64] :vector-i64\n  (loop [i (* step step) v marks] (if (>= i (count v)) v (recur (+ i step) (vector-assoc! v i 0)))))\n(defn main [] :i64\n  (loop [step 2 marks (ones 1000000)]\n    (if (> (* step step) 1000000) (- (reduce + 0 marks) 2)\n      (recur (+ step 1) (cross-out marks step)))))\n`,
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
  const themeBtn = document.getElementById("theme-toggle");

  const outEls = {
    panel: document.getElementById("play-output"),
    title: document.getElementById("play-output-title"),
    meta: document.getElementById("play-output-meta"),
    staleNote: document.getElementById("play-output-stale"),
    bigValue: document.getElementById("play-output-value"),
    pre: document.getElementById("play-output-pre"),
    link: document.getElementById("play-output-link"),
    detail: document.getElementById("play-output-loc"),
    rawWrap: document.getElementById("play-output-raw"),
    rawPre: document.getElementById("play-output-raw-pre"),
    errHint: document.getElementById("play-editor-err-hint"),
    status: document.getElementById("play-status"),
  };

  for (const ex of t.examples) {
    const opt = document.createElement("option");
    opt.value = ex.id;
    opt.textContent = ex.label;
    exampleSel.appendChild(opt);
  }

  let baselineCode = t.examples[0].code;
  function loadFromHash() {
    const hash = location.hash || "";
    if (!hash.startsWith("#code=")) return false;
    const decoded = KP.decodeCode(hash.slice(6));
    if (decoded !== null && decoded.length > 0 && decoded.length <= 65536) {
      baselineCode = decoded;
      editor.value = decoded;
      shareMsg.textContent = "";
      KP.markStale(outEls, lang);
      return true;
    }
    return false;
  }
  if (!loadFromHash()) editor.value = baselineCode;
  KP.autoSizeEditor(editor);
  editor.addEventListener("pointerdown", () => { editor.dataset.prevH = editor.style.height; });
  editor.addEventListener("pointerup", () => { if (editor.style.height && editor.style.height !== editor.dataset.prevH) editor.dataset.userResized = "1"; });
  window.addEventListener("hashchange", () => { if (loadFromHash()) KP.autoSizeEditor(editor); });

  async function execute() {
    shareMsg.textContent = "";
    runBtn.disabled = true;
    try {
      const res = await KP.compileAndRun(editor.value, {
        lang,
        onStatus: (msg) => { outEls.status.textContent = msg; },
      });
      KP.renderResult(outEls, res, lang);
    } catch (err) {
      KP.renderResult(outEls, {
        state: "error",
        statusText: ja ? "エラー" : "Error",
        title: ja ? "エラー" : "Error",
        bigValue: "",
        text: err && err.message ? err.message : String(err),
        detail: "",
        raw: "",
        meta: "",
        loc: null,
      }, lang);
    } finally {
      KP.cancelActive();
      runBtn.disabled = false;
    }
  }

  editor.addEventListener("input", () => {
    KP.autoSizeEditor(editor);
    KP.markStale(outEls, lang);
  });

  exampleSel.addEventListener("change", () => {
    const found = t.examples.find((x) => x.id === exampleSel.value);
    if (found) {
      editor.value = found.code;
      baselineCode = found.code;
      shareMsg.textContent = "";
      KP.autoSizeEditor(editor);
      KP.markStale(outEls, lang);
    }
  });

  runBtn.addEventListener("click", execute);
  resetBtn.addEventListener("click", () => {
    editor.value = baselineCode;
    shareMsg.textContent = "";
    KP.autoSizeEditor(editor);
    KP.markStale(outEls, lang);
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
  outEls.status.textContent = t.idle;
})();
