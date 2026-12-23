/* AEGIS EVIDENCE ARCHIVE — MAIN APPLICATION
   Renders every section from window.AEGIS_MANIFEST. No invented data:
   missing fields render as em dash. GSAP for motion, three.js for terrain.
*/

import { M, REDUCED, FINE_POINTER, fmtInt, fmtVal, esc, sumField, pathGet, clamp } from './util.js';
import { initHero } from './hero.js';
import { initDossier, openDossier } from './dossier.js';

/* ------------------------------------------------------------------ */
/* boot                                                                */
/* ------------------------------------------------------------------ */

if (!window.gsap || REDUCED){
  document.documentElement.classList.remove('js');
}
if (window.gsap && window.ScrollTrigger && !REDUCED){
  gsap.registerPlugin(ScrollTrigger);
}

let terrainAPI = null;

function fail(msg){
  const el = document.getElementById('hero-status');
  if (el) el.textContent = msg;
  document.documentElement.classList.remove('js');
}

async function main(){
  if (!M){
    fail('DATA SOURCE UNAVAILABLE \u2014 manifest.js DID NOT DEFINE window.AEGIS_MANIFEST. NOTHING WILL BE FAKED.');
    return;
  }

  renderHero();
  renderOperations();
  initTerrainWhenVisible();   // deferred: three.js loads when #stage nears viewport
  renderEvidence();
  renderMethod();
  renderProvenance();
  initDossier({ toast: showToast, getTerrain: () => terrainAPI });
  initCursor();
  initProgress();
  if (window.gsap && window.ScrollTrigger && !REDUCED){
    initMotion();
  } else {
    finishStatic();
  }
}

/* ------------------------------------------------------------------ */
/* HERO                                                                */
/* ------------------------------------------------------------------ */

function renderHero(){
  const cases = M.cases || [];
  const c0 = cases[0] || {};

  const eyebrow = document.getElementById('hero-eyebrow-text');
  if (eyebrow) eyebrow.textContent = (M.mission && M.mission.platform ? M.mission.platform : 'AEGIS-SAR')
    + ' // DUAL-BAND L+S FOPEN';

  const sub = document.getElementById('hero-subtitle');
  if (sub) sub.textContent = (M.mission && M.mission.subtitle) ? M.mission.subtitle : '\u2014';

  const st = document.getElementById('hero-status');
  if (st){
    const mi = M.mission || {};
    const item = (k, v) => k + ' <b>' + esc(v !== undefined && v !== null ? v : '\u2014') + '</b>';
    const parts = [
      item('SENSOR', mi.sensor),
      item('COLLECTION', mi.collection),
      item('CRID', mi.crid),
      item('RECORD GENERATED', M.generatedUtc),
    ];
    st.innerHTML = parts.join('<span class="sep">//</span>');
  }

  const side = document.getElementById('hero-side');
  if (side){
    const g = c0.grid || {};
    const p = c0.physics || {};
    const bits = [];
    if (g.epsg !== undefined) bits.push('EPSG ' + fmtVal(g.epsg));
    if (g.pixelM !== undefined) bits.push(fmtVal(g.pixelM) + ' M PIXEL GRID');
    if (p.zFlag !== undefined) bits.push('MAD Z > ' + fmtVal(p.zFlag));
    if (Array.isArray(p.annulus_m) && p.annulus_m.length === 2){
      bits.push('ANNULUS ' + fmtInt(p.annulus_m[0]) + '\u2013' + fmtInt(p.annulus_m[1]) + ' M');
    }
    side.textContent = bits.join(' \u00B7 ');
  }

  initHero(document.getElementById('hero-gl'), REDUCED);

  /* bottom-right telemetry — same real aggregates as the operations strip */
  const tele = document.getElementById('hero-tele');
  if (tele){
    const cs = (M.cases || []);
    const f = sumField(cs, 'flaggedCount');
    const r = sumField(cs, 'regime.broadPatchCount');
    const s = sumField(cs, 'regime.lowSnrFlagCount');
    tele.innerHTML =
      'FLAGGED <b>' + (f !== null ? fmtInt(f) : '\u2014') + '</b><br>' +
      'REGIME <span class="t-amber">' + (r !== null ? fmtInt(r) : '\u2014') + '</span><br>' +
      'LOW-SNR <span class="t-red">' + (s !== null ? fmtInt(s) : '\u2014') + '</span><br>' +
      'CASE FILES <b>' + fmtInt(cs.length) + '</b>';
  }
}

