// Deterministic L5 TypeScript Ontology SDK (.mts)
// Generated from IPLD Schema CID: bafyreiebrj5jzvewyau7xdzsgrpulwrcvdzyhrr6zvhcsltl3uoivcxyhq
// Subset policy digest: 18e9e89340c34356aa6e57bd12760967e41ff0328f1db47c5e1bda2529897c42

export const SCHEMA_CID = "bafyreiebrj5jzvewyau7xdzsgrpulwrcvdzyhrr6zvhcsltl3uoivcxyhq" as const;
export const SUBSET_POLICY_DIGEST = "18e9e89340c34356aa6e57bd12760967e41ff0328f1db47c5e1bda2529897c42" as const;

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
  readonly id: string;
  readonly name: string;
  readonly category: string;
  readonly active: boolean;
  readonly manualMedia?: MediaReference;
  readonly telemetrySeries?: TimeSeriesReference;
}

export interface Observation {
  readonly id: string;
  readonly assetId: string;
  readonly ts: number;
  readonly valueMilli: number;
  readonly unit: string;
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
