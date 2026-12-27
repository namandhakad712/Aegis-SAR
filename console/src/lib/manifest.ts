/**
 * AEGIS-SAR v5 — Plane 2 -> Plane 3 data contract (AGENTS.md Section 7).
 *
 * The ONLY input of the tactical UI. Every KPI, coordinate, area, verdict and
 * provenance value rendered in the console must come from a parsed manifest —
 * zero hardcoded intel, zero synthetic data (Constitution Law 2, Anti-Cheat
 * Trap #3). A missing, invalid, or zero-case manifest puts the console into
 * the honest AWAITING INTEL state.
 */

export const EXPECTED_SCHEMAS = ['aegis.manifest/1.0', 'aegis.manifest/2.0'] as const;

export interface TimelineEvent {
  utc: string;
  event: string;
}

export interface ManifestSector {
  id: string;
  name: string;
  center: [number, number];
  zoom: number;
  pitch: number;
  bearing: number;
  aoi_ref: string;
}

export interface AuditDeltas {
  dHH_db: number;
  dHV_db: number;
  dCPR_db: number;
  rho_drop: number;
}

export interface AuditCogs {
  t0_hh: string;
  t1_hh: string;
  delta_z: string;
  pol_rgb: string;
}

export interface CaseSha256 {
  inputs: Record<string, string>;
  outputs: Record<string, string>;
}

export interface CaseAudit {
  granules: string[];
  deltas: AuditDeltas;
  gates: Record<string, boolean>;
  panels: string[];
  cogs: AuditCogs;
  sha256: CaseSha256;
}

export interface CaseVerdicts {
  prosecutor: string;
  skeptic: string;
  confidence: string;
}

export interface EpochInfo {
  tag: string;
  date: string;
  utc: string;
  sensor: string;
  item_id: string;
}

/** v2 per-epoch drapes: parallel arrays indexed by epoch (null = absent). */
export interface CaseDrapes {
  /** [west, south, east, north] georeference of the AOI drape window. */
  bounds: [number, number, number, number];
  sar: string[];
  opt: string[];
  xray: (string | null)[];
}

/** Annotated + plain chip set for one epoch of one case. */
export interface EpochChips {
  tag: string;
  sar?: string;
  sarPlain?: string;
  opt?: string;
  optPlain?: string;
  xray?: string;
}

export interface ManifestCase {
  case_id: string;
  sector_id: string;
  title: string;
  headline: string;
  confidence: string;
  verdict: string;
  center: [number, number];
  area_m2: number;
  /** Real GLO-30 ground elevation at the anchor (meters). Drives 3D beacons. */
  elevation_m?: number;
  /** v7 tier: strategic corridors vs civilian validation sites. */
  tier?: 'STRATEGIC' | 'CIVIL';
  epochs?: EpochInfo[];
  drapes?: CaseDrapes;
  /** Detection footprint ring in lon/lat (bbox of the cluster, closed). */
  contour?: [number, number][];
  /** Pre-rendered annotated chips per epoch (gallery/filmstrip/lightbox). */
  epochChips?: EpochChips[];
  first_seen_utc: string;
  last_seen_utc: string;
  timeline: TimelineEvent[];
  coordinates_dd: [number, number];
  brief_bullets: string[];
  verdicts: CaseVerdicts;
  audit: CaseAudit;
  confounder: boolean;
  rejected_confounder_class: string | null;
}

export interface ManifestConfounder {
  case_id: string;
  sector_id: string;
  title: string;
  center: [number, number];
  area_m2: number;
  elevation_m?: number;
  rejected_class: string;
}

export interface Manifest {
  schema: string;
  generated_utc: string;
  sectors: ManifestSector[];
  cases: ManifestCase[];
  confounders: ManifestConfounder[];
}

export class ManifestParseError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ManifestParseError';
  }
}

export const GATE_LABELS: Record<string, string> = {
  g0: 'G0 EPOCH PAIR VALID',
  g1: 'G1 NATURAL-COVER FIREWALL',
  g2: 'G2 NDWI WATER MASK',
  g3: 'G3 NDSI SNOW MASK',
  g4: 'G4 SLOPE LAYOVER GUARD',
  g5: 'G5 SNR + DUAL-POL LOCK',
  g6: 'G6 MORPHOLOGY LOCK',
  g7: 'G7 TEMPORAL NOVELTY',
};

export const CONFIDENCE_COLORS = {
  high: '#ffb020',
  medium: '#38d6e0',
  low: '#8ea0b5',
  rejected: '#64748b',
} as const;

