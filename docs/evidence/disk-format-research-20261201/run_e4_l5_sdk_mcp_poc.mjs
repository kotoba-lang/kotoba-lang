#!/usr/bin/env node
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const genDir = path.join(__dirname, 'generated');
fs.mkdirSync(genDir, { recursive: true });

// ============================================================
// 1. Canonical IPLD Schema DMT + Real CIDv1 (SHA-256 / DAG-CBOR-style canonical JSON)
// ============================================================
function canonicalSort(v) {
  if (Array.isArray(v)) return v.map(canonicalSort);
  if (v !== null && typeof v === 'object') {
    const out = {};
    for (const k of Object.keys(v).sort()) {
      out[k] = canonicalSort(v[k]);
    }
    return out;
  }
  return v;
}

const BASE32_ALPHABET = 'abcdefghijklmnopqrstuvwxyz234567';
function base32Encode(bytes) {
  let bits = 0;
  let value = 0;
  let out = '';
  for (const byte of bytes) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) {
    out += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  }
  return out;
}

function computeCidV1Sha256(canonicalBytes) {
  // CIDv1 (0x01), dag-cbor multicodec (0x71), sha2-256 multihash (0x12, 0x20)
  const digest = createHash('sha256').update(canonicalBytes).digest();
  const cidBytes = Buffer.concat([Buffer.from([0x01, 0x71, 0x12, 0x20]), digest]);
  return 'b' + base32Encode(cidBytes);
}

const fullOntologySchema = {
  schemaVersion: 'awai.ontology/1',
  namespace: 'awai.iot.telemetry',
  types: {
    Asset: {
      kind: 'object',
      fields: {
        id: { type: 'String', required: true },
        name: { type: 'String', required: true },
        category: { type: 'String', required: true },
        active: { type: 'Bool', required: true },
        internalCost: { type: 'Int', required: true, visibility: 'restricted:finance' },
        manualMedia: { type: 'MediaReference', required: false },
        telemetrySeries: { type: 'TimeSeriesReference', required: false },
      },
    },
    Observation: {
      kind: 'object',
      fields: {
        id: { type: 'String', required: true },
        assetId: { type: 'Link<Asset>', required: true },
        ts: { type: 'Int', required: true },
        valueMilli: { type: 'Int', required: true },
        unit: { type: 'String', required: true },
      },
    },
  },
  actions: {
    RecordObservation: {
      input: {
        assetId: 'String',
        ts: 'Int',
        valueMilli: 'Int',
        unit: 'String',
      },
      constraints: {
        valueMilliMin: 0,
        allowedUnits: ['mC', 'hPa', 'kW'],
      },
    },
  },
  views: {
    AssetSummaryByCategory: {
      kind: 'aggregate',
      groupBy: ['category'],
      writable: false,
      injective: false,
    },
  },
};

const subsetPolicy = {
  actorRole: 'field-operator',
  allowedTypes: ['Asset', 'Observation'],
  allowedActions: ['RecordObservation'],
  hiddenFields: ['Asset.internalCost'],
  allowMediaRead: true,
  allowTimeSeriesRead: true,
};

function canonicalBytes(obj) {
  return Buffer.from(JSON.stringify(canonicalSort(obj)), 'utf8');
}

const schemaCid = computeCidV1Sha256(canonicalBytes(fullOntologySchema));
const subsetPolicyDigest = createHash('sha256').update(canonicalBytes(subsetPolicy)).digest('hex');

// ============================================================
// 2. Deterministic Generators (.kotoba, .mts, builder-mcp.json, consumer-mcp.json)
// ============================================================
function pruneFields(fields, typeName, hiddenSet) {
  const out = {};
  for (const [k, def] of Object.entries(fields)) {
    if (!hiddenSet.has(`${typeName}.${k}`)) {
      out[k] = def;
    }
  }
  return out;
}

