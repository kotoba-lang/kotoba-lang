# From implicit to written specification

Some behaviour of Kotoba and Amu is relied on but written nowhere: a program works
only because the current compiler happens to do it. This page says when such behaviour
becomes part of the specification, and what has to exist first. It applies to the
language profile in this repository and to the module specifications in `kotoba-lang/amu`.

It adds steps to [Change control](./semantics-ssot.md#12-change-control). It does not
admit anything by itself.

## What counts as implicit

A behaviour is implicit when all three hold:

1. Someone depends on it: a program, a test, another module or a published artifact.
2. Two correct implementations could differ on it.
3. No file listed under [Executable truth](./semantics-ssot.md#11-linking-executable-truth),
   no `lang/*.edn` profile and no accepted ADR states it.

Speed, memory use and wording of messages are not behaviour in this sense, unless a
file already promises them.

## The four outcomes

Every implicit behaviour that is found gets one outcome. "Leave it as it is" is not one.

| Outcome | When | What to do |
|---|---|---|
| **Promote** | It is wanted, and the steps below are done | It becomes specification |
| **Refuse** | It breaks a named safety or semantic invariant | Make the compiler refuse it, with a stable `:kotoba.error/code` and a negative case |
| **Leave open** | Implementations may differ | Write down that it is unspecified, and remove the dependence on it |
| **Undecided** | The evidence is missing or contradictory | Record the question and the missing evidence. Nobody may rely on it as specified |

An undecided behaviour is never counted as specified, and never as implemented.

## Steps for promotion

1. **Observe.** Record a smallest program, its input and its result, with the commit and
   target it ran on. An implementation shows what happens, not what should happen.
2. **State.** Write the rule in one or two sentences that do not mention the
   implementation. Include the refused inputs and the limits.
3. **Compare.** Check the rule against the existing specification. If they disagree, the
   existing specification wins until an ADR changes it.
4. **Test both sides.** Add one case that must hold and one that must be refused to a
   manifest under `lang/**-conformance/` or `lang/conformance/`. Where nothing can be
   refused, add a second case at the limit. The refused case names its reason: a program
   refused for another reason proves nothing about this rule.
5. **Show that the test can fail.** Run the cases against a deliberately wrong
   implementation, or show the run before the fix. A case that never failed is not evidence.
6. **Record.** Put the rule where its kind belongs (next table), with links to the cases.
   Backends that have not run them are listed as not executed.

The author of the rule and the reviewer who accepts it are not the same agent or person.

| Kind of rule | Where it goes |
|---|---|
| Meaning of a program | [`semantics-ssot.md`](./semantics-ssot.md), or an ADR for a large change |
| What is admitted, partial or refused | `lang/surface-status.edn` |
| Grammar and elaboration | `lang/guest-grammar.edn` |
| Command line and wire formats | `lang/cli.edn`, or the format's own contract |
| Rules of one compiler module | the specification file of that module in `kotoba-lang/amu` |

## Implemented and proposed stay apart

- A rule is **implemented** for a backend only when that backend has run its cases.
- A rule with cases that have not run is **specified, not executed**.
- A rule without cases is **proposed**, whatever the text around it says.

## Going back

If a promoted rule turns out to be wrong, change the rule, its cases and the
implementation in one change, and say which programs are affected. Do not edit a case so
that a failing implementation passes.

## Worked example: numbers are never converted silently

`lang/surface-status.edn` states that mixed `:i64`, `:f64` and `:f32` operands are
refused (`:no-implicit-numeric-conversion`). Checked against the steps on 2026-12-25:

| Step | State |
|---|---|
| Observe | Done. Measured 2026-09-02 at `kotoba-sema` `f9764cb1`: 18 tests, 50 assertions |
| State | Done, with the refusal code `:kotoba.error/numeric-type-mismatch`. The gap for `loop` is closed: an `:f64` accumulator in `loop`/`recur` is accepted |
| Compare | Done, by decision record 2609021600 |
| Test both sides | **Missing here.** The tests live in `kotoba-sema`; no manifest in this repository has a case for it |
| Show that it can fail | Not recorded |
| Record | Done in `lang/surface-status.edn` |

By this page the rule is specified, and not yet executed as a conformance case on any
backend. The next step is one positive and one negative case in `lang/conformance/`.
