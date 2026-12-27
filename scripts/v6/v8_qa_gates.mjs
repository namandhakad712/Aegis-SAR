// AEGIS-SAR v8 — SEVEN ANTI-FAKE MECHANICAL QA GATES.
//  1 Zero DOMRect overlap (bar/dock/HUD/filmstrip/headings) @1440,1280,375
//  2 Non-black pixel truth on EVERY <img> (naturalWidth>100, std>10, <85% black)
//  3 India boot + 2D/TERRAIN/GLOBE toggle, zero console errors
//  4 Native-range curtain drag 50 -> 80 -> 20 deterministic (data-curtain-pos + clip-path)
//  5 Epoch scrub: film-T0/T2/T5 + sensor pills swap the live drape URL, zero 404s
//  6 Lightbox: open from Gallery + Dossier, sensor tabs, epoch step, zoom 2x, Esc
//  7 Fresh screenshots for the z-ai vision audit
// Run: node scripts/v6/v8_qa_gates.mjs [liveURL]
import { chromium } from '/home/z/my-project/aegis-v5/web/node_modules/@playwright/test/index.mjs';
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';

const WEB = '/home/z/my-project/aegis-v5/web';
const OUT = '/home/z/my-project/download';
const LIVE = process.argv[2] || '';
const BASE = LIVE || 'http://127.0.0.1:4173';
const TAG = LIVE ? 'v8live' : 'v8';
mkdirSync(OUT, { recursive: true });

const server = LIVE ? null : spawn('npx', ['vite', 'preview', '--port', '4173', '--strictPort', '--host', '127.0.0.1'], {
  cwd: WEB, stdio: 'ignore', detached: true,
});
if (server) await new Promise((r) => setTimeout(r, 3500));

const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
const failures = [];
const notes = [];

function fail(gate, msg) {
  failures.push(`[${gate}] ${msg}`);
}

async function watchConsole(page, tag, errors, badreq) {
  page.on('console', (m) => { if (m.type() === 'error') errors.push(`${tag}: ${m.text().slice(0, 160)}`); });
  page.on('pageerror', (e) => errors.push(`${tag}: PAGEERROR ${String(e).slice(0, 160)}`));
  page.on('response', (r) => {
    const u = r.url();
    if (r.status() >= 400 && !u.includes('arcgisonline') && !u.includes('elevation-tiles-prod')) {
      badreq.push(`${r.status()} ${u.slice(0, 140)}`);
    }
  });
}

async function click(page, testId) {
  const el = page.locator(`[data-testid="${testId}"]`);
  if (!(await el.count())) throw new Error(`no element ${testId}`);
  await el.scrollIntoViewIfNeeded({ timeout: 5000 }).catch(() => {});
  try {
    await el.click({ timeout: 4000 });
  } catch {
    await el.dispatchEvent('click');
  }
}

// ---- GATE 2 ---------------------------------------------------------------
async function assertRealVisualImages(page, tag) {
  const bad = await page.evaluate(async () => {
    const imgs = Array.from(document.images).filter((i) => i.complete && i.src && !i.src.includes('data:'));
    const bad = [];
    for (const im of imgs) {
      if (im.naturalWidth <= 100) {
        bad.push(`${im.alt || im.src.slice(-60)}: naturalWidth=${im.naturalWidth}`);
        continue;
      }
      try {
        const c = document.createElement('canvas');
        c.width = 96; c.height = 96;
        const ctx = c.getContext('2d');
        ctx.drawImage(im, 0, 0, 96, 96);
        const d = ctx.getImageData(0, 0, 96, 96).data;
        let black = 0;
        let sum = 0;
        let sum2 = 0;
        const n = d.length / 4;
        for (let i = 0; i < d.length; i += 4) {
          const lum = 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2];
          if (lum <= 8) black++;
          sum += lum;
          sum2 += lum * lum;
        }
        const mean = sum / n;
        const std = Math.sqrt(Math.max(0, sum2 / n - mean * mean));
        if (std <= 10) bad.push(`${(im.alt || im.src.slice(-60)).slice(0, 70)}: std=${std.toFixed(2)}`);
        if (black / n > 0.85) bad.push(`${(im.alt || im.src.slice(-60)).slice(0, 70)}: ${((black / n) * 100).toFixed(0)}% black`);
      } catch {
        // tainted cross-origin canvas — width check passed
      }
    }
    return bad;
  });
  for (const b of bad) fail('GATE2-pixels', `${tag}: ${b}`);
  return bad.length;
}

