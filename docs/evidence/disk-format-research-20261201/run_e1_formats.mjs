#!/usr/bin/env node
import { createHash } from 'node:crypto';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import { zstdCompressSync, zstdDecompressSync } from 'node:zlib';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '../../..');
const tmpDir = path.join(repoRoot, '.agent-output/exp-tmp/e1');
fs.mkdirSync(tmpDir, { recursive: true });

const CATEGORIES = ['sensor', 'device', 'event', 'metric', 'document', 'invoice', 'route', 'policy', 'alert', 'config'];

function makeRng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(1664525, s) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function medianStats(vals) {
  const s = [...vals].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  const median = s.length % 2 === 1 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
  const r = (x) => Number(x.toFixed(3));
  return { median_ms: r(median), min_ms: r(s[0]), max_ms: r(s[s.length - 1]), runs: vals.map(r) };
}

function measure3(fn) {
  const times = [];
  let last;
  for (let i = 0; i < 3; i++) {
    const t0 = performance.now();
    last = fn();
    times.push(performance.now() - t0);
  }
  return { stats: medianStats(times), value: last };
}

function generateDataset(n) {
  const rng = makeRng(20261201 + n);
  const columns = [
    { name: 'id', type: 'string' },
    { name: 'name', type: 'string' },
    { name: 'category', type: 'string' },
    { name: 'active', type: 'boolean' },
    { name: 'score', type: 'integer' },
    { name: 'parent_id', type: 'string' },
    { name: 'updated_at', type: 'integer' },
  ];
  const rows = [];
  for (let i = 0; i < n; i++) {
    const pad = String(i).padStart(6, '0');
    const cat = CATEGORIES[i % CATEGORIES.length];
    const active = rng() < 0.5;
    const score = Math.floor(rng() * 10000);
    const parentIdx = i === 0 ? 0 : Math.floor(rng() * i);
    const parentId = `ent_${String(parentIdx).padStart(6, '0')}`;
    const updatedAt = 1764500000 + i * 60;
    rows.push({
      id: `ent_${pad}`,
      name: `Entity ${cat} ${i}`,
      category: cat,
      active,
      score,
      parent_id: parentId,
      updated_at: updatedAt,
    });
  }
  return { columns, rows };
}

