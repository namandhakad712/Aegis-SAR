/* AEGIS EVIDENCE ARCHIVE — shared utilities (no data invention, ever) */

export const M = (typeof window !== 'undefined' && window.AEGIS_MANIFEST) ? window.AEGIS_MANIFEST : null;

export const REDUCED = (typeof window !== 'undefined')
  && window.matchMedia
  && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

export const FINE_POINTER = (typeof window !== 'undefined')
  && window.matchMedia
  && window.matchMedia('(pointer: fine)').matches;

const INT_FMT = new Intl.NumberFormat('en-US');

/** Integer with thousands separators. Falls back to em dash. */
export function fmtInt(v){
  if (v === null || v === undefined || v === '' || Number.isNaN(Number(v))) return '\u2014';
  const n = Number(v);
  if (!Number.isFinite(n)) return '\u2014';
  return INT_FMT.format(n);
}

/** Raw numeric value as text (keeps the manifest's own precision). */
export function fmtVal(v){
  if (v === null || v === undefined || v === '') return '\u2014';
  if (typeof v === 'number' && !Number.isFinite(v)) return '\u2014';
  return String(v).replaceAll('-', '\u2212');
}

/** Any value -> display text. Objects/booleans are stringified honestly. */
export function fmtAny(v){
  if (v === null || v === undefined || v === '') return '\u2014';
  if (typeof v === 'boolean') return v ? 'TRUE' : 'FALSE';
  return fmtVal(v);
}

/** "2026-10-21T23:10:54.000000000" -> "2026-10-21 23:10:54 UTC" (no value change). */
export function fmtUtc(v){
  if (!v) return '\u2014';
  const s = String(v);
  const m = s.match(/^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2}:\d{2})/);
  if (!m) return s;
  return m[1] + ' ' + m[2] + ' UTC';
}

export function fmtDate(v){
  if (!v) return '\u2014';
  const m = String(v).match(/^(\d{4}-\d{2}-\d{2})/);
  return m ? m[1] : String(v);
}

export function minus(v){ return String(v).replace(/-/g, '\u2212'); }

/** Deep safe getter: pathGet(obj, 'regime.broadPatchCount'). */
export function pathGet(obj, path){
  return String(path).split('.').reduce((o, k) => (o == null ? undefined : o[k]), obj);
}

/** Sum a numeric field across cases. Returns null when nothing is numeric. */
export function sumField(items, path){
  let has = false, sum = 0;
  for (const it of items || []){
    const v = Number(pathGet(it, path));
    if (Number.isFinite(v)){ has = true; sum += v; }
  }
  return has ? sum : null;
}

export function esc(s){
  return String(s ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

export function clamp(v, a, b){ return Math.max(a, Math.min(b, v)); }

export function el(sel, root){ return (root || document).querySelector(sel); }
export function els(sel, root){ return Array.from((root || document).querySelectorAll(sel)); }

/** Copy text with non-secure-context fallback. Resolves true/false. */
export async function copyText(text){
  try{
    if (navigator.clipboard && window.isSecureContext){
      await navigator.clipboard.writeText(text);
      return true;
    }
  }catch(_){ /* fall through to legacy path */ }
  try{
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.left = '-9999px';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return ok;
  }catch(_){
    return false;
  }
}
