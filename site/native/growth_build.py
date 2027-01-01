"""Generate /install/, the articles of ARTICLES and /feed.xml (Atom 1.0), English
and Japanese, into a native site candidate. The release (version, size, SHA-256)
comes from site/amu-release.edn; article prose is taken verbatim from
site/articles/NAME.{en,ja}.md. A new release changes that file and may add an article.

No third-party scripts, analytics, or cookies. Every generated file is recorded
in inputs.json and receipt.json; the existing native sitemap producer is re-run
over the complete final HTML set.
"""
import html
import json
import re
from pathlib import Path
from build_support import ROOT, TAGS, native_run, program_image, sha, write_bytes

# Oldest first. The native blog index already names the first one; the later ones
# are added to the top of every /blog/ page by insert_index_entries.
ARTICLES = [("depth-limit", "blog/depth-limit-that-never-counted/"), ("preview-3", "blog/amu-preview-3/"), ("preview-4", "blog/amu-preview-4/"), ("preview-5", "blog/amu-preview-5/")]
GROWTH_PAGES = [lang + path + "index.html" for path in ("install/", "proofs/", *(p for _, p in ARTICLES)) for lang in ("", "ja/")]
GROWTH_FILES = [*GROWTH_PAGES, "feed.xml"]

GROWTH_HEADERS_BLOCK = "".join(
    f"\n/{url}\n  Cache-Control: public, no-cache\n"
    for page in GROWTH_PAGES for url in (page.removesuffix("index.html"), page)
) + """
/feed.xml
  Cache-Control: public, max-age=300, must-revalidate
  Content-Type: application/atom+xml; charset=utf-8
"""

PAGE_CSS = """
:root,:root[data-theme="light"]{color-scheme:light;font-family:system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;line-height:1.65;--paper:#f6f3ec;--surface:#fffdf7;--ink:#172c29;--muted:#415e57;--action:#00655b;--action-hover:#005047;--on-action:#fffdf7;--focus:#8e381e;--line:#71867e;--rule:color-mix(in srgb,var(--line) 22%,transparent);--radius:.875rem;--bg:var(--paper);--fg:var(--ink);--accent:var(--action);--border:var(--line)}
:root[data-theme="dark"]{color-scheme:dark;--paper:#101918;--surface:#1b2926;--ink:#f0f5ee;--muted:#b4c8bf;--action:#8ee0c5;--action-hover:#a9eedd;--on-action:#0d241d;--focus:#ffac84;--line:#899e94}
@media(prefers-color-scheme:dark){:root:not([data-theme="light"]){color-scheme:dark;--paper:#101918;--surface:#1b2926;--ink:#f0f5ee;--muted:#b4c8bf;--action:#8ee0c5;--action-hover:#a9eedd;--on-action:#0d241d;--focus:#ffac84;--line:#899e94}}
*{box-sizing:border-box}
body{margin:0;background:var(--paper);color:var(--ink)}
a{color:var(--action);text-underline-offset:.18em}
a:hover{color:var(--action-hover)}
a:focus-visible,button:focus-visible,[tabindex]:focus-visible{outline:3px solid var(--focus);outline-offset:3px}
header{display:flex;flex-wrap:wrap;align-items:center;gap:.75rem 1.25rem;max-width:60rem;margin:auto;padding:1rem;border-bottom:1px solid var(--rule)}
header .brand{font-size:1.25rem;font-weight:750;text-decoration:none;color:var(--ink);min-block-size:44px;display:inline-flex;align-items:center}
header nav{margin-left:auto;display:flex;flex-wrap:wrap;gap:.75rem 1rem;align-items:center}
header nav a{min-block-size:44px;display:inline-flex;align-items:center}
header nav a[aria-current=page]{font-weight:700;text-decoration-thickness:.15em}
main{max-width:52rem;margin:0 auto;padding:1.5rem 1rem 3rem}
h1{font-size:clamp(1.7rem,4.5vw,2.4rem);line-height:1.2;letter-spacing:-.02em;margin:.25rem 0 .75rem}
h2{font-size:1.35rem;line-height:1.3;margin:2.25rem 0 .65rem}
h3{font-size:1.1rem;line-height:1.35;margin:1.5rem 0 .5rem}
p,li{overflow-wrap:anywhere}
p{margin:.9rem 0}
.lead{font-size:1.05rem;color:var(--ink)}
.meta{color:var(--muted);font-size:.9rem;margin:.25rem 0 1.25rem}
.note{padding:.85rem 1rem;background:var(--surface);border:1px solid var(--rule);border-left:3px solid var(--action);border-radius:var(--radius);margin:1.25rem 0;font-size:.95rem}
.actions{display:flex;flex-wrap:wrap;gap:.65rem;margin:1.25rem 0}
.btn{display:inline-flex;align-items:center;min-block-size:44px;padding:.55rem 1rem;border-radius:var(--radius);font-weight:600;text-decoration:none;border:1px solid var(--action);background:var(--action);color:var(--on-action)}
.btn:hover{background:var(--action-hover);border-color:var(--action-hover);color:var(--on-action)}
.btn-outline{background:var(--surface);color:var(--action);border-color:var(--line)}
.btn-outline:hover{background:var(--paper);color:var(--action-hover);border-color:var(--action-hover)}
code{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:.88em;background:var(--surface);border-radius:.25rem;padding:.1em .3em}
.code-wrap{position:relative;margin:1rem 0;border:1px solid var(--line);border-radius:var(--radius);background:var(--surface);overflow:hidden}
.code-bar{display:flex;justify-content:flex-end;padding:.35rem .5rem;border-bottom:1px solid var(--rule)}
.copy-btn{font:inherit;font-size:.85rem;min-block-size:44px;padding:.25rem .75rem;border:1px solid var(--line);border-radius:var(--radius);background:var(--paper);color:var(--ink);cursor:pointer}
.copy-btn:hover{border-color:var(--action);color:var(--action-hover)}
pre{margin:0;padding:.85rem 1rem;overflow-x:auto;max-width:100%;line-height:1.5}
pre code{padding:0;background:transparent;white-space:pre;display:block}
.table-scroll{overflow-x:auto;max-width:100%;margin:1.25rem 0;border:1px solid var(--line);border-radius:var(--radius)}
table{width:100%;border-collapse:collapse;font-size:.9rem;min-width:22rem}
th,td{padding:.55rem .7rem;border-bottom:1px solid var(--rule);text-align:left;vertical-align:top}
th{background:var(--surface);font-weight:650}
tr:last-child td{border-bottom:0}
td.num,th.num{text-align:right;white-space:nowrap}
footer{max-width:52rem;margin:0 auto;padding:1.5rem 1rem 2.5rem;border-top:1px solid var(--rule);color:var(--muted);font-size:.9rem}
@media(max-width:600px){pre code.language-text{white-space:pre-wrap;overflow-wrap:anywhere}}
@media(max-width:480px){header{padding:.85rem}main{padding:1.25rem .85rem 2.5rem}th,td{padding:.45rem .55rem}}
@media(prefers-reduced-motion:reduce){*{animation-duration:.01ms!important;animation-iteration-count:1!important;transition-duration:.01ms!important;scroll-behavior:auto!important}}
@media(forced-colors:active){:focus-visible{outline:3px solid Highlight;outline-offset:3px}.btn,.copy-btn,.code-wrap,.table-scroll,.note{border:1px solid ButtonBorder}.btn{background:ButtonFace;color:ButtonText}}
"""

