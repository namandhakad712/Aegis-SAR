/**
 * GET /api/health — service + engine heartbeat.
 * Dynamic at runtime; returns 503 when the database is unreachable so that
 * container HEALTHCHECK / load balancers observe real availability.
 */

import { connection } from 'next/server';
import { ENGINE_VERSION } from '@/lib/export';
import prisma from '@/lib/db';


export async function GET() {
  await connection();
  const started = Date.now();
  let dbOk = false;
  try {
    await prisma.scenario.count();
    dbOk = true;
  } catch (err) {
    console.error('[api/health] database check failed', err);
    dbOk = false;
  }
  return Response.json(
    {
      status: dbOk ? 'ok' : 'degraded',
      service: 'AEGIS-SAR Dual-Band FOPEN Tip-and-Cue Platform',
      engineVersion: ENGINE_VERSION,
      database: dbOk ? 'connected' : 'unavailable',
      latencyMs: Date.now() - started,
      time: new Date().toISOString(),
    },
    { status: dbOk ? 200 : 503 }
  );
}
