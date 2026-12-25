# Native static site build

`build_site.py` generates the current 291-file site (201 HTML files, including
2 authored static anatomy pages) on macOS ARM64. All authority parsing,
localization, CSS/script extraction, JSON rendering and HTML composition run
in compiled Kotoba programs. Python stages bytes, computes digests and observes
native process exit codes. It does not interpret CLJK or render the site.

The supported toolchain is the official Amu root artifacts from immutable
commit `757fd5eca0a66ac0167636e8ce84c76fa0fa0797`:

- `amu-full-root.macho`: SHA-256 `2b4ac12a77f156ccc2790eb0cf5453e57b9cac8669a2dce9779095579f7994a2`
- `kotoba-packager-root.macho`: SHA-256 `e95284408f091c8979ef74ece57116a4df2250e61e42074da5dc95ca30264142`

Supply existing verified tools, the canonical shared `kotoba/lib` sources and
the pinned grammar checkout. `build-library-pins.json`, the existing grammar/
DDS dependency descriptors, native source locks and source-level authority
pins reject drift. This is a bounded implementation of the current site,
not a general CLJK interpreter or qualification of other Amu targets.

```sh
python3 site/native/build_site.py \
  --compiler /absolute/path/amu-full-root.macho \
  --packager /absolute/path/kotoba-packager-root.macho \
  --libraries /absolute/path/kotoba/lib \
  --grammar /absolute/path/grammar \
  --output /absolute/path/new-build-directory --jobs 3
python3 site/native/qualify_site.py --build /absolute/path/new-build-directory \
  --compiler /absolute/path/amu-full-root.macho \
  --packager /absolute/path/kotoba-packager-root.macho
python3 site/native/check_front.py --build /absolute/path/new-build-directory \
  --online --amu /absolute/path/of/the/released/amu
python3 site/native/verify_site.py --build /absolute/path/new-build-directory
python3 site/native/check_release_failures.py --build /absolute/path/new-build-directory
```

The output directory must be new. Each locale uses a private input directory.
Native children run with `PATH=/nonexistent`. Only exit 42 with empty stderr
admits a producer's stdout; failed/partial output is retained only as private
diagnostic evidence. No candidate is published by generation. `receipt.json`
lists every candidate file hash; the observer checks the exact set, canonical
links and document structure. Refusal checks cover changed inputs, invalid
locales and a real article producer that emits its head before refusing its
invalid body, ensuring that partial HTML never becomes an admitted fragment.

An explicitly selected independent reference may be observed with
`verify_site.py --build ... --reference /absolute/path/reference/site/dist`.
This records reference hashes and differences without invoking a renderer.
It is separate from native generation. `--port-reference` may supply separately
recorded source observations for the existing native chrome decisions and the
identity article, which the legacy generator currently emits with an empty
body because its route is absent from `localized-pages`. The observer checks
the full authored identity article, title/description and common controls, and
the corrected sitemap canonical. It checks localized bilingual header/footer
fragments against those independent observations (with the generated Japanese
AIUEOS route linked from dated Japanese pages); authored article content is
compared unchanged. These differences are retained in the observation report.

Generator footer stamps are compared
using an explicit set of native source names; URL spellings are resolved to
the page URL before DOM comparison. Head metadata order is normalized while
CSS/control-script order remains strict; `aria-current` true/page is treated
as equivalent on locale links. English source islands must retain LTR direction
on RTL pages. The existing exact Japanese library lead/navigation corrections
are observed explicitly. Unexplained differences fail observation.

## Retained CLJK route

The owner requested retaining this route on 2026-11-05 while native validation
matures. `site/generate.cljk`, `site/build.cljk`, `site/kbb`, the dependency
locks and locale tests remain. Select it explicitly with `npm run
site:build:cljk`; it regenerates `site/dist` and runs the existing locale tests.
Record tool versions, pinned inputs and output hashes when using it for an
independent comparison. The native builder never invokes this route and has
no fallback to it. It is not a CI route.

## Publication

After an observed candidate and refusal checks pass, use the separate asset
transport. It checks candidate/input hashes and agreement of repository
inputs with freshly fetched `origin/main` before a real upload. A dry run may
inspect an unmerged review branch. Wrangler only uploads static assets; it is
not part of native generation or native-program packaging.

```sh
python3 site/native/publish_site.py --build /absolute/path/new-build-directory \
  --wrangler /absolute/path/node_modules/.bin/wrangler --dry-run
python3 site/native/publish_site.py --build /absolute/path/new-build-directory \
  --wrangler /absolute/path/node_modules/.bin/wrangler
```

