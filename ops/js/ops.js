/* AEGIS OPS CONSOLE — v5 map-centric analyst workstation.
   Every rendered value comes from window.AEGIS_RENDERS (real Gate-verified
   processing output) and window.AEGIS_SWEEP (live-CMR border inventory).
   Missing fields render as em dash — never crash, never fake.
   Zero-cases manifest => honest "AWAITING REAL PROCESSING PASS" state.

   Deviations recorded for the orchestrator:
   - Tile layer = OSM + the exact v4 CSS dark filter (v4 uses OSM, not Carto —
     verified in gallery/js/app.js + css/main.css). Same visual identity.
   - Clustering = canvas circleMarkers sized by REAL flagged area (v4 has no
     markerClusterGroup dependency; spec fallback branch).
   - three.js: v4 currently loads none (removed in v3 rebuild) — loaded here
     lazily via import map + dynamic import() on first 3D open, per the
     IntersectionObserver deferral discipline of LEARNINGS #33.
   - Asset URLs from AEGIS_RENDERS are resolved relative to the GALLERY root
     (prefixed ../) unless absolute, data:, or already ../-relative. The
     orchestrator's render generator must emit gallery-root-relative paths. */
(function () {
  'use strict';

  /* ============ data handles (defensive) ============ */
  var R = window.AEGIS_RENDERS || null;      // v5 render manifest (cases)
  var S = window.AEGIS_SWEEP || null;        // sweep v4: 12 border zones
  var cases = (R && R.cases && Array.isArray(R.cases)) ? R.cases : [];
  var zones = (S && S.zones && Array.isArray(S.zones)) ? S.zones : [];

  /* ============ helpers ============ */
  function $(id) { return document.getElementById(id); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (ch) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch];
    });
  }
  function num(v) { return (typeof v === 'number' && isFinite(v)) ? v : null; }
  function gv(o, k) { return (o && o[k] != null) ? o[k] : null; }
  function fmt(v, unit) {
    var n = num(v);
    if (n != null) return n.toLocaleString('en-US') + (unit || '');
    if (v == null) return '—';
    return esc(v) + (unit ? esc(unit) : '');
  }
  function coord(v) { var n = num(v); return n != null ? n.toFixed(4) : '—'; }
  function fmtUtc(u) { return u ? String(u).replace('T', ' ').slice(0, 16) + 'Z' : '—'; }
  /* asset URL: AEGIS_RENDERS paths are gallery-root-relative */
  function assetUrl(u) {
    if (u == null) return null;
    u = String(u);
    if (/^(https?:|data:|blob:)/i.test(u)) return u;
    if (u.charAt(0) === '/') return u;
    if (u.slice(0, 3) === '../') return u;
    return '../' + u;
  }
  function base(u) { return u ? String(u).split('/').pop() : '—'; }
  function confidenceCls(v) {
    var s = String(v || '').toUpperCase();
    return s === 'HIGH' ? 'b-high' : s === 'MEDIUM' ? 'b-med' : s === 'LOW' ? 'b-low' : '';
  }
  function findingColor(f) {
    var cl = gv(f, 'classification') || {};
    var s = String(gv(cl, 'confidence') || '').toUpperCase();
    return s === 'HIGH' ? '#10B981' : s === 'MEDIUM' ? '#FACC15' : s === 'LOW' ? '#94A3B8' : '#F59E0B';
  }

  /* ============ state ============ */
  var st = {
    sector: 'ALL',
    selCase: null,
    selFinding: null,
    tab: 'HH',
    live: { on: false, idx: -1, timer: null, list: [] },
    map: null,
    zoneRects: {},
    caseMarkers: {},
    findMarkers: {},
    caseLayer: null,
    findLayer: null
  };
  var PAL = { pair: '#F59E0B', conf: '#10B981', pend: '#FACC15', low: '#94A3B8', india: '#334155' };

  /* ============ geometry / matching (real coordinates only) ============ */
  function zoneBounds(z) {
    var b = gv(z, 'bbox');
    if (!b || b.length !== 4 || b.some(function (n) { return !isFinite(Number(n)); })) return null;
    return L.latLngBounds([[Number(b[1]), Number(b[0])], [Number(b[3]), Number(b[2])]]);
  }
  function zoneById(id) {
    for (var i = 0; i < zones.length; i++) if (zones[i].id === id) return zones[i];
    return null;
  }
  function caseCenterArr(c) {
    var fs = (gv(c, 'findings') || []).filter(function (f) {
      return num(f.lat) != null && num(f.lon) != null;
    });
    if (fs.length) {
      var la = 0, lo = 0;
      fs.forEach(function (f) { la += f.lat; lo += f.lon; });
      return [la / fs.length, lo / fs.length];
    }
    var sc = gv(c, 'stripCorners');
    if (sc && sc.ul && sc.ur && sc.ll && sc.lr) {
      var pts = [sc.ul, sc.ur, sc.ll, sc.lr].filter(function (p) {
        return p && p.length >= 2 && isFinite(Number(p[0])) && isFinite(Number(p[1]));
      });
      if (pts.length) {
        var lon = 0, lat = 0;
        pts.forEach(function (p) { lon += Number(p[0]); lat += Number(p[1]); });
        return [lat / pts.length, lon / pts.length];
      }
    }
    return null;
  }
  function inBbox(z, lat, lon) {
    var b = gv(z, 'bbox');
    if (!b || b.length !== 4) return false;
    return lon >= Number(b[0]) && lat >= Number(b[1]) && lon <= Number(b[2]) && lat <= Number(b[3]);
  }
  function caseSectorId(c) {
    var zid = gv(c, 'zone');
    if (zid && zoneById(zid)) return zid;
    var ctr = caseCenterArr(c);
    if (ctr) {
      for (var i = 0; i < zones.length; i++) {
        if (inBbox(zones[i], ctr[0], ctr[1])) return zones[i].id;
      }
    }
    return null;
  }
  function casesInScope() {
    if (st.sector === 'ALL') return cases.slice();
    return cases.filter(function (c) { return caseSectorId(c) === st.sector; });
  }
  function findingList(c) {
    return (gv(c, 'findings') || []).filter(function (f) {
      return num(f.lat) != null && num(f.lon) != null;
    });
  }

  /* ============ image fallback (404 -> honest ARTIFACT MISSING box) ============ */
  function failImg(img) {
    if (!img.parentNode) return;
    var alt = img.getAttribute('alt') || 'RENDER';
    var wide = img.classList.contains('wide') ? ' wide' : '';
    var d = document.createElement('div');
    d.className = 'img-missing' + wide;
    d.textContent = 'ARTIFACT MISSING — ' + alt;
    img.replaceWith(d);
  }
  function wireImgs(root) {
    if (!root) return;
    var list = root.querySelectorAll('img[data-fb]');
    for (var i = 0; i < list.length; i++) {
      (function (img) {
        img.addEventListener('error', function () { failImg(img); }, { once: true });
        if (img.complete && img.naturalWidth === 0 && img.getAttribute('src')) failImg(img);
      })(list[i]);
    }
  }

  /* ============ MAP ============ */
  function initMap() {
    var note = $('map-note');
    if (!window.L) {
      if (note) note.textContent = 'MAP LIBRARY UNAVAILABLE (Leaflet CDN blocked) — sector rail, dossiers and stats remain fully functional.';
      return;
    }
    st.map = L.map('map', { preferCanvas: true, scrollWheelZoom: !L.Browser.mobile, zoomControl: true });
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 17, attribution: '&copy; OpenStreetMap contributors'
    }).addTo(st.map);

    // India extent outline — no ADM0 polygon in the data contracts, so the
    // dashed monitored-extent rectangle (v4 idiom) + real sweep zone boxes.
    L.rectangle([[6.5, 68.0], [37.5, 97.5]], {
      color: PAL.india, weight: 1, fill: false, dashArray: '2 6', interactive: false
    }).addTo(st.map);

    zones.forEach(function (z) {
      var bb = zoneBounds(z);
      if (!bb) return;
      var rect = L.rectangle(bb, {
        color: gv(z, 'color') || '#94A3B8', weight: 1.2, dashArray: '4 3',
        fillOpacity: 0.04, fillColor: gv(z, 'color') || '#94A3B8'
      }).addTo(st.map);
      rect.bindTooltip(
        'SECTOR · ' + esc(z.name) + ' · ' + fmt(num(gv(z, 'gcovCount')) + num(gv(z, 'gunwCount'))) +
        ' GRANULES · ' + fmt(gv(z, 'readyPairs')) + ' READY PAIRS',
        { direction: 'center', className: 'zone-tag' });
      rect.on('click', function () { selectSector(z.id, true); });
      st.zoneRects[z.id] = rect;
    });

    st.caseLayer = L.layerGroup().addTo(st.map);
    st.findLayer = L.layerGroup().addTo(st.map);

    var allB = [];
    zones.forEach(function (z) { var b = zoneBounds(z); if (b) allB.push(b); });
    if (allB.length) st.map.fitBounds(L.latLngBounds(allB).pad(0.12));
    else st.map.fitBounds([[6.5, 68.0], [37.5, 97.5]]);

    rebuildCaseMarkers();
    updateMapNote();
  }
  function updateMapNote() {
    var note = $('map-note');
    if (!note) return;
    var t = 'DASHED SLATE = MONITORED EXTENT · BOXES = SWEEP V4 TASKING ZONES (CLICK TO SELECT) · AMBER CIRCLES = CASES (SIZE = REAL FLAGGED AREA) · DOTS = FINDINGS OF SELECTED CASE';
    if (!cases.length) t += ' · 0 CASES IN MANIFEST — AWAITING REAL PROCESSING PASS';
    note.textContent = t;
  }
  function caseRadius(c) {
    var a = num(gv(c, 'flaggedAreaTotalM2'));
    return 4 + Math.min(12, Math.sqrt(Math.max(0, a || 0)) / 320);
  }
  function rebuildCaseMarkers() {
    if (!st.map || !st.caseLayer) return;
    st.caseLayer.clearLayers();
    st.caseMarkers = {};
    if (!cases.length) return;
    casesInScope().forEach(function (c, ci) {
      var ctr = caseCenterArr(c);
      if (!ctr) return;
      var cid = gv(c, 'caseId') != null ? String(c.caseId) : 'case-' + ci;
      var m = L.circleMarker(ctr, {
        radius: caseRadius(c), color: PAL.pair, weight: 1.4,
        fillColor: PAL.pair, fillOpacity: 0.55
      }).addTo(st.caseLayer);
      var nF = (gv(c, 'findings') || []).length;
      m.bindTooltip(
        'CASE · ' + esc(String(gv(c, 'caseId') != null ? c.caseId : '—')) +
        ' · ' + fmt(nF, ' FINDINGS') + ' · ' + fmt(gv(c, 'flaggedAreaTotalM2'), ' m²'),
        { direction: 'top', offset: [0, -6], className: 'case-tag' });
      m.on('click', function () { selectCase(c, true); });
      st.caseMarkers[cid] = m;
    });
  }
  function rebuildFindingMarkers() {
    if (!st.map || !st.findLayer) return;
    st.findLayer.clearLayers();
    st.findMarkers = {};
    if (!st.selCase) return;
    findingList(st.selCase).forEach(function (f) {
      var m = L.circleMarker([f.lat, f.lon], {
        radius: 5.5, color: findingColor(f), weight: 1.2,
        fillColor: findingColor(f), fillOpacity: 0.9
      }).addTo(st.findLayer);
      m.bindTooltip(
        'FINDING · ' + esc(String(gv(f, 'id') != null ? f.id : '—')) +
        ' · ' + fmt(gv(f, 'areaM2'), ' m²') +
        ' · ΔHH ' + fmt(gv(f, 'dHHdBTrue'), ' dB'),
        { direction: 'top', offset: [0, -6], className: 'find-tag' });
      m.on('click', function () { selectFinding(st.selCase, f, false); });
      if (f.id != null) st.findMarkers[String(f.id)] = m;
    });
  }
  function resetCaseMarkerStyles() {
    Object.keys(st.caseMarkers).forEach(function (k) {
      st.caseMarkers[k].setStyle({ weight: 1.4, fillOpacity: 0.55 });
    });
  }
  function resetFindingMarkerStyles() {
    Object.keys(st.findMarkers).forEach(function (k) {
      st.findMarkers[k].setStyle({ radius: 5.5, weight: 1.2 });
    });
  }

  /* ============ SECTOR SELECTION ============ */
  function selectSector(id, fly) {
    pauseLive();
    st.sector = id;
    var zs = zoneById(id);
    document.querySelectorAll('.sector').forEach(function (b) {
      b.classList.toggle('on', b.getAttribute('data-sector') === id);
    });
    Object.keys(st.zoneRects).forEach(function (k) {
      var z = zoneById(k);
      var on = k === id;
      st.zoneRects[k].setStyle(on
        ? { color: PAL.pend, weight: 2.2, dashArray: '4 3', fillOpacity: 0.09, fillColor: PAL.pend }
        : { color: gv(z, 'color') || '#94A3B8', weight: 1.2, dashArray: '4 3', fillOpacity: 0.04, fillColor: gv(z, 'color') || '#94A3B8' });
    });
    if (fly && st.map) {
      var zb = zs ? zoneBounds(zs) : null;
      if (id === 'ALL') {
        var allB = [];
        zones.forEach(function (z) { var b = zoneBounds(z); if (b) allB.push(b); });
        if (allB.length) st.map.flyToBounds(L.latLngBounds(allB).pad(0.12), { duration: 0.7 });
      } else if (zb) st.map.flyToBounds(zb.pad(0.12), { duration: 0.7 });
    }
    // drop selections that fell out of scope
    if (st.selCase && caseSectorId(st.selCase) !== (id === 'ALL' ? caseSectorId(st.selCase) : id)) {
      st.selCase = null; st.selFinding = null;
    }
    rebuildCaseMarkers();
    rebuildFindingMarkers();
    renderSidebarCases();
    renderStats();
    if (st.selCase) {
      resetCaseMarkerStyles(); resetFindingMarkerStyles();
      renderCaseDossier(st.selCase);
      highlightCase(st.selCase);
    } else {
      renderDossierIdle();
    }
  }

  /* ============ SIDEBAR ============ */
  function renderSectors() {
    var host = $('sector-list');
    var cnt = $('sector-count');
    if (!host) return;
    if (!zones.length) {
      host.innerHTML = '<div class="sb-empty">SWEEP MANIFEST NOT ATTACHED — window.AEGIS_SWEEP missing. Sector tasking extents cannot be listed. Nothing will be simulated.</div>';
      if (cnt) cnt.textContent = '0';
      return;
    }
    if (cnt) cnt.textContent = String(zones.length);
    var totG = (S && S.totals && S.totals.granules != null) ? S.totals.granules
      : zones.reduce(function (a, z) { return a + (num(z.gcovCount) || 0) + (num(z.gunwCount) || 0); }, 0);
    var totP = (S && S.totals && S.totals.ready_pairs != null) ? S.totals.ready_pairs
      : zones.reduce(function (a, z) { return a + (num(z.readyPairs) || 0); }, 0);
    var html = '<button class="sector mono' + (st.sector === 'ALL' ? ' on' : '') +
      '" data-sector="ALL" aria-label="Show all sectors"><span class="s-name">ALL SECTORS</span>' +
      '<span class="s-counts">' + fmt(totG) + ' GRA · ' + fmt(totP) + ' PAIR</span></button>';
    zones.forEach(function (z) {
      var gf = gv(z, 'geofence') || {};
      var out = gf.verdict === 'OUT_OF_COUNTRY';
      var g = (num(z.gcovCount) || 0) + (num(z.gunwCount) || 0);
      html += '<button class="sector' + (st.sector === z.id ? ' on' : '') +
        '" data-sector="' + esc(z.id) + '" aria-label="Select sector ' + esc(z.name) + '">' +
        '<span class="s-name">' + esc(z.name) +
        (gf.badge ? '<span class="s-gf' + (out ? ' out' : '') + '">' + (out ? 'X-BORDER' : 'IN') + '</span>' : '') +
        '</span>' +
        '<span class="s-counts">' + fmt(g) + ' GRA · ' + fmt(z.readyPairs) + ' PAIR</span></button>';
    });
    host.innerHTML = html;
    host.addEventListener('click', function (ev) {
      var b = ev.target && ev.target.closest ? ev.target.closest('.sector') : null;
      if (b) selectSector(b.getAttribute('data-sector'), true);
    });
  }
  function renderSidebarCases() {
    var host = $('case-list-sb');
    var cnt = $('case-count-sb');
    if (!host) return;
    var list = casesInScope();
    if (cnt) cnt.textContent = String(list.length);
    if (!cases.length) {
      host.innerHTML = '<div class="sb-empty">0 cases in window.AEGIS_RENDERS — awaiting real processing pass.</div>';
      return;
    }
    if (!list.length) {
      host.innerHTML = '<div class="sb-empty">0 cases in this sector.</div>';
      return;
    }
    host.innerHTML = list.map(function (c) {
      var on = st.selCase === c ? ' on' : '';
      var nF = (gv(c, 'findings') || []).length;
      return '<button class="case-row' + on + '" data-case="' + esc(String(gv(c, 'caseId') != null ? c.caseId : '')) +
        '" aria-label="Open case ' + esc(String(gv(c, 'caseId') != null ? c.caseId : '')) + '">' +
        '<span class="c-id">' + esc(gv(c, 'caseId') != null ? c.caseId : '—') + '</span>' +
        '<span class="c-meta">' + esc(gv(c, 'zone') || '—') + ' · ' + fmt(nF, ' FIND') +
        ' · ' + fmt(gv(c, 'flaggedAreaTotalM2'), ' m²') + '</span></button>';
    }).join('');
    if (!host.getAttribute('data-wired')) {
      host.setAttribute('data-wired', '1');
      host.addEventListener('click', function (ev) {
        var b = ev.target && ev.target.closest ? ev.target.closest('.case-row') : null;
        if (!b) return;
        var c = cases.filter(function (x) { return String(gv(x, 'caseId')) === b.getAttribute('data-case'); })[0];
        if (c) selectCase(c, true);
      });
    }
  }

  /* ============ DOSSIER ============ */
  function dosHead(title, backLabel) {
    var head = $('dossier-head');
    if (head) {
      head.innerHTML =
        (backLabel ? '<button class="dos-btn" id="dos-back">' + esc(backLabel) + '</button>' : '') +
        '<span class="dos-title mono">' + esc(title) + '</span>';
      var b = $('dos-back');
      if (b) b.addEventListener('click', function () {
        pauseLive();
        resetFindingMarkerStyles();
        if (st.selCase) { st.selFinding = null; renderCaseDossier(st.selCase); }
      });
    }
  }
  function renderDossierIdle() {
    disposeRelief();
    dosHead(st.selCase ? ('CASE ' + (gv(st.selCase, 'caseId') != null ? st.selCase.caseId : '—')) : 'DOSSIER', null);
    var body = $('dossier-body');
    if (!body) return;
    if (!R) {
      body.innerHTML = '<div class="await"><b>RENDERS MANIFEST NOT ATTACHED</b><br>' +
        'window.AEGIS_RENDERS is missing from this build. The OPS console renders only real ' +
        'Gate-verified processing output — nothing will be simulated.<br>' +
        '<span class="mono dim">re-run the orchestrator render generator to attach gallery/ops/data/renders.js</span></div>';
      return;
    }
    if (!cases.length) {
      body.innerHTML = '<div class="await"><b>AWAITING REAL PROCESSING PASS</b><br>' +
        'window.AEGIS_RENDERS <span class="mono">' + esc(gv(R, 'version') || '—') + '</span> carries <b>0 cases</b>. ' +
        'The OPS console renders only Gate-verified pipeline output: case dossiers, findings, ' +
        'before/after renders, ASF browse strips and 3D relief artifacts appear here the moment a ' +
        'real processing pass lands — never synthetic placeholders.<br>' +
        '<span class="mono dim">map sector boxes = real live-CMR tasking inventory (window.AEGIS_SWEEP, 12 zones) — browse those meanwhile</span></div>';
      return;
    }
    body.innerHTML = '<div class="await"><b>NO CASE SELECTED</b><br>' +
      'Click an amber case circle on the map, or a case row in the left rail, to open its dossier.</div>';
  }

  function pairDate(c, cycle) {
    var pr = gv(c, 'pair') || {};
    if (cycle != null && cycle === pr.t0Cycle) return pr.t0Date || null;
    if (cycle != null && cycle === pr.t1Cycle) return pr.t1Date || null;
    return null;
  }
  function kvRow(dt, dd) {
    return '<dt>' + esc(dt) + '</dt><dd>' + dd + '</dd>';
  }
  function stripCornersHtml(c) {
    var sc = gv(c, 'stripCorners');
    if (!sc) return '<div class="f-sub dim">strip corners not in manifest —</div>';
    var out = '';
    ['ul', 'ur', 'll', 'lr'].forEach(function (k) {
      var p = sc[k];
      out += kvRow('corner ' + k.toUpperCase(),
        (p && p.length >= 2) ? coord(p[1]) + ' N, ' + coord(p[0]) + ' E' : '—');
    });
    return '<dl class="kv">' + out + '</dl>';
  }
  function provenanceHtml(c) {
    var pv = gv(c, 'provenance') || {};
    var pr = gv(c, 'pair') || {};
    var rows =
      kvRow('CRID', fmt(gv(c, 'crid'))) +
      kvRow('track / pass', fmt(gv(c, 'track')) + ' / ' + fmt(gv(c, 'pass'))) +
      kvRow('segment', fmt(gv(c, 'segment'))) +
      kvRow('pol mode', fmt(gv(c, 'pol'))) +
      kvRow('T0 cycle', fmt(pr.t0Cycle) + ' · ' + fmt(pr.t0Date)) +
      kvRow('T1 cycle', fmt(pr.t1Cycle) + ' · ' + fmt(pr.t1Date)) +
      kvRow('history cycle', fmt(gv(c, 'historyCycle'))) +
      (pr.granuleT0 != null || pr.granuleT1 != null
        ? kvRow('T0 granule', esc(pr.granuleT0 || '—')) + kvRow('T1 granule', esc(pr.granuleT1 || '—'))
        : '') +
      kvRow('boundary source', fmt(gv(pv, 'boundary'))) +
      kvRow('integrity gate', fmt(gv(pv, 'integrityGate')));
    var su = gv(c, 'statsUrl');
    var stats = su ? kvRow('stats artifact', '<a class="mono" style="color:var(--sky)" href="' + esc(assetUrl(su)) + '" download>' + esc(base(su)) + ' ↓</a>') : '';
    return '<dl class="kv">' + rows + stats + '</dl>' +
      '<p class="ep-cap mono">region label = Gate-6 audited factual claim computed from the case coordinates; granule IDs appear when the render manifest carries them.</p>';
  }
  function browseHtml(c) {
    var br = gv(c, 'browse');
    if (!br || !Object.keys(br).length) {
      return '<div class="f-sub dim" style="padding:2px 0 4px">no ASF browse strips in manifest for this case —</div>';
    }
    var keys = Object.keys(br).sort();
    var html = '<div class="browse-strip">';
    keys.forEach(function (k) {
      // v2 fix: manifest browse entries are OBJECTS {url, date, granuleId,
      // source}; the old code passed the object to assetUrl -> "../[object
      // Object]" -> 404 -> every strip rendered as ARTIFACT MISSING.
      var ent = br[k];
      var uu = (ent && typeof ent === 'object') ? gv(ent, 'url') : ent;
      var d = (ent && typeof ent === 'object' && gv(ent, 'date')) ? gv(ent, 'date') : pairDate(c, k);
      var u = assetUrl(uu);
      html += '<figure class="browse-card">' +
        '<span class="browse-badge">REAL ASF BROWSE — strip quicklook, NOT an AEGIS detection</span>' +
        (u ? '<img data-fb loading="lazy" alt="ASF browse strip, cycle ' + esc(k) + ' — ' + esc(String(gv(c, 'caseId') != null ? c.caseId : '')) + '" src="' + esc(u) + '">' :
          '<div class="img-missing wide">BROWSE URL MISSING IN MANIFEST</div>') +
        '<figcaption class="mono">CYCLE ' + esc(k) + ' · ' + esc(d || '—') + '</figcaption>' +
        '</figure>';
    });
    return html + '</div>';
  }

  /* ---- case dossier ---- */
  function renderCaseDossier(c) {
    disposeRelief();
    var cid = gv(c, 'caseId') != null ? String(c.caseId) : '—';
    dosHead('CASE ' + cid, null);
    var body = $('dossier-body');
    if (!body) return;
    var pr = gv(c, 'pair') || {};
    var zid = caseSectorId(c);
    var z = zid ? zoneById(zid) : null;
    var fs = (gv(c, 'findings') || []).slice().sort(function (a, b) {
      return (num(b.areaM2) || 0) - (num(a.areaM2) || 0);
    });
    var rc = gv(c, 'roleCounts') || {};
    var ch = gv(c, 'classHistogram') || {};
    var chParts = Object.keys(ch).map(function (k) {
      return esc(String(k).replace(/_/g, ' ')) + ' ' + ch[k];
    });
    var va = gv(c, 'visionAuditSummary') || null;
    var vaLine = va ? (fmt(va.changeConfirmed) + ' confirmed / ' + fmt(va.noVisibleChange) +
      ' no-visible-change of ' + fmt(va.findingsAudited) + ' audited (model QA, never a re-grade)') : '—';
    var rows = fs.map(function (f) {
      var cl = gv(f, 'classification') || {};
      var vf = gv(f, 'visionAudit') || null;
      var vaTag = vf ? (vf.verdict === 'CHANGE_CONFIRMED' ? ' · VA-CONFIRMED' :
        (vf.verdict === 'NO_VISIBLE_CHANGE' ? ' · VA-NOCHANGE' : '')) : '';
      var on = st.selFinding === f ? ' on' : '';
      return '<button class="f-row' + on + '" data-finding="' + esc(String(gv(f, 'id') != null ? f.id : '')) + '">' +
        '<span class="f-id">' + esc(gv(f, 'id') != null ? f.id : '—') + '</span>' +
        '<span class="f-badge-col"><span class="badge ' + confidenceCls(cl.confidence) + '">' +
        esc(gv(cl, 'primary') || '—') + ' ' + esc(String(gv(cl, 'confidence') || '—')) + '</span></span>' +
        '<span class="f-sub">' + fmt(gv(f, 'areaM2'), ' m²') + ' · ΔHH ' + fmt(gv(f, 'dHHdBTrue'), ' dB') +
        ' · ' + coord(f.lat) + ', ' + coord(f.lon) + vaTag + '</span>' +
        '<span class="f-badge-col f-sub mono">' + (fs.indexOf(f) + 1) + '/' + fs.length + '</span>' +
        '</button>';
    }).join('');

    body.innerHTML =
      '<div class="dsec"><div class="dsec-b">' +
        '<div style="display:flex;flex-wrap:wrap;gap:6px;align-items:center;margin-bottom:8px">' +
          '<span class="badge b-case">CASE</span>' +
          (z ? '<span class="badge">' + esc(z.name) + '</span>' : '<span class="badge">SECTOR —</span>') +
        '</div>' +
        '<p style="font-size:12px;color:#CBD5E1;line-height:1.55">' + fmt(gv(c, 'region')) + '</p>' +
        '<p class="ep-cap mono">region = Gate-6 audited factual label (computed from coordinates, never asserted)</p>' +
      '</div></div>' +

      '<div class="dsec"><div class="dsec-h mono">PAIR &amp; ACQUISITION</div><div class="dsec-b"><dl class="kv">' +
        kvRow('T0', fmt(pr.t0Cycle) + ' · ' + fmt(pr.t0Date)) +
        kvRow('T1', fmt(pr.t1Cycle) + ' · ' + fmt(pr.t1Date)) +
        kvRow('revisit', fmt(gv(pr, 'revisitDays'), ' d')) +
        kvRow('history cycle', fmt(gv(c, 'historyCycle'))) +
        kvRow('CRID', fmt(gv(c, 'crid'))) +
        kvRow('track / pass', fmt(gv(c, 'track')) + ' / ' + fmt(gv(c, 'pass'))) +
        kvRow('segment', fmt(gv(c, 'segment'))) +
        kvRow('pol mode', fmt(gv(c, 'pol'))) +
      '</dl></div></div>' +

      '<div class="dsec"><div class="dsec-h mono">MILITARY TAXONOMY v2</div><div class="dsec-b"><dl class="kv">' +
        kvRow('flagged (all clusters)', fmt(gv(c, 'flaggedCount'))) +
        kvRow('military findings', fmt(gv(c, 'militaryFindingCount') != null ? c.militaryFindingCount : fs.length)) +
        kvRow('context demoted', fmt(gv(rc, 'CONTEXT'))) +
        kvRow('insufficient', fmt(gv(rc, 'INSUFFICIENT'))) +
        kvRow('class histogram', chParts.length ? chParts.join(' · ') : '—') +
        kvRow('vision audit', vaLine) +
      '</dl><p class="ep-cap mono">findings list military-activity candidates only — water / vegetation / river / regime signatures are demoted to context by the deterministic classifier (Gate-7 v2) and never reported as findings</p></div></div>' +

      '<div class="dsec"><div class="dsec-h mono">FINDINGS <span class="dim">' + esc(String(fs.length)) + '</span></div>' +
        (rows ? '<div id="find-rows">' + rows + '</div>' :
          '<div class="dsec-b f-sub dim">no per-finding records in manifest — flagged summary only</div>') +
      '</div>' +

      '<div class="dsec"><div class="dsec-h mono">BEFORE / AFTER SWIPE <span class="dim">case composite</span></div><div class="dsec-b" id="case-swipe-host"></div></div>' +

      '<div class="dsec"><div class="dsec-h mono">REAL ASF BROWSE STRIPS</div><div class="dsec-b">' + browseHtml(c) +
        '<p class="ep-cap mono">per-epoch granule quicklooks served by ASF for this case&#39;s cycles — catalog artifacts, not detection renders.</p></div></div>' +

      '<div class="dsec"><div class="dsec-h mono">3D RADAR RELIEF</div>' +
        '<div class="relief-vp" id="relief-vp" aria-label="3D radar relief viewport">' +
          '<div class="relief-msg">3D RELIEF NOT LOADED — press HH-RELIEF or ΔZ-RELIEF.<br>three.js is fetched lazily on first open (payload discipline).</div>' +
        '</div>' +
        '<div class="relief-actions">' +
          '<button class="dos-btn" id="relief-hh">HH-RELIEF</button>' +
          '<button class="dos-btn" id="relief-dz">ΔZ-RELIEF</button>' +
          '<button class="dos-btn" id="relief-close">CLOSE 3D</button>' +
        '</div>' +
        '<div class="relief-src mono" id="relief-src"></div>' +
        '<div class="dsec-b"><p class="ep-cap mono">HEIGHT FIELD = NORMALIZED L-BAND BACKSCATTER — RADAR RELIEF, NOT A DEM. OrbitControls: drag to orbit, wheel to zoom.</p></div>' +
      '</div>' +

      '<div class="dsec"><div class="dsec-h mono">STRIP COVERAGE</div><div class="dsec-b">' + stripCornersHtml(c) + '</div></div>' +

      '<div class="dsec"><div class="dsec-h mono">PROVENANCE</div><div class="dsec-b">' + provenanceHtml(c) + '</div></div>';

    // findings rows -> finding dossier
    var fr = $('find-rows');
    if (fr) fr.addEventListener('click', function (ev) {
      var b = ev.target && ev.target.closest ? ev.target.closest('.f-row') : null;
      if (!b) return;
      var f = fs.filter(function (x) { return String(gv(x, 'id')) === b.getAttribute('data-finding'); })[0];
      if (f) selectFinding(c, f, true);
    });

    renderCaseSwipe(c);
    wireRelief(c);
    wireImgs(body);
  }

  /* ---- case-level swipe (composite pair) ---- */
  function swipeHtml(id0, url0, id1, url1, noteText) {
    var canSwipe = url0 && url1;
    var html = '';
    if (canSwipe) {
      html += '<div class="swipe" id="swipe-box" style="--x:50%">' +
        '<img data-fb class="wide" draggable="false" alt="' + esc(id1) + ' render — ' + esc(String(st.selCase && st.selCase.caseId != null ? st.selCase.caseId : '')) + '" src="' + esc(url1) + '">' +
        '<img data-fb class="swipe-before" draggable="false" alt="' + esc(id0) + ' render" src="' + esc(url0) + '">' +
        '<span class="swipe-tag t0">' + esc(id0) + '</span>' +
        '<span class="swipe-tag t1">' + esc(id1) + '</span>' +
        '<span class="swipe-line"></span><span class="swipe-grip"></span>' +
        '</div>' +
        '<input type="range" class="swipe-range" id="swipe-range" min="0" max="100" value="50" aria-label="Before/after wipe position (percent)">' +
        '<p class="swipe-note">' + esc(noteText) + ' Drag the divider (pointer or touch) — or use the slider, which is the keyboard-accessible control.</p>';
    } else {
      html += '<div class="img-missing wide">BEFORE/AFTER SWIPE UNAVAILABLE — ' +
        (url0 || url1 ? 'only one epoch present in manifest' : 'no case-level composite renders in manifest') + '</div>';
    }
    return html;
  }
  function wireSwipe(root) {
    var box = root.querySelector('#swipe-box');
    var rng = root.querySelector('#swipe-range');
    if (!box) return;
    function setX(pct) {
      pct = Math.max(0, Math.min(100, pct));
      box.style.setProperty('--x', pct + '%');
      if (rng) rng.value = String(Math.round(pct));
    }
    if (rng) rng.addEventListener('input', function () { box.style.setProperty('--x', this.value + '%'); });
    var dragging = false;
    box.addEventListener('pointerdown', function (e) {
      dragging = true;
      if (box.setPointerCapture) try { box.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
      var r = box.getBoundingClientRect();
      setX(((e.clientX - r.left) / r.width) * 100);
    });
    box.addEventListener('pointermove', function (e) {
      if (!dragging) return;
      var r = box.getBoundingClientRect();
      setX(((e.clientX - r.left) / r.width) * 100);
    });
    function stop() { dragging = false; }
    box.addEventListener('pointerup', stop);
    box.addEventListener('pointercancel', stop);
  }
  function renderCaseSwipe(c) {
    var host = $('case-swipe-host');
    if (!host) return;
    var rd = gv(c, 'renders') || {};
    var pr = gv(c, 'pair') || {};
    var id0 = 'T0 C' + (pr.t0Cycle != null ? pr.t0Cycle : '?');
    var id1 = 'T1 C' + (pr.t1Cycle != null ? pr.t1Cycle : '?');
    var u0 = assetUrl(rd.compT0), u1 = assetUrl(rd.compT1);
    var note = 'CASE-LEVEL COMPOSITE — full strip, not cropped to a finding.';
    if (u0 == null && u1 == null) {
      var hh0 = assetUrl(rd.hhT0), hh1 = assetUrl(rd.hhT1);
      if (hh0 && hh1) { u0 = hh0; u1 = hh1; note = 'CASE-LEVEL HH (no composite in manifest — HH shown).'; }
    }
    host.innerHTML = swipeHtml(id0, u0, id1, u1, note);
    wireSwipe(host);
  }

  /* ---- finding dossier ---- */
  function epochBarsHtml(f) {
    var ep = gv(f, 'epochPresence');
    if (!ep) return '<div class="f-sub dim" style="padding:2px 0 4px">no epochPresence series in manifest —</div>';
    var keys = Object.keys(ep).filter(function (k) { return num(ep[k]) != null; }).sort();
    if (!keys.length) return '<div class="f-sub dim" style="padding:2px 0 4px">epochPresence carries no numeric Z(HH) values —</div>';
    var vals = keys.map(function (k) { return ep[k]; });
    var posMax = 0, negMax = 0;
    vals.forEach(function (v) { if (v > posMax) posMax = v; if (-v > negMax) negMax = -v; });
    var W = 600, H = 96, top = 8, bot = 20, padL = 8, padR = 8;
    var plotH = H - top - bot;
    var n = keys.length;
    var step = (W - padL - padR) / n;
    var bw = Math.min(34, Math.max(3, step - 4));
    var zeroY = negMax > 0 ? top + plotH * (posMax / (posMax + negMax)) : top + plotH;
    var availPos = zeroY - top;        // vertical room above the zero line
    var availNeg = H - bot - zeroY;    // vertical room below the zero line
    var svg = '<svg class="ep-svg" role="img" aria-label="Z(HH) by cycle bar chart" ' +
      'viewBox="0 0 ' + W + ' ' + H + '" preserveAspectRatio="xMidYMid meet">';
    svg += '<line x1="' + padL + '" y1="' + zeroY + '" x2="' + (W - padR) + '" y2="' + zeroY +
      '" stroke="#1E293B" stroke-width="1"/>';
    var labelEvery = Math.ceil(n / 12);
    keys.forEach(function (k, i) {
      var v = ep[k];
      var x = padL + i * step + (step - bw) / 2;
      var y, hgt;
      if (v >= 0) {
        hgt = Math.max(1, posMax > 0 ? (v / posMax) * availPos : 1);
        y = zeroY - hgt;
      } else {
        hgt = Math.max(1, negMax > 0 ? (-v / negMax) * availNeg : 1);
        y = zeroY;
      }
      var col = v >= 0 ? '#F59E0B' : '#F43F5E';
      svg += '<rect x="' + x.toFixed(1) + '" y="' + y.toFixed(1) + '" width="' + bw.toFixed(1) +
        '" height="' + hgt.toFixed(1) + '" fill="' + col + '"><title>cycle ' + esc(k) +
        ' · Z(HH) ' + esc(String(v)) + '</title></rect>';
      if (i % labelEvery === 0 || i === n - 1) {
        svg += '<text x="' + (x + bw / 2).toFixed(1) + '" y="' + (H - 6) + '" fill="#94A3B8" ' +
          'font-size="9" text-anchor="middle" font-family="JetBrains Mono,monospace">' + esc(k) + '</text>';
      }
    });
    svg += '</svg>';
    return '<div class="ep-wrap">' + svg + '</div>' +
      '<p class="ep-cap mono">epochPresence — Z(HH) per cycle, values straight from the manifest (' + n + ' epochs' +
      (negMax > 0 ? ' · negative bars = below-reference return' : '') + ').</p>';
  }
  function hypothesesHtml(f) {
    var cl = gv(f, 'classification') || {};
    var hs = gv(cl, 'hypotheses');
    if (!hs || !hs.length) return '<div class="f-sub dim" style="padding:2px 0 4px">no ranked hypotheses in manifest —</div>';
    var list = hs.slice().sort(function (a, b) { return (num(a.rank) != null ? a.rank : 99) - (num(b.rank) != null ? b.rank : 99); });
    var html = '';
    list.forEach(function (h) {
      html += '<div class="hyp">' +
        '<div class="hyp-top"><span class="hyp-rank">#' + esc(String(gv(h, 'rank') != null ? h.rank : '—')) + '</span>' +
        '<span class="hyp-label">' + esc(gv(h, 'label') || '—') + '</span>' +
        '<span class="badge ' + confidenceCls(h.likelihood) + '">' + esc(String(gv(h, 'likelihood') || '—')) + '</span></div>' +
        (h.reasoning != null ? '<p class="hyp-why">' + esc(h.reasoning) + '</p>' : '') +
        '</div>';
    });
    return html;
  }
  function tabPanelHtml(c, f) {
    var rd = gv(c, 'renders') || {};
    var pr = gv(c, 'pair') || {};
    var cid = gv(c, 'caseId') != null ? String(c.caseId) : '';
    function fig(url, cap) {
      return '<figure class="panel">' +
        (url ? '<img data-fb loading="lazy" class="wide" alt="' + esc(cap) + ' — ' + esc(cid) + '" src="' + esc(url) + '">' :
          '<div class="img-missing wide">ARTIFACT URL NOT PRESENT IN MANIFEST — ' + esc(cap) + '</div>') +
        '<figcaption class="mono">' + esc(cap) + '</figcaption></figure>';
    }
    function pairHtml(prefix, a0, a1) {
      var cap0 = prefix + ' · T0 — CYCLE ' + fmt(pr.t0Cycle) + ' · ' + fmt(pr.t0Date);
      var cap1 = prefix + ' · T1 — CYCLE ' + fmt(pr.t1Cycle) + ' · ' + fmt(pr.t1Date);
      return '<div class="renders">' + fig(assetUrl(a0), cap0) + fig(assetUrl(a1), cap1) + '</div>';
    }
    var t = st.tab;
    if (t === 'HH') return pairHtml('HH', rd.hhT0, rd.hhT1);
    if (t === 'HV') return pairHtml('HV', rd.hvT0, rd.hvT1);
    if (t === 'COMPOSITE') return pairHtml('COMPOSITE', rd.compT0, rd.compT1);
    return '<div class="renders single">' +
      fig(assetUrl(rd.dzMap), 'ΔZ FINDINGS MAP — structural-change candidates over the pair window') + '</div>';
  }
  function cropHtml(c, f) {
    var rd = gv(c, 'renders') || {};
    var pr = gv(c, 'pair') || {};
    var fid = gv(f, 'id');
    // v2 wiring: crops live ON THE FINDING (f.crops = {t0, t1}); the legacy
    // renders.crops[fid] lookup never matched and silently fell back to the
    // case composite — fixed, per-finding crops now drive the swipe.
    var crop = gv(f, 'crops') || (gv(rd, 'crops') || {})[fid != null ? fid : ''] || null;
    var u0, u1, note;
    if (crop && (crop.t0 || crop.t1)) {
      u0 = assetUrl(crop.t0); u1 = assetUrl(crop.t1);
      note = 'PER-FINDING CROP ' + (fid != null ? String(fid) : '') + ' — window sliced from the epoch renders around this finding.';
    } else if (rd.compT0 || rd.compT1) {
      u0 = assetUrl(rd.compT0); u1 = assetUrl(rd.compT1);
      note = 'NO PER-FINDING CROP FOR ' + (fid != null ? String(fid) : 'THIS FINDING') + ' — CASE-LEVEL COMPOSITE SHOWN (full strip, not cropped to this finding).';
    } else {
      return '<div class="img-missing wide">NO CROP AND NO CASE-LEVEL COMPOSITE IN MANIFEST — before/after swipe unavailable (honest empty state)</div>' +
        '<p class="swipe-note">The render generator attaches crops keyed by finding id (findings[].crops.t0/.t1).</p>';
    }
    var id0 = 'BEFORE T0 · ' + (pr.t0Date || fmt(pr.t0Cycle));
    var id1 = 'AFTER T1 · ' + (pr.t1Date || fmt(pr.t1Cycle));
    var html = swipeHtml(id0, u0, id1, u1, note);
    return html;
  }
  function renderFindingDossier(c, f) {
    disposeRelief();
    var cid = gv(c, 'caseId') != null ? String(c.caseId) : '—';
    var fid = gv(f, 'id') != null ? String(f.id) : '—';
    dosHead('FINDING ' + fid + ' · CASE ' + cid, '← CASE ' + cid);
    var body = $('dossier-body');
    if (!body) return;
    var cl = gv(f, 'classification') || {};
    var tabs = [
      ['HH', 'HH'], ['HV', 'HV'], ['COMPOSITE', 'COMPOSITE'], ['DZ', 'ΔZ MAP']
    ];
    var tabBtns = tabs.map(function (t) {
      return '<button class="tab mono" role="tab" id="tab-' + t[0] + '" data-tab="' + t[0] +
        '" aria-selected="' + (st.tab === t[0] ? 'true' : 'false') + '" aria-controls="tab-panels">' +
        esc(t[1]) + '</button>';
    }).join('');
    body.innerHTML =
      '<div class="dsec"><div class="dsec-b">' +
        '<div style="display:flex;flex-wrap:wrap;gap:6px;align-items:center">' +
          '<span class="badge b-case">FINDING</span>' +
          '<span class="badge">' + esc(gv(cl, 'primary') || '—') + '</span>' +
          '<span class="badge ' + confidenceCls(cl.confidence) + '">' +
            esc(String(gv(cl, 'confidence') || '—')) +
            (num(cl.confidencePct) != null ? ' · ' + cl.confidencePct + '%' : '') + '</span>' +
        '</div>' +
        '<p class="ep-cap mono">classification + confidence come from the manifest verbatim — the console never re-grades a finding.</p>' +
      '</div></div>' +

      '<div class="dsec"><div class="dsec-h mono">METRICS</div><div class="dsec-b"><dl class="kv">' +
        kvRow('id', esc(fid)) +
        kvRow('lat / lon', coord(f.lat) + ', ' + coord(f.lon)) +
        kvRow('area', fmt(gv(f, 'areaM2'), ' m²')) +
        kvRow('pixels@100m', fmt(gv(f, 'pixels100m'))) +
        kvRow('ΔHH', fmt(gv(f, 'dHHdBTrue'), ' dB')) +
        kvRow('ΔCPR', fmt(gv(f, 'dCPRdBTrue'), ' dB')) +
        kvRow('Z struct', fmt(gv(f, 'zStruct'))) +
      '</dl></div></div>' +

      '<div class="dsec"><div class="dsec-h mono">EPOCH PRESENCE — Z(HH) BY CYCLE</div><div class="dsec-b">' +
        epochBarsHtml(f) + '</div></div>' +

      (function () {
        var vf = gv(f, 'visionAudit') || null;
        if (!vf) return '';
        return '<div class="dsec"><div class="dsec-h mono">VISION AUDIT (MODEL QA)</div><div class="dsec-b">' +
          '<div class="hyp"><div class="hyp-top"><span class="hyp-rank">VA</span>' +
          '<span class="hyp-label">' + esc(String(vf.verdict || '—')) + '</span></div>' +
          (vf.reason != null ? '<p class="hyp-why">' + esc(vf.reason) + '</p>' : '') +
          '<p class="ep-cap mono">model judgment on the real T0/T1 crops — QA layer only, the deterministic classification is never re-graded</p></div></div></div>';
      })() +

      '<div class="dsec"><div class="dsec-h mono">CLASSIFICATION — WHAT IT COULD BE</div><div class="dsec-b">' +
        hypothesesHtml(f) + '</div></div>' +

      '<div class="dsec"><div class="dsec-h mono">BEFORE / AFTER — DRAGGABLE SWIPE</div><div class="dsec-b" id="f-swipe-host">' +
        cropHtml(c, f) + '</div></div>' +

      '<div class="dsec"><div class="dsec-h mono">RENDER TABS — CASE-LEVEL VIEWS</div>' +
        '<div class="tabs mono" role="tablist" aria-label="Render views">' + tabBtns + '</div>' +
        '<div class="dsec-b" id="tab-panels">' + tabPanelHtml(c, f) + '</div>' +
      '</div>' +

      '<div class="dsec"><div class="dsec-h mono">PROVENANCE</div><div class="dsec-b">' + provenanceHtml(c) + '</div></div>';

    // tabs
    body.querySelectorAll('.tab').forEach(function (b) {
      b.addEventListener('click', function () { setTab(c, f, b.getAttribute('data-tab')); });
      b.addEventListener('keydown', function (e) {
        if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
        e.preventDefault();
        var order = ['HH', 'HV', 'COMPOSITE', 'DZ'];
        var i = order.indexOf(st.tab);
        var nxt = order[(i + (e.key === 'ArrowRight' ? 1 : order.length - 1)) % order.length];
        setTab(c, f, nxt);
        var nb = $('tab-' + nxt); if (nb) nb.focus();
      });
    });
    wireSwipe(body);
    wireImgs(body);
  }
  function setTab(c, f, t) {
    st.tab = t;
    var panels = $('tab-panels');
    if (panels) panels.innerHTML = tabPanelHtml(c, f);
    document.querySelectorAll('.tab').forEach(function (b) {
      b.setAttribute('aria-selected', b.getAttribute('data-tab') === t ? 'true' : 'false');
    });
    wireImgs(panels);
  }

  /* ============ SELECTION ============ */
  function highlightCase(c) {
    resetCaseMarkerStyles();
    var cid = gv(c, 'caseId') != null ? String(c.caseId) : null;
    if (cid && st.caseMarkers[cid]) {
      st.caseMarkers[cid].setStyle({ weight: 2.6, fillOpacity: 0.8 });
      if (st.map) st.caseMarkers[cid].openTooltip();
    }
  }
  function highlightFinding(f) {
    resetFindingMarkerStyles();
    var fid = gv(f, 'id') != null ? String(f.id) : null;
    if (fid && st.findMarkers[fid]) st.findMarkers[fid].setStyle({ radius: 8, weight: 2.4 });
  }
  function selectCase(c, fly) {
    pauseLive();
    st.selCase = c; st.selFinding = null;
    resetFindingMarkerStyles();
    highlightCase(c);
    rebuildFindingMarkers();
    renderSidebarCases();
    renderCaseDossier(c);
    if (fly && st.map) {
      var fs = findingList(c);
      if (fs.length) {
        var b = L.latLngBounds(fs.map(function (f) { return [f.lat, f.lon]; }));
        st.map.flyToBounds(b.pad(0.25), { duration: 0.7 });
      } else {
        var ctr = caseCenterArr(c);
        if (ctr) st.map.flyTo(ctr, Math.max(st.map.getZoom(), 9));
      }
    }
    scrollDossierIntoView();
  }
  function selectFinding(c, f, fly) {
    pauseLive();
    if (st.selCase !== c) { st.selCase = c; rebuildFindingMarkers(); renderSidebarCases(); }
    st.selFinding = f;
    highlightCase(c);
    highlightFinding(f);
    renderFindingDossier(c, f);
    if (fly && st.map) st.map.panTo([f.lat, f.lon]);
    scrollDossierIntoView();
  }
  function scrollDossierIntoView() {
    if (window.matchMedia && window.matchMedia('(max-width: 768px)').matches) {
      var d = $('dossier');
      if (d && d.scrollIntoView) d.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }

  /* ============ 3D RADAR RELIEF (lazy three.js, full dispose) ============ */
  var relief = {
    lib: null, renderer: null, scene: null, cam: null, ctrl: null,
    raf: 0, ro: null, mode: null, mesh: null, texArr: [], busy: false
  };
  function webglOK() {
    try {
      var t = document.createElement('canvas');
      return !!(window.WebGLRenderingContext && (t.getContext('webgl2') || t.getContext('webgl')));
    } catch (e) { return false; }
  }
  function reliefMsg(lines) {
    var vp = $('relief-vp');
    if (vp) vp.innerHTML = '<div class="relief-msg">' + lines.map(esc).join('<br>') + '</div>';
  }
  function disposeRelief() {
    if (relief.raf) { cancelAnimationFrame(relief.raf); relief.raf = 0; }
    if (relief.ro) { relief.ro.disconnect(); relief.ro = null; }
    if (relief.ctrl) { relief.ctrl.dispose(); relief.ctrl = null; }
    if (relief.mesh) {
      if (relief.mesh.geometry && relief.mesh.geometry.dispose) relief.mesh.geometry.dispose();
      if (relief.mesh.material && relief.mesh.material.dispose) relief.mesh.material.dispose();
      relief.mesh = null;
    }
    relief.texArr.forEach(function (t) { if (t && t.dispose) t.dispose(); });
    relief.texArr = [];
    if (relief.renderer) {
      relief.renderer.dispose();
      if (relief.renderer.domElement && relief.renderer.domElement.parentNode) {
        relief.renderer.domElement.parentNode.removeChild(relief.renderer.domElement);
      }
      relief.renderer = null;
    }
    relief.scene = null; relief.cam = null; relief.mode = null;
    var src = $('relief-src'); if (src) src.textContent = '';
  }
  function loadThree() {
    if (relief.lib) return Promise.resolve(relief.lib);
    return Promise.all([import('three'), import('three/addons/controls/OrbitControls.js')])
      .then(function (mods) {
        relief.lib = { THREE: mods[0], OrbitControls: mods[1].OrbitControls };
        return relief.lib;
      });
  }
  function reliefFrame() {
    if (!relief.renderer || !relief.scene) return;
    if (relief.ctrl && relief.ctrl.update) relief.ctrl.update();
    relief.renderer.render(relief.scene, relief.cam);
    relief.raf = requestAnimationFrame(reliefFrame);
  }
  function openRelief(mode) {
    var c = st.selCase;
    var vp = $('relief-vp');
    if (!vp || !c) return;
    pauseLive();
    var rd = gv(c, 'renders') || {};
    var hh = assetUrl(rd.reliefHH), dz = assetUrl(rd.reliefDZ), tex = assetUrl(rd.reliefTex);
    var url = mode === 'DZ' ? dz : hh;
    var prevMode = relief.mode;
    relief.mode = mode;
    var src = $('relief-src');
    if (src) {
      src.textContent = 'MODE ' + (mode === 'DZ' ? 'ΔZ-RELIEF' : 'HH-RELIEF') +
        ' · heightmap ' + (url ? base(url) : '—') +
        (mode !== 'DZ' && tex ? ' · texture ' + base(tex) : '') +
        ' — artifacts named by the render manifest';
    }
    if (!url) {
      disposeRelief();
      reliefMsg(['NO ' + (mode === 'DZ' ? 'relief_dz_heightmap' : 'relief_hh_heightmap') + ' IN MANIFEST FOR THIS CASE',
        'artifact not generated yet — honest empty state, nothing substituted']);
      return;
    }
    if (!webglOK()) {
      disposeRelief();
      reliefMsg(['WEBGL UNAVAILABLE ON THIS DEVICE/PROFILE',
        '3D radar relief cannot render — HH/HV/COMPOSITE/ΔZ PNG tabs remain available']);
      return;
    }
    if (relief.renderer && prevMode === mode && relief.mesh) { return; } // already showing
    reliefMsg(['LOADING THREE.JS r160 MODULE — lazy first-open fetch…']);
    relief.busy = true;
    loadThree().then(function (lib) {
      relief.busy = false;
      if (!st.selCase || st.selCase !== c) return; // dossier moved on
      buildReliefScene(lib, c, mode, url, tex, vp);
    }).catch(function () {
      relief.busy = false;
      disposeRelief();
      reliefMsg(['3D LIBRARY FAILED TO LOAD (three.js CDN unreachable or import maps unsupported)',
        'PNG render tabs and all dossiers remain fully functional']);
    });
  }
  function buildReliefScene(lib, c, mode, heightUrl, texUrl, vp) {
    var THREE = lib.THREE, OrbitControls = lib.OrbitControls;
    disposeRelief();
    relief.mode = mode; // disposeRelief nulls it — restore so the texture guard below works
    var src = $('relief-src');
    if (src) {
      src.textContent = 'MODE ' + (mode === 'DZ' ? 'ΔZ-RELIEF' : 'HH-RELIEF') +
        ' · heightmap ' + base(heightUrl) +
        (mode !== 'DZ' && texUrl && texUrl !== heightUrl ? ' · texture ' + base(texUrl) : '') +
        ' — artifacts named by the render manifest';
    }
    var w = vp.clientWidth || 320, hgt = vp.clientHeight || 280;
    var renderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true });
    } catch (e) {
      reliefMsg(['WEBGL CONTEXT CREATION FAILED — 3D relief unavailable here']);
      return;
    }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(w, hgt);
    vp.innerHTML = '';
    vp.appendChild(renderer.domElement);
    relief.renderer = renderer;

    var scene = new THREE.Scene();
    scene.background = new THREE.Color(0x020617);
    relief.scene = scene;
    var cam = new THREE.PerspectiveCamera(50, w / hgt, 0.1, 200);
    cam.position.set(11, 9, 12);
    relief.cam = cam;
    var ctrl = new OrbitControls(cam, renderer.domElement);
    ctrl.enableDamping = true; ctrl.dampingFactor = 0.08;
    ctrl.minDistance = 4; ctrl.maxDistance = 60;
    ctrl.maxPolarAngle = Math.PI * 0.92;
    relief.ctrl = ctrl;

    scene.add(new THREE.AmbientLight(0xffffff, 0.55));
    var sun = new THREE.DirectionalLight(0xffffff, 1.15);
    sun.position.set(6, 10, 4);
    scene.add(sun);

    var loader = new THREE.TextureLoader();
    loader.setCrossOrigin('anonymous');
    function loadTex(u) {
      return new Promise(function (res, rej) { loader.load(u, res, undefined, rej); });
    }
    var jobs = [loadTex(heightUrl)];
    if (texUrl && texUrl !== heightUrl) jobs.push(loadTex(texUrl));
    Promise.all(jobs).then(function (texs) {
      if (!relief.renderer || relief.mode == null) { texs.forEach(function (t) { t.dispose(); }); return; }
      var heightTex = texs[0];
      var mapTex = texs[1] || texs[0];
      heightTex.colorSpace = THREE.NoColorSpace;
      mapTex.colorSpace = THREE.SRGBColorSpace;
      relief.texArr = texs;
      var geo = new THREE.PlaneGeometry(12, 12, 180, 180);
      var mat = new THREE.MeshStandardMaterial({
        map: mapTex,
        displacementMap: heightTex,
        displacementScale: 3.4,
        displacementBias: -1.2,
        flatShading: true,
        metalness: 0, roughness: 1
      });
      var mesh = new THREE.Mesh(geo, mat);
      mesh.rotation.x = -Math.PI / 2;
      scene.add(mesh);
      relief.mesh = mesh;
      relief.ro = new ResizeObserver(function () {
        if (!relief.renderer || !vp.isConnected) return;
        var nw = vp.clientWidth || w, nh = vp.clientHeight || hgt;
        relief.cam.aspect = nw / nh;
        relief.cam.updateProjectionMatrix();
        relief.renderer.setSize(nw, nh);
      });
      relief.ro.observe(vp);
      relief.raf = requestAnimationFrame(reliefFrame);
    }).catch(function () {
      disposeRelief();
      reliefMsg(['RELIEF ARTIFACT FAILED TO LOAD — ' + base(heightUrl),
        'URL recorded in the provenance line below; PNG render tabs remain available']);
    });
  }
  function wireRelief(c) {
    var bh = $('relief-hh'), bd = $('relief-dz'), bc = $('relief-close');
    if (bh) bh.addEventListener('click', function () { openRelief('HH'); });
    if (bd) bd.addEventListener('click', function () { openRelief('DZ'); });
    if (bc) bc.addEventListener('click', function () { disposeRelief(); reliefMsg(['3D VIEW CLOSED — GPU resources disposed']); });
  }

  /* ============ LIVE MODE ============ */
  function liveStatus() { return $('live-status'); }
  function liveBuildList() {
    var list = [];
    casesInScope().forEach(function (c) {
      findingList(c).forEach(function (f) { list.push({ c: c, f: f }); });
    });
    return list;
  }
  function pauseLive() {
    if (!st.live.on) return;
    st.live.on = false;
    if (st.live.timer) { clearTimeout(st.live.timer); st.live.timer = null; }
    syncLiveButton();
  }
  function setLive(on) {
    if (on) {
      st.live.list = liveBuildList();
      if (!st.live.list.length) return;
      st.live.on = true;
      if (st.live.idx < 0 || st.live.idx >= st.live.list.length) st.live.idx = -1;
      syncLiveButton();
      liveStep();
    } else {
      pauseLive();
    }
  }
  function liveStep() {
    if (!st.live.on) return;
    st.live.idx = (st.live.idx + 1) % st.live.list.length;
    var item = st.live.list[st.live.idx];
    // live advances without pausing itself
    st.selCase = item.c; st.selFinding = item.f;
    if (st.caseMarkers[String(gv(item.c, 'caseId'))] == null || !casesInScope().some(function (x) { return x === item.c; })) {
      // case outside current scope selection markers — rebuild
      rebuildCaseMarkers();
    }
    highlightCase(item.c);
    rebuildFindingMarkers();
    highlightFinding(item.f);
    renderSidebarCases();
    renderFindingDossier(item.c, item.f);
    if (st.map) st.map.panTo([item.f.lat, item.f.lon]);
    var reg = liveStatus();
    if (reg) {
      reg.textContent = 'LIVE — finding ' + (st.live.idx + 1) + ' of ' + st.live.list.length +
        ': ' + (gv(item.f, 'id') != null ? item.f.id : '—') + ' (' + (gv(item.c, 'caseId') != null ? item.c.caseId : '—') + ')';
    }
    var sl = $('stats-live');
    if (sl) sl.classList.add('on');
    if (st.live.timer) clearTimeout(st.live.timer);
    st.live.timer = setTimeout(liveStep, 4000);
  }
  function syncLiveButton() {
    var b = $('live-btn');
    if (!b) return;
    var has = liveBuildList().length > 0;
    b.disabled = !has;
    b.setAttribute('aria-pressed', st.live.on ? 'true' : 'false');
    var label = b.querySelector('.live-label');
    if (label) label.textContent = st.live.on ? 'LIVE · CYCLING' : 'LIVE';
    b.title = st.live.on ? 'Pause the auto-cycling (space)' :
      (has ? 'Auto-cycle findings, 4 s each (space)' :
        'No findings in manifest — nothing to cycle yet');
    var sl = $('stats-live');
    if (sl && !st.live.on) sl.classList.remove('on');
  }

  /* ============ STATS BAR ============ */
  function renderStats() {
    var el = $('stats');
    if (!el) return;
    var nSec = zones.length;
    var nCases = cases.length;
    var nFind = 0, area = 0, hasArea = false;
    cases.forEach(function (c) {
      nFind += (gv(c, 'findings') || []).length;
      var a = num(gv(c, 'flaggedAreaTotalM2'));
      if (a != null) { area += a; hasArea = true; }
    });
    var ready = (S && S.totals && S.totals.ready_pairs != null) ? S.totals.ready_pairs
      : zones.reduce(function (a, z) { return a + (num(z.readyPairs) || 0); }, 0);
    var html =
      '<span class="st">SECTORS <b>' + fmt(nSec) + '</b></span>' +
      '<span class="st">CASES <b>' + fmt(nCases) + '</b></span>' +
      '<span class="st">FINDINGS <b>' + fmt(nFind) + '</b></span>' +
      '<span class="st">FLAGGED AREA <b>' + (hasArea ? fmt(Math.round(area * 100) / 100, ' m²') : '—') + '</b></span>' +
      '<span class="st">CATALOG READY PAIRS <b>' + fmt(ready) + '</b></span>';
    if (!nCases) html += '<span class="st-await mono">AWAITING REAL PROCESSING PASS — 0 CASES IN MANIFEST</span>';
    if (st.sector !== 'ALL') {
      var z = zoneById(st.sector);
      var scopeCases = casesInScope();
      var sf = 0; scopeCases.forEach(function (cs) { sf += (gv(cs, 'findings') || []).length; });
      html += '<span class="st st-scope mono">SCOPE ' + esc(z ? z.name : st.sector) +
        ' — ' + scopeCases.length + ' CASES · ' + sf + ' FINDINGS</span>';
    }
    el.innerHTML = html;
  }

  /* ============ BOOT ============ */
  function boot() {
    // topbar pills
    var pillV = $('pill-version');
    if (pillV) pillV.textContent = 'RENDERS ' + (R ? (gv(R, 'version') || '—') : 'NOT ATTACHED');
    var pillG = $('pill-generated');
    if (pillG) pillG.textContent = 'GENERATED ' + (R ? fmtUtc(gv(R, 'generatedUtc')) : '—');

    renderSectors();
    renderSidebarCases();
    renderStats();
    renderDossierIdle();
    initMap();

    // live toggle
    var lb = $('live-btn');
    if (lb) {
      lb.addEventListener('click', function () { setLive(!st.live.on); });
      syncLiveButton();
    }
    // keyboard: space toggles LIVE (when not on an interactive control)
    document.addEventListener('keydown', function (e) {
      var isSpace = e.key === ' ' || e.code === 'Space';
      if (isSpace) {
        var t = e.target;
        if (t && t.closest && t.closest('button,a,input,select,textarea,[role="tab"],[contenteditable="true"]')) return;
        e.preventDefault();
        setLive(!st.live.on);
        return;
      }
      if (e.key === 'Escape') {
        if (st.selFinding) { st.selFinding = null; if (st.selCase) renderCaseDossier(st.selCase); }
        else if (st.selCase) { st.selCase = null; renderSidebarCases(); rebuildFindingMarkers(); renderStats(); renderDossierIdle(); }
      }
    });

    if (!window.L && $('map-note')) {
      // note already set by initMap; keep stats honest
    }
    updateMapNote();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
