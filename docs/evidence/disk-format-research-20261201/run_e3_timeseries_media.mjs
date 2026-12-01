#!/usr/bin/env node
import { createCipheriv, createDecipheriv, createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';
import { zstdCompressSync, zstdDecompressSync } from 'node:zlib';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '../../..');
const tmpDir = path.join(repoRoot, '.agent-output/exp-tmp/e3');
fs.mkdirSync(tmpDir, { recursive: true });

const MAX_BLOCK_PLAINTEXT = 262104; // awai-fs WNFS model/max-block-plaintext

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

function sha256Hex(buf) {
  return createHash('sha256').update(buf).digest('hex');
}

function aeadSeal(ptBuf, key, aadStr, idx) {
  const nonce = Buffer.alloc(12);
  createHash('sha256').update(aadStr).digest().copy(nonce, 0, 0, 8);
  nonce.writeUInt32BE(idx >>> 0, 8);
  const cipher = createCipheriv('chacha20-poly1305', key, nonce, { authTagLength: 16 });
  cipher.setAAD(Buffer.from(aadStr, 'utf8'));
  const ct = Buffer.concat([cipher.update(ptBuf), cipher.final()]);
  const tag = cipher.getAuthTag();
  const frame = Buffer.concat([nonce, tag, ct]);
  return { cid: sha256Hex(frame), frame };
}