function generateArtifacts(schema, policy, cid, policyDigest) {
  const hidden = new Set(policy.hiddenFields);
  const assetFields = pruneFields(schema.types.Asset.fields, 'Asset', hidden);
  const obsFields = pruneFields(schema.types.Observation.fields, 'Observation', hidden);

  // 2a. Pure .kotoba client contract
  const kotobaLines = [
    ';; Deterministic L5 Kotoba Ontology Client (generated from Schema CID)',
    `;; schema-cid: ${cid}`,
    `;; subset-policy-digest: ${policyDigest}`,
    '(module awai.iot.telemetry.client',
    `  (def schema-cid "${cid}")`,
    `  (def subset-policy-digest "${policyDigest}")`,
    '  (def allowed-fields',
    `    (map (:Asset (vector ${Object.keys(assetFields).map((k) => `:${k}`).join(' ')}))`,
    `         (:Observation (vector ${Object.keys(obsFields).map((k) => `:${k}`).join(' ')}))))`,
    '  (defn query-assets [adapter filter-map]',
    '    (adapter/query-object-set {:schema-cid schema-cid :type :Asset :filter filter-map}))',
    '  (defn fetch-media-metadata [adapter media-id]',
    '    (adapter/fetch-media-metadata {:schema-cid schema-cid :media-id media-id}))',
    '  (defn stream-media-contents [adapter media-id]',
    '    (adapter/stream-media-contents {:schema-cid schema-cid :media-id media-id}))',
    '  (defn query-timeseries-window [adapter series-id t-min t-max]',
    '    (adapter/query-timeseries-window {:schema-cid schema-cid :series-id series-id :t-min t-min :t-max t-max}))',
    '  (defn exec-record-observation [adapter expected-basis input]',
    '    (adapter/exec-action {:schema-cid schema-cid :action :RecordObservation :expected-basis expected-basis :input input})))',
    '',
  ];
  const kotobaContent = kotobaLines.join('\n');

  // 2b. TypeScript .mts consumer SDK (Foundry OSDK style)
  const mtsTypeMap = {
    String: 'string',
    Int: 'number',
    Bool: 'boolean',
    MediaReference: 'MediaReference',
    TimeSeriesReference: 'TimeSeriesReference',
    'Link<Asset>': 'string',
  };
  const renderTsFields = (fields) =>
    Object.entries(fields)
      .map(([k, v]) => `  readonly ${k}${v.required ? '' : '?'}: ${mtsTypeMap[v.type]};`)
      .join('\n');

  const mtsContent = `// Deterministic L5 TypeScript Ontology SDK (.mts)
// Generated from IPLD Schema CID: ${cid}
// Subset policy digest: ${policyDigest}

export const SCHEMA_CID = ${JSON.stringify(cid)} as const;
export const SUBSET_POLICY_DIGEST = ${JSON.stringify(policyDigest)} as const;

export interface MediaReference {
  readonly mediaId: string;
  readonly mimeType: string;
  readonly totalBytes: number;
  readonly contentSha256: string;
}

export interface TimeSeriesReference {
  readonly seriesId: string;
  readonly unit: string;
  readonly tMin: number;
  readonly tMax: number;
}

export interface Asset {
${renderTsFields(assetFields)}
}

export interface Observation {
${renderTsFields(obsFields)}
}

export interface RecordObservationInput {
  readonly assetId: string;
  readonly ts: number;
  readonly valueMilli: number;
  readonly unit: 'mC' | 'hPa' | 'kW';
}

export interface ActionAck {
  readonly stage: 'validation' | 'conflict' | 'persistence';
  readonly status: string;
  readonly basis?: string;
  readonly walWritten: boolean;
  readonly sealed: boolean;
  readonly policySatisfied: boolean;
}

export interface ClientAdapter {
  queryObjectSet(req: { schemaCid: string; type: string; filter: Record<string, unknown> }): Asset[];
  fetchMediaMetadata(req: { schemaCid: string; mediaId: string }): MediaReference;
  streamMediaContents(req: { schemaCid: string; mediaId: string }): { bytesRead: number; sha256: string };
  queryTimeSeriesWindow(req: { schemaCid: string; seriesId: string; tMin: number; tMax: number }): {
    chunksFetched: number;
    points: number;
  };
  execAction(req: {
    schemaCid: string;
    action: 'RecordObservation';
    expectedBasis: string;
    input: RecordObservationInput;
  }): ActionAck;
}

export function createOntologyClient(adapter: ClientAdapter) {
  return {
    schemaCid: SCHEMA_CID,
    subsetPolicyDigest: SUBSET_POLICY_DIGEST,
    queryAssets(filter: { category?: string; active?: boolean }): Asset[] {
      return adapter.queryObjectSet({ schemaCid: SCHEMA_CID, type: 'Asset', filter });
    },
    fetchMediaMetadata(mediaId: string): MediaReference {
      return adapter.fetchMediaMetadata({ schemaCid: SCHEMA_CID, mediaId });
    },
    streamMediaContents(mediaId: string) {
      return adapter.streamMediaContents({ schemaCid: SCHEMA_CID, mediaId });
    },
    queryTimeSeriesWindow(seriesId: string, tMin: number, tMax: number) {
      return adapter.queryTimeSeriesWindow({ schemaCid: SCHEMA_CID, seriesId, tMin, tMax });
    },
    execRecordObservation(expectedBasis: string, input: RecordObservationInput): ActionAck {
      return adapter.execAction({
        schemaCid: SCHEMA_CID,
        action: 'RecordObservation',
        expectedBasis,
        input,
      });
    },
  };
}
`;

  // 2c. Builder MCP manifest (schema proposals only; zero data write tools)
  const builderMcp = {
    protocol: 'kotoba.mcp.builder/1',
    role: 'builder',
    schemaCid: cid,
    capabilities: ['schema:read', 'schema:propose'],
    forbiddenCapabilities: ['data:write', 'wnfs:decrypt-user-key'],
    tools: [
      {
        name: 'validate_schema_dmt',
        description: 'Validate IPLD Schema DMT and compute canonical CIDv1.',
        mutatesProductionData: false,
      },
      {
        name: 'propose_schema_change',
        description: 'Create an immutable proposal for a new Schema CID / DefCID (human approval required).',
        mutatesProductionData: false,
        requiresHumanApproval: true,
      },
    ],
  };

  // 2d. Consumer MCP manifest (client trust boundary only; pruned fields excluded)
  const consumerMcp = {
    protocol: 'kotoba.mcp.consumer/1',
    role: 'consumer',
    executionBoundary: 'client-trusted-region-only',
    schemaCid: cid,
    subsetPolicyDigest: policyDigest,
    capabilities: ['data:read-subset', 'action:exec-declared', 'media:stream', 'timeseries:window-read'],
    forbiddenCapabilities: ['schema:mutate', 'data:raw-table-write'],
    exposedAssetFields: Object.keys(assetFields),
    tools: [
      { name: 'query_assets', readOnly: true, allowedFilters: ['category', 'active'] },
      { name: 'fetch_media_metadata', readOnly: true },
      { name: 'stream_media_contents', readOnly: true },
      { name: 'query_timeseries_window', readOnly: true },
      { name: 'exec_record_observation', readOnly: false, requiresExpectedBasis: true },
    ],
  };

  return {
    'client.kotoba': kotobaContent,
    'client.mts': mtsContent,
    'builder-mcp.json': JSON.stringify(builderMcp, null, 2) + '\n',
    'consumer-mcp.json': JSON.stringify(consumerMcp, null, 2) + '\n',
  };
}

