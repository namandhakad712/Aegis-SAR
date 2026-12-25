// AEGIS v6 P4 — production visual QA: all 3 views at 1440/1280/375, console
// errors, broken images, overflow checks. Screenshots -> download/, report
// -> v6cache/qa_report.json. Serves dist/ via `vite preview`.
import { chromium } from '/home/z/my-project/aegis-v5/web/node_modules/@playwright/test/index.mjs';
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';

const WEB = '/home/z/my-project/aegis-v5/web';
const OUT = '/home/z/my-project/download';
const PORT = 4173;
const BASE = `http://127.0.0.1:${PORT}`;

mkdirSync(OUT, { recursive: true });

const server = spawn('npx', ['vite', 'preview', '--port', String(PORT), '--strictPort', '--host', '127.0.0.1'], {
  cwd: WEB,
  stdio: 'ignore',
  detached: true,
});
await new Promise((r) => setTimeout(r, 3500));

const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
const report = { views: [], consoleErrors: [], failedRequests: [], brokenImages: [], overflow: [] };

async function qaViewport(w, h, tag) {
  const page = await browser.newPage({ viewport: { width: w, height: h } });
  const errors = [];
  const failed = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text().slice(0, 200)); });
  page.on('pageerror', (e) => errors.push(String(e).slice(0, 200)));
  page.on('requestfailed', (req) => failed.push(`${req.url().slice(0, 120)}`));
  page.on('response', (res) => { if (res.status() >= 400) failed.push(`${res.status()} ${res.url().slice(0, 120)}`); });

  await page.goto(BASE + '/', { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('[data-testid="top-status"]', { timeout: 60000 });
  await page.waitForTimeout(3500);

  const broken = await page.evaluate(() =>
    Array.from(document.images)
      .filter((im) => im.complete && im.naturalWidth === 0 && im.src)
      .map((im) => im.src.slice(0, 120)),
  );
  report.brokenImages.push(...broken.map((b) => `${tag}: ${b}`));

  // VIEW 1: globe
  const sw = await page.evaluate(() => document.documentElement.scrollWidth);
  const cw = await page.evaluate(() => document.documentElement.clientWidth);
  if (sw > cw) report.overflow.push(`${tag} globe ${sw}>${cw}`);
  await page.screenshot({ path: `${OUT}/v6_${tag}_globe.png` });
  report.views.push(`${tag} globe ok`);

  // drawer open (evidence gallery fly is later; here via nav + first gallery fly)
  await page.click('[data-testid="nav-evidence"]');
  await page.waitForSelector('[data-testid="evidence-gallery"]', { timeout: 15000 });
  await page.waitForTimeout(2200);
  const swEv = await page.evaluate(() => document.documentElement.scrollWidth);
  if (swEv > cw) report.overflow.push(`${tag} evidence ${swEv}>${cw}`);
  await page.screenshot({ path: `${OUT}/v6_${tag}_evidence.png` });
  report.views.push(`${tag} evidence ok`);

  // fly to 3D from first card -> drawer opens on globe
  try {
    const fly = page.locator('[data-testid="gal-fly"]').first();
    await fly.waitFor({ state: 'visible', timeout: 10000 });
    await page.waitForTimeout(800);
    await fly.dispatchEvent('click');
    await page.waitForSelector('[data-testid="case-drawer"]', { timeout: 20000 });
    await page.waitForTimeout(2600);
    const swDr = await page.evaluate(() => document.documentElement.scrollWidth);
    if (swDr > cw) report.overflow.push(`${tag} drawer ${swDr}>${cw}`);
    await page.screenshot({ path: `${OUT}/v6_${tag}_drawer.png` });
    report.views.push(`${tag} drawer ok`);
    await page.locator('[data-testid="drawer-close"]').dispatchEvent('click');
    await page.waitForTimeout(400);
  } catch (e) {
    report.consoleErrors.push(`${tag}: drawer flow — ${String(e).slice(0, 160)}`);
    await page.screenshot({ path: `${OUT}/v6_${tag}_drawer_FAIL.png` });
  }

  // VIEW 3: telemetry
  try {
    await page.click('[data-testid="nav-telemetry"]', { force: true });
    await page.waitForSelector('[data-testid="telemetry-dashboard"]', { timeout: 15000 });
    await page.waitForSelector('[data-testid="telemetry-treemap"]', { timeout: 15000 });
    await page.waitForTimeout(1200);
    const swTe = await page.evaluate(() => document.documentElement.scrollWidth);
    if (swTe > cw) report.overflow.push(`${tag} telemetry ${swTe}>${cw}`);
    await page.screenshot({ path: `${OUT}/v6_${tag}_telemetry.png` });
    report.views.push(`${tag} telemetry ok`);
  } catch (e) {
    report.consoleErrors.push(`${tag}: telemetry — ${String(e).slice(0, 160)}`);
    await page.screenshot({ path: `${OUT}/v6_${tag}_telemetry_FAIL.png` });
  }

  report.consoleErrors.push(...errors.map((e) => `${tag}: ${e}`));
  report.failedRequests.push(...failed.map((f) => `${tag}: ${f}`));
  await page.close();
}

await qaViewport(1440, 900, '1440');
await qaViewport(1280, 800, '1280');
await qaViewport(375, 812, '375');

await browser.close();
try {
  process.kill(-server.pid, 'SIGTERM');
} catch {
  // preview server already gone
}

report.totals = {
  views: report.views.length,
  consoleErrors: report.consoleErrors.length,
  failedRequests: report.failedRequests.length,
  brokenImages: report.brokenImages.length,
  overflow: report.overflow.length,
};
writeFileSync('/home/z/my-project/v6cache/qa_report.json', JSON.stringify(report, null, 1));
console.log(JSON.stringify(report.totals));
console.log('errors:', report.consoleErrors.slice(0, 6));
console.log('failed req:', report.failedRequests.slice(0, 6));
console.log('broken imgs:', report.brokenImages.slice(0, 6));
console.log('overflow:', report.overflow);
