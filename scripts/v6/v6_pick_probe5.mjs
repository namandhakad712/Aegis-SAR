// Focus each REAL manifest case center and validate the pick hit at map.project.
import { chromium } from '/home/z/my-project/aegis-v5/web/node_modules/@playwright/test/index.mjs';

const url = process.argv[2] || 'http://127.0.0.1:5173/';
const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const errors = [];
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
page.on('pageerror', (e) => errors.push(String(e)));

await page.goto(url, { waitUntil: 'domcontentloaded' });
await page.waitForSelector('[data-testid="top-status"]', { timeout: 45000 });
const cases = await page.evaluate(async () => {
  const m = await (await fetch('data/manifest.json')).json();
  return m.cases.map((c) => ({ id: c.case_id, center: c.center }));
});
await page.waitForFunction('!!(window.__AEGIS_PICK_READY__ && window.__AEGIS_PICK_READY__())', null, { timeout: 30000 });

for (const c of cases) {
  await page.evaluate(async (cc) => { await window.__AEGIS_FOCUS__(cc[0], cc[1]); }, c.center);
  await page.waitForTimeout(600);
  const r = await page.evaluate((cc) => {
    const p = window.__AEGIS_MAP_PROJECT__(cc[0], cc[1]);
    const hits = {};
    for (const dy of [0, -20, -40, -70, -110]) {
      hits[dy] = window.__AEGIS_PICK__(p.x, p.y + dy);
    }
    // also click through the real map event path
    return { proj: p, hits };
  }, c.center);
  const hit = Object.values(r.hits).find((v) => v);
  console.log(`${c.id}: proj=(${r.proj.x.toFixed(0)},${r.proj.y.toFixed(0)}) hits=${JSON.stringify(r.hits)} -> ${hit ? 'PICK OK' : 'MISS'}`);
  if (hit) {
    await page.mouse.click(r.proj.x, r.proj.y - 20);
    await page.waitForTimeout(500);
    const drawer = await page.getByTestId('case-drawer').isVisible().catch(() => false);
    console.log(`  drawer after click: ${drawer}`);
    if (drawer) await page.getByTestId('drawer-close').click();
  }
}
console.log('CONSOLE ERRORS:', errors.length === 0 ? 'NONE' : errors.join(' | '));
await browser.close();