COPY_JS = """(function(){
var ja=document.documentElement.lang==='ja';
document.querySelectorAll('.copy-btn').forEach(function(b){
  var orig=b.textContent;
  b.addEventListener('click',function(){
    var w=b.closest('.code-wrap');
    var c=w?w.querySelector('pre code'):null;
    if(!c||!navigator.clipboard||!navigator.clipboard.writeText)return;
    navigator.clipboard.writeText(c.textContent).then(function(){
      b.textContent=ja?'コピーしました':'Copied';
      setTimeout(function(){b.textContent=orig;},1500);
    },function(){});
  });
});
})();"""


def edn_str(text: str, key: str) -> str:
    m = re.search(rf':{re.escape(key)}\s+"([^"]*)"', text)
    if not m:
        raise ValueError(f"missing EDN string key :{key}")
    return m.group(1)


def edn_int(text: str, key: str) -> int:
    m = re.search(rf':{re.escape(key)}\s+(\d+)', text)
    if not m:
        raise ValueError(f"missing EDN int key :{key}")
    return int(m.group(1))


def load_amu_release() -> dict:
    raw = (ROOT / "site/amu-release.edn").read_text(encoding="utf-8")
    mac_block = raw.split(":darwin-arm64", 1)[1].split(":linux-x86_64", 1)[0]
    lin_block = raw.split(":linux-x86_64", 1)[1]
    hb_block = raw.split(":homebrew", 1)[1].split(":platforms", 1)[0]
    return {
        "tag": edn_str(raw, "tag"),
        "commit": edn_str(raw, "commit"),
        "published_at": edn_str(raw, "published-at"),
        "release_url": edn_str(raw, "release-url"),
        "hb_cmd": edn_str(hb_block, "command"),
        "hb6_note": edn_str(hb_block, "homebrew6-note"),
        "hb_uninstall": edn_str(hb_block, "uninstall"),
        "mac": {
            "url": edn_str(mac_block, "url"),
            "checksums": edn_str(mac_block, "checksums-url"),
            "bytes": edn_int(mac_block, "bytes"),
            "sha256": edn_str(mac_block, "sha256"),
            "dir": edn_str(mac_block, "dir"),
        },
        "lin": {
            "url": edn_str(lin_block, "url"),
            "checksums": edn_str(lin_block, "checksums-url"),
            "bytes": edn_int(lin_block, "bytes"),
            "sha256": edn_str(lin_block, "sha256"),
            "dir": edn_str(lin_block, "dir"),
        },
    }


def load_cli_release() -> dict:
    raw = (ROOT / "lang/docs-release.edn").read_text(encoding="utf-8")
    return {
        "tag": edn_str(raw, "tag"),
        "release_url": edn_str(raw, "release-url"),
        "binary_sha256": edn_str(raw, "binary-sha256"),
    }


def code_block(code: str, lang: str, copy_label: str) -> str:
    return (
        '<div class="code-wrap">'
        f'<div class="code-bar"><button type="button" class="copy-btn">{html.escape(copy_label)}</button></div>'
        f'<pre><code class="language-{html.escape(lang)}">{html.escape(code)}</code></pre>'
        '</div>'
    )


