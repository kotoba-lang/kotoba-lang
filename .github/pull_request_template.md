## ELI5
<!-- Explain in 2-3 plain sentences what changed, why it matters, and what is affected. -->

## Problem & Linked Issue
- Linear: `KOTOBA-XXXX` (Parent: `AWAI-XXXX`)
- Bot Item / PR context: `#XXXX`
- Problem statement:

## Before / After
- Before:
- After:

## DesignDecision & OSDK Receipt
- `decisionId` / `inputsDigest` / winning option (when applicable):
- `VALIDATE_ONLY` -> `VALIDATE_AND_EXECUTE` receipt digest (when applicable):
- `dataEqualsAuthority: false` / `proposalOnly: true`

## Testing & Golden Journey
- [ ] `node scripts/static-ratchets.mts --check` (all 7 canonical ratchets)
- [ ] `node --test scripts/static-ratchets.test.mts`
- [ ] `node --test scripts/affected-tests-cache.test.mts`
- [ ] `node --test tools/perf-contract-compile.test.mts`
- [ ] `node --test tools/golden-journeys-v1.test.mts` (`gj-kotoba-01-oac-conformance`, `gj-kotoba-02-compile-sir-kexe`)
- [ ] `node --test tools/golden-journeys-v1-part2.test.mts` (`gj-kotoba-03-murakumo-route-fallback`, `gj-kotoba-04-capability-conformance`)
- [ ] Required CI checks green: `native-typed`, `site-release-observation`
- [ ] OaC conformance / drift checks (when `lang/`, `docs/lang/`, or `scripts/*.bb` change)
- Verification summary / commands run:

## Performance Contract
- N / 10N operation count deltas (AST/SIR passes, file reads/writes, IR nodes, wake-ups):
- Unmeasured items (keep explicitly as `unmeasured`; never coerce to `0` or `pass`):

## Risk & Rollback
- Failure modes & residual risk:
- Rollback procedure (single command or PR revert target):
- `requiresOwner`: `false` / `true` (reason; note `KOTOBA-160`: site deploys require explicit owner instruction)

## Handan Scope
- Linear: `KOTOBA-XXXX` / Scope: `codex:KOTOBA-XXXX`
