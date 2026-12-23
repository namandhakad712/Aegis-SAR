/* AEGIS EVIDENCE ARCHIVE — CASE DOSSIER OVERLAY
   Full-screen dossier for a manifest case. Two layouts:
   - REVISIT_PAIR: two-epoch timeline, evidence map, robust stats, physics,
     rules verdicts, top-30 cluster table.
   - DUAL_PERIOD_PERSISTENCE_RELOCK: two-pair timeline (no shared epoch),
     confirmed sites table, pending lists ("PENDING — NOT PROMOTED").
   Every value rendered comes from the case object. Missing -> em dash.
*/

import { M, REDUCED, fmtInt, fmtVal, fmtUtc, esc, copyText } from './util.js';

let opts = { toast: () => {} };
let getTerrainFn = () => null;
let lastFocus = null;
let trapNodes = [];

export function initDossier(config){
  Object.assign(opts, config || {});
  if (config && config.getTerrain) getTerrainFn = config.getTerrain;
  const root = document.getElementById('dossier');
  if (!root) return;

  root.addEventListener('click', (e) => {
    if (e.target.closest('[data-close]')) close();
  });

  document.addEventListener('keydown', (e) => {
    if (root.hidden) return;
    if (e.key === 'Escape'){ e.preventDefault(); close(); return; }
    if (e.key === 'Tab'){
      const nodes = trapNodes;
      if (!nodes.length) return;
      const first = nodes[0];
      const last = nodes[nodes.length - 1];
      if (e.shiftKey && document.activeElement === first){ e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last){ e.preventDefault(); first.focus(); }
      else if (!root.contains(document.activeElement)){ e.preventDefault(); first.focus(); }
    }
  });
}

function show(){
  const root = document.getElementById('dossier');
  const panel = root.querySelector('.dossier-panel');
  const scroll = document.getElementById('dossier-scroll');
  lastFocus = document.activeElement;
  root.hidden = false;
  document.body.style.overflow = 'hidden';
  scroll.scrollTop = 0;
  trapNodes = Array.from(panel.querySelectorAll(
    'a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])'
  )).filter(n => n.offsetParent !== null || n === document.getElementById('dossier-close'));
  document.getElementById('dossier-close').focus({ preventScroll: true });
  if (!REDUCED && window.gsap){
    gsap.fromTo(panel, { y: 34, opacity: 0 }, { y: 0, opacity: 1, duration: 0.55, ease: 'power3.out', clearProps: 'all' });
  }
}

export function close(){
  const root = document.getElementById('dossier');
  if (root.hidden) return;
  root.hidden = true;
  document.body.style.overflow = '';
  if (lastFocus && lastFocus.focus) lastFocus.focus({ preventScroll: true });
  const terrain = getTerrainFn();
  if (terrain) terrain.clearHighlight();
}

export function openDossier(c){
  const root = document.getElementById('dossier');
  const scroll = document.getElementById('dossier-scroll');
  const barId = document.getElementById('dossier-bar-id');
  const barChip = document.getElementById('dossier-bar-chip');
  if (!root || !scroll || !c) return;

  barId.textContent = 'CASE FILE \u2014 ' + c.id;
  barChip.textContent = c.caseType || '\u2014';
  barChip.classList.toggle('is-relock', c.caseType === 'DUAL_PERIOD_PERSISTENCE_RELOCK');

  scroll.innerHTML = '<div class="dossier-inner">' +
    ((c.caseType === 'DUAL_PERIOD_PERSISTENCE_RELOCK')
      ? buildRelock(c)
      : buildRevisit(c)) +
    '</div>';

  wireTable(scroll, c);
  show();
}

/* ================================================================
   BUILDERS
   ================================================================ */

const ND = '\u2014';

function block(label, inner, extra = ''){
  return '<div class="dossier-block ' + extra + '">' +
    '<p class="dossier-block-label mono">' + label + '</p>' + inner + '</div>';
}

function metricCell(dt, dd, cls = ''){
  return '<div class="mg-cell"><dt>' + dt + '</dt><dd class="' + cls + '">' + dd + '</dd></div>';
}

function cellVal(v, unit){
  if (v === null || v === undefined) return ND;
  return fmtVal(v) + (unit ? ' ' + unit : '');
}