/* ------------------------------------------------------------------ */
/* OPERATIONS                                                          */
/* ------------------------------------------------------------------ */

function renderOperations(){
  const cases = (M.cases || []).filter(c => c && (c.flaggedClusters || c.flaggedCount !== undefined));
  const grid = document.getElementById('operations-sub');
  if (grid){
    grid.textContent = 'SOURCE: ' + ((M.mission && M.mission.collection) || '\u2014')
      + ' \u00B7 CRID ' + ((M.mission && M.mission.crid) || '\u2014')
      + ' \u00B7 COUNTS AGGREGATED FROM ' + cases.length + ' CASE FILE'
      + (cases.length === 1 ? '' : 'S') + ' ON RECORD';
  }

  const candidates = sumField(cases, 'flaggedCount');
  const area = sumField(cases, 'flaggedAreaTotalM2');
  const pixels = sumField(cases, 'validPixels');
  const looks = (cases.length === 1) ? cases[0].meanNumberOfLooks : undefined;
  const regimePatches = sumField(cases, 'regime.broadPatchCount');
  const lowSnr = sumField(cases, 'regime.lowSnrFlagCount');

  els('.stat-block').forEach((b, i) => { b.dataset.index = '0' + (i + 1); });

  countTo('stat-candidates', candidates, fmtInt);
  countTo('stat-area', area, fmtInt);
  countTo('stat-pixels', pixels, fmtInt);
  countTo('stat-looks', looks, (v) => Number(v).toFixed(2));

  const nc = document.getElementById('note-candidates');
  if (nc){
    nc.textContent = cases.length === 1
      ? 'discrete candidates \u00B7 single case file on record'
      : 'summed discrete candidates across ' + cases.length + ' case files';
  }

  countTo('triple-candidates', candidates, fmtInt);
  countTo('triple-regime', regimePatches, fmtInt);
  countTo('triple-lowsnr', lowSnr, fmtInt);

  const snr = cases.length === 1 ? pathGet(cases[0], 'regime.snrFloorDb') : undefined;
  const nl = document.getElementById('note-lowsnr');
  if (nl){
    nl.textContent = 'edge flags below SNR floor'
      + (snr !== undefined && snr !== null ? ' ' + fmtVal(snr) + ' dB' : '')
      + ' \u00B7 excluded from candidates';
  }

  const foot = document.getElementById('triple-foot');
  if (foot){
    foot.textContent = 'ONE DIFFERENCE FIELD, THREE MUTUALLY EXCLUSIVE POPULATIONS. '
      + 'A = TIP-AND-CUE TARGETS. B AND C ARE EXCLUDED BY DESIGN \u2014 REPORTED, NEVER MERGED, NEVER DROPPED SILENTLY.';
  }

  /* supporting chips (single case = its values; multi case = honest sums) */
  const chips = document.getElementById('ops-chips');
  if (chips){
    const one = cases.length === 1;
    const r0 = one ? (cases[0].regime || {}) : {};
    const chip = (k, v) => (v === undefined || v === null) ? '' :
      '<li><span>' + k + '</span><b>' + v + '</b></li>';
    const patchArea = sumField(cases, 'regime.broadPatchAreaTotal_m2');
    const lowArea = sumField(cases, 'regime.lowSnrFlagArea_m2');
    chips.innerHTML = [
      chip('DISCRETE MAX AREA', one && r0.discreteMax_m2 !== undefined ? fmtInt(r0.discreteMax_m2) + ' m\u00B2' : undefined),
      chip('SNR FLOOR', one && r0.snrFloorDb !== undefined ? fmtVal(r0.snrFloorDb) + ' dB' : undefined),
      chip('REGIME PATCH AREA', patchArea !== null ? fmtInt(patchArea) + ' m\u00B2' : undefined),
      chip('LOW-SNR AREA', lowArea !== null ? fmtInt(lowArea) + ' m\u00B2' : undefined),
      chip('FIELD MEDIAN dCPR', one && r0.median_dCPR_dB !== undefined ? fmtVal(r0.median_dCPR_dB) + ' dB' : undefined),
      chip('FIELD MEDIAN dHH', one && r0.median_dHH_dB !== undefined ? fmtVal(r0.median_dHH_dB) + ' dB' : undefined),
    ].join('');
  }

  const rn = document.getElementById('regime-note');
  if (rn){
    const interp = cases.length === 1 ? pathGet(cases[0], 'regime.interpretation') : undefined;
    rn.textContent = interp || 'regime interpretation will render here per case when published by the pipeline.';
  }
}

