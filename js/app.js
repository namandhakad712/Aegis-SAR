/* AEGIS EVIDENCE ARCHIVE — map-first app v3.
   Every rendered value comes from window.AEGIS_MANIFEST and
   window.AEGIS_BORDER (real processed NISAR artifacts + live CMR).
   Missing fields render as em dash. No synthetic fallbacks. */
(function () {
  'use strict';

  var M = window.AEGIS_MANIFEST;
  var B = window.AEGIS_BORDER;
  var S = window.AEGIS_SWEEP;   // SWEEP V4 layer (12 zones, geofence badges)
  var P = window.AEGIS_PIPELINE; // sequential pipeline S0-S9 manifest

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function fmt(v, unit) {
    if (v == null || (typeof v === 'number' && !isFinite(v))) return '—';
    if (typeof v === 'number') {
      var s = v.toLocaleString('en-US');
      return unit ? s + unit : s;
    }
    return esc(v) + (unit ? esc(unit) : '');
  }
  function $(id) { return document.getElementById(id); }

  /* ---------------- geometry helpers (real coordinates only) ---------------- */
  function caseClusters(c) {
    return (c.flaggedClusters || []).filter(function (k) {
      return k && isFinite(k.lat) && isFinite(k.lon);
    });
  }
  function caseBounds(c) {
    var pts = caseClusters(c);
    if (!pts.length) return null;
    var lats = pts.map(function (p) { return p.lat; });
    var lons = pts.map(function (p) { return p.lon; });
    return [[Math.min.apply(null, lats), Math.min.apply(null, lons)],
            [Math.max.apply(null, lats), Math.max.apply(null, lons)]];
  }
  function caseCenter(c) {
    var b = caseBounds(c);
    if (!b) return null;
    return [(b[0][0] + b[1][0]) / 2, (b[0][1] + b[1][1]) / 2];
  }
  function isConfounder(c) {
    return (c.caseClass === 'RIVERINE_CONFOUNDER_LIBRARY') ||
           (c.geoVerdict && c.geoVerdict.in_country && c.geoVerdict.in_country !== 'INDIA');
  }
  function parseZoneBbox(s) {
    var v = String(s || '').split(',').map(Number);
    if (v.length !== 4 || v.some(function (n) { return !isFinite(n); })) return null;
    return [[v[1], v[0]], [v[3], v[2]]]; // W,S,E,N -> leaflet [[S,W],[N,E]]
  }

  /* ---------------- palette ---------------- */
  var PAL = {
    pair: '#F59E0B', conf: '#10B981', pend: '#FACC15',
    confounder: '#A78BFA', danger: '#F43F5E', india: '#334155'
  };

  /* ---------------- MAP ---------------- */
  var map = null;
  var borderLayer = null;
  var sweepLayer = null;

  function initMap() {
    if (!window.L) { $('map-note').textContent = 'MAP LIBRARY UNAVAILABLE — case files below remain fully viewable.'; return; }
    map = L.map('map', { scrollWheelZoom: !L.Browser.mobile, zoomControl: true });
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 17, attribution: '&copy; OpenStreetMap contributors'
    }).addTo(map);

    L.rectangle([[6.5, 68.0], [37.5, 97.5]], {
      color: PAL.india, weight: 1, fill: false, dashArray: '2 6', interactive: false
    }).addTo(map);

    var seen = false;
    (M.cases || []).forEach(function (c) {
      var b = caseBounds(c);
      if (!b) return;
      seen = true;
      var conf = isConfounder(c);
      var color = conf ? PAL.confounder : (c.caseType === 'DUAL_PERIOD_PERSISTENCE_RELOCK' ? PAL.conf : PAL.pair);
      var area = c.flaggedAreaTotalM2;
      var n = c.flaggedCount != null ? c.flaggedCount : c.confirmedCount;

      L.rectangle(b, { color: color, weight: 1.6, fillOpacity: 0.06, fillColor: color })
        .addTo(map)
        .bindPopup(casePopup(c, color))
        .bindTooltip((conf ? 'CONFOUNDER · ' : 'CASE · ') + fmt(n) + ' clusters · ' + fmt(area, ' m²'), {
          permanent: true, direction: 'top', className: 'case-tag', offset: [0, -4]
        });

      // cluster markers sized by real flagged area
      caseClusters(c).forEach(function (k) {
        var r = Math.max(3, Math.min(14, 3 + Math.sqrt(k.area_m2 || 0) / 24));
        L.circleMarker([k.lat, k.lon], {
          radius: r, color: conf ? PAL.confounder : PAL.pend, weight: 1,
          fillOpacity: 0.8, fillColor: conf ? PAL.confounder : PAL.pend
        }).addTo(map).bindPopup(clusterPopup(c, k));
      });
    });

    // border inventory layer (real CMR tasking extents)
    borderLayer = L.layerGroup();
    var zoneRects = [];
    ((B && B.zones) || []).forEach(function (z) {
      var bb = parseZoneBbox(z.bbox);
      if (!bb) return;
      var rect = L.rectangle(bb, {
        color: z.color, weight: 1.4, dashArray: '6 5', fillOpacity: 0.03, fillColor: z.color
      }).bindPopup(zonePopup(z));
      rect.bindTooltip(z.name + ' · ' + fmt(z.granuleCount) + ' GRANULES · ' +
        fmt((z.readyPairs || []).length) + ' READY PAIRS', {
          permanent: true, direction: 'center', className: 'zone-tag'
        });
      borderLayer.addLayer(rect);
      zoneRects.push(bb);
    });
    if (zoneRects.length) map.fitBounds(L.latLngBounds(zoneRects).pad(0.15));
    else map.fitBounds([[6.5, 68.0], [37.5, 97.5]]);

    var cb = $('layer-border');
    if (cb) cb.addEventListener('change', function () {
      if (this.checked) borderLayer.addTo(map); else map.removeLayer(borderLayer);
    });
    if (cb && cb.checked) borderLayer.addTo(map);

    // SWEEP V4 layer (12 tasking-bbox zones, real counts + geofence badges)
    var sweepZones = (S && S.zones) || [];
    if (sweepZones.length) {
      sweepLayer = L.layerGroup();
      var st = S.style || { color: '#94A3B8', dashArray: '4 3', weight: 1.2, fillOpacity: 0.04 };
      sweepZones.forEach(function (z) {
        if (!z.bbox || z.bbox.length !== 4) return;
        var bb = [[z.bbox[1], z.bbox[0]], [z.bbox[3], z.bbox[2]]];
        var rect = L.rectangle(bb, {
          color: z.color || st.color, weight: st.weight, dashArray: st.dashArray,
          fillOpacity: st.fillOpacity, fillColor: z.color || st.color
        }).bindPopup(sweepPopup(z));
        rect.bindTooltip('SWEEP V4 · ' + z.name + ' · ' + fmt(z.gcovCount + z.gunwCount) +
          ' GRANULES · ' + fmt(z.readyPairs) + ' READY PAIRS', {
            direction: 'center', className: 'sweep-tag'
          });
        sweepLayer.addLayer(rect);
      });
      var scb = $('layer-sweep');
      if (scb) scb.addEventListener('change', function () {
        if (this.checked) sweepLayer.addTo(map); else map.removeLayer(sweepLayer);
      });
      if (scb && scb.checked) sweepLayer.addTo(map);
    }

    $('map-note').textContent = seen
      ? 'DASHED SLATE = INDIA EXTENT · RECTANGLES = CASE AOI · CIRCLE SIZE = REAL FLAGGED AREA · CLICK A RECTANGLE TO OPEN ITS CASE FILE'
      : 'NO CASES YET — MAP SHOWS MONITORED EXTENTS.';
  }

  function casePopup(c, color) {
    var conf = isConfounder(c);
    var ctr = caseCenter(c);
    return '<div style="min-width:230px">' +
      '<div style="font-family:\'JetBrains Mono\',monospace;font-size:10px;letter-spacing:.06em;color:' + color + '">' + esc(c.caseType || 'CASE') + '</div>' +
      '<div style="font-weight:600;font-size:13px;margin:2px 0">' + esc(c.id) + '</div>' +
      '<div style="font-size:11px;color:#94A3B8">' + esc(c.region || '—') + '</div>' +
      (ctr ? '<div style="font-size:10px;font-family:\'JetBrains Mono\',monospace;color:#94A3B8;margin-top:2px">' +
        ctr[0].toFixed(4) + ' N, ' + ctr[1].toFixed(4) + ' E</div>' : '') +
      (conf ? '<div style="font-size:10px;color:#A78BFA;margin-top:4px">OUT-OF-COUNTRY RIVERINE CONFOUNDER — gate-calibration library, NOT a border finding.</div>' : '') +
      '<div style="font-size:11px;margin-top:6px">Candidates: <b>' + fmt(c.flaggedCount != null ? c.flaggedCount : c.confirmedCount) + '</b> · Flagged area: <b>' + fmt(c.flaggedAreaTotalM2, ' m²') + '</b></div>' +
      '<button class="open-case-btn" data-case="' + esc(c.id) + '" style="margin-top:8px;font-family:\'JetBrains Mono\',monospace;font-size:10px;background:#0F172A;color:#F1F5F9;border:1px solid ' + color + ';padding:5px 10px;cursor:pointer;letter-spacing:.06em">OPEN CASE FILE ↓</button>' +
      '</div>';
  }

  function zonePopup(z) {
    var rp = (z.readyPairs || []).slice(0, 6).map(function (p) {
      return '<div style="font-size:10px;font-family:\'JetBrains Mono\',monospace;margin-top:3px">' +
        '<b>' + esc(p.key) + '</b> · cycles ' + esc(p.cycles.join(', ')) +
        ' · ' + esc(p.dates[0] || '—') + ' → ' + esc(p.dates[p.dates.length - 1] || '—') + '</div>';
    }).join('');
    return '<div style="min-width:250px">' +
      '<div style="font-family:\'JetBrains Mono\',monospace;font-size:10px;letter-spacing:.06em;color:' + z.color + '">BORDER TASKING ZONE</div>' +
      '<div style="font-weight:600;font-size:13px;margin:2px 0">' + esc(z.name) + '</div>' +
      '<div style="font-size:11px;color:#94A3B8">' + esc(z.desc) + '</div>' +
      '<div style="font-size:11px;margin-top:6px">GCOV: <b>' + fmt(z.collections && z.collections.GCOV ? z.collections.GCOV.kept : null) + '</b> · GUNW pairs: <b>' + fmt((z.gunwPairs || []).length) + '</b> · Ready revisit pairs: <b>' + fmt((z.readyPairs || []).length) + '</b></div>' +
      (rp ? '<div style="margin-top:6px;font-size:9px;color:#94A3B8;letter-spacing:.05em">READY PAIR COMBOS (frame/dir/seg):</div>' + rp : '') +
      '<div style="font-size:9px;color:#94A3B8;margin-top:8px;border-top:1px dashed #1E293B;padding-top:6px">PAIR FETCH+PROCESS AWAIT EARTHDATA AUTH (URS 401) — catalog evidence is REAL, downloads are queued. Full inventory in the BORDER INVENTORY section below.</div>' +
      '</div>';
  }

  function sweepPopup(z) {
    var gf = z.geofence || {};
    var cross = gf.verdict === 'OUT_OF_COUNTRY';
    var badgeColor = cross ? '#F59E0B' : '#10B981';
    var badgeBorder = cross ? 'rgba(245,158,11,.5)' : 'rgba(16,185,129,.45)';
    var notes = (gf.notes || []).map(function (n) {
      return '<div style="font-size:10px;color:#FACC15;margin-top:5px">' + esc(n) + '</div>';
    }).join('');
    return '<div style="min-width:260px">' +
      '<div style="font-family:\'JetBrains Mono\',monospace;font-size:10px;letter-spacing:.06em;color:' + (z.color || '#94A3B8') + '">SWEEP V4 TASKING ZONE</div>' +
      '<div style="font-weight:600;font-size:13px;margin:2px 0">' + esc(z.name) + '</div>' +
      '<div style="font-size:11px;color:#94A3B8">' + esc(z.desc) + '</div>' +
      '<div style="font-size:10px;font-family:\'JetBrains Mono\',monospace;color:#94A3B8;margin-top:2px">zone id ' + esc(z.id) + ' · queried ' + esc(String(z.queriedUtc || '').replace('T', ' ').slice(0, 16)) + 'Z</div>' +
      '<div style="font-size:11px;margin-top:6px">GCOV: <b>' + fmt(z.gcovCount) + '</b> · GUNW: <b>' + fmt(z.gunwCount) + '</b> · ready combos: <b>' + fmt(z.readyCombos) + '</b> · ready pairs: <b>' + fmt(z.readyPairs) + '</b></div>' +
      '<div style="font-size:10px;font-family:\'JetBrains Mono\',monospace;color:#94A3B8;margin-top:2px">GUNW pair intervals: ' + fmt(z.gunwIntervals) + ' (real interferometric pair spans)</div>' +
      (gf.badge ? '<div style="margin-top:8px"><span class="gf-badge' + (cross ? ' gf-cross' : ' gf-in') + '" style="color:' + badgeColor + ';border:1px solid ' + badgeBorder + '">GEOFENCE: ' + esc(gf.badge) + '</span>' +
        (gf.distance_km_to_boundary != null ? '<span style="font-size:10px;color:#94A3B8;margin-left:8px">center ' + fmt(gf.distance_km_to_boundary, ' km') + ' to the border</span>' : '') + '</div>' +
        '<div style="font-size:9px;color:#94A3B8;margin-top:4px">verdict source: ' + esc(gf.source || '—') + ' · informational zone verdict, not a case verdict</div>' : '') +
      notes +
      '<div style="font-size:9px;color:#94A3B8;margin-top:8px;border-top:1px dashed #1E293B;padding-top:6px">SOURCE: data/real/border_sweep_v4/ (LIVE CMR sweep v4) · NISAR granule footprints are never drawn — tasking bbox only.</div>' +
      '</div>';
  }

  function clusterPopup(c, k) {
    return '<div style="min-width:190px"><div style="font-family:\'JetBrains Mono\',monospace;font-size:10px;color:#94A3B8">CLUSTER #' + fmt(k.id) + ' · ' + esc(c.id) + '</div>' +
      '<table style="font-size:11px;margin-top:4px;border-collapse:collapse">' +
      '<tr><td style="color:#94A3B8;padding-right:10px">lat/lon</td><td style="font-family:\'JetBrains Mono\',monospace">' + Number(k.lat).toFixed(4) + ', ' + Number(k.lon).toFixed(4) + '</td></tr>' +
      '<tr><td style="color:#94A3B8;padding-right:10px">area</td><td style="font-family:\'JetBrains Mono\',monospace">' + fmt(k.area_m2, ' m²') + '</td></tr>' +
      '<tr><td style="color:#94A3B8;padding-right:10px">ΔHH</td><td style="font-family:\'JetBrains Mono\',monospace">' + fmt(k.mean_dHH_dB, ' dB') + '</td></tr>' +
      '<tr><td style="color:#94A3B8;padding-right:10px">ΔCPR</td><td style="font-family:\'JetBrains Mono\',monospace">' + fmt(k.mean_dCPR_dB, ' dB') + '</td></tr>' +
      '<tr><td style="color:#94A3B8;padding-right:10px">Z-struct</td><td style="font-family:\'JetBrains Mono\',monospace">' + fmt(k.mean_Zstruct_std) + '</td></tr>' +
      '</table><button class="open-case-btn" data-case="' + esc(c.id) + '" style="margin-top:8px;font-family:\'JetBrains Mono\',monospace;font-size:10px;background:#0F172A;color:#F1F5F9;border:1px solid #334155;padding:4px 8px;cursor:pointer">OPEN CASE FILE ↓</button></div>';
  }

  function openCase(id) {
    var el = document.getElementById('case-' + id);
    if (!el) return;
    el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    el.classList.remove('flash');
    void el.offsetWidth; // restart animation
    el.classList.add('flash');
  }

  /* ---------------- case dossier ---------------- */
  function verdictChip(v) {
    var cls = v.ok === true ? 'v-ok' : (v.ok === false ? 'v-fail' : 'v-warn');
    return '<span class="verdict ' + cls + '">' + esc(v.rule) + ': ' +
      (v.ok === true ? 'PASS' : v.ok === false ? 'FAIL' : 'PENDING') + '</span>';
  }

  function findingsBlock(c) {
    var conf = isConfounder(c);
    var n = c.flaggedCount != null ? c.flaggedCount : c.confirmedCount;
    var interp = c.regime && c.regime.interpretation ? c.regime.interpretation : null;
    var what = conf
      ? '<b>Riverine confounder capture.</b> ' + fmt(n) + ' discrete change clusters over ' +
        fmt(c.flaggedAreaTotalM2, ' m²') + ' in a delta/river corridor. ' +
        (interp ? 'Field interpretation (computed): ' + esc(interp) : '') +
        ' The case is retained as gate-calibration material against natural river false positives.'
      : '<b>Structural change candidates.</b> ' + fmt(n) + ' discrete clusters over ' +
        fmt(c.flaggedAreaTotalM2, ' m²') + ' passed the annulus-detrend + MAD-Z gates. ' +
        (interp ? 'Field interpretation: ' + esc(interp) : '');
    var how = 'CMR catalog search → size+HDF5-magic-verified download → strict same-geometry T0/T1 subtraction ' +
      '(annulus detrend ' + fmt(c.physics && c.physics.annulus_m) + ' m) → MAD-Z structural field (σ ' +
      fmt(c.physics && c.physics.diffFieldMadZ) + ') → connected components ≥ ' + fmt(c.physics && c.physics.minClusterArea_m2, ' m²') +
      ' → 5 confounder gates → Gate-3 dual-period persistence pending a third epoch.';
    var who = 'Sensor: NASA–ISRO NISAR L-band GCOV · Distributor: ASF · Collection: ' +
      esc(M.mission && M.mission.collection) + ' · CRID: ' + esc(c.crid) +
      ' · T0: ' + fmt(c.t0 && c.t0.granuleId) + ' · T1: ' + fmt(c.t1 && c.t1.granuleId) +
      ' · Revisit: ' + fmt(c.revisitDays, ' d') + (c.jointObservation ? ' · JOINT OBSERVATION' : '') +
      ' · Engine: ' + esc(M.engineGitSha || 'dev') + ' · Latency: 36–72 h EOB (STRATEGIC PATTERN-OF-LIFE).';
    return '<div class="findings">' +
      '<div class="f-block"><h4 class="mono">WHAT WAS FOUND</h4><p>' + what + '</p></div>' +
      '<div class="f-block"><h4 class="mono">HOW (REAL PIPELINE)</h4><p>' + how + '</p></div>' +
      '<div class="f-block"><h4 class="mono">PROVENANCE / WHO</h4><p class="mono f-who">' + who + '</p></div>' +
      '</div>';
  }

  function caseCard(c) {
    var conf = isConfounder(c);
    var typeCls = c.caseType === 'DUAL_PERIOD_PERSISTENCE_RELOCK' ? 'ct-persistence' : 'ct-pair';
    if (conf) typeCls = 'ct-confounder';
    var evid = c.evidenceMap || c.evidenceMapB;
    var img = evid ? '<img class="case-map" loading="lazy" alt="Evidence map for ' + esc(c.id) +
      '" src="' + esc(evid) + '">' :
      '<div class="case-map" style="display:flex;align-items:center;justify-content:center;color:#94A3B8;font-size:11px;min-height:120px">EVIDENCE MAP — (not yet produced)</div>';

    var panels = c.evidencePanels || {};
    var panelImgs = ['before', 'after', 'delta'].filter(function (n) { return panels[n]; })
      .map(function (n) {
        var labels = { before: 'BEFORE (T0)', after: 'AFTER (T1)', delta: 'Δ STRUCTURAL' };
        return '<figure class="panel"><img loading="lazy" alt="' + labels[n] + ' — ' + esc(c.id) +
          '" src="' + esc(panels[n]) + '"><figcaption class="mono">' + labels[n] + '</figcaption></figure>';
      }).join('');

    var b = caseBounds(c);
    var ctr = caseCenter(c);
    var coordLine = ctr ? 'Centroid <b>' + ctr[0].toFixed(4) + ' N, ' + ctr[1].toFixed(4) +
      ' E</b> · bbox lat ' + b[0][0].toFixed(4) + '..' + b[1][0].toFixed(4) +
      ' lon ' + b[0][1].toFixed(4) + '..' + b[1][1].toFixed(4) : '—';

    var top = (c.flaggedClusters || []).slice().sort(function (x, y) { return (y.area_m2 || 0) - (x.area_m2 || 0); }).slice(0, 12);
    var chips = top.map(function (k, i) {
      return '<span class="c-chip' + (i < 3 ? ' c-top' : '') + '" title="' +
        esc('lat ' + k.lat.toFixed(4) + ' lon ' + k.lon.toFixed(4) + ' · ' + k.area_m2 + ' m² · ΔHH ' + k.mean_dHH_dB + ' dB') +
        '">#' + fmt(k.id) + ' ' + fmt(k.area_m2) + 'm²</span>';
    }).join('');

    var note = conf
      ? '<b>GEO VERDICT:</b> ' + esc(c.geoVerdict && c.geoVerdict.border_relevance || 'out-of-country confounder') +
        ' Nearest Indian territory: ' + fmt(c.geoVerdict && c.geoVerdict.nearest_indian_territory_km, ' km') +
        '; Indian mainland border: ' + fmt(c.geoVerdict && c.geoVerdict.nearest_indian_mainland_border_km, ' km') + '.'
      : (c.case_note || '');

    return '<article class="case" id="case-' + esc(c.id) + '">' +
      '<div class="case-banner"><span class="case-type ' + typeCls + '">' + esc(c.caseType) +
        (conf ? ' · RIVERINE_CONFOUNDER_LIBRARY' : '') + '</span>' +
        '<span class="mono" style="font-size:10px;color:#94A3B8;padding-right:10px">' + esc(c.crid || '—') + '</span></div>' +
      '<div class="case-body">' +
        '<div class="case-left">' + img +
          (panelImgs ? '<div class="panels-row">' + panelImgs + '</div>' : '') +
          '<div class="cluster-strip">' + chips + '</div></div>' +
        '<div class="case-right">' +
          '<dl class="kv">' +
            '<dt>Region (verified)</dt><dd>' + fmt(c.region) + '</dd>' +
            '<dt>Coordinates</dt><dd class="f-coords">' + coordLine + '</dd>' +
            '<dt>T0 granule</dt><dd title="' + esc(c.t0 && c.t0.granuleId) + '">' + fmt(c.t0 && c.t0.granuleId ? c.t0.granuleId.slice(0, 44) + '…' : null) + '</dd>' +
            '<dt>T1 granule</dt><dd title="' + esc(c.t1 && c.t1.granuleId) + '">' + fmt(c.t1 && c.t1.granuleId ? c.t1.granuleId.slice(0, 44) + '…' : null) + '</dd>' +
            '<dt>Revisit</dt><dd>' + fmt(c.revisitDays, ' d') + (c.jointObservation ? ' · JOINT' : '') + '</dd>' +
            '<dt>Candidates</dt><dd>' + fmt(c.flaggedCount != null ? c.flaggedCount : c.confirmedCount) + '</dd>' +
            (c.flaggedAreaTotalM2 != null ? '<dt>Flagged area</dt><dd>' + fmt(c.flaggedAreaTotalM2, ' m²') + '</dd>' : '') +
            (c.grid ? '<dt>Grid</dt><dd>' + fmt(c.grid.rows) + '×' + fmt(c.grid.cols) + ' @ ' + fmt(c.grid.pixelM) + ' m</dd>' : '') +
            (c.validPixels != null ? '<dt>Valid pixels</dt><dd>' + fmt(c.validPixels) + '</dd>' : '') +
          '</dl>' +
          '<div class="verdicts">' + (c.rulesVerdicts || []).map(verdictChip).join('') + '</div>' +
          findingsBlock(c) +
          (note ? '<p class="case-note">' + note + '</p>' : '') +
        '</div>' +
      '</div></article>';
  }

  function renderCases() {
    var cases = M.cases || [];
    $('case-count').textContent = cases.length + (cases.length === 1 ? ' FILE' : ' FILES');
    var inCountry = cases.filter(function (c) { return !isConfounder(c); }).length;
    $('cases-sub').textContent = cases.length
      ? 'Every number is computed from real NISAR HDF5 pixels. ' + inCountry + ' in-corridor case file(s); ' +
        (cases.length - inCountry) + ' out-of-country confounder case(s) kept for gate calibration. Click a case rectangle on the map to open its file.'
      : 'The archive fills only with real processed pairs.';
    $('case-list').innerHTML = cases.map(caseCard).join('');
    if (!cases.length) $('cases-empty').hidden = false;
  }

  /* ---------------- border inventory section ---------------- */
  function renderInventory() {
    var host = $('inv-body');
    if (!host) return;
    if (!B || !B.zones) {
      host.innerHTML = '<tr><td colspan="5" style="color:#94A3B8">Live CMR inventory not attached to this build — run scripts/realdata/build_border_layers.py.</td></tr>';
      $('inv-count').textContent = '—';
      return;
    }
    var rows = [];
    var totG = 0, totP = 0, totW = 0;
    B.zones.forEach(function (z) {
      totG += z.granuleCount || 0; totP += (z.readyPairs || []).length; totW += (z.gunwPairs || []).length;
      rows.push('<tr class="inv-zone" style="border-left:3px solid ' + z.color + '"><td><b>' + esc(z.name) + '</b><div style="font-size:10px;color:#94A3B8">' + esc(z.desc) + '</div></td>' +
        '<td class="num">' + fmt(z.granuleCount) + '</td><td class="num">' + fmt((z.readyPairs || []).length) + '</td>' +
        '<td class="num">' + fmt((z.gunwPairs || []).length) + '</td>' +
        '<td><span style="color:#10B981">CATALOG READY</span></td></tr>');
      (z.readyPairs || []).slice(0, 8).forEach(function (p) {
        rows.push('<tr class="inv-sub"><td style="padding-left:22px;font-family:\'JetBrains Mono\',monospace;font-size:10px">frame/dir/seg ' + esc(p.key) + '</td>' +
          '<td class="num mono" style="font-size:10px">cycles ' + esc(p.cycles.join(',')) + '</td>' +
          '<td colspan="2" class="mono" style="font-size:10px">' + esc(p.dates[0] || '—') + ' → ' + esc(p.dates[p.dates.length - 1] || '—') + '</td>' +
          '<td style="font-size:10px;color:#94A3B8">' + fmt(p.granules ? p.granules.length : null) + ' granules</td></tr>');
      });
      var extra = (z.readyPairs || []).length - 8;
      if (extra > 0) rows.push('<tr class="inv-sub"><td colspan="5" style="padding-left:22px;font-size:10px;color:#94A3B8">+ ' + extra + ' more pair combos — full list in the inventory JSON (download link below)</td></tr>');
    });
    host.innerHTML = rows.join('');
    $('inv-count').textContent = fmt(totG) + ' GRANULES · ' + fmt(totP) + ' READY PAIRS · ' + fmt(totW) + ' GUNW PAIRS';
    var dl = $('inv-download');
    if (dl) dl.href = 'data/border_layers.js';
  }

  /* ---------------- method / honesty ---------------- */
  function renderMethod() {
    $('rules-list').innerHTML = (M.rules || []).map(function (r) {
      return '<li><span class="pid">' + esc(r.id) + '</span><b>' + esc(r.name) + '</b> — ' + esc(r.detail) + '</li>';
    }).join('');
    $('gates-list').innerHTML = (M.gates || []).map(function (g) {
      return '<li><span class="pid">' + esc(g.id) + '</span><b>' + esc(g.name) + '</b> — ' + esc(g.detail) + '</li>';
    }).join('');
    var hon = (M.honesty && M.honesty.items) || [];
    $('honesty-list').innerHTML = hon.map(function (h) { return '<li>' + esc(h) + '</li>'; }).join('');
  }

  /* ---------------- sequential pipeline (S0-S9) ---------------- */
  var CHIP_CLS = { PASS: 'st-pass', BLOCKED: 'st-blocked', OPEN: 'st-open' };
  var SUB_CLS = { pass: 'sub-pass', documented: 'sub-documented', fail: 'sub-fail' };

  function stageNums(nums) {
    return '<div class="stage-nums mono">' + (nums || []).map(function (n) {
      return '<span class="n"><span class="k">' + esc(n[0]) + '</span><span class="v">' +
        (n[1] == null ? '—' : esc(String(n[1]))) + '</span></span>';
    }).join('') + '</div>';
  }

  function renderPipeline() {
    var host = $('pipeline-body');
    if (!host) return;
    if (!P || !P.stages || !P.stages.length) {
      host.innerHTML = '<div class="pipe-empty">PIPELINE MANIFEST NOT ATTACHED — run scripts/realdata/gen_pipeline_manifest.py. Nothing will be faked.</div>';
      $('pipe-count').textContent = '—';
      return;
    }
    $('pipe-count').textContent = P.stages.length + ' STAGES S0–S9';
    host.innerHTML = P.stages.map(function (s) {
      var sub = (s.gates || []).map(function (g) {
        return '<span class="sub-chip ' + (SUB_CLS[g.kind] || '') + '" title="' +
          esc(g.detail + ' · source: ' + g.source) + '">' + esc(g.label) + ' ' + esc(g.result) + '</span>';
      }).join('');
      return '<article class="stage" id="stage-' + esc(s.id) + '">' +
        '<div class="stage-head"><span class="stage-id mono">' + esc(s.id) + '</span>' +
          '<span class="stage-name">' + esc(s.name) + '</span>' +
          '<span class="st-chip mono ' + (CHIP_CLS[s.status] || 'st-open') + '">' + esc(s.status) + '</span></div>' +
        '<div class="stage-gate">GATE — ' + esc(s.gate) + '</div>' +
        (sub ? '<div class="subchips">' + sub + '</div>' : '') +
        stageNums(s.numbers) +
        '<p class="stage-detail">' + esc(s.detail) + '</p>' +
        '<div class="stage-src mono">' + (s.sources || []).map(esc).join(' · ') + '</div>' +
        '</article>';
    }).join('');
    $('pipe-meta').textContent = 'GENERATED ' + String(P.generated_at || '—') +
      ' · GIT ' + (P.tool_git_sha || '—') +
      ' · generator ' + (P.generator || '—') +
      ' · stage model ' + (P.stage_model || 'AGENTS.md §5');
  }

  /* ---------------- real NISAR browse strip ---------------- */
  function renderBrowse() {
    var host = $('browse-strip');
    if (!host) return;
    var b = (P && P.browse) || null;
    var imgs = (b && b.images) || [];
    if (!imgs.length) {
      host.innerHTML = '<div class="browse-missing">NO BROWSE PROVENANCE ATTACHED — run scripts/realdata/gen_pipeline_manifest.py.</div>';
      return;
    }
    host.innerHTML = imgs.map(function (im) {
      return '<figure class="browse-card">' +
        (im.asset ? '<img loading="lazy" alt="NISAR ' + esc(im.collection) + ' CMR browse thumbnail — ' + esc(im.granule_id) + '" src="' + esc(im.asset) + '">' :
          '<div class="browse-missing">ASSET MISSING — provenance only (sha256 recorded)</div>') +
        '<figcaption class="mono">' + esc(im.granule_id) + '</figcaption>' +
        '<div class="browse-meta mono">' + esc(im.collection) + ' · ' + esc(im.zone) + ' · ' +
          fmt(im.bytes, ' B') + ' · sha256 ' + esc(String(im.sha256 || '').slice(0, 12)) + '…</div>' +
        '</figure>';
    }).join('');
    $('browse-note').textContent = 'Granule browse thumbnails are quick-look renders served by the CMR catalog for the exact granule named in each caption — NOT case before/after renders. Assets are sha256-verified copies of data/real/nisar_browse/ (' + imgs.length + ' of ' + fmt(b.downloaded) + ' downloaded this session).';
  }

  /* ---------------- boot ---------------- */
  function boot() {
    if (!M) {
      document.body.innerHTML = '<div style="padding:40px;font-family:monospace;color:#F43F5E">MANIFEST UNAVAILABLE — NOTHING WILL BE FAKED. (window.AEGIS_MANIFEST missing)</div>';
      return;
    }
    $('pill-generated').textContent = 'MANIFEST ' + (M.generatedUtc ? String(M.generatedUtc).replace('T', ' ').slice(0, 16) + 'Z' : '—');
    $('foot-provenance').textContent = 'Engine ' + (M.engineGitSha || 'dev') +
      (B ? ' · border inventory built ' + String(B.builtUtc).replace('T', ' ').slice(0, 16) + 'Z' : '') +
      ' · zero synthetic values';
    initMap();
    renderCases();
    renderPipeline();
    renderInventory();
    renderBrowse();
    renderMethod();
    // delegate OPEN CASE FILE buttons (inside map popups)
    document.addEventListener('click', function (ev) {
      var btn = ev.target && ev.target.closest && ev.target.closest('.open-case-btn');
      if (btn) {
        if (map) map.closePopup();
        openCase(btn.getAttribute('data-case'));
      }
    });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
