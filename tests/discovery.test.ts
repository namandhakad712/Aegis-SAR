/**
 * DISCOVERY SUITE — real NISAR filename parsing + revisit pairing.
 *
 * Every fixture value is real: titles are copied verbatim from live ASF CMR
 * responses (India bbox capture, 2026-12-23) and the frame-141 segment-004
 * epochs are the verified real acquisition sequence (cycles 033/034/035/036
 * = 2026-10-21/11-02/11-14/11-26, 12-day repeat). No synthesized metadata.
 */
import { describe, expect, it } from 'vitest';

import { parseGranuleName } from '@/lib/integrations/granuleName';
import { buildRevisitPairs, type PersistedGranule } from '@/lib/integrations/pairing';

import frame141Fixture from './fixtures/real_gcov_frame141.json';

/* ------------------------------------------------------------------ */
/* Real fixtures                                                       */
/* ------------------------------------------------------------------ */

type FixtureEntry = { title: string; time: string };
const FRAME141 = frame141Fixture as FixtureEntry[];

/** Real titles from the live CMR probes documented in the discovery workorder. */
const REAL_GCOV_TITLE =
  'NISAR_L2_PR_GCOV_033_141_A_004_4005_DHDH_A_20261021T230737_20261021T230815_P05036_N_F_J_001';
const REAL_GUNW_TITLE =
  'NISAR_L2_PR_GUNW_025_034_D_073_035_2000_SH_20260710T133917_20260710T133941_20261107T133916_20261107T133940_P05036_N_P_J_001';

function toPersisted(entry: FixtureEntry, overrides: Partial<PersistedGranule> = {}): PersistedGranule {
  const name = parseGranuleName(entry.title);
  if (!name) throw new Error(`fixture entry failed to parse: ${entry.title}`);
  return {
    id: entry.title,
    granuleId: entry.title,
    cycle: name.cycle,
    frame: name.frame,
    segment: name.segment,
    passDir: name.passDir,
    polMode: name.polMode,
    crid: name.crid,
    startTime: new Date(name.startUtc),
    ...overrides,
  };
}

const segmentOf = (entry: FixtureEntry) => parseGranuleName(entry.title)?.segment;
const cycleOf = (entry: FixtureEntry) => parseGranuleName(entry.title)?.cycle;
const cycleFromId = (granuleId: string) => parseGranuleName(granuleId)?.cycle;
const segmentFromId = (granuleId: string) => parseGranuleName(granuleId)?.segment;

/* ------------------------------------------------------------------ */
/* Filename parser — real CMR titles                                   */
/* ------------------------------------------------------------------ */

describe('parseGranuleName — real ASF CMR titles', () => {
  it('parses the real GCOV frame-141 segment-004 title', () => {
    const name = parseGranuleName(REAL_GCOV_TITLE);
    expect(name).not.toBeNull();
    expect(name).toMatchObject({
      productType: 'GCOV',
      cycle: '033',
      frame: '141',
      passDir: 'A',
      segment: '004',
      freqpol: '4005',
      polMode: 'DHDH',
      crid: 'P05036',
      coverage: 'F',
      version: '001',
      startUtc: '2026-10-21T23:07:37.000Z',
      endUtc: '2026-10-21T23:08:15.000Z',
    });
    // GUNW-only fields must stay absent on GCOV products.
    expect(name?.refStartUtc).toBeUndefined();
    expect(name?.secEndUtc).toBeUndefined();
  });

  it('parses the real GUNW dual-timestamp title (reference + secondary)', () => {
    const name = parseGranuleName(REAL_GUNW_TITLE);
    expect(name).not.toBeNull();
    expect(name).toMatchObject({
      productType: 'GUNW',
      cycle: '025',
      frame: '034',
      passDir: 'D',
      segment: '073',
      crid: 'P05036',
      coverage: 'P',
      version: '001',
      refStartUtc: '2026-07-10T13:39:17.000Z',
      refEndUtc: '2026-07-10T13:39:41.000Z',
      secStartUtc: '2026-11-07T13:39:16.000Z',
      secEndUtc: '2026-11-07T13:39:40.000Z',
    });
    // startUtc/endUtc follow CMR semantics: reference start, secondary end.
    expect(name?.startUtc).toBe('2026-07-10T13:39:17.000Z');
    expect(name?.endUtc).toBe('2026-11-07T13:39:40.000Z');
  });

  it('parses a live GUNW title whose flag token is P (flag slots are opaque)', () => {
    // Real title from the live CMR GUNW page (2026-12-23): post-CRID flag is
    // "P" here — the parser must not hard-code the GCOV-observed "N".
    const gunwPFlag =
      'NISAR_L2_PR_GUNW_001_164_A_034_009_2000_SH_20251004T134155_20251004T134231_20260108T134204_20260108T134235_P05036_P_F_J_001';
    const name = parseGranuleName(gunwPFlag);
    expect(name).not.toBeNull();
    expect(name).toMatchObject({
      productType: 'GUNW',
      cycle: '001',
      frame: '164',
      passDir: 'A',
      segment: '034',
      crid: 'P05036',
      coverage: 'F',
      refStartUtc: '2025-10-04T13:41:55.000Z',
      secEndUtc: '2026-01-08T13:42:35.000Z',
    });
  });

  it('returns null for malformed or truncated titles', () => {
    expect(parseGranuleName('NISAR_L2_PR_GCOV_033_141_A_004')).toBeNull();
    expect(parseGranuleName('SENTINEL_L2_PR_GCOV_033_141_A_004_4005_DHDH_A')).toBeNull();
    expect(parseGranuleName(`${REAL_GCOV_TITLE}_EXTRA`)).toBeNull();
    // GUNW keeps 20 tokens: dropping one timestamp pair is invalid.
    const truncatedGunw =
      'NISAR_L2_PR_GUNW_025_034_D_073_035_2000_SH_20260710T133917_20261107T133916_P05036_N_P_J_001';
    expect(parseGranuleName(truncatedGunw)).toBeNull();
    // Impossible calendar date (month 13) must be rejected, not rolled over.
    expect(
      parseGranuleName(
        'NISAR_L2_PR_GCOV_033_141_A_004_4005_DHDH_A_20261321T230737_20261021T230815_P05036_N_F_J_001'
      )
    ).toBeNull();
  });
});

