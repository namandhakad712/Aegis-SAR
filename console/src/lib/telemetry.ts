/**
 * AEGIS-SAR v6 — telemetry feed contract (schema aegis.telemetry/1.0).
 *
 * The ONLY input of the Swarm Telemetry view. Produced by the pipeline's
 * feed builder from real gate tallies, real item IDs and real SHA-256
 * hashes. Absent / invalid feeds surface honestly — nothing is invented.
 */

export const TELEMETRY_SCHEMAS = ['aegis.telemetry/1.0', 'aegis.telemetry/2.0'] as const;

export interface TelemetryTotals {
  aoisWatched: number;
  aoisStrategic: number;
  negativeControls: number;
  scannedM2: number;
  verifiedCount: number;
  falseAlarmsOnControls: number;
}

export interface TreemapCell {
  label: string;
  areaM2: number;
  kind: string;
}

export interface LedgerRun {
  runId: string;
  utc: string;
  actor: string;
  aois: string[];
  sensors: string[];
  resolutionM: number;
  granuleItems: string[];
  gates: { passed: number; rejected: number };
  vision: { prosecutor: number; skeptic: number; verified: number };
  sha256: string;
  commit: string;
}

export interface NCPanel {
  aoi: string;
  name: string;
  scannedM2: number;
  alerts: number;
  verdict: 'PASS' | 'FAIL';
  epochs: string[];
}

/** v2 — one parallel finder-worker row for the Swarm Matrix. */
export interface WorkerRow {
  id: string;
  name: string;
  aois: string[];
  scannedM2: number;
  epochsRendered: number;
  candidates: number;
  tried: number;
  skepticRejected: number;
  verified: number;
  lastRunUtc: string;
}

/** v2 — skeptic-rejected confounder WITH visual proof imagery. */
export interface ConfounderCard {
  caseId: string;
  aoi: string;
  title: string;
  img: string;
  reasons: string[];
  zAll: number;
}

export interface Telemetry {
  schema: string;
  generatedUtc: string;
  totals: TelemetryTotals;
  treemap: TreemapCell[];
  ledger: LedgerRun[];
  negativeControls: NCPanel[];
  workers?: WorkerRow[];
  confounderCards?: ConfounderCard[];
}

export type TelemetryStatus = 'ok' | 'invalid';

export interface TelemetryLoadResult {
  status: TelemetryStatus;
  telemetry: Telemetry | null;
  error: string | null;
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function num(v: unknown): number {
  return typeof v === 'number' && Number.isFinite(v) ? v : 0;
}

function str(v: unknown): string {
  return typeof v === 'string' ? v : '';
}

function strArr(v: unknown): string[] {
  return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
}

function parseTelemetry(raw: unknown): Telemetry {
  if (!isRecord(raw)) throw new Error('telemetry must be a JSON object');
  if (!TELEMETRY_SCHEMAS.includes(raw['schema'] as (typeof TELEMETRY_SCHEMAS)[number])) {
    throw new Error(`schema must be one of ${TELEMETRY_SCHEMAS.join(', ')}, got ${String(raw['schema'])}`);
  }
  const totalsRaw = isRecord(raw['totals']) ? raw['totals'] : {};
  const treemap = Array.isArray(raw['treemap'])
    ? raw['treemap'].map((c, i) => {
        if (!isRecord(c)) throw new Error(`treemap[${i}] must be an object`);
        return { label: str(c['label']), areaM2: num(c['areaM2']), kind: str(c['kind']) };
      })
    : [];
  const ledger = Array.isArray(raw['ledger'])
    ? raw['ledger'].map((r, i) => {
        if (!isRecord(r)) throw new Error(`ledger[${i}] must be an object`);
        const gates = isRecord(r['gates']) ? r['gates'] : {};
        const vision = isRecord(r['vision']) ? r['vision'] : {};
        return {
          runId: str(r['runId']),
          utc: str(r['utc']),
          actor: str(r['actor']),
          aois: strArr(r['aois']),
          sensors: strArr(r['sensors']),
          resolutionM: num(r['resolutionM']),
          granuleItems: strArr(r['granuleItems']),
          gates: { passed: num(gates['passed']), rejected: num(gates['rejected']) },
          vision: {
            prosecutor: num(vision['prosecutor']),
            skeptic: num(vision['skeptic']),
            verified: num(vision['verified']),
          },
          sha256: str(r['sha256']),
          commit: str(r['commit']),
        };
      })
    : [];
  const ncs = Array.isArray(raw['negativeControls'])
    ? raw['negativeControls'].map((n, i) => {
        if (!isRecord(n)) throw new Error(`negativeControls[${i}] must be an object`);
        const verdict = str(n['verdict']).toUpperCase();
        return {
          aoi: str(n['aoi']),
          name: str(n['name']),
          scannedM2: num(n['scannedM2']),
          alerts: num(n['alerts']),
          verdict: verdict === 'FAIL' ? ('FAIL' as const) : ('PASS' as const),
          epochs: strArr(n['epochs']),
        };
      })
    : [];
  const workers = Array.isArray(raw['workers'])
    ? raw['workers'].map((w, i) => {
        if (!isRecord(w)) throw new Error(`workers[${i}] must be an object`);
        return {
          id: str(w['id']),
          name: str(w['name']),
          aois: strArr(w['aois']),
          scannedM2: num(w['scannedM2']),
          epochsRendered: num(w['epochsRendered']),
          candidates: num(w['candidates']),
          tried: num(w['tried']),
          skepticRejected: num(w['skepticRejected']),
          verified: num(w['verified']),
          lastRunUtc: str(w['lastRunUtc']),
        };
      })
    : undefined;
  const cards = Array.isArray(raw['confounderCards'])
    ? raw['confounderCards'].map((c, i) => {
        if (!isRecord(c)) throw new Error(`confounderCards[${i}] must be an object`);
        return {
          caseId: str(c['caseId']),
          aoi: str(c['aoi']),
          title: str(c['title']),
          img: str(c['img']),
          reasons: strArr(c['reasons']),
          zAll: num(c['zAll']),
        };
      })
    : undefined;
  return {
    schema: TELEMETRY_SCHEMAS[1],
    generatedUtc: str(raw['generatedUtc']),
    totals: {
      aoisWatched: num(totalsRaw['aoisWatched']),
      aoisStrategic: num(totalsRaw['aoisStrategic']),
      negativeControls: num(totalsRaw['negativeControls']),
      scannedM2: num(totalsRaw['scannedM2']),
      verifiedCount: num(totalsRaw['verifiedCount']),
      falseAlarmsOnControls: num(totalsRaw['falseAlarmsOnControls']),
    },
    treemap,
    ledger,
    negativeControls: ncs,
    workers,
    confounderCards: cards,
  };
}

/** Boot-time telemetry fetch. Absent / invalid feeds resolve honestly. */
export async function loadTelemetry(): Promise<TelemetryLoadResult> {
  try {
    const url = new URL('data/telemetry.json', document.baseURI);
    const res = await fetch(url.href, { cache: 'no-store' });
    if (!res.ok) {
      return { status: 'invalid', telemetry: null, error: `TELEMETRY HTTP ${res.status}` };
    }
    const raw: unknown = await res.json();
    return { status: 'ok', telemetry: parseTelemetry(raw), error: null };
  } catch (err) {
    return {
      status: 'invalid',
      telemetry: null,
      error: err instanceof Error ? `TELEMETRY UNREACHABLE: ${err.message.toUpperCase()}` : 'TELEMETRY UNREACHABLE',
    };
  }
}
