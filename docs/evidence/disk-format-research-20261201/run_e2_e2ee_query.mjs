#!/usr/bin/env node
import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '../../..');
const tmpDir = path.join(repoRoot, '.agent-output/exp-tmp/e2');
fs.mkdirSync(tmpDir, { recursive: true });

const CATEGORIES = ['sensor', 'device', 'event', 'metric', 'document', 'invoice', 'route', 'policy', 'alert', 'config'];
const REGIONS = ['tokyo', 'osaka', 'nagoya', 'fukuoka', 'sapporo'];
const MAX_BLOCK_PLAINTEXT = 262104; // matches awai-fs WNFS model/max-block-plaintext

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

function generateEntities(n) {
  const rng = makeRng(20261202 + n);
  const out = [];
  for (let i = 0; i < n; i++) {
    const id = `ent_${String(i).padStart(6, '0')}`;
    const cat = CATEGORIES[i % CATEGORIES.length];
    const region = REGIONS[Math.floor(rng() * REGIONS.length)];
    const active = rng() < 0.5;
    const score = Math.floor(rng() * 10000);
    const parentIdx = i === 0 ? 0 : Math.floor(rng() * i);
    const parent_id = `ent_${String(parentIdx).padStart(6, '0')}`;
    out.push({ id, category: cat, region, active, score, parent_id });
  }
  return out;
}

function sha256Hex(buf) {
  return createHash('sha256').update(buf).digest('hex');
}

function sealBlocks(entities, key, forestTag) {
  // Chunk entities into <= MAX_BLOCK_PLAINTEXT UTF-8 JSON arrays
  const blocks = [];
  let batch = [];
  let approxBytes = 2;
  const flush = () => {
    if (batch.length === 0) return;
    const pt = Buffer.from(JSON.stringify(batch), 'utf8');
    if (pt.length > MAX_BLOCK_PLAINTEXT) {
      throw new Error(`Batch exceeded MAX_BLOCK_PLAINTEXT: ${pt.length}`);
    }
    const idx = blocks.length;
    const nonce = Buffer.alloc(12);
    nonce.writeUInt32BE(idx, 8);
    // Deterministic salt in first 8 bytes derived from forestTag hash
    createHash('sha256').update(forestTag).digest().copy(nonce, 0, 0, 8);
    const aad = Buffer.from(`${forestTag}:${idx}`, 'utf8');
    const cipher = createCipheriv('chacha20-poly1305', key, nonce, { authTagLength: 16 });
    cipher.setAAD(aad);
    const ct = Buffer.concat([cipher.update(pt), cipher.final()]);
    const tag = cipher.getAuthTag();
    const frame = Buffer.concat([nonce, tag, ct]);
    const cid = sha256Hex(frame);
    blocks.push({ idx, cid, aad: aad.toString('utf8'), frame, plaintextBytes: pt.length });
    batch = [];
    approxBytes = 2;
  };

  for (const e of entities) {
    const s = JSON.stringify(e);
    if (approxBytes + s.length + 2 > MAX_BLOCK_PLAINTEXT && batch.length > 0) {
      flush();
    }
    batch.push(e);
    approxBytes += s.length + 2;
  }
  flush();
  return blocks;
}

function decryptAndVerifyBlock(frame, expectedCid, aadStr, key) {
  const actualCid = sha256Hex(frame);
  if (actualCid !== expectedCid) {
    throw new Error('cid-mismatch');
  }
  const nonce = frame.subarray(0, 12);
  const tag = frame.subarray(12, 28);
  const ct = frame.subarray(28);
  const decipher = createDecipheriv('chacha20-poly1305', key, nonce, { authTagLength: 16 });
  decipher.setAAD(Buffer.from(aadStr, 'utf8'));
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(ct), decipher.final()]);
}

function buildDatomIndex(entities) {
  const byId = new Map();
  const catActIndex = new Map();
  const regIndex = new Map();
  for (const e of entities) {
    byId.set(e.id, e);
    if (e.active) {
      const list = catActIndex.get(e.category);
      if (list) list.push(e);
      else catActIndex.set(e.category, [e]);
    }
    const rlist = regIndex.get(e.region);
    if (rlist) rlist.push(e);
    else regIndex.set(e.region, [e]);
  }
  return { byId, catActIndex, regIndex };
}