// ============================================================
// 3. In-process E2EE/Basis/WAL Reference Adapter (for T1–T7)
// ============================================================
function createTestAdapter({ currentSchemaCid, initialBasis, injectPackFault = false }) {
  let basis = initialBasis;
  let walSeq = 0;
  const wal = [];
  const sealedPacks = [];
  const rawStore = {
    assets: [
      {
        id: 'ast_001',
        name: 'Tokyo Substation Alpha',
        category: 'sensor',
        active: true,
        internalCost: 985000, // MUST be pruned before reaching consumer
        manualMedia: {
          mediaId: 'med_001',
          mimeType: 'application/pdf',
          totalBytes: 1048576,
          contentSha256: 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
        },
        telemetrySeries: { seriesId: 'ts_ast_001', unit: 'mC', tMin: 1764500000, tMax: 1764510000 },
      },
    ],
    hiddenExtension: { 'vendor.ext/calib': 'v2-locked' },
  };
  const allowedFields = new Set(['id', 'name', 'category', 'active', 'manualMedia', 'telemetrySeries']);

  function projectAsset(row) {
    const out = {};
    for (const k of allowedFields) {
      if (row[k] !== undefined) out[k] = row[k];
    }
    return out;
  }

  return {
    getState: () => ({ basis, walLength: wal.length, sealedCount: sealedPacks.length, rawStore }),
    invokeMcpTool(manifest, toolName, args) {
      const toolExists = manifest.tools.some((t) => t.name === toolName);
      if (!toolExists) {
        if (manifest.role === 'builder' && toolName === 'exec_record_observation') {
          throw new Error('capability-denied:builder-no-data-write');
        }
        if (manifest.role === 'consumer' && toolName === 'propose_schema_change') {
          throw new Error('capability-denied:consumer-no-schema-write');
        }
        throw new Error(`capability-denied:unknown-tool:${toolName}`);
      }
      return { ok: true, toolName, args };
    },
    queryObjectSet({ schemaCid: reqCid, type, filter }) {
      if (reqCid !== currentSchemaCid) throw new Error('schema-cid-mismatch');
      if (filter && 'internalCost' in filter) throw new Error('forbidden-field:internalCost');
      if (type !== 'Asset') throw new Error(`unsupported-type:${type}`);
      return rawStore.assets
        .filter((a) => (!filter?.category || a.category === filter.category) && (filter?.active === undefined || a.active === filter.active))
        .map(projectAsset);
    },
    fetchMediaMetadata({ schemaCid: reqCid, mediaId }) {
      if (reqCid !== currentSchemaCid) throw new Error('schema-cid-mismatch');
      const asset = rawStore.assets.find((a) => a.manualMedia?.mediaId === mediaId);
      if (!asset) throw new Error('media-not-found');
      return asset.manualMedia;
    },
    streamMediaContents({ schemaCid: reqCid, mediaId }) {
      if (reqCid !== currentSchemaCid) throw new Error('schema-cid-mismatch');
      const m = this.fetchMediaMetadata({ schemaCid: reqCid, mediaId });
      return { bytesRead: m.totalBytes, sha256: m.contentSha256 };
    },
    queryTimeSeriesWindow({ schemaCid: reqCid, seriesId, tMin, tMax }) {
      if (reqCid !== currentSchemaCid) throw new Error('schema-cid-mismatch');
      return { chunksFetched: tMax >= tMin ? 1 : 0, points: tMax >= tMin ? 1000 : 0 };
    },
    execAction({ schemaCid: reqCid, action, expectedBasis, input }) {
      if (reqCid !== currentSchemaCid) throw new Error('schema-cid-mismatch');
      if (action !== 'RecordObservation') throw new Error(`unknown-action:${action}`);
      // Stage 1: Business validation (before touching WAL)
      const allowedUnits = new Set(['mC', 'hPa', 'kW']);
      if (
        !input ||
        typeof input.valueMilli !== 'number' ||
        Number.isNaN(input.valueMilli) ||
        input.valueMilli < 0 ||
        !allowedUnits.has(input.unit)
      ) {
        return {
          stage: 'validation',
          status: 'action-rejected',
          walWritten: false,
          sealed: false,
          policySatisfied: false,
        };
      }
      // Stage 2: Basis conflict check (no silent LWW)
      if (expectedBasis !== basis) {
        return {
          stage: 'conflict',
          status: 'conflict:stale-basis',
          walWritten: false,
          sealed: false,
          policySatisfied: false,
        };
      }
      // Stage 3: WAL intent write
      walSeq++;
      const intent = { seq: walSeq, basis, input };
      wal.push(intent);
      // Optional fault during Pack seal
      if (injectPackFault) {
        return {
          stage: 'persistence',
          status: 'intent-durable',
          walWritten: true,
          sealed: false,
          policySatisfied: false,
        };
      }
      const nextBasis = `basis_v${walSeq + 1}`;
      sealedPacks.push({ basis: nextBasis, intent });
      basis = nextBasis;
      return {
        stage: 'persistence',
        status: 'local-durable',
        basis: nextBasis,
        walWritten: true,
        sealed: true,
        policySatisfied: false, // no remote peer receipts locally
      };
    },
    applyProjectionWrite({ viewKind, assetId, patch }) {
      if (viewKind === 'AssetSummaryByCategory') {
        throw new Error('read-only:non-injective-view');
      }
      const target = rawStore.assets.find((a) => a.id === assetId);
      if (!target) throw new Error('not-found');
      for (const [k, v] of Object.entries(patch)) {
        if (!allowedFields.has(k)) throw new Error(`forbidden-field:${k}`);
        target[k] = v;
      }
      // Hidden fields and hiddenExtension stay intact
      return projectAsset(target);
    },
  };
}

