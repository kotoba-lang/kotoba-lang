# Kotoba

**A modern Lisp machine with a proof you can check.**

In Kotoba, programs are data. You can compose forms, transform them, and ask
what must stay the same. When Amu, the native compiler, folds two i64
constants into their sum, what happens at the integer limit? Check the
[formal proof in Lean](https://github.com/kotoba-lang/amu/tree/944d8a7bff2c715f9afa721737f11f0ebabe1ed9/proofs/sir-i64-add) and its overflow example.
The proof covers this one SIR rewrite within a block. Machine-code
generation remains outside its scope.

**From Lisp to a native executable in 59.26 ms** (`compile-dev`, 1,024 helpers, single arithmetic file on Apple M4; median of 24 clean builds; Apple Clang 17: 71.11 ms, rustc 1.95: 151.66 ms). On multi-module builds without `-O0`, Amu is slower than Clang (`syntax-conv`: 109.98 ms vs 65.30 ms); unchanged rebuilds take 22–52 ms vs <0.1 ms (`make`) / 8–18 ms (`cargo`); `refactor-suite` runtime is 20.50× C `-O2` (996.5 MB RSS); on [19 small kernels modelled on Embench](https://github.com/kotoba-lang/amu/tree/main/docs/benchmarks/preview4-20261225-embench), programs built with preview.3 take 1.50 times as long as C at `-O2` on an Apple M4 (25 December 2026); with the version of 18 December, it was 1.66 times on an AMD Ryzen AI Max+ 395.
[Compare published benchmarks](https://github.com/kotoba-lang/amu/tree/main/docs/benchmarks/native-dev-20261221) · [Amu course](https://kotoba-lang.org/docs/amu/)

Try it now — in the browser or on Apple Silicon macOS (Homebrew 7; preview `v0.1.0-preview.3`, SHA-256 only / unsigned / not notarized):

- **Try in browser (no install):** [Edit and run `(+ 40 2)` in `/play/`](https://kotoba-lang.org/play/#code=KG5zIGhlbGxvICg6ZXhwb3J0IFttYWluXSkpCgooZGVmbiBtYWluIFtdIDppNjQKICAoKyA0MCAyKSkK)
- **Install locally:** `brew install kotoba-lang/kotoba/amu` ([Amu README & Linux / curl instructions](https://github.com/kotoba-lang/amu#readme))

Kototama defines the execution contract and AIUEOS is the operating-system
direction. Integrated debugging, live modification and the full Lisp
machine are still in development.

**Can you make 42 disappear with one symbol?** [Edit and run `(+ 40 2)` in the browser](https://kotoba-lang.org/play/#code=KG5zIGhlbGxvICg6ZXhwb3J0IFttYWluXSkpCgooZGVmbiBtYWluIFtdIDppNjQKICAoKyA0MCAyKSkK). Now read these two forms side by side.

```clojure
(let [n 21] (double n))    ; 42
(let [n 21] (double n) n)  ; 21
```

Both forms call `double`. The last expression in the body gives `let` its
value. Star this repository to revisit the [evaluation rules](docs/lang/semantics-ssot.md#4-evaluation-order)
as the language evolves.

## From Spec to Silicon, Preserve the Meaning.

**Specification and implementation must agree.** Kotoba's goal is to give
checked S-forms an executable semantics using explicit rewrite rules and to
verify that graph reduction and compiled execution preserve the behavior those
rules specify. The [language semantics](docs/lang/semantics-ssot.md#specification-and-implementation-agreement)
defines the scope of that goal and the evidence required to claim it.

In one October 2026 Apple M4 experiment (exploratory research snapshot, not the current release), translated Kotoba ports ran in **0.80×
the time of C** across 19 workloads; the compiler had hand-written machine code for the busiest functions and in five programs used a different algorithm, and a corrected run with the same algorithms gave 0.82× ([reproduce-20261015](https://github.com/kotoba-lang/amu/blob/main/bench/embench/reproduce-20261015/README.md): 0.8213 and 0.7878). On 19 small kernels modelled on Embench, programs built with preview.3 take **1.50 times as long as C at `-O2` on an Apple M4** (25 December 2026, [raw data](https://github.com/kotoba-lang/amu/tree/main/docs/benchmarks/preview4-20261225-embench)). With the version of 18 December (`bench/embench/receipts/20261218-kotoba1045-r2-x86opt-embench.md`), it was **1.66 times on x86-64** (AMD Ryzen AI Max+ 395). It is not a released-toolchain score, an official
Embench score, or a universal ranking. [Explore the October measurements and audit](https://kotoba-lang.org/blog/embench-c-parity-20261015/).

To run Kotoba locally on Apple Silicon macOS, install the preview with `brew install kotoba-lang/kotoba/amu` and see the [Amu README](https://github.com/kotoba-lang/amu#readme) for `curl` and Linux x86_64 instructions.
These bounded paths do not establish a complete machine or independent-user
release qualification.

Kotoba Lang OSS is stewarded by **Kotoba Foundation**. The centralized
kotoba.cloud, murakumo.cloud, itonami.cloud and aozora.app services are operated
by **Awai Network LLC**. See [governance and operator responsibilities](GOVERNANCE.md).

**Start this job in another language:**
[Bahasa Indonesia](docs/i18n/id/getting-started.md) ·
[Basa Jawa](docs/i18n/jv/getting-started.md) ·
[Basa Sunda](docs/i18n/su/getting-started.md) ·
[Español](docs/i18n/es/getting-started.md) ·
[עברית](docs/i18n/he/getting-started.md) ·
[한국어](docs/i18n/ko/getting-started.md) ·
[Italiano](docs/i18n/it/getting-started.md) ·
[العربية](docs/i18n/ar/getting-started.md) ·
[الدارجة المغربية](docs/i18n/ar-MA/getting-started.md) ·
[المصرية](docs/i18n/arz/getting-started.md) ·
[Deutsch](docs/i18n/de/getting-started.md) ·
[all start paths](docs/i18n/README.md)

Site start cards already published (unchanged):
[हिन्दी](https://kotoba-lang.org/hi/) ·
[தமிழ்](https://kotoba-lang.org/ta/) ·
[简体中文](https://kotoba-lang.org/zh-Hans/) ·
[العربية](https://kotoba-lang.org/ar/) ·
[Українська](https://kotoba-lang.org/uk/) ·
[Español](https://kotoba-lang.org/es/) ·
[Français](https://kotoba-lang.org/fr/).

> **AI writes freely. Kotoba draws the boundary.**

Kotoba is an intuitive, declarative, security-first language and computing
stack for AI agents—and for humans who vibe-code with them.

> **Post-quantum cryptography is the default admission floor for every new
> Kotoba cryptographic boundary—not an optional compatibility mode.**

New encrypted objects require hybrid X25519 + ML-KEM-768. New package and
publication authority requires ML-DSA-65 alongside the current classical
proof. Missing PQ material and classical-only downgrade are rejection cases.
Development-only legacy paths are not compatibility requirements.

The machine-readable coverage authority is
[`security/cryptographic-boundaries.edn`](security/cryptographic-boundaries.edn).
The deployed projection is
[`/.well-known/kotoba-cryptographic-boundaries.edn`](https://kotoba-lang.org/.well-known/kotoba-cryptographic-boundaries.edn);
the repository file remains the authority.
An admitted boundary must name its PQ suite, downgrade behavior,
implementation, and negative-test evidence. Incomplete storage, compute, or
key-recovery boundaries remain explicitly blocked instead of inheriting the
repository-wide claim.

**Existing software adds security around the program. Kotoba makes security a
property of the whole computation.**

[kotoba-lang.org](https://kotoba-lang.org) · implementation and CLI:
[`kotoba-lang/kotoba`](https://github.com/kotoba-lang/kotoba) ·
[getting started](docs/getting-started.md)

The domains name different product responsibilities. `kotoba-lang.org` is this
language's specification and documentation surface. The operational entrance
is [`kotoba.cloud`](https://kotoba.cloud): Passkey identity and CLI deploy
discovery. It carries Kotoba's admitted-computation boundary into operation;
it does not replace language admission, artifact verification, or host
enforcement. Durable storage remains
[`kotoba-lang/kotobase`](https://github.com/kotoba-lang/kotobase), CPU/GPU execution remains
[`murakumo.cloud`](https://murakumo.cloud), and agent work remains
[`itonami.cloud`](https://itonami.cloud). The separation is an authority
boundary, not merely navigation or branding.

Library discovery belongs here at
[`kotoba-lang.org/libraries/`](https://kotoba-lang.org/libraries/): GitHub
provenance, exact CID dependency graphs, compatibility evidence, and bounded
comparisons are language/ecosystem facts. Publication starts in Kotoba CLI.
`kotoba library inspect` resolves names or `#hash` abbreviations to immutable
definition CIDs; `kotoba library publish` plans by default and explicitly
reuses the existing locally signed namespace-head/IPNS path when applied.
Kotoba Cloud remains the publication-control entrance, Kotobase remains block
and receipt storage. Hosted publication requires both a live Passkey session
and an ML-DSA-65 signature over the exact request; the ML-DSA key is pinned to
the Stable Principal on first valid use. This is an application-layer
post-quantum co-approval, not a claim that the authenticator's WebAuthn
credential itself is post-quantum.
The pinned ML-DSA key can be rotated through
`https://kotoba.cloud/v1/pq-keys/rotate` only with signatures from both the
current and next keys plus Passkey confirmation; revocation similarly requires
the current key plus Passkey. Independent recovery without the current key and
external transparency witnessing remain blocked boundaries.

```sh
brew install kotoba-lang/kotoba/amu
cat <<'EOF' > hello.kotoba
(ns hello (:export [main]))
(defn main [] :i64 (+ 40 2))
EOF
amu check hello.kotoba
amu run hello.kotoba
```

The maintained entry is `amu`. It runs on Apple Silicon macOS and x86_64 Linux
only; there is no replacement for Intel Macs. (Homebrew 6 users may need
`brew tap kotoba-lang/kotoba && brew trust kotoba-lang/kotoba` first.)

## Lisp machine architecture

AiueOS is the OS for a modern Kotoba Lisp machine in development. Kototama
is its implementation-independent Lisp VM contract: closed S-expression
computation, IPLD state, bounded authority and content-addressed receipts.
Amu checks and compiles code; grant decides permission; runtime hosts and OS
mechanisms enforce the admitted boundary. Kototama also has hosted engines
and does not require AiueOS for every execution.

The [stack architecture](https://github.com/kotoba-lang/kotoba-lang/blob/main/docs/stack-architecture.md) separates responsibility, source/library
and artifact dependencies. Its [composition contract](https://github.com/kotoba-lang/kotoba-lang/blob/main/lang/stack-architecture.edn) routes
to each owner's specification; it is not a new language or runtime semantics.
"Modern Lisp machine" describes the architectural direction. It does not
certify a complete integrated debugger, live system modification, full heap
image restore, selfhost compiler or physical-machine qualification.

## Why Kotoba

AI can produce useful software faster than a human can review every line. The
problem is no longer only whether generated code is correct. It is whether the
code can reach files, networks, secrets, processes, models, or money that the
request never intended to expose.

Most systems begin with a general-purpose program and add sandboxing, IAM,
containers, policy engines, signing, and deployment controls around it. Those
layers still matter, but they are asked to reconstruct intent after the program
already has broad semantics.

Kotoba starts from the opposite direction:

- authority is explicit and deny-by-default;
- effects are inferred and checked before an artifact is emitted;
- code and dependencies have content-derived identities;
- the host binds only the capabilities that survived admission; and
- successful and denied actions can produce receipts.

The goal is not to decide that AI-written code is trustworthy. The goal is to
make the boundary deterministic even when the author is an agent.

## What Kotoba feels like

**Where Lisp's mind and GP 2's graph rewriting meet Rust's discipline.**

Kotoba keeps a small, data-oriented language whose canonical form is S-expression IPLD data; Clojure and EDN (cljk, edn) are compatible surfaces. Its design draws
on Lisp's code-as-data tradition and
[GP 2's rule-based graph rewriting](https://uoycs-plasma.github.io/GP2/):
immutable values, ordinary functions, explicit data, and a composable syntax
that is easy for humans and models to generate. It adds static discipline around
authority, effects, resources, packages, and artifact identity.

It is deliberately narrower than Clojure. Ambient interop, runtime code
loading, unrestricted mutation, guest-defined macros, and unbounded concurrency
are outside the admitted component surface. The restriction is the product:
programs remain readable while the dangerous degrees of freedom stay visible
at the boundary.

**A language AI agents can use, not abuse.** This is an engineering direction,
not a claim that software can never be exploited.

## Product defaults and engineering directions

The machine-readable authority is
[`lang/product-defaults.edn`](lang/product-defaults.edn). It separates active
defaults, bounded-ready paths, partial implementations, and directions:

- **Build faster. Run faster. Keep the boundary.** Four benchmark families
  publish exact-result evidence; universal speed ranks remain withheld until
  their qualification gates pass.
- **Storage without a language ceiling.** Kotobase supplies content identity,
  range reads, immutable history, and provider-neutral storage. Physical
  capacity, tenancy, retention, replication, cost, and budgets stay explicit.
- **Post-quantum cryptography by default.** New cryptographic boundaries reject
  classical-only downgrade; Passkeys, transport, implementations, and custody
  remain separately qualified.
- **Authentication present; authority denied by default.** Identity never
  silently grants a host effect.
- **Flexible delegation that can only narrow.** Requested, delegated, local,
  resource, and target scopes intersect.
- **Web3 ready, chain-neutral at the root.** Wallets are linked accounts, not
  the principal or an ambient execution grant.
- **Zero-copy where ownership permits; one copy where a boundary requires it.**
  Borrowed Arrow buffers now retain CPU backing through the authorized
  Kotobase lake path. Network ingress, decompression, GPU upload, and immutable
  persistent updates remain explicit copy boundaries.
- **Arrow-shaped data; explicit CPU SIMD and device-native GPU kernels.** On
  Apple M4, a bounded float32 path executes an explicit Wasm `v128`/`f32x4`
  kernel over Arrow values in the same linear-memory backing, with zero
  Arrow-to-SIMD copies and a scalar tail. Across three qualified runs of the
  same 262,147-element scale workload and artifact, it completed 3.66–3.72×
  faster than scalar Wasm. This is a kernel-and-host result, not a general
  runtime claim. The GPU path retains one `ArrayBuffer`, then performs one
  measured WebGPU upload to Num on Metal. Nullable data, other dtypes, broader
  kernels, unified-memory upload removal, and other hosts remain separately
  qualified.
- **AI first; AGI-ready boundaries, not an AGI claim.** Stronger models still
  operate inside explicit effects, finite resources, receipts, and host checks.

## Hello, world

Create `hello.kotoba`:

```clojure
(ns hello (:export [main]))

(defn main [] :i64
  (+ 40 2))
```

Compile it to the primary portable target:

```sh
kotoba compile hello.kotoba --target wasm --output hello.wasm --json
```

Or compile a restricted web artifact:

```sh
kotoba compile hello.kotoba --target web --output hello.mjs --json
```

An empty policy grants no host effects:

```clojure
{:policy/allow #{}
 :policy/forbid-wildcard true}
```

Network, storage, model access, secrets, and other external actions require a
resource-scoped capability and a host/provider qualified to enforce it.

## The technical model

```text
intent + source
      ↓
parse, elaborate, and type-check
      ↓
checked KIR
      ↓
capability / effect / resource admission
      ↓
content-addressed, target-specific artifact
      ↓
host verifies, binds, and enforces the admitted grant
      ↓
result + execution receipt
```

### 1. Checked KIR

Kotoba source is lowered into a typed, effect-aware intermediate
representation: checked KIR. Backends consume that checked representation
rather than each inventing their own interpretation of source authority.
Unsupported types, effects, resources, or target surfaces fail closed.

Checked KIR is also a trust boundary. Artifact verification treats embedded IR
as hostile input and rechecks the properties required by the selected backend.

### 2. Capability and effect admission

A program does not receive ambient access to the host. Its transitive effects
must be representable, inferred, and admitted. Requested authority, delegated
authority, local policy, and target support intersect; none of those steps can
silently widen the grant.

```text
requested ∩ delegated ∩ local policy ∩ target support = effective grant
```

An ungranted capability is absent or unbound. Providers must independently
validate concrete resource scope at the moment of use.

### 3. Content-addressed artifacts

Source definitions, dependency closures, policies, locks, compiler contracts,
and target ABIs can participate in artifact identity. The build therefore says
which admitted computation it represents, not merely which mutable filename
was compiled.

Content addressing proves byte identity, not authorization. Signatures,
trusted-signer policy, validity, revocation, and host admission remain separate
checks.

### 4. Typed `eval`, bounded `apply`

Kotoba keeps Lisp's two central dynamic operations without reopening ambient
host evaluation. `apply` invokes an already checked closure with at most four
arguments. `(eval request)` is a typed `:code/eval` ability: its bounded
document names a checked-KIR definition by CID and carries canonical argument
documents; its result type comes from the surrounding function contract.

```clojure
(ns app (:capabilities #{:code/eval}))

(defn run [request :document] :i64
  (eval request))
```

Before execution, the host binds the DefCID, exact interface and effect row,
current effect allowance, fuel, and decreasing nested-eval depth into an
AdmissionCID. The typed output is persisted as a ValueCID. The three identities
are deliberately distinct: a definition hash proves what code was selected,
not that it may run, and a result hash is evidence after execution rather than
authority for an effect. Host `eval`, source strings, reader evaluation, and
ambient namespace lookup remain forbidden. See
[`lang/typed-eval.edn`](lang/typed-eval.edn) and the
[`typed eval ADR`](docs/adr/ADR-kotoba-typed-eval.md).

### 5. Host enforcement

The runtime or tender verifies the artifact and binds only the admitted imports.
The provider or native handler rechecks the resource scope before performing an
effect. Fuel, memory, time, output, and other budgets remain finite. Decisions
and actions can be recorded in signed receipts.

WebAssembly Components are the primary portable application profile. Bounded
native AOT for x86-64 and AArch64 is an explicitly selected backend with a
separate verifier and OS-isolation requirement. Ambient native processes are
not the ordinary application model.

## Security model

Kotoba's claim is confinement through explicit authority, not perfection.

What the bounded, qualified model is designed to establish:

- every transitive component effect is declared and admitted before emission;
- ungranted capability imports do not reach a provider or native handler;
- inputs and execution have explicit finite bounds;
- artifact identity and release evidence can be bound to trusted signers; and
- concrete host effects are re-authorized at the resource boundary and
  receipted.

What Kotoba does **not** claim:

- that the stack is unhackable;
- a general Rust ownership, borrowing, or lifetime system for every value;
- that every source file or runtime value is automatically encrypted;
- that native code needs no OS isolation;
- that every backend has feature parity; or
- universal performance superiority over LLVM, Rust, Wasm, or another runtime.

The trusted computing base still includes the compiler admission path, artifact
verifier, runtime engine or native loader, policy roots, provider
implementations, key custody, and operating-system isolation. The current
machine-readable claims and their residual risks live in
[`lang/safety-claims.edn`](lang/safety-claims.edn).

## Architecture

The repositories are separated so that a language claim can be reviewed
independently from the code that implements or operates it.

| Layer | Responsibility | Authority |
|---|---|---|
| Language | Grammar, semantics, effects, CLI contract, conformance, safety claims | this repository, `kotoba-lang/kotoba-lang` |
| Compiler | Elaboration, type/effect checking, checked KIR, qualified target emission | [`kotoba-lang/amu`](https://github.com/kotoba-lang/amu) |
| Implementation | Installable CLI, host integrations, providers, and integration evidence | [`kotoba-lang/kotoba`](https://github.com/kotoba-lang/kotoba) |
| Tender | Artifact admission, capability binding, runtime limits, and receipts | [`kotoba-lang/kototama`](https://github.com/kotoba-lang/kototama) |
| Native path | Machine-code backends, KEXE verification, supervised loading | [`kotoba-lang/kotoba-native`](https://github.com/kotoba-lang/kotoba-native) and `tender-native` |
| Data plane | Persistent Datalog and content-addressed application state | [`kotoba-lang/kotobase`](https://github.com/kotoba-lang/kotobase) |
| Fleet | Hosting, placement, deployment, and operational control | [`kotoba-lang/murakumo`](https://github.com/kotoba-lang/murakumo) |

These names describe ownership boundaries, not a requirement that an
application developer understand every repository before writing Kotoba.

## Proof, with the boundary attached

- The language grammar, surface status, capability catalog, safety claims, CLI,
  and conformance suite are machine-readable in this repository.
- Positive and negative fixtures exercise both what the profile accepts and
  what it must reject.
- Checked KIR is shared by qualified portable and native target paths; backend
  coverage is reported per target rather than assumed.
- The wider Kotoba stack currently runs **33 inference cores for internal
  production dogfooding**. This is evidence that the team operates its own
  stack; it is **not customer traction, paid adoption, or revenue**.

See [`docs/maturity.md`](docs/maturity.md) for maturity by axis and
[`docs/README.md`](docs/README.md) for the documentation routes. Contract-stage
labels do not imply ecosystem, adoption, release, or production-SLO maturity.

## Install

The maintained entry is **`amu`** (`v0.1.0-preview.3`, SHA-256 checksums only,
unsigned, not notarized). It runs on **Apple Silicon macOS** and **x86_64 Linux**
only; there is no replacement for Intel Macs. See
[`https://kotoba-lang.org/install/`](https://kotoba-lang.org/install/) for full
steps, checksums, troubleshooting, and uninstall.

### Homebrew 7 (Apple Silicon macOS)

```sh
brew install kotoba-lang/kotoba/amu
```

Homebrew 6 users may need to trust the tap once:

```sh
brew tap kotoba-lang/kotoba
brew trust kotoba-lang/kotoba
```

### Tarball / Linux x86_64 (static ELF64)

Download the release archive and verify its SHA-256 from the
[Amu releases page](https://github.com/kotoba-lang/amu/releases) (or see the
[Amu README](https://github.com/kotoba-lang/amu#readme)).

### Legacy `kotoba` CLI (v0.7, Passkey identity workflows)

The older `kotoba` CLI (`v0.7.3`, `darwin-arm64`) is still referenced by some
identity and package documents below, but new programs should use `amu`:

```sh
git clone https://github.com/kotoba-lang/kotoba.git
cd kotoba
bin/kotoba-clj check --kind cli-contract --json
```

### Web3-first identity

The public identity command starts with a chain-neutral Kotoba principal and a
Passkey/WebAuthn controller. An EVM smart account is an explicit CAIP-10 link,
verified with ERC-1271 or ERC-6492 when counterfactual; it is not the principal.
The CLI never asks for or prints a private key, and a verified login still needs
an explicitly scoped capability before an agent can act.

```sh
kotoba id new --rp-id itonami.cloud
# urn:kotoba:principal:<random id> + Passkey registration plan

kotoba id new --rp-id itonami.cloud \
  --account eip155:8453:0xA00366234D29d4F882088048c0B2fa0dB7302D4E \
  --account eip155:1:0xA00366234D29d4F882088048c0B2fa0dB7302D4E
```

Base is useful for Murakumo settlement, but is never selected implicitly. A
legacy EVM address can still be described as a linked account by supplying its
chain explicitly: `kotoba id account --address 0x… --chain-id 8453`.

## Source contract

- `.kotoba` is canonical Kotoba component source.
- `.cljc` is portable Clojure-family source and may use a `:kotoba` reader
  branch.
- `.cljk` is CLJ Kotoba source: input sugar that must mint the same Definition
  CID as its pure `.kotoba` spelling. It is not a JVM target. The native route
  currently reads it in a lone `check` and in `definition-cids` only.
- `.clj` and `.cljs` keep their normal single-target meaning.
- The native route refuses `.clj`, `.cljc` and `.cljs`. They remain only as
  local reference oracles under a project-root `oracle/`.

Kotoba is not a promise that arbitrary JVM Clojure or ClojureScript programs
will run. The admitted grammar is
[`lang/guest-grammar.edn`](lang/guest-grammar.edn), current implementation and
intentional exclusions are in
[`lang/surface-status.edn`](lang/surface-status.edn), and fixtures live under
[`lang/conformance/`](lang/conformance/).

## Roadmap

The direction is intentionally incremental and fail-closed.

**Now**

- keep grammar, effect inference, checked KIR, target adapters, and public docs
  on one versioned contract;
- preserve deny-by-default host behavior and concrete resource scope;
- publish target-specific qualification rather than collapsing it into one
  maturity number; and
- improve the first-run path without widening the language surface.

**Next**

- close typed request/result and provider-conformance gaps for HTTP, storage,
  model, secret, and database capabilities;
- expand differential and adversarial conformance across qualified backends;
- strengthen signed artifact, revocation, receipt, and reproducible-release
  operations; and
- continue bounded native coverage only where the verifier and loader fail
  closed outside the supported slice.

**Later**

- widen production deployment only after independent provider, host-isolation,
  rollback, and soak evidence exists;
- grow the ecosystem through small declarative libraries whose effects remain
  inspectable; and
- keep unsupported ambient authority a non-goal rather than treating it as a
  compatibility backlog.

Roadmap items are not promises of shipped capability. Current status remains
authoritative in machine-readable contracts and qualification evidence.

### Workstreams and tracking

Each row maps a direction above to the issues that track it. The links point
to the internal Linear workspace and are not publicly readable; status lives
there and is not repeated here. Awai Network applications built on Kotoba are
tracked on the [Awai Network roadmap](https://awai.network/network/roadmap/).

**Language and compiler (Amu selfhost)**

| Work | Tracking |
|---|---|
| Compiler and runtime core on the selfhost path only | [KOTOBA-13](https://linear.app/kotobalabs/issue/KOTOBA-13), [KOTOBA-174](https://linear.app/kotobalabs/issue/KOTOBA-174) |
| Static targets, f64 admission, plain-emitter flattening | [KOTOBA-161](https://linear.app/kotobalabs/issue/KOTOBA-161), [KOTOBA-168](https://linear.app/kotobalabs/issue/KOTOBA-168) |
| Descriptor flags and native CI receipts, source-locked static ELF | [KOTOBA-157](https://linear.app/kotobalabs/issue/KOTOBA-157), [KOTOBA-166](https://linear.app/kotobalabs/issue/KOTOBA-166) |
| Reader and interpreter surface gaps | [KOTOBA-153](https://linear.app/kotobalabs/issue/KOTOBA-153), [KOTOBA-47](https://linear.app/kotobalabs/issue/KOTOBA-47), [KOTOBA-48](https://linear.app/kotobalabs/issue/KOTOBA-48) |
| CLJK/EDN input sugar equivalence and native definition CIDs | [JUN-579](https://linear.app/kotobalabs/issue/JUN-579), [JUN-582](https://linear.app/kotobalabs/issue/JUN-582), [JUN-588](https://linear.app/kotobalabs/issue/JUN-588) |
| Pure Kotoba form, core semantics, Wasm/JS gaps, IPLD within selfhost reach | [JUN-950](https://linear.app/kotobalabs/issue/JUN-950), [JUN-951](https://linear.app/kotobalabs/issue/JUN-951), [JUN-952](https://linear.app/kotobalabs/issue/JUN-952), [JUN-962](https://linear.app/kotobalabs/issue/JUN-962) |
| Native compiler gaps and crashes (records, typed maps, sets, large inputs, macOS ARM arguments, non-ASCII strings) | [JUN-651](https://linear.app/kotobalabs/issue/JUN-651), [JUN-733](https://linear.app/kotobalabs/issue/JUN-733), [JUN-735](https://linear.app/kotobalabs/issue/JUN-735), [JUN-754](https://linear.app/kotobalabs/issue/JUN-754), [JUN-743](https://linear.app/kotobalabs/issue/JUN-743), [JUN-781](https://linear.app/kotobalabs/issue/JUN-781), [JUN-934](https://linear.app/kotobalabs/issue/JUN-934), [JUN-589](https://linear.app/kotobalabs/issue/JUN-589) |
| Native JS output, wasm32-browser target, x86 multi-module CLI | [JUN-706](https://linear.app/kotobalabs/issue/JUN-706), [JUN-353](https://linear.app/kotobalabs/issue/JUN-353), [JUN-384](https://linear.app/kotobalabs/issue/JUN-384) |
| Multi-language compilation and common VM, inference-first spec, 99% hardware coverage | [JUN-792](https://linear.app/kotobalabs/issue/JUN-792), [JUN-804](https://linear.app/kotobalabs/issue/JUN-804), [JUN-889](https://linear.app/kotobalabs/issue/JUN-889) |
| Static runtime wires: spawn and TCP, clock, capability refusals, scoped fs, unlink, macOS TCP | [JUN-292](https://linear.app/kotobalabs/issue/JUN-292), [JUN-360](https://linear.app/kotobalabs/issue/JUN-360), [JUN-364](https://linear.app/kotobalabs/issue/JUN-364), [JUN-752](https://linear.app/kotobalabs/issue/JUN-752), [JUN-758](https://linear.app/kotobalabs/issue/JUN-758), [JUN-817](https://linear.app/kotobalabs/issue/JUN-817) |
| GPU vendor dispatch and Cortex-M bare-metal output | [JUN-85](https://linear.app/kotobalabs/issue/JUN-85), [JUN-499](https://linear.app/kotobalabs/issue/JUN-499), [JUN-500](https://linear.app/kotobalabs/issue/JUN-500) |

**kotoba-lang.org on the selfhost toolchain**

| Work | Tracking |
|---|---|
| Generate and verify the whole site with Amu selfhost | [KOTOBA-160](https://linear.app/kotobalabs/issue/KOTOBA-160), [KOTOBA-179](https://linear.app/kotobalabs/issue/KOTOBA-179) |
| Measurement scripts, Play and per-operation consent | [KOTOBA-164](https://linear.app/kotobalabs/issue/KOTOBA-164) |
| Real GUI and app screens on the AIUEOS page | [KOTOBA-167](https://linear.app/kotobalabs/issue/KOTOBA-167) |
| Top page relabel and benchmark follow-ups | [JUN-573](https://linear.app/kotobalabs/issue/JUN-573), [JUN-580](https://linear.app/kotobalabs/issue/JUN-580) |

**First run and continued use**

| Work | Tracking |
|---|---|
| Qualified first-run starter and 20 external successes | [KOTOBA-154](https://linear.app/kotobalabs/issue/KOTOBA-154), [KOTOBA-162](https://linear.app/kotobalabs/issue/KOTOBA-162) |
| Isolated QEMU trial of the AIUEOS Lisp Machine with 5 people | [KOTOBA-155](https://linear.app/kotobalabs/issue/KOTOBA-155) |
| Articles and demos that lead to trials; targets and positioning | [KOTOBA-106](https://linear.app/kotobalabs/issue/KOTOBA-106), [KOTOBA-104](https://linear.app/kotobalabs/issue/KOTOBA-104) |
| Trial cohorts, D7/D30 retention and outside contributions | [KOTOBA-108](https://linear.app/kotobalabs/issue/KOTOBA-108), [KOTOBA-156](https://linear.app/kotobalabs/issue/KOTOBA-156) |
| Organizational evaluation and embedding | [KOTOBA-107](https://linear.app/kotobalabs/issue/KOTOBA-107) |

**CI and release**

| Work | Tracking |
|---|---|
| Fast native CDCI, merge queue, pin regeneration, ephemeral runners | [JUN-332](https://linear.app/kotobalabs/issue/JUN-332), [JUN-358](https://linear.app/kotobalabs/issue/JUN-358), [JUN-629](https://linear.app/kotobalabs/issue/JUN-629), [JUN-631](https://linear.app/kotobalabs/issue/JUN-631), [JUN-818](https://linear.app/kotobalabs/issue/JUN-818), [JUN-759](https://linear.app/kotobalabs/issue/JUN-759), [JUN-852](https://linear.app/kotobalabs/issue/JUN-852), [JUN-1013](https://linear.app/kotobalabs/issue/JUN-1013), [JUN-945](https://linear.app/kotobalabs/issue/JUN-945) |
| Python gates to Basilisp, native gates without the JVM, landing restored selfhost slices | [JUN-974](https://linear.app/kotobalabs/issue/JUN-974), [JUN-506](https://linear.app/kotobalabs/issue/JUN-506), [JUN-280](https://linear.app/kotobalabs/issue/JUN-280), [JUN-532](https://linear.app/kotobalabs/issue/JUN-532) |
| Native replacements for the removed hosted CLI and tooling | [JUN-829](https://linear.app/kotobalabs/issue/JUN-829) |

**Performance evidence**

| Work | Tracking |
|---|---|
| Correctness-qualified same-host benchmarks and Embench workloads | [KOTOBA-138](https://linear.app/kotobalabs/issue/KOTOBA-138), [KOTOBA-140](https://linear.app/kotobalabs/issue/KOTOBA-140), [KOTOBA-144](https://linear.app/kotobalabs/issue/KOTOBA-144), [KOTOBA-152](https://linear.app/kotobalabs/issue/KOTOBA-152) |
| One-command reproduction kit and independent reruns | [KOTOBA-141](https://linear.app/kotobalabs/issue/KOTOBA-141), [KOTOBA-142](https://linear.app/kotobalabs/issue/KOTOBA-142), [KOTOBA-143](https://linear.app/kotobalabs/issue/KOTOBA-143) |
| Benchmarks Game, OpenBenchmarking, Embench upstream review, SPEC | [KOTOBA-121](https://linear.app/kotobalabs/issue/KOTOBA-121), [KOTOBA-123](https://linear.app/kotobalabs/issue/KOTOBA-123), [KOTOBA-119](https://linear.app/kotobalabs/issue/KOTOBA-119), [KOTOBA-122](https://linear.app/kotobalabs/issue/KOTOBA-122) |

**Community**

| Work | Tracking |
|---|---|
| Evidence-gated submissions (awesome lists, ELS and FOSDEM 2027) | [KOTOBA-118](https://linear.app/kotobalabs/issue/KOTOBA-118), [KOTOBA-120](https://linear.app/kotobalabs/issue/KOTOBA-120) |
| CNCF Sandbox fit assessment | [KOTOBA-116](https://linear.app/kotobalabs/issue/KOTOBA-116) |
| Reddit awareness ads for Kotoba and Amu | [JUN-760](https://linear.app/kotobalabs/issue/JUN-760) |

**Browser targets**

| Work | Tracking |
|---|---|
| Kotoba forms to browser artifacts: target decision, compiler, Shinkansen binding, Kumade pilot, qualification | [KOTOBA-127](https://linear.app/kotobalabs/issue/KOTOBA-127), [KOTOBA-128](https://linear.app/kotobalabs/issue/KOTOBA-128), [KOTOBA-129](https://linear.app/kotobalabs/issue/KOTOBA-129), [KOTOBA-130](https://linear.app/kotobalabs/issue/KOTOBA-130), [KOTOBA-131](https://linear.app/kotobalabs/issue/KOTOBA-131), [KOTOBA-132](https://linear.app/kotobalabs/issue/KOTOBA-132), [KOTOBA-133](https://linear.app/kotobalabs/issue/KOTOBA-133) |
| Independent review of the shared client runtime broker | [KOTOBA-159](https://linear.app/kotobalabs/issue/KOTOBA-159) |

**Kotoba browser**

| Work | Tracking |
|---|---|
| Plan and phases 1–5: scope ADR, conformance scores, web layer, WebExtensions, shell | [KOTOBA-146](https://linear.app/kotobalabs/issue/KOTOBA-146), [KOTOBA-147](https://linear.app/kotobalabs/issue/KOTOBA-147), [KOTOBA-148](https://linear.app/kotobalabs/issue/KOTOBA-148), [KOTOBA-149](https://linear.app/kotobalabs/issue/KOTOBA-149), [KOTOBA-150](https://linear.app/kotobalabs/issue/KOTOBA-150), [KOTOBA-151](https://linear.app/kotobalabs/issue/KOTOBA-151) |
| Dapp delivery and consent, origin isolation and updates, product acceptance | [KOTOBA-176](https://linear.app/kotobalabs/issue/KOTOBA-176), [KOTOBA-177](https://linear.app/kotobalabs/issue/KOTOBA-177), [KOTOBA-178](https://linear.app/kotobalabs/issue/KOTOBA-178) |

**Library and OS integration**

| Work | Tracking |
|---|---|
| Consolidate library repositories into kotoba-lang/kotoba lib/ | [JUN-380](https://linear.app/kotobalabs/issue/JUN-380) |
| Native SQLite engine for selfhost consumers | [JUN-768](https://linear.app/kotobalabs/issue/JUN-768) |
| AIUEOS, Kototama and Amu integration gaps (P0/P1) | [JUN-1025](https://linear.app/kotobalabs/issue/JUN-1025), [JUN-1026](https://linear.app/kotobalabs/issue/JUN-1026), [JUN-1027](https://linear.app/kotobalabs/issue/JUN-1027), [JUN-1028](https://linear.app/kotobalabs/issue/JUN-1028), [JUN-1029](https://linear.app/kotobalabs/issue/JUN-1029), [JUN-1030](https://linear.app/kotobalabs/issue/JUN-1030), [JUN-1031](https://linear.app/kotobalabs/issue/JUN-1031) |
| kami engine onto Kotoba/Amu and its upstream ports | [JUN-639](https://linear.app/kotobalabs/issue/JUN-639), [JUN-718](https://linear.app/kotobalabs/issue/JUN-718), [JUN-719](https://linear.app/kotobalabs/issue/JUN-719), [JUN-720](https://linear.app/kotobalabs/issue/JUN-720), [JUN-721](https://linear.app/kotobalabs/issue/JUN-721) |
| Kotoba FS (WNFS-compatible) / Disk Format & L1–L5 research | [KOTOBA-992](https://linear.app/kotobalabs/issue/KOTOBA-992), [KOTOBA-993](https://linear.app/kotobalabs/issue/KOTOBA-993), [KOTOBA-1001](https://linear.app/kotobalabs/issue/KOTOBA-1001)–[KOTOBA-1005](https://linear.app/kotobalabs/issue/KOTOBA-1005) |

**re-disasm**

| Work | Tracking |
|---|---|
| Selfhost build path and typed-KIR decompiler research | [KOTOBA-46](https://linear.app/kotobalabs/issue/KOTOBA-46), [KOTOBA-50](https://linear.app/kotobalabs/issue/KOTOBA-50) |

## Documentation

- [Getting started](docs/getting-started.md)
- [Localized GitHub start paths](docs/i18n/README.md)
- [Documentation map](docs/README.md)
- [Language surface status](lang/surface-status.edn)
- [Safety claims and residual risks](lang/safety-claims.edn)
- [Capability semantics](lang/capability-semantics.edn)
- [Component role model](lang/component-role-model.edn)
- [Bundled dotted-ID source imports](docs/library-source-import.md)
- [Naming, Lisp punctuation, field paths, subjects and whitespace](docs/lang/naming.md)
- [Library publication authority](lang/library-publication.edn)
- [Public library catalog](https://kotoba-lang.org/libraries/)
- [Kotoba extension registry: skills and MCP](https://github.com/kotoba-lang/kotoba/tree/main/lib/kotoba.kotobaRegistry)
- [Extension registry ownership and consumption](docs/adr/ADR-kotoba-extension-registry-reference.md)
- [Maturity by axis](docs/maturity.md)
- [Disk format / filesystem / L1–L5 research & empirical benchmarks (2026-12-01)](docs/disk-format-filesystem-research-20261201.md) ([public page EN](https://kotoba-lang.org/research/disk-format-filesystem-20261201/), [JA](https://kotoba-lang.org/ja/research/disk-format-filesystem-20261201/), [evidence E1–E4](docs/evidence/disk-format-research-20261201/README.md))
- [Architecture decisions](docs/adr/)

## Verify this repository

```sh
kbb -M:test
kbb --backend sci scripts/check-docs.cljk
bb scripts/check-cli-contract.bb lang/cli.edn
bb scripts/check-capability-values.bb
bb scripts/check-legacy-runtime-absence.bb
```

This repository is the CLJC/EDN language authority. Native, JVM, Node, or other
launchers are adapters and must not define independent language or CLI
semantics.

The neutral execution / Component profile API split is implemented; see
[the implementation report](docs/stack-architecture-target-neutral-report.md).
Core contracts, target profiles, legacy v1 compatibility and runtime qualification
have separate entrypoints and evidence.

See [target v2 issuance/admission](docs/execution-v2-migration.md) for canonical bindings, fresh invocations, durable lease consumption and per-host evidence.