function runQ1(idx) {
  const list = idx.catActIndex.get('sensor') || [];
  return list.length;
}

function runQ2(idx) {
  // 2-hop ontology join: e.active && parent.active && grandparent.region === 'tokyo'
  let hits = 0;
  for (const e of idx.byId.values()) {
    if (!e.active) continue;
    const p = idx.byId.get(e.parent_id);
    if (!p || !p.active) continue;
    const g = idx.byId.get(p.parent_id);
    if (g && g.region === 'tokyo') hits++;
  }
  return hits;
}

const masterKey = createHash('sha256').update('kotoba-e2ee-research-synthetic-key-20261201').digest();
const sizes = [1000, 10000, 50000];
const results = {};

for (const n of sizes) {
  const entities = generateEntities(n);
  const dbPath = path.join(tmpDir, `public-${n}.sqlite`);
  if (fs.existsSync(dbPath)) fs.unlinkSync(dbPath);

  // Mode A: Public SQLite B-tree indexed setup
  const db = new DatabaseSync(dbPath);
  db.exec(`
    PRAGMA journal_mode = DELETE;
    CREATE TABLE entities (
      id TEXT PRIMARY KEY,
      category TEXT NOT NULL,
      region TEXT NOT NULL,
      active INTEGER NOT NULL,
      score INTEGER NOT NULL,
      parent_id TEXT NOT NULL
    );
  `);
  const ins = db.prepare('INSERT INTO entities VALUES (?, ?, ?, ?, ?, ?)');
  db.exec('BEGIN');
  for (const e of entities) {
    ins.run(e.id, e.category, e.region, e.active ? 1 : 0, e.score, e.parent_id);
  }
  db.exec('CREATE INDEX idx_cat_act ON entities (category, active);');
  db.exec('CREATE INDEX idx_parent ON entities (parent_id);');
  db.exec('CREATE INDEX idx_region ON entities (region);');
  db.exec('COMMIT');
  db.close();
  const sqliteBytes = fs.statSync(dbPath).size;

  const modeA_q1 = measure3(() => {
    const rdb = new DatabaseSync(dbPath, { readOnly: true });
    const c = rdb.prepare("SELECT count(*) AS c FROM entities WHERE category = 'sensor' AND active = 1").get().c;
    rdb.close();
    return c;
  });
  const modeA_q2 = measure3(() => {
    const rdb = new DatabaseSync(dbPath, { readOnly: true });
    const c = rdb
      .prepare(
        `SELECT count(*) AS c
         FROM entities e
         JOIN entities p ON e.parent_id = p.id
         JOIN entities g ON p.parent_id = g.id
         WHERE e.active = 1 AND p.active = 1 AND g.region = 'tokyo'`
      )
      .get().c;
    rdb.close();
    return c;
  });

  // Pack full forest encrypted blocks (Mode B)
  const fullBlocks = sealBlocks(entities, masterKey, `full-${n}`);
  const fullDir = path.join(tmpDir, `forest-${n}`);
  fs.rmSync(fullDir, { recursive: true, force: true });
  fs.mkdirSync(fullDir, { recursive: true });
  let fullTotalBytes = 0;
  for (const b of fullBlocks) {
    fs.writeFileSync(path.join(fullDir, `${b.cid}.blk`), b.frame);
    fullTotalBytes += b.frame.length;
  }

  // Measure Mode B: Cold full-forest read -> CID verify -> AEAD decrypt -> JSON decode -> Datom index -> Q1 & Q2
  const coldRuns = [];
  let modeB_q1_ans = 0;
  let modeB_q2_ans = 0;
  let warmIdx = null;
  for (let r = 0; r < 3; r++) {
    let ioMs = 0;
    let cidMs = 0;
    let decMs = 0;
    let parseMs = 0;
    const allEntities = [];
    for (const b of fullBlocks) {
      const t0 = performance.now();
      const frame = fs.readFileSync(path.join(fullDir, `${b.cid}.blk`));
      const t1 = performance.now();
      const actualCid = sha256Hex(frame);
      if (actualCid !== b.cid) throw new Error('cid-mismatch');
      const t2 = performance.now();
      const nonce = frame.subarray(0, 12);
      const tag = frame.subarray(12, 28);
      const ct = frame.subarray(28);
      const decipher = createDecipheriv('chacha20-poly1305', masterKey, nonce, { authTagLength: 16 });
      decipher.setAAD(Buffer.from(b.aad, 'utf8'));
      decipher.setAuthTag(tag);
      const pt = Buffer.concat([decipher.update(ct), decipher.final()]);
      const t3 = performance.now();
      const arr = JSON.parse(pt.toString('utf8'));
      for (const item of arr) allEntities.push(item);
      const t4 = performance.now();
      ioMs += t1 - t0;
      cidMs += t2 - t1;
      decMs += t3 - t2;
      parseMs += t4 - t3;
    }
    const tIdx0 = performance.now();
    const idx = buildDatomIndex(allEntities);
    const tIdx1 = performance.now();
    const q1 = runQ1(idx);
    const tQ1 = performance.now();
    const q2 = runQ2(idx);
    const tQ2 = performance.now();
    modeB_q1_ans = q1;
    modeB_q2_ans = q2;
    warmIdx = idx;
    coldRuns.push({
      io_read_ms: ioMs,
      cid_sha256_verify_ms: cidMs,
      aead_decrypt_ms: decMs,
      json_decode_ms: parseMs,
      client_datom_index_build_ms: tIdx1 - tIdx0,
      query_q1_ms: tQ1 - tIdx1,
      query_q2_ms: tQ2 - tQ1,
      total_q1_ms: ioMs + cidMs + decMs + parseMs + (tIdx1 - tIdx0) + (tQ1 - tIdx1),
      total_q2_ms: ioMs + cidMs + decMs + parseMs + (tIdx1 - tIdx0) + (tQ2 - tQ1),
    });
  }

  if (modeB_q1_ans !== modeA_q1.value || modeB_q2_ans !== modeA_q2.value) {
    throw new Error(`Query answer mismatch at N=${n}: Q1 ${modeB_q1_ans}/${modeA_q1.value}, Q2 ${modeB_q2_ans}/${modeA_q2.value}`);
  }

  // Mode C1: Warm client datom index
  const modeC1_q1 = measure3(() => runQ1(warmIdx));
  const modeC1_q2 = measure3(() => runQ2(warmIdx));

  // Mode C2: Partitioned encrypted shards (10 category shards, Q1 fetches only 'sensor' shard)
  const shardDir = path.join(tmpDir, `shards-${n}`);
  fs.rmSync(shardDir, { recursive: true, force: true });
  fs.mkdirSync(shardDir, { recursive: true });
  const shardManifest = {};
  let totalShardBytes = 0;
  for (const cat of CATEGORIES) {
    const subset = entities.filter((e) => e.category === cat);
    const sBlocks = sealBlocks(subset, masterKey, `shard-${n}-${cat}`);
    shardManifest[cat] = sBlocks.map((b) => {
      fs.writeFileSync(path.join(shardDir, `${b.cid}.blk`), b.frame);
      totalShardBytes += b.frame.length;
      return { cid: b.cid, aad: b.aad, bytes: b.frame.length };
    });
  }
  let shardBytesRead = 0;
  const modeC2_q1 = measure3(() => {
    const targets = shardManifest['sensor'];
    const ents = [];
    let readB = 0;
    for (const meta of targets) {
      const frame = fs.readFileSync(path.join(shardDir, `${meta.cid}.blk`));
      readB += frame.length;
      const pt = decryptAndVerifyBlock(frame, meta.cid, meta.aad, masterKey);
      for (const item of JSON.parse(pt.toString('utf8'))) ents.push(item);
    }
    shardBytesRead = readB;
    const idx = buildDatomIndex(ents);
    return runQ1(idx);
  });
  if (modeC2_q1.value !== modeA_q1.value) throw new Error('Partitioned shard Q1 mismatch');

  const pickBreakdown = (field) => medianStats(coldRuns.map((x) => x[field]));

  results[n] = {
    n,
    ground_truth: { q1_sensor_active_count: modeA_q1.value, q2_2hop_tokyo_active_count: modeA_q2.value },
    mode_a_public_sqlite_indexed: {
      sqlite_bytes: sqliteBytes,
      q1_filter: modeA_q1.stats,
      q2_2hop_join: modeA_q2.stats,
    },
    mode_b_e2ee_cold_full_forest: {
      block_count: fullBlocks.length,
      encrypted_bytes_read: fullTotalBytes,
      breakdown: {
        io_read_ms: pickBreakdown('io_read_ms'),
        cid_sha256_verify_ms: pickBreakdown('cid_sha256_verify_ms'),
        aead_decrypt_ms: pickBreakdown('aead_decrypt_ms'),
        json_decode_ms: pickBreakdown('json_decode_ms'),
        client_datom_index_build_ms: pickBreakdown('client_datom_index_build_ms'),
        query_q1_ms: pickBreakdown('query_q1_ms'),
        query_q2_ms: pickBreakdown('query_q2_ms'),
      },
      total_cold_q1: pickBreakdown('total_q1_ms'),
      total_cold_q2: pickBreakdown('total_q2_ms'),
      slowdown_vs_mode_a_q1_x: Number((pickBreakdown('total_q1_ms').median_ms / modeA_q1.stats.median_ms).toFixed(2)),
      slowdown_vs_mode_a_q2_x: Number((pickBreakdown('total_q2_ms').median_ms / modeA_q2.stats.median_ms).toFixed(2)),
    },
    mode_c1_e2ee_warm_client_index: {
      bytes_read: 0,
      q1_filter: modeC1_q1.stats,
      q2_2hop_join: modeC1_q2.stats,
      speedup_vs_cold_q1_x: Number((pickBreakdown('total_q1_ms').median_ms / modeC1_q1.stats.median_ms).toFixed(1)),
      speedup_vs_cold_q2_x: Number((pickBreakdown('total_q2_ms').median_ms / modeC1_q2.stats.median_ms).toFixed(1)),
    },
    mode_c2_e2ee_partitioned_10pct_shard: {
      total_sharded_bytes: totalShardBytes,
      bytes_read: shardBytesRead,
      byte_reduction_pct: Number(((1 - shardBytesRead / fullTotalBytes) * 100).toFixed(2)),
      q1_cold_shard_exec: modeC2_q1.stats,
      speedup_vs_cold_full_q1_x: Number((pickBreakdown('total_q1_ms').median_ms / modeC2_q1.stats.median_ms).toFixed(2)),
    },
  };
}

