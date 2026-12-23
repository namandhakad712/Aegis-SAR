/**
 * POST /api/engine/score — authoritative server-side physics evaluation.
 *
 * Body: { scenarioSlug, cycle, gates?, thresholds?, stress?, save?, notes? }
 * Returns the full run detail (summary + alert queue) and, when save=true,
 * persists the run and returns its savedRunId.
 *
 * GET /api/engine/score?slug=...&cycle=N — convenience server eval with
 * defaults (used by smoke tests / curl demos).
 */

import { BadRequestError, parseScoreRequest } from '@/lib/runs/transport';
import { executeRun, persistRun, toDetailDTO } from '@/lib/runs/service';
import { bodySizeOk, rateLimit } from '@/lib/api/guard';


export async function POST(request: Request) {
  const limited = rateLimit(request, 'score:post');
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

  try {
    const req = parseScoreRequest(body);
    const run = executeRun(req.scenarioSlug, req.cycle, req.params);
    let savedRunId: string | undefined;
    if (req.save) savedRunId = await persistRun(run, req.notes);
    return Response.json(
      toDetailDTO(run, { savedRunId, notes: req.notes })
    );
  } catch (err) {
    if (err instanceof BadRequestError) {
      return Response.json({ error: err.message }, { status: 400 });
    }
    if (err instanceof Error && err.message.startsWith('Unknown scenario slug')) {
      return Response.json({ error: err.message }, { status: 404 });
    }
    console.error('[api/engine/score]', err);
    return Response.json({ error: 'Internal engine error.' }, { status: 500 });
  }
}

export async function GET(request: Request) {
  const url = new URL(request.url);
  const slug = url.searchParams.get('slug') ?? 'ne-corridor-benchmark';
  const cycleRaw = url.searchParams.get('cycle');
  const cycle = cycleRaw === null ? 3 : Math.trunc(Math.min(3, Math.max(0, Number(cycleRaw) || 0)));
  try {
    const run = executeRun(slug, cycle, {
      gates: { g1: true, g2: true, g3: true, g4: true, g5: true },
      thresholds: { zStruct: 2.8, zDiv: 2.3, minAreaM2: 600 },
      stress: { monsoonRain: false, deadStripe: false },
    });
    return Response.json(toDetailDTO(run));
  } catch (err) {
    if (err instanceof Error && err.message.startsWith('Unknown scenario slug')) {
      return Response.json({ error: err.message }, { status: 404 });
    }
    console.error('[api/engine/score GET]', err);
    return Response.json({ error: 'Internal engine error.' }, { status: 500 });
  }
}