function aeadOpen(frame, expectedCid, key, aadStr) {
  if (sha256Hex(frame) !== expectedCid) {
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

const key = createHash('sha256').update('kotoba-e3-ts-media-synthetic-key-20261201').digest();

// ============================================================
// Part 3A: Time Series Chunk Granularity (100,000 points)
// 10 sensors x 10,000 timestamps each = 100,000 points
// Target query: sensor_id == 's_03' AND ts in [1764505000, 1764505999] (1,000 pts = 1%)
// ============================================================
const SENSORS = 10;
const POINTS_PER_SENSOR = 10000;
const TOTAL_POINTS = SENSORS * POINTS_PER_SENSOR;
const T0 = 1764500000;
const TARGET_SENSOR = 's_03';
const WIN_START = T0 + 5000;
const WIN_END = T0 + 5999;

const tsPoints = [];
for (let s = 0; s < SENSORS; s++) {
  const sid = `s_${String(s).padStart(2, '0')}`;
  for (let i = 0; i < POINTS_PER_SENSOR; i++) {
    tsPoints.push({
      sensor_id: sid,
      ts: T0 + i,
      value_milli: 20000 + ((s * 97 + i * 13) % 5000),
      status: i % 50 === 0 ? 1 : 0,
    });
  }
}
const expectedRangeCount = tsPoints.filter(
  (p) => p.sensor_id === TARGET_SENSOR && p.ts >= WIN_START && p.ts <= WIN_END
).length;
if (expectedRangeCount !== 1000) throw new Error(`Expected 1000 points, got ${expectedRangeCount}`);

// Baseline measurement of per-point block explosion on a 1,000-point sample (extrapolated linearly to 100,000)
const sample1kDir = path.join(tmpDir, 'ts-per-point-1k');
fs.rmSync(sample1kDir, { recursive: true, force: true });
fs.mkdirSync(sample1kDir, { recursive: true });
const sample1kWrite = measure3(() => {
  const manifest = [];
  let encBytes = 0;
  for (let i = 0; i < 1000; i++) {
    const pt = Buffer.from(JSON.stringify(tsPoints[i]), 'utf8');
    const { cid, frame } = aeadSeal(pt, key, `pt:${i}`, i);
    fs.writeFileSync(path.join(sample1kDir, `${cid}.blk`), frame);
    encBytes += frame.length;
    manifest.push({ cid, s: tsPoints[i].sensor_id, t: tsPoints[i].ts });
  }
  const mBytes = Buffer.byteLength(JSON.stringify(manifest), 'utf8');
  return { encBytes, mBytes };
});

function buildTsChunkedJsonLayout(name, chunkSize, useZstd) {
  const dir = path.join(tmpDir, name);
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });

  let manifestObj = null;
  let totalEncBytes = 0;
  const writeRes = measure3(() => {
    totalEncBytes = 0;
    const chunks = [];
    // Group by sensor first, then slice by chunkSize so time windows stay contiguous per sensor
    let idx = 0;
    for (let s = 0; s < SENSORS; s++) {
      const startOffset = s * POINTS_PER_SENSOR;
      for (let off = 0; off < POINTS_PER_SENSOR; off += chunkSize) {
        const slice = tsPoints.slice(startOffset + off, startOffset + off + chunkSize);
        const raw = Buffer.from(JSON.stringify(slice), 'utf8');
        const payload = useZstd ? zstdCompressSync(raw) : raw;
        const aad = `${name}:${idx}`;
        const { cid, frame } = aeadSeal(payload, key, aad, idx);
        fs.writeFileSync(path.join(dir, `${cid}.blk`), frame);
        totalEncBytes += frame.length;
        chunks.push({
          idx,
          cid,
          aad,
          sensor_id: slice[0].sensor_id,
          t_min: slice[0].ts,
          t_max: slice[slice.length - 1].ts,
          count: slice.length,
          bytes: frame.length,
        });
        idx++;
      }
    }
    manifestObj = { layout: name, total_points: TOTAL_POINTS, chunks };
    const mBuf = Buffer.from(JSON.stringify(manifestObj), 'utf8');
    fs.writeFileSync(path.join(dir, 'manifest.json'), mBuf);
    return { chunks: chunks.length, manifestBytes: mBuf.length, totalEncBytes };
  });

  let fetchedChunks = 0;
  let decryptedBytes = 0;
  const queryRes = measure3(() => {
    const manifest = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8'));
    const targets = manifest.chunks.filter(
      (c) => c.sensor_id === TARGET_SENSOR && c.t_max >= WIN_START && c.t_min <= WIN_END
    );
    fetchedChunks = targets.length;
    decryptedBytes = 0;
    let matched = 0;
    for (const c of targets) {
      const frame = fs.readFileSync(path.join(dir, `${c.cid}.blk`));
      decryptedBytes += frame.length;
      const pt = aeadOpen(frame, c.cid, key, c.aad);
      const raw = useZstd ? zstdDecompressSync(pt) : pt;
      const arr = JSON.parse(raw.toString('utf8'));
      for (const p of arr) {
        if (p.ts >= WIN_START && p.ts <= WIN_END) matched++;
      }
    }
    return matched;
  });
  if (queryRes.value !== expectedRangeCount) {
    throw new Error(`TS layout ${name} mismatch: ${queryRes.value} vs ${expectedRangeCount}`);
  }
  return {
    layout: name,
    block_count: writeRes.value.chunks,
    manifest_bytes: writeRes.value.manifestBytes,
    total_encrypted_bytes: writeRes.value.totalEncBytes,
    bytes_per_point: Number((writeRes.value.totalEncBytes / TOTAL_POINTS).toFixed(2)),
    write_seal: writeRes.stats,
    range_query_1pct: {
      chunks_fetched: fetchedChunks,
      bytes_decrypted: decryptedBytes,
      matched_points: queryRes.value,
      query_wall: queryRes.stats,
    },
  };
}