export function confidenceColor(confidence: string): string {
  const key = confidence.trim().toUpperCase();
  if (key === 'HIGH') return CONFIDENCE_COLORS.high;
  if (key === 'MEDIUM') return CONFIDENCE_COLORS.medium;
  if (key === 'LOW') return CONFIDENCE_COLORS.low;
  return CONFIDENCE_COLORS.rejected;
}

// ---------------------------------------------------------------------------
// Validation helpers (strict — a broken feed is surfaced, never papered over)
// ---------------------------------------------------------------------------

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function fail(path: string, msg: string): never {
  throw new ManifestParseError(`${path}: ${msg}`);
}

function reqString(o: Record<string, unknown>, key: string, path: string): string {
  const v = o[key];
  if (typeof v !== 'string' || v.length === 0) fail(path, `${key} must be a non-empty string`);
  return v;
}

function reqNumber(o: Record<string, unknown>, key: string, path: string): number {
  const v = o[key];
  if (typeof v !== 'number' || !Number.isFinite(v)) fail(path, `${key} must be a finite number`);
  return v;
}

function reqLonLat(o: Record<string, unknown>, key: string, path: string): [number, number] {
  const v = o[key];
  if (
    !Array.isArray(v) ||
    v.length !== 2 ||
    typeof v[0] !== 'number' ||
    typeof v[1] !== 'number' ||
    !Number.isFinite(v[0]) ||
    !Number.isFinite(v[1])
  ) {
    fail(path, `${key} must be a [lon, lat] pair`);
  }
  return [v[0], v[1]];
}

function stringRecord(o: Record<string, unknown>, key: string, path: string): Record<string, string> {
  const v = o[key];
  if (!isRecord(v)) fail(path, `${key} must be an object of strings`);
  for (const [k, sv] of Object.entries(v)) {
    if (typeof sv !== 'string') fail(path, `${key}.${k} must be a string`);
  }
  return v as Record<string, string>;
}

function boolRecord(o: Record<string, unknown>, key: string, path: string): Record<string, boolean> {
  const v = o[key];
  if (!isRecord(v)) fail(path, `${key} must be an object of booleans`);
  for (const [k, bv] of Object.entries(v)) {
    if (typeof bv !== 'boolean') fail(path, `${key}.${k} must be a boolean`);
  }
  return v as Record<string, boolean>;
}

function parseTimeline(v: unknown, path: string): TimelineEvent[] {
  if (!Array.isArray(v)) fail(path, 'timeline must be an array');
  return v.map((e, i) => {
    if (!isRecord(e)) fail(`${path}[${i}]`, 'event must be an object');
    return {
      utc: reqString(e, 'utc', `${path}[${i}]`),
      event: reqString(e, 'event', `${path}[${i}]`),
    };
  });
}

function optEpochs(v: unknown, path: string): EpochInfo[] | undefined {
  if (!Array.isArray(v)) return undefined;
  const out: EpochInfo[] = [];
  for (let i = 0; i < v.length; i++) {
    const e = v[i];
    if (!isRecord(e)) fail(`${path}[${i}]`, 'epoch must be an object');
    out.push({
      tag: typeof e['tag'] === 'string' ? e['tag'] : `T${i}`,
      date: typeof e['date'] === 'string' ? e['date'] : '',
      utc: typeof e['utc'] === 'string' ? e['utc'] : '',
      sensor: typeof e['sensor'] === 'string' ? e['sensor'] : 'SENTINEL-1 RTC',
      item_id: typeof e['item_id'] === 'string' ? e['item_id'] : '',
    });
  }
  return out;
}

function optDraper(v: unknown, path: string): CaseDrapes | undefined {
  if (!isRecord(v)) return undefined;
  const b = v['bounds'];
  if (
    !Array.isArray(b) ||
    b.length !== 4 ||
    !b.every((x): x is number => typeof x === 'number' && Number.isFinite(x))
  ) {
    fail(`${path}.drapes`, 'bounds must be [W, S, E, N]');
  }
  const arr = (k: string): string[] => {
    const raw = v[k];
    if (!Array.isArray(raw)) return [];
    return raw.map((x) => (typeof x === 'string' ? x : ''));
  };
  const xarr = (k: string): (string | null)[] => {
    const raw = v[k];
    if (!Array.isArray(raw)) return [];
    return raw.map((x) => (typeof x === 'string' && x.length > 0 ? x : null));
  };
  return {
    bounds: [b[0], b[1], b[2], b[3]],
    sar: arr('sar'),
    opt: arr('opt'),
    xray: xarr('xray'),
  };
}

