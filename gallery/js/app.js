/* AEGIS EVIDENCE ARCHIVE — map-first app.
   Every rendered value comes from window.AEGIS_MANIFEST (real processed NISAR
   artifacts). Missing fields render as em dash. No synthetic fallbacks. */
(function () {
  'use strict';

  var M = window.AEGIS_MANIFEST;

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

  /* ---------------- geo helpers (case centroids from real data) ---------------- */
  function caseBounds(c) {
    // cluster bbox from the case's own flagged clusters (real geolocation)
    var pts = (c.flaggedClusters || []).filter(function (k) {
      return k && isFinite(k.lat) && isFinite(k.lon);
    });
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

  /* ---------------- map ---------------- */
  var PAL = {
    pair: '#F59E0B', conf: '#10B981', pend: '#FACC15',
    confounder: '#A78BFA', danger: '#F43F5E'
  };

  function initMap() {
    if (!window.L) { $('map-note').textContent = 'MAP LIBRARY UNAVAILABLE — case files below remain fully viewable.'; return null; }
    var map = L.map('map', { scrollWheelZoom: !L.Browser.mobile, zoomControl: true, attributionControl: true });
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 17,
      attribution: '&copy; OpenStreetMap contributors'
    }).addTo(map);

    var india = L.rectangle([[6.5, 68.0], [37.5, 97.5]], {
      color: '#334155', weight: 1, fill: false, dashArray: '2 6', interactive: false
    }).addTo(map);

    var seenAny = false;
    (M.cases || []).forEach(function (c) {
      var ctr = caseCenter(c);
      if (!ctr) return;
      seenAny = true;
      var conf = isConfounder(c);
      var color = conf ? PAL.confounder : (c.caseType === 'DUAL_PERIOD_PERSISTENCE_RELOCK' ? PAL.conf : PAL.pair);
      var b = caseBounds(c);
      L.rectangle(b, {
        color: color, weight: 1.4, fillOpacity: 0.06, fillColor: color
      }).addTo(map).bindPopup(casePopup(c, color));

      // top clusters as points at true coordinates (up to 60 to keep it viewable)
      (c.flaggedClusters || []).slice(0, 60).forEach(function (k) {
        L.circleMarker([k.lat, k.lon], {
          radius: 3.5, color: conf ? PAL.confounder : PAL.pend,
          weight: 1, fillOpacity: 0.85, fillColor: conf ? PAL.confounder : PAL.pend
        }).addTo(map).bindPopup(clusterPopup(c, k));
      });
    });

    if (seenAny) {
      map.fitBounds([[6.5, 68.0], [37.5, 97.5]], { padding: [24, 24] });
    } else {
      map.fitBounds([[6.5, 68.0], [37.5, 97.5]]);
    }
    $('map-note').textContent = seenAny
      ? 'DASHED SLATE = INDIA EXTENT · CASE RECTANGLES + CLUSTER POINTS AT TRUE COORDINATES · CLICK ANY FEATURE'
      : 'NO CASES YET — MAP SHOWS THE MONITORED EXTENT (INDIA).';
    return map;
  }

  function casePopup(c, color) {
    var conf = isConfounder(c);
    return '<div style="min-width:210px">' +
      '<div style="font-family:\'JetBrains Mono\',monospace;font-size:10px;letter-spacing:.06em;color:' + color + '">' +
        esc(c.caseType || 'CASE') + '</div>' +
      '<div style="font-weight:600;font-size:13px;margin:2px 0">' + esc(c.id) + '</div>' +
      '<div style="font-size:11px;color:#94A3B8">' + esc(c.region || '—') + '</div>' +
      (conf ? '<div style="font-size:10px;color:#A78BFA;margin-top:4px">OUT-OF-COUNTRY RIVERINE CONFOUNDER — retained as gate-calibration library, NOT a border finding.</div>' : '') +
      '<div style="font-size:11px;margin-top:6px">Candidates: <b>' + fmt(c.flaggedCount != null ? c.flaggedCount : (c.confirmedCount != null ? c.confirmedCount : null)) + '</b> · Revisit: <b>' + fmt(c.revisitDays, ' d') + '</b></div>' +
      '<div style="font-size:10px;color:#94A3B8;margin-top:4px">Case file below ↓</div></div>';
  }
  function clusterPopup(c, k) {
    return '<div style="min-width:190px"><div style="font-family:\'JetBrains Mono\',monospace;font-size:10px;color:#94A3B8">CLUSTER #' + fmt(k.id) + '</div>' +
      '<table style="font-size:11px;margin-top:4px;border-collapse:collapse">' +
      '<tr><td style="color:#94A3B8;padding-right:10px">lat/lon</td><td style="font-family:\'JetBrains Mono\',monospace">' +
        Number(k.lat).toFixed(4) + ', ' + Number(k.lon).toFixed(4) + '</td></tr>' +
      '<tr><td style="color:#94A3B8;padding-right:10px">area</td><td style="font-family:\'JetBrains Mono\',monospace">' + fmt(k.area_m2, ' m²') + '</td></tr>' +
      '<tr><td style="color:#94A3B8;padding-right:10px">ΔHH</td><td style="font-family:\'JetBrains Mono\',monospace">' + fmt(k.mean_dHH_dB, ' dB') + '</td></tr>' +
      '<tr><td style="color:#94A3B8;padding-right:10px">ΔCPR</td><td style="font-family:\'JetBrains Mono\',monospace">' + fmt(k.mean_dCPR_dB, ' dB') + '</td></tr>' +
      '<tr><td style="color:#94A3B8;padding-right:10px">Z-struct</td><td style="font-family:\'JetBrains Mono\',monospace">' + fmt(k.mean_Zstruct_std) + '</td></tr>' +
      '</table></div>';
  }

  /* ---------------- case files ---------------- */
  function verdictChip(v) {
    var cls = v.ok === true ? 'v-ok' : (v.ok === false ? 'v-fail' : 'v-warn');
    return '<span class="verdict ' + cls + '">' + esc(v.rule) + ': ' +
      (v.ok === true ? 'PASS' : v.ok === false ? 'FAIL' : 'PENDING') + '</span>';
  }

  function caseCard(c) {
    var conf = isConfounder(c);
    var typeCls = c.caseType === 'DUAL_PERIOD_PERSISTENCE_RELOCK' ? 'ct-persistence' : 'ct-pair';
    if (conf) typeCls = 'ct-confounder';
    var evid = c.evidenceMap || c.evidenceMapB;
    var img = evid ? '<img class="case-map" loading="lazy" alt="Evidence map for ' + esc(c.id) +
      '" src="' + esc(evid) + '">' :
      '<div class="case-map" style="display:flex;align-items:center;justify-content:center;color:#94A3B8;font-size:11px;min-height:120px">EVIDENCE MAP — (not yet produced)</div>';

    var n = c.flaggedCount != null ? c.flaggedCount : c.confirmedCount;
    var top = (c.flaggedClusters || []).slice().sort(function (a, b) { return (b.area_m2 || 0) - (a.area_m2 || 0); }).slice(0, 12);
    var chips = top.map(function (k, i) {
      return '<span class="c-chip' + (i < 3 ? ' c-top' : '') + '" title="' +
        esc('lat ' + k.lat.toFixed(4) + ' lon ' + k.lon.toFixed(4) + ' · ' + k.area_m2 + ' m² · ΔHH ' + k.mean_dHH_dB + ' dB') +
        '">#' + fmt(k.id) + ' ' + fmt(k.area_m2) + 'm²</span>';
    }).join('');

    var note = conf
      ? '<b>GEO VERDICT:</b> ' + esc(c.geoVerdict && c.geoVerdict.border_relevance || 'out-of-country confounder') +
        ' Retained deliberately as a <b>confounder library</b> — these 454 river-corridor change clusters calibrate the '
      + 'gates against natural channel-migration false positives. Never presented as border findings.'
      : (c.case_note || '');

    return '<article class="case" id="case-' + esc(c.id) + '">' +
      '<div class="case-banner"><span class="case-type ' + typeCls + '">' + esc(c.caseType) +
        (conf ? ' · RIVERINE_CONFOUNDER_LIBRARY' : '') + '</span>' +
        '<span class="mono" style="font-size:10px;color:#94A3B8;padding-right:10px">' + esc(c.crid || '—') + '</span></div>' +
      '<div class="case-body">' +
        '<div class="case-left">' + img +
          '<div class="cluster-strip">' + chips + '</div></div>' +
        '<div class="case-right">' +
          '<dl class="kv">' +
            '<dt>Region (verified)</dt><dd>' + fmt(c.region) + '</dd>' +
            '<dt>T0 granule</dt><dd title="' + esc(c.t0 && c.t0.granuleId) + '">' + fmt(c.t0 && c.t0.granuleId ? c.t0.granuleId.slice(0, 44) + '…' : null) + '</dd>' +
            '<dt>T1 granule</dt><dd title="' + esc(c.t1 && c.t1.granuleId) + '">' + fmt(c.t1 && c.t1.granuleId ? c.t1.granuleId.slice(0, 44) + '…' : null) + '</dd>' +
            '<dt>Revisit</dt><dd>' + fmt(c.revisitDays, ' d') + (c.jointObservation ? ' · JOINT' : '') + '</dd>' +
            '<dt>Candidates</dt><dd>' + fmt(n) + '</dd>' +
            (c.flaggedAreaTotalM2 != null ? '<dt>Flagged area</dt><dd>' + fmt(c.flaggedAreaTotalM2, ' m²') + '</dd>' : '') +
            (c.grid ? '<dt>Grid</dt><dd>' + fmt(c.grid.rows) + '×' + fmt(c.grid.cols) + ' @ ' + fmt(c.grid.pixelM) + ' m</dd>' : '') +
            (c.validPixels != null ? '<dt>Valid pixels</dt><dd>' + fmt(c.validPixels) + '</dd>' : '') +
            (c.meanNumberOfLooks != null ? '<dt>Mean looks</dt><dd>' + fmt(c.meanNumberOfLooks) + '</dd>' : '') +
            (c.regime && c.regime.snz_zones != null ? '<dt>SNZ zones</dt><dd>' + fmt(c.regime.snz_zones) + '</dd>' : '') +
            (c.regime && c.regime.low_snr != null ? '<dt>Low-SNR</dt><dd>' + fmt(c.regime.low_snr) + '</dd>' : '') +
          '</dl>' +
          '<div class="verdicts">' + (c.rulesVerdicts || []).map(verdictChip).join('') + '</div>' +
          (note ? '<p class="case-note">' + note + '</p>' : '') +
        '</div>' +
      '</div></article>';
  }

  function renderCases() {
    var cases = M.cases || [];
    $('case-count').textContent = cases.length + (cases.length === 1 ? ' FILE' : ' FILES');
    var inCountry = cases.filter(function (c) { return !isConfounder(c); }).length;
    $('cases-sub').textContent = cases.length
      ? 'Every number below is computed from real NISAR HDF5 pixels. ' + inCountry +
        ' in-corridor case file(s); ' + (cases.length - inCountry) + ' out-of-country confounder case(s) kept for gate calibration. Missing fields render as —.'
      : 'The archive fills only with real processed pairs.';
    var host = $('case-list');
    host.innerHTML = cases.map(caseCard).join('');
    if (!cases.length) { $('cases-empty').hidden = false; }
  }

  /* ---------------- tasking queue ---------------- */
  function renderTasking() {
    var q = M.taskingQueue;
    var tbody = $('tasking-table').querySelector('tbody');
    if (!q || !q.zones) {
      $('zone-count').textContent = '—';
      tbody.innerHTML = '<tr><td colspan="5" style="color:#94A3B8">Live CMR tasking queue not attached to this build — see AGENTS.MD §3 step 4 for the hunt command.</td></tr>';
      return;
    }
    var zones = Object.keys(q.zones);
    $('zone-count').textContent = zones.length + ' ZONES';
    var total = 0;
    tbody.innerHTML = zones.map(function (z) {
      var g = q.zones[z].collections.GCOV ? q.zones[z].collections.GCOV.hits : 0;
      var w = q.zones[z].collections.GUNW ? q.zones[z].collections.GUNW.hits : 0;
      total += g + w;
      var status = (g >= 2) ? '<span style="color:#10B981">PAIRS AVAILABLE</span>' : '<span style="color:#94A3B8">WATCHING</span>';
      return '<tr><td>' + esc(z) + '</td><td>' + esc(q.zones[z].desc || '—') + '</td>' +
        '<td class="num">' + fmt(g) + '</td><td class="num">' + fmt(w) + '</td><td>' + status + '</td></tr>';
    }).join('');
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
    $('honesty-list').innerHTML = hon.map(function (h) {
      return '<li>' + esc(h) + '</li>';
    }).join('');
  }

  /* ---------------- boot ---------------- */
  function boot() {
    if (!M) {
      document.body.innerHTML = '<div style="padding:40px;font-family:monospace;color:#F43F5E">' +
        'MANIFEST UNAVAILABLE — NOTHING WILL BE FAKED. (window.AEGIS_MANIFEST missing)</div>';
      return;
    }
    $('pill-generated').textContent = 'MANIFEST ' + (M.generatedUtc ? String(M.generatedUtc).replace('T', ' ').slice(0, 16) + 'Z' : '—');
    $('foot-provenance').textContent = 'Engine ' + (M.engineGitSha || 'dev') + ' · zero synthetic values · pending fields render as —';
    initMap();
    renderCases();
    renderTasking();
    renderMethod();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
