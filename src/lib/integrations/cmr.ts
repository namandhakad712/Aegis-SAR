/**
 * NASA CMR (Common Metadata Repository) granule search client for the ASF
 * NISAR L2 collections.
 *
 * Facts verified against the live service (2026-12-23):
 *   - Search is public (no Earthdata credentials required for search).
 *   - The paging parameter is `page_num` (`page_index` is not recognized and
 *     returns a CMR error body).
 *   - The JSON feed nests entries under `feed.entry`; the download link is
 *     the `links[]` entry whose `rel` contains "data" and whose `href` is an
 *     https URL (the parallel s3:// variant requires S3 credentials).
 *   - `granule_size` is reported in MB by the CMR JSON feed.
 *   - Download URLs require Earthdata login (Bearer JWT) — this client only
 *     stores/returns them; fetching products is out of scope for discovery.
 *
 * Error contract: the client NEVER throws and NEVER returns placeholder
 * data. Any transport/parse failure yields { reachable: false, reason }.
 */

import { parseGranuleName } from './granuleName';

const CMR_GRANULE_SEARCH_URL = 'https://cmr.earthdata.nasa.gov/search/granules.json';
const CMR_TIMEOUT_MS = 20_000;
const CMR_MAX_PAGE_SIZE = 400;
const CMR_DEFAULT_PAGE_SIZE = 200;

/** Verified ASF NISAR L2 collections (L-band). */
export const NISAR_GCOV_COLLECTION = 'C3622241360-ASF' as const;
export const NISAR_GUNW_COLLECTION = 'C3622247503-ASF' as const;

export type NisarCollectionId =
  | typeof NISAR_GCOV_COLLECTION
  | typeof NISAR_GUNW_COLLECTION;

export interface CmrSearchParams {
  collectionId: NisarCollectionId;
  /** [minLon, minLat, maxLon, maxLat] — CMR bounding_box order. */
  bbox?: [number, number, number, number];
  pageNum?: number;
  pageSize?: number;
}

/** Normalized, persisted-ready granule (all fields from the live response). */
export interface NormalizedGranule {
  granuleId: string;
  collection: string;
  productType: 'GCOV' | 'GUNW';
  band: 'L';
  cycle: string;
  frame: string;
  passDir: string;
  segment: string;
  polMode: string;
  crid: string;
  startTime: string;
  endTime: string | null;
  coverage: string;
  /** Bytes (CMR granule_size is MB); null when CMR reports no size. */
  sizeBytes: number | null;
  /** https Earthdata-authenticated download URL. */
  dataUrl: string;
}

export type CmrSearchResult =
  | {
      reachable: true;
      /** Total granules matching the query (CMR-Hits header; page count if absent). */
      hits: number;
      granules: NormalizedGranule[];
      /** Entries present in the feed but not normalizable — counted, never guessed. */
      skipped: number;
    }
  | { reachable: false; reason: string };

