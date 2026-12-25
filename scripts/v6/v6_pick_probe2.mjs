// Deep pick diagnostic: direct layer.pick at anchor + ray geometry dump.
import { chromium } from '/home/z/my-project/aegis-v5/web/node_modules/@playwright/test/index.mjs';

const [, , url = 'http://127.0.0.1:5173/', lngS, latS] = process.argv;
const lng = Number(lngS);
const lat = Number(latS);

const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const logs = [];
page.on('console', (m) => logs.push(`${m.type()}: ${m.text()}`));
page.on('pageerror', (e) => logs.push(`PAGEERROR: ${e}`));

await page.goto(url, { waitUntil: 'domcontentloaded' });
await page.waitForSelector('[data-testid="top-status"]', { timeout: 45000 });
await page.waitForFunction('!!(window.__AEGIS_PICK_READY__ && window.__AEGIS_PICK_READY__())', null, { timeout: 30000 });
await page.evaluate(async (c) => { await window.__AEGIS_FOCUS__(c[0], c[1]); }, [lng, lat]);
await page.waitForTimeout(900);

const info = await page.evaluate(([lo, la]) => {
  const p = window.__AEGIS_MAP_PROJECT__(lo, la);
  const el = document.elementFromPoint(p.x, p.y);
  const picks = [];
  for (const dy of [0, -30, -60, -100, -140, -180, -220, -260, 30, 60]) {
    picks.push(`${dy}:${window.__AEGIS_PICK__(p.x, p.y + dy)}`);
  }
  return {
    proj: p,
    elementAt: el ? `${el.tagName}.${(el.className || '').toString().slice(0, 60)}` : 'NONE',
    directPicks: picks,
    glVersion: (() => {
      const c = document.querySelector('.map-container canvas');
      return c ? c.width + 'x' + c.height : 'no canvas';
    })(),
  };
}, [lng, lat]);

console.log(JSON.stringify(info, null, 1));
console.log('LOGS:', logs.filter((l) => !l.startsWith('debug: [vite')).slice(0, 12).join('\n'));
await browser.close();
