# Kotoba / Awai evidence guide — native release handoff

As of 2026-12-02. Source proposal; route integration, qualified build, and live
guide publication remain UNIMPLEMENTED / NOT-RUN. No new release gate is added.

## Authored source and review state

Use `kotoba-awai-evidence-guide.ja.md` and its
`kotoba-awai-evidence-sources.json`. PR902 merged at
0f172da1978d6941eea345151bf12310e6d4300c with54 fixed public sources
(6 model inputs+48 editorial). This is assistant-edited content, not
OpenRouter free-model output. Keep implementation, recorded measurement,
design direction and unverified acceptance distinct; retain conditional
speed/privacy/economics, actual Amu commands and source digests.
No bulk model articles or upstream-learning/search guarantees.

## Newly available existing native path

Current main b2f954e6a32b2f78eaa45fa5ac823cbd2d1afabb adds the disk-format
research route (PR909, extended through912). Read these actual sources:
- `site/native/research_build.py`: stages the existing native `article_page`
  and `docs_page integrate`, then re-runs native sitemap; Python never renders.
- `site/native/article_page.kotoba`: admits the explicit `research` route,
  reads `site/disk-format-research-article.edn`, and permits en/ja.
- `site/native/verify_site.py`: checks exact research route set, language,
  canonical/alternate/switcher links and same-origin navigation.
- `site/native/check_release_failures.py`: real refusal for research/fr.
- `site/native/page_metadata.kotoba`, `header_selector.kotoba` and
  `locale_links.kotoba`: route-specific metadata/navigation.
- `site/native/build_support.py` and `build-components.json`: producer
  closure, staged data and input/hash binding.

This is a concrete reuse point, not a generic docs/site Markdown publication
feature. The new route still hardcodes its own EDN, languages and output paths.
It does not register this guide. Current research HTTP readback is a different
article and cannot satisfy this guide's publication acceptance.

## Proposed integration patch — not implemented here

1. Select and review a guide route and language policy. The authored guide is
   Japanese; do not invent an English alternate with no matching body. Existing
   bilingual rendering requires reviewed en/ja data; Japanese-only delivery
   needs an explicit native metadata/navigation policy and refusal controls.
   No active guide canonical URL is asserted by this document.
2. Reuse the existing native article body/metadata or native Markdown machinery,
   preserving exact command bytes,54 fixed citation links and provenance. The
   course renderer currently admits course routes only. Do not use a Python,
   Node or browser Markdown renderer to bypass native generation.
3. Bind guide body/data and manifest in the existing producer closure/input
   locks. Extend the staged route job and sitemap through native programs,
   retaining existing research pages/receipts and avoiding output-directory
   replacement. Extend exact route sets/metadata/navigation observers, rather
   than loosening their equality checks or trusting an empty result.
4. With the existing qualified macOS ARM64 native toolchain, compile and execute
   the changed producer. Run the whole native site build, current observers,
   locale/catalog checks and actual refusals (unsupported language/route,
   changed source/digest, bad links and partial stdout). Preserve all existing
   checks; missing inputs/compiler/verdicts remain blocked.
5. Follow `site/native/BUILD.md` and `AGENTS.md`. Publish only a qualified
   candidate through the existing `publish_site.py` procedure, from current
   main, retaining previous production version and rollback record. Linux
   observation is separate and its publication refusal remains.
6. Read active canonical HTTP body/bytes, source citations, language navigation,
   code blocks and desktop/mobile light/dark behavior. Save candidate receipt,
   source/main SHA, input locks, upload/active version and readback separately.

## Current observations and remaining evidence

The current executor lacks native compiler/packager/release authority bindings
needed for the above build/publish path. It has not generated a guide candidate,
uploaded assets or changed production routes/gates/workflows. Source merge does
not count as publication. Blog/index absence is not an exhaustive site census;
a separate research-page200 is not this guide's receipt. The old GitHub Pages
URL's404 observations remain dated and do not establish Pages administrative
state.

Content review must check real commands and the claims' cited source bodies,
not just reference format. VKE profile deployment/inference/scheduler receipts
are a separate JUN-1076 acceptance and cannot be substituted with this source
handoff or an existing Orca connection record.
