// Progressive enhancement controller for /tour/ and /ja/tour/.
// All 19 lessons live in the HTML so they remain readable without JavaScript.
// Uses window.KotobaPlay from /play/kotoba-runtime.js (no duplicated logic).
// Zero progress saving, zero storage, zero analytics, zero external requests.
"use strict";

(function () {
  const KP = window.KotobaPlay;
  if (!KP) return;

  const lang = (document.documentElement.lang || "en").startsWith("ja") ? "ja" : "en";
  const ja = lang === "ja";
  const playBase = ja ? "/ja/play/" : "/play/";

  document.documentElement.classList.add("js-tour");

  const sections = Array.from(document.querySelectorAll(".tour-lesson"));
  const slugs = sections.map((s) => s.id);
  const tocLinks = Array.from(document.querySelectorAll(".tour-toc a"));
  const tocDetails = document.querySelector(".tour-toc");
  const progressEl = document.getElementById("tour-progress");
  const prevBtn = document.getElementById("tour-prev");
  const nextBtn = document.getElementById("tour-next");
  const themeBtn = document.getElementById("theme-toggle");

  const editor = document.getElementById("tour-editor");
  const runBtn = document.getElementById("tour-run");
  const resetBtn = document.getElementById("tour-reset");
  const openPlayLink = document.getElementById("tour-open-play");
  const statusEl = document.getElementById("tour-status");
  const outputPanel = document.getElementById("tour-output");
  const outputTitle = document.getElementById("tour-output-title");
  const outputMeta = document.getElementById("tour-output-meta");
  const outputPre = document.getElementById("tour-output-pre");
  const outputDetail = document.getElementById("tour-output-detail");
  const editorErrHint = document.getElementById("tour-editor-err-hint");

  let activeIdx = 0;
  let baselineCode = "";

  function updateOpenPlayHref() {
    if (!openPlayLink) return;
    openPlayLink.href = `${playBase}#code=${KP.encodeCode(editor.value)}`;
  }

  function resetOutput() {
    outputPanel.setAttribute("data-state", "idle");
    outputTitle.textContent = ja ? "結果" : "Output";
    outputMeta.textContent = "";
    outputPre.textContent = ja
      ? "「実行」を押すと、この端末でコンパイルして動かします。"
      : "Press Run to compile and execute on this device.";
    outputDetail.textContent = "";
    outputDetail.hidden = true;
    if (editorErrHint) {
      editorErrHint.hidden = true;
      editorErrHint.textContent = "";
    }
    statusEl.textContent = ja
      ? "準備完了（Ctrl/Cmd + Enter でも実行できます）。"
      : "Ready (press Ctrl/Cmd + Enter to run).";
  }

  function showLesson(idx, updateHash) {
    activeIdx = Math.max(0, Math.min(sections.length - 1, idx));
    sections.forEach((sec, i) => sec.classList.toggle("is-active", i === activeIdx));
    tocLinks.forEach((a, i) => {
      if (i === activeIdx) a.setAttribute("aria-current", "true");
      else a.removeAttribute("aria-current");
    });
    const sec = sections[activeIdx];
    const codeEl = sec.querySelector(".tour-static-code code");
    baselineCode = codeEl ? codeEl.textContent : "";
    editor.value = baselineCode;
    updateOpenPlayHref();
    resetOutput();
    if (progressEl) {
      progressEl.textContent = ja
        ? `${activeIdx + 1} / ${sections.length} 課`
        : `Lesson ${activeIdx + 1} of ${sections.length}`;
    }
    if (prevBtn) prevBtn.disabled = activeIdx === 0;
    if (nextBtn) nextBtn.disabled = activeIdx === sections.length - 1;
    if (updateHash && slugs[activeIdx]) {
      history.replaceState(null, "", `#${slugs[activeIdx]}`);
    }
    if (tocDetails && tocDetails.open) tocDetails.open = false;
  }

  async function execute() {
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
        outputDetail.textContent = res.detail;
        outputDetail.hidden = false;
      } else {
        outputDetail.textContent = "";
        outputDetail.hidden = true;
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
      outputDetail.hidden = true;
    } finally {
      KP.cancelActive();
      runBtn.disabled = false;
      statusEl.textContent = ja
        ? "準備完了（Ctrl/Cmd + Enter でも実行できます）。"
        : "Ready (press Ctrl/Cmd + Enter to run).";
    }
  }

  if (prevBtn) prevBtn.addEventListener("click", () => showLesson(activeIdx - 1, true));
  if (nextBtn) nextBtn.addEventListener("click", () => showLesson(activeIdx + 1, true));
  tocLinks.forEach((a, i) => {
    a.addEventListener("click", (ev) => {
      ev.preventDefault();
      showLesson(i, true);
    });
  });

  window.addEventListener("hashchange", () => {
    const slug = (location.hash || "").replace(/^#/, "");
    const idx = slugs.indexOf(slug);
    if (idx >= 0) showLesson(idx, false);
  });

  editor.addEventListener("input", updateOpenPlayHref);
  editor.addEventListener("keydown", (ev) => {
    if ((ev.ctrlKey || ev.metaKey) && ev.key === "Enter") {
      ev.preventDefault();
      execute();
    }
  });
  runBtn.addEventListener("click", execute);
  resetBtn.addEventListener("click", () => {
    editor.value = baselineCode;
    updateOpenPlayHref();
    resetOutput();
    editor.focus();
  });

  document.querySelectorAll("[data-copy-commands]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const pre = btn.closest(".tour-commands").querySelector("pre");
      if (!pre || !navigator.clipboard || !navigator.clipboard.writeText) return;
      try {
        await navigator.clipboard.writeText(pre.textContent);
        btn.textContent = ja ? "コピーしました" : "Copied";
        setTimeout(() => { btn.textContent = ja ? "コマンドをコピー" : "Copy commands"; }, 1800);
      } catch (_) {}
    });
  });

  KP.setupThemeToggle(themeBtn, lang);

  const initialSlug = (location.hash || "").replace(/^#/, "");
  const initialIdx = slugs.indexOf(initialSlug);
  showLesson(initialIdx >= 0 ? initialIdx : 0, false);
})();