interface CmrEntry {
  title?: unknown;
  time_start?: unknown;
  time_end?: unknown;
  granule_size?: unknown;
  collection_concept_id?: unknown;
  links?: unknown;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

/** First https "data" link (s3:// variants excluded — they need S3 creds). */
function extractDataUrl(links: unknown): string | null {
  if (!Array.isArray(links)) return null;
  for (const link of links) {
    if (!isRecord(link)) continue;
    const rel = link.rel;
    const href = link.href;
    if (typeof rel === 'string' && typeof href === 'string') {
      if (rel.includes('data') && href.startsWith('https://')) return href;
    }
  }
  return null;
}

function describeCmrError(err: unknown): string {
  if (err instanceof Error) {
    const name = err.name === 'Error' ? '' : `${err.name}: `;
    if (/timeout|abort/i.test(err.name + err.message)) return 'CMR_TIMEOUT_20S';
    return `CMR_UNREACHABLE (${name}${err.message.slice(0, 160)})`;
  }
  return 'CMR_UNREACHABLE (unknown error)';
}

function buildCmrUrl(params: CmrSearchParams): string {
  const url = new URL(CMR_GRANULE_SEARCH_URL);
  url.searchParams.set('collection_concept_id', params.collectionId);
  // Verified paging parameter: page_num (page_index is rejected by CMR).
  url.searchParams.set('page_num', String(Math.max(1, Math.trunc(params.pageNum ?? 1))));
  url.searchParams.set(
    'page_size',
    String(
      Math.min(CMR_MAX_PAGE_SIZE, Math.max(1, Math.trunc(params.pageSize ?? CMR_DEFAULT_PAGE_SIZE)))
    )
  );
  if (params.bbox) {
    url.searchParams.set('bounding_box', params.bbox.map(String).join(','));
  }
  return url.toString();
}

function normalizeEntry(
  entry: CmrEntry,
  fallbackCollection: NisarCollectionId
): NormalizedGranule | null {
  const title = entry.title;
  if (typeof title !== 'string') return null;
  const parsed = parseGranuleName(title);
  if (!parsed) return null;
  const dataUrl = extractDataUrl(entry.links);
  if (!dataUrl) return null;

  // CMR reports granule_size in MB (e.g. "5768.9450759887695").
  let sizeBytes: number | null = null;
  if (typeof entry.granule_size === 'string') {
    const mb = Number.parseFloat(entry.granule_size);
    if (Number.isFinite(mb) && mb >= 0) sizeBytes = Math.round(mb * 1024 * 1024);
  }

  const startTime =
    typeof entry.time_start === 'string' && entry.time_start !== ''
      ? entry.time_start
      : parsed.startUtc;
  const endTime =
    typeof entry.time_end === 'string' && entry.time_end !== '' ? entry.time_end : null;

  return {
    granuleId: title,
    collection:
      typeof entry.collection_concept_id === 'string' && entry.collection_concept_id !== ''
        ? entry.collection_concept_id
        : fallbackCollection,
    productType: parsed.productType,
    band: 'L',
    cycle: parsed.cycle,
    frame: parsed.frame,
    passDir: parsed.passDir,
    segment: parsed.segment,
    polMode: parsed.polMode,
    crid: parsed.crid,
    startTime,
    endTime,
    coverage: parsed.coverage,
    sizeBytes,
    dataUrl,
  };
}

/**
 * Search one ASF NISAR collection via the public CMR granule API.
 * Hard 20s timeout; on any failure returns { reachable: false, reason }.
 */
export async function searchCmrGranules(params: CmrSearchParams): Promise<CmrSearchResult> {
  try {
    const res = await fetch(buildCmrUrl(params), {
      signal: AbortSignal.timeout(CMR_TIMEOUT_MS),
      headers: { accept: 'application/json' },
    });
    if (!res.ok) return { reachable: false, reason: `CMR_HTTP_${res.status}` };

    const body: unknown = await res.json();
    if (!isRecord(body) || !isRecord(body.feed) || !Array.isArray(body.feed.entry)) {
      return { reachable: false, reason: 'CMR_UNEXPECTED_RESPONSE_SHAPE' };
    }

    const granules: NormalizedGranule[] = [];
    let skipped = 0;
    for (const raw of body.feed.entry) {
      if (!isRecord(raw)) {
        skipped += 1;
        continue;
      }
      const granule = normalizeEntry(raw as CmrEntry, params.collectionId);
      if (granule) granules.push(granule);
      else skipped += 1;
    }

    // CMR-Hits header carries the query-wide total. A missing header parses
    // as Number(null) === 0, which would dishonorably report hits:0 — treat
    // a missing/nonpositive header as absent and fall back to the page count
    // (both are real values, neither is fabricated).
    const hitsHeader = Number(res.headers.get('cmr-hits'));
    const hits =
      Number.isFinite(hitsHeader) && hitsHeader > 0 ? hitsHeader : granules.length;

    return { reachable: true, hits, granules, skipped };
  } catch (err) {
    return { reachable: false, reason: describeCmrError(err) };
  }
}