// Negative control: 1-bit flip in ciphertext frame at N=1000
const negFrame = Buffer.from(fs.readFileSync(path.join(tmpDir, 'forest-1000', `${fs.readdirSync(path.join(tmpDir, 'forest-1000'))[0]}`)));
const origCid = fs.readdirSync(path.join(tmpDir, 'forest-1000'))[0].replace('.blk', '');
negFrame[negFrame.length - 1] ^= 0x01;
let cidRefused = false;
let aeadRefused = false;
try {
  decryptAndVerifyBlock(negFrame, origCid, 'full-1000:0', masterKey);
} catch (e) {
  cidRefused = e.message === 'cid-mismatch';
}
try {
  // Bypass CID check to verify AEAD auth-tag independently rejects
  decryptAndVerifyBlock(negFrame, sha256Hex(negFrame), 'full-1000:0', masterKey);
} catch {
  aeadRefused = true;
}
if (!cidRefused || !aeadRefused) {
  throw new Error(`Negative control failed: cidRefused=${cidRefused}, aeadRefused=${aeadRefused}`);
}

const outPath = path.join(__dirname, 'e2-e2ee-query-boundary.json');
fs.writeFileSync(
  outPath,
  JSON.stringify(
    {
      experiment: 'E2-e2ee-query-boundary',
      timestamp_jst: new Date().toISOString(),
      aead_note:
        'Uses Node.js built-in chacha20-poly1305 (12-byte IETF nonce) as a hosted AEAD primitive proxy with 262,104 B max plaintext blocks (matching awai-fs model/max-block-plaintext). WNFS production wire uses 24-byte XChaCha20-Poly1305.',
      negative_control_1bit_flip: {
        cid_mismatch_refused: cidRefused,
        aead_auth_refused_when_cid_bypassed: aeadRefused,
        query_rows_emitted: 0,
      },
      results,
    },
    null,
    2
  ) + '\n',
  'utf8'
);
console.log('E2_OK', outPath);