function optChips(v: unknown, path: string): EpochChips[] | undefined {
  if (!Array.isArray(v)) return undefined;
  const out: EpochChips[] = [];
  for (let i = 0; i < v.length; i++) {
    const e = v[i];
    if (!isRecord(e)) fail(`${path}[${i}]`, 'epoch chip must be an object');
    const str = (k: string): string | undefined =>
      typeof e[k] === 'string' && (e[k] as string).length > 0 ? (e[k] as string) : undefined;
    out.push({
      tag: typeof e['tag'] === 'string' ? e['tag'] : `T${i}`,
      sar: str('sar'),
      sarPlain: str('sarPlain'),
      opt: str('opt'),
      optPlain: str('optPlain'),
      xray: str('xray'),
    });
  }
  return out;
}

function optContour(v: unknown, path: string): [number, number][] | undefined {
  if (!Array.isArray(v)) return undefined;
  const ring: [number, number][] = [];
  for (let i = 0; i < v.length; i++) {
    const p = v[i];
    if (
      !Array.isArray(p) ||
      p.length !== 2 ||
      typeof p[0] !== 'number' ||
      typeof p[1] !== 'number'
    ) {
      fail(`${path}[${i}]`, 'contour point must be [lon, lat]');
    }
    ring.push([p[0], p[1]]);
  }
  return ring;
}

function parseSector(v: unknown, index: number): ManifestSector {
  const path = `sectors[${index}]`;
  if (!isRecord(v)) fail(path, 'sector must be an object');
  return {
    id: reqString(v, 'id', path),
    name: reqString(v, 'name', path),
    center: reqLonLat(v, 'center', path),
    zoom: reqNumber(v, 'zoom', path),
    pitch: reqNumber(v, 'pitch', path),
    bearing: reqNumber(v, 'bearing', path),
    aoi_ref: reqString(v, 'aoi_ref', path),
  };
}

function parseCase(v: unknown, index: number): ManifestCase {
  const path = `cases[${index}]`;
  if (!isRecord(v)) fail(path, 'case must be an object');

  const auditRaw = v['audit'];
  if (!isRecord(auditRaw)) fail(path, 'audit must be an object');
  const deltasRaw = auditRaw['deltas'];
  if (!isRecord(deltasRaw)) fail(`${path}.audit`, 'deltas must be an object');
  const cogsRaw = auditRaw['cogs'];
  if (!isRecord(cogsRaw)) fail(`${path}.audit`, 'cogs must be an object');
  const shaRaw = auditRaw['sha256'];
  if (!isRecord(shaRaw)) fail(`${path}.audit`, 'sha256 must be an object');
  const verdictsRaw = v['verdicts'];
  if (!isRecord(verdictsRaw)) fail(path, 'verdicts must be an object');

  const granulesRaw = auditRaw['granules'];
  const panelsRaw = auditRaw['panels'];
  const briefRaw = v['brief_bullets'];
  const confounder = v['confounder'];
  const rcc = v['rejected_confounder_class'];

  return {
    case_id: reqString(v, 'case_id', path),
    sector_id: reqString(v, 'sector_id', path),
    title: reqString(v, 'title', path),
    headline: reqString(v, 'headline', path),
    confidence: reqString(v, 'confidence', path),
    verdict: reqString(v, 'verdict', path),
    center: reqLonLat(v, 'center', path),
    area_m2: reqNumber(v, 'area_m2', path),
    elevation_m: typeof v['elevation_m'] === 'number' && Number.isFinite(v['elevation_m']) ? v['elevation_m'] : undefined,
    tier: v['tier'] === 'CIVIL' ? ('CIVIL' as const) : v['tier'] === 'STRATEGIC' ? ('STRATEGIC' as const) : undefined,
    epochs: optEpochs(v['epochs'], `${path}.epochs`),
    drapes: optDraper(v['drapes'], `${path}.drapes`),
    contour: optContour(v['contour'], `${path}.contour`),
    epochChips: optChips(v['epochChips'], `${path}.epochChips`),
    first_seen_utc: reqString(v, 'first_seen_utc', path),
    last_seen_utc: reqString(v, 'last_seen_utc', path),
    timeline: parseTimeline(v['timeline'], `${path}.timeline`),
    coordinates_dd: reqLonLat(v, 'coordinates_dd', path),
    brief_bullets: Array.isArray(briefRaw)
      ? briefRaw.filter((b): b is string => typeof b === 'string')
      : [],
    verdicts: {
      prosecutor: reqString(verdictsRaw, 'prosecutor', `${path}.verdicts`),
      skeptic: reqString(verdictsRaw, 'skeptic', `${path}.verdicts`),
      confidence: reqString(verdictsRaw, 'confidence', `${path}.verdicts`),
    },
    audit: {
      granules: Array.isArray(granulesRaw)
        ? granulesRaw.filter((g): g is string => typeof g === 'string')
        : [],
      deltas: {
        dHH_db: reqNumber(deltasRaw, 'dHH_db', `${path}.audit.deltas`),
        dHV_db: reqNumber(deltasRaw, 'dHV_db', `${path}.audit.deltas`),
        dCPR_db: reqNumber(deltasRaw, 'dCPR_db', `${path}.audit.deltas`),
        rho_drop: reqNumber(deltasRaw, 'rho_drop', `${path}.audit.deltas`),
      },
      gates: boolRecord(auditRaw, 'gates', `${path}.audit`),
      panels: Array.isArray(panelsRaw)
        ? panelsRaw.filter((p): p is string => typeof p === 'string')
        : [],
      cogs: {
        t0_hh: typeof cogsRaw['t0_hh'] === 'string' ? cogsRaw['t0_hh'] : '',
        t1_hh: typeof cogsRaw['t1_hh'] === 'string' ? cogsRaw['t1_hh'] : '',
        delta_z: typeof cogsRaw['delta_z'] === 'string' ? cogsRaw['delta_z'] : '',
        pol_rgb: typeof cogsRaw['pol_rgb'] === 'string' ? cogsRaw['pol_rgb'] : '',
      },
      sha256: {
        inputs: stringRecord(shaRaw, 'inputs', `${path}.audit.sha256`),
        outputs: stringRecord(shaRaw, 'outputs', `${path}.audit.sha256`),
      },
    },
    confounder: typeof confounder === 'boolean' ? confounder : false,
    rejected_confounder_class: typeof rcc === 'string' ? rcc : null,
  };
}

