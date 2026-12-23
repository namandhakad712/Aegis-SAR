/**
 * DELETE /api/presets/[id] — remove a saved tuning preset.
 * Destructive: guarded by ADMIN_TOKEN when the server sets one.
 */

import { requireAdmin, isValidId } from '@/lib/api/guard';
import { deletePreset } from '@/lib/runs/service';


type Context = { params: Promise<{ id: string }> };

export async function DELETE(request: Request, ctx: Context) {
  const denied = requireAdmin(request);
  if (denied) return denied;

  const { id } = await ctx.params;
  if (!isValidId(id)) return Response.json({ error: 'Preset not found.' }, { status: 404 });
  try {
    const removed = await deletePreset(id);
    if (!removed) return Response.json({ error: 'Preset not found.' }, { status: 404 });
    return Response.json({ deleted: true, id });
  } catch (err) {
    console.error('[api/presets DELETE]', err);
    return Response.json({ error: 'Failed to delete preset.' }, { status: 500 });
  }
}
