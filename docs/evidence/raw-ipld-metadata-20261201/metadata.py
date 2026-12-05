"""Synthetic metadata index oracle, independent of the Kotoba storage runtime."""
import json
import sqlite3
import statistics
import time

db = sqlite3.connect(":memory:")
db.execute("CREATE TABLE file(dir INTEGER, name TEXT, kind INTEGER, mtime INTEGER, size INTEGER)")
db.executemany("INSERT INTO file VALUES (?, ?, ?, ?, ?)", (
    (i // 500, f"f{i:06d}.txt", i % 5, i, 1024) for i in range(10_000)
))
query = "SELECT dir, name, mtime, size FROM file WHERE kind=? AND mtime>=? ORDER BY mtime"
path = "SELECT size FROM file WHERE dir=? AND name=?"
wanted = [(i // 500, f"f{i:06d}.txt", i, 1024) for i in range(9502, 10_000, 5)]
paths = [(i // 500, f"f{i:06d}.txt") for i in range(0, 10_000, 10)]

def measure(action):
    action()
    samples = []
    for _ in range(7):
        start = time.perf_counter_ns()
        action()
        samples.append((time.perf_counter_ns() - start) / 1e6)
    return {"samples_ms": samples, "median_ms": statistics.median(samples)}

def filtered():
    assert db.execute(query, (2, 9500)).fetchall() == wanted

def stat_lookups():
    for key in paths:
        assert db.execute(path, key).fetchone() == (1024,)

def observe():
    return {
        "query_plan": db.execute("EXPLAIN QUERY PLAN " + query, (2, 9500)).fetchall(),
        "path_plan": db.execute("EXPLAIN QUERY PLAN " + path, paths[0]).fetchall(),
        "filter_100_ms": measure(filtered),
        "lookup_1000_ms": measure(stat_lookups),
    }

scan = observe()
db.execute("CREATE INDEX filter_key ON file(kind, mtime, dir, name, size)")
db.execute("CREATE UNIQUE INDEX directory_entry ON file(dir, name)")
indexed = observe()
print(json.dumps({"count": 10000, "sqlite": sqlite3.sqlite_version,
                  "scan": scan, "indexed": indexed}, indent=2))
