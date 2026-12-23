/**
 * API transport contract suite — parseScoreRequest.
 *
 * parseScoreRequest is the single validation boundary for
 * POST /api/engine/score: untrusted JSON in, fully-typed EngineParams out.
 * It must reject malformed payloads with BadRequestError (HTTP 400), coerce
 * permissive types (Number(v) for numerics), ignore unknown fields, and fall
 * back to the kernel defaults for anything absent.
 */
import { describe, expect, it } from 'vitest';

import { BadRequestError, parseScoreRequest } from '@/lib/runs/transport';
import { DEFAULT_GATES, DEFAULT_STRESS, DEFAULT_THRESHOLDS } from '@/lib/physics/types';

function expectBadRequest(fn: () => unknown, messagePart?: string) {
  try {
    fn();
  } catch (e) {
    expect(e).toBeInstanceOf(BadRequestError);
    expect((e as BadRequestError).status).toBe(400);
    expect((e as BadRequestError).name).toBe('BadRequestError');
    if (messagePart) expect((e as Error).message).toContain(messagePart);
    return;
  }
  throw new Error('expected parseScoreRequest to throw BadRequestError');
}

describe('parseScoreRequest — happy path', () => {
  it('parses a complete, valid request body', () => {
    const req = parseScoreRequest({
      scenarioSlug: 'ne-corridor-benchmark',
      cycle: 2,
      gates: { g1: true, g2: true, g3: false, g4: true, g5: true },
      thresholds: { zStruct: 3.1, zDiv: 2.5, minAreaM2: 800 },
      stress: { monsoonRain: true, deadStripe: false },
      notes: 'adversarial replay',
      save: true,
    });
    expect(req.scenarioSlug).toBe('ne-corridor-benchmark');
    expect(req.cycle).toBe(2);
    expect(req.params.gates).toEqual({
      g1: true,
      g2: true,
      g3: false,
      g4: true,
      g5: true,
    });
    expect(req.params.thresholds).toEqual({ zStruct: 3.1, zDiv: 2.5, minAreaM2: 800 });
    expect(req.params.stress).toEqual({ monsoonRain: true, deadStripe: false });
    expect(req.notes).toBe('adversarial replay');
    expect(req.save).toBe(true);
  });

  it('accepts the snake_case alias scenario_slug', () => {
    const req = parseScoreRequest({ scenario_slug: 'monsoon-delta-basin' });
    expect(req.scenarioSlug).toBe('monsoon-delta-basin');
  });

  it('coerces numeric strings: cycle "2" -> 2 (asNumber uses Number(v))', () => {
    // Deliberate loose coercion: JSON form encoders often deliver numbers as
    // strings. Number("2") === 2, so the cycle is accepted.
    const req = parseScoreRequest({ scenarioSlug: 'sahyadri-hydro-pad', cycle: '2' });
    expect(req.cycle).toBe(2);
  });

  it('accepts "true"/"false" strings for booleans as well as real booleans', () => {
    const req = parseScoreRequest({
      scenarioSlug: 'ne-corridor-benchmark',
      gates: { g1: 'true', g2: 'false', g3: 'true', g4: 'true', g5: 'false' },
      stress: { monsoonRain: 'true', deadStripe: 'false' },
      save: 'true',
    });
    expect(req.params.gates.g1).toBe(true);
    expect(req.params.gates.g2).toBe(false);
    expect(req.params.gates.g5).toBe(false);
    expect(req.params.stress.monsoonRain).toBe(true);
    expect(req.params.stress.deadStripe).toBe(false);
    expect(req.save).toBe(true);
  });

  it('ignores unknown fields without failing the parse', () => {
    const req = parseScoreRequest({
      scenarioSlug: 'ne-corridor-benchmark',
      evil: 'payload',
      gates: { g6: true, hack: 'x' }, // unknown gate key inside the object
      thresholds: { zStruct: 2.8, bogus: 1 },
      nested: { deep: { field: true } },
    });
    expect(req.scenarioSlug).toBe('ne-corridor-benchmark');
    // Unknown keys are dropped, not stored: gates has exactly g1..g5.
    expect(Object.keys(req.params.gates).sort()).toEqual(['g1', 'g2', 'g3', 'g4', 'g5']);
  });

  it('truncates notes to 2000 chars (transport safety)', () => {
    const req = parseScoreRequest({
      scenarioSlug: 'ne-corridor-benchmark',
      notes: 'x'.repeat(5000),
    });
    expect(req.notes).toHaveLength(2000);
    expect(req.notes).toBe('x'.repeat(2000));
  });
});

