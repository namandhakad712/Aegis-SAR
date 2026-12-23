'use client';

/**
 * DiscoveryPanel — the "REAL DATA" workstation tab. Hunts LIVE NISAR
 * L-band granules (NASA CMR, served via ASF) for a border-sector AOI
 * and builds 24–36 day revisit change-pairs, persisted server-side.
 *
 * Honesty rules: every rendered figure comes from a /api/discovery
 * response; unknown or unreachable sources degrade explicitly and never
 * render stubbed telemetry. Bhoonidhi (S-band) is network-gated in this
 * deployment — its card shows the probe reason verbatim, no fake data.
 *
 * onToast matches the existing workstation idiom (WorkstationClient's
 * showToast): (message, tone?) with ToastTone = cyan|emerald|amber|rose.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { copyTextSafe, type ToastTone } from './Toast';
import RealPairValidation from './RealPairValidation';

/* ------------------------------------------------------------------ */
/* Types — /api/discovery/* contract                                   */
/* ------------------------------------------------------------------ */

type ProductType = 'GCOV' | 'GUNW';

interface Bbox {
  minLon: number;
  minLat: number;
  maxLon: number;
  maxLat: number;
}

/** Per-collection CMR probe summary (gcov / gunw inside the ASF status). */
interface CollectionStatusDTO {
  reachable: boolean;
  reason?: string;
  hits?: number;
  /** Granule id of the newest entry on the probed page. */
  sampleTitle?: string;
}

/** Bhoonidhi card payload — mirrors BhoonidhiStatus from the adapter. */
interface BhoonidhiStatusDTO {
  endpoint: string;
  credentialsConfigured: boolean;
  probe: {
    reachable: boolean;
    reason?: string;
    httpStatus?: number;
    latencyMs?: number;
  };
  login?: { attempted: boolean; ok: boolean; reason?: string };
  conclusion: string;
}

interface DiscoveryStatusDTO {
  asf?: {
    reachable: boolean;
    reason?: string;
    gcov?: CollectionStatusDTO;
    gunw?: CollectionStatusDTO;
  };
  bhoonidhi?: BhoonidhiStatusDTO;
  checkedAt?: string;
}

interface GranuleDTO {
  granuleId: string;
  productType: 'GCOV' | 'GUNW';
  band: string;
  cycle: string;
  frame: string;
  passDir: 'A' | 'D';
  segment: string;
  polMode: string;
  crid: string;
  coverage: 'F' | 'P';
  startTime: string;
  endTime: string | null;
  sizeBytes: number | null;
  dataUrl: string;
  source: string;
}

type GranulesResponse =
  | { reachable: true; hits: number; granules: GranuleDTO[]; skipped?: number }
  | { reachable: false; reason: string };

/** One side of a change-pair — the full granule record. */
type PairSide = GranuleDTO;

interface PairDTO {
  /** Persisted pairs carry an id; freshly POSTed pairs do not. */
  id?: string;
  frame: string;
  segment: string;
  passDir: string;
  polMode: string;
  separationDays: number;
  withinRule: boolean;
  a: PairSide;
  b: PairSide;
}

type Phase = 'idle' | 'loading' | 'ok' | 'error';

interface DiscoveryPanelProps {
  onToast?: (msg: string, tone?: ToastTone) => void;
}

/* ------------------------------------------------------------------ */
/* Constants                                                           */
/* ------------------------------------------------------------------ */

const AOI_PRESETS: { id: string; label: string; bbox: Bbox }[] = [
  { id: 'KASHMIR_WEST', label: 'KASHMIR WEST', bbox: { minLon: 73.5, minLat: 32.2, maxLon: 76.5, maxLat: 34.8 } },
  { id: 'SAHYADRI_RIDGE', label: 'SAHYADRI RIDGE', bbox: { minLon: 72.6, minLat: 15.5, maxLon: 74.5, maxLat: 20.2 } },
  { id: 'BRAHMAPUTRA_EAST', label: 'BRAHMAPUTRA EAST', bbox: { minLon: 92.0, minLat: 24.0, maxLon: 96.5, maxLat: 28.5 } },
];

const PAGE_SIZES = [50, 100, 200];
const FETCH_TIMEOUT_MS = 20_000;
const PAIR_MIN_DAYS = 24;
const PAIR_MAX_DAYS = 36;
const BYTES_PER_GIB = 1_073_741_824;

/* ------------------------------------------------------------------ */
/* Helpers                                                             */
/* ------------------------------------------------------------------ */

/** fetch with a hard AbortSignal.timeout deadline relayed through an
    unmount/supersede-abortable controller (fetch takes one signal). */
async function fetchDeadlined(url: string, init: RequestInit, ac: AbortController): Promise<Response> {
  const deadline = AbortSignal.timeout(FETCH_TIMEOUT_MS);
  const relay = () => ac.abort(deadline.reason);
  if (deadline.aborted) relay();
  else deadline.addEventListener('abort', relay, { once: true });
  try {
    return await fetch(url, { ...init, signal: ac.signal });
  } finally {
    deadline.removeEventListener('abort', relay);
  }
}

/** True when the controller died from the hard deadline (not supersede). */
function isTimeoutAbort(ac: AbortController): boolean {
  const reason: unknown = ac.signal.reason;
  return reason instanceof DOMException && reason.name === 'TimeoutError';
}

/** UTC epoch as YYYY-MM-DD HH:MM (tabular, ops-readable). */
function fmtUtc(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  const p2 = (n: number) => String(n).padStart(2, '0');
  return `${d.getUTCFullYear()}-${p2(d.getUTCMonth() + 1)}-${p2(d.getUTCDate())} ${p2(d.getUTCHours())}:${p2(d.getUTCMinutes())}`;
}

/** sizeBytes → GiB (binary), 2 decimals; honest dash when unknown. */
function fmtSizeGiB(bytes: number | null | undefined): string {
  if (bytes === null || bytes === undefined || !Number.isFinite(bytes) || bytes <= 0) return '—';
  return `${(bytes / BYTES_PER_GIB).toFixed(2)} GiB`;
}

