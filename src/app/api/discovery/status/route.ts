/**
 * GET /api/discovery/status — live reachability of the two real SAR catalog
 * sources: NASA CMR (ASF NISAR L-band GCOV/GUNW collections, public search)
 * and Bhoonidhi (ISRO NRSC, DNS-geo-fenced from outside India).
 *
 * Honesty contract: every status is a live probe result. Unreachable sources
 * report reachable:false with a reason — never placeholder data. Never
 * throws; always 200 JSON.
 */

import { connection } from 'next/server';
import {
  NISAR_GCOV_COLLECTION,
  NISAR_GUNW_COLLECTION,
  searchCmrGranules,
} from '@/lib/integrations/cmr';
import { bhoonidhiStatus } from '@/lib/integrations/bhoonidhi';
import { rateLimit } from '@/lib/api/guard';

interface CollectionStatus {
  reachable: boolean;
  reason?: string;
  hits?: number;
  sampleTitle?: string;
}

interface DiscoveryStatusPayload {
  asf: {
    reachable: boolean;
    reason?: string;
    gcov: CollectionStatus;
    gunw: CollectionStatus;
  };
  bhoonidhi: Awaited<ReturnType<typeof bhoonidhiStatus>>;
  checkedAt: string;
}

const STATUS_CACHE_TTL_MS = 60_000;

/** 60s server-side cache: every workstation mount probes this route and an
    uncached Bhoonidhi probe would attempt a credential login each time.
    Only successful payloads are cached — error fallbacks compute fresh. */
let statusCache: { payload: DiscoveryStatusPayload; at: number } | null = null;

function summarize(
  result: Awaited<ReturnType<typeof searchCmrGranules>>
): CollectionStatus {
  if (!result.reachable) return { reachable: false, reason: result.reason };
  return {
    reachable: true,
    hits: result.hits,
    sampleTitle: result.granules[0]?.granuleId,
  };
}

export async function GET(request: Request) {
  const limited = rateLimit(request, 'discovery:status');
  if (limited) return limited;
  await connection();

  if (statusCache && Date.now() - statusCache.at < STATUS_CACHE_TTL_MS) {
    return Response.json(statusCache.payload);
  }

  try {
    // Live probes with hard timeouts; each call catches internally.
    const [gcov, gunw, bhoonidhi] = await Promise.all([
      searchCmrGranules({ collectionId: NISAR_GCOV_COLLECTION, pageSize: 1 }),
      searchCmrGranules({ collectionId: NISAR_GUNW_COLLECTION, pageSize: 1 }),
      bhoonidhiStatus(),
    ]);

    const payload: DiscoveryStatusPayload = {
      asf: {
        // Same CMR host for both collections: one success proves reachability.
        reachable: gcov.reachable || gunw.reachable,
        gcov: summarize(gcov),
        gunw: summarize(gunw),
      },
      bhoonidhi,
      checkedAt: new Date().toISOString(),
    };
    statusCache = { payload, at: Date.now() };
    return Response.json(payload);
  } catch (err) {
    // Belt and braces: probes never throw, but a status endpoint must never 500.
    // Not cached — the next request probes fresh.
    console.error('[api/discovery/status GET]', err);
    return Response.json({
      asf: { reachable: false, reason: 'STATUS_PROBE_INTERNAL_ERROR' },
      bhoonidhi: { reachable: false, reason: 'STATUS_PROBE_INTERNAL_ERROR' },
      checkedAt: new Date().toISOString(),
    });
  }
}
