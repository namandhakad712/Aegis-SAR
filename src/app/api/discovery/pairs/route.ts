/**
 * GET  /api/discovery/pairs — list persisted revisit pairs (newest 100).
 * POST /api/discovery/pairs — build revisit pairs from persisted RealGranules
 *      and persist the new ones.
 *      Body: { frame?, segment?, polMode?, passDir?, minDays=24, maxDays=36 }
 *
 * Pairing runs on REAL persisted granules only (pure buildRevisitPairs over
 * the DB rows); duplicates are skipped by the (aGranuleId, bGranuleId)
 * composite unique. No synthetic pairs are ever created.
 */

import type { Prisma } from '@prisma/client';
import { connection } from 'next/server';

import prisma from '@/lib/db';
import { bodySizeOk, isJsonObject, isUniqueViolation, rateLimit } from '@/lib/api/guard';
import { buildRevisitPairs, type PersistedGranule } from '@/lib/integrations/pairing';

const GRANULE_SUMMARY_SELECT = {
  granuleId: true,
  collection: true,
  productType: true,
  band: true,
  cycle: true,
  frame: true,
  segment: true,
  passDir: true,
  polMode: true,
  crid: true,
  dataUrl: true,
  startTime: true,
  coverage: true,
  source: true,
} satisfies Prisma.RealGranuleSelect;

type GranuleSummary = Prisma.RealGranuleGetPayload<{ select: typeof GRANULE_SUMMARY_SELECT }>;

function withGranules(
  pair: { aId: string; bId: string; frame: string; segment: string; passDir: string; polMode: string; separationDays: number; withinRule: boolean },
  byId: Map<string, GranuleSummary>
) {
  const a = byId.get(pair.aId);
  const b = byId.get(pair.bId);
  return { ...pair, a, b };
}

export async function GET() {
  await connection();
  try {
    const rows = await prisma.realPair.findMany({
      take: 100,
      orderBy: { createdAt: 'desc' },
      include: { aGranule: { select: GRANULE_SUMMARY_SELECT }, bGranule: { select: GRANULE_SUMMARY_SELECT } },
    });
    const total = await prisma.realPair.count();
    const pairs = rows.map((row) => ({
      id: row.id,
      aId: row.aGranuleId,
      bId: row.bGranuleId,
      frame: row.frame,
      segment: row.segment,
      passDir: row.passDir,
      polMode: row.polMode,
      separationDays: row.separationDays,
      withinRule: row.withinRule,
      createdAt: row.createdAt,
      a: row.aGranule,
      b: row.bGranule,
    }));
    return Response.json({ pairs, count: pairs.length, total });
  } catch (err) {
    console.error('[api/discovery/pairs GET]', err);
    return Response.json({ error: 'Failed to list revisit pairs.' }, { status: 500 });
  }
}

export async function POST(request: Request) {
  await connection();
  const limited = rateLimit(request, 'discovery:pairs');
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

  // Empty body means "all persisted granules" — every filter is optional.
  const filters: Partial<Record<'frame' | 'segment' | 'polMode' | 'passDir', string>> = {};
  let minDays = 24;
  let maxDays = 36;
  if (isJsonObject(body)) {
    for (const key of ['frame', 'segment', 'polMode', 'passDir'] as const) {
      const value = body[key];
      if (typeof value === 'string' && value.trim() !== '') filters[key] = value.trim();
    }
    if (body.minDays !== undefined) minDays = Number(body.minDays);
    if (body.maxDays !== undefined) maxDays = Number(body.maxDays);
  }
  if (!Number.isFinite(minDays) || !Number.isFinite(maxDays) || minDays <= 0 || maxDays < minDays) {
    return Response.json(
      { error: 'Body "minDays"/"maxDays" must satisfy 0 < minDays <= maxDays.' },
      { status: 400 }
    );
  }

  try {
    const where: Prisma.RealGranuleWhereInput = filters;
    const rows = await prisma.realGranule.findMany({ where });
    const granules: PersistedGranule[] = rows.map((row) => ({
      id: row.id,
      granuleId: row.granuleId,
      cycle: row.cycle,
      frame: row.frame,
      segment: row.segment,
      passDir: row.passDir,
      polMode: row.polMode,
      crid: row.crid,
      startTime: row.startTime,
    }));

    const pairs = buildRevisitPairs(granules, { minDays, maxDays });
    // Explicit summaries (no sizeBytes BigInt — JSON serialization must stay honest).
    const byId = new Map<string, GranuleSummary>(
      rows.map((row) => [
        row.id,
        {
          granuleId: row.granuleId,
          collection: row.collection,
          productType: row.productType,
          band: row.band,
          cycle: row.cycle,
          frame: row.frame,
          segment: row.segment,
          passDir: row.passDir,
          polMode: row.polMode,
          crid: row.crid,
          dataUrl: row.dataUrl,
          startTime: row.startTime,
          coverage: row.coverage,
          source: row.source,
        },
      ])
    );

    // Skip duplicates by (aId, bId) — the composite unique backs this up.
    const existing = await prisma.realPair.findMany({
      where: {
        OR: pairs.map((p) => ({ aGranuleId: p.aId, bGranuleId: p.bId })),
      },
      select: { aGranuleId: true, bGranuleId: true },
    });
    const existingKeys = new Set(existing.map((row) => `${row.aGranuleId}|${row.bGranuleId}`));

    let persisted = 0;
    let skippedDuplicates = 0;
    for (const pair of pairs) {
      if (existingKeys.has(`${pair.aId}|${pair.bId}`)) {
        skippedDuplicates += 1;
        continue;
      }
      try {
        await prisma.realPair.create({
          data: {
            aGranuleId: pair.aId,
            bGranuleId: pair.bId,
            frame: pair.frame,
            segment: pair.segment,
            passDir: pair.passDir,
            polMode: pair.polMode,
            separationDays: pair.separationDays,
            withinRule: pair.withinRule,
          },
        });
        persisted += 1;
      } catch (err) {
        // A concurrent POST can win the (aGranuleId, bGranuleId) unique
        // between the existence check and this insert — count it as a
        // skipped duplicate instead of failing the whole build.
        if (!isUniqueViolation(err)) throw err;
        skippedDuplicates += 1;
      }
    }

    return Response.json(
      { pairs: pairs.map((pair) => withGranules(pair, byId)), persisted, skippedDuplicates },
      { status: 201 }
    );
  } catch (err) {
    console.error('[api/discovery/pairs POST]', err);
    return Response.json({ error: 'Failed to build revisit pairs.' }, { status: 500 });
  }
}