describe('parseScoreRequest — defaults', () => {
  it('applies full engine defaults when gates/thresholds/stress are absent', () => {
    const req = parseScoreRequest({ scenarioSlug: 'ne-corridor-benchmark' });
    expect(req.cycle).toBe(3); // default cycle = T3 relock
    expect(req.params.gates).toEqual(DEFAULT_GATES); // all 5 gates on
    expect(req.params.gates).toEqual({ g1: true, g2: true, g3: true, g4: true, g5: true });
    expect(req.params.thresholds).toEqual(DEFAULT_THRESHOLDS);
    expect(req.params.thresholds.zStruct).toBe(2.8);
    expect(req.params.thresholds.zDiv).toBe(2.3);
    expect(req.params.thresholds.minAreaM2).toBe(600);
    expect(req.params.stress).toEqual(DEFAULT_STRESS); // both stressors off
    expect(req.params.stress.monsoonRain).toBe(false);
    expect(req.params.stress.deadStripe).toBe(false);
    expect(req.save).toBe(false);
    expect(req.notes).toBeUndefined();
  });

  it('treats explicit null/undefined sub-objects as absent', () => {
    const req = parseScoreRequest({
      scenarioSlug: 'ne-corridor-benchmark',
      gates: null,
      thresholds: undefined,
      stress: null,
    });
    expect(req.params.gates).toEqual(DEFAULT_GATES);
    expect(req.params.thresholds).toEqual(DEFAULT_THRESHOLDS);
  });

  it('fills partial gate objects field-by-field', () => {
    const req = parseScoreRequest({
      scenarioSlug: 'ne-corridor-benchmark',
      gates: { g2: false },
      thresholds: { zDiv: 3.0 },
    });
    expect(req.params.gates.g2).toBe(false);
    expect(req.params.gates.g1).toBe(true);
    expect(req.params.gates.g5).toBe(true);
    expect(req.params.thresholds.zDiv).toBe(3.0);
    expect(req.params.thresholds.zStruct).toBe(2.8);
  });
});

describe('parseScoreRequest — rejection paths', () => {
  it('throws BadRequestError on an empty body (null/undefined/array/primitive)', () => {
    expectBadRequest(() => parseScoreRequest(null));
    expectBadRequest(() => parseScoreRequest(undefined));
    expectBadRequest(() => parseScoreRequest('string'));
    expectBadRequest(() => parseScoreRequest(42));
    expectBadRequest(() => parseScoreRequest([]));
  });

  it('throws when scenarioSlug is missing, empty, or non-string', () => {
    expectBadRequest(() => parseScoreRequest({}), 'scenarioSlug');
    expectBadRequest(() => parseScoreRequest({ scenarioSlug: '' }), 'scenarioSlug');
    expectBadRequest(() => parseScoreRequest({ scenarioSlug: 123 }), 'scenarioSlug');
  });

  it('rejects out-of-range cycles (only 0..3 exist in the T0..T3 stack)', () => {
    expectBadRequest(() => parseScoreRequest({ scenarioSlug: 'x', cycle: 99 }), 'cycle');
    expectBadRequest(() => parseScoreRequest({ scenarioSlug: 'x', cycle: -1 }), 'cycle');
    expectBadRequest(() => parseScoreRequest({ scenarioSlug: 'x', cycle: 4 }), 'cycle');
    // Boundary values are all valid.
    expect(parseScoreRequest({ scenarioSlug: 'x', cycle: 0 }).cycle).toBe(0);
    expect(parseScoreRequest({ scenarioSlug: 'x', cycle: 3 }).cycle).toBe(3);
  });

  it('rejects non-finite numeric junk (NaN / Infinity / garbage strings)', () => {
    expectBadRequest(() => parseScoreRequest({ scenarioSlug: 'x', cycle: NaN }), 'finite number');
    expectBadRequest(() => parseScoreRequest({ scenarioSlug: 'x', cycle: Infinity }), 'finite number');
    expectBadRequest(() => parseScoreRequest({ scenarioSlug: 'x', cycle: 'abc' }), 'finite number');
  });

  it('rejects thresholds outside the physical ranges', () => {
    // zStruct must stay >= 1.0 (below that, speckle triggers everything).
    expectBadRequest(
      () => parseScoreRequest({ scenarioSlug: 'x', thresholds: { zStruct: 0.5 } }),
      'thresholds.zStruct'
    );
    expectBadRequest(() => parseScoreRequest({ scenarioSlug: 'x', thresholds: { zStruct: 6.5 } }));
    expectBadRequest(() => parseScoreRequest({ scenarioSlug: 'x', thresholds: { zDiv: 0.2 } }));
    expectBadRequest(
      () => parseScoreRequest({ scenarioSlug: 'x', thresholds: { minAreaM2: 10 } }),
      'thresholds.minAreaM2'
    );
    expectBadRequest(() => parseScoreRequest({ scenarioSlug: 'x', thresholds: { minAreaM2: 99999 } }));
    // Range boundaries pass.
    expect(parseScoreRequest({ scenarioSlug: 'x', thresholds: { zStruct: 1.0 } }).params.thresholds.zStruct).toBe(1.0);
    expect(parseScoreRequest({ scenarioSlug: 'x', thresholds: { zStruct: 6.0 } }).params.thresholds.zStruct).toBe(6.0);
  });

  it('rejects non-boolean gate/stress values that are not boolean or "true"/"false"', () => {
    expectBadRequest(() => parseScoreRequest({ scenarioSlug: 'x', gates: { g1: 'yes' } }), 'gates.g1');
    expectBadRequest(() => parseScoreRequest({ scenarioSlug: 'x', gates: { g1: 1 } }), 'gates.g1');
    expectBadRequest(() => parseScoreRequest({ scenarioSlug: 'x', stress: { monsoonRain: 'rain' } }));
    expectBadRequest(() => parseScoreRequest({ scenarioSlug: 'x', save: 'nope' }));
  });

  it('rejects a non-string notes field by dropping it (not by failing)', () => {
    // notes is optional-typed: a non-string notes is simply omitted.
    const req = parseScoreRequest({ scenarioSlug: 'x', notes: 12345 });
    expect(req.notes).toBeUndefined();
  });
});
