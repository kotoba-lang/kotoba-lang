# Can a model write Kotoba from one page?

Language models have seen very little Kotoba. A coding agent that wants to use it has to learn the language from our documentation. This folder measures how well that works, and it is how we check a change to [`agent-quickstart.md`](../../site/assets/agent-quickstart.md).

## Result (25 December 2026)

20 small tasks: loops, text, sorting, records, maps, floating point, a calculator for reverse Polish notation and others (sets A and B). Six tasks with thousands of elements, for example sorting 50,000 numbers or counting the primes below 2,000,000 (set C). Each task was written down with its exact expected output.

| Model | Guide | First program compiles | First program correct | Correct within 3 tries |
|---|---|---|---|---|
| Claude Haiku 5.5, one program per task, never compiled anything | old pages | 0 of 20 | 0 of 20 | not tried |
| Claude Haiku 5.5, one program per task, never compiled anything | new page, first version (sets A and B) | 20 of 20 | 20 of 20 | not needed |
| Claude Haiku 5.5, one program per task, never compiled anything | new page, second version (sets A, B and C) | 26 of 26 | 26 of 26 | not needed |
| Qwen4-35B-A3B, three programs per task, sees the compiler's errors | old pages | 0 of 60 | 0 of 60 | 0 of 60 |
| Qwen4-35B-A3B, three programs per task, sees the compiler's errors | new page, first version | 39 of 60 | 20 of 60 | 42 of 60 |

With reasoning set to medium, Qwen on task set B: 22 of 30 compile, 18 of 30 correct, 23 of 30 correct within three tries.

"Old pages" are `agent-quickstart.md` and `llms-full.txt` as published on 24 December 2026. They described an older command, `kotoba` v0.7, and showed almost no syntax. So the first rows show that the old pages were of no use for `amu`; they do not show that the models are bad at it.

## What this does not show

- The tasks are small: the saved programs have 12 to 59 lines. Larger programs were not measured.
- Claude Haiku wrote each program once. Another run can give another number.
- The wording of the guide was improved after a first run with task set A. Set B was written before that change and was not used to change the guide.
- The second version adds the section "Thousands of elements" and answers to questions that the model asked after an earlier run of the same 26 tasks. That earlier run also had 26 of 26. Its programs are not in this folder.
- Many of the remaining Qwen failures are ordinary mistakes: a condition the wrong way round, a loop that does not end, a missing parenthesis.

## Run it again

Check the saved programs. No model is needed:

```sh
python3 run.py --score programs/new-guide --tasks tasks/set-a.json --amu amu
python3 run.py --score programs/new-guide --tasks tasks/set-b.json --amu amu
for set in a b c; do python3 run.py --score programs/new-guide-2 --tasks tasks/set-$set.json --amu amu; done
```

Ask a model, through any server with an OpenAI-compatible interface:

```sh
python3 run.py --endpoint https://example.com/v1 --model NAME \
  --guide ../../site/assets/agent-quickstart.md --tasks tasks/set-b.json --out out
```

The Claude Haiku runs used Claude Code. The model was told to read only the guide and the task list, to write one file per task, and to run no command.

## Versions

| Item | Value |
|---|---|
| Compiler | `amu` v0.1.0-preview.2 release candidate (commit `d30349ecafcc`), macOS arm64. The programs in `new-guide-2` were also run on Linux x86-64 (`f220754bf`): 26 of 26 |
| New guide, first version, SHA-256 | `7e083cd59fd9a41d2cd41ba0da50146bb3eecec8cd6b47a5cc63b5f19e906cf6` |
| New guide, second version, SHA-256 | `afcc165a80139414c0d038b01cafb838c3eaec5923fd4daaba6187e085c5a183`. The two sentences about `def` in rule 1 were added after the run |
| Old pages, joined, SHA-256 | `55cdee5286685fc829f62857789625b7a9bd0c65c95e20d6ab0a8b34d1ac3769` |
| Task set A, SHA-256 | `a0034081482925246f035d598c7a2a09a3edff52fdb4ace4f447d6c68fb37e91` |
| Task set B, SHA-256 | `7a5d343d00db1e245beb4c763893528f5b13c7f2b364d3cee95ca85285e8414c` |
| Task set C, SHA-256 | `e4bc86a55a5d9abfe0f758f92b5f57c750cde95eac31ed7e8f7cc2e53bc21de3` |

Files: `tasks/` (tasks and expected output), `programs/` (every Claude Haiku program), `results/` (every Qwen run), `run.py`.