/** Middle-truncate long granule ids (full id stays in title). */
function truncMid(id: string | null | undefined, head = 16, tail = 10): string {
  if (!id) return '—';
  if (id.length <= head + tail + 1) return id;
  return `${id.slice(0, head)}…${id.slice(-tail)}`;
}

function fmtNum(n: number | null | undefined): string {
  return typeof n === 'number' && Number.isFinite(n) ? String(n) : '—';
}

function bboxStr(b: Bbox): string {
  return `${b.minLon},${b.minLat} → ${b.maxLon},${b.maxLat}`;
}

/** Validate a manual "minLon,minLat,maxLon,maxLat" entry. */
function parseBbox(raw: string): { bbox: Bbox | null; err: string | null } {
  if (raw.trim() === '') return { bbox: null, err: null };
  const parts = raw.split(',').map((s) => Number(s.trim()));
  if (parts.length !== 4 || parts.some((n) => !Number.isFinite(n))) {
    return { bbox: null, err: 'FORMAT: minLon,minLat,maxLon,maxLat' };
  }
  const [minLon, minLat, maxLon, maxLat] = parts;
  if (Math.abs(minLon) > 180 || Math.abs(maxLon) > 180 || Math.abs(minLat) > 90 || Math.abs(maxLat) > 90) {
    return { bbox: null, err: 'OUT OF RANGE: LON ±180 · LAT ±90' };
  }
  if (minLon >= maxLon || minLat >= maxLat) {
    return { bbox: null, err: 'DEGENERATE: MIN MUST BE BELOW MAX' };
  }
  return { bbox: { minLon, minLat, maxLon, maxLat }, err: null };
}

/* ------------------------------------------------------------------ */
/* Local presentational bits                                           */
/* ------------------------------------------------------------------ */

function StatusSkeleton() {
  return (
    <div className="grid gap-3 sm:grid-cols-2" role="status" aria-label="Probing mission links">
      {[0, 1].map((i) => (
        <div key={i} className="rounded-xl border border-slate-800 bg-slate-950/70 p-3 animate-pulse">
          <div className="h-2.5 w-44 rounded bg-slate-800" />
          <div className="mt-2.5 h-2.5 w-24 rounded bg-slate-800/80" />
          <div className="mt-3 h-2 w-full rounded bg-slate-800/60" />
        </div>
      ))}
    </div>
  );
}

function DegradedBanner({
  tone,
  msg,
  onRetry,
}: {
  tone: 'amber' | 'rose';
  msg: string;
  onRetry?: () => void;
}) {
  const palette =
    tone === 'amber'
      ? 'border-amber-500/40 bg-amber-500/10 text-amber-300'
      : 'border-rose-500/40 bg-rose-500/10 text-rose-300';
  return (
    <div
      className={`m-3.5 rounded-xl border px-3 py-2.5 text-[11px] font-mono flex flex-wrap items-center justify-between gap-2 ${palette}`}
      role="alert"
    >
      <span className="break-words min-w-0">{msg}</span>
      {onRetry && (
        <button
          type="button"
          onClick={onRetry}
          className="shrink-0 px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-cyan-500 hover:text-slate-950 text-cyan-300 border border-cyan-500/40 text-[10px] font-mono font-bold transition-colors"
        >
          RETRY
        </button>
      )}
    </div>
  );
}

function EpochChip({ label, epoch }: { label: string; epoch: string }) {
  return (
    <span className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-950/80 px-2 py-1 text-[10px] font-mono">
      <span className="text-slate-400 font-semibold">{label}</span>
      <span className="text-slate-100 data-num">{epoch}</span>
    </span>
  );
}