def inline_md(text: str) -> str:
    tokens = []
    def stash(rep: str) -> str:
        idx = len(tokens)
        tokens.append(rep)
        return f"\x00T{idx}\x00"
    text = re.sub(r"`([^`]+)`", lambda m: stash(f"<code>{html.escape(m.group(1))}</code>"), text)
    text = re.sub(r"\[([^\]]+)\]\((https?://[^)]+)\)", lambda m: stash(f'<a href="{html.escape(m.group(2))}" rel="noreferrer">{html.escape(m.group(1))}</a>'), text)
    text = re.sub(r"\[([^\]]+)\]\((/(?!/)[^)]+)\)", lambda m: stash(f'<a href="{html.escape(m.group(2))}">{html.escape(m.group(1))}</a>'), text)
    text = html.escape(text)
    text = re.sub(r"\*\*([^*]+)\*\*", r"<strong>\1</strong>", text)
    for idx, rep in enumerate(tokens):
        text = text.replace(f"\x00T{idx}\x00", rep)
    return text


def render_article_markdown(md_text: str, copy_label: str) -> tuple[dict, str]:
    m = re.match(r"^---\n(.*?)\n---\n(.*)$", md_text, re.S)
    if not m:
        raise ValueError("article missing YAML frontmatter")
    fm = {}
    for line in m.group(1).splitlines():
        if ":" in line:
            k, v = line.split(":", 1)
            fm[k.strip()] = v.strip()
    body = m.group(2).splitlines()
    out = []
    i = 0
    while i < len(body):
        line = body[i]
        if not line.strip():
            i += 1
            continue
        if line.startswith("```"):
            lang = line[3:].strip() or "text"
            i += 1
            buf = []
            while i < len(body) and not body[i].startswith("```"):
                buf.append(body[i])
                i += 1
            i += 1
            out.append(code_block("\n".join(buf), lang, copy_label))
            continue
        if line.startswith("## "):
            out.append(f"<h2>{inline_md(line[3:].strip())}</h2>")
            i += 1
            continue
        if line.startswith("### "):
            out.append(f"<h3>{inline_md(line[4:].strip())}</h3>")
            i += 1
            continue
        if line.startswith("|"):
            rows = []
            while i < len(body) and body[i].startswith("|"):
                rows.append(body[i])
                i += 1
            header_cells = [c.strip() for c in rows[0].strip().strip("|").split("|")]
            aligns = []
            start_data = 1
            if len(rows) > 1 and re.match(r"^\|\s*:?---", rows[1]):
                for c in rows[1].strip().strip("|").split("|"):
                    cs = c.strip()
                    aligns.append("num" if cs.endswith(":") else "")
                start_data = 2
            thead = "".join(
                f'<th class="{aligns[j] if j < len(aligns) else ""}">{inline_md(h)}</th>'
                for j, h in enumerate(header_cells)
            )
            tbody = []
            for r in rows[start_data:]:
                cells = [c.strip() for c in r.strip().strip("|").split("|")]
                tbody.append(
                    "<tr>"
                    + "".join(
                        f'<td class="{aligns[j] if j < len(aligns) else ""}">{inline_md(c)}</td>'
                        for j, c in enumerate(cells)
                    )
                    + "</tr>"
                )
            out.append(
                f'<div class="table-scroll" tabindex="0"><table><thead><tr>{thead}</tr></thead><tbody>{"".join(tbody)}</tbody></table></div>'
            )
            continue
        if line.startswith("- "):
            items = []
            while i < len(body) and body[i].startswith("- "):
                items.append(f"<li>{inline_md(body[i][2:].strip())}</li>")
                i += 1
            out.append(f"<ul>{''.join(items)}</ul>")
            continue
        para = [line.strip()]
        i += 1
        while i < len(body) and body[i].strip() and not body[i].startswith(("```", "## ", "### ", "|", "- ")):
            para.append(body[i].strip())
            i += 1
        out.append(f"<p>{inline_md(' '.join(para))}</p>")
    return fm, "\n".join(out)