/* ---------- header ---------- */
function dossierHeader(c, typeLabel){
  return '<p class="dossier-kicker mono">CASE FILE \u2014 ' + esc(typeLabel) + '</p>' +
    '<h3 class="dossier-title" id="dossier-title">' + esc(c.id) + '</h3>' +
    '<p class="dossier-region">' + esc(c.region || ND) + '</p>';
}

/* ---------- epoch / pair timelines ---------- */
function epochNode(tag, ep){
  const d = ep ? fmtUtc(ep.utc) : ND;
  return '<div class="pairline-node"><p class="pl-tag mono">' + esc(tag) + '</p>' +
    '<p class="pl-date mono">' + esc(d) + '</p></div>';
}

function revisitTimeline(c){
  const mid = (c.revisitDays !== null && c.revisitDays !== undefined)
    ? esc(fmtVal(c.revisitDays)) + ' D REVISIT'
    : 'REVISIT';
  const joint = (c.jointObservation === true)
    ? '<span class="joint-flag ok mono">JOINT OBSERVATION: TRUE</span>'
    : (c.jointObservation === false
      ? '<span class="joint-flag fail mono">JOINT OBSERVATION: FALSE</span>'
      : '');
  return '<div class="pairline">' + epochNode('EPOCH T0', c.t0) +
    '<div class="pairline-mid mono">' + mid + '</div>' +
    epochNode('EPOCH T1', c.t1) + '</div>' + joint;
}

function relockTimeline(c){
  const pa = c.pairA || {};
  const pb = c.pairB || {};
  return '<div class="pairline">' +
      '<div class="pairline-node"><p class="pl-tag mono">PAIR A \u00B7 EPOCH T0</p><p class="pl-date mono">' + esc(pa.t0 ? fmtUtc(pa.t0.utc) : ND) + '</p></div>' +
      '<div class="pairline-mid mono">NO SHARED EPOCH</div>' +
      '<div class="pairline-node"><p class="pl-tag mono">PAIR A \u00B7 EPOCH T1</p><p class="pl-date mono">' + esc(pa.t1 ? fmtUtc(pa.t1.utc) : ND) + '</p></div>' +
    '</div>' +
    '<div class="relockline">' +
      '<div class="relock-node"><p class="pl-tag mono">PAIR B \u00B7 EPOCH T0</p><p class="pl-date mono">' + esc(pb.t0 ? fmtUtc(pb.t0.utc) : ND) + '</p></div>' +
      '<div class="relock-node"><p class="pl-tag mono">PAIR B \u00B7 EPOCH T1</p><p class="pl-date mono">' + esc(pb.t1 ? fmtUtc(pb.t1.utc) : ND) + '</p></div>' +
    '</div>';
}

/* ---------- evidence map ---------- */
function evidenceMap(c){
  if (!c.evidenceMap) return '';
  const src = esc(c.evidenceMap);
  return block('EVIDENCE MAP \u2014 PROCESSED NISAR GCOV',
    '<figure class="evmap">' +
      '<img src="' + src + '" alt="Three-panel evidence map for case ' + esc(c.id) +
        ': T0 gamma HH decibels, T1 gamma HH decibels, and the delta-Z structural change field on a diverging colormap." loading="lazy">' +
      '<figcaption class="mono">LEFT: T0 gammaHH dB &middot; CENTER: T1 gammaHH dB &middot; RIGHT: ' +
        'delta-Zstruct field \u2014 candidates are enumerated in the case table below (map overlays mark them where resolvable above pixel scale)' +
        '<a class="evmap-open mono" href="' + src + '" target="_blank" rel="noopener">OPEN FULL PNG</a>' +
      '</figcaption>' +
    '</figure>');
}