// ============================================================
// 4. Execute T1–T7
// ============================================================
const run1 = generateArtifacts(fullOntologySchema, subsetPolicy, schemaCid, subsetPolicyDigest);
const run2 = generateArtifacts(fullOntologySchema, subsetPolicy, schemaCid, subsetPolicyDigest);

const hashes = {};
let t1Deterministic = true;
for (const fname of Object.keys(run1)) {
  const h1 = createHash('sha256').update(run1[fname], 'utf8').digest('hex');
  const h2 = createHash('sha256').update(run2[fname], 'utf8').digest('hex');
  if (h1 !== h2) t1Deterministic = false;
  hashes[fname] = h1;
  fs.writeFileSync(path.join(genDir, fname), run1[fname], 'utf8');
}
if (!t1Deterministic) throw new Error('T1 failed: non-deterministic generator output');

// T2: Subset pruning check
const consumerManifest = JSON.parse(run1['consumer-mcp.json']);
const builderManifest = JSON.parse(run1['builder-mcp.json']);
const t2NoInternalCostInArtifacts =
  !run1['client.kotoba'].includes('internalCost') &&
  !run1['client.mts'].includes('internalCost') &&
  !run1['consumer-mcp.json'].includes('internalCost');
const adapter = createTestAdapter({ currentSchemaCid: schemaCid, initialBasis: 'basis_v1' });
const qRes = adapter.queryObjectSet({ schemaCid, type: 'Asset', filter: { category: 'sensor' } });
let t2FilterRefused = false;
try {
  adapter.queryObjectSet({ schemaCid, type: 'Asset', filter: { internalCost: 100 } });
} catch (e) {
  t2FilterRefused = e.message === 'forbidden-field:internalCost';
}
const t2Pass = t2NoInternalCostInArtifacts && qRes.length === 1 && !('internalCost' in qRes[0]) && t2FilterRefused;
if (!t2Pass) throw new Error('T2 failed');