function countTo(id, target, format){
  const el = document.getElementById(id);
  if (!el) return;
  if (target === null || target === undefined || Number.isNaN(Number(target))){
    el.textContent = '\u2014';
    return;
  }
  const t = Number(target);
  if (REDUCED || !window.gsap){
    el.textContent = format(t);
    return;
  }
  const obj = { v: 0 };
  gsap.to(obj, {
    v: t,
    duration: 1.9,
    ease: 'power3.out',
    scrollTrigger: { trigger: el, start: 'top 92%', once: true },
    onUpdate(){ el.textContent = format(obj.v); },
  });
}

async function initTerrainWhenVisible(){
  /* three.js is 79% of initial payload — load it only when the terrain
     section nears the viewport (IntersectionObserver, reduced-motion safe). */
  const stage = document.getElementById('stage');
  if (!stage){
    await renderTerrain();
    return;
  }
  if (!('IntersectionObserver' in window)){
    await renderTerrain();
    return;
  }
  await new Promise(resolve => {
    const io = new IntersectionObserver(entries => {
      if (entries.some(e => e.isIntersecting)){
        io.disconnect();
        resolve(renderTerrain());
      }
    }, { rootMargin: '600px 0px' });
    io.observe(stage);
  });
}

/* ------------------------------------------------------------------ */
/* TERRAIN                                                             */
/* ------------------------------------------------------------------ */

async function renderTerrain(){
  const stage = document.getElementById('stage');
  const canvas = document.getElementById('terrain-gl');
  if (!stage || !canvas) return;

  const clustersTotal = (M.cases || []).reduce(
    (a, c) => a + ((c && Array.isArray(c.flaggedClusters)) ? c.flaggedClusters.length : 0), 0);

  let bounds = null;
  try{
    const mod = await import('./terrain.js');
    terrainAPI = mod.initTerrain(stage, canvas, M.cases || [], REDUCED);
    if (terrainAPI) bounds = terrainAPI.bounds;
  }catch(err){
    console.warn('AEGIS: terrain module unavailable (three.js CDN unreachable?)', err);
  }
  if (!terrainAPI){
    stage.classList.add('no-gl');
    const fb = document.getElementById('stage-fallback');
    if (fb) fb.hidden = false;
  }

  /* HUD text — real bounds computed from the actual cluster coordinates */
  const cases = M.cases || [];
  let mnLat = Infinity, mxLat = -Infinity, mnLon = Infinity, mxLon = -Infinity;
  let mnZ = Infinity, mxZ = -Infinity;
  for (const c of cases){
    for (const k of (c && c.flaggedClusters) || []){
      mnLat = Math.min(mnLat, k.lat); mxLat = Math.max(mxLat, k.lat);
      mnLon = Math.min(mnLon, k.lon); mxLon = Math.max(mxLon, k.lon);
      mnZ = Math.min(mnZ, k.mean_Zstruct_std); mxZ = Math.max(mxZ, k.mean_Zstruct_std);
    }
  }
  const hasBounds = Number.isFinite(mnLat);

  const sub = document.getElementById('terrain-sub');
  if (sub){
    sub.textContent = clustersTotal + ' REAL CLUSTERS PLOTTED AT MEASURED LAT/LON \u00B7 '
      + 'LOCAL FLAT PROJECTION AROUND CASE CENTROID \u00B7 COLUMN HEIGHT SCALES WITH mean_Zstruct_std (3 \u2192 max)';
  }
  const tl = document.getElementById('hud-tl');
  if (tl){
    tl.textContent = cases.map(c => c.id).join(' \u00B7 ') || '\u2014';
  }
  const tr = document.getElementById('hud-tr');
  if (tr && hasBounds){
    tr.textContent = 'N ' + mxLat.toFixed(5) + ' \u00B7 S ' + mnLat.toFixed(5)
      + ' / E ' + mxLon.toFixed(5) + ' \u00B7 W ' + mnLon.toFixed(5);
  }
  const bl = document.getElementById('hud-bl');
  if (bl){
    const g = (cases[0] && cases[0].grid) || {};
    bl.textContent = clustersTotal + ' CLUSTERS'
      + (g.epsg !== undefined ? ' \u00B7 EPSG:' + g.epsg : '');
  }
  const zr = document.getElementById('legend-zrange');
  if (zr && Number.isFinite(mnZ)){
    zr.textContent = '(' + fmtVal(mnZ) + ' \u2192 ' + fmtVal(mxZ) + ')';
  }
}

