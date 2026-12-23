/* AEGIS EVIDENCE ARCHIVE — TACTICAL TERRAIN TABLE
   three.js holographic slab. Every column is a REAL flagged cluster from
   the manifest, plotted at its measured lat/lon (local flat projection
   around the case centroid). Column height encodes mean_Zstruct_std.

   import { initTerrain, getTerrain } from './terrain.js'
*/

import * as THREE from 'https://unpkg.com/three@0.160.0/build/three.module.js';

let API = null;

export function getTerrain(){ return API; }

/* ---- deterministic value-noise fBm (stylized relief, decorative only) ---- */
function makeNoise(seed){
  const h = (x, y) => {
    let n = Math.sin(x * 127.1 + y * 311.7 + seed) * 43758.5453123;
    return n - Math.floor(n);
  };
  const smooth = (a, b, t) => a + t * t * (3 - 2 * t) * (b - a);
  const noise2 = (x, y) => {
    const xi = Math.floor(x), yi = Math.floor(y);
    const xf = x - xi, yf = y - yi;
    const a = h(xi, yi), b = h(xi + 1, yi);
    const c = h(xi, yi + 1), d = h(xi + 1, yi + 1);
    return smooth(smooth(a, b, xf), smooth(c, d, xf), yf);
  };
  return (x, y) => {
    let v = 0, amp = 1, f = 1, tot = 0;
    for (let o = 0; o < 4; o++){
      v += noise2(x * f, y * f) * amp;
      tot += amp;
      amp *= 0.5;
      f *= 2.1;
    }
    return v / tot; /* 0..1 */
  };
}