// T3: Schema CID mismatch negative control
let t3Refused = false;
try {
  adapter.queryObjectSet({ schemaCid: 'bafyreiaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', type: 'Asset', filter: {} });
} catch (e) {
  t3Refused = e.message === 'schema-cid-mismatch';
}
if (!t3Refused) throw new Error('T3 failed');

// T4: Builder / Consumer MCP capability separation
let t4BuilderRefused = false;
let t4ConsumerRefused = false;
try {
  adapter.invokeMcpTool(builderManifest, 'exec_record_observation', {});
} catch (e) {
  t4BuilderRefused = e.message === 'capability-denied:builder-no-data-write';
}
try {
  adapter.invokeMcpTool(consumerManifest, 'propose_schema_change', {});
} catch (e) {
  t4ConsumerRefused = e.message === 'capability-denied:consumer-no-schema-write';
}
if (!t4BuilderRefused || !t4ConsumerRefused) throw new Error('T4 failed');

// T5: Two-stage Action ack separation (business validation vs stale basis vs WAL intent-durable vs local-durable)
const t5InvalidBiz = adapter.execAction({
  schemaCid,
  action: 'RecordObservation',
  expectedBasis: 'basis_v1',
  input: { assetId: 'ast_001', ts: 1764501000, valueMilli: -5, unit: 'mC' },
});
const faultAdapter = createTestAdapter({ currentSchemaCid: schemaCid, initialBasis: 'basis_v1', injectPackFault: true });
const t5FaultPack = faultAdapter.execAction({
  schemaCid,
  action: 'RecordObservation',
  expectedBasis: 'basis_v1',
  input: { assetId: 'ast_001', ts: 1764501000, valueMilli: 24500, unit: 'mC' },
});
const t5LocalDurable = adapter.execAction({
  schemaCid,
  action: 'RecordObservation',
  expectedBasis: 'basis_v1',
  input: { assetId: 'ast_001', ts: 1764501000, valueMilli: 24500, unit: 'mC' },
});
const t5StaleBasis = adapter.execAction({
  schemaCid,
  action: 'RecordObservation',
  expectedBasis: 'basis_v1', // stale now that basis advanced to basis_v2
  input: { assetId: 'ast_001', ts: 1764501060, valueMilli: 24600, unit: 'mC' },
});
const t5Pass =
  t5InvalidBiz.status === 'action-rejected' &&
  !t5InvalidBiz.walWritten &&
  t5FaultPack.status === 'intent-durable' &&
  t5FaultPack.walWritten &&
  !t5FaultPack.sealed &&
  t5LocalDurable.status === 'local-durable' &&
  !t5LocalDurable.policySatisfied &&
  t5StaleBasis.status === 'conflict:stale-basis' &&
  !t5StaleBasis.walWritten;
