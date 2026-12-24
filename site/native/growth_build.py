"""Generate /install/, /ja/install/, /blog/depth-limit-that-never-counted/,
/ja/blog/depth-limit-that-never-counted/, and /feed.xml (Atom 1.0) into a native
site candidate, reading Amu release metadata from site/amu-release.edn and
article prose verbatim from site/articles/depth-limit.{en,ja}.md.

No third-party scripts, analytics, or cookies. Every generated file is recorded
in inputs.json and receipt.json; the existing native sitemap producer is re-run
over the complete final HTML set.
"""
import html
import json
import re
from pathlib import Path
from build_support import ROOT, native_run, program_image, sha, write_bytes

GROWTH_FILES = [
    "install/index.html",
    "ja/install/index.html",
    "blog/depth-limit-that-never-counted/index.html",
    "ja/blog/depth-limit-that-never-counted/index.html",
    "feed.xml",
]
GROWTH_PAGES = [
    "install/index.html",
    "ja/install/index.html",
    "blog/depth-limit-that-never-counted/index.html",
    "ja/blog/depth-limit-that-never-counted/index.html",
]

GROWTH_HEADERS_BLOCK = """
/install/
  Cache-Control: public, no-cache

/install/index.html
  Cache-Control: public, no-cache

/ja/install/
  Cache-Control: public, no-cache

/ja/install/index.html
  Cache-Control: public, no-cache

/blog/depth-limit-that-never-counted/
  Cache-Control: public, no-cache

/blog/depth-limit-that-never-counted/index.html
  Cache-Control: public, no-cache

/ja/blog/depth-limit-that-never-counted/
  Cache-Control: public, no-cache

/ja/blog/depth-limit-that-never-counted/index.html
  Cache-Control: public, no-cache

/feed.xml
  Cache-Control: public, max-age=300, must-revalidate
  Content-Type: application/atom+xml; charset=utf-8
"""

