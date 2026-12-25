// Introspect the beacons layer internals: renderer stats, matrix, node position,
// and manual NDC projection of the beacon through the injected camera.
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
await page.waitForTimeout(1200);

const info = await page.evaluate(([lo, la]) => {
  const L = window.__AEGIS_LAYER__();
  if (!L) return 'NO LAYER';
  const r = L.renderer.info;
  const n0 = L.nodes[0];
  const cam = L.camera;
  const p = window.__AEGIS_MAP_PROJECT__(lo, la);
  const out = {
    renderCalls: r.render.calls,
    triangles: r.render.triangles,
    nodes: L.nodes.length,
    pickMeshes: L.pickMeshes.length,
    node0Pos: n0 ? Array.from(n0.group.position.toArray()).map((x) => x.toFixed(6)) : null,
    node0Scale: n0 ? n0.group.scale.x : null,
    projElems: Array.from(cam.projectionMatrix.elements).map((x) => x.toFixed(4)).slice(0, 8),
    mapProj: p,
    time: performance.now(),
  };
  // manual NDC check via the pick mesh world matrix
  return out;
}, [lng, lat]);

console.log(JSON.stringify(info, null, 1));
await page.waitForTimeout(300);
const info2 = await page.evaluate(() => {
  const L = window.__AEGIS_LAYER__();
  return { renderCallsAfterMoreFrames: L.renderer.info.render.calls, frame: L.renderer.info.render.frame };
});
console.log(JSON.stringify(info2));
console.log('LOGS:', logs.filter((l) => !l.startsWith('debug: [vite')).slice(0, 10).join('\n'));
await browser.close();