/* ---------- metrics ---------- */
function robustStatsGrid(rs){
  if (!rs) return '';
  const rows = [
    ['T0 HH RESID MEDIAN', rs.t0_hh_resid_median_dB, 'dB'],
    ['T0 HH MAD', rs.t0_hh_mad_dB, 'dB'],
    ['T1 HH RESID MEDIAN', rs.t1_hh_resid_median_dB, 'dB'],
    ['T1 HH MAD', rs.t1_hh_mad_dB, 'dB'],
    ['T0 CPR RESID MEDIAN', rs.t0_cpr_resid_median_dB, 'dB'],
    ['T0 CPR MAD', rs.t0_cpr_mad_dB, 'dB'],
    ['T1 CPR RESID MEDIAN', rs.t1_cpr_resid_median_dB, 'dB'],
    ['T1 CPR MAD', rs.t1_cpr_mad_dB, 'dB'],
  ];
  const cells = rows.map(([label, v, u]) =>
    metricCell(label, cellVal(v, u), '')
  ).join('');
  return block('ROBUST STATS \u2014 MEDIAN / MAD OF DETRENDED RESIDUALS',
    '<dl class="metrics-grid">' + cells + '</dl>');
}

function physicsGrid(c){
  const p = c.physics || {};
  const g = c.grid || {};
  const annulus = Array.isArray(p.annulus_m) && p.annulus_m.length === 2
    ? fmtInt(p.annulus_m[0]) + '\u2013' + fmtInt(p.annulus_m[1]) + ' m'
    : ND;
  const gridTxt = (g.rows != null && g.cols != null)
    ? fmtInt(g.rows) + ' \u00D7 ' + fmtInt(g.cols) + ' @ ' + cellVal(g.pixelM, 'm')
    : ND;
  const cells = [
    metricCell('ANNULUS DETREND', annulus, 'is-acc'),
    metricCell('Z FLAG', (p.zFlag != null ? '>' + ' ' + fmtVal(p.zFlag) : ND), 'is-acc'),
    metricCell('MIN CLUSTER AREA', cellVal(p.minClusterArea_m2, 'm\u00B2'), 'is-acc'),
    metricCell('GRID', gridTxt),
    metricCell('EPSG', cellVal(g.epsg), ''),
    metricCell('DIFF-FIELD MEDIAN Z', cellVal(p.diffFieldMedianZ), ''),
    metricCell('DIFF-FIELD MAD Z', cellVal(p.diffFieldMadZ), ''),
    metricCell('ZSTRUCT COMPOSITE', p.zStruct ? '<small>' + esc(p.zStruct) + '</small>' : ND, 'is-dim'),
  ].join('');
  return block('PHYSICS CONFIGURATION', '<dl class="metrics-grid">' + cells + '</dl>');
}

function coverageGrid(c){
  const r = c.regime || {};
  const cells = [
    metricCell('VALID PIXELS', (c.validPixels != null ? fmtInt(c.validPixels) : ND), 'is-acc'),
    metricCell('MEAN LOOKS', cellVal(c.meanNumberOfLooks), ''),
    metricCell('FLAGGED CANDIDATES', (c.flaggedCount != null ? fmtInt(c.flaggedCount) : ND), 'is-acc'),
    metricCell('FLAGGED AREA TOTAL', (c.flaggedAreaTotalM2 != null ? fmtInt(c.flaggedAreaTotalM2) + ' m\u00B2' : ND), ''),
    metricCell('REGIME PATCHES (B)', (r.broadPatchCount != null ? fmtInt(r.broadPatchCount) : ND), 'is-hot'),
    metricCell('REGIME PATCH AREA', (r.broadPatchAreaTotal_m2 != null ? fmtInt(r.broadPatchAreaTotal_m2) + ' m\u00B2' : ND), ''),
    metricCell('LOW-SNR EXCLUDED (C)', (r.lowSnrFlagCount != null ? fmtInt(r.lowSnrFlagCount) : ND), 'is-low'),
    metricCell('LOW-SNR AREA', (r.lowSnrFlagArea_m2 != null ? fmtInt(r.lowSnrFlagArea_m2) + ' m\u00B2' : ND), ''),
    metricCell('SNR FLOOR', cellVal(r.snrFloorDb, 'dB'), ''),
    metricCell('DISCRETE MAX AREA', (r.discreteMax_m2 != null ? fmtInt(r.discreteMax_m2) + ' m\u00B2' : ND), ''),
    metricCell('FIELD MEDIAN dCPR', cellVal(r.median_dCPR_dB, 'dB'), ''),
    metricCell('FIELD MEDIAN dHH', cellVal(r.median_dHH_dB, 'dB'), ''),
  ].join('');
  return block('COVERAGE & SEPARATION',
    '<dl class="metrics-grid">' + cells + '</dl>');
}

