/**
 * GET  /api/presets — saved gate/threshold tuning presets.
 * POST /api/presets — upsert a preset { name, notes?, gates, thresholds }.
 *
 * POST is rate-limited (30 req/min/IP) and returns 409 on a concurrent
 * same-name upsert collision. DELETE access is guarded separately by
 * ADMIN_TOKEN (see presets/[id]).
 */

import { connection } from 'next/server';
import { BadRequestError, type GatesConfig, type ThresholdsConfig } from '@/lib/runs/transport';
import { createPreset, listPresets } from '@/lib/runs/service';
import { bodySizeOk, isJsonObject, isUniqueViolation, rateLimit } from '@/lib/api/guard';


export async function GET() {
  await connection();
  try {
    const presets = await listPresets();
    return Response.json({ presets });
  } catch (err) {
    console.error('[api/presets GET]', err);
    return Response.json({ error: 'Failed to list presets.' }, { status: 500 });
  }
}

export async function POST(request: Request) {
  const limited = rateLimit(request, 'presets:post');
  if (limited) return limited;
  if (!bodySizeOk(request)) {
    return Response.json({ error: 'Request body too large.' }, { status: 413 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: 'Invalid JSON body.' }, { status: 400 });
  }
  if (!isJsonObject(body)) {
    return Response.json({ error: 'Request body must be a JSON object.' }, { status: 400 });
  }

  try {
    const b = body;
    const name = typeof b.name === 'string' ? b.name : '';
    if (!name) return Response.json({ error: 'Field "name" is required.' }, { status: 400 });

    const g = (b.gates ?? {}) as Record<string, unknown>;
    const t = (b.thresholds ?? {}) as Record<string, unknown>;
    // Semantics aligned with transport.ts: null/missing -> fallback; invalid -> 400.
    const bool = (v: unknown, fb: boolean, field: string): boolean => {
      if (v === undefined || v === null) return fb;
      if (typeof v === 'boolean') return v;
      if (v === 'true') return true;
      if (v === 'false') return false;
      throw new BadRequestError(`Field "${field}" must be a boolean.`);
    };
    const num = (v: unknown, fb: number, min: number, max: number, field: string): number => {
      if (v === undefined || v === null) return fb;
      const n = typeof v === 'number' ? v : Number(v);
      if (!Number.isFinite(n)) throw new BadRequestError(`Field "${field}" must be a finite number.`);
      if (n < min || n > max) {
        throw new BadRequestError(`Field "${field}" out of range [${min}, ${max}]: ${n}`);
      }
      return n;
    };

    const gates: GatesConfig = {
      g1: bool(g.g1, true, 'gates.g1'),
      g2: bool(g.g2, true, 'gates.g2'),
      g3: bool(g.g3, true, 'gates.g3'),
      g4: bool(g.g4, true, 'gates.g4'),
      g5: bool(g.g5, true, 'gates.g5'),
    };
    const thresholds: ThresholdsConfig = {
      zStruct: num(t.zStruct, 2.8, 1, 6, 'thresholds.zStruct'),
      zDiv: num(t.zDiv, 2.3, 1, 6, 'thresholds.zDiv'),
      minAreaM2: num(t.minAreaM2, 600, 100, 20000, 'thresholds.minAreaM2'),
    };

    const preset = await createPreset({
      name,
      notes: typeof b.notes === 'string' ? b.notes : undefined,
      gates,
      thresholds,
    });
    return Response.json({ preset }, { status: 201 });
  } catch (err) {
    if (err instanceof BadRequestError) {
      return Response.json({ error: err.message }, { status: 400 });
    }
    if (isUniqueViolation(err)) {
      return Response.json(
        { error: 'A preset with this name was just saved — retry to overwrite it.' },
        { status: 409 }
      );
    }
    console.error('[api/presets POST]', err);
    return Response.json({ error: 'Failed to save preset.' }, { status: 500 });
  }
}
