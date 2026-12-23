/**
 * GET  /api/runs — list saved runs.
 *      Query: scenario=<slug>&cycle=0..3&sort=createdAt|beta|alertCount|cueEfficiency
 *             &order=asc|desc&from=ISO&to=ISO&limit=N (default 50, max 200)
 * POST /api/runs — evaluate + persist in one call (same body as
 *                 POST /api/engine/score with save implied). Rate-limited.
 */

import { BadRequestError, parseScoreRequest } from '@/lib/runs/transport';
import { executeRun, listRuns, persistRun, toDetailDTO, type RunSortField } from '@/lib/runs/service';
import { bodySizeOk, rateLimit } from '@/lib/api/guard';

const SORT_FIELDS: RunSortField[] = ['createdAt', 'beta', 'alertCount', 'cueEfficiency'];


export async function GET(request: Request) {
  const url = new URL(request.url);

  const scenario = url.searchParams.get('scenario') ?? undefined;
  const limitRaw = Number(url.searchParams.get('limit') ?? 50);
  const limit = Number.isFinite(limitRaw) ? limitRaw : 50;

  const cycleRaw = url.searchParams.get('cycle');
  const cycle =
    cycleRaw === null || cycleRaw === ''
      ? undefined
      : Number.isInteger(Number(cycleRaw)) && Number(cycleRaw) >= 0 && Number(cycleRaw) <= 3
        ? Number(cycleRaw)
        : NaN;

  const sortParam = url.searchParams.get('sort') ?? undefined;
  const sort: RunSortField | undefined = SORT_FIELDS.find((f) => f === sortParam);
  const orderParam = url.searchParams.get('order') ?? undefined;
  const order = orderParam === 'asc' || orderParam === 'desc' ? orderParam : undefined;

  const fromRaw = url.searchParams.get('from');
  const toRaw = url.searchParams.get('to');
  const from = fromRaw ? new Date(fromRaw) : undefined;
  const to = toRaw ? new Date(toRaw) : undefined;

  if (Number.isNaN(cycle)) {
    return Response.json({ error: 'Query "cycle" must be an integer 0..3.' }, { status: 400 });
  }
  if ((fromRaw && Number.isNaN(from?.getTime())) || (toRaw && Number.isNaN(to?.getTime()))) {
    return Response.json({ error: 'Query "from"/"to" must be ISO-8601 dates.' }, { status: 400 });
  }
  if (sortParam && !sort) {
    return Response.json(
      { error: `Query "sort" must be one of: ${SORT_FIELDS.join('|')}.` },
      { status: 400 }
    );
  }
  if (orderParam && !order) {
    return Response.json({ error: 'Query "order" must be asc or desc.' }, { status: 400 });
  }

  try {
    const runs = await listRuns({
      scenarioSlug: scenario || undefined,
      cycle,
      sort,
      order,
      from,
      to,
      limit,
    });
    return Response.json({ runs });
  } catch (err) {
    console.error('[api/runs GET]', err);
    return Response.json({ error: 'Failed to list runs.' }, { status: 500 });
  }
}

export async function POST(request: Request) {
  const limited = rateLimit(request, 'runs:post');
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
    const savedRunId = await persistRun(run, req.notes);
    return Response.json(toDetailDTO(run, { savedRunId, notes: req.notes }), { status: 201 });
  } catch (err) {
    if (err instanceof BadRequestError) {
      return Response.json({ error: err.message }, { status: 400 });
    }
    if (err instanceof Error && err.message.startsWith('Unknown scenario slug')) {
      return Response.json({ error: err.message }, { status: 404 });
    }
    console.error('[api/runs POST]', err);
    return Response.json({ error: 'Failed to save run.' }, { status: 500 });
  }
}
