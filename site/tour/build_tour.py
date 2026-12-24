#!/usr/bin/env python3
"""Render static /tour/ and /ja/tour/ HTML and capability-names.json.

All 19 lessons are emitted as semantic <section id="<slug>"> elements so the
entire tour is readable with JavaScript disabled. capability-names.json is
derived strictly from lang/capability-catalog.edn (never hand-written).
"""
import argparse
import html
import json
import re
from pathlib import Path

EXPECTED_TOUR_SHA256 = "5e6043592fb8eba84900ca8989fd616594fc886edb48dec9595625f11668ef6d"


def render_inline_md(text: str) -> str:
    escaped = html.escape(text, quote=True)
    return re.sub(r"`([^`]+)`", r"<code>\1</code>", escaped)


def build_capability_map(catalog_path: Path) -> dict:
    text = catalog_path.read_text(encoding="utf-8")
    pairs = re.findall(r"(:[a-z0-9-]+/[a-z0-9-]+)\s*\{[^}]*:compiler-wire-id\s+(\d+)", text)
    if len(pairs) < 40:
        raise ValueError(f"unexpected capability catalog count: {len(pairs)}")
    mapping = {str(int(wid)): kw for kw, wid in sorted(pairs, key=lambda x: int(x[1]))}
    if mapping.get("35") != ":fs/app-data":
        raise ValueError(f"expected wire 35 to be :fs/app-data, got {mapping.get('35')}")
    return mapping


