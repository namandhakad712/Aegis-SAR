/**
 * GET    /api/runs/[id] — one saved run (summary + persisted alert records).
 * DELETE /api/runs/[id] — remove a saved run (guarded by ADMIN_TOKEN when set).
 * POST   /api/runs/[id]/replay is handled by the nested route file.
 */

import { isValidId, requireAdmin } from '@/lib/api/guard';
import { deleteSavedRun, getSavedRun } from '@/lib/runs/service';


type Context = { params: Promise<{ id: string }> };

export async function GET(_request: Request, ctx: Context) {
  const { id } = await ctx.params;
  if (!isValidId(id)) return Response.json({ error: 'Run not found.' }, { status: 404 });
  try {
    const run = await getSavedRun(id);
    if (!run) return Response.json({ error: 'Run not found.' }, { status: 404 });
    return Response.json({ run });
  } catch (err) {
    console.error('[api/runs GET]', err);
    return Response.json({ error: 'Failed to load run.' }, { status: 500 });
  }
}

export async function DELETE(request: Request, ctx: Context) {
  const denied = requireAdmin(request);
  if (denied) return denied;

  const { id } = await ctx.params;
  if (!isValidId(id)) return Response.json({ error: 'Run not found.' }, { status: 404 });
  try {
    const removed = await deleteSavedRun(id);
    if (!removed) return Response.json({ error: 'Run not found.' }, { status: 404 });
    return Response.json({ deleted: true, id });
  } catch (err) {
    console.error('[api/runs DELETE]', err);
    return Response.json({ error: 'Failed to delete run.' }, { status: 500 });
  }
}