/* ------------------------------------------------------------------ */
/* Pairing — real frame-141 segment-004 epoch sequence                 */
/* ------------------------------------------------------------------ */

describe('buildRevisitPairs — real frame-141 segment-004 epochs', () => {
  const seg004 = FRAME141.filter((e) => segmentOf(e) === '004').map((e) => toPersisted(e));

  it('fixture holds the verified real 4-epoch sequence (cycles 033..036, CRID P05036)', () => {
    expect(seg004.map((g) => g.cycle)).toEqual(['033', '034', '035', '036']);
    expect(new Set(seg004.map((g) => g.crid))).toEqual(new Set(['P05036']));
  });

  it('pairs consecutive in-rule epochs 033→035 and 034→036, skipping 12-day repeats', () => {
    const pairs = buildRevisitPairs(seg004, { minDays: 24, maxDays: 36 });
    expect(pairs).toHaveLength(2);
    expect(pairs.map((p) => [cycleFromId(p.aGranuleId), cycleFromId(p.bGranuleId)])).toEqual([
      ['033', '035'],
      ['034', '036'],
    ]);
    for (const pair of pairs) {
      expect(pair.separationDays).toBe(24);
      expect(pair.withinRule).toBe(true);
      expect(pair.frame).toBe('141');
      expect(pair.segment).toBe('004');
      expect(pair.passDir).toBe('A');
      expect(pair.polMode).toBe('DHDH');
    }
    // No 12-day sub-rule pair may leak through.
    expect(pairs.every((p) => p.separationDays !== 12)).toBe(true);
  });

  it('emits exactly one pair for the real two-epoch 24-day sequence (033→035)', () => {
    const two = FRAME141.filter((e) => ['033', '035'].includes(cycleOf(e) ?? ''))
      .filter((e) => segmentOf(e) === '004')
      .map((e) => toPersisted(e));
    const pairs = buildRevisitPairs(two, { minDays: 24, maxDays: 36 });
    expect(pairs).toHaveLength(1);
    expect(pairs[0].separationDays).toBe(24);
    expect(pairs[0].withinRule).toBe(true);
  });

  it('includes the 36-day upper boundary (real 033→036 epochs are 36 d + 2 s apart)', () => {
    const boundary = FRAME141.filter((e) => ['033', '036'].includes(cycleOf(e) ?? ''))
      .filter((e) => segmentOf(e) === '004')
      .map((e) => toPersisted(e));
    expect(buildRevisitPairs(boundary, { minDays: 24, maxDays: 36 })).toHaveLength(1);
    // One milliday below the window edge excludes the same real epochs.
    expect(buildRevisitPairs(boundary, { minDays: 24, maxDays: 35.9 })).toHaveLength(0);
  });

  it('rejects sub-rule 12-day separations (real 033→034 epochs)', () => {
    const adjacent = FRAME141.filter((e) => ['033', '034'].includes(cycleOf(e) ?? ''))
      .filter((e) => segmentOf(e) === '004')
      .map((e) => toPersisted(e));
    expect(buildRevisitPairs(adjacent, { minDays: 24, maxDays: 36 })).toHaveLength(0);
  });

  it('excludes pairs across different CRIDs (ingestion rule)', () => {
    const mixed = [
      toPersisted(FRAME141.find((e) => cycleOf(e) === '033' && segmentOf(e) === '004') as FixtureEntry),
      toPersisted(
        FRAME141.find((e) => cycleOf(e) === '035' && segmentOf(e) === '004') as FixtureEntry,
        { crid: 'P09999' }
      ),
    ];
    expect(buildRevisitPairs(mixed, { minDays: 24, maxDays: 36 })).toHaveLength(0);
  });

  it('excludes same-epoch duplicates (identical start times never pair)', () => {
    const epoch033 = FRAME141.find((e) => cycleOf(e) === '033' && segmentOf(e) === '004') as FixtureEntry;
    const duplicate = toPersisted(epoch033, { id: `${epoch033.title}#dup` });
    expect(buildRevisitPairs([toPersisted(epoch033), duplicate], { minDays: 24, maxDays: 36 })).toHaveLength(0);
  });

  it('never pairs across segments on the full real frame-141 fixture', () => {
    const all = FRAME141.map((e) => toPersisted(e));
    const pairs = buildRevisitPairs(all, { minDays: 24, maxDays: 36 });
    expect(pairs.length).toBeGreaterThan(0);
    for (const pair of pairs) {
      expect(pair.frame).toBe('141');
      expect(pair.passDir).toBe('A');
      const aSegment = segmentFromId(pair.aGranuleId);
      expect(aSegment).toBe(segmentFromId(pair.bGranuleId));
      expect(pair.withinRule).toBe(true);
    }
    const seg004Pairs = pairs.filter((p) => p.segment === '004');
    expect(seg004Pairs).toHaveLength(2);
  });

  it('rejects invalid pairing windows instead of degrading the rule', () => {
    expect(() => buildRevisitPairs(seg004, { minDays: 0, maxDays: 36 })).toThrow(TypeError);
    expect(() => buildRevisitPairs(seg004, { minDays: 36, maxDays: 24 })).toThrow(TypeError);
  });
});