/* ---------- rules verdict checklist ---------- */
function rulesChecklist(c){
  const verdicts = c.rulesVerdicts || [];
  if (!verdicts.length) return '';
  const defs = (M && M.rules) || [];
  const rows = verdicts.map((v) => {
    const m = /^R\d/.exec(v.rule || '');
    const def = m ? defs.find(d => d.id === m[0]) : null;
    const ok = v.ok === true;
    const statusTxt = ok ? 'PASS' : (v.ok === false ? 'FAIL' : ND);
    const cls = ok ? 'ok' : 'fail';
    return '<li class="check-row">' +
      '<span class="ck-id mono">' + esc(m ? m[0] : '\u00B7') + '</span>' +
      '<span class="ck-name mono">' + esc(v.rule) +
        (def && def.detail ? '<small>' + esc(def.detail) + '</small>' : '') +
        (v.detail ? '<small>' + esc(v.detail) + '</small>' : '') +
      '</span>' +
      '<span class="ck-verdict ' + cls + ' mono">' + statusTxt + '</span>' +
    '</li>';
  }).join('');
  return block('INGESTION-RULES VERDICT', '<ol class="checklist">' + rows + '</ol>');
}

/* ---------- cluster table (reused by both layouts) ---------- */
function clusterTable(rows, note, inspectorId, label){
  if (!Array.isArray(rows) || !rows.length){
    return block(label || 'FLAGGED CLUSTERS', '<p class="table-note mono">NO ROWS IN MANIFEST \u2014 ' + ND + '</p>');
  }
  const body = rows.map((k) => {
    const lat = (k.lat != null) ? String(k.lat) : ND;
    const lon = (k.lon != null) ? String(k.lon) : ND;
    const coords = lat + ', ' + lon;
    return '<tr data-cluster-id="' + esc(k.id) + '" data-coords="' + esc(coords) + '">' +
      '<td>#' + esc(k.id) + '</td>' +
      '<td>' + (k.area_m2 != null ? fmtInt(k.area_m2) : ND) + '</td>' +
      '<td>' + esc(lat) + '</td>' +
      '<td>' + esc(lon) + '</td>' +
      '<td>' + (k.mean_dHH_dB != null ? fmtVal(k.mean_dHH_dB) : ND) + '</td>' +
      '<td>' + (k.mean_dCPR_dB != null ? fmtVal(k.mean_dCPR_dB) : ND) + '</td>' +
      '<td>' + (k.mean_Zstruct_std != null ? fmtVal(k.mean_Zstruct_std) : ND) + '</td>' +
      '<td><button class="copy-btn mono" type="button" data-coords="' + esc(coords) +
        '" aria-label="Copy coordinates ' + esc(coords) + '">COPY</button></td>' +
    '</tr>';
  }).join('');

  return block((label || 'FLAGGED CLUSTERS') + ' \u2014 ' + rows.length + ' ROWS',
    '<p class="table-inspector mono" id="' + inspectorId + '">HOVER A ROW TO INSPECT \u2014 VALUES BOUND LIVE TO MANIFEST</p>' +
    '<div class="table-wrap"><table>' +
      '<thead><tr>' +
        '<th>ID</th><th>AREA m&sup2;</th><th>LAT</th><th>LON</th>' +
        '<th>dHH dB</th><th>dCPR dB</th><th>Z struct</th><th></th>' +
      '</tr></thead>' +
      '<tbody>' + body + '</tbody>' +
    '</table></div>' +
    (note ? '<p class="table-note mono">' + note + '</p>' : ''));
}

/* ---------- footer ---------- */
function granuleRow(tag, g){
  return '<div class="granule-row"><span class="g-tag mono">' + esc(tag) + '</span>' +
    '<span class="g-id mono">' + esc(g || ND) + '</span></div>';
}

