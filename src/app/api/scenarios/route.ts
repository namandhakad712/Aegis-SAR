/**
 * GET /api/scenarios — benchmark scenario registry.
 * Dynamic at runtime (`connection()`): listScenarios is registry metadata and
 * must never bake into a static prerender during `next build`.
 */

import { connection } from 'next/server';
import { scenarioList } from '@/lib/physics';
import { listScenarios } from '@/lib/runs/service';


export async function GET() {
  await connection();
  try {
    const scenarios = await listScenarios();
    return Response.json({ scenarios });
  } catch (err) {
    console.error('[api/scenarios GET]', err);
    return Response.json({ error: 'Failed to list scenarios.' }, { status: 500 });
  }
}