def render_page(lessons: list, lang: str) -> str:
    ja = lang == "ja"
    title = "Kotoba ツアー — ブラウザで 19 課を学ぶ" if ja else "A Tour of Kotoba — 19 Interactive Lessons"
    desc = (
        "インストールなし・通信なしで、ブラウザの中から Kotoba を 19 課で順を追って学べます。"
        if ja
        else "Learn Kotoba step by step in 19 interactive lessons right in your browser. No install, no upload, no tracking."
    )
    canonical = "https://kotoba-lang.org/ja/tour/" if ja else "https://kotoba-lang.org/tour/"
    og_locale = "ja_JP" if ja else "en_US"
    home_href = "/ja/" if ja else "/"
    play_href = "/ja/play/" if ja else "/play/"
    docs_href = "/ja/docs/amu/" if ja else "/docs/amu/"
    other_href = "/tour/" if ja else "/ja/tour/"
    other_lang = "en" if ja else "ja"
    other_label = "English" if ja else "日本語"

    toc_items = []
    lesson_sections = []
    for i, lesson in enumerate(lessons, 1):
        slug = html.escape(lesson["slug"], quote=True)
        ltitle = html.escape(lesson["title"][lang], quote=True)
        body = render_inline_md(lesson["body"][lang])
        try_text = render_inline_md(lesson["tryText"][lang])
        code_esc = html.escape(lesson["code"], quote=False)
        toc_items.append(f'        <li><a href="#{slug}">{ltitle}</a></li>')

        commands_html = ""
        if lesson.get("commands"):
            cmds_esc = html.escape("\n".join(lesson["commands"]), quote=False)
            copy_lbl = "コマンドをコピー" if ja else "Copy commands"
            install_lbl = "インストール（GitHub）" if ja else "Install Amu (GitHub)"
            commands_html = (
                f'\n          <div class="tour-commands">\n'
                f'            <pre>{cmds_esc}</pre>\n'
                f'            <button class="btn btn-small" type="button" data-copy-commands>{copy_lbl}</button>\n'
                f'          </div>\n'
                f'          <ul class="next-links">\n'
                f'            <li><a href="{play_href}">Kotoba Play</a></li>\n'
                f'            <li><a href="{docs_href}">{"入門" if ja else "Amu Guide"}</a></li>\n'
                f'            <li><a href="https://github.com/kotoba-lang/amu#readme">{install_lbl}</a></li>\n'
                f'            <li><a href="https://github.com/kotoba-lang/amu">kotoba-lang/amu</a></li>\n'
                f'            <li><a href="https://github.com/kotoba-lang/kotoba-lang">kotoba-lang/kotoba-lang</a></li>\n'
                f'          </ul>'
            )

        step_label = f"{i} / {len(lessons)} 課" if ja else f"Lesson {i} of {len(lessons)}"
        try_prefix = "試してみよう: " if ja else "Try it: "
        lesson_sections.append(
            f'      <section id="{slug}" class="tour-lesson">\n'
            f'        <div class="tour-prose">\n'
            f'          <span class="tour-step-tag">{step_label}</span>\n'
            f'          <h2>{ltitle}</h2>\n'
            f'          <p>{body}</p>\n'
            f'          <div class="tour-try"><strong>{try_prefix}</strong>{try_text}</div>{commands_html}\n'
            f'          <pre class="tour-static-code"><code>{code_esc}</code></pre>\n'
            f'        </div>\n'
            f'      </section>'
        )

    toc_label = "目次（全 19 課）" if ja else "Lessons (19)"
    skip_label = "本文へスキップ" if ja else "Skip to tour"
    nav_label = "主要ナビゲーション" if ja else "Primary navigation"
    home_label = "トップ" if ja else "Home"
    docs_label = "Amu 入門" if ja else "Amu Guide"
    theme_label = "暗い配色" if ja else "Dark theme"
    h1_label = "Kotoba ツアー" if ja else "A Tour of Kotoba"
    lead_label = (
        "19 の短い課で、ブラウザの中から Kotoba を順に学べます。進み具合の保存、送信、計測はありません。"
        if ja
        else "Learn Kotoba step by step in 19 short lessons inside your browser. No saving, no uploads, no tracking."
    )
    editor_label = "Kotoba ソースコード" if ja else "Kotoba source code"
    shortcut_hint = (
        "ショートカット: Ctrl + Enter（または Cmd + Enter）で実行。"
        if ja
        else "Shortcut: Ctrl + Enter (or Cmd + Enter) to run."
    )
    run_label = "実行" if ja else "Run"
    reset_label = "元に戻す" if ja else "Reset"
    open_play_label = "Play で開く" if ja else "Open in Play"
    prev_label = "← 前へ" if ja else "← Previous"
    next_label = "次へ →" if ja else "Next →"
    out_title = "結果" if ja else "Output"
    out_prompt = (
        "「実行」を押すと、この端末でコンパイルして動かします。"
        if ja
        else "Press Run to compile and execute on this device."
    )
    footer_note = (
        "Kotoba Tour · 静的ファイルのみ · 進み具合は保存しません。"
        if ja
        else "Kotoba Tour · Static assets only · Progress is not stored."
    )

    return f"""<!DOCTYPE html>
<html lang="{lang}">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>{html.escape(title, quote=True)}</title>
  <meta name="description" content="{html.escape(desc, quote=True)}">
  <link rel="canonical" href="{canonical}">
  <link rel="alternate" hreflang="en" href="https://kotoba-lang.org/tour/">
  <link rel="alternate" hreflang="ja" href="https://kotoba-lang.org/ja/tour/">
  <meta property="og:site_name" content="Kotoba">
  <meta property="og:type" content="website">
  <meta property="og:url" content="{canonical}">
  <meta property="og:title" content="{html.escape(title, quote=True)}">
  <meta property="og:description" content="{html.escape(desc, quote=True)}">
  <meta property="og:image" content="https://kotoba-lang.org/kotoba-og-card.png">
  <meta property="og:image:width" content="1200">
  <meta property="og:image:height" content="630">
  <meta property="og:image:alt" content="Safe code. Built for machine speed.">
  <meta property="og:locale" content="{og_locale}">
  <meta name="twitter:card" content="summary_large_image">
  <meta name="twitter:title" content="{html.escape(title, quote=True)}">
  <meta name="twitter:description" content="{html.escape(desc, quote=True)}">
  <meta name="twitter:image" content="https://kotoba-lang.org/kotoba-og-card.png">
  <link rel="icon" href="/kotoba-favicon.png" type="image/png">
  <link rel="stylesheet" href="/play/play.css">
  <link rel="stylesheet" href="/tour/tour.css">
</head>
<body>
  <a class="skip-link" href="#main">{skip_label}</a>
  <header class="site-header">
    <div class="header-inner">
      <a class="brand" href="{home_href}">Kotoba</a>
      <nav class="header-nav" aria-label="{nav_label}">
        <a href="{home_href}">{home_label}</a>
        <a href="{play_href}">Play</a>
        <a href="{docs_href}">{docs_label}</a>
        <a href="{other_href}" hreflang="{other_lang}" lang="{other_lang}">{other_label}</a>
        <button id="theme-toggle" class="btn btn-small" type="button">{theme_label}</button>
      </nav>
    </div>
  </header>

  <main id="main" class="container tour-container">
    <div class="tour-topbar">
      <div>
        <h1>{h1_label}</h1>
        <p class="lead">{lead_label}</p>
      </div>
      <span id="tour-progress" class="tour-progress"></span>
    </div>

    <details class="tour-toc">
      <summary>{toc_label}</summary>
      <ol>
{chr(10).join(toc_items)}
      </ol>
    </details>

    <div class="tour-grid">
      <div class="tour-lessons-wrap">
{chr(10).join(lesson_sections)}
      </div>

      <div class="tour-interactive" aria-label="{editor_label}">
        <div class="editor-wrap">
          <label class="sr-only" for="tour-editor">{editor_label}</label>
          <textarea id="tour-editor" class="editor" spellcheck="false" autocapitalize="off" autocomplete="off" autocorrect="off" aria-describedby="tour-editor-hint"></textarea>
          <div id="tour-editor-err-hint" class="editor-error-line" hidden></div>
          <div id="tour-editor-hint" class="editor-hint">
            <span>{shortcut_hint}</span>
            <span><code>--target wasm32-browser</code></span>
          </div>
        </div>

        <div class="actions-row">
          <button id="tour-run" class="btn btn-primary" type="button">{run_label}</button>
          <button id="tour-reset" class="btn" type="button">{reset_label}</button>
          <a id="tour-open-play" class="btn" href="{play_href}">{open_play_label}</a>
        </div>

        <p id="tour-status" class="status-line" role="status" aria-live="polite"></p>

        <section id="tour-output" class="output-panel" aria-live="polite" data-state="idle">
          <div class="output-header">
            <h2 id="tour-output-title" class="output-title">{out_title}</h2>
            <span id="tour-output-meta" class="output-meta"></span>
          </div>
          <p id="tour-output-stale" class="output-stale" hidden></p>
          <div id="tour-output-value" class="output-big-value" hidden></div>
          <pre id="tour-output-pre" class="output-pre">{out_prompt}</pre>
          <a id="tour-output-link" class="output-link" hidden></a>
          <p id="tour-output-detail" class="output-detail" hidden></p>
          <details id="tour-output-raw" class="output-raw" hidden>
            <summary>{"生の出力" if ja else "Raw output"}</summary>
            <pre id="tour-output-raw-pre"></pre>
          </details>
        </section>
      </div>
    </div>

    <nav class="tour-nav-row" aria-label="Lesson navigation">
      <button id="tour-prev" class="btn" type="button">{prev_label}</button>
      <button id="tour-next" class="btn btn-primary" type="button">{next_label}</button>
    </nav>
  </main>

  <footer class="site-footer">
    <p>{footer_note}</p>
  </footer>

  <script src="/play/kotoba-runtime.js" defer></script>
  <script src="/tour/tour.js" defer></script>
</body>
</html>
"""


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--tour-json", type=Path, required=True)
    p.add_argument("--catalog", type=Path, required=True)
    p.add_argument("--out-en", type=Path, required=True)
    p.add_argument("--out-ja", type=Path, required=True)
    p.add_argument("--out-caps", type=Path, required=True)
    args = p.parse_args()

    raw = args.tour_json.read_bytes()
    import hashlib
    if hashlib.sha256(raw).hexdigest() != EXPECTED_TOUR_SHA256:
        raise SystemExit("tour.json SHA-256 mismatch!")
    lessons = json.loads(raw.decode("utf-8"))["lessons"]
    if len(lessons) != 19:
        raise SystemExit(f"expected 19 lessons, got {len(lessons)}")

    caps = build_capability_map(args.catalog)
    args.out_caps.parent.mkdir(parents=True, exist_ok=True)
    args.out_caps.write_text(json.dumps(caps, indent=2, sort_keys=True) + "\n", encoding="utf-8")

    args.out_en.parent.mkdir(parents=True, exist_ok=True)
    args.out_en.write_text(render_page(lessons, "en"), encoding="utf-8")

    args.out_ja.parent.mkdir(parents=True, exist_ok=True)
    args.out_ja.write_text(render_page(lessons, "ja"), encoding="utf-8")
    print(f"Generated {args.out_en}, {args.out_ja}, {args.out_caps} ({len(caps)} caps, {len(lessons)} lessons)")


if __name__ == "__main__":
    main()
