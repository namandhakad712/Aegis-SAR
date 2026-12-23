/**
 * Revisit-pair builder for real NISAR acquisitions — pure, no I/O.
 *
 * Ingestion rule (dual-period FOPEN tip-and-cue): candidate pairs are formed
 * within one acquisition geometry — same (frame, segment, passDir, polMode) —
 * from the same processing CRID only (cross-CRID comparisons would mix
 * different product baselines and are skipped, not flagged).
 *
 * "Consecutive epoch pairs": within each group, granules are sorted by start
 * time and each epoch pairs with the FIRST subsequent epoch that reaches the
 * minimum separation. This skips the interleaved 12-day NISAR sub-rule
 * repeats (e.g. frame-141 segment-004 epochs 033→034→035→036 at 12-day
 * spacing yield the 24-day pairs 033→035 and 034→036, never 033→034) and
 * stops at the first overshoot, since gaps grow monotonically with j.
 *
 * Separation is compared at milliday (3-decimal) resolution: real repeat
 * acquisitions differ by a few seconds of start-time jitter (the verified
 * 033→036 epochs are 36 d + 2 s apart), which must not push a 36-day pair
 * outside the inclusive [minDays, maxDays] window.
 */

const MS_PER_DAY = 86_400_000;
/** Round separations to 1/1000 day (~86 s) before window comparisons. */
const DAY_RESOLUTION = 1_000;

export interface PersistedGranule {
  id: string;
  granuleId: string;
  cycle: string;
  frame: string;
  segment: string;
  passDir: string;
  polMode: string;
  crid: string;
  startTime: Date;
}

export interface BuildPairOptions {
  /** Minimum separation in days (inclusive). Default 24. */
  minDays?: number;
  /** Maximum separation in days (inclusive). Default 36. */
  maxDays?: number;
}

export interface RevisitPair {
  aId: string;
  bId: string;
  aGranuleId: string;
  bGranuleId: string;
  frame: string;
  segment: string;
  passDir: string;
  polMode: string;
  separationDays: number;
  withinRule: boolean;
}

function separationDaysBetween(a: Date, b: Date): number {
  return Math.round(((b.getTime() - a.getTime()) / MS_PER_DAY) * DAY_RESOLUTION) / DAY_RESOLUTION;
}

/**
 * Build in-window revisit pairs from persisted granules.
 *
 * Options are validated (minDays > 0, maxDays >= minDays) — invalid windows
 * throw rather than silently degrading the ingestion rule.
 */
export function buildRevisitPairs(
  granules: PersistedGranule[],
  options: BuildPairOptions = {}
): RevisitPair[] {
  const minDays = options.minDays ?? 24;
  const maxDays = options.maxDays ?? 36;
  if (!Number.isFinite(minDays) || !Number.isFinite(maxDays) || minDays <= 0 || maxDays < minDays) {
    throw new TypeError(
      `Invalid pairing window: minDays (${minDays}) must be > 0 and maxDays (${maxDays}) >= minDays.`
    );
  }

  // Partition key includes CRID: same-geometry, same-CRID acquisitions only.
  const groups = new Map<string, PersistedGranule[]>();
  for (const granule of granules) {
    if (!(granule.startTime instanceof Date) || Number.isNaN(granule.startTime.getTime())) {
      continue;
    }
    const key = [granule.frame, granule.segment, granule.passDir, granule.polMode, granule.crid].join(
      '|'
    );
    const bucket = groups.get(key);
    if (bucket) bucket.push(granule);
    else groups.set(key, [granule]);
  }

  const pairs: RevisitPair[] = [];
  // Deterministic output order independent of input ordering.
  const keys = [...groups.keys()].sort();
  for (const key of keys) {
    const bucket = groups.get(key) as PersistedGranule[];
    const sorted = [...bucket].sort((a, b) => a.startTime.getTime() - b.startTime.getTime());
    for (let i = 0; i < sorted.length; i++) {
      const a = sorted[i];
      // First subsequent epoch that reaches the minimum separation; once the
      // gap overshoots maxDays no later epoch can qualify (monotonic gaps).
      for (let j = i + 1; j < sorted.length; j++) {
        const b = sorted[j];
        const separation = separationDaysBetween(a.startTime, b.startTime);
        if (separation < minDays) continue;
        if (separation <= maxDays) {
          pairs.push({
            aId: a.id,
            bId: b.id,
            aGranuleId: a.granuleId,
            bGranuleId: b.granuleId,
            frame: a.frame,
            segment: a.segment,
            passDir: a.passDir,
            polMode: a.polMode,
            separationDays: separation,
            withinRule: separation >= minDays && separation <= maxDays,
          });
        }
        break;
      }
    }
  }
  return pairs;
}