def page_shell(lang: str, canonical: str, en_url: str, ja_url: str, title: str, desc: str, body_html: str) -> str:
    ja = lang == "ja"
    play_href = "/ja/play/" if ja else "/play/"
    docs_href = "/ja/docs/amu/" if ja else "/docs/amu/"
    proofs_href = "/ja/proofs/" if ja else "/proofs/"
    install_href = "/ja/install/" if ja else "/install/"
    blog_href = "/ja/blog/" if ja else "/blog/"
    home_href = "/ja/" if ja else "/"
    cur_install = ' aria-current="page"' if canonical in ("/install/", "/ja/install/") else ""
    cur_proofs = ' aria-current="page"' if canonical in ("/proofs/", "/ja/proofs/") else ""
    cur_blog = ' aria-current="page"' if "/blog/" in canonical else ""
    cur_en = ' aria-current="page"' if not ja else ""
    cur_ja = ' aria-current="page"' if ja else ""
    install_label = "導入" if ja else "Install"
    proofs_label = "証明" if ja else "Proofs"
    return (
        f'<!DOCTYPE html>\n<html lang="{lang}"><head>'
        '<meta charset="utf-8">'
        '<meta name="viewport" content="width=device-width, initial-scale=1">'
        '<meta name="color-scheme" content="light dark">'
        f'<title>{html.escape(title)} · Kotoba</title>'
        f'<meta name="description" content="{html.escape(desc)}">'
        f'<link rel="canonical" href="https://kotoba-lang.org{canonical}">'
        f'<link rel="alternate" hreflang="en" href="https://kotoba-lang.org{en_url}">'
        f'<link rel="alternate" hreflang="ja" href="https://kotoba-lang.org{ja_url}">'
        f'<link rel="alternate" hreflang="x-default" href="https://kotoba-lang.org{en_url}">'
        '<link rel="alternate" type="application/atom+xml" title="Kotoba Blog" href="https://kotoba-lang.org/feed.xml">'
        f'<style>{PAGE_CSS}</style></head><body>'
        f'<header><a class="brand" href="{home_href}">Kotoba</a>'
        '<nav aria-label="Primary">'
        f'<a href="{play_href}">Play</a>'
        f'<a href="{install_href}"{cur_install}>{install_label}</a>'
        f'<a href="{docs_href}">Docs</a>'
        f'<a href="{proofs_href}"{cur_proofs}>{proofs_label}</a>'
        f'<a href="{blog_href}"{cur_blog}>Blog</a>'
        '<a href="https://github.com/kotoba-lang/amu" rel="noreferrer">GitHub</a>'
        f'<a lang="en" hreflang="en" href="{en_url}"{cur_en}>EN</a>'
        f'<a lang="ja" hreflang="ja" href="{ja_url}"{cur_ja}>日本語</a>'
        '</nav></header>'
        f'<main id="main">{body_html}</main>'
        f'<footer><a href="{home_href}">Kotoba</a> · '
        '<a href="/feed.xml">Atom feed</a> · '
        '<a href="https://github.com/kotoba-lang/amu" rel="noreferrer">kotoba-lang/amu</a> · '
        '<a href="https://github.com/kotoba-lang/kotoba-lang" rel="noreferrer">kotoba-lang/kotoba-lang</a> · '
        '<a href="/legal/">Operator</a></footer>'
        f'<script>{COPY_JS}</script></body></html>'
    )


# (editor, version tried, where the line belongs in English and Japanese, language of the block, the line)
EDITORS = [
    ("VS Code", "1.151", "In <code>settings.json</code>. The Clojure colours that come with VS Code are enough; you need no extension.",
     "<code>settings.json</code> に書きます。VS Code に付いている Clojure の色分けを使うので、拡張機能は要りません。",
     "json", '"files.associations": { "*.kotoba": "clojure" }'),
    ("Emacs", "30.1", "In <code>init.el</code>. It needs the package <code>clojure-mode</code> (tried with 5.20).",
     "<code>init.el</code> に書きます。<code>clojure-mode</code> が要ります（5.20 で試しました）。",
     "lisp", "(add-to-list 'auto-mode-alist '(\"\\\\.kotoba\\\\'\" . clojure-mode))"),
    ("Vim", "9.1", "In <code>.vimrc</code>, with <code>syntax on</code> and <code>filetype plugin indent on</code>.",
     "<code>.vimrc</code> に書きます。<code>syntax on</code> と <code>filetype plugin indent on</code> も要ります。",
     "vim", "autocmd BufRead,BufNewFile *.kotoba setfiletype clojure"),
    ("Neovim", "0.10.4", "In <code>init.lua</code>.", "<code>init.lua</code> に書きます。",
     "lua", 'vim.filetype.add({ extension = { kotoba = "clojure" } })'),
]


def render_editors(ja: bool, copy_label: str) -> str:
    """Only what was tried with a .kotoba file, and what was not."""
    out = ['<h2 id="editor">エディタの設定</h2><p>Kotoba の書き方は Clojure に似ています。<code>.kotoba</code> のファイルを Clojure として開くと、色分けと字下げが働きます。次の 4 つは、実際に試しました。</p>' if ja else
           '<h2 id="editor">Set up your editor</h2><p>Kotoba is written much like Clojure. If your editor opens <code>.kotoba</code> files as Clojure, you get colours and indenting. We tried these four.</p>']
    for name, version, en_where, ja_where, lang, line in EDITORS:
        out.append(f"<h3>{name} <small>({version})</small></h3><p>{ja_where if ja else en_where}</p>" + code_block(line, lang, copy_label))
    out.append(
        '<h3>JetBrains</h3><p>まだ試していません。Clojure のファイル形式を加えるプラグイン（Cursive など）があれば、Settings → Editor → File Types で <code>*.kotoba</code> を Clojure に加えられるはずです。</p>'
        '<h3>まだできないこと</h3><ul><li>エディタの中での補完と、間違いの表示はありません。端末で <code>amu check ファイル</code> を実行すると、間違いの行と桁が出ます。</li>'
        '<li>Clojure 用の検査ツールは使えません。clj-kondo は、正しい Kotoba のファイルにも間違いを報告しました。<code>.kotoba</code> では切ってください。</li>'
        '<li>Calva と CIDER は試していません。Kotoba には、つなぐ先の Clojure の REPL がありません。</li></ul>'
        if ja else
        '<h3>JetBrains</h3><p>Not tried yet. With a plugin that adds a Clojure file type, such as Cursive, you should be able to add <code>*.kotoba</code> to it under Settings → Editor → File Types.</p>'
        '<h3>What does not work yet</h3><ul><li>There is no completion, and the editor does not mark errors. Run <code>amu check FILE</code> in a terminal: it prints the line and column of an error.</li>'
        '<li>Tools that check Clojure code do not fit. clj-kondo reported errors in a correct Kotoba file, so turn it off for <code>.kotoba</code>.</li>'
        '<li>Calva and CIDER were not tried. Kotoba has no Clojure REPL for them to connect to.</li></ul>')
    return "".join(out)


