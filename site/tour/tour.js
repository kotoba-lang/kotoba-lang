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
  const prevBtn = document.getElementById("tour-prev");
  const nextBtn = document.getElementById("tour-next");
  const themeBtn = document.getElementById("theme-toggle");
  const editor = document.getElementById("tour-editor");
  const runBtn = document.getElementById("tour-run");
  const resetBtn = document.getElementById("tour-reset");
  const openPlayLink = document.getElementById("tour-open-play");

  const outEls = {
    panel: document.getElementById("tour-output"),
    title: document.getElementById("tour-output-title"),
    meta: document.getElementById("tour-output-meta"),
    staleNote: document.getElementById("tour-output-stale"),
    bigValue: document.getElementById("tour-output-value"),
    pre: document.getElementById("tour-output-pre"),
    link: document.getElementById("tour-output-link"),
    detail: document.getElementById("tour-output-detail"),
    rawWrap: document.getElementById("tour-output-raw"),
    rawPre: document.getElementById("tour-output-raw-pre"),
    errHint: document.getElementById("tour-editor-err-hint"),
    status: document.getElementById("tour-status"),
  };

  let activeIdx = 0;
  let baselineCode = "";

  function updateOpenPlayHref() {
    if (!openPlayLink) return;
    openPlayLink.href = `${playBase}#code=${KP.encodeCode(editor.value)}`;
  }

  function resetOutput() {
    outEls.panel.classList.remove("is-stale");
    outEls.panel.setAttribute("data-state", "idle");
    outEls.title.textContent = ja ? "結果" : "Output";
    outEls.meta.textContent = "";
    if (outEls.staleNote) outEls.staleNote.hidden = true;
    if (outEls.bigValue) { outEls.bigValue.textContent = ""; outEls.bigValue.hidden = true; }
    outEls.pre.textContent = ja
      ? "「実行」を押すと、この端末でコンパイルして動かします。"
      : "Press Run to compile and execute on this device.";
    outEls.pre.hidden = false;
    if (outEls.link) outEls.link.hidden = true;
    if (outEls.detail) { outEls.detail.textContent = ""; outEls.detail.hidden = true; }
    if (outEls.rawWrap) { outEls.rawWrap.hidden = true; outEls.rawWrap.open = false; }
    if (outEls.errHint) { outEls.errHint.hidden = true; outEls.errHint.textContent = ""; }
    outEls.status.textContent = ja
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
    KP.autoSizeEditor(editor);
    updateOpenPlayHref();
    resetOutput();
    if (prevBtn) prevBtn.disabled = activeIdx === 0;
    if (nextBtn) nextBtn.disabled = activeIdx === sections.length - 1;
    if (updateHash && slugs[activeIdx]) {
      history.replaceState(null, "", `#${slugs[activeIdx]}`);
    }
    if (tocDetails && tocDetails.open) tocDetails.open = false;
  }

  async function execute() {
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

  editor.addEventListener("pointerdown", () => { editor.dataset.prevH = editor.style.height; });
  editor.addEventListener("pointerup", () => { if (editor.style.height && editor.style.height !== editor.dataset.prevH) editor.dataset.userResized = "1"; });
  editor.addEventListener("input", () => {
    KP.autoSizeEditor(editor);
    updateOpenPlayHref();
    KP.markStale(outEls, lang);
  });
  editor.addEventListener("keydown", (ev) => {
    if ((ev.ctrlKey || ev.metaKey) && ev.key === "Enter") {
      ev.preventDefault();
      execute();
    }
  });
  runBtn.addEventListener("click", execute);
  resetBtn.addEventListener("click", () => {
    editor.value = baselineCode;
    KP.autoSizeEditor(editor);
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