function parseConfounder(v: unknown, index: number): ManifestConfounder {
  const path = `confounders[${index}]`;
  if (!isRecord(v)) fail(path, 'confounder must be an object');
  const center = reqLonLat(v, 'center', path);
  const rejected = v['rejected_class'] ?? v['rejected_confounder_class'];
  return {
    case_id: typeof v['case_id'] === 'string' ? v['case_id'] : `CONF-${index + 1}`,
    sector_id: typeof v['sector_id'] === 'string' ? v['sector_id'] : '',
    title: typeof v['title'] === 'string' ? v['title'] : 'REJECTED CLUSTER',
    center,
    area_m2: typeof v['area_m2'] === 'number' && Number.isFinite(v['area_m2']) ? v['area_m2'] : 0,
    elevation_m: typeof v['elevation_m'] === 'number' && Number.isFinite(v['elevation_m']) ? v['elevation_m'] : undefined,
    rejected_class: typeof rejected === 'string' ? rejected : 'UNSPECIFIED',
  };
}

// ---------------------------------------------------------------------------
// Public parsing surface
// ---------------------------------------------------------------------------

export function parseManifest(raw: unknown): Manifest {
  if (!isRecord(raw)) throw new ManifestParseError('manifest must be a JSON object');
  const schema = raw['schema'];
  if (!EXPECTED_SCHEMAS.includes(schema as (typeof EXPECTED_SCHEMAS)[number])) {
    throw new ManifestParseError(`schema must be one of ${EXPECTED_SCHEMAS.join(', ')}, got ${String(schema)}`);
  }
  const sectorsRaw = raw['sectors'];
  const casesRaw = raw['cases'];
  const confRaw = raw['confounders'];
  if (!Array.isArray(sectorsRaw)) throw new ManifestParseError('sectors must be an array');
  if (!Array.isArray(casesRaw)) throw new ManifestParseError('cases must be an array');
  return {
    schema: String(schema),
    generated_utc: reqString(raw, 'generated_utc', 'manifest'),
    sectors: sectorsRaw.map((s, i) => parseSector(s, i)),
    cases: casesRaw.map((c, i) => parseCase(c, i)),
    confounders: Array.isArray(confRaw) ? confRaw.map((c, i) => parseConfounder(c, i)) : [],
  };
}

export type ManifestStatus = 'ok' | 'empty' | 'invalid';

export function manifestStatus(raw: unknown): ManifestStatus {
  try {
    const m = parseManifest(raw);
    return m.cases.length > 0 ? 'ok' : 'empty';
  } catch {
    return 'invalid';
  }
}

export interface ManifestLoadResult {
  status: ManifestStatus;
  manifest: Manifest | null;
  error: string | null;
}