function dossierFoot(c){
  const meta = [];
  if (c.revisitDays != null) meta.push('REVISIT <b>' + esc(fmtVal(c.revisitDays)) + ' D</b>');
  if (c.crid) meta.push('CRID <b>' + esc(c.crid) + '</b>');
  const g = c.grid || {};
  if (g.epsg != null) meta.push('EPSG <b>' + esc(fmtVal(g.epsg)) + '</b>');
  if (g.pixelM != null) meta.push('GRID <b>' + esc(fmtVal(g.pixelM)) + ' m</b>');

  let granules = '';
  if (c.t0) granules += granuleRow('T0', c.t0.granuleId);
  if (c.t1) granules += granuleRow('T1', c.t1.granuleId);
  if (c.caseType === 'DUAL_PERIOD_PERSISTENCE_RELOCK'){
    const pa = c.pairA || {}, pb = c.pairB || {};
    if (pa.t0) granules += granuleRow('A/T0', pa.t0.granuleId);
    if (pa.t1) granules += granuleRow('A/T1', pa.t1.granuleId);
    if (pb.t0) granules += granuleRow('B/T0', pb.t0.granuleId);
    if (pb.t1) granules += granuleRow('B/T1', pb.t1.granuleId);
  }

  const interp = (c.regime && c.regime.interpretation)
    ? '<p class="honesty-line">' + esc(c.regime.interpretation) + '</p>' : '';
  const honesty = (M && M.honesty) ? '<p class="honesty-line">' + esc(M.honesty) + '</p>' : '';

  return '<footer class="dossier-foot">' +
    '<div>' + granules + '</div>' +
    '<div class="foot-meta mono">' + meta.map(s => '<span>' + s + '</span>').join('') + '</div>' +
    interp + honesty +
    '<p class="foot-meta mono"><span>ALL VALUES FROM REAL NISAR HDF5 PIXELS. NO SYNTHETIC INPUTS.</span></p>' +
  '</footer>';
}

/* ================================================================
   LAYOUT: REVISIT_PAIR
   ================================================================ */
function buildRevisit(c){
  let html = dossierHeader(c, 'REVISIT PAIR');

  html += block('TEMPORAL BASELINE', revisitTimeline(c));
  html += evidenceMap(c);
  html += robustStatsGrid(c.robustStats);
  html += physicsGrid(c);
  html += coverageGrid(c);
  html += rulesChecklist(c);

  const total = c.flaggedCount != null ? fmtInt(c.flaggedCount) : ND;
  const shown = Array.isArray(c.flaggedClusters) ? c.flaggedClusters.length : 0;
  html += clusterTable(
    (c.flaggedClusters || []).slice(0, 30),
    'SHOWING ' + Math.min(30, shown) + ' OF ' + total +
      ' FLAGGED CLUSTERS \u2014 MANIFEST SORT (mean_Zstruct_std DESC). ' +
      'COPY BUTTON WRITES "lat, lon".',
    'insp-clusters'
  );

  html += dossierFoot(c);
  return html;
}

/* ================================================================
   LAYOUT: DUAL_PERIOD_PERSISTENCE_RELOCK
   ================================================================ */
function pendingBox(tag, count, list){
  let items = '';
  if (Array.isArray(list) && list.length){
    items = '<ul>' + list.map((k) => {
      const id = (k && k.id !== undefined) ? k.id : k;
      const pos = (k && k.lat != null && k.lon != null) ? ' \u00B7 ' + k.lat + ', ' + k.lon : '';
      return '<li><span class="mono">#' + esc(id) + '</span>' + esc(pos) + '</li>';
    }).join('') + '</ul>';
  }
  const cnt = (count != null) ? count
    : (Array.isArray(list) ? list.length : ND);
  return '<div class="pending-box">' +
    '<p class="pb-tag mono">' + esc(tag) + '</p>' +
    '<p class="pb-count mono">' + esc(fmtVal(cnt)) + '</p>' +
    items +
    '<p class="pb-tag mono" style="margin-top:10px">PENDING \u2014 NOT PROMOTED</p>' +
  '</div>';
}

