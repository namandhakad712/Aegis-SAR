import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  CONFIDENCE_COLORS,
  EXPECTED_SCHEMA,
  ManifestParseError,
  allTimelineEvents,
  caseGeoJSON,
  confidenceColor,
  footprintRing,
  gatesList,
  manifestStatus,
  parseManifest,
  sectorNameOf,
  type Manifest,
} from '../src/lib/manifest';
import { coordText, formatArea, formatUtc, formatUtcDate } from '../src/lib/format';

/**
 * Unit truth tests for the Plane 2 -> Plane 3 manifest contract
 * (AGENTS.md Section 7). The fixture is schema-realistic and lives under
 * tests/fixtures ONLY — it must NEVER be copied into web/public/data (Law 2).
 */

const FIXTURE_PATH = fileURLToPath(new URL('./fixtures/manifest.sample.json', import.meta.url));
const FIXTURE_RAW = readFileSync(FIXTURE_PATH, 'utf8');
const FIXTURE_JSON: unknown = JSON.parse(FIXTURE_RAW);
const manifest: Manifest = parseManifest(FIXTURE_JSON);
const firstCase = manifest.cases[0];

describe('manifest contract parsing', () => {
  it('parses the schema-realistic fixture against the pinned schema', () => {
    expect(manifest.schema).toBe(EXPECTED_SCHEMA);
    expect(manifest.schema).toBe('aegis.manifest/1.0');
    expect(manifest.generated_utc).toBe('2026-12-24T09:15:00Z');
    expect(manifest.sectors).toHaveLength(2);
    expect(manifest.cases).toHaveLength(2);
    expect(manifest.confounders).toHaveLength(1);
  });

  it('maps sectors with camera + AOI provenance fields', () => {
    const s0 = manifest.sectors[0];
    expect(s0.id).toBe('THAR-EAST');
    expect(s0.center).toEqual([70.85, 27.15]);
    expect(s0.zoom).toBe(10.5);
    expect(s0.pitch).toBe(55);
    expect(s0.bearing).toBe(-18);
    expect(s0.aoi_ref).toContain('public_benchmarks.geojson');
  });

  it('keeps the full case audit block intact (granules, deltas, gates, panels, cogs, sha256)', () => {
    expect(firstCase.case_id).toBe('CASE-0001');
    expect(firstCase.audit.granules).toHaveLength(2);
    expect(firstCase.audit.granules[0]).toMatch(/^NISAR_L2_PR_GCOV_/);
    expect(firstCase.audit.deltas).toEqual({ dHH_db: 6.8, dHV_db: 4.1, dCPR_db: 2.3, rho_drop: 0.31 });
    expect(Object.keys(firstCase.audit.gates)).toHaveLength(8);
    expect(firstCase.audit.panels).toHaveLength(6);
    expect(firstCase.audit.cogs.t0_hh).toContain('CASE-0001');
    for (const sha of Object.values(firstCase.audit.sha256.inputs)) {
      expect(sha).toMatch(/^[0-9a-f]{64}$/);
    }
    for (const sha of Object.values(firstCase.audit.sha256.outputs)) {
      expect(sha).toMatch(/^[0-9a-f]{64}$/);
    }
  });

  it('rejects broken feeds loudly (never papered over)', () => {
    expect(() => parseManifest(null)).toThrow(ManifestParseError);
    expect(() => parseManifest('nope')).toThrow(ManifestParseError);
    const wrongSchema = JSON.parse(FIXTURE_RAW) as Record<string, unknown>;
    wrongSchema['schema'] = 'aegis.manifest/9.9';
    expect(() => parseManifest(wrongSchema)).toThrow(/schema must be aegis.manifest\/1\.0/);
    const missing = JSON.parse(FIXTURE_RAW) as Record<string, unknown>;
    delete missing.cases;
    expect(() => parseManifest(missing)).toThrow('cases must be an array');
    const badCase = JSON.parse(FIXTURE_RAW) as { cases: Record<string, unknown>[] };
    delete badCase.cases[0].center;
    expect(() => parseManifest(badCase)).toThrow(/center must be a \[lon, lat\] pair/);
  });

  it('classifies absent / empty / invalid feeds honestly', () => {
    expect(manifestStatus(FIXTURE_JSON)).toBe('ok');
    expect(manifestStatus({ schema: EXPECTED_SCHEMA, generated_utc: 'x', sectors: [], cases: [] })).toBe('empty');
    expect(manifestStatus(undefined)).toBe('invalid');
    expect(manifestStatus({ schema: 'nope' })).toBe('invalid');
  });
});

