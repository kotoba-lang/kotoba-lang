# Getting started with Kotoba

Kotoba is a small, statically typed Lisp. Its compiler, `amu`, makes native programs and WebAssembly, without a C compiler, a JVM or a separate runtime. It is a preview: the binaries are not signed, and names and syntax can still change.

## Try it without installing anything

- [Edit and run a program in your browser](https://kotoba-lang.org/play/)
- [19 short lessons](https://kotoba-lang.org/tour/), each with a program you can change

The programs run on your own machine, inside the page. Your code is not sent to a server.

## Install

macOS on Apple silicon, with Homebrew:

```sh
brew install kotoba-lang/kotoba/amu
```

Homebrew 6 stops with `Refusing to load formula … from untrusted tap`. In that case run these two lines first:

```sh
brew tap kotoba-lang/kotoba
brew trust kotoba-lang/kotoba
```

For Linux (x86-64), or without Homebrew, download the 2 MB archive as described in the [Amu README](https://github.com/kotoba-lang/amu#readme) and check its SHA-256.

## Write and run a program

Save this as `hello.kotoba`:

```clojure
(ns hello (:export [main]))

(defn main [] :i64
  (+ 40 2))
```

```sh
amu check hello.kotoba      # finds mistakes without running anything
amu run hello.kotoba        # prints 42
amu compile hello.kotoba -o hello
./hello                     # prints 42
```

If something is wrong, `amu check` shows the line and what it expected. `(+ 40 true)` is refused, because `true` is not a number.

## Permissions

A program cannot reach files, the network or the clock on its own. It asks the host, and the host decides. A program that asks for something it was not granted stops with an error. This holds for code you wrote, code you downloaded and code an AI wrote for you. [More about permissions](lang/capability-values.md).

## Next

- [Quick start for coding agents](https://kotoba-lang.org/agent-quickstart.md): the rules, types and operations on one page. It is useful for people too
- [Language reference](reference/language.md) and [tooling reference](reference/tooling.md)
- [Compiler, releases and benchmarks](https://github.com/kotoba-lang/amu)

## The older `kotoba` command

Earlier versions of this page used a command called `kotoba` (v0.7). It is a different program with other options, and it does not contain the changes described here. Use `amu` for new programs. The translated versions of this page still describe the older command:
[Bahasa Indonesia](i18n/id/getting-started.md) ·
[Basa Jawa](i18n/jv/getting-started.md) ·
[Basa Sunda](i18n/su/getting-started.md) ·
[Español](i18n/es/getting-started.md) ·
[עברית](i18n/he/getting-started.md) ·
[한국어](i18n/ko/getting-started.md) ·
[Italiano](i18n/it/getting-started.md) ·
[العربية](i18n/ar/getting-started.md) ·
[الدارجة المغربية](i18n/ar-MA/getting-started.md) ·
[المصرية](i18n/arz/getting-started.md) ·
[Deutsch](i18n/de/getting-started.md)