PAGE_CSS = """
:root{color-scheme:light dark;font-family:system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;line-height:1.65;--bg:light-dark(#ffffff,#111418);--fg:light-dark(#14171a,#e8edf2);--muted:light-dark(#4a5562,#a5b1be);--accent:light-dark(#003aa6,#8db8ff);--surface:light-dark(#f4f6fa,#1c2128);--border:light-dark(#cbd2df,#3c4654)}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--fg)}
a{color:var(--accent);text-underline-offset:.18em}
a:focus-visible,button:focus-visible{outline:3px solid var(--accent);outline-offset:3px}
header{display:flex;flex-wrap:wrap;align-items:center;gap:.75rem 1.25rem;max-width:60rem;margin:auto;padding:1rem;border-bottom:1px solid var(--border)}
header .brand{font-size:1.25rem;font-weight:750;text-decoration:none;color:var(--fg)}
header nav{margin-left:auto;display:flex;flex-wrap:wrap;gap:.75rem 1rem;align-items:center}
header nav a[aria-current=page]{font-weight:700;text-decoration-thickness:.15em}
main{max-width:52rem;margin:0 auto;padding:1.5rem 1rem 3rem}
h1{font-size:clamp(1.7rem,4.5vw,2.4rem);line-height:1.2;letter-spacing:-.02em;margin:.25rem 0 .75rem}
h2{font-size:1.35rem;line-height:1.3;margin:2.25rem 0 .65rem}
h3{font-size:1.1rem;line-height:1.35;margin:1.5rem 0 .5rem}
p,li{overflow-wrap:anywhere}
p{margin:.9rem 0}
.lead{font-size:1.05rem;color:var(--fg)}
.meta{color:var(--muted);font-size:.9rem;margin:.25rem 0 1.25rem}
.note{padding:.85rem 1rem;background:var(--surface);border-left:3px solid var(--accent);border-radius:.25rem;margin:1.25rem 0;font-size:.95rem}
.actions{display:flex;flex-wrap:wrap;gap:.65rem;margin:1.25rem 0}
.btn{display:inline-flex;align-items:center;padding:.55rem 1rem;border-radius:.4rem;font-weight:600;text-decoration:none;border:1px solid var(--accent);background:var(--accent);color:light-dark(#fff,#0d1117)}
.btn-outline{background:transparent;color:var(--accent)}
code{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:.88em;background:var(--surface);border-radius:.25rem;padding:.1em .3em}
.code-wrap{position:relative;margin:1rem 0;border:1px solid var(--border);border-radius:.45rem;background:var(--surface);overflow:hidden}
.code-bar{display:flex;justify-content:flex-end;padding:.35rem .5rem;border-bottom:1px solid var(--border)}
.copy-btn{font:inherit;font-size:.8rem;padding:.2rem .6rem;border:1px solid var(--border);border-radius:.3rem;background:var(--bg);color:var(--fg);cursor:pointer}
.copy-btn:hover{border-color:var(--accent)}
pre{margin:0;padding:.85rem 1rem;overflow-x:auto;max-width:100%;line-height:1.5}
pre code{padding:0;background:transparent;white-space:pre;display:block}
.table-scroll{overflow-x:auto;max-width:100%;margin:1.25rem 0;border:1px solid var(--border);border-radius:.4rem}
table{width:100%;border-collapse:collapse;font-size:.9rem;min-width:22rem}
th,td{padding:.55rem .7rem;border-bottom:1px solid var(--border);text-align:left;vertical-align:top}
th{background:var(--surface);font-weight:650}
tr:last-child td{border-bottom:0}
td.num,th.num{text-align:right;white-space:nowrap}
footer{max-width:52rem;margin:0 auto;padding:1.5rem 1rem 2.5rem;border-top:1px solid var(--border);color:var(--muted);font-size:.9rem}
@media(max-width:480px){header{padding:.85rem}main{padding:1.25rem .85rem 2.5rem}th,td{padding:.45rem .55rem}}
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
    install_href = "/ja/install/" if ja else "/install/"
    blog_href = "/ja/blog/" if ja else "/blog/"
    home_href = "/ja/" if ja else "/"
    cur_install = ' aria-current="page"' if canonical in ("/install/", "/ja/install/") else ""
    cur_blog = ' aria-current="page"' if "/blog/" in canonical else ""
    cur_en = ' aria-current="page"' if not ja else ""
    cur_ja = ' aria-current="page"' if ja else ""
    install_label = "導入" if ja else "Install"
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
        f"cd {lin['dir']}\n"
        'KEXE_ALLOW=35,37,38,39 KEXE_CAP_RESOURCES_35="$PWD" KEXE_STACK_BYTES=8388608 ./amu compile "$PWD/examples/hello.kotoba" --output "$PWD/hello" --format static\n'
        "chmod +x ./hello && KEXE_ALLOW=- KEXE_FUEL=1000000 KEXE_STRUCTURED_REPORT=1 ./hello"
    )
    verify_42 = (
        "cat <<'EOF' > /tmp/hello.kotoba\n"
        "(ns examples.w1-pure)\n"
        "(defn main [] 42)\n"
        "EOF\n"
        "amu check /tmp/hello.kotoba\n"
        "amu run /tmp/hello.kotoba"
    )
    if ja:
        title = f"Amu をインストール（{amu['tag']}）"
        desc = f"Apple Silicon macOS および Linux x86_64 向け Amu {amu['tag']} のインストール手順、SHA-256、対処法、アンインストール。"
        body = (
            f'<h1>{html.escape(title)}</h1>'
            f'<p class="lead">Amu は Kotoba のネイティブコンパイラです。プレビュー版 <code>{html.escape(amu["tag"])}</code>（未署名・未公証、SHA-256 チェックサム検証のみ）を入れ、<code>42</code> を返すまで確認できます。</p>'
            '<div class="actions">'
            '<a class="btn" href="/ja/play/">ブラウザで試す (/ja/play/)</a>'
            '<a class="btn btn-outline" href="https://github.com/kotoba-lang/amu" rel="noreferrer">GitHub で Amu を見る</a>'
            f'<a class="btn btn-outline" href="{html.escape(amu["release_url"])}" rel="noreferrer">Release ページ</a>'
            '</div>'
            '<h2>Apple Silicon macOS（Homebrew 7、1 行）</h2>'
            + code_block(amu["hb_cmd"], "sh", copy_lbl)
            + f'<p class="meta">Homebrew 6 では、先に <code>{html.escape(amu["hb6_note"])}</code> を実行してください。</p>'
            + '<h3>動作確認（ok と 42 が出ます）</h3>'
            + code_block(verify_42, "sh", copy_lbl)
            + f'<h2>Apple Silicon macOS（curl、約 {mac["bytes"] // 100000 / 10:.1f} MB）</h2>'
            + code_block(mac_curl, "sh", copy_lbl)
            + f'<h2>Linux x86_64（静的 ELF64、約 {lin["bytes"] // 100000 / 10:.1f} MB）</h2>'
            + code_block(lin_curl, "sh", copy_lbl)
            + '<p class="meta">期待する出力: <code>{:status :ok :result 42 :fuel {:initial 1000000 :remaining 1000000}}</code>（終了コード 0）。環境変数なしの <code>preview.2</code> を準備中です。</p>'
            + '<h2>SHA-256 チェックサム</h2>'
            + '<div class="table-scroll" tabindex="0"><table><thead><tr><th>プラットフォーム</th><th class="num">バイト数</th><th>SHA-256</th></tr></thead><tbody>'
            + f'<tr><td>Apple Silicon macOS (arm64)</td><td class="num">{mac["bytes"]:,}</td><td><code>{mac["sha256"]}</code></td></tr>'
            + f'<tr><td>Linux x86_64 (static ELF64)</td><td class="num">{lin["bytes"]:,}</td><td><code>{lin["sha256"]}</code></td></tr>'
            + '</tbody></table></div>'
            + '<h2>kotoba CLI と Amu の関係</h2>'
            + f'<p><code>kotoba</code> CLI（現行リリース binding: <a href="{html.escape(cli["release_url"])}" rel="noreferrer"><code>{html.escape(cli["tag"])}</code></a>）は、Passkey ID 管理やライブラリ公開・Wasm 出力などの周辺コマンドを含む総合 CLI です。一方 <code>amu</code>（<code>{html.escape(amu["tag"])}</code>）は Kotoba のネイティブコンパイラ本体で、チェック・最適化・ネイティブ実行ファイル生成を単体で担当します。まず言語とコンパイル速度を試す場合は <code>amu</code> が最小です。</p>'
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
            f'<p class="lead">Amu is the native compiler for Kotoba. Install preview <code>{html.escape(amu["tag"])}</code> (SHA-256 checksums only, unsigned, not notarized) and verify it prints <code>42</code>.</p>'
            '<div class="actions">'
            '<a class="btn" href="/play/">Try in browser (/play/)</a>'
            '<a class="btn btn-outline" href="https://github.com/kotoba-lang/amu" rel="noreferrer">View Amu on GitHub</a>'
            f'<a class="btn btn-outline" href="{html.escape(amu["release_url"])}" rel="noreferrer">Release notes</a>'
            '</div>'
            '<h2>Apple Silicon macOS (Homebrew 7, one line)</h2>'
            + code_block(amu["hb_cmd"], "sh", copy_lbl)
            + f'<p class="meta">On Homebrew 6, run <code>{html.escape(amu["hb6_note"])}</code> first.</p>'
            + '<h3>Verify (prints ok and 42)</h3>'
            + code_block(verify_42, "sh", copy_lbl)
            + f'<h2>Apple Silicon macOS (curl, ~{mac["bytes"] // 100000 / 10:.1f} MB)</h2>'
            + code_block(mac_curl, "sh", copy_lbl)
            + f'<h2>Linux x86_64 (static ELF64, ~{lin["bytes"] // 100000 / 10:.1f} MB)</h2>'
            + code_block(lin_curl, "sh", copy_lbl)
            + '<p class="meta">Expected output: <code>{:status :ok :result 42 :fuel {:initial 1000000 :remaining 1000000}}</code> (exit 0). A preview without environment variables is planned for preview.2.</p>'
            + '<h2>SHA-256 checksums</h2>'
            + '<div class="table-scroll" tabindex="0"><table><thead><tr><th>Platform</th><th class="num">Bytes</th><th>SHA-256</th></tr></thead><tbody>'
            + f'<tr><td>Apple Silicon macOS (arm64)</td><td class="num">{mac["bytes"]:,}</td><td><code>{mac["sha256"]}</code></td></tr>'
            + f'<tr><td>Linux x86_64 (static ELF64)</td><td class="num">{lin["bytes"]:,}</td><td><code>{lin["sha256"]}</code></td></tr>'
            + '</tbody></table></div>'
            + '<h2>How <code>kotoba</code> CLI and Amu relate</h2>'
            + f'<p>The <code>kotoba</code> CLI (current release binding: <a href="{html.escape(cli["release_url"])}" rel="noreferrer"><code>{html.escape(cli["tag"])}</code></a>) bundles Passkey identity, library publishing, and Wasm workflows. <code>amu</code> (<code>{html.escape(amu["tag"])}</code>) is the standalone native compiler core responsible for type/effect checking, optimization, and emitting native executables. Start with <code>amu</code> if you want to try the language and compiler directly.</p>'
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


def render_blog_post(lang: str, md_path: Path) -> tuple[dict, str]:
    ja = lang == "ja"
    fm, body_html = render_article_markdown(md_path.read_text(encoding="utf-8"), "コピー" if ja else "Copy")
    article_html = (
        f'<p class="meta">{html.escape(fm["date"])} · <a href="{"/ja/blog/" if ja else "/blog/"}">{"ブログ一覧" if ja else "Blog index"}</a> · <a href="/feed.xml">Atom feed</a></p>'
        f'<h1>{html.escape(fm["title"])}</h1>'
        f'<p class="lead">{html.escape(fm["description"])}</p>'
        + body_html
    )
    en_url = "/blog/depth-limit-that-never-counted/"
    ja_url = "/ja/blog/depth-limit-that-never-counted/"
    return fm, page_shell(lang, ja_url if ja else en_url, en_url, ja_url, fm["title"], fm["description"], article_html)


def build_atom_feed(en_fm: dict) -> str:
    entries = [
        {
            "id": "https://kotoba-lang.org/blog/depth-limit-that-never-counted/",
            "title": en_fm["title"],
            "updated": f"{en_fm['date']}T00:00:00+09:00",
            "summary": en_fm["description"],
        },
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

    en_md = ROOT / "site/articles/depth-limit.en.md"
    ja_md = ROOT / "site/articles/depth-limit.ja.md"
    en_fm, en_html = render_blog_post("en", en_md)
    _, ja_html = render_blog_post("ja", ja_md)
    write_bytes(candidate / "blog/depth-limit-that-never-counted/index.html", en_html.encode("utf-8"))
    write_bytes(candidate / "ja/blog/depth-limit-that-never-counted/index.html", ja_html.encode("utf-8"))
    write_bytes(candidate / "feed.xml", build_atom_feed(en_fm).encode("utf-8"))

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
        ROOT / "site/articles/depth-limit.en.md",
        ROOT / "site/articles/depth-limit.ja.md",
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