describe('KPI mapping (every rendered number traces to the manifest)', () => {
  it('maps gates g0-g7 in fixed order with pass flags', () => {
    const gates = gatesList(firstCase.audit.gates);
    expect(gates.map((g) => g.id)).toEqual(['g0', 'g1', 'g2', 'g3', 'g4', 'g5', 'g6', 'g7']);
    expect(gates.every((g) => g.pass)).toBe(true);
    expect(gates[0].label).toBe('G0 EPOCH PAIR VALID');
    expect(gates[7].label).toBe('G7 TEMPORAL NOVELTY');
    const failing = gatesList({ g0: true });
    expect(failing[1].pass).toBe(false);
  });

  it('builds the chronological union timeline for the 4D scrubber', () => {
    const events = allTimelineEvents(manifest.cases);
    expect(events.length).toBe(5);
    const utcs = events.map((e) => e.utc);
    expect([...utcs].sort((a, b) => a.localeCompare(b))).toEqual(utcs);
    expect(events[0].utc).toBe('2026-11-02T06:04:55Z');
    expect(events[events.length - 1].utc).toBe('2026-11-26T05:58:03Z');
  });

  it('resolves sector display names', () => {
    expect(sectorNameOf(manifest, 'THAR-EAST')).toBe('THAR EAST');
    expect(sectorNameOf(manifest, 'NOPE')).toBeNull();
    expect(sectorNameOf(null, 'THAR-EAST')).toBeNull();
  });

  it('colors confidence exactly per the beacon contract', () => {
    expect(CONFIDENCE_COLORS.high).toBe('#ffb020');
    expect(CONFIDENCE_COLORS.medium).toBe('#38d6e0');
    expect(CONFIDENCE_COLORS.low).toBe('#8ea0b5');
    expect(confidenceColor('HIGH')).toBe('#ffb020');
    expect(confidenceColor('medium')).toBe('#38d6e0');
    expect(confidenceColor('LOW')).toBe('#8ea0b5');
    expect(confidenceColor('GARBAGE')).toBe(CONFIDENCE_COLORS.rejected);
  });
});

describe('byte-exact rendering helpers (receipt↔UI parity contract)', () => {
  it('renders coordinates_dd without any rounding or reordering beyond lat,lon', () => {
    expect(coordText(firstCase.coordinates_dd)).toBe('27.1471, 70.8542');
    expect(coordText(manifest.cases[1].coordinates_dd)).toBe('23.8522, 69.6488');
  });

  it('formats area and UTC deterministically', () => {
    expect(formatArea(firstCase.area_m2)).toBe('25,000 m²');
    expect(formatArea(manifest.cases[1].area_m2)).toBe('4,900 m²');
    expect(formatUtc('2026-11-14T06:02:11Z')).toBe('2026-11-14 06:02Z');
    expect(formatUtc('')).toBe('—');
    expect(formatUtcDate('2026-11-14T06:02:11Z')).toBe('2026-11-14');
    expect(formatUtcDate('')).toBe('—');
  });
});

describe('footprint geometry + GeoJSON export', () => {
  it('derives a square ring scaled by area_m2 with a hard minimum', () => {
    const ring = footprintRing(firstCase.center, firstCase.area_m2);
    expect(ring).toHaveLength(4);
    const dLat = Math.abs(ring[0][1] - ring[3][1]);
    expect(dLat * 111320).toBeCloseTo(Math.sqrt(25000) * 3, 0);
    const tiny = footprintRing([0, 0], 1);
    expect(Math.abs(tiny[0][1] - tiny[3][1]) * 111320).toBeGreaterThanOrEqual(239.999);
  });

  it('emits a GeoJSON FeatureCollection with the byte-exact alert point and closed footprint', () => {
    const gj = caseGeoJSON(firstCase);
    expect(gj.type).toBe('FeatureCollection');
    expect(gj.features).toHaveLength(2);
    const point = gj.features[0];
    expect(point.geometry.type).toBe('Point');
    if (point.geometry.type !== 'Point') throw new Error('unreachable');
    expect(point.geometry.coordinates).toEqual([70.8542, 27.1471]);
    expect(point.properties['case_id']).toBe('CASE-0001');
    expect(point.properties['area_m2']).toBe(25000);
    const polygon = gj.features[1];
    expect(polygon.geometry.type).toBe('Polygon');
    if (polygon.geometry.type !== 'Polygon') throw new Error('unreachable');
    const ring = polygon.geometry.coordinates[0];
    expect(ring[0]).toEqual(ring[ring.length - 1]);
    expect(polygon.properties['kind']).toBe('approx_footprint_from_area_m2');
  });
});