def render_install_page(lang: str, amu: dict, cli: dict) -> str:
    ja = lang == "ja"
    copy_lbl = "コピー" if ja else "Copy"
    mac = amu["mac"]
    lin = amu["lin"]
    mac_curl = (
        f"curl -fsSLO {mac['url']}\n"
        f"curl -fsSLO {mac['checksums']}\n"
        "grep aarch64-macos SHA256SUMS | shasum -a 256 -c -\n"
        f"tar -xzf {Path(mac['url']).name}\n"
        f"./{mac['dir']}/amu run ./{mac['dir']}/examples/hello.kotoba"
    )
    lin_curl = (
        f"curl -fsSLO {lin['url']}\n"
        f"curl -fsSLO {lin['checksums']}\n"
        "grep x86_64-linux SHA256SUMS | sha256sum -c -\n"
        f"tar -xzf {Path(lin['url']).name}\n"
        f"./{lin['dir']}/amu run ./{lin['dir']}/examples/hello.kotoba"
    )
    first_program = (
        "cat <<'EOF' > hello.kotoba\n"
        "(ns hello (:export [main]))\n\n"
        "(defn main [] :i64\n"
        "  (println \"Hello\")\n"
        "  0)\n"
        "EOF\n"
        "amu check hello.kotoba\n"
        "amu run hello.kotoba"
    )
    if ja:
        title = f"Amu をインストール（{amu['tag']}）"
        desc = f"Apple Silicon macOS および Linux x86_64 向け Amu {amu['tag']} のインストール手順、SHA-256、対処法、アンインストール。"
        body = (
            f'<h1>{html.escape(title)}</h1>'
            f'<p class="lead">Amu は Kotoba のネイティブコンパイラです。プレビュー版 <code>{html.escape(amu["tag"])}</code>（未署名・未公証、SHA-256 チェックサム検証のみ）を入れて、最初のプログラムを動かします。</p>'
            '<div class="actions">'
            '<a class="btn" href="/ja/play/">ブラウザで試す (/ja/play/)</a>'
            '<a class="btn btn-outline" href="https://github.com/kotoba-lang/amu" rel="noreferrer">GitHub で Amu を見る</a>'
            f'<a class="btn btn-outline" href="{html.escape(amu["release_url"])}" rel="noreferrer">Release ページ</a>'
            '</div>'
            '<h2>Apple Silicon macOS（Homebrew 7、1 行）</h2>'
            + code_block(amu["hb_cmd"], "sh", copy_lbl)
            + f'<p class="meta">Homebrew 6 では、先に <code>{html.escape(amu["hb6_note"])}</code> を実行してください。</p>'
            + '<h3>最初のプログラム</h3>'
            + code_block(first_program, "sh", copy_lbl)
            + '<p><code>ok</code>、<code>Hello</code>、<code>0</code> の順に出ます。最後の <code>0</code> は <code>main</code> の値です。</p>'
            + f'<h2>Apple Silicon macOS（curl、約 {mac["bytes"] // 100000 / 10:.1f} MB）</h2>'
            + code_block(mac_curl, "sh", copy_lbl)
            + f'<h2>Linux x86_64（静的 ELF64、約 {lin["bytes"] // 100000 / 10:.1f} MB）</h2>'
            + code_block(lin_curl, "sh", copy_lbl)
            + '<p class="meta"><code>42</code> と表示されます。<code>preview.1</code> で Linux 用に作ったプログラムは、作り直してください。その版は、一部のループで間違った数を返すことがありました（<a href="https://github.com/kotoba-lang/amu/issues/2002" rel="noreferrer">#2002</a>）。</p>'
            + render_editors(ja, copy_lbl)
            + '<h2>SHA-256 チェックサム</h2>'
            + '<div class="table-scroll" tabindex="0"><table><thead><tr><th>プラットフォーム</th><th class="num">バイト数</th><th>SHA-256</th></tr></thead><tbody>'
            + f'<tr><td>Apple Silicon macOS (arm64)</td><td class="num">{mac["bytes"]:,}</td><td><code>{mac["sha256"]}</code></td></tr>'
            + f'<tr><td>Linux x86_64 (static ELF64)</td><td class="num">{lin["bytes"]:,}</td><td><code>{lin["sha256"]}</code></td></tr>'
            + '</tbody></table></div>'
            + '<h2>kotoba CLI と Amu の関係</h2>'
            + f'<p>まず <code>amu</code> を使ってください。以前からある <code>kotoba</code> コマンド（<a href="{html.escape(cli["release_url"])}" rel="noreferrer"><code>{html.escape(cli["tag"])}</code></a>）は、ライブラリの公開と ID の管理に使います。</p>'
            + '<h2>うまくいかないとき</h2>'
            + '<ul>'
            + '<li><strong>macOS Gatekeeper の警告:</strong> ブラウザで tarball を落とすと検疫属性が付きます。上の Homebrew または <code>curl</code> を使ってください。</li>'
            + '<li><strong>Homebrew 6 で tap が拒否される:</strong> <code>brew tap kotoba-lang/kotoba &amp;&amp; brew trust kotoba-lang/kotoba</code> を先に実行します。</li>'
            + '<li><strong>macOS で一部バイナリが見つからない:</strong> <code>amu</code>・<code>amu-full-root.macho</code>・<code>kotoba-packager-root.macho</code> の 3 つを同じディレクトリに置いてください。</li>'
            + '<li><strong>非対応環境:</strong> Intel Mac（x86_64 macOS）、Windows、Linux ARM64 は非対応です（Apple Silicon macOS と x86_64 Linux のみ）。</li>'
            + '</ul>'
            + '<h2>アンインストール</h2>'
            + code_block(f"{amu['hb_uninstall']}\n# または tarball 展開ディレクトリを削除:\nrm -rf {mac['dir']} {lin['dir']}", "sh", copy_lbl)
        )
    else:
        title = f"Install Amu ({amu['tag']})"
        desc = f"Install Amu {amu['tag']} on Apple Silicon macOS or Linux x86_64, with SHA-256 checksums, troubleshooting, and uninstall steps."
        body = (
            f'<h1>{html.escape(title)}</h1>'
            f'<p class="lead">Amu is the native compiler for Kotoba. Install preview <code>{html.escape(amu["tag"])}</code> (SHA-256 checksums only, unsigned, not notarized) and run a first program.</p>'
            '<div class="actions">'
            '<a class="btn" href="/play/">Try in browser (/play/)</a>'
            '<a class="btn btn-outline" href="https://github.com/kotoba-lang/amu" rel="noreferrer">View Amu on GitHub</a>'
            f'<a class="btn btn-outline" href="{html.escape(amu["release_url"])}" rel="noreferrer">Release notes</a>'
            '</div>'
            '<h2>Apple Silicon macOS (Homebrew 7, one line)</h2>'
            + code_block(amu["hb_cmd"], "sh", copy_lbl)
            + f'<p class="meta">On Homebrew 6, run <code>{html.escape(amu["hb6_note"])}</code> first.</p>'
            + '<h3>A first program</h3>'
            + code_block(first_program, "sh", copy_lbl)
            + '<p>It prints <code>ok</code>, <code>Hello</code> and <code>0</code>. The last <code>0</code> is the value of <code>main</code>.</p>'
            + f'<h2>Apple Silicon macOS (curl, ~{mac["bytes"] // 100000 / 10:.1f} MB)</h2>'
            + code_block(mac_curl, "sh", copy_lbl)
            + f'<h2>Linux x86_64 (static ELF64, ~{lin["bytes"] // 100000 / 10:.1f} MB)</h2>'
            + code_block(lin_curl, "sh", copy_lbl)
            + '<p class="meta">It prints <code>42</code>. If you built programs for Linux with <code>preview.1</code>, build them again: that version could give a wrong number in some loops (<a href="https://github.com/kotoba-lang/amu/issues/2002" rel="noreferrer">#2002</a>).</p>'
            + render_editors(ja, copy_lbl)
            + '<h2>SHA-256 checksums</h2>'
            + '<div class="table-scroll" tabindex="0"><table><thead><tr><th>Platform</th><th class="num">Bytes</th><th>SHA-256</th></tr></thead><tbody>'
            + f'<tr><td>Apple Silicon macOS (arm64)</td><td class="num">{mac["bytes"]:,}</td><td><code>{mac["sha256"]}</code></td></tr>'
            + f'<tr><td>Linux x86_64 (static ELF64)</td><td class="num">{lin["bytes"]:,}</td><td><code>{lin["sha256"]}</code></td></tr>'
            + '</tbody></table></div>'
            + '<h2>How <code>kotoba</code> CLI and Amu relate</h2>'
            + f'<p>Start with <code>amu</code>. The older <code>kotoba</code> command (<a href="{html.escape(cli["release_url"])}" rel="noreferrer"><code>{html.escape(cli["tag"])}</code></a>) is for publishing libraries and for identity.</p>'
            + '<h2>Troubleshooting</h2>'
            + '<ul>'
            + '<li><strong>macOS Gatekeeper warning:</strong> Downloading the tarball in a browser attaches quarantine attributes. Use Homebrew or <code>curl</code> above.</li>'
            + '<li><strong>Homebrew 6 refuses the tap:</strong> Run <code>brew tap kotoba-lang/kotoba &amp;&amp; brew trust kotoba-lang/kotoba</code> first.</li>'
            + '<li><strong>Missing companion binaries on macOS:</strong> Keep <code>amu</code>, <code>amu-full-root.macho</code>, and <code>kotoba-packager-root.macho</code> in the same directory.</li>'
            + '<li><strong>Unsupported platforms:</strong> Intel Macs (x86_64 macOS), Windows, and Linux ARM64 are not supported (Apple Silicon macOS and x86_64 Linux only; there is no replacement for Intel Macs).</li>'
            + '</ul>'
            + '<h2>Uninstall</h2>'
            + code_block(f"{amu['hb_uninstall']}\n# Or remove the unpacked tarball directory:\nrm -rf {mac['dir']} {lin['dir']}", "sh", copy_lbl)
        )
    return page_shell(lang, "/ja/install/" if ja else "/install/", "/install/", "/ja/install/", title, desc, body)