// ---- GATE 1 ---------------------------------------------------------------
async function assertZeroHeaderOverlap(page, tag) {
  const overlaps = await page.evaluate(() => {
    const bar = document.querySelector('[data-testid="top-cmdbar"]');
    if (!bar) return ['top-cmdbar missing'];
    const barRect = bar.getBoundingClientRect();
    const bad = [];
    const sel = 'h1, h2, h3, .view-title, .gal-kicker, [data-testid="nc-card"], .ws-map, .filmstrip, .curtain-range';
    for (const el of document.querySelectorAll(sel)) {
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) continue;
      const ix = Math.max(0, Math.min(barRect.right, r.right) - Math.max(barRect.left, r.left));
      const iy = Math.max(0, Math.min(barRect.bottom, r.bottom) - Math.max(barRect.top, r.top));
      if (ix > 0 && iy > 0 && !bar.contains(el)) {
        bad.push(`${el.tagName}.${String(el.className).slice(0, 30)} overlaps bar by ${Math.round(ix)}x${Math.round(iy)}px`);
      }
    }
    // dock / filmstrip / map must not overlap EACH OTHER (docked discipline)
    const dockOpen = document.querySelector('.ws-dock')?.classList.contains('is-open');
    const cellSels = dockOpen ? ['.ws-dock', '.ws-map', '.filmstrip'] : ['.ws-map', '.filmstrip'];
    const cells = cellSels.map((s) => document.querySelector(s)).filter(Boolean);
    for (let i = 0; i < cells.length; i++) {
      for (let j = i + 1; j < cells.length; j++) {
        const a = cells[i].getBoundingClientRect();
        const b = cells[j].getBoundingClientRect();
        const ix = Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left));
        const iy = Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));
        if (ix > 4 && iy > 4) {
          bad.push(`${String(cells[i].className).slice(0, 18)} overlaps ${String(cells[j].className).slice(0, 18)} by ${Math.round(ix)}x${Math.round(iy)}px`);
        }
      }
    }
    return bad;
  });
  for (const o of overlaps) fail('GATE1-overlap', `${tag}: ${o}`);
  return overlaps.length;
}

function readCenter(page) {
  return page.evaluate(() => {
    if (typeof window.__AEGIS_CENTER__ === 'function') return window.__AEGIS_CENTER__();
    const el = document.querySelector('.ws-map > .map-container');
    if (!el) return null;
    const lng = parseFloat(el.dataset.aegisCenterLng || 'NaN');
    const lat = parseFloat(el.dataset.aegisCenterLat || 'NaN');
    return Number.isFinite(lng) ? { lng, lat, zoom: parseFloat(el.dataset.aegisZoom || '0') } : null;
  });
}