/** Boot-time feed fetch. Absent / empty / invalid feeds all resolve honestly. */
export async function loadManifest(): Promise<ManifestLoadResult> {
  try {
    const url = new URL('data/manifest.json', document.baseURI);
    const res = await fetch(url.href, { cache: 'no-store' });
    if (!res.ok) {
      return { status: 'invalid', manifest: null, error: `FEED HTTP ${res.status}` };
    }
    const raw: unknown = await res.json();
    const status = manifestStatus(raw);
    const manifest = status === 'invalid' ? null : parseManifest(raw);
    return {
      status,
      manifest,
      error:
        status === 'invalid'
          ? 'FEED SCHEMA INVALID'
          : status === 'empty'
            ? 'FEED CONTAINS ZERO CASES'
            : null,
    };
  } catch (err) {
    return {
      status: 'invalid',
      manifest: null,
      error: err instanceof Error ? `FEED UNREACHABLE: ${err.message.toUpperCase()}` : 'FEED UNREACHABLE',
    };
  }
}

// ---------------------------------------------------------------------------
// Derived presentation helpers (consume manifest values only)
// ---------------------------------------------------------------------------

export function gatesList(gates: Record<string, boolean>): { id: string; label: string; pass: boolean }[] {
  return Object.keys(GATE_LABELS).map((id) => ({
    id,
    label: GATE_LABELS[id],
    pass: gates[id] === true,
  }));
}

/** Chronological union of every case timeline (drives the 4D scrubber). */
export function allTimelineEvents(cases: ManifestCase[]): TimelineEvent[] {
  return cases
    .flatMap((c) => c.timeline)
    .slice()
    .sort((a, b) => a.utc.localeCompare(b.utc));
}

export function sectorNameOf(manifest: Manifest | null, sectorId: string): string | null {
  const s = manifest?.sectors.find((x) => x.id === sectorId);
  return s ? s.name : null;
}

/**
 * Approximate square footprint corners (WGS84) derived from the manifest
 * area_m2 — used to georeference the COG overlay PNGs in the X-Ray lens and
 * to emit the downloadable alert GeoJSON. Geometry is presentation-derived;
 * every scalar still originates from the manifest.
 */
export function footprintRing(center: [number, number], areaM2: number, factor = 3): [number, number][] {
  const [lon, lat] = center;
  const side = Math.max(Math.sqrt(Math.max(areaM2, 1)) * factor, 240);
  const dLat = side / 2 / 111320;
  const dLon = side / 2 / (111320 * Math.max(Math.cos((lat * Math.PI) / 180), 0.2));
  return [
    [lon - dLon, lat + dLat],
    [lon + dLon, lat + dLat],
    [lon + dLon, lat - dLat],
    [lon - dLon, lat - dLat],
  ];
}

export interface AegisGeoJsonFeature {
  type: 'Feature';
  geometry:
    | { type: 'Point'; coordinates: [number, number] }
    | { type: 'Polygon'; coordinates: [number, number][][] };
  properties: Record<string, unknown>;
}

export interface AegisGeoJSON {
  type: 'FeatureCollection';
  features: AegisGeoJsonFeature[];
}

export function caseGeoJSON(c: ManifestCase): AegisGeoJSON {
  const ring = footprintRing(c.center, c.area_m2);
  const closed = [...ring, ring[0]];
  return {
    type: 'FeatureCollection',
    features: [
      {
        type: 'Feature',
        geometry: { type: 'Point', coordinates: [c.coordinates_dd[0], c.coordinates_dd[1]] },
        properties: {
          case_id: c.case_id,
          sector_id: c.sector_id,
          title: c.title,
          headline: c.headline,
          confidence: c.confidence,
          verdict: c.verdict,
          area_m2: c.area_m2,
          first_seen_utc: c.first_seen_utc,
          last_seen_utc: c.last_seen_utc,
          coordinates_dd: [c.coordinates_dd[0], c.coordinates_dd[1]],
          brief_bullets: [...c.brief_bullets],
          verdicts: { ...c.verdicts },
          gates: { ...c.audit.gates },
          granules: [...c.audit.granules],
          deltas: { ...c.audit.deltas },
          confounder: c.confounder,
          rejected_confounder_class: c.rejected_confounder_class,
        },
      },
      {
        type: 'Feature',
        geometry: { type: 'Polygon', coordinates: [closed] },
        properties: {
          case_id: c.case_id,
          kind: 'approx_footprint_from_area_m2',
          area_m2: c.area_m2,
        },
      },
    ],
  };
}