function buildTsParquetLayout(name, chunkSize) {
  const dir = path.join(tmpDir, name);
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
  const allCsv = path.join(dir, 'all.csv');
  const csvLines = ['sensor_id,ts,value_milli,status'];
  for (const p of tsPoints) {
    csvLines.push(`${p.sensor_id},${p.ts},${p.value_milli},${p.status}`);
  }
  fs.writeFileSync(allCsv, csvLines.join('\n') + '\n', 'utf8');

  const writeRes = measure3(() => {
    const chunks = [];
    let totalEncBytes = 0;
    let idx = 0;
    for (let s = 0; s < SENSORS; s++) {
      const sid = `s_${String(s).padStart(2, '0')}`;
      for (let off = 0; off < POINTS_PER_SENSOR; off += chunkSize) {
        const tMin = T0 + off;
        const tMax = T0 + off + chunkSize - 1;
        const pqTmp = path.join(dir, `chunk-${idx}.parquet`);
        execFileSync(
          'duckdb',
          [
            '-c',
            `COPY (SELECT sensor_id, ts, value_milli, status FROM read_csv('${allCsv}', header=true) WHERE sensor_id='${sid}' AND ts BETWEEN ${tMin} AND ${tMax}) TO '${pqTmp}' (FORMAT PARQUET, COMPRESSION ZSTD);`,
          ],
          { stdio: 'pipe' }
        );
        const pqBuf = fs.readFileSync(pqTmp);
        const aad = `${name}:${idx}`;
        const { cid, frame } = aeadSeal(pqBuf, key, aad, idx);
        fs.writeFileSync(path.join(dir, `${cid}.blk`), frame);
        fs.unlinkSync(pqTmp);
        totalEncBytes += frame.length;
        chunks.push({ idx, cid, aad, sensor_id: sid, t_min: tMin, t_max: tMax, count: chunkSize, bytes: frame.length });
        idx++;
      }
    }
    const mBuf = Buffer.from(JSON.stringify({ layout: name, total_points: TOTAL_POINTS, chunks }), 'utf8');
    fs.writeFileSync(path.join(dir, 'manifest.json'), mBuf);
    return { chunks: chunks.length, manifestBytes: mBuf.length, totalEncBytes };
  });

  let fetchedChunks = 0;
  let decryptedBytes = 0;
  const queryRes = measure3(() => {
    const manifest = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8'));
    const targets = manifest.chunks.filter(
      (c) => c.sensor_id === TARGET_SENSOR && c.t_max >= WIN_START && c.t_min <= WIN_END
    );
    fetchedChunks = targets.length;
    decryptedBytes = 0;
    let matched = 0;
    for (const c of targets) {
      const frame = fs.readFileSync(path.join(dir, `${c.cid}.blk`));
      decryptedBytes += frame.length;
      const pqBuf = aeadOpen(frame, c.cid, key, c.aad);
      const decPq = path.join(dir, `dec-${c.idx}.parquet`);
      fs.writeFileSync(decPq, pqBuf);
      const out = execFileSync(
        'duckdb',
        ['-json', '-c', `SELECT count(*) AS c FROM read_parquet('${decPq}') WHERE ts BETWEEN ${WIN_START} AND ${WIN_END};`],
        { encoding: 'utf8' }
      );
      fs.unlinkSync(decPq);
      matched += Number(JSON.parse(out)[0].c);
    }
    return matched;
  });
  fs.unlinkSync(allCsv);
  if (queryRes.value !== expectedRangeCount) {
    throw new Error(`TS Parquet mismatch: ${queryRes.value} vs ${expectedRangeCount}`);
  }
  return {
    layout: name,
    block_count: writeRes.value.chunks,
    manifest_bytes: writeRes.value.manifestBytes,
    total_encrypted_bytes: writeRes.value.totalEncBytes,
    bytes_per_point: Number((writeRes.value.totalEncBytes / TOTAL_POINTS).toFixed(2)),
    write_seal_includes_duckdb_subprocess: writeRes.stats,
    range_query_1pct: {
      chunks_fetched: fetchedChunks,
      bytes_decrypted: decryptedBytes,
      matched_points: queryRes.value,
      query_wall_includes_duckdb_subprocess: queryRes.stats,
    },
  };
}