The target is the existing assets-only `kotoba-lang-org` Worker in account
`4da88288dc30d9ee257f319d3c33ecf0`, using `site/wrangler.jsonc`. A successful
upload is not live qualification: verify the active deployment, HTTP bytes,
English/Japanese navigation, browser Play and desktop/mobile light/dark
readability. Record the preceding production version for rollback.

Full generation is slow on this profile; this is not a throughput qualification.

There is no qualified Cloudflare Linux build replacement for this macOS
ARM64 profile. The former Workers Builds Node/NBB trigger is removed during
the native cutover; local explicit CLJK builds remain available. Do not add
a hosted fallback or report this local profile as Linux CI qualification.

## Linux observation, before automatic release qualification

`Native site Linux observation` runs on an x86-64 Linux cloud runner for pull
requests that change its diagnostic inputs. It downloads a pinned Amu static
ELF, twelve native library sources, the import-free native runner source and
the existing DDS/grammar byte authorities (25 files), verifying every digest. Linux
project compilation accepts KX64V1 payloads, rather than the scalar `static`
format. The compiler builds a loaderless ELF runner with `kx64-runner` and
the observer checks its native result receipts. Current-source project
compilation receives the explicit bounded capability list; the older source
profile does not implement that option. No compiler flags or admission checks
are patched in memory.

It runs a negative-number float comparison, scoped file reads and the sitemap
unit/mutation pair as native programs, then observes compilation of all 53
actual producer closures. Python stages bytes and records native process
results. No CLJK, package install, C compiler, emulator or publication is run.

```sh
python3 site/native/fetch_linux_observation.py --output /new/inputs
python3 site/native/observe_linux.py --inputs /new/inputs --output /new/observation
```

This preflight is not a qualified release controller or full-site build.
The immutable old profile is a negative baseline: its native basic checks
must pass and its capability-bearing producer projects must all refuse E7101
without artifacts. Only the current profile may proceed to full generation.
The report
keeps producer compilation, executed verdicts, full-site generation and
publication as separate fields, including failures and private diagnostics.
The pinned upstream Linux compiler is itself labelled a candidate. A passing
observation must not enable the production Workers Builds trigger. The full
sequence below separately verifies rendering, locale/catalog gates and output
parity; a qualified native release controller is still required for automatic
publication. The independent local CLJK route above remains available.

### Experimental complete Linux build

`--linux-inputs` explicitly selects `LinuxBuild`, the pinned current-source
compiler, its self-built loaderless ELF KX64 runner, and `input_linux.kotoba`
as the source of the `site.native.input` module. This adapter translates the
site's logical leading slash to a relative request under the granted cwd;
the default Mac adapter keeps the FD3 absolute spelling. Neither retries a
refused operation with another provider. Text and binary reads use the same
adapter. All authority parsing and output composition remain native Kotoba.

```sh
python3 site/native/fetch_linux_observation.py --profile current-source --output /new/inputs
python3 site/native/build_site.py --linux-inputs /new/inputs --compiler /new/inputs/amu.elf \
  --libraries /new/inputs/lib --grammar /new/inputs/grammar --output /new/build --jobs 4
python3 site/native/verify_site.py --build /new/build
python3 site/native/compare_native_candidate.py --build /new/build
python3 site/native/qualify_linux.py --build /new/build --inputs /new/inputs \
  --libraries /new/inputs/lib --grammar /new/inputs/grammar
python3 site/native/check_release_failures.py --build /new/build
```

The cloud workflow performs this sequence only after its current-source
preflight passes, retaining private failures and the candidate. The byte
comparison covers all 190 base files against the already published Mac receipt;
the same native page/catalog predicates cover 136 pages and 16 catalogs with
mutation, bad-path, missing-landmark/key and small-source controls. A partial
native stdout is never admitted as a successful fragment. `publish_site.py`
explicitly refuses Linux candidates while publication/controller qualification
is open.

### Observed cloud results — 2026-11-05