if (!t5Pass) throw new Error('T5 failed');

// T6: Lens law & non-injective view refusal
const beforeRaw = JSON.stringify(adapter.getState().rawStore);
adapter.applyProjectionWrite({ viewKind: 'AssetRow', assetId: 'ast_001', patch: { name: 'Tokyo Substation Alpha' } });
const afterNoopRaw = JSON.stringify(adapter.getState().rawStore);
let t6NonInjectiveRefused = false;
try {
  adapter.applyProjectionWrite({ viewKind: 'AssetSummaryByCategory', assetId: 'ast_001', patch: { name: 'X' } });
} catch (e) {
  t6NonInjectiveRefused = e.message === 'read-only:non-injective-view';
}
const t6Pass = beforeRaw === afterNoopRaw && t6NonInjectiveRefused;
if (!t6Pass) throw new Error('T6 failed');

// T7: Live execution of generated client.mts under Node 26 --experimental-strip-types
const mtsDriver = `
import { SCHEMA_CID, createOntologyClient } from ${JSON.stringify(path.join(genDir, 'client.mts'))};
let basis = 'basis_v1';
const client = createOntologyClient({
  queryObjectSet: ({ schemaCid, filter }) => {
    if (schemaCid !== SCHEMA_CID) throw new Error('cid');
    return [{ id: 'ast_001', name: 'Tokyo Substation Alpha', category: 'sensor', active: true }];
  },
  fetchMediaMetadata: ({ mediaId }) => ({ mediaId, mimeType: 'application/pdf', totalBytes: 1048576, contentSha256: 'abc' }),
  streamMediaContents: ({ mediaId }) => ({ bytesRead: 1048576, sha256: 'abc' }),
  queryTimeSeriesWindow: () => ({ chunksFetched: 1, points: 1000 }),
  execAction: ({ expectedBasis, input }) => {
    if (expectedBasis !== basis) return { stage: 'conflict', status: 'conflict:stale-basis', walWritten: false, sealed: false, policySatisfied: false };
    basis = 'basis_v2';
    return { stage: 'persistence', status: 'local-durable', basis, walWritten: true, sealed: true, policySatisfied: false };
  },
});
const assets = client.queryAssets({ category: 'sensor', active: true });
const meta = client.fetchMediaMetadata('med_001');
const ack1 = client.execRecordObservation('basis_v1', { assetId: 'ast_001', ts: 1764501000, valueMilli: 24500, unit: 'mC' });
const ack2 = client.execRecordObservation('basis_v1', { assetId: 'ast_001', ts: 1764501060, valueMilli: 24600, unit: 'mC' });
console.log(JSON.stringify({ schemaCid: client.schemaCid, assetCount: assets.length, mediaBytes: meta.totalBytes, ack1: ack1.status, ack2: ack2.status }));
`;
const t7Raw = execFileSync('node', ['--experimental-strip-types', '--input-type=module', '-e', mtsDriver], {
  encoding: 'utf8',
});
const t7Parsed = JSON.parse(t7Raw.trim());
const t7Pass =
  t7Parsed.schemaCid === schemaCid &&
  t7Parsed.assetCount === 1 &&
  t7Parsed.mediaBytes === 1048576 &&
  t7Parsed.ack1 === 'local-durable' &&
  t7Parsed.ack2 === 'conflict:stale-basis';
