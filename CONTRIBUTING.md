# Contributing to `kotoba-lang/kotoba-lang`

Thank you for contributing to `kotoba-lang/kotoba-lang`, the language-authority
repository for Kotoba (grammar, semantics, capability contracts, Ontology-as-Code
specifications, conformance suites, and hosted verification tools). See
[`README.md`](README.md), [`GOVERNANCE.md`](GOVERNANCE.md), and
[`AGENTS.md`](AGENTS.md) for architecture and repository policy.

## 1. Issue Linkage & Pull Request Flow

- Link every pull request to a tracked issue using `KOTOBA-XXXX`, `AWAI-XXXX`, or
  `JUN-XXXX` (for Kotoba Labs Linear issues) or the relevant GitHub issue number.
- Fill out [`.github/pull_request_template.md`](.github/pull_request_template.md),
  including `## ELI5`, `## Before / After`, `## Performance Contract`, and
  `## Risk & Rollback`.
- Keep one coherent topic per pull request and rebase cleanly onto `main`.
- Preserve missing measurements explicitly as `unmeasured`; never coerce missing
  metrics to `0` or `pass` (`AWAI-18`).

## 2. AI-Assisted Contributions & Disclosure

- Disclose any AI or agent assistance used to draft code, specifications, tests,
  or documentation in the pull request description.
- The submitting author remains responsible for verifying every claim, test
  result, contract invariant, and citation before opening a PR.
- Do not cite unmeasured performance numbers or unverified external claims.

## 3. Contributor Credit on Re-implementation

- When a PR re-implements, adapts, or supersedes another contributor's patch,
  design, issue repro, or prototype, credit the original contributor explicitly
  in the PR description and commit message (for example, via `Co-authored-by:`
  with an approved GitHub noreply email and a link to the original issue or PR).
- Keep attribution factual and avoid persisting personal local paths or private
  contact information.

## 4. Engineering & Security Guardrails

All pull requests are checked against [`contracts/ratchet-baseline.json`](contracts/ratchet-baseline.json)
via `node scripts/static-ratchets.mts --check`:

- **Zero `.sh` and zero `.mjs` scripts**: Write new automation and tooling in
  typed Node erasable TypeScript (`.mts` / `.ts`) or canonical `.kotoba`
  (`ratchet-zero-sh-mjs`).
- **No Hermes dependency**: Never add, fork, or depend on Hermes (`KOTOBA-262`;
  hard-denied by `ratchet-unapproved-runtime-dep`).
- **Secrets & PII (`ADR-0093`)**: Never commit tokens, private keys, real email
  addresses, or local home paths (`ratchet-adr-0093-secrets-pii`).
- **Scoped search (`AWAI-4545`)**: Avoid standalone `find`, `du`, `grep`,
  `egrep`, or `fgrep` in scripts and workflows; use `git ls-files`, `fd`, or
  `rg` on scoped paths (`ratchet-no-broad-find-grep-du`).
- **File size & runtime I/O**: Keep new source files at `<= 800` lines
  (`ratchet-max-file-lines`) and avoid synchronous filesystem/process I/O and
  polling timers in non-test modules under `tools/`, `src/`, `apps/`, or
  `worker/` (`ratchet-sync-io-and-polling`).
- **Repository layout & site deploy boundary**: Follow `AGENTS.md` for
  `.clj`/`.cljc`/`.cljs` oracle placement (`KOTOBA-1019`/`KOTOBA-1023`). Site
  deploys (`site:deploy`, `site/native/publish_site.py`) require explicit owner
  instruction (`KOTOBA-160`).
- **Dependency-free Node checks**: Keep verification scripts and tests under
  `scripts/` and `tools/` using Node built-ins so CI runs with zero `npm install`
  and zero external network calls.

## 5. Local Verification Commands

Run these checks before opening or updating a pull request (Node 24+):

```text
# 7 canonical static ratchets (monotonic baseline guard)
node scripts/static-ratchets.mts --check
node --test scripts/static-ratchets.test.mts

# Affected-tests selector & SHA-256 input-hash cache
node --test scripts/affected-tests-cache.test.mts
node scripts/affected-tests-cache.mts --select --file CONTRIBUTING.md --json

# Deterministic N/10N compile/SIR performance contract
node --test tools/perf-contract-compile.test.mts

# Golden Journeys v1 (Part 1: OaC/SIR, Part 2: Murakumo Qwen4 & Capability Conformance)
node --test tools/golden-journeys-v1.test.mts tools/golden-journeys-v1-part2.test.mts
```

When touching `lang/`, `docs/lang/`, or `scripts/*.bb`, also run the relevant
conformance checks listed in [`.awai/ci.json`](.awai/ci.json). Required GitHub
checks on `main` are `native-typed` and `site-release-observation`, alongside
`static-ratchets-and-golden-journeys`.

## 6. Security Reporting & License

- Do not open public issues for security vulnerabilities; report them privately
  to the maintainers following the organization security policy at
  `https://github.com/kotoba-lang/.github/blob/main/SECURITY.md`.
- Contributions are licensed under the [Apache License 2.0](LICENSE).