/* ------------------------------------------------------------------ */
/* EVIDENCE CARDS                                                      */
/* ------------------------------------------------------------------ */

function caseCard(c, idx){
  const rows = [];
  const isRelock = c.caseType === 'DUAL_PERIOD_PERSISTENCE_RELOCK';
  if (isRelock){
    const pa = c.pairA || {}, pb = c.pairB || {};
    rows.push(['PAIR A', (pa.t0 && pa.t0.utc ? String(pa.t0.utc).slice(0, 10) : '\u2014')
      + ' \u2192 ' + (pa.t1 && pa.t1.utc ? String(pa.t1.utc).slice(0, 10) : '\u2014')]);
    rows.push(['PAIR B', (pb.t0 && pb.t0.utc ? String(pb.t0.utc).slice(0, 10) : '\u2014')
      + ' \u2192 ' + (pb.t1 && pb.t1.utc ? String(pb.t1.utc).slice(0, 10) : '\u2014')]);
  } else {
    rows.push(['EPOCH T0', c.t0 && c.t0.utc ? String(c.t0.utc).slice(0, 10) : '\u2014']);
    rows.push(['EPOCH T1', c.t1 && c.t1.utc ? String(c.t1.utc).slice(0, 10) : '\u2014']);
    rows.push(['REVISIT', (c.revisitDays !== undefined && c.revisitDays !== null
      ? fmtVal(c.revisitDays) + ' D' : '\u2014')]);
    rows.push(['FLAGGED AREA', (c.flaggedAreaTotalM2 !== undefined && c.flaggedAreaTotalM2 !== null
      ? fmtInt(c.flaggedAreaTotalM2) + ' m\u00B2' : '\u2014')]);
  }
  rows.push(['CRID', c.crid || '\u2014']);

  const num = String(idx + 1).padStart(2, '0');
  const headline = isRelock
    ? ['CONFIRMED', (c.confirmedCount !== undefined && c.confirmedCount !== null
        ? fmtInt(c.confirmedCount) : '\u2014')]
    : ['CANDIDATES', (c.flaggedCount !== undefined && c.flaggedCount !== null
        ? fmtInt(c.flaggedCount) : '\u2014')];

  return '<article class="case-card" role="button" tabindex="0" data-reveal '
    + 'data-case="' + esc(c.id) + '" '
    + 'aria-label="Open case file ' + esc(c.id) + ' dossier">'
    + '<div class="card-top">'
      + '<span class="card-stamp mono">CASE FILE</span>'
      + '<span class="card-chip mono' + (isRelock ? ' is-relock' : '') + '">' + esc(c.caseType || '\u2014') + '</span>'
    + '</div>'
    + '<h3 class="card-region">' + esc(c.region || c.id) + '</h3>'
    + '<div class="card-rows">'
      + rows.map(([k, v]) =>
        '<p class="card-row"><span class="k mono">' + esc(k) + '</span><span class="v mono">' + esc(v) + '</span></p>'
      ).join('')
    + '</div>'
    + '<p class="card-row" style="border-top:1px dashed var(--line)">'
      + '<span class="k mono">' + headline[0] + '</span>'
      + '<span class="v is-acc mono">' + esc(headline[1]) + '</span>'
    + '</p>'
    + '<div class="card-foot mono">'
      + '<span class="card-open">OPEN DOSSIER \u2192</span>'
      + '<span class="card-no">FILE ' + num + '</span>'
    + '</div>'
  + '</article>';
}

