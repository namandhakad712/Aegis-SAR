/**
 * POST /api/export/live — build AI Agent Handoff Pack artifacts from a live
 * (unpersisted) evaluation. Body mirrors POST /api/engine/score.
 *
 * GET  /api/export/live?...&artifact=spec|geojson|config — same via query.
 */

import { BadRequestError, parseScoreRequest } from '@/lib/runs/transport';
import {
  buildRunAgentSpec,
  buildRunGeoJson,
  buildRunPipelineConfig,
  executeRun,
} from '@/lib/runs/service';
import { bodySizeOk, rateLimit } from '@/lib/api/guard';


function artifactResponse(artifact: string, run: ReturnType<typeof executeRun>) {
  switch (artifact) {
    case 'spec':
      return new Response(buildRunAgentSpec(run), {
        headers: { 'content-type': 'text/markdown; charset=utf-8' },
      });
    case 'geojson':
      return new Response(JSON.stringify(buildRunGeoJson(run), null, 2), {
        headers: { 'content-type': 'application/geo+json' },
      });
    case 'config':
      return new Response(JSON.stringify(buildRunPipelineConfig(run), null, 2), {
        headers: { 'content-type': 'application/json' },
      });
    default:
      return null;
  }
}

export async function POST(request: Request) {
  const limited = rateLimit(request, 'export:post');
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
    const artifact = (body as Record<string, unknown>).artifact ?? 'geojson';
    if (typeof artifact !== 'string') {
      return Response.json({ error: 'Field "artifact" must be a string.' }, { status: 400 });
    }
    const run = executeRun(req.scenarioSlug, req.cycle, req.params);
    const res = artifactResponse(artifact, run);
    if (!res) {
      return Response.json({ error: 'Unknown artifact. Use spec | geojson | config.' }, { status: 400 });
    }
    return res;
  } catch (err) {
    if (err instanceof BadRequestError) {
      return Response.json({ error: err.message }, { status: 400 });
    }
    if (err instanceof Error && err.message.startsWith('Unknown scenario slug')) {
      return Response.json({ error: err.message }, { status: 404 });
    }
    console.error('[api/export/live]', err);
    return Response.json({ error: 'Export failed.' }, { status: 500 });
  }
}

export async function GET(request: Request) {
  const url = new URL(request.url);
  const slug = url.searchParams.get('slug') ?? 'ne-corridor-benchmark';
  const artifact = url.searchParams.get('artifact') ?? 'geojson';
  const cycleRaw = url.searchParams.get('cycle');
  const cycle = cycleRaw === null ? 3 : Math.trunc(Math.min(3, Math.max(0, Number(cycleRaw) || 0)));
  try {
    const run = executeRun(slug, cycle, {
      gates: { g1: true, g2: true, g3: true, g4: true, g5: true },
      thresholds: { zStruct: 2.8, zDiv: 2.3, minAreaM2: 600 },
      stress: { monsoonRain: false, deadStripe: false },
    });
    const res = artifactResponse(artifact, run);
    if (!res) {
      return Response.json({ error: 'Unknown artifact. Use spec | geojson | config.' }, { status: 400 });
    }
    return res;
  } catch (err) {
    if (err instanceof Error && err.message.startsWith('Unknown scenario slug')) {
      return Response.json({ error: err.message }, { status: 404 });
    }
    console.error('[api/export/live GET]', err);
    return Response.json({ error: 'Export failed.' }, { status: 500 });
  }
}
