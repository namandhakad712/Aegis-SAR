import { chromium } from '@playwright/test';
import { readFileSync } from 'node:fs';

const FIXTURE_RAW = readFileSync(
  '/home/z/my-project/aegis-v5/web/tests/fixtures/manifest.sample.json',
  'utf8',
);
const TINY_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
page.on('pageerror', (e) => console.log('PAGEERROR', String(e)));
await page.route('**/server.arcgisonline.com/**', (r) =>
  r.fulfill({ status: 200, contentType: 'image/png', body: TINY_PNG }),
);
await page.route('**/elevation-tiles-prod/**', (r) =>
  r.fulfill({ status: 200, contentType: 'image/png', body: TINY_PNG }),
);
await page.route('**/data/manifest.json', (r) =>
  r.fulfill({ status: 200, contentType: 'application/json', body: FIXTURE_RAW }),
);
await page.goto('http://127.0.0.1:5173/');
await page.waitForSelector('[data-testid="top-status"]', { timeout: 20000 });
await page.waitForFunction('!!(window.__AEGIS_PICK_READY__ && window.__AEGIS_PICK_READY__())', null, {
  timeout: 20000,
});
const c0 = JSON.parse(FIXTURE_RAW).cases[0];
await page.evaluate(async (c) => {
  await window.__AEGIS_FOCUS__(c[0], c[1]);
}, c0.center);
const p = await page.evaluate(([lng, lat]) => window.__AEGIS_MAP_PROJECT__(lng, lat), [
  c0.center[0],
  c0.center[1],
]);
console.log('PROJECTED', JSON.stringify(p));
await page.waitForTimeout(1200);
await page.screenshot({ path: '/tmp/aegis-focus.png' });

// Hover scan for pointer cursor (map sets cursor=pointer when hover-pick hits).
const hits = [];
for (let y = 300; y <= 560; y += 8) {
  for (let x = 740; x <= 1060; x += 8) {
    await page.mouse.move(x, y);
  }
  const cursor = await page.evaluate(
    "document.querySelector('.maplibregl-canvas') ? document.querySelector('.maplibregl-canvas').style.cursor : ''",
  );
  if (cursor === 'pointer') hits.push(y);
}
console.log('POINTER_ROWS', JSON.stringify(hits));
await browser.close();