def render_proofs_page(lang: str) -> str:
    ja = lang == "ja"
    md_path = ROOT / f"site/proofs/proofs.{lang}.md"
    source = md_path.read_text(encoding="utf-8")
    if re.search(r"<[A-Z][A-Z-]+>", source):
        raise ValueError(f"{md_path.name} still has a gap to fill")
    fm, body_html = render_article_markdown(source, "コピー" if ja else "Copy")
    en_url, ja_url = "/proofs/", "/ja/proofs/"
    canonical = ja_url if ja else en_url
    if fm["slug"] != canonical:
        raise ValueError(f"{md_path.name} has another slug than {canonical}")
    page_html = (
        f'<p class="meta">{html.escape(fm["date"])} · <a href="{ja_url if not ja else en_url}">{"日本語" if not ja else "English"}</a> · <a href="https://github.com/kotoba-lang/amu/tree/c65bee190e4af372a732443feb8e90b217c4962c/proofs" rel="noreferrer">kotoba-lang/amu/proofs</a></p>'
        f'<h1>{html.escape(fm["title"])}</h1>'
        f'<p class="lead">{html.escape(fm["description"])}</p>'
        + body_html
    )
    return page_shell(lang, canonical, en_url, ja_url, fm["title"], fm["description"], page_html)


