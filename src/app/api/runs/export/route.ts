/**
 * GET /api/runs/export?scenario=&cycle=&from=&to= — full run history as CSV.
 *
 * One row per saved run with the stable column order used by ops/BI review.
 * Static route segment ("export") takes precedence over the [id] dynamic
 * segment; run ids are cuids so no collision is possible.
 */

import { listRuns } from '@/lib/runs/service';

const COLUMNS = [
  'run_id',
  'created_at',
  'scenario_slug',
  'scenario_name',
  'cycle',
  'gates_g1',
  'gates_g2',
  'gates_g3',
  'gates_g4',
  'gates_g5',
  'z_struct_min',
  'z_div_min',
  'min_area_m2',
  'monsoon_injected',
  'dead_stripe_injected',
  'beta',
  'cue_efficiency_pct',
  'alert_count',
  'rejected_px',
  'engine_ms',
  'notes',
] as const;

function csvCell(v: unknown): string {
  const s = v === null || v === undefined ? '' : String(v);
  // Quote when the cell contains a delimiter, quote, or newline.
  if (/[",\r\n]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

export async function GET(request: Request) {
  const url = new URL(request.url);
  const scenario = url.searchParams.get('scenario') ?? undefined;
  const cycleRaw = url.searchParams.get('cycle');
  const cycle = cycleRaw !== null && cycleRaw !== '' ? Number.parseInt(cycleRaw, 10) : undefined;
  const from = url.searchParams.get('from');
  const to = url.searchParams.get('to');

  if (cycle !== undefined && (Number.isNaN(cycle) || cycle < 0 || cycle > 3)) {
    return Response.json({ error: 'Query "cycle" must be an integer 0..3.' }, { status: 400 });
  }
  const fromDate = from ? new Date(from) : undefined;
  const toDate = to ? new Date(to) : undefined;
  if ((from && Number.isNaN(fromDate?.getTime())) || (to && Number.isNaN(toDate?.getTime()))) {
    return Response.json({ error: 'Query "from"/"to" must be ISO-8601 dates.' }, { status: 400 });
  }

  let runs;
  try {
    runs = await listRuns({
      scenarioSlug: scenario || undefined,
      cycle,
      from: fromDate,
      to: toDate,
      sort: 'createdAt',
      order: 'desc',
      limit: 200,
    });
  } catch (err) {
    console.error('[api/runs/export CSV]', err);
    return Response.json({ error: 'Failed to export runs.' }, { status: 500 });
  }

  const lines = [COLUMNS.join(',')];
  for (const r of runs) {
    lines.push(
      [
        r.savedRunId ?? '',
        r.createdAt ?? '',
        r.scenarioSlug,
        r.scenarioName,
        r.cycle,
        r.gates.g1 ? 1 : 0,
        r.gates.g2 ? 1 : 0,
        r.gates.g3 ? 1 : 0,
        r.gates.g4 ? 1 : 0,
        r.gates.g5 ? 1 : 0,
        r.thresholds.zStruct,
        r.thresholds.zDiv,
        r.thresholds.minAreaM2,
        r.stress.monsoonRain ? 1 : 0,
        r.stress.deadStripe ? 1 : 0,
        r.beta,
        r.cueEfficiency.toFixed(2),
        r.alertCount,
        r.rejectedPx,
        r.elapsedMs,
        r.notes ?? '',
      ]
        .map(csvCell)
        .join(',')
    );
  }

  const stamp = new Date().toISOString().slice(0, 10);
  return new Response(lines.join('\r\n') + '\r\n', {
    headers: {
      'content-type': 'text/csv; charset=utf-8',
      'content-disposition': `attachment; filename="aegis_runs_${stamp}.csv"`,
    },
  });
}
