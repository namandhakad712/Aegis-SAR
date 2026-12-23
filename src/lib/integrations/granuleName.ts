/**
 * NISAR L2 product filename parser — pure, no I/O, unit-testable.
 *
 * Field layout (underscore-separated), verified against live ASF CMR titles:
 *
 *   GCOV (18 tokens):
 *     NISAR_L2_PR_GCOV_033_141_A_004_4005_DHDH_A_20261021T230737_20261021T230815_P05036_N_F_J_001
 *     [0]=NISAR [1]=L2 [2]=PR [3]=productType [4]=cycle [5]=frame [6]=passDir
 *     [7]=segment [8]=freqpol [9]=polMode [10]=entry [11]=start [12]=end
 *     [13]=CRID [14]=flag [15]=coverage [16]=flag [17]=version
 *
 *   GUNW (20 tokens) carries two timestamp pairs (reference + secondary
 *   interferometric acquisitions) before the CRID:
 *     NISAR_L2_PR_GUNW_025_034_D_073_035_2000_SH_20260710T133917_20260710T133941_20261107T133916_20261107T133940_P05036_N_P_J_001
 *     [11][12]=reference start/end  [13][14]=secondary start/end
 *     [15]=CRID [16]=flag [17]=coverage [18]=flag [19]=version
 *
 *   The two flag slots are opaque (observed "N"/"J" on GCOV, "N|P"/"J" on
 *   live GUNW); only coverage (F full | P partial) has fixed semantics.
 *
 * For GUNW, `startUtc`/`endUtc` mirror the CMR semantics (time_start =
 * reference start, time_end = secondary end).
 *
 * Returns null on any structural violation — callers must treat unparseable
 * titles as skip-and-count, never guess.
 */

export type NisarProductType = 'GCOV' | 'GUNW';
export type PassDirection = 'A' | 'D';
export type FrameCoverage = 'F' | 'P';

export interface GranuleName {
  productType: NisarProductType;
  cycle: string;
  frame: string;
  passDir: PassDirection;
  segment: string;
  freqpol: string;
  polMode: string;
  startUtc: string;
  endUtc: string;
  crid: string;
  coverage: FrameCoverage;
  version: string;
  /** GUNW only: reference acquisition pair. */
  refStartUtc?: string;
  refEndUtc?: string;
  /** GUNW only: secondary acquisition pair. */
  secStartUtc?: string;
  secEndUtc?: string;
}

const GCOV_TOKENS = 18;
const GUNW_TOKENS = 20;
const TIMESTAMP_RE = /^\d{8}T\d{6}$/;

/**
 * Parse a `yyyymmddThhmmss` NISAR filename timestamp into a strict UTC ISO
 * string. Returns null for malformed or impossible dates (Date.UTC would
 * silently roll over e.g. month 13, so components are round-trip checked).
 */
function parseFilenameTimestamp(token: string): string | null {
  if (!TIMESTAMP_RE.test(token)) return null;
  const year = Number(token.slice(0, 4));
  const month = Number(token.slice(4, 6));
  const day = Number(token.slice(6, 8));
  const hour = Number(token.slice(9, 11));
  const minute = Number(token.slice(11, 13));
  const second = Number(token.slice(13, 15));
  const date = new Date(
    Date.UTC(year, month - 1, day, hour, minute, second)
  );
  if (
    Number.isNaN(date.getTime()) ||
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day ||
    // Round-trip the clock fields too: Date.UTC silently rolls over e.g.
    // minute 61, and a filename stamp carrying one is malformed.
    date.getUTCHours() !== hour ||
    date.getUTCMinutes() !== minute ||
    date.getUTCSeconds() !== second
  ) {
    return null;
  }
  return date.toISOString();
}

/**
 * Parse a NISAR L2 product title into its structured fields, or null when
 * the title is not a well-formed GCOV/GUNW product name.
 */
export function parseGranuleName(title: string): GranuleName | null {
  const parts = title.split('_');
  const [prefix, level, proc, productType] = parts;
  if (prefix !== 'NISAR' || level !== 'L2' || proc !== 'PR') return null;

  const isGcov = productType === 'GCOV';
  const isGunw = productType === 'GUNW';
  if (!isGcov && !isGunw) return null;

  const expectedTokens = isGcov ? GCOV_TOKENS : GUNW_TOKENS;
  if (parts.length !== expectedTokens) return null;

  // Common tail layout differs by one offset for GUNW (extra timestamp pair).
  const tail = isGcov ? 0 : 2;
  const [, , , , cycle, frame, passDir, segment, freqpol, polMode] = parts;
  const entry = parts[10];
  const startRaw = parts[11];
  const endRaw = parts[11 + 1 + tail];
  const crid = parts[13 + tail];
  // Flag tokens after the CRID are opaque: real GCOV titles show N/J there,
  // but live GUNW titles vary the first flag (N|P) — only the coverage slot
  // carries fixed semantics (F full | P partial).
  const flagToken = parts[14 + tail];
  const coverage = parts[15 + tail];
  const jointFlag = parts[16 + tail];
  const version = parts[17 + tail];

  if (passDir !== 'A' && passDir !== 'D') return null;
  if (coverage !== 'F' && coverage !== 'P') return null;
  // Numeric slots: cycle is a fixed 3-digit count, frame is 3-4 digits
  // (verified live CMR titles carry 3-digit frames, e.g. 141), segment is
  // numeric-only. A non-numeric token means the title is not a real product.
  if (!/^\d{3}$/.test(cycle)) return null;
  if (!/^\d{3,4}$/.test(frame)) return null;
  if (!/^\d+$/.test(segment)) return null;
  if (!entry || !flagToken || !jointFlag || !crid || !version) return null;

  const startUtc = parseFilenameTimestamp(startRaw);
  const endUtc = parseFilenameTimestamp(endRaw);
  if (!startUtc || !endUtc) return null;

  const name: GranuleName = {
    productType,
    cycle,
    frame,
    passDir,
    segment,
    freqpol,
    polMode,
    startUtc,
    endUtc,
    crid,
    coverage,
    version,
  };

  if (isGunw) {
    const refStartUtc = parseFilenameTimestamp(parts[11]);
    const refEndUtc = parseFilenameTimestamp(parts[12]);
    const secStartUtc = parseFilenameTimestamp(parts[13]);
    const secEndUtc = parseFilenameTimestamp(parts[14]);
    if (!refStartUtc || !refEndUtc || !secStartUtc || !secEndUtc) return null;
    name.refStartUtc = refStartUtc;
    name.refEndUtc = refEndUtc;
    name.secStartUtc = secStartUtc;
    name.secEndUtc = secEndUtc;
    // CMR semantics: time_start = reference start, time_end = secondary end.
    name.startUtc = refStartUtc;
    name.endUtc = secEndUtc;
  }

  return name;
}
