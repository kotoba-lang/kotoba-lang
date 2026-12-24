"""Give a model a guide and small tasks, then compile and run what it writes.

Uses any server with an OpenAI-compatible /chat/completions endpoint:
  python3 run.py --endpoint URL --model NAME --guide ../../site/assets/agent-quickstart.md \
                 --tasks tasks/set-b.json --amu amu --out out/

A task counts as correct when `amu run` prints exactly the expected text, then 0 (the value of main).
Score files that already exist, without a model:  python3 run.py --score DIR --tasks tasks/set-b.json --amu amu
"""
import argparse, concurrent.futures, json, os, re, subprocess, sys, urllib.request

SYSTEM = ("You write programs in Kotoba, a Lisp that you do not know yet. Everything you need is in this guide:\n\n"
          "<guide>\n%s\n</guide>\n\nReply with exactly one complete Kotoba source file in one fenced code block and nothing else. "
          "It is checked with `amu check FILE.kotoba` and run with `amu run FILE.kotoba`. Print only what the task asks for. "
          "main must return 0.")


def run(*command):
    try:
        p = subprocess.run(command, capture_output=True, text=True, errors="replace", timeout=60)
        return p.returncode, p.stdout, p.stderr
    except subprocess.TimeoutExpired:
        return 124, "", "stopped after 60 s"


def judge(amu, path, expected):
    code, out, err = run(amu, "check", path)
    if code:
        return False, False, "amu check failed:\n" + (out + err)[:900]
    code, out, err = run(amu, "run", path)
    return True, out == expected + "0\n", (
        "It compiles. Running it printed:\n%s%s\nExpected exactly:\n%s(followed by the line 0, which is main's result)."
        % (out[:800], err[:400], expected))


def ask(a, messages):
    body = {"model": a.model, "messages": messages, "temperature": a.temperature, "max_tokens": a.max_tokens}
    if a.reasoning:
        body["reasoning_effort"] = a.reasoning
    headers = {"Content-Type": "application/json"}
    if os.environ.get("API_KEY"):
        headers["Authorization"] = "Bearer " + os.environ["API_KEY"]
    request = urllib.request.Request(a.endpoint.rstrip("/") + "/chat/completions", json.dumps(body).encode(), headers)
    with urllib.request.urlopen(request, timeout=300) as response:
        return json.load(response)["choices"][0]["message"].get("content") or ""


def one(a, guide, task, sample):
    messages = [{"role": "system", "content": SYSTEM % guide}, {"role": "user", "content": task["prompt"]}]
    log = []
    for attempt in range(1, a.tries + 1):
        reply = ask(a, messages)
        blocks = re.findall(r"```[a-zA-Z]*\n(.*?)```", reply, re.S)
        path = os.path.join(a.out, "%s-%d-%d.kotoba" % (task["id"], sample, attempt))
        with open(path, "w") as f:
            f.write(max(blocks, key=len) if blocks else reply)
        compiles, correct, feedback = judge(a.amu, path, task["out"])
        log.append({"attempt": attempt, "compiles": compiles, "correct": correct})
        if correct:
            break
        messages += [{"role": "assistant", "content": reply},
                     {"role": "user", "content": feedback + "\nFix the program. Reply with the whole file again."}]
    return {"task": task["id"], "sample": sample, "attempts": log}


def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("--tasks", required=True)
    p.add_argument("--amu", default="amu")
    p.add_argument("--score")
    p.add_argument("--endpoint")
    p.add_argument("--model")
    p.add_argument("--guide")
    p.add_argument("--out", default="out")
    p.add_argument("--samples", type=int, default=3)
    p.add_argument("--tries", type=int, default=3)
    p.add_argument("--temperature", type=float, default=0.4)
    p.add_argument("--max-tokens", type=int, default=2500)
    p.add_argument("--reasoning")
    a = p.parse_args()
    tasks = json.load(open(a.tasks))
    if a.score:
        good = 0
        for task in tasks:
            compiles, correct, _ = judge(a.amu, os.path.join(a.score, task["id"] + ".kotoba"), task["out"])
            good += correct
            print("%-12s %s" % (task["id"], "correct" if correct else "compiles, wrong output" if compiles else "does not compile"))
        print("correct: %d of %d" % (good, len(tasks)))
        return 0 if good == len(tasks) else 1
    if not (a.endpoint and a.model and a.guide):
        p.error("--endpoint, --model and --guide are needed to ask a model")
    os.makedirs(a.out, exist_ok=True)
    guide = open(a.guide).read()
    jobs = [(a, guide, t, s) for t in tasks for s in range(a.samples)]
    with concurrent.futures.ThreadPoolExecutor(5) as pool:
        results = list(pool.map(lambda j: one(*j), jobs))
    json.dump(results, open(os.path.join(a.out, "result.json"), "w"), indent=1)
    first = [r["attempts"][0] for r in results]
    print("runs %d; first reply compiles %d, correct %d; correct within %d replies %d" % (
        len(results), sum(x["compiles"] for x in first), sum(x["correct"] for x in first), a.tries,
        sum(r["attempts"][-1]["correct"] for r in results)))
    return 0


if __name__ == "__main__":
    sys.exit(main())