def render_blog_post(lang: str, name: str, path: str) -> tuple[dict, str]:
    ja = lang == "ja"
    md_path = ROOT / f"site/articles/{name}.{lang}.md"
    source = md_path.read_text(encoding="utf-8")
    if re.search(r"<[A-Z][A-Z-]+>", source):
        raise ValueError(f"{md_path.name} still has a gap to fill")
    fm, body_html = render_article_markdown(source, "コピー" if ja else "Copy")
    article_html = (
        f'<p class="meta">{html.escape(fm["date"])} · <a href="{"/ja/blog/" if ja else "/blog/"}">{"ブログ一覧" if ja else "Blog index"}</a> · <a href="/feed.xml">Atom feed</a></p>'
        f'<h1>{html.escape(fm["title"])}</h1>'
        f'<p class="lead">{html.escape(fm["description"])}</p>'
        + body_html
    )
    en_url, ja_url = "/" + path, "/ja/" + path
    if fm["slug"] != (ja_url if ja else en_url):
        raise ValueError(f"{md_path.name} has another slug than ARTICLES")
    return fm, page_shell(lang, ja_url if ja else en_url, en_url, ja_url, fm["title"], fm["description"], article_html)


def insert_index_entries(page_html: str, tag: str, posts: dict) -> str:
    """Put the articles after the first one, newest first, above the native entries."""
    marker = '<main id="main"><div class="kot-container">'
    if page_html.count(marker) != 1:
        raise ValueError("blog index has no single place for new articles")
    lang = "ja" if tag == "ja" else "en"
    island = "" if tag in ("en", "ja") else ' lang="en" dir="ltr"'
    entries = "".join(
        f'<section class="kot-section"{island}><p class="kot-caption kot-muted">{html.escape(fm["date"])} · <a class="kot-link" href="/feed.xml">Atom feed</a></p>'
        f'<h2><a class="kot-link" href="{html.escape(fm["slug"])}">{html.escape(fm["title"])}</a></h2><p>{html.escape(fm["description"])}</p></section>'
        for fm in (posts[name, lang] for name, _ in reversed(ARTICLES[1:]))
    )
    return page_html.replace(marker, marker + entries)


def build_atom_feed(en_fms: list[dict]) -> str:
    entries = [
        *(
            {
                "id": "https://kotoba-lang.org" + fm["slug"],
                "title": fm["title"],
                "updated": f"{fm['date']}T00:00:00+09:00",
                "summary": fm["description"],
            }
            for fm in reversed(en_fms)
        ),
        {
            "id": "https://kotoba-lang.org/blog/embench-c-parity-20261015/",
            "title": "Embench C parity observation (2026-10-15 research snapshot)",
            "updated": "2026-10-15T00:00:00+09:00",
            "summary": "Exploratory Apple M4 Embench measurement of 19 translated Kotoba ports with audited substitutions and one sample per workload.",
        },
        {
            "id": "https://kotoba-lang.org/blog/kotoba-murakumo-how-to-use-20261015/",
            "title": "kotoba and murakumo on one bench: how to use each",
            "updated": "2026-10-15T00:00:00+09:00",
            "summary": "Quick-use guide to the kotoba CLI, murakumo nodes, kotobase, and AWAI DNA.",
        },
        {
            "id": "https://kotoba-lang.org/blog/embench-progress-20261012/",
            "title": "Embench progress report (2026-10-12)",
            "updated": "2026-10-12T00:00:00+09:00",
            "summary": "Dated progress snapshot across Embench workloads.",
        },
        {
            "id": "https://kotoba-lang.org/blog/infra-cost-measured-path/",
            "title": "Can Kotoba cut infra cost? One measured path, no invented savings",
            "updated": "2026-09-10T00:00:00+09:00",
            "summary": "Build wait, CPU wall time, artifact bytes, and JVM-free emit measured paths.",
        },
        {
            "id": "https://kotoba-lang.org/blog/csf2-attack-graphs/",
            "title": "Can Kotoba support a NIST CSF 2.0 program?",
            "updated": "2026-09-09T00:00:00+09:00",
            "summary": "An evidence-led guide to capability boundaries, attack paths, and operating controls.",
        },
    ]
    xml_entries = []
    for e in entries:
        xml_entries.append(
            "  <entry>\n"
            f"    <id>{html.escape(e['id'])}</id>\n"
            f"    <title>{html.escape(e['title'])}</title>\n"
            f"    <link href=\"{html.escape(e['id'])}\"/>\n"
            f"    <updated>{html.escape(e['updated'])}</updated>\n"
            f"    <summary>{html.escape(e['summary'])}</summary>\n"
            "  </entry>"
        )
    return (
        '<?xml version="1.0" encoding="utf-8"?>\n'
        '<feed xmlns="http://www.w3.org/2005/Atom">\n'
        '  <id>https://kotoba-lang.org/feed.xml</id>\n'
        '  <title>Kotoba Blog</title>\n'
        '  <link href="https://kotoba-lang.org/blog/"/>\n'
        '  <link rel="self" href="https://kotoba-lang.org/feed.xml"/>\n'
        f'  <updated>{html.escape(entries[0]["updated"])}</updated>\n'
        + "\n".join(xml_entries)
        + "\n</feed>\n"
    )