function csvCell(v) {
  const s = String(v);
  return /[,"\r\n]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s;
}

function toCsv(table) {
  const names = table.columns.map((c) => c.name);
  const lines = [names.join(',')];
  for (const r of table.rows) {
    lines.push(names.map((k) => csvCell(r[k])).join(','));
  }
  return lines.join('\r\n') + '\r\n';
}

function toTurtle(table) {
  const lines = ['@prefix ex: <https://kotoba-lang.org/vocab/e1#> .', '@prefix xsd: <http://www.w3.org/2001/XMLSchema#> .', ''];
  for (const r of table.rows) {
    lines.push(
      `ex:${r.id} a ex:Entity ; ex:name ${JSON.stringify(r.name)} ; ex:category ${JSON.stringify(r.category)} ; ex:active ${r.active} ; ex:score ${r.score} ; ex:parent ex:${r.parent_id} ; ex:updatedAt ${r.updated_at} .`
    );
  }
  return lines.join('\n') + '\n';
}

function parseTurtleAndFilter(ttlText) {
  let count = 0;
  const lines = ttlText.split('\n');
  for (const line of lines) {
    if (!line.startsWith('ex:')) continue;
    if (line.includes('ex:category "sensor"') && line.includes('ex:active true')) {
      count++;
    }
  }
  return count;
}

function sha256Hex(buf) {
  return createHash('sha256').update(buf).digest('hex');
}

const sizes = [100, 1000, 10000];
const datasets = new Map();
const corpusHashes = {};

for (const n of sizes) {
  const table = generateDataset(n);
  datasets.set(n, table);
  const jsonStr = JSON.stringify(table);
  const jsonPath = path.join(tmpDir, `corpus-${n}.json`);
  fs.writeFileSync(jsonPath, jsonStr, 'utf8');
  corpusHashes[n] = sha256Hex(Buffer.from(jsonStr, 'utf8'));
}

// Run real awai-format Clojure (Babashka) runner
const awaiFormatSrc = '/Users/junkawasaki/github/network-awai/awai-format/src';
const awaiClj = path.join(__dirname, 'run_e1_awai.clj');
const awaiStdout = execFileSync('bb', ['--classpath', awaiFormatSrc, awaiClj, tmpDir], {
  encoding: 'utf8',
  maxBuffer: 64 * 1024 * 1024,
});
const awaiParsed = JSON.parse(awaiStdout);
const awaiByN = new Map(awaiParsed.results.map((r) => [r.n, r]));

const bySize = {};

for (const n of sizes) {
  const table = datasets.get(n);
  const jsonPath = path.join(tmpDir, `corpus-${n}.json`);
  const csvPath = path.join(tmpDir, `corpus-${n}.csv`);
  const ttlPath = path.join(tmpDir, `corpus-${n}.ttl`);
  const sqlitePath = path.join(tmpDir, `corpus-${n}.sqlite`);
  const parquetPath = path.join(tmpDir, `corpus-${n}.parquet`);
  const gitDir = path.join(tmpDir, `git-repo-${n}`);

  const groundTruth = table.rows.filter((r) => r.category === 'sensor' && r.active === true).length;

  // 1. Awai (.awai / chunked CARv2)
  const awaiInfo = awaiByN.get(n);
  const awaiFilePath = n === 10000 ? path.join(tmpDir, 'corpus-10000.chunked.carv2') : path.join(tmpDir, `corpus-${n}.awai`);
  const awaiBuf = fs.readFileSync(awaiFilePath);
  const awaiZstd = zstdCompressSync(awaiBuf);
  if (awaiInfo.matched_count !== groundTruth) {
    throw new Error(`Awai matched_count mismatch for N=${n}: ${awaiInfo.matched_count} vs ${groundTruth}`);
  }

  // 2. JSON
  const jsonWrite = measure3(() => {
    const s = JSON.stringify(table);
    fs.writeFileSync(jsonPath, s, 'utf8');
    return Buffer.byteLength(s, 'utf8');
  });
  const jsonZstdBytes = zstdCompressSync(fs.readFileSync(jsonPath)).length;
  const jsonQuery = measure3(() => {
    const parsed = JSON.parse(fs.readFileSync(jsonPath, 'utf8'));
    return parsed.rows.filter((r) => r.category === 'sensor' && r.active === true).length;
  });
  if (jsonQuery.value !== groundTruth) throw new Error('JSON query mismatch');

  // 3. CSV
  const csvWrite = measure3(() => {
    const s = toCsv(table);
    fs.writeFileSync(csvPath, s, 'utf8');
    return Buffer.byteLength(s, 'utf8');
  });
  const csvZstdBytes = zstdCompressSync(fs.readFileSync(csvPath)).length;
  const csvQuery = measure3(() => {
    const lines = fs.readFileSync(csvPath, 'utf8').trimEnd().split('\r\n');
    let hits = 0;
    for (let i = 1; i < lines.length; i++) {
      const parts = lines[i].split(',');
      if (parts[2] === 'sensor' && parts[3] === 'true') hits++;
    }
    return hits;
  });
  if (csvQuery.value !== groundTruth) throw new Error('CSV query mismatch');

  // 4. SQLite 3 (with B-tree index on (category, active) and id)
  const sqliteWrite = measure3(() => {
    for (const ext of ['', '-wal', '-shm']) {
      if (fs.existsSync(sqlitePath + ext)) fs.unlinkSync(sqlitePath + ext);
    }
    const db = new DatabaseSync(sqlitePath);
    db.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA synchronous = NORMAL;
      CREATE TABLE entities (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        category TEXT NOT NULL,
        active INTEGER NOT NULL,
        score INTEGER NOT NULL,
        parent_id TEXT NOT NULL,
        updated_at INTEGER NOT NULL
      );
    `);
    const stmt = db.prepare('INSERT INTO entities VALUES (?, ?, ?, ?, ?, ?, ?)');
    db.exec('BEGIN');
    for (const r of table.rows) {
      stmt.run(r.id, r.name, r.category, r.active ? 1 : 0, r.score, r.parent_id, r.updated_at);
    }
    db.exec('CREATE INDEX idx_cat_act ON entities (category, active);');
    db.exec('COMMIT');
    db.exec('PRAGMA wal_checkpoint(TRUNCATE);');
    db.close();
    return fs.statSync(sqlitePath).size;
  });
  const sqliteFullScan = measure3(() => {
    const db = new DatabaseSync(sqlitePath, { readOnly: true });
    const rows = db.prepare('SELECT id, name, category, active, score, parent_id, updated_at FROM entities').all();
    db.close();
    return rows.length;
  });
  const sqliteIndexedQuery = measure3(() => {
    const db = new DatabaseSync(sqlitePath, { readOnly: true });
    const row = db.prepare("SELECT count(*) AS c FROM entities WHERE category = 'sensor' AND active = 1").get();
    db.close();
    return row.c;
  });
  if (sqliteFullScan.value !== n || sqliteIndexedQuery.value !== groundTruth) {
    throw new Error('SQLite verification mismatch');
  }

  // 5. Apache Parquet (Zstd via DuckDB)
  const parquetWrite = measure3(() => {
    if (fs.existsSync(parquetPath)) fs.unlinkSync(parquetPath);
    execFileSync(
      'duckdb',
      [
        '-c',
        `COPY (SELECT id, name, category, active, score, parent_id, updated_at FROM read_csv('${csvPath}', header=true)) TO '${parquetPath}' (FORMAT PARQUET, COMPRESSION ZSTD);`,
      ],
      { stdio: 'pipe' }
    );
    return fs.statSync(parquetPath).size;
  });
  const parquetQuery = measure3(() => {
    const out = execFileSync(
      'duckdb',
      ['-json', '-c', `SELECT count(*) AS c FROM read_parquet('${parquetPath}') WHERE category = 'sensor' AND active = true;`],
      { encoding: 'utf8' }
    );
    const parsed = JSON.parse(out);
    return parsed[0].c;
  });
  if (Number(parquetQuery.value) !== groundTruth) throw new Error('Parquet query mismatch');

  // 6. RDF Turtle (.ttl)
  const ttlWrite = measure3(() => {
    const s = toTurtle(table);
    fs.writeFileSync(ttlPath, s, 'utf8');
    return Buffer.byteLength(s, 'utf8');
  });
  const ttlZstdBytes = zstdCompressSync(fs.readFileSync(ttlPath)).length;
  const ttlQuery = measure3(() => parseTurtleAndFilter(fs.readFileSync(ttlPath, 'utf8')));
  if (ttlQuery.value !== groundTruth) throw new Error('Turtle query mismatch');

  // 7. Git Packfile (.pack + .idx via git fast-import + repack)
  const gitWrite = measure3(() => {
    fs.rmSync(gitDir, { recursive: true, force: true });
    fs.mkdirSync(gitDir, { recursive: true });
    execFileSync('git', ['-C', gitDir, 'init', '-q']);
    // Store each row as a Git blob via fast-import, plus one tree & commit, then repack into .pack + .idx
    const chunks = [];
    chunks.push('commit refs/heads/main\n');
    chunks.push('committer Bench <bench@example.invalid> 1764500000 +0000\n');
    chunks.push('data 7\ninitial\n');
    for (const r of table.rows) {
      const blob = Buffer.from(JSON.stringify(r), 'utf8');
      chunks.push(`M 100644 inline rows/${r.id}.json\ndata ${blob.length}\n`);
      chunks.push(blob);
      chunks.push('\n');
    }
    chunks.push('\n');
    const input = Buffer.concat(chunks.map((c) => (typeof c === 'string' ? Buffer.from(c, 'utf8') : c)));
    execFileSync('git', ['-C', gitDir, 'fast-import', '--quiet'], { input });
    execFileSync('git', ['-C', gitDir, 'repack', '-adq']);
    const packDir = path.join(gitDir, '.git/objects/pack');
    const files = fs.readdirSync(packDir);
    const packFile = files.find((f) => f.endsWith('.pack'));
    const idxFile = files.find((f) => f.endsWith('.idx'));
    return {
      packBytes: fs.statSync(path.join(packDir, packFile)).size,
      idxBytes: fs.statSync(path.join(packDir, idxFile)).size,
      packName: packFile,
    };
  });
  const gitLookup = measure3(() => {
    const out = execFileSync('git', ['-C', gitDir, 'cat-file', '-p', 'main:rows/ent_000000.json'], { encoding: 'utf8' });
    return JSON.parse(out).id;
  });
  if (gitLookup.value !== 'ent_000000') throw new Error('Git lookup mismatch');

  bySize[n] = {
    n,
    corpus_json_sha256: corpusHashes[n],
    ground_truth_sensor_active_count: groundTruth,
    formats: {
      awai: {
        ...awaiInfo,
        zstd_bytes: awaiZstd.length,
        bytes_per_row: Number((awaiInfo.bytes / n).toFixed(2)),
        zstd_bytes_per_row: Number((awaiZstd.length / n).toFixed(2)),
      },
      json: {
        raw_bytes: jsonWrite.value,
        zstd_bytes: jsonZstdBytes,
        bytes_per_row: Number((jsonWrite.value / n).toFixed(2)),
        write: jsonWrite.stats,
        read_and_filter: jsonQuery.stats,
      },
      csv: {
        raw_bytes: csvWrite.value,
        zstd_bytes: csvZstdBytes,
        bytes_per_row: Number((csvWrite.value / n).toFixed(2)),
        write: csvWrite.stats,
        read_and_filter: csvQuery.stats,
      },
      sqlite: {
        bytes: sqliteWrite.value,
        bytes_per_row: Number((sqliteWrite.value / n).toFixed(2)),
        write_with_index: sqliteWrite.stats,
        full_scan: sqliteFullScan.stats,
        indexed_filter_query: sqliteIndexedQuery.stats,
      },
      parquet_duckdb_zstd: {
        bytes: parquetWrite.value,
        bytes_per_row: Number((parquetWrite.value / n).toFixed(2)),
        write_subprocess_duckdb: parquetWrite.stats,
        filter_query_subprocess_duckdb: parquetQuery.stats,
      },
      rdf_turtle: {
        raw_bytes: ttlWrite.value,
        zstd_bytes: ttlZstdBytes,
        bytes_per_row: Number((ttlWrite.value / n).toFixed(2)),
        write: ttlWrite.stats,
        parse_and_filter: ttlQuery.stats,
      },
      git_packfile: {
        pack_bytes: gitWrite.value.packBytes,
        idx_bytes: gitWrite.value.idxBytes,
        total_bytes: gitWrite.value.packBytes + gitWrite.value.idxBytes,
        bytes_per_row: Number(((gitWrite.value.packBytes + gitWrite.value.idxBytes) / n).toFixed(2)),
        write_fast_import_repack: gitWrite.stats,
        single_object_cat_file: gitLookup.stats,
      },
    },
  };
}

const outPath = path.join(__dirname, 'e1-format-comparison.json');
fs.writeFileSync(
  outPath,
  JSON.stringify(
    {
      experiment: 'E1-L1-format-comparison',
      timestamp_jst: new Date().toISOString(),
      disclaimer:
        'Hosted local measurement on Apple M1 Max / macOS 26.4 (Node v26.0.0, Babashka v1.12.218, DuckDB v1.5.1, SQLite 3.51.0). Not Native qualification or production SLO. Parquet and Git timings include subprocess spawn overhead.',
      datasets: bySize,
    },
    null,
    2
  ) + '\n',
  'utf8'
);
console.log('E1_OK', outPath);