function dormantSlot(){
  const g3 = ((M.gates || []).find(g => g.id === 'G3') || {}).detail || '';
  return '<div class="slot-dormant" data-reveal aria-label="Dormant case slot awaiting the next independent pair">'
    + '<div style="display:flex;justify-content:space-between;gap:12px;flex-wrap:wrap">'
      + '<p class="slot-tag mono">SLOT 02 // DUAL_PERIOD_PERSISTENCE_RELOCK</p>'
      + '<p class="slot-status mono">AWAITING 3RD EPOCH</p>'
    + '</div>'
    + '<p class="slot-body">' + esc(g3 ? 'G3 // ' + g3 + '.' : '')
    + ' This slot stays empty until the next independent pair lands. '
    + esc(M.honesty || '') + '</p>'
    + '<p class="slot-foot mono">SCHEMA SUPPORTED \u00B7 NO INSTANCE ON RECORD \u00B7 NOT PROMOTED</p>'
  + '</div>';
}

function renderEvidence(){
  const gridEl = document.getElementById('cards-grid');
  if (!gridEl) return;
  const cases = M.cases || [];
  const hasRelock = cases.some(c => c.caseType === 'DUAL_PERIOD_PERSISTENCE_RELOCK');
  let html = cases.map((c, i) => caseCard(c, i)).join('');
  if (!hasRelock) html += dormantSlot();
  gridEl.innerHTML = html;

  const sub = document.getElementById('evidence-sub');
  if (sub){
    sub.textContent = cases.length + ' CASE FILE' + (cases.length === 1 ? '' : 'S') + ' ON RECORD'
      + ' \u00B7 CLICK A CARD TO OPEN THE FULL DOSSIER'
      + ' \u00B7 DUAL-PERIOD RELOCK SLOT ' + (hasRelock ? 'OCCUPIED' : 'AWAITS THE NEXT INDEPENDENT PAIR');
  }

  gridEl.querySelectorAll('.case-card').forEach((card) => {
    const c = cases.find(x => x.id === card.getAttribute('data-case'));
    if (!c) return;
    card.addEventListener('click', () => openDossier(c));
    card.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' '){
        e.preventDefault();
        openDossier(c);
      }
    });
  });
}

/* ------------------------------------------------------------------ */
/* METHOD                                                              */
/* ------------------------------------------------------------------ */

function renderMethod(){
  const chain = document.getElementById('physics-chain');
  if (chain){
    const steps = [
      'GAMMA0 dB',
      '2\u20134 KM ANNULUS DETREND',
      'MAD Z-SCORING',
      'DIFFERENCE-FIELD RE-STANDARDIZATION',
      'Z>3 CLUSTERS',
      'SNR / REGIME / LOW-SNR SEPARATION',
    ];
    chain.innerHTML = steps.map(s => '<li>' + s + '</li>').join('');
  }

  const note = document.getElementById('chain-note');
  if (note){
    const c0 = (M.cases || [])[0] || {};
    const p = c0.physics || {};
    const bits = [];
    if (p.zStruct) bits.push('ZSTRUCT // ' + p.zStruct + '.');
    if (p.diffFieldMedianZ !== undefined) bits.push('DIFF-FIELD MEDIAN Z ' + fmtVal(p.diffFieldMedianZ)
      + (p.diffFieldMadZ !== undefined ? ' \u00B7 MAD Z ' + fmtVal(p.diffFieldMadZ) : '') + '.');
    note.textContent = bits.join(' ') || '\u2014';
  }

  const rulesOl = document.getElementById('spine-rules');
  if (rulesOl){
    rulesOl.innerHTML = (M.rules || []).map(r =>
      '<li class="spine-item" data-reveal>'
      + '<div class="spine-head"><span class="spine-id">' + esc(r.id) + '</span>'
      + '<span class="spine-name">' + esc(r.name) + '</span></div>'
      + '<p class="spine-detail">' + esc(r.detail || '\u2014') + '</p>'
      + '</li>').join('');
  }

  const gatesOl = document.getElementById('spine-gates');
  if (gatesOl){
    gatesOl.innerHTML = (M.gates || []).map(g => {
      const pending = /pending/i.test(g.detail || '');
      return '<li class="spine-item' + (pending ? ' is-pending' : '') + '" data-reveal>'
        + '<div class="spine-head"><span class="spine-id">' + esc(g.id) + '</span>'
        + '<span class="spine-name">' + esc(g.name) + '</span>'
        + (pending ? '<span class="spine-status mono">PENDING LIVE-SOURCE INTEGRATION</span>' : '')
        + '</div>'
        + '<p class="spine-detail">' + esc(g.detail || '\u2014') + '</p>'
        + '</li>';
    }).join('');
  }
}