function buildRelock(c){
  let html = dossierHeader(c, 'DUAL-PERIOD PERSISTENCE RELOCK');

  html += block('TWO-PAIR TIMELINE \u2014 G3 REQUIRES RE-LOCK IN AN INDEPENDENT NEXT PAIR', relockTimeline(c));

  const confirmed = Array.isArray(c.confirmed) ? c.confirmed : [];
  const cnt = (c.confirmedCount != null) ? c.confirmedCount : confirmed.length;
  html += block('CONFIRMED SITES \u2014 RE-LOCKED ACROSS BOTH PAIRS',
    '<dl class="metrics-grid">' +
      metricCell('CONFIRMED COUNT', esc(fmtVal(cnt)), 'is-acc') +
    '</dl>');
  html += clusterTable(confirmed,
    'CONFIRMED SITES TABLE \u2014 BOUND TO MANIFEST confirmed[] ARRAY. COPY BUTTON WRITES "lat, lon".',
    'insp-confirmed', 'CONFIRMED SITES');

  const pA = (c.pendingACount != null || Array.isArray(c.pendingA))
    ? pendingBox('PENDING \u00B7 PAIR A', c.pendingACount, c.pendingA) : '';
  const pB = (c.pendingBCount != null || Array.isArray(c.pendingB))
    ? pendingBox('PENDING \u00B7 PAIR B', c.pendingBCount, c.pendingB) : '';
  if (pA || pB){
    html += block('PENDING LISTS \u2014 NEVER PROMOTED',
      '<div class="pending-grid">' + pA + pB + '</div>' +
      '<p class="pending-note mono">PENDING SITES ARE REPORTED AS PENDING. THEY ARE NEVER PROMOTED TO CONFIRMED.</p>');
  }

  html += evidenceMap(c);
  if (c.pairA && c.pairA.robustStats) html += robustStatsGrid(c.pairA.robustStats);
  if (c.pairB && c.pairB.robustStats) html += robustStatsGrid(c.pairB.robustStats);
  if (!c.pairA || !c.pairA.robustStats) html += robustStatsGrid(c.robustStats);
  html += physicsGrid(c);
  html += coverageGrid(c);
  html += rulesChecklist(c);
  html += dossierFoot(c);
  return html;
}

/* ================================================================
   TABLE WIRING — inspector, cross-highlight, copy coordinates
   ================================================================ */
function wireTable(scroll, c){
  const terrain = getTerrainFn();

  scroll.querySelectorAll('tbody tr[data-cluster-id]').forEach((tr) => {
    const id = tr.getAttribute('data-cluster-id');
    const coords = tr.getAttribute('data-coords') || '';
    const insp = scroll.querySelector('.table-inspector');

    tr.addEventListener('mouseenter', () => {
      tr.classList.add('is-insp');
      if (terrain){
        const n = Number(id);
        terrain.highlight(Number.isFinite(n) ? n : id);
      }
      if (insp){
        const tds = tr.querySelectorAll('td');
        insp.innerHTML =
          '<b>INSPECT \u2014 #' + esc(id) + '</b> ' +
          '\u00B7 AREA ' + (tds[1] ? tds[1].textContent : ND) + ' m\u00B2 ' +
          '\u00B7 POS ' + esc(coords) + ' ' +
          '\u00B7 dHH ' + (tds[4] ? tds[4].textContent : ND) + ' dB ' +
          '\u00B7 dCPR ' + (tds[5] ? tds[5].textContent : ND) + ' dB ' +
          '\u00B7 Z ' + (tds[6] ? tds[6].textContent : ND);
      }
    });
    tr.addEventListener('mouseleave', () => {
      tr.classList.remove('is-insp');
      if (terrain) terrain.clearHighlight();
    });
  });

  scroll.querySelectorAll('.copy-btn').forEach((btn) => {
    btn.addEventListener('click', async (e) => {
      e.stopPropagation();
      const coords = btn.getAttribute('data-coords') || '';
      const ok = await copyText(coords);
      if (ok){
        btn.classList.add('done');
        btn.textContent = 'COPIED';
        setTimeout(() => { btn.classList.remove('done'); btn.textContent = 'COPY'; }, 1400);
      }
      opts.toast(ok
        ? 'COORDINATES COPIED \u2014 ' + coords
        : 'COPY BLOCKED BY BROWSER \u2014 SELECT ROW TEXT MANUALLY');
    });
  });
}
