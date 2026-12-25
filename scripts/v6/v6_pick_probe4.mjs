// Dump full MVP matrix + manual projection of every beacon node.
import { chromium } from '/home/z/my-project/aegis-v5/web/node_modules/@playwright/test/index.mjs';

const [, , url = 'http://127.0.0.1:5173/', lngS, latS] = process.argv;
const lng = Number(lngS);
const lat = Number(latS);

const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
page.on('pageerror', (e) => console.log('PAGEERROR:', e));

await page.goto(url, { waitUntil: 'domcontentloaded' });
await page.waitForSelector('[data-testid="top-status"]', { timeout: 45000 });
await page.waitForFunction('!!(window.__AEGIS_PICK_READY__ && window.__AEGIS_PICK_READY__())', null, { timeout: 30000 });
await page.evaluate(async (c) => { await window.__AEGIS_FOCUS__(c[0], c[1]); }, [lng, lat]);
await page.waitForTimeout(1200);

const info = await page.evaluate(() => {
  const L = window.__AEGIS_LAYER__();
  const e = L.camera.projectionMatrix.elements;
  const rows = [];
  for (let r = 0; r < 4; r++) {
    rows.push([e[r], e[r + 4], e[r + 8], e[r + 12]].map((x) => x.toFixed(6)).join('  '));
  }
  const nodes = L.nodes.map((n) => {
    const wp = n.group.position;
    const cw = e[3] * wp.x + e[7] * wp.y + e[11] * wp.z + e[15];
    const cx = e[0] * wp.x + e[4] * wp.y + e[8] * wp.z + e[12];
    const cy = e[1] * wp.x + e[5] * wp.y + e[9] * wp.z + e[13];
    const cz = e[2] * wp.x + e[6] * wp.y + e[10] * wp.z + e[14];
    return {
      id: n.id,
      wp: [wp.x.toFixed(7), wp.y.toFixed(7), wp.z.toFixed(9)],
      cw: cw.toFixed(6),
      ndc: [cw !== 0 ? (cx / cw).toFixed(4) : 'INF', cw !== 0 ? (cy / cw).toFixed(4) : 'INF', cw !== 0 ? (cz / cw).toFixed(4) : 'INF'],
      upm: n.upm,
    };
  });
  const invDet = L.camera.projectionMatrixInverse.elements[0];
  return { matrixRows: rows, nodes, invDetFirst: invDet.toFixed(6) };
});

console.log(JSON.stringify(info, null, 1));
await browser.close();