const tsLayouts = {
  per_point_1k_sample_extrapolated_100k: {
    measured_1k_blocks: 1000,
    measured_1k_encrypted_bytes: sample1kWrite.value.encBytes,
    measured_1k_manifest_bytes: sample1kWrite.value.mBytes,
    measured_1k_write_ms: sample1kWrite.stats,
    extrapolated_100k_blocks: 100000,
    extrapolated_100k_encrypted_bytes: sample1kWrite.value.encBytes * 100,
    extrapolated_100k_manifest_bytes: sample1kWrite.value.mBytes * 100,
  },
  L_small_100_json_raw: buildTsChunkedJsonLayout('ts-small-100', 100, false),
  L_json_1k_zstd: buildTsChunkedJsonLayout('ts-json-1k-zstd', 1000, true),
  L_json_10k_zstd: buildTsChunkedJsonLayout('ts-json-10k-zstd', 10000, true),
  L_parquet_10k_zstd: buildTsParquetLayout('ts-parquet-10k-zstd', 10000),
};

// ============================================================
// Part 3B: Media Sets Two-Stage Read (16 MiB, 65 blocks @ 262,104 B)
// ============================================================
const mediaDir = path.join(tmpDir, 'media-16mib');
fs.rmSync(mediaDir, { recursive: true, force: true });
fs.mkdirSync(mediaDir, { recursive: true });

const MEDIA_BYTES = 16 * 1024 * 1024; // 16,777,216 bytes
const mediaPlain = Buffer.allocUnsafe(MEDIA_BYTES);
// Deterministic pseudo-random pattern (non-trivial entropy)
for (let i = 0; i < MEDIA_BYTES; i += 4) {
  const v = ((i * 2654435761) ^ (i >>> 5)) >>> 0;
  mediaPlain.writeUInt32LE(v, i);
}
const expectedMediaSha256 = sha256Hex(mediaPlain);

const mediaChunks = [];
let totalCipherBytes = 0;
let idx = 0;
for (let off = 0; off < MEDIA_BYTES; off += MAX_BLOCK_PLAINTEXT) {
  const slice = mediaPlain.subarray(off, Math.min(off + MAX_BLOCK_PLAINTEXT, MEDIA_BYTES));
  const aad = `media-16mib:${idx}`;
  const { cid, frame } = aeadSeal(slice, key, aad, idx);
  fs.writeFileSync(path.join(mediaDir, `${cid}.blk`), frame);
  totalCipherBytes += frame.length;
  mediaChunks.push({ idx, cid, aad, plainBytes: slice.length, cipherBytes: frame.length });
  idx++;
}
const mediaManifest = {
  format: 'awai.media-reference.bench/1',
  mediaId: 'med_synthetic_16mib',
  mimeType: 'application/octet-stream',
  totalBytes: MEDIA_BYTES,
  contentSha256: expectedMediaSha256,
  blockCount: mediaChunks.length,
  chunks: mediaChunks,
};
const manifestPath = path.join(mediaDir, 'manifest.json');
fs.writeFileSync(manifestPath, JSON.stringify(mediaManifest));
const manifestBytes = fs.statSync(manifestPath).size;

const fetchMetadataRes = measure3(() => {
  const m = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  return { mediaId: m.mediaId, totalBytes: m.totalBytes, blockCount: m.blockCount };
});

let streamHeapPeakDelta = 0;
const fetchContentsStreamingRes = measure3(() => {
  const h0 = process.memoryUsage().heapUsed;
  const m = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  const hasher = createHash('sha256');
  let peakDelta = 0;
  let totalRead = 0;
  for (const ch of m.chunks) {
    const frame = fs.readFileSync(path.join(mediaDir, `${ch.cid}.blk`));
    totalRead += frame.length;
    const pt = aeadOpen(frame, ch.cid, key, ch.aad);
    hasher.update(pt);
    const delta = process.memoryUsage().heapUsed - h0;
    if (delta > peakDelta) peakDelta = delta;
  }
  streamHeapPeakDelta = peakDelta;
  const digest = hasher.digest('hex');
  if (digest !== m.contentSha256) throw new Error('Streaming SHA-256 mismatch');
  return { digest, totalRead };
});