def insert_headers_before_catchall(headers_text: str) -> str:
    if "/llms.txt\n  Content-Type:" not in headers_text:
        headers_text = headers_text.replace(
            "/llms.txt\n  Cache-Control:",
            "/llms.txt\n  Content-Type: text/plain; charset=utf-8\n  Cache-Control:",
            1,
        )
    if "/llms-full.txt\n  Content-Type:" not in headers_text:
        headers_text = headers_text.replace(
            "/llms-full.txt\n  Cache-Control:",
            "/llms-full.txt\n  Content-Type: text/plain; charset=utf-8\n  Cache-Control:",
            1,
        )
    if "/feed.xml" in headers_text:
        return headers_text
    marker = "\n/*\n"
    idx = headers_text.rfind(marker)
    if idx < 0:
        raise ValueError("missing catch-all /* rule in _headers")
    return headers_text[:idx] + "\n" + GROWTH_HEADERS_BLOCK.strip("\n") + "\n" + headers_text[idx:]


def extend(build):
    build = Path(build).resolve(strict=True)
    receipt = json.loads((build / "receipt.json").read_text())
    candidate = build / "candidate"
    actual = {str(p.relative_to(candidate)): sha(p) for p in candidate.rglob("*") if p.is_file()}
    if receipt["files"] != actual or receipt.get("cljkInvoked") is not False:
        raise ValueError("expected an intact native site candidate before growth extension")
    inputs = json.loads((build / "inputs.json").read_text())
    if sha(build / "inputs.json") != receipt["inputsSha256"] or any(sha(p) != pin for p, pin in inputs.items()):
        raise ValueError("input drift before growth extension")

    amu = load_amu_release()
    cli = load_cli_release()
    write_bytes(candidate / "install/index.html", render_install_page("en", amu, cli).encode("utf-8"))
    write_bytes(candidate / "ja/install/index.html", render_install_page("ja", amu, cli).encode("utf-8"))
    write_bytes(candidate / "proofs/index.html", render_proofs_page("en").encode("utf-8"))
    write_bytes(candidate / "ja/proofs/index.html", render_proofs_page("ja").encode("utf-8"))

    posts = {}
    for name, path in ARTICLES:
        for lang, folder in (("en", ""), ("ja", "ja/")):
            posts[name, lang], page = render_blog_post(lang, name, path)
            write_bytes(candidate / folder / path / "index.html", page.encode("utf-8"))
    for tag in TAGS:
        index = candidate / ("" if tag == "en" else tag) / "blog/index.html"
        write_bytes(build / "growth-base-pages" / index.relative_to(candidate), index.read_bytes())
        write_bytes(index, insert_index_entries(index.read_text(encoding="utf-8"), tag, posts).encode("utf-8"))
    write_bytes(candidate / "feed.xml", build_atom_feed([posts[name, "en"] for name, _ in ARTICLES]).encode("utf-8"))

    headers_path = candidate / "_headers"
    write_bytes(headers_path, insert_headers_before_catchall(headers_path.read_text(encoding="utf-8")).encode("utf-8"))

    sitemap_folder = build / "growth-sitemap"
    sitemap_folder.mkdir()
    all_html = sorted(candidate.rglob("*.html"))
    for p in all_html:
        write_bytes(sitemap_folder / "pages" / p.relative_to(candidate), p.read_bytes())
    (sitemap_folder / "manifest.edn").write_text(
        "[" + " ".join(json.dumps("/pages/" + str(p.relative_to(candidate))) for p in all_html) + "]"
    )
    write_bytes(candidate / "sitemap.xml", native_run(program_image(build / "sitemap"), sitemap_folder))

    for p in (
        ROOT / "site/amu-release.edn",
        ROOT / "site/proofs/proofs.en.md",
        ROOT / "site/proofs/proofs.ja.md",
        *(ROOT / f"site/articles/{name}.{lang}.md" for name, _ in ARTICLES for lang in ("en", "ja")),
        ROOT / "site/native/growth_build.py",
    ):
        rp = p.resolve(strict=True)
        inputs[str(rp)] = sha(rp)
    (build / "inputs.json").write_text(json.dumps(inputs, indent=2) + "\n")

    final = {str(p.relative_to(candidate)): sha(p) for p in sorted(candidate.rglob("*")) if p.is_file()}
    receipt.update(
        files=final,
        htmlPages=len(all_html),
        growthFiles=GROWTH_FILES,
        growthPages=GROWTH_PAGES,
        inputsSha256=sha(build / "inputs.json"),
    )
    (build / "receipt.json").write_text(json.dumps(receipt, indent=2) + "\n")
    print("BUILT_GROWTH", len(GROWTH_FILES), "files;", len(final), "total files", flush=True)
