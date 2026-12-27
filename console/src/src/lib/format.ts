const AREA_FMT = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 });

/** Area in m2 with thousands grouping, e.g. "6,400 m²". */
export function formatArea(m2: number): string {
  return `${AREA_FMT.format(m2)} m\u00B2`;
}

/** Deterministic UTC rendering: "2026-12-07T05:58:03Z" -> "2026-12-07 05:58Z". */
export function formatUtc(iso: string): string {
  if (!iso) return '\u2014';
  return iso.includes('T') ? `${iso.slice(0, 10)} ${iso.slice(11, 16)}Z` : iso;
}

/** Date-only slice: "2026-12-07T05:58:03Z" -> "2026-12-07". */
export function formatUtcDate(iso: string): string {
  return iso ? iso.slice(0, 10) : '\u2014';
}

/**
 * Raw [lon, lat] pair rendered as "lat, lon" using the exact numeric strings
 * from the manifest (no rounding anywhere) so DOM output stays byte-identical
 * to the feed for receipt parity checks.
 */
export function coordText(dd: readonly [number, number]): string {
  return `${dd[1]}, ${dd[0]}`;
}