let bufferedHeapPeakDelta = 0;
const fetchContentsBufferedRes = measure3(() => {
  const h0 = process.memoryUsage().heapUsed;
  const m = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  const parts = [];
  for (const ch of m.chunks) {
    const frame = fs.readFileSync(path.join(mediaDir, `${ch.cid}.blk`));
    parts.push(aeadOpen(frame, ch.cid, key, ch.aad));
  }
  const full = Buffer.concat(parts);
  const delta = process.memoryUsage().heapUsed - h0;
  bufferedHeapPeakDelta = delta;
  const digest = sha256Hex(full);
  if (digest !== m.contentSha256) throw new Error('Buffered SHA-256 mismatch');
  return { digest, len: full.length };
});

// Negative control: corrupt chunk #32 by 1 byte
const corruptTarget = mediaManifest.chunks[32];
const badFrame = Buffer.from(fs.readFileSync(path.join(mediaDir, `${corruptTarget.cid}.blk`)));
badFrame[badFrame.length - 1] ^= 0xff;
let negAbortedAtChunk = -1;
let negReason = '';
let negEmittedFinalHash = false;
try {
  const hasher = createHash('sha256');
  for (const ch of mediaManifest.chunks) {
    const frame = ch.idx === 32 ? badFrame : fs.readFileSync(path.join(mediaDir, `${ch.cid}.blk`));
    try {
      const pt = aeadOpen(frame, ch.cid, key, ch.aad);
      hasher.update(pt);
    } catch (err) {
      negAbortedAtChunk = ch.idx;
      negReason = err.message;
      throw err;
    }
  }
  hasher.digest('hex');
  negEmittedFinalHash = true;
} catch {
  // expected abort
}
if (negAbortedAtChunk !== 32 || negReason !== 'cid-mismatch' || negEmittedFinalHash) {
  throw new Error(`Media negative control failed: chunk=${negAbortedAtChunk}, reason=${negReason}`);
}

const outPath = path.join(__dirname, 'e3-timeseries-media.json');
fs.writeFileSync(
  outPath,
  JSON.stringify(
    {
      experiment: 'E3-timeseries-and-media-sets',
      timestamp_jst: new Date().toISOString(),
      part_3a_timeseries: {
        total_points: TOTAL_POINTS,
        sensors: SENSORS,
        range_query_target: { sensor: TARGET_SENSOR, t_start: WIN_START, t_end: WIN_END, expected_points: expectedRangeCount },
        layouts: tsLayouts,
      },
      part_3b_media_sets: {
        media_bytes: MEDIA_BYTES,
        block_plaintext_cap: MAX_BLOCK_PLAINTEXT,
        block_count: mediaChunks.length,
        manifest_bytes: manifestBytes,
        total_encrypted_bytes: totalCipherBytes,
        content_sha256: expectedMediaSha256,
        fetch_metadata_only: {
          bytes_read: manifestBytes,
          timing: fetchMetadataRes.stats,
        },
        fetch_contents_streaming_256k_bound: {
          bytes_read: totalCipherBytes,
          timing: fetchContentsStreamingRes.stats,
          throughput_mib_s: Number(((MEDIA_BYTES / (1024 * 1024)) / (fetchContentsStreamingRes.stats.median_ms / 1000)).toFixed(2)),
          last_run_heap_delta_bytes: streamHeapPeakDelta,
          verified_sha256_match: true,
        },
        fetch_contents_buffered_baseline: {
          bytes_read: totalCipherBytes,
          timing: fetchContentsBufferedRes.stats,
          throughput_mib_s: Number(((MEDIA_BYTES / (1024 * 1024)) / (fetchContentsBufferedRes.stats.median_ms / 1000)).toFixed(2)),
          last_run_heap_delta_bytes: bufferedHeapPeakDelta,
          verified_sha256_match: true,
        },
        negative_control_corrupt_chunk_32: {
          aborted_at_chunk: negAbortedAtChunk,
          reason: negReason,
          final_hash_emitted: negEmittedFinalHash,
        },
      },
    },
    null,
    2
  ) + '\n',
  'utf8'
);
console.log('E3_OK', outPath);