/* ------------------------------------------------------------------ */
/* PROVENANCE                                                          */
/* ------------------------------------------------------------------ */

function renderProvenance(){
  const grid = document.getElementById('prov-grid');
  if (grid){
    const mi = M.mission || {};
    const inv = M.inventory || {};
    const f141 = inv.frame141 || {};
    const cell = (dt, dd, acc) => '<div><dt class="mono">' + dt + '</dt><dd class="mono' + (acc ? ' is-acc' : '') + '">' + dd + '</dd></div>';
    const segs = Array.isArray(f141.segments) ? f141.segments : [];
    const cyc = Array.isArray(f141.cycles) ? f141.cycles : [];
    const catalog = [
      (inv.cmrIndiaGranules !== undefined ? 'CMR INDIA GRANULES ' + fmtInt(inv.cmrIndiaGranules) : null),
      (inv.gunwIndiaGranulesP1 !== undefined ? 'GUNW INDIA P1 ' + fmtInt(inv.gunwIndiaGranulesP1) : null),
      (segs.length ? 'FRAME 141 SEGMENTS ' + segs.length + ' (' + segs[0] + '\u2013' + segs[segs.length - 1] + ')' : null),
      (cyc.length ? 'CYCLES ' + cyc.length + ' (' + cyc.join(', ') + ')' : null),
    ].filter(Boolean).join(' \u00B7 ');

    grid.innerHTML =
      cell('PLATFORM', esc(mi.platform || '\u2014'), true) +
      cell('SENSOR', esc(mi.sensor || '\u2014')) +
      cell('COLLECTION', esc(mi.collection || '\u2014')) +
      cell('CRID', esc(mi.crid || '\u2014'), true) +
      cell('SOURCE CATALOG', esc(catalog || '\u2014')) +
      cell('RECORD GENERATED', esc(M.generatedUtc || '\u2014')) +
      cell('CASE FILES ON RECORD', fmtInt((M.cases || []).length)) +
      cell('REAL PIXELS', 'NISAR HDF5 \u2014 NO SYNTHETIC INPUTS', true);
  }

  const sn = document.getElementById('status-note');
  if (sn) sn.textContent = (M.mission && M.mission.statusNote) || '\u2014';
  const hn = document.getElementById('honesty-note');
  if (hn) hn.textContent = M.honesty || '\u2014';

  /* granule marquee — every granule id on record */
  const ids = [];
  for (const c of M.cases || []){
    for (const ep of [c.t0, c.t1]){
      if (ep && ep.granuleId) ids.push(ep.granuleId);
    }
  }
  const track = document.getElementById('marquee-track');
  if (track){
    const half = ids.map(g =>
      '<b>' + esc(g) + '</b><span class="sep">//</span>').join('');
    track.innerHTML = half + half; /* duplicated for the seamless -50% loop */
  }
  const alt = document.getElementById('marquee-alt');
  if (alt) alt.textContent = ids.join(' \u00B7 ') || '\u2014';

  const gen = document.getElementById('bottombar-gen');
  if (gen) gen.textContent = 'RECORD GENERATED ' + (M.generatedUtc || '\u2014');
}

/* ------------------------------------------------------------------ */
/* MOTION — GSAP intro + scroll reveals                                */
/* ------------------------------------------------------------------ */