export function initTerrain(stageEl, canvasEl, cases, REDUCED){
  if (!stageEl || !canvasEl) return null;
  if (API) return API;

  let renderer = null;
  try{
    renderer = new THREE.WebGLRenderer({ canvas: canvasEl, antialias: true, alpha: false, powerPreference: 'high-performance' });
  }catch(_){ /* webgl unavailable */ }

  if (!renderer){
    stageEl.classList.add('no-gl');
    const fb = document.getElementById('stage-fallback');
    if (fb) fb.hidden = false;
    return null;
  }

  /* ---------- collect REAL clusters from every case ---------- */
  const clusters = [];
  for (const c of cases || []){
    for (const k of (c && c.flaggedClusters) || []){
      clusters.push(Object.assign({ __case: c.id }, k));
    }
  }
  if (!clusters.length){
    stageEl.classList.add('no-gl');
    const fb = document.getElementById('stage-fallback');
    if (fb) fb.hidden = false;
    return null;
  }

  let mnLat = Infinity, mxLat = -Infinity, mnLon = Infinity, mxLon = -Infinity;
  let mnZ = Infinity, mxZ = -Infinity;
  for (const k of clusters){
    mnLat = Math.min(mnLat, k.lat); mxLat = Math.max(mxLat, k.lat);
    mnLon = Math.min(mnLon, k.lon); mxLon = Math.max(mxLon, k.lon);
    mnZ = Math.min(mnZ, k.mean_Zstruct_std); mxZ = Math.max(mxZ, k.mean_Zstruct_std);
  }
  const lat0 = (mnLat + mxLat) / 2;
  const lon0 = (mnLon + mxLon) / 2;
  const M_PER_DEG = 111320;
  const cosLat = Math.cos(lat0 * Math.PI / 180);

  /* local flat metres, then fit into the slab */
  const pts = clusters.map(k => ({
    k,
    x: (k.lon - lon0) * cosLat * M_PER_DEG,
    z: -(k.lat - lat0) * M_PER_DEG,
  }));
  const maxAbs = Math.max(1, ...pts.map(p => Math.max(Math.abs(p.x), Math.abs(p.z))));
  const SLAB_W = 64, SLAB_D = 48, HALF = 26.5;
  const SCALE = HALF / maxAbs; /* metres -> world units */

  const height = makeNoise(141.009);
  const H_AMP = 2.3;
  const heightAt = (x, z) =>
    (height(x * 0.055 + 3.7, z * 0.075 + 9.2) - 0.45) * H_AMP;

  /* ---------- scene ---------- */
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x040605);
  scene.fog = new THREE.FogExp2(0x040605, 0.012);

  const camera = new THREE.PerspectiveCamera(42, 1, 0.1, 400);

  /* terrain slab: dark occluder + phosphor wireframe */
  const geo = new THREE.PlaneGeometry(SLAB_W, SLAB_D, 108, 82);
  geo.rotateX(-Math.PI / 2);
  {
    const pos = geo.attributes.position;
    for (let i = 0; i < pos.count; i++){
      pos.setY(i, heightAt(pos.getX(i), pos.getZ(i)));
    }
    geo.computeVertexNormals();
  }
  const underlay = new THREE.Mesh(
    geo,
    new THREE.MeshBasicMaterial({ color: 0x040706, polygonOffset: true, polygonOffsetFactor: 2, polygonOffsetUnits: 2 })
  );
  underlay.position.y = -0.05;
  scene.add(underlay);

  const wire = new THREE.Mesh(
    geo,
    new THREE.MeshBasicMaterial({ color: 0x2f9d5c, wireframe: true, transparent: true, opacity: 0.42, fog: true })
  );
  wire.position.y = 0.03;
  scene.add(wire);

  /* faint phosphor bloom pass on the wireframe */
  const wireGlow = new THREE.Mesh(
    geo,
    new THREE.MeshBasicMaterial({ color: 0x8dffb0, wireframe: true, transparent: true, opacity: 0.07, blending: THREE.AdditiveBlending, depthWrite: false })
  );
  wireGlow.position.y = 0.05;
  scene.add(wireGlow);

  /* slab edges */
  const edgeGeo = new THREE.EdgesGeometry(new THREE.BoxGeometry(SLAB_W, 7, SLAB_D));
  const edges = new THREE.LineSegments(
    edgeGeo,
    new THREE.LineBasicMaterial({ color: 0x1d5c38, transparent: true, opacity: 0.8 })
  );
  edges.position.y = 1.2;
  scene.add(edges);

  /* pedestal glow ring */
  const ringPts = [];
  for (let i = 0; i <= 96; i++){
    const a = (i / 96) * Math.PI * 2;
    ringPts.push(new THREE.Vector3(Math.cos(a) * SLAB_W * 0.52, -2.6, Math.sin(a) * SLAB_D * 0.52));
  }
  const ring = new THREE.Line(
    new THREE.BufferGeometry().setFromPoints(ringPts),
    new THREE.LineBasicMaterial({ color: 0x57e389, transparent: true, opacity: 0.35, blending: THREE.AdditiveBlending })
  );
  scene.add(ring);

  /* ---------- REAL cluster columns ---------- */
  const zRange = (mxZ - mnZ) || 1;
  const colH = z => 1.15 + ((z - mnZ) / zRange) * 3.5;

  const colGeo = new THREE.CylinderGeometry(0.16, 0.16, 1, 5, 1);
  colGeo.translate(0, 0.5, 0); /* base-anchored */
  const colMat = new THREE.MeshBasicMaterial({
    transparent: true, opacity: 0.9,
    blending: THREE.AdditiveBlending, depthWrite: false, fog: true,
  });
  const markers = new THREE.InstancedMesh(colGeo, colMat, pts.length);
  const cLow = new THREE.Color(0x2f9d5c);
  const cHigh = new THREE.Color(0x8dffb0);
  const tmpC = new THREE.Color();
  const tmpM = new THREE.Matrix4();
  const plotted = [];
  pts.forEach((p, i) => {
    const x = p.x * SCALE, z = p.z * SCALE;
    const y = heightAt(x, z) + 0.04;
    const h = colH(p.k.mean_Zstruct_std);
    tmpM.makeScale(1, h, 1);
    tmpM.setPosition(x, y, z);
    markers.setMatrixAt(i, tmpM);
    tmpC.copy(cLow).lerp(cHigh, (p.k.mean_Zstruct_std - mnZ) / zRange);
    markers.setColorAt(i, tmpC);
    plotted.push({ idx: i, cluster: p.k, x, y, z, h });
  });
  if (markers.instanceColor) markers.instanceColor.needsUpdate = true;
  markers.userData.plotted = plotted;
  scene.add(markers);

  /* hover / highlight ring */
  const hoverRing = new THREE.Mesh(
    new THREE.TorusGeometry(0.62, 0.035, 8, 40),
    new THREE.MeshBasicMaterial({ color: 0x9be7ff, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false })
  );
  hoverRing.rotation.x = Math.PI / 2;
  hoverRing.visible = false;
  scene.add(hoverRing);
  const hiliteRing = hoverRing.clone();
  hiliteRing.material = new THREE.MeshBasicMaterial({ color: 0x8dffb0, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false });
  hiliteRing.visible = false;
  scene.add(hiliteRing);

  /* ---------- camera orbit ---------- */
  const target = { theta: -0.65, phi: 1.03, radius: 58 };
  const cur = { ...target };
  const lookAt = new THREE.Vector3(0, 1.2, 0);

  function applyCamera(){
    cur.theta += (target.theta - cur.theta) * 0.1;
    cur.phi += (target.phi - cur.phi) * 0.1;
    cur.radius += (target.radius - cur.radius) * 0.1;
    const sp = Math.sin(cur.phi), cp = Math.cos(cur.phi);
    camera.position.set(
      lookAt.x + cur.radius * sp * Math.sin(cur.theta),
      lookAt.y + cur.radius * cp,
      lookAt.z + cur.radius * sp * Math.cos(cur.theta)
    );
    camera.lookAt(lookAt);
  }

  /* ---------- tooltip ---------- */
  const tip = document.getElementById('stage-tip');
  /* hover inspection: precise raycast first, then generous nearest-to-ray */
  const tmpRay = new THREE.Vector3();
  function nearestToRay(ray, threshold){
    let best = -1, bestD = threshold;
    for (let i = 0; i < plotted.length; i++){
      const p = plotted[i];
      tmpRay.set(p.x, p.y + p.h * 0.5, p.z).sub(ray.origin);
      const t = tmpRay.dot(ray.direction);
      if (t < 1 || t > 220) continue;
      const d2 = tmpRay.lengthSq() - t * t;
      if (d2 < bestD * bestD){ bestD = Math.sqrt(d2); best = i; }
    }
    return best;
  }

  const raycaster = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  let hoverIdx = -1;

  function showTip(idx, clientX, clientY){
    if (!tip || idx < 0) return;
    const p = plotted[idx];
    const k = p.cluster;
    const f = (v) => (v === null || v === undefined) ? '\u2014' : String(v).replace('-', '\u2212');
    tip.innerHTML =
      '<b>CLUSTER #' + esc(k.id) + '</b><br>' +
      '<span class="tip-dim">POS</span> ' + k.lat + ', ' + k.lon + '<br>' +
      '<span class="tip-dim">dHH</span> ' + f(k.mean_dHH_dB) + ' dB ' +
      '<span class="tip-dim">&middot; dCPR</span> ' + f(k.mean_dCPR_dB) + ' dB<br>' +
      '<span class="tip-dim">Zstruct</span> <span class="tip-hot">' + f(k.mean_Zstruct_std) + '</span> ' +
      '<span class="tip-dim">&middot; AREA</span> ' + (k.area_m2 != null ? fmtInt(k.area_m2) : '\u2014') + ' m&sup2;';
    tip.hidden = false;
    const r = stageEl.getBoundingClientRect();
    const tx = clientX - r.left + 18;
    const ty = clientY - r.top;
    tip.style.left = Math.min(tx, r.width - tip.offsetWidth - 12) + 'px';
    tip.style.top = Math.max(Math.min(ty, r.height - 40), 40) + 'px';
  }

  /* ---------- interaction ---------- */
  const pointers = new Map();
  let dragging = false;
  let pinchDist = 0;
  let dirty = true;

  canvasEl.addEventListener('pointerdown', (e) => {
    canvasEl.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    dragging = true;
    hideTipNow();
    if (pointers.size === 2){
      const [a, b] = [...pointers.values()];
      pinchDist = Math.hypot(a.x - b.x, a.y - b.y);
    }
  });

  canvasEl.addEventListener('pointermove', (e) => {
    if (dragging && pointers.has(e.pointerId)){
      const prev = pointers.get(e.pointerId);
      const dx = e.clientX - prev.x;
      const dy = e.clientY - prev.y;
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pointers.size === 1){
        target.theta -= dx * 0.005;
        target.phi = clampN(target.phi - dy * 0.004, 0.32, 1.28);
        dirty = true;
      } else if (pointers.size === 2){
        const [a, b] = [...pointers.values()];
        const d = Math.hypot(a.x - b.x, a.y - b.y);
        target.radius = clampN(target.radius - (d - pinchDist) * 0.08, 34, 96);
        pinchDist = d;
        dirty = true;
      }
      return;
    }
    /* hover inspection */
    const r = canvasEl.getBoundingClientRect();
    ndc.x = ((e.clientX - r.left) / r.width) * 2 - 1;
    ndc.y = -(((e.clientY - r.top) / r.height) * 2 - 1);
    raycaster.setFromCamera(ndc, camera);
    const hits = raycaster.intersectObject(markers, false);
    let idx = (hits.length && hits[0].instanceId !== undefined) ? hits[0].instanceId : nearestToRay(raycaster.ray, 0.9);
    if (idx !== -1){
      hoverIdx = idx;
      const p = plotted[hoverIdx];
      hoverRing.visible = true;
      hoverRing.position.set(p.x, p.y + p.h + 0.02, p.z);
      hoverRing.scale.setScalar(1);
      showTip(hoverIdx, e.clientX, e.clientY);
      dirty = true;
    } else if (hoverIdx !== -1){
      hoverIdx = -1;
      hoverRing.visible = false;
      if (tip) tip.hidden = true;
      dirty = true;
    }
  });

  function endPointer(e){
    pointers.delete(e.pointerId);
    if (pointers.size === 0) dragging = false;
  }
  canvasEl.addEventListener('pointerup', endPointer);
  canvasEl.addEventListener('pointercancel', endPointer);
  canvasEl.addEventListener('pointerleave', () => {
    hoverIdx = -1;
    hoverRing.visible = false;
    if (tip) tip.hidden = true;
    dirty = true;
  });

  canvasEl.addEventListener('wheel', (e) => {
    e.preventDefault();
    target.radius = clampN(target.radius + e.deltaY * 0.03, 34, 96);
    dirty = true;
  }, { passive: false });

  canvasEl.addEventListener('keydown', (e) => {
    const step = 0.07;
    let used = true;
    switch (e.key){
      case 'ArrowLeft':  target.theta += step; break;
      case 'ArrowRight': target.theta -= step; break;
      case 'ArrowUp':    target.phi = clampN(target.phi - step, 0.32, 1.28); break;
      case 'ArrowDown':  target.phi = clampN(target.phi + step, 0.32, 1.28); break;
      case '+': case '=': target.radius = clampN(target.radius - 3, 34, 96); break;
      case '-': case '_': target.radius = clampN(target.radius + 3, 34, 96); break;
      default: used = false;
    }
    if (used){ e.preventDefault(); dirty = true; }
  });

  function hideTipNow(){
    hoverIdx = -1;
    hoverRing.visible = false;
    if (tip) tip.hidden = true;
    dirty = true;
  }

  /* ---------- resize ---------- */
  function resize(){
    const w = stageEl.clientWidth, h = stageEl.clientHeight;
    if (w < 2 || h < 2) return;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    dirty = true;
  }
  resize();
  if ('ResizeObserver' in window) new ResizeObserver(resize).observe(stageEl);
  else window.addEventListener('resize', resize, { passive: true });

  /* ---------- render loop ---------- */
  let visible = true;
  let raf = 0;
  let t0 = performance.now();

  function tick(){
    raf = 0;
    if (!visible) return;
    if (!REDUCED) target.theta += 0.0011; /* slow tactical orbit */
    const needs = dirty || !REDUCED;
    if (needs){
      applyCamera();
      const t = (performance.now() - t0) / 1000;
      if (hoverRing.visible) hoverRing.scale.setScalar(1 + Math.sin(t * 6) * 0.12);
      if (hiliteRing.visible) hiliteRing.scale.setScalar(1 + Math.sin(t * 4) * 0.08);
      ring.material.opacity = 0.25 + 0.12 * Math.sin(t * 1.4);
      renderer.render(scene, camera);
      dirty = false;
    }
    if (!REDUCED) raf = requestAnimationFrame(tick);
  }

  if ('IntersectionObserver' in window){
    new IntersectionObserver((en) => {
      visible = en[0].isIntersecting;
      if (visible && !raf && !REDUCED) raf = requestAnimationFrame(tick);
    }, { threshold: 0.02 }).observe(stageEl);
  }
  if (!REDUCED) raf = requestAnimationFrame(tick);
  else { applyCamera(); renderer.render(scene, camera); }

  /* ---------- public API ---------- */
  API = {
    highlight(id){
      const p = plotted.find(q => q.cluster.id === id);
      if (!p){ hiliteRing.visible = false; dirty = true; return; }
      hiliteRing.visible = true;
      hiliteRing.position.set(p.x, p.y + p.h + 0.02, p.z);
      dirty = true;
      if (REDUCED) tick();
    },
    clearHighlight(){
      hiliteRing.visible = false;
      dirty = true;
      if (REDUCED) tick();
    },
    bounds: { lat0, lon0, mnLat, mxLat, mnLon, mxLon, mnZ, mxZ },
    plottedCount: plotted.length,
    requestRender(){ dirty = true; if (REDUCED) tick(); },
    /* debug / integration hook */
    _internals: { markers, camera, raycaster, plotted, scene, heightAt, scale: SCALE, THREE },
  };
  window.AEGIS = window.AEGIS || {};
  window.AEGIS.terrain = API;
  return API;
}

/* small local helpers */
function clampN(v, a, b){ return Math.max(a, Math.min(b, v)); }
function esc(s){ return String(s ?? '').replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;'); }
function fmtInt(v){
  if (v === null || v === undefined || Number.isNaN(Number(v))) return '\u2014';
  return new Intl.NumberFormat('en-US').format(Number(v));
}