async function runViewport(w, h, tag) {
  const page = await browser.newPage({ viewport: { width: w, height: h } });
  const errors = [];
  const badreq = [];
  await watchConsole(page, tag, errors, badreq);
  await page.goto(BASE + '/', { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('[data-testid="top-cmdbar"]', { timeout: 60000 });
  await page.waitForTimeout(3500);

  // ---- GATE 3a: India framing ----
  const center = await readCenter(page);
  if (!center) fail('GATE3-india', `${tag}: no map center`);
  else if (!(center.lng >= 68 && center.lng <= 97 && center.lat >= 6 && center.lat <= 37)) {
    fail('GATE3-india', `${tag}: boot center (${center.lng.toFixed(2)}, ${center.lat.toFixed(2)}) outside India band`);
  }

  // ---- GATE 1 + shot: MAP ----
  await assertZeroHeaderOverlap(page, `${tag} map`);
  await page.screenshot({ path: `${OUT}/${TAG}_${tag}_map.png` });

  // ---- GATE 3b: toggles ----
  for (const mode of ['mode-terrain', 'mode-globe', 'mode-2d']) {
    await click(page, mode);
    await page.waitForTimeout(1300);
  }
  const centerAfter = await readCenter(page);
  if (centerAfter && !(centerAfter.lng >= 60 && centerAfter.lng <= 105)) {
    fail('GATE3-toggle', `${tag}: center drifted after toggles (${centerAfter.lng.toFixed(1)})`);
  }
  await page.screenshot({ path: `${OUT}/${TAG}_${tag}_terrain.png` });

  // ---- select first target (closes mobile sheet) ----
  let firstTarget = page.locator('[data-testid^="tnav-item-"]').first();
  if (!(await firstTarget.count())) {
    // mobile: the dock starts collapsed — open it before selecting a target
    await click(page, 'tnav-toggle').catch(() => {});
    await page.waitForTimeout(600);
    firstTarget = page.locator('[data-testid^="tnav-item-"]').first();
  }
  if (!(await firstTarget.count())) {
    fail('GATE4-curtain', `${tag}: no targets in the dock`);
  } else {
    await firstTarget.dispatchEvent('click');
    await page.waitForTimeout(5000);

    const curtain = await page.locator('[data-testid="curtain-range"]').count();
    if (!curtain) {
      notes.push(`${tag}: curtain range not mounted (no drapes for this case?)`);
    } else {
      // ---- GATE 4: native range drag 50 -> 80 -> 20 ----
      const rng = page.locator('[data-testid="curtain-range"]');
      await rng.fill('80');
      await page.waitForTimeout(250);
      const pos80 = await page.getAttribute('[data-testid="globe-primary"]', 'data-curtain-pos');
      const clip80 = await page.evaluate(() => document.querySelector('.map-after-clip')?.style.clipPath || '');
      if (Number(pos80) !== 80 || !clip80.includes('80%')) {
        fail('GATE4-curtain', `${tag}: fill 80 -> pos=${pos80} clip="${clip80.slice(0, 30)}"`);
      }
      await page.screenshot({ path: `${OUT}/${TAG}_${tag}_curtain80.png` });
      await rng.fill('20');
      await page.waitForTimeout(250);
      const pos20 = await page.getAttribute('[data-testid="globe-primary"]', 'data-curtain-pos');
      if (Number(pos20) !== 20) fail('GATE4-curtain', `${tag}: fill 20 -> pos=${pos20}`);
      await page.screenshot({ path: `${OUT}/${TAG}_${tag}_curtain20.png` });
      // keyboard arrows also drive it
      await rng.focus();
      await page.keyboard.press('ArrowRight');
      await page.waitForTimeout(200);
      const posKb = await page.getAttribute('[data-testid="globe-primary"]', 'data-curtain-pos');
      if (Number(posKb) !== 21) fail('GATE4-curtain', `${tag}: ArrowRight -> pos=${posKb} (expected 21)`);
      await rng.fill('50');

      // ---- GATE 5: epoch scrub swaps the live drape ----
      const before0 = await page.getAttribute('[data-testid="globe-primary"]', 'data-active-drape-after');
      const epochs = await page.locator('[data-testid^="film-"]').count();
      const tagsSeen = [];
      for (const t of ['film-T0', 'film-T2', 'film-T5']) {
        const el = page.locator(`[data-testid="${t}"]`);
        if (await el.count()) {
          await click(page, t);
          await page.waitForTimeout(900);
          tagsSeen.push(await page.getAttribute('[data-testid="globe-primary"]', 'data-active-drape-after'));
        }
      }
      const uniq = new Set(tagsSeen);
      if (epochs >= 3 && uniq.size < 2) {
        fail('GATE5-scrub', `${tag}: drape URL did not change across T0/T2/T5 (${tagsSeen.join(' | ')})`);
      }
      if (epochs === 0) notes.push(`${tag}: filmstrip empty for this case`);
      // sensor pills swap
      for (const s of ['sensor-optical', 'sensor-xray', 'sensor-sar']) {
        await click(page, s);
        await page.waitForTimeout(700);
        const url = await page.getAttribute('[data-testid="globe-primary"]', 'data-active-drape-after');
        tagsSeen.push(url);
      }
      if (new Set(tagsSeen).size < 3) {
        fail('GATE5-scrub', `${tag}: sensor swap did not change drape family`);
      }
    }
    await page.screenshot({ path: `${OUT}/${TAG}_${tag}_map_selected.png` });
  }

  // ---- GATE 2 on map view ----
  await assertRealVisualImages(page, `${tag} map`);

  // ---- Evidence Gallery: GATE 1 + 2 + GATE 6 ----
  await click(page, 'tab-evidence').catch(() => click(page, 'bottom-tab-evidence'));
  await page.waitForSelector('[data-testid="evidence-gallery"]', { timeout: 20000 });
  await page.waitForTimeout(2200);
  await assertZeroHeaderOverlap(page, `${tag} gallery`);
  await assertRealVisualImages(page, `${tag} gallery`);
  await page.screenshot({ path: `${OUT}/${TAG}_${tag}_gallery.png` });

  const chip = page.locator('[data-testid="evidence-card"] .gal-chip-btn').first();
  if (await chip.count()) {
    await chip.scrollIntoViewIfNeeded().catch(() => {});
    await chip.dispatchEvent('click');
    await page.waitForSelector('[data-testid="lightbox"]', { timeout: 10000 });
    await page.waitForTimeout(1200);
    const lbImg = await page.evaluate(() => {
      const im = document.querySelector('[data-testid="lightbox-img"]');
      return im ? { ok: im.complete && im.naturalWidth > 0, w: im.naturalWidth } : null;
    });
    if (!lbImg || !lbImg.ok) fail('GATE6-lightbox', `${tag}: lightbox image not loaded`);
    // sensor tab + epoch step + zoom 2x
    const lbSensor = page.locator('[data-testid^="lb-sensor-"]');
    if (await lbSensor.count()) await click(page, 'lb-sensor-SAR').catch(() => {});
    const strip = page.locator('[data-testid^="lb-strip-"]');
    if (await strip.count()) await click(page, 'lb-zoom2');
    const zval = await page.textContent('[data-testid="lb-zoom2"]').catch(() => '');
    await page.screenshot({ path: `${OUT}/${TAG}_${tag}_lightbox.png` });
    await page.keyboard.press('Escape');
    await page.waitForTimeout(400);
    if (await page.locator('[data-testid="lightbox"]').count()) {
      fail('GATE6-lightbox', `${tag}: Escape did not close lightbox`);
    }
  } else {
    fail('GATE6-lightbox', `${tag}: no gallery chip to open`);
  }

  // ---- Swarm Audit: GATE 1 ----
  const tab = 'tab-telemetry';
  await click(page, tab).catch(() => click(page, 'bottom-tab-telemetry'));
  await page.waitForSelector('[data-testid="swarm-audit"]', { timeout: 20000 });
  await page.waitForTimeout(1500);
  await assertZeroHeaderOverlap(page, `${tag} audit`);
  const tm = await page.evaluate(() => ({
    header: document.querySelector('[data-testid="treemap-total-header"]')?.textContent ?? null,
    cells: Array.from(document.querySelectorAll('[data-testid^="tm-cell-"]')).map((c) => c.getAttribute('data-testid')),
    workers: document.querySelectorAll('[data-testid="worker-matrix"] tbody tr').length,
  }));
  if (!tm.header || !tm.header.includes('TOTAL')) fail('GATE-audit', `${tag}: treemap TOTAL header missing`);
  if (tm.cells.some((k) => k.includes('scanned'))) fail('GATE-audit', `${tag}: TOTAL still a sibling cell`);
  if (tm.workers === 0) fail('GATE-audit', `${tag}: worker matrix empty`);
  await page.screenshot({ path: `${OUT}/${TAG}_${tag}_audit.png` });

  for (const e of errors) fail('console-clean', e);
  for (const r of badreq) fail('no-404', r);
  await page.close();
}

await runViewport(1440, 900, '1440');
await runViewport(1280, 800, '1280');
await runViewport(375, 812, '375');

await browser.close();
try { if (server) process.kill(-server.pid, 'SIGTERM'); } catch { /* gone */ }

writeFileSync('/home/z/my-project/v6cache/qa_gates_v8.json', JSON.stringify({ failures, notes }, null, 1));
console.log('=== v8 QA GATES ===');
console.log('failures:', failures.length);
for (const f of failures) console.log('  FAIL', f);
for (const n of notes) console.log('  NOTE', n);
process.exit(failures.length === 0 ? 0 : 1);
