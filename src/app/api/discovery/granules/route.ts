/**
 * GET /api/discovery/granules — live ASF CMR search + persistence.
 *
 * Query: type=GCOV|GUNW (default GCOV)
 *        bbox=minLon,minLat,maxLon,maxLat (CMR bounding_box order, optional)
 *        pageNum>=1 (default 1), pageSize 1..400 (default 200)
 *
 * Every returned granule is a normalized live CMR entry; all entries are
 * upserted into RealGranule by granuleId (re-discovery refreshes metadata).
 * Upstream failure returns reachable:false with a reason — never placeholders.
 */

import { connection } from 'next/server';
import {
  NISAR_GCOV_COLLECTION,
  NISAR_GUNW_COLLECTION,
  searchCmrGranules,
  type NisarCollectionId,
} from '@/lib/integrations/cmr';
import { rateLimit } from '@/lib/api/guard';
import prisma from '@/lib/db';

const COLLECTION_BY_TYPE: Record<'GCOV' | 'GUNW', NisarCollectionId> = {
  GCOV: NISAR_GCOV_COLLECTION,
  GUNW: NISAR_GUNW_COLLECTION,
};

export async function GET(request: Request) {
  const limited = rateLimit(request, 'discovery:granules');
  if (limited) return limited;
  await connection();
  const url = new URL(request.url);

  const typeParam = (url.searchParams.get('type') ?? 'GCOV').toUpperCase();
  const type = typeParam === 'GUNW' ? 'GUNW' : typeParam === 'GCOV' ? 'GCOV' : null;
  if (!type) {
    return Response.json({ error: 'Query "type" must be GCOV or GUNW.' }, { status: 400 });
  }

  const bboxRaw = url.searchParams.get('bbox');
  let bbox: [number, number, number, number] | undefined;
  if (bboxRaw) {
    const components = bboxRaw.split(',').map((v) => v.trim());
    const parts = components.map((v) => Number(v));
    // Empty components must not coerce (Number('') === 0): reject them.
    if (
      components.length !== 4 ||
      components.some((v) => v === '') ||
      parts.some((v) => !Number.isFinite(v))
    ) {
      return Response.json(
        { error: 'Query "bbox" must be "minLon,minLat,maxLon,maxLat" numbers.' },
        { status: 400 }
      );
    }
    const [minLon, minLat, maxLon, maxLat] = parts;
    if (
      minLon < -180 ||
      minLon > 180 ||
      maxLon < -180 ||
      maxLon > 180 ||
      minLat < -90 ||
      minLat > 90 ||
      maxLat < -90 ||
      maxLat > 90 ||
      minLon >= maxLon ||
      minLat >= maxLat
    ) {
      return Response.json(
        { error: 'Query "bbox" out of range or inverted (lon -180..180, lat -90..90).' },
        { status: 400 }
      );
    }
    bbox = [minLon, minLat, maxLon, maxLat];
  }

  const pageNumRaw = Number(url.searchParams.get('pageNum') ?? 1);
  if (!Number.isFinite(pageNumRaw) || pageNumRaw < 1 || !Number.isInteger(pageNumRaw)) {
    return Response.json({ error: 'Query "pageNum" must be an integer >= 1.' }, { status: 400 });
  }
  const pageSizeRaw = Number(url.searchParams.get('pageSize') ?? 200);
  if (!Number.isFinite(pageSizeRaw) || pageSizeRaw < 1 || pageSizeRaw > 400) {
    return Response.json({ error: 'Query "pageSize" must be 1..400.' }, { status: 400 });
  }

  const result = await searchCmrGranules({
    collectionId: COLLECTION_BY_TYPE[type],
    bbox,
    pageNum: pageNumRaw,
    pageSize: pageSizeRaw,
  });

  if (!result.reachable) {
    console.error('[api/discovery/granules GET] CMR unreachable:', result.reason);
    return Response.json(
      { reachable: false, source: 'ASF_CMR', reason: result.reason },
      { status: 502 }
    );
  }

  try {
    let persisted = 0;
    let skippedDates = 0;
    for (const granule of result.granules) {
      const startTime = new Date(granule.startTime);
      const endTime = granule.endTime ? new Date(granule.endTime) : null;
      // One unparseable timestamp must not 500 the loop after partial
      // writes — skip the row, count it, keep the rest persisting.
      if (Number.isNaN(startTime.getTime()) || (endTime !== null && Number.isNaN(endTime.getTime()))) {
        skippedDates += 1;
        continue;
      }
      const values = {
        granuleId: granule.granuleId,
        collection: granule.collection,
        productType: granule.productType,
        band: granule.band,
        cycle: granule.cycle,
        frame: granule.frame,
        passDir: granule.passDir,
        segment: granule.segment,
        polMode: granule.polMode,
        crid: granule.crid,
        startTime,
        endTime,
        coverage: granule.coverage,
        sizeBytes: granule.sizeBytes !== null ? BigInt(granule.sizeBytes) : null,
        dataUrl: granule.dataUrl,
        source: 'ASF_CMR',
      };
      await prisma.realGranule.upsert({
        where: { granuleId: granule.granuleId },
        create: values,
        update: values,
      });
      persisted += 1;
    }

    return Response.json({
      reachable: true,
      source: 'ASF_CMR',
      collection: COLLECTION_BY_TYPE[type],
      hits: result.hits,
      fetched: result.granules.length,
      persisted,
      skipped: result.skipped + skippedDates,
      granules: result.granules,
    });
  } catch (err) {
    console.error('[api/discovery/granules GET] persistence failed', err);
    return Response.json({ error: 'Failed to persist discovered granules.' }, { status: 500 });
  }
}