function BootLines({ lines, label }: { lines: string[]; label: string }) {
  return (
    <div className="px-3.5 py-5 font-mono text-[11px] text-slate-400 space-y-1.5" role="status" aria-label={label}>
      {lines.map((line, i) => (
        <div key={line} className="animate-boot" style={{ animationDelay: `${i * 120}ms` }}>
          {line}
        </div>
      ))}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Component                                                           */
/* ------------------------------------------------------------------ */

export default function DiscoveryPanel({ onToast }: DiscoveryPanelProps) {
  /* ---- mission link status ---- */
  const [statusPhase, setStatusPhase] = useState<Phase>('loading');
  const [status, setStatus] = useState<DiscoveryStatusDTO | null>(null);
  const [statusErr, setStatusErr] = useState<string | null>(null);

  /* ---- AOI ---- */
  const [aoiId, setAoiId] = useState<string | null>(null);
  const [manualBbox, setManualBbox] = useState('');
  const activeBbox = useMemo<Bbox | null>(() => {
    if (aoiId === 'MANUAL') return parseBbox(manualBbox).bbox;
    const preset = AOI_PRESETS.find((p) => p.id === aoiId);
    return preset ? preset.bbox : null;
  }, [aoiId, manualBbox]);
  const manualErr = useMemo(
    () => (aoiId === 'MANUAL' ? parseBbox(manualBbox).err : null),
    [aoiId, manualBbox]
  );

  /* ---- granule search ---- */
  const [product, setProduct] = useState<ProductType>('GCOV');
  const [pageSize, setPageSize] = useState(100);
  const [granPhase, setGranPhase] = useState<Phase>('idle');
  const [granules, setGranules] = useState<GranuleDTO[]>([]);
  const [hits, setHits] = useState<number | null>(null);
  const [skipped, setSkipped] = useState(0); // feed entries the parser dropped
  const [granReason, setGranReason] = useState<string | null>(null); // reachable:false reason
  const [granErr, setGranErr] = useState<string | null>(null); // transport error
  const [lastQuery, setLastQuery] = useState<{ bbox: Bbox; product: ProductType; pageSize: number } | null>(null);

  /* ---- revisit pairs ---- */
  const [pairs, setPairs] = useState<PairDTO[]>([]);
  const [pairTotal, setPairTotal] = useState<number | null>(null); // full index size
  const [indexPhase, setIndexPhase] = useState<'loading' | 'ok' | 'idle'>('loading'); // persisted index read
  const [building, setBuilding] = useState(false);
  const [pairErr, setPairErr] = useState<string | null>(null); // build/transport error
  const [pairNote, setPairNote] = useState<string | null>(null); // index degradation note
  const [frameFilter, setFrameFilter] = useState('');

  /* ---- in-flight request controllers (superseded on re-run, aborted on unmount) ---- */
  const statusAcRef = useRef<AbortController | null>(null);
  const granAcRef = useRef<AbortController | null>(null);
  const pairAcRef = useRef<AbortController | null>(null);

  useEffect(
    () => () => {
      const cancel = new DOMException('UNMOUNT', 'AbortError');
      statusAcRef.current?.abort(cancel);
      granAcRef.current?.abort(cancel);
      pairAcRef.current?.abort(cancel);
    },
    []
  );

  /* ---- GET /api/discovery/status — promise-chained so no setState runs
          synchronously inside the mount effect (react-hooks lint rule) ---- */
  const loadStatus = useCallback(() => {
    statusAcRef.current?.abort(new DOMException('SUPERSEDED', 'AbortError'));
    const ac = new AbortController();
    statusAcRef.current = ac;
    fetchDeadlined('/api/discovery/status', {}, ac)
      .then(async (res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return (await res.json()) as DiscoveryStatusDTO;
      })
      .then((data) => {
        if (ac.signal.aborted) return;
        setStatus(data);
        setStatusErr(null);
        setStatusPhase('ok');
      })
      .catch(() => {
        if (ac.signal.aborted && !isTimeoutAbort(ac)) return;
        setStatus(null);
        setStatusErr(ac.signal.aborted ? 'PROBE TIMEOUT (20 S)' : 'STATUS API UNREACHABLE');
        setStatusPhase('error');
      });
  }, []);

  const retryStatus = useCallback(() => {
    setStatusPhase('loading');
    setStatusErr(null);
    loadStatus();
  }, [loadStatus]);

  useEffect(() => {
    loadStatus();
  }, [loadStatus]);

  /* ---- GET /api/discovery/pairs (persisted index, newest first) ---- */
  const loadPairs = useCallback((): Promise<PairDTO[] | null> => {
    pairAcRef.current?.abort(new DOMException('SUPERSEDED', 'AbortError'));
    const ac = new AbortController();
    pairAcRef.current = ac;
    return fetchDeadlined('/api/discovery/pairs', {}, ac)
      .then(async (res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return (await res.json()) as { pairs: PairDTO[]; count?: number; total?: number };
      })
      .then((data) => {
        if (ac.signal.aborted) return null;
        const list = Array.isArray(data?.pairs) ? data.pairs : [];
        setPairs(list);
        // Route reports the full index size; fall back to the page count.
        const total = typeof data?.total === 'number' ? data.total : data?.count;
        setPairTotal(typeof total === 'number' ? total : null);
        setIndexPhase('ok');
        setPairNote(null);
        return list;
      })
      .catch(() => {
        if (ac.signal.aborted && !isTimeoutAbort(ac)) return null;
        setPairNote('Persisted pair index unreachable — pairs will load after the next build.');
        setIndexPhase('idle');
        return null;
      });
  }, []);

  useEffect(() => {
    void loadPairs();
  }, [loadPairs]);

  /* ---- GET /api/discovery/granules ---- */
  const runSearch = useCallback(
    async (query: { bbox: Bbox; product: ProductType; pageSize: number }) => {
      granAcRef.current?.abort(new DOMException('SUPERSEDED', 'AbortError'));
      const ac = new AbortController();
      granAcRef.current = ac;
      setLastQuery(query);
      setGranPhase('loading');
      setGranErr(null);
      setGranReason(null);
      setGranules([]);
      setHits(null);
      setSkipped(0);
      const qs = new URLSearchParams({
        bbox: `${query.bbox.minLon},${query.bbox.minLat},${query.bbox.maxLon},${query.bbox.maxLat}`,
        type: query.product,
        pageNum: '1',
        pageSize: String(query.pageSize),
      });
      try {
        const res = await fetchDeadlined(`/api/discovery/granules?${qs.toString()}`, {}, ac);
        // Parse the body even on non-ok: the route reports upstream CMR
        // failure as 502 {reachable:false, reason} and that reason must
        // reach the degraded banner, not degrade to a transport error.
        let data: GranulesResponse | null = null;
        try {
          data = (await res.json()) as GranulesResponse;
        } catch {
          data = null; // non-JSON body — fall through to the status path
        }
        if (ac.signal.aborted) return;
        if (data?.reachable === false) {
          setGranReason(
            typeof data.reason === 'string' && data.reason !== '' ? data.reason : `HTTP ${res.status}`
          );
          setGranPhase('error');
          onToast?.('CMR source unreachable — see the degraded banner.', 'amber');
          return;
        }
        if (!res.ok || !data || data.reachable !== true) throw new Error(`HTTP ${res.status}`);
        const list = Array.isArray(data.granules) ? data.granules : [];
        const skippedCount = typeof data.skipped === 'number' && data.skipped > 0 ? data.skipped : 0;
        setGranules(list);
        setHits(typeof data.hits === 'number' ? data.hits : null);
        setSkipped(skippedCount);
        setGranPhase('ok');
        onToast?.(
          `CMR ${query.product}: ${list.length} granule(s) rendered of ${fmtNum(data.hits)} hit(s)` +
            (skippedCount > 0 ? ` — skipped ${skippedCount} by parser.` : '.'),
          'emerald'
        );
      } catch {
        if (ac.signal.aborted && !isTimeoutAbort(ac)) return;
        setGranPhase('error');
        setGranErr(ac.signal.aborted ? 'CMR QUERY TIMEOUT (20 S)' : 'CMR QUERY FAILED — TRANSPORT ERROR');
        onToast?.('Granule search failed — check the degraded banner.', 'rose');
      }
    },
    [onToast]
  );

  const onSearchClick = useCallback(() => {
    if (!activeBbox) {
      onToast?.('Select an AOI sector or enter a valid bbox first.', 'amber');
      return;
    }
    void runSearch({ bbox: activeBbox, product, pageSize });
  }, [activeBbox, product, pageSize, runSearch, onToast]);

  const retrySearch = useCallback(() => {
    const q = lastQuery ?? (activeBbox ? { bbox: activeBbox, product, pageSize } : null);
    if (q) void runSearch(q);
    else onToast?.('No AOI to retry — lock a sector first.', 'amber');
  }, [lastQuery, activeBbox, product, pageSize, runSearch, onToast]);

  /* ---- POST /api/discovery/pairs, then refresh the persisted index ---- */
  const buildPairs = useCallback(async () => {
    const frame = frameFilter.trim();
    if (frame !== '' && !/^\d{1,4}$/.test(frame)) {
      onToast?.('Frame filter must be numeric (e.g. 141).', 'amber');
      return;
    }
    pairAcRef.current?.abort(new DOMException('SUPERSEDED', 'AbortError'));
    const ac = new AbortController();
    pairAcRef.current = ac;
    setBuilding(true);
    setPairErr(null);
    setPairNote(null);
    try {
      const res = await fetchDeadlined(
        '/api/discovery/pairs',
        {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            minDays: PAIR_MIN_DAYS,
            maxDays: PAIR_MAX_DAYS,
            ...(frame !== '' ? { frame } : {}),
          }),
        },
        ac
      );
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = (await res.json()) as { pairs: PairDTO[] };
      if (ac.signal.aborted) return;
      const posted = Array.isArray(data?.pairs) ? data.pairs : [];
      // Re-pull the persisted index (newest first); fall back to the
      // POST response if the re-read fails.
      const fresh = await loadPairs();
      if (fresh === null) {
        setPairs(posted);
        setPairTotal(null); // re-read failed — fall back to the posted count
        setIndexPhase('ok');
      }
      onToast?.(
        fresh !== null
          ? `Pair build committed ${posted.length} new — ${fresh.length} total persisted.`
          : `Pair build committed ${posted.length} pair(s).`,
        'emerald'
      );
    } catch {
      if (ac.signal.aborted && !isTimeoutAbort(ac)) return;
      setPairErr(ac.signal.aborted ? 'PAIR BUILD TIMEOUT (20 S)' : 'PAIR BUILD FAILED — KERNEL API ERROR');
      onToast?.('Pair build failed — see the degraded banner.', 'rose');
    } finally {
      setBuilding(false);
    }
  }, [frameFilter, loadPairs, onToast]);

  const copyPairUrls = useCallback(
    async (p: PairDTO) => {
      const urls = [p.a?.dataUrl, p.b?.dataUrl].filter((u): u is string => typeof u === 'string' && u !== '');
      if (urls.length === 0) {
        onToast?.('No data URLs in the pair payload.', 'amber');
        return;
      }
      const ok = await copyTextSafe(urls.join('\n'));
      onToast?.(ok ? 'Pair data URLs copied to clipboard.' : 'Clipboard blocked by browser.', ok ? 'cyan' : 'rose');
    },
    [onToast]
  );

  /* ================================================================= */
  /* Render                                                            */
  /* ================================================================= */

  const asf = status?.asf;
  const asfOk = asf?.reachable === true;
  const bho = status?.bhoonidhi;
  const bhoOk = bho?.probe?.reachable === true;
  // Badge label derives from the probe reason: the verified geo-fence
  // signature is DNS-class, anything else is a plain gated link.
  const bhoReason = bho?.probe?.reason;
  const bhoBadge = bhoOk
    ? 'LINK LIVE'
    : bhoReason && /DNS|GEO/.test(bhoReason)
      ? 'NETWORK-GATED · GEO-RESTRICTED DNS'
      : 'LINK GATED';
  // One CMR host serves both collections; prefer the GCOV probe's sample.
  const lastProbeTitle = asf?.gcov?.sampleTitle || asf?.gunw?.sampleTitle;
  const asfDownReason = asf?.gcov?.reason || asf?.gunw?.reason;

  return (
    <div className="flex flex-col gap-3">
      {/* ============ PANEL HEADER ============ */}
      <div className="bg-slate-900/80 border border-slate-800 rounded-2xl px-3.5 py-2.5 shadow-xl flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <span className="w-8 h-8 rounded-xl bg-gradient-to-br from-cyan-500/25 to-emerald-500/25 border border-cyan-500/40 flex items-center justify-center shrink-0">
            <svg className="w-4.5 h-4.5 text-cyan-300" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
              <path d="m13 7 4-4 4 4-4 4" strokeLinecap="round" strokeLinejoin="round" />
              <path d="m7 13-4 4 4 4 4-4" strokeLinecap="round" strokeLinejoin="round" />
              <path d="m8 12 4 4 6-6-4-4Z" strokeLinecap="round" strokeLinejoin="round" />
              <path d="m16 8 3-3M9 21a6 6 0 0 0-6-6" strokeLinecap="round" />
            </svg>
          </span>
          <div>
            <h2 className="text-sm font-bold text-white">Real-Data Discovery</h2>
            <div className="text-[10px] font-mono text-slate-400">LIVE NISAR GRANULE HUNT · REVISIT CHANGE-PAIRS</div>
          </div>
        </div>
        <span className="px-2.5 py-1 text-[10px] font-mono font-semibold uppercase tracking-wider rounded-full bg-cyan-500/15 text-cyan-300 border border-cyan-500/30">
          L-BAND · ASF · CMR LIVE
        </span>
      </div>

      {/* ============ 1 · MISSION LINK STATUS ============ */}
      <section className="bg-slate-900/80 border border-slate-800 rounded-2xl p-3.5 shadow-xl">
        <div className="flex items-center justify-between mb-2.5 flex-wrap gap-2">
          <h2 className="text-xs font-bold uppercase tracking-wider text-slate-300 flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full bg-emerald-400" />
            Mission Link Status
          </h2>
          <span className="text-[10px] font-mono text-slate-400">PROBE: /api/discovery/status</span>
        </div>

        {statusPhase === 'loading' && <StatusSkeleton />}

        {statusPhase === 'error' && (
          <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 p-3 flex flex-wrap items-center justify-between gap-2">
            <span className="text-[11px] font-mono text-rose-300 break-words min-w-0">
              LINK STATUS PROBE FAILED — {statusErr ?? 'UNKNOWN FAULT'}
            </span>
            <button
              type="button"
              onClick={retryStatus}
              className="shrink-0 px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-cyan-500 hover:text-slate-950 text-cyan-300 border border-cyan-500/40 text-[10px] font-mono font-bold transition-colors"
            >
              RETRY PROBE
            </button>
          </div>
        )}

        {statusPhase === 'ok' && (
          <div className="grid gap-3 sm:grid-cols-2">
            {/* L-BAND · ASF */}
            <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div className="flex items-center gap-1.5 min-w-0">
                  <span
                    className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                      asfOk ? 'bg-emerald-400 text-emerald-400 dot-live' : 'bg-rose-400 text-rose-400'
                    }`}
                  />
                  <span className="text-xs font-bold uppercase tracking-wider text-slate-200">L-BAND · ASF (NASA)</span>
                </div>
                <span
                  className={`px-2 py-0.5 text-[9px] font-mono font-semibold uppercase tracking-wider rounded-full border ${
                    asfOk
                      ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                      : 'bg-rose-500/15 text-rose-300 border-rose-500/30'
                  }`}
                >
                  {asfOk ? 'LINK LIVE' : 'LINK DOWN'}
                </span>
              </div>
              <div className="mt-2 flex flex-wrap items-center gap-2 text-[10px] font-mono">
                <span className="px-2 py-0.5 rounded-lg bg-cyan-500/10 border border-cyan-500/25 text-cyan-300">
                  GCOV {fmtNum(asf?.gcov?.hits)}
                </span>
                <span className="px-2 py-0.5 rounded-lg bg-violet-500/10 border border-violet-500/25 text-violet-300">
                  GUNW {fmtNum(asf?.gunw?.hits)}
                </span>
              </div>
              {lastProbeTitle && (
                <div className="mt-1.5 text-[10px] font-mono text-slate-400 truncate">
                  LAST PROBE:{' '}
                  <span title={lastProbeTitle}>{truncMid(lastProbeTitle, 12, 8)}</span>
                </div>
              )}
              {!asfOk && asfDownReason && (
                <div className="mt-1.5 text-[10px] font-mono text-amber-300 break-words">REASON: {asfDownReason}</div>
              )}
            </div>

            {/* S-BAND · BHOONIDHI */}
            <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div className="flex items-center gap-1.5 min-w-0">
                  <span
                    className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                      bhoOk ? 'bg-emerald-400 text-emerald-400 dot-live' : 'bg-amber-400 text-amber-400'
                    }`}
                  />
                  <span className="text-xs font-bold uppercase tracking-wider text-slate-200">S-BAND · BHOONIDHI (ISRO)</span>
                </div>
                <span
                  className={`px-2 py-0.5 text-[9px] font-mono font-semibold uppercase tracking-wider rounded-full border ${
                    bhoOk
                      ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                      : 'bg-amber-500/15 text-amber-300 border-amber-500/30'
                  }`}
                >
                  {bhoBadge}
                </span>
              </div>
              <div className="mt-2 text-[10px] font-mono text-slate-400 flex flex-wrap items-center gap-2">
                {bho?.credentialsConfigured === true && (
                  <span className="px-2 py-0.5 rounded-lg bg-amber-500/10 border border-amber-500/25 text-amber-300">
                    CONFIGURED: TRUE
                  </span>
                )}
                <span className="break-words min-w-0">REASON: {bhoReason || '—'}</span>
              </div>
              {!bhoOk && (
                <div className="mt-1.5 text-[10px] font-mono text-slate-400">
                  NO TELEMETRY RENDERED — LIVE LINK UNAVAILABLE IN THIS DEPLOYMENT.
                </div>
              )}
            </div>
          </div>
        )}
      </section>

      {/* ============ 2 · AOI SELECTOR ============ */}
      <section className="bg-slate-900/80 border border-slate-800 rounded-2xl p-3.5 shadow-xl">
        <div className="flex items-center justify-between mb-2.5 flex-wrap gap-2">
          <h2 className="text-xs font-bold uppercase tracking-wider text-slate-300 flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full bg-sky-400" />
            AOI · Border Sector
          </h2>
          <span
            className={`text-[10px] font-mono px-2 py-0.5 rounded-lg border ${
              activeBbox
                ? 'text-cyan-300 bg-cyan-500/10 border-cyan-500/25'
                : 'text-slate-400 bg-slate-950/80 border-slate-800'
            }`}
          >
            {activeBbox ? `BBOX ${bboxStr(activeBbox)}` : 'NO AOI LOCKED'}
          </span>
        </div>
        <div className="grid gap-1.5 sm:grid-cols-3">
          {AOI_PRESETS.map((p) => {
            const active = aoiId === p.id;
            return (
              <button
                key={p.id}
                type="button"
                aria-current={active ? 'true' : undefined}
                onClick={() => setAoiId(p.id)}
                className={`text-left p-2 rounded-xl border transition-all ${
                  active
                    ? 'bg-cyan-500/15 border-cyan-400/70 text-white shadow-inner'
                    : 'bg-slate-950/70 border-slate-800 text-slate-300 hover:border-slate-700 hover:bg-slate-900'
                }`}
              >
                <div className="text-[11px] font-semibold leading-tight">{p.label}</div>
                <div className={`text-[9px] font-mono mt-0.5 ${active ? 'text-cyan-300' : 'text-slate-400'}`}>
                  {bboxStr(p.bbox)}
                </div>
              </button>
            );
          })}
        </div>
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <label className="flex items-center gap-2 flex-1 min-w-[240px]">
            <span className="text-[10px] font-mono uppercase tracking-wider text-slate-400 shrink-0">MANUAL BBOX</span>
            <input
              type="text"
              value={manualBbox}
              onChange={(e) => {
                setManualBbox(e.target.value);
                setAoiId('MANUAL');
              }}
              placeholder="minLon,minLat,maxLon,maxLat"
              aria-label="Manual bounding box, comma-separated decimal degrees"
              className="flex-1 min-w-0 px-2.5 py-1.5 rounded-lg bg-slate-950/80 border border-slate-800 text-[11px] font-mono text-slate-200 placeholder:text-slate-500 focus:border-cyan-500/50"
            />
          </label>
          {manualErr ? (
            <span className="text-[10px] font-mono text-rose-300">{manualErr}</span>
          ) : aoiId === 'MANUAL' && activeBbox ? (
            <span className="text-[10px] font-mono text-emerald-300">VALID</span>
          ) : null}
        </div>
        <p className="mt-2 text-[10px] font-mono text-slate-400 leading-relaxed">
          Preset sectors mirror the kernel benchmark AOIs. A locked AOI enables CMR search; manual entries are
          validated (lon ±180 · lat ±90 · min below max).
        </p>
      </section>

      {/* ============ 3 · SEARCH PARAMETERS ============ */}
      <section className="bg-slate-900/80 border border-slate-800 rounded-2xl p-3.5 shadow-xl">
        <div className="flex items-center justify-between mb-2.5 flex-wrap gap-2">
          <h2 className="text-xs font-bold uppercase tracking-wider text-slate-300 flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full bg-cyan-400" />
            Search Parameters
          </h2>
          <span className="text-[10px] font-mono text-cyan-300 bg-cyan-500/10 border border-cyan-500/25 px-2 py-0.5 rounded-lg">
            NISAR L2 · {product}
          </span>
        </div>
        <div className="grid gap-3 sm:grid-cols-[1fr_auto_auto] sm:items-end">
          <div className="grid grid-cols-2 gap-1.5">
            {(['GCOV', 'GUNW'] as ProductType[]).map((t) => {
              const active = t === product;
              return (
                <button
                  key={t}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setProduct(t)}
                  className={`text-left p-2 rounded-xl border transition-all ${
                    active
                      ? 'bg-cyan-500/15 border-cyan-400/70 text-white shadow-inner'
                      : 'bg-slate-950/70 border-slate-800 text-slate-300 hover:border-slate-700 hover:bg-slate-900'
                  }`}
                >
                  <div className="text-[11px] font-semibold leading-tight">{t}</div>
                  <div className={`text-[9px] font-mono mt-0.5 ${active ? 'text-cyan-300' : 'text-slate-400'}`}>
                    {t === 'GCOV' ? 'GEOCODED COVARIANCE' : 'GEOCODED UNWRAPPED IFG'}
                  </div>
                </button>
              );
            })}
          </div>
          <label className="flex sm:flex-col items-center sm:items-start gap-2">
            <span className="text-[10px] font-mono uppercase tracking-wider text-slate-400">PAGE SIZE</span>
            <select
              value={pageSize}
              onChange={(e) => setPageSize(Number(e.target.value))}
              aria-label="Granule page size"
              className="px-2.5 py-1.5 rounded-lg bg-slate-950/80 border border-slate-800 text-[11px] font-mono text-slate-200 focus:border-cyan-500/50"
            >
              {PAGE_SIZES.map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
          </label>
          <button
            type="button"
            onClick={onSearchClick}
            disabled={!activeBbox || granPhase === 'loading'}
            title={activeBbox ? 'Query live ASF CMR for this AOI' : 'Lock an AOI sector first'}
            className="px-4 py-2 rounded-xl text-xs font-bold bg-gradient-to-r from-cyan-500 to-emerald-500 hover:from-cyan-400 hover:to-emerald-400 text-slate-950 shadow-lg shadow-cyan-500/20 transition-all flex items-center justify-center gap-1.5 disabled:opacity-50 disabled:cursor-not-allowed disabled:hover:from-cyan-500 disabled:hover:to-emerald-500"
          >
            <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden="true">
              <circle cx="11" cy="11" r="7" />
              <path d="m21 21-4.3-4.3" strokeLinecap="round" />
            </svg>
            {granPhase === 'loading' ? 'SCANNING…' : 'SEARCH GRANULES'}
          </button>
        </div>
        {!activeBbox && (
          <p className="mt-2 text-[10px] font-mono text-amber-300">SEARCH ARMED ONCE AN AOI IS LOCKED.</p>
        )}
      </section>

      {/* ============ 4 · GRANULE MANIFEST ============ */}
      <section className="bg-slate-900/80 border border-slate-800 rounded-2xl shadow-xl overflow-hidden">
        <div className="px-3.5 py-2 bg-slate-950/90 border-b border-slate-800 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-[11px] font-mono text-slate-300 flex-wrap">
            <span className="w-1.5 h-1.5 rounded-full bg-cyan-400 text-cyan-400 dot-live" />
            GRANULE MANIFEST
            <span className="text-[10px] text-cyan-300 border border-cyan-500/25 bg-cyan-500/10 rounded-lg px-2 py-0.5">
              L2 {product}
            </span>
          </div>
          {granPhase === 'ok' && (
            <span className="text-[10px] font-mono text-slate-400">
              CMR HITS <strong className="text-cyan-300 data-num">{hits !== null ? hits.toLocaleString() : '—'}</strong> · RENDERED{' '}
              <strong className="text-slate-200 data-num">{granules.length}</strong>
            </span>
          )}
        </div>

        {granPhase === 'idle' && (
          <div className="m-3.5 p-4 rounded-xl bg-slate-950/70 border border-slate-800 text-center text-xs text-slate-400 font-mono">
            No query run yet — lock an AOI sector above and execute a live CMR search.
          </div>
        )}

        {granPhase === 'loading' && lastQuery && (
          <BootLines
            label="Scanning ASF CMR"
            lines={[
              `AOI LOCK ${bboxStr(lastQuery.bbox)} .......... OK`,
              `CMR QUERY ${lastQuery.product} · PAGE 1 · SIZE ${lastQuery.pageSize} .......... SENT`,
              'AWAITING CMR RESPONSE ..........',
            ]}
          />
        )}

        {granPhase === 'error' && granReason && (
          <DegradedBanner
            tone="amber"
            msg={`CMR SOURCE UNREACHABLE — REASON: ${granReason}`}
            onRetry={retrySearch}
          />
        )}
        {granPhase === 'error' && granErr && !granReason && (
          <DegradedBanner tone="rose" msg={granErr} onRetry={retrySearch} />
        )}

        {granPhase === 'ok' && granules.length === 0 && (
          <div className="m-3.5 p-4 rounded-xl bg-slate-950/70 border border-slate-800 text-center text-xs text-slate-400 font-mono">
            {hits !== null && hits > 0 && skipped > 0
              ? `ALL ${skipped} PAGE ENTRIES UNPARSEABLE — CMR REPORTED ${hits.toLocaleString()} HIT(S), ZERO PARSED.`
              : `ZERO ${product} GRANULES IN THIS AOI — WIDEN THE BBOX OR SWITCH PRODUCT.`}
          </div>
        )}

        {granPhase === 'ok' && granules.length > 0 && (
          <div className="overflow-auto max-h-[460px]">
            <table className="w-full min-w-[840px] border-collapse text-left">
              <thead>
                <tr>
                  {['GRANULE', 'CYCLE/FRAME', 'SEG', 'POL', 'PASS', 'EPOCH (UTC)', 'COV', 'SIZE (GIB)', 'CRID'].map((h) => (
                    <th
                      key={h}
                      scope="col"
                      className="sticky top-0 z-10 bg-slate-950/95 backdrop-blur-sm px-2.5 py-2 text-[9px] font-mono font-semibold uppercase tracking-wider text-slate-400 whitespace-nowrap shadow-[inset_0_-1px_0_#1e293b]"
                    >
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {granules.map((g, i) => (
                  <tr
                    key={`${g.granuleId}-${i}`}
                    className={`border-b border-slate-800/60 transition-colors hover:bg-slate-900/70 ${
                      i % 2 === 1 ? 'bg-slate-950/40' : ''
                    }`}
                  >
                    <td title={g.granuleId} className="px-2.5 py-1.5 font-mono text-[11px] text-slate-100 whitespace-nowrap">
                      {truncMid(g.granuleId)}
                    </td>
                    <td className="px-2.5 py-1.5 font-mono text-[11px] text-slate-300 whitespace-nowrap data-num">
                      {g.cycle || '—'}/{g.frame || '—'}
                    </td>
                    <td className="px-2.5 py-1.5 font-mono text-[11px] text-slate-300 whitespace-nowrap">{g.segment || '—'}</td>
                    <td className="px-2.5 py-1.5 font-mono text-[11px] text-slate-300 whitespace-nowrap">{g.polMode || '—'}</td>
                    <td className="px-2.5 py-1.5 whitespace-nowrap">
                      <span
                        className={`px-1.5 py-0.5 text-[9px] font-mono rounded-md border ${
                          g.passDir === 'D'
                            ? 'bg-violet-500/15 text-violet-300 border-violet-500/30'
                            : 'bg-sky-500/15 text-sky-300 border-sky-500/30'
                        }`}
                      >
                        {g.passDir || '—'}
                      </span>
                    </td>
                    <td className="px-2.5 py-1.5 font-mono text-[11px] text-slate-200 whitespace-nowrap data-num">
                      {fmtUtc(g.startTime)}
                    </td>
                    <td className="px-2.5 py-1.5 whitespace-nowrap">
                      <span
                        className={`px-1.5 py-0.5 text-[9px] font-mono rounded-md border ${
                          g.coverage === 'P'
                            ? 'bg-amber-500/15 text-amber-300 border-amber-500/30'
                            : 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                        }`}
                      >
                        {g.coverage || '—'}
                      </span>
                    </td>
                    <td className="px-2.5 py-1.5 font-mono text-[11px] text-slate-300 whitespace-nowrap data-num">
                      {fmtSizeGiB(g.sizeBytes)}
                    </td>
                    <td className="px-2.5 py-1.5 whitespace-nowrap">
                      <span className="px-1.5 py-0.5 text-[9px] font-mono rounded-md border bg-cyan-500/10 border-cyan-500/25 text-cyan-300">
                        {g.crid || '—'}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* ============ 5 · REVISIT CHANGE-PAIRS ============ */}
      <section className="bg-slate-900/80 border border-slate-800 rounded-2xl p-3.5 shadow-xl">
        <div className="flex items-center justify-between mb-2.5 flex-wrap gap-2">
          <h2 className="text-xs font-bold uppercase tracking-wider text-slate-300 flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full bg-amber-400" />
            Revisit Change-Pairs
          </h2>
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-[10px] font-mono text-amber-300 bg-amber-500/10 border border-amber-500/25 px-2 py-0.5 rounded-lg">
              RULE {PAIR_MIN_DAYS}–{PAIR_MAX_DAYS} D
            </span>
            {pairs.length > 0 && (
              <span className="text-[10px] font-mono text-cyan-300 bg-cyan-500/10 border border-cyan-500/25 px-2 py-0.5 rounded-lg">
                {(pairTotal ?? pairs.length).toLocaleString()} PERSISTED
              </span>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-end gap-2">
          <label className="flex items-center gap-2 flex-1 min-w-[180px] max-w-[240px]">
            <span className="text-[10px] font-mono uppercase tracking-wider text-slate-400 shrink-0">FRAME (OPT)</span>
            <input
              type="text"
              value={frameFilter}
              onChange={(e) => setFrameFilter(e.target.value)}
              placeholder="e.g. 141"
              aria-label="Optional frame filter for pair build"
              className="flex-1 min-w-0 px-2.5 py-1.5 rounded-lg bg-slate-950/80 border border-slate-800 text-[11px] font-mono text-slate-200 placeholder:text-slate-500 focus:border-cyan-500/50"
            />
          </label>
          <button
            type="button"
            onClick={() => void buildPairs()}
            disabled={building}
            className="flex-1 sm:flex-none px-3.5 py-2 rounded-xl text-xs font-bold bg-gradient-to-r from-cyan-500 to-emerald-500 hover:from-cyan-400 hover:to-emerald-400 text-slate-950 shadow-lg shadow-cyan-500/20 transition-all flex items-center justify-center gap-1.5 disabled:opacity-50 disabled:cursor-not-allowed disabled:hover:from-cyan-500 disabled:hover:to-emerald-500"
          >
            <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden="true">
              <path d="M8 3v4m8-4v4M3 9h18M5 5h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2Z" strokeLinecap="round" strokeLinejoin="round" />
              <path d="m9 15 2 2 4-4" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            {building ? 'BUILDING…' : 'BUILD REVISIT PAIRS (24–36 D)'}
          </button>
        </div>

        <div className="mt-3 space-y-2">
          {pairErr && !building && (
            <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-3 py-2.5 text-[11px] font-mono text-rose-300" role="alert">
              {pairErr}
            </div>
          )}

          {building && (
            <BootLines
              label="Matching revisit pairs"
              lines={[
                `RULE WINDOW ${PAIR_MIN_DAYS}–${PAIR_MAX_DAYS} D .......... LOADED`,
                frameFilter.trim() !== '' ? `FRAME FILTER ${frameFilter.trim()} .......... APPLIED` : 'FRAME FILTER .......... NONE (ALL FRAMES)',
                'MATCHING REVISIT ORBITS ..........',
              ]}
            />
          )}

          {!building && indexPhase === 'loading' && (
            <BootLines
              label="Loading persisted pair index"
              lines={[
                'GET /api/discovery/pairs .......... SENT',
                'AWAITING PERSISTED RECORDS ..........',
              ]}
            />
          )}

          {!building && indexPhase === 'idle' && pairs.length === 0 && pairNote && (
            <div className="p-4 rounded-xl bg-slate-950/70 border border-amber-500/30 text-center text-xs text-amber-300 font-mono">
              {pairNote}
            </div>
          )}

          {!building && indexPhase === 'ok' && pairs.length === 0 && (
            <div className="p-4 rounded-xl bg-slate-950/70 border border-slate-800 text-center text-xs text-slate-400 font-mono">
              No persisted pairs on record — run a build from the live manifest above.
            </div>
          )}

          {pairs.map((p, i) => {
            const sep = typeof p.separationDays === 'number' && Number.isFinite(p.separationDays) ? `${p.separationDays} D` : '—';
            return (
              <article
                key={p.id || `pair-${i}`}
                className="rounded-xl border border-slate-800 bg-slate-950/70 p-2.5 hover:border-slate-700 transition-colors"
              >
                <div className="flex flex-wrap items-center justify-between gap-1.5">
                  <div className="flex items-center gap-2 flex-wrap font-mono text-[10px] text-slate-400">
                    <span className="font-mono text-xs font-bold text-white">F{p.frame || '—'}</span>
                    <span>SEG {p.segment || '—'}</span>
                    <span>· POL {p.polMode || '—'}</span>
                    <span>· PASS {p.passDir || '—'}</span>
                  </div>
                  {p.withinRule === true && (
                    <span className="px-2 py-0.5 text-[9px] font-mono font-semibold uppercase tracking-wider rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                      IN RULE
                    </span>
                  )}
                  {p.withinRule === false && (
                    <span className="px-2 py-0.5 text-[9px] font-mono font-semibold uppercase tracking-wider rounded-full bg-amber-500/15 text-amber-300 border border-amber-500/30">
                      OUT
                    </span>
                  )}
                </div>
                <div className="mt-2 flex items-center gap-2 flex-wrap">
                  <EpochChip label="T0" epoch={fmtUtc(p.a?.startTime)} />
                  <span className="flex items-center gap-1 text-[10px] font-mono text-cyan-300">
                    <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                      <path d="M4 12h16m-6-6 6 6-6 6" strokeLinecap="round" strokeLinejoin="round" />
                    </svg>
                    <span className="data-num">{sep}</span>
                  </span>
                  <EpochChip label="T1" epoch={fmtUtc(p.b?.startTime)} />
                  <div className="flex items-center gap-1.5 ml-auto">
                    <span className="px-2 py-0.5 text-[9px] font-mono font-semibold uppercase tracking-wider rounded-full bg-cyan-500/10 text-cyan-300 border border-cyan-500/30 whitespace-nowrap">
                      REAL · {p.a?.crid || '—'} · {p.a?.source || 'ASF'}
                    </span>
                    <button
                      type="button"
                      onClick={() => void copyPairUrls(p)}
                      title="Copy T0 + T1 granule data URLs"
                      aria-label="Copy pair data URLs"
                      className="p-1.5 rounded-lg bg-slate-950/70 border border-slate-800 text-slate-400 hover:text-cyan-300 hover:border-cyan-500/40 transition-colors"
                    >
                      <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                        <rect x="9" y="9" width="13" height="13" rx="2" />
                        <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" strokeLinecap="round" strokeLinejoin="round" />
                      </svg>
                    </button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      </section>

      <RealPairValidation />
    </div>
  );
}