if (!t7Pass) throw new Error(`T7 failed: ${t7Raw}`);

const outPath = path.join(__dirname, 'e4-l5-sdk-mcp-results.json');
fs.writeFileSync(
  outPath,
  JSON.stringify(
    {
      experiment: 'E4-l5-schema-cid-sdk-mcp-poc',
      timestamp_jst: new Date().toISOString(),
      schema_cid: schemaCid,
      subset_policy_digest: subsetPolicyDigest,
      generated_artifacts_sha256: hashes,
      tests: {
        T1_deterministic_generation: { passed: t1Deterministic },
        T2_subset_field_pruning: { passed: t2Pass, internal_cost_absent: t2NoInternalCostInArtifacts, filter_refused: t2FilterRefused },
        T3_schema_cid_pinning_negative: { passed: t3PassHelper(t3Refused), refused_with: 'schema-cid-mismatch' },
        T4_builder_consumer_mcp_separation: { passed: t4BuilderRefused && t4ConsumerRefused, builder_write_refused: t4BuilderRefused, consumer_schema_mutate_refused: t4ConsumerRefused },
        T5_two_stage_action_ack: {
          passed: t5Pass,
          invalid_business_status: t5InvalidBiz.status,
          pack_fault_status: t5FaultPack.status,
          local_commit_status: t5LocalDurable.status,
          stale_basis_status: t5StaleBasis.status,
        },
        T6_lens_law_and_non_injective_refusal: { passed: t6Pass, hidden_state_preserved: beforeRaw === afterNoopRaw, aggregate_write_refused: t6NonInjectiveRefused },
        T7_live_node26_mts_execution: { passed: t7Pass, output: t7Parsed },
      },
    },
    null,
    2
  ) + '\n',
  'utf8'
);
function t3PassHelper(b) { return b; }
console.log('E4_OK', outPath);
