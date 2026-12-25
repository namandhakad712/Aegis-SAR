// AEGIS v6 pick diagnostic probe — boots the console, focuses a real case,
// probes the beacon pick path, and screenshots the beacon area.
// Usage: node /home/z/my-project/scripts/v6_pick_probe.mjs <url> <lng> <lat> <outPrefix>
import { chromium } from '/home/z/my-project/aegis-v5/web/node_modules/@playwright/test/index.mjs';

const [, , url = 'http://127.0.0.1:5173/', lngS, latS, outPrefix = '/tmp/probe'] = process.argv;
const lng = Number(lngS);
const lat = Number(latS);

const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const logs = [];
page.on('console', (m) => logs.push(`${m.type()}: ${m.text()}`));
page.on('pageerror', (e) => logs.push(`PAGEERROR: ${e}`));
page.on('requestfailed', (r) => logs.push(`REQFAIL: ${r.url().slice(0, 120)} ${r.failure()?.errorText}`));

await page.goto(url, { waitUntil: 'domcontentloaded' });
await page.waitForSelector('[data-testid="top-status"]', { timeout: 45000 });
await page.waitForFunction('!!(window.__AEGIS_PICK_READY__ && window.__AEGIS_PICK_READY__())', null, { timeout: 30000 });

const proj = await page.evaluate(([lo, la]) => window.__AEGIS_MAP_PROJECT__(lo, la), [lng, lat]);
await page.evaluate(async (c) => { await window.__AEGIS_FOCUS__(c[0], c[1]); }, [lng, lat]);
await page.waitForTimeout(700);
const proj2 = await page.evaluate(([lo, la]) => window.__AEGIS_MAP_PROJECT__(lo, la), [lng, lat]);
const pickReady = await page.evaluate('window.__AEGIS_PICK_READY__()');
const webgl = await page.evaluate(() => {
  const c = document.querySelector('.map-container canvas');
  if (!c) return 'NO CANVAS';
  const gl = c.getContext('webgl2') || c.getContext('webgl');
  if (!gl) return 'NO GL CONTEXT';
  return `GL ok ${gl.getParameter(gl.VERSION)} | drawingBuffer ${gl.drawingBufferWidth}x${gl.drawingBufferHeight}`;
});

await page.screenshot({ path: `${outPrefix}_full.png` });
// zoom into the beacon area (crop 400x400 around projected point)
await page.screenshot({
  path: `${outPrefix}_crop.png`,
  clip: { x: Math.max(0, proj2.x - 200), y: Math.max(0, proj2.y - 260), width: 400, height: 420 },
});

// click exactly at the projected anchor and after each dy, log drawer visibility
const results = [];
const drawer = page.getByTestId('case-drawer');
for (const dy of [0, -40, -80, -120, -160, -200, -240, 40]) {
  await page.mouse.click(proj2.x, proj2.y + dy);
  await page.waitForTimeout(420);
  const vis = await drawer.isVisible().catch(() => false);
  results.push(`dy=${dy} -> drawer=${vis}`);
  if (vis) break;
}
console.log('PROJ before focus:', JSON.stringify(proj));
console.log('PROJ after focus :', JSON.stringify(proj2), '| pickReady:', pickReady);
console.log('WEBGL:', webgl);
console.log('CLICKS:', results.join(' | '));
console.log('CONSOLE LOG TAIL (last 25):');
console.log(logs.slice(-25).join('\n'));
await browser.close();
