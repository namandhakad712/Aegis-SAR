/**
 * POST /api/runs/[id]/replay — re-execute a saved run's exact stored
 * configuration against the deterministic kernel. Reproducibility guard is
 * enforced server-side: the fresh summary is compared against the persisted
 * record field-by-field and the response carries `verified` + `mismatches`.
 */

import { isValidId } from '@/lib/api/guard';
import { replaySavedRun } from '@/lib/runs/service';

type Context = { params: Promise<{ id: string }> };

export async function POST(_request: Request, ctx: Context) {
  const { id } = await ctx.params;
  if (!isValidId(id)) return Response.json({ error: 'Run not found.' }, { status: 404 });
  try {
    const res = await replaySavedRun(id);
    if (!res) return Response.json({ error: 'Run not found.' }, { status: 404 });
    return Response.json({
      run: res.run,
      verified: res.verified,
      mismatches: res.mismatches,
    });
  } catch (err) {
    console.error('[api/runs replay]', err);
    return Response.json({ error: 'Replay failed.' }, { status: 500 });
  }
}