function initMotion(){
  const tl = gsap.timeline({ defaults: { ease: 'power4.out' } });
  tl.to('.hero-title .line-inner', { y: 0, duration: 1.15, stagger: 0.1 }, 0.15)
    .to('.hero [data-reveal]', { opacity: 1, y: 0, duration: 0.9, stagger: 0.12 }, 0.5);

  /* restrained one-shot glitch accent on the wordmark */
  tl.to('.hero-title', {
    duration: 0.09,
    repeat: 5,
    x: i => (i % 2 ? 3 : -3),
    ease: 'none',
    onComplete(){ gsap.set('.hero-title', { x: 0 }); },
  }, 1.35);

  const revealEls = els('[data-reveal]').filter(n => !n.closest('.hero'));
  revealEls.forEach((n) => {
    gsap.to(n, {
      opacity: 1,
      y: 0,
      duration: 0.95,
      ease: 'power3.out',
      scrollTrigger: { trigger: n, start: 'top 92%', once: true },
    });
  });

  els('[data-sec-title]').forEach((n) => {
    gsap.to(n, {
      opacity: 1,
      y: 0,
      duration: 1,
      ease: 'power3.out',
      scrollTrigger: { trigger: n, start: 'top 90%', once: true },
    });
  });
}

function finishStatic(){
  els('[data-reveal]').forEach(n => { n.style.opacity = 1; n.style.transform = 'none'; });
  els('[data-sec-title]').forEach(n => { n.style.opacity = 1; n.style.transform = 'none'; });
  els('.hero-title .line-inner').forEach(n => { n.style.transform = 'none'; });
}

/* ------------------------------------------------------------------ */
/* CURSOR                                                              */
/* ------------------------------------------------------------------ */

function initCursor(){
  if (!FINE_POINTER || REDUCED) return;
  const cursor = document.getElementById('cursor');
  const ring = cursor ? cursor.querySelector('.cursor-ring') : null;
  const dot = cursor ? cursor.querySelector('.cursor-dot') : null;
  if (!cursor || !ring || !dot) return;

  document.body.classList.add('has-cursor');
  const pos = { x: innerWidth / 2, y: innerHeight / 2 };
  const ringPos = { ...pos };
  const dotPos = { ...pos };

  window.addEventListener('pointermove', (e) => {
    pos.x = e.clientX; pos.y = e.clientY;
  }, { passive: true });

  const INTERACTIVE = 'a, button, [role="button"], .copy-btn, #terrain-gl, .evmap-open';
  document.addEventListener('pointerover', (e) => {
    if (e.target.closest(INTERACTIVE)) cursor.dataset.state = 'link';
    else cursor.dataset.state = '';
  });

  (function loop(){
    ringPos.x += (pos.x - ringPos.x) * 0.18;
    ringPos.y += (pos.y - ringPos.y) * 0.18;
    dotPos.x += (pos.x - dotPos.x) * 0.6;
    dotPos.y += (pos.y - dotPos.y) * 0.6;
    ring.style.left = ringPos.x + 'px';
    ring.style.top = ringPos.y + 'px';
    dot.style.left = dotPos.x + 'px';
    dot.style.top = dotPos.y + 'px';
    requestAnimationFrame(loop);
  })();
}

/* ------------------------------------------------------------------ */
/* SCROLL PROGRESS + TOAST                                             */
/* ------------------------------------------------------------------ */

function initProgress(){
  const bar = document.querySelector('#scroll-progress span');
  if (!bar) return;
  let ticking = false;
  function update(){
    const h = document.documentElement;
    const max = h.scrollHeight - h.clientHeight;
    const p = max > 0 ? clamp(h.scrollTop / max, 0, 1) : 0;
    bar.style.width = (p * 100).toFixed(2) + '%';
    ticking = false;
  }
  window.addEventListener('scroll', () => {
    if (!ticking){ ticking = true; requestAnimationFrame(update); }
  }, { passive: true });
  update();
}

let toastTimer = 0;
export function showToast(msg){
  const t = document.getElementById('toast');
  if (!t) return;
  t.textContent = msg;
  t.hidden = false;
  requestAnimationFrame(() => t.classList.add('show'));
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    t.classList.remove('show');
    setTimeout(() => { t.hidden = true; }, 300);
  }, 2600);
}

/* ------------------------------------------------------------------ */

function els(sel, root){ return Array.from((root || document).querySelectorAll(sel)); }
function el(sel, root){ return (root || document).querySelector(sel); }

main().catch((err) => {
  console.error('AEGIS boot failure:', err);
  fail('ARCHIVE BOOT FAILURE \u2014 ' + (err && err.message ? err.message : 'unknown error') + '. NOTHING WILL BE FAKED.');
});