GitHub Actions run [41971823396](https://github.com/kotoba-lang/kotoba-lang/actions/runs/41971823396)
at source `2002873bbc19f43c034251fb03c8c1798b24dc68` passed both profiles.
The current-source profile executed all four native preflight checks, compiled
52/52 producer closures, generated 17 locales / 189 files, matched every byte
of the published Mac candidate, and passed 119 page / 16 catalog native checks
and the real partial-output refusal controls. Its full generation/qualification
step took 30m50s with four locale workers on Linux x86-64, four logical CPUs
and 16,760,344,576 bytes RAM. This is one configuration-specific observation.

The earlier two-worker run [41965504624](https://github.com/kotoba-lang/kotoba-lang/actions/runs/41965504624)
also passed the full sequence (52m15s). Its artifact omitted four `.well-known`
files because of GitHub's default hidden-file exclusion. The final workflow
explicitly includes hidden files; independent artifact readback verified all
189 candidate files plus the 56 native program/runner/source-lock bindings.
The dated receipt is `docs/evidence/native-site-linux-cloud-20261105.json`.

These results qualify the bounded generation/validation observation, not the
upstream compiler as a whole or a native automatic release controller.

### Cloudflare 20-minute build qualification

Cloudflare Workers Builds enforces a [20-minute build limit](https://developers.cloudflare.com/workers/ci-cd/builds/limits-and-pricing/)
(1200 seconds) in a Linux container with 8GB RAM and 4 vCPUs. To fit this envelope:

- Native producer closures compile in parallel across `--jobs` workers via a thread pool, reducing closure compile time from ~240s to ~65s.
- The native catalog summary is generated once per build. Locale producers verify its digest against the pinned catalog and taxonomy before using it. The shared rows, catalog summary, home script bundle and extra start pages can run concurrently within the configured worker limit.
- Native runner executable hashes are cached across invocations, eliminating 680 redundant 2MB file hashing passes.
- Locales are scheduled with the heavier English and Japanese articles first (LPT scheduling), keeping all four workers saturated.
- `qualify_cloudflare_build.py` requires monotonic elapsed measurements for the 1200s total ceiling and the individual stages (fetch 60s, compile 300s, locales and site assembly 900s (stopgap, JUN-1443), docs 180s, qualification 180s). Cumulative native subprocess durations are reported separately.
- In CI the functional qualification (`--build --skip-timing`) and the timing verdict (`--timing-only`, job `cloudflare-20m-timing`) are reported separately (owner decision 2026-12-05, KOTOBA-1023 D1). A local `--build` without `--skip-timing` still checks both.
- The Linux workflow runs generation and verification in a cgroup with at most 8 GiB RAM, zero swap, and a four-CPU quota. The gate requires start and end snapshots of the same limits, including peak memory and OOM counters.
- Negative controls exercise timeout refusal (both marginal 1200.5s and historical 1850s), stage budget refusal, memory limit refusal, and candidate drift.
- Linux candidates remain observation-only; `publish_site.py` refuses Linux publication. The active Mac native deployment remains live in production. No Workers Builds production trigger is created by this slice. The explicit local CLJK route remains unchanged.

## Native Amu course Docs

The default build also runs `docs_build.py` after the 190-file base candidate.
`docs_page.kotoba`, compiled with the same pinned native toolchain and source
lock, reads one SHA-256-bound Markdown file per invocation. A small
`docs-index.edn` carries titles and routes. Each language has 14 Amu course
pages (index, chapters and examples) and two reference pages (the language
problem matrix and the security, runtime and build scorecard). Each page has
matching language links, canonical and alternate metadata, a sidebar, and
chapter navigation. GitHub and the site share the same Markdown source.
Linux source locks contain absolute staging paths. Reused producer admission
compares source/data content bindings and validates each image against its own
lock; it does not require locks from different directories to have one digest.

The renderer admits the course's headings, paragraphs, lists, tables, inline
code/emphasis/links, and sh/clojure/text fences. Its bounded flowchart subset
renders labeled relationships as accessible HTML/CSS diagrams. Unsupported
fences/diagrams and unsafe or undeclared relative links refuse. HTML in the
source is escaped. There is no browser Markdown renderer or third-party script.

Python stages bytes and observes native processes. It does not render Markdown,
rewrite HTML, or derive the sitemap. The new native program rewrites only exact
Docs href attributes in existing pages; the existing native sitemap program
then derives the complete sitemap from actual page canonicals. Shared example
files and `docs-course.css` are copied as static assets with input hashes.
The complete candidate has 291 files and 201 HTML pages. Existing native locale
and page gates cover 136 pages and 16 catalogs. Docs rendering admits up to
1 MiB of Markdown and 4 MiB of rendered HTML per page, with at most 64 KiB
per write.

Run the additional observer and real native refusal controls before publication:

```sh
python3 site/native/check_docs.py --build /absolute/path/new-build-directory
```

It checks all 32 Docs pages against the Markdown content, exact code-block
bytes, same-origin chapter/download links, per-chapter language pairs and
metadata. It also compares the DOM/content of all 133 original pages with
their hash-bound pre-integration copies, admitting only the declared Docs
href changes. Real native controls exercise unknown locales/chapters, changed
source hashes, unsafe links, unterminated fences, unsupported diagrams, escaped
HTML, UTF-8 text starting with digits, and the source-size bound. Candidate files must remain unchanged by those
controls. `verify_site.py` includes the Docs content observation, and
`publish_site.py` requires its successful receipt bound to the final build.

## When Amu has a new release (KOTOBA-1087)

1. `site/amu-release.edn`: tag, commit, date, and the size and SHA-256 of both
   archives. `/install/` and the front page take the version from this file.
2. `site/front/page.edn`, `:missing`: delete the row of each point that the
   release solves; the texts may stay. Correct `:output`, `:lead` and
   `:demo-below` if they are no longer true.
3. `site/articles/NAME.{en,ja}.md` for the article, one row in `ARTICLES` of
   `growth_build.py` (headers, feed, sitemap and the blog index follow from it),
   and the same name in `ARTICLES` of `check_agent_guide.py`.
4. `site/assets/agent-quickstart.md` and `llms-full.txt` with their pins, and the
   version in `README.md` and `docs/learn/amu/README{,.ja}.md`.
5. The compiler in the browser: `site/play/build-amu-play.py`, then
   `site/tour/build_tour.py`.
6. `python3 site/native/check_agent_guide.py --amu PATH` runs every program of
   the guide and the article with the released `amu`, on macOS and on Linux;
   `--amu-release site/amu-release.edn` downloads the Linux archive itself.

A text with a gap such as `<DEPTH>` stops the build or this check.

## Short front page and `/overview/` (KOTOBA-1077)

`/` and `/<locale>/` are short pages. The long page that used to be there is
now `/overview/` and `/<locale>/overview/`. `front_build.py` makes both in the
last step of the build; no later step may change the home pages.

- `front_page.kotoba` reads the finished long page of a locale. It takes the
  header, footer, `<title>`, heading, metadata and scripts from it and writes
  the short page. The long page gets a note in front of the Embench panel and
  its own canonical, `hreflang` and social addresses. Wrong or outdated
  statements listed in `site/front/corrections/<locale>.edn` are replaced.
  Nothing else changes.
- Texts: `site/front/texts/<locale>.edn`. English and Japanese are written by
  the project. The other 15 are machine translations; the record is next to
  each file (`<locale>.provenance.json`). After a change of `en.edn`, change
  the translations and their records too: the check compares the hashes.
- Facts that are the same in every language (program, output, bar lengths,
  links): `site/front/page.edn` and `site/front/shout.kotoba`.
- `site/front/sources.json` names the published result behind every number,
  with commit, SHA-256 and the pattern that finds the value.
- `/front.css` is the shared style of the site plus `site/front/front.css`. Its
  address has a version (`?v=` and the first 12 digits of its SHA-256).
- Old addresses: `/#start` and `/#benchmark` are on the short page. A script in
  the head sends any other fragment of the long page to `/overview/`, and
  `/#play` to `/play/`. Links on the other pages are rewritten during the build.
  `/ns/kotoba/` is hash-bound and keeps its one `/#evidence` link, which the
  script forwards.

`check_front.py` compares all of this with the pages from before the step
(`front-base-pages/`), checks that numbers, code and names are the same in all
languages, that every page is below 60 KB and that every link has a target.
`--amu` runs the sample program and compares its output with the page.
`--online` reads the published results again and asks every outside link for an
answer. `publish_site.py` refuses a candidate without both.

## Native Ontology-as-Code Web Publication (`kotoba/oac/v1`)

After `docs_build.extend` and `research_build.extend`, `build_site.py` runs
`ontology_build.extend` using the compiled native Kotoba producer
`ontology_page` (`site/native/oac_sform.kotoba`, `site/native/ontology_page.kotoba`,
`test/site/native/ontology_page_file.kotoba`). It validates L0 pure-form syntax,
computes canonical DAG-CBOR CIDv1 values directly in Kotoba, and emits:

- `/ns/kotoba/index.html` (human-readable dereferenceable reference with term and claim anchors)
- `/ns/kotoba.kotoba` and `/ns/kotoba/claims.kotoba` (canonical pure Kotoba S-form sources)
- `/ns/kotoba.jsonld` (JSON-LD 1.1 graph)
- `/ns/kotoba.ttl` (RDF/Turtle vocabulary graph)
- `/ns/kotoba.osdk.json` (Palantir OSDK metadata projection with explicit loss declaration)
- `/.well-known/kotoba-ontology.json` (discovery manifest with computed DAG-CBOR CIDs and SHA-256 pins)
- Updated `_headers` Content-Type / Cache-Control rules and re-derived `sitemap.xml`

Run the observer and real native refusal controls with:

```sh
python3 site/native/check_ontology.py --build /absolute/path/new-build-directory
```
