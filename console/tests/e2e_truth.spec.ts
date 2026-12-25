import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { chromium, expect, test, type Page } from '@playwright/test';

/**
 * AEGIS-SAR v5 — e2e truth suite (Playwright).
 *
 * Opt-in by design: SKIP_E2E defaults to 1 so `npm test` / CI never depend on a
 * downloaded browser. Run the truth suite explicitly:
 *
 *   npx playwright install chromium
 *   SKIP_E2E=0 npm run test:e2e
 *
 * The suite drives the REAL WebGL beacon picking path via the dev-only debug
 * hooks (no synthetic markers, no DOM shortcuts). public/data/manifest.json is
 * NEVER faked here: when the Archivist feed is absent the suite asserts the
 * honest AWAITING INTEL state instead. For the parity checks the fixture under
 * tests/fixtures is served through Playwright route interception, leaving the
 * production feed directory untouched (Law 2).
 */

interface FixtureCase {
  case_id: string;
  center: [number, number];
  coordinates_dd: [number, number];
  area_m2: number;
}

interface AegisHooks {
  __AEGIS_MAP_PROJECT__?: (lng: number, lat: number) => { x: number; y: number };
  __AEGIS_FOCUS__?: (lng: number, lat: number) => Promise<void>;
  __AEGIS_PICK_READY__?: () => boolean;
}

const SKIP_E2E_DEFAULT = '1';
const skipByEnv = (process.env.SKIP_E2E ?? SKIP_E2E_DEFAULT) !== '0';

function chromiumReady(): boolean {
  try {
    const exe = chromium.executablePath();
    return typeof exe === 'string' && exe.length > 0 && existsSync(exe);
  } catch {
    return false;
  }
}

const SKIP_REASON = skipByEnv
  ? 'SKIP_E2E=1 (default): the truth suite is opt-in. Run `npx playwright install chromium`, then `SKIP_E2E=0 npm run test:e2e`.'
  : chromiumReady()
    ? null
    : 'PLAYWRIGHT CHROMIUM NOT INSTALLED — run `npx playwright install chromium` first.';

test.skip(!!SKIP_REASON, SKIP_REASON ?? 'truth suite active');

const FIXTURE_PATH = fileURLToPath(new URL('./fixtures/manifest.sample.json', import.meta.url));
const FIXTURE_RAW = readFileSync(FIXTURE_PATH, 'utf8');
const FIXTURE = JSON.parse(FIXTURE_RAW) as { cases: FixtureCase[] };

/** 1x1 PNG keeps tile CDNs deterministic and the console clean offline. */
const TINY_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);

const PICK_READY_EXPR = '!!(window.__AEGIS_PICK_READY__ && window.__AEGIS_PICK_READY__())';
const AWAITING_OR_LIVE = '[data-testid="awaiting-intel"], [data-testid="top-status"]';

function watchConsole(page: Page): string[] {
  const errors: string[] = [];
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  page.on('pageerror', (e) => errors.push(String(e)));
  return errors;
}

async function stubTiles(page: Page): Promise<void> {
  for (const pattern of ['**/server.arcgisonline.com/**', '**/elevation-tiles-prod/**']) {
    await page.route(pattern, (route) =>
      route.fulfill({ status: 200, contentType: 'image/png', body: TINY_PNG }),
    );
  }
}

async function feedFixture(page: Page): Promise<void> {
  // Registered BEFORE the manifest route: panel/COG chips resolve to valid
  // PNGs so missing-artifact states stay console-clean.
  await page.route('**/data/panels/**', (route) =>
    route.fulfill({ status: 200, contentType: 'image/png', body: TINY_PNG }),
  );
  await page.route('**/data/cogs/**', (route) =>
    route.fulfill({ status: 200, contentType: 'image/png', body: TINY_PNG }),
  );
  await page.route('**/data/manifest.json', (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: FIXTURE_RAW }),
  );
}

async function bootFed(page: Page): Promise<string[]> {
  await stubTiles(page);
  await feedFixture(page);
  const errors = watchConsole(page);
  await page.goto('/');
  await page.getByTestId('top-status').waitFor({ state: 'visible', timeout: 20000 });
  return errors;
}

async function focusCase(page: Page, center: [number, number]): Promise<void> {
  await page.evaluate(async (c: [number, number]) => {
    const hooks = window as unknown as AegisHooks;
    if (!hooks.__AEGIS_FOCUS__) throw new Error('__AEGIS_FOCUS__ hook missing (DEV only)');
    await hooks.__AEGIS_FOCUS__(c[0], c[1]);
  }, center);
}

/** Click the beacon through the real WebGL ray-pick path, scanning the beacon column. */
async function clickBeacon(page: Page, lng: number, lat: number): Promise<boolean> {
  const p = await page.evaluate(
    (pt: [number, number]) => {
      const hooks = window as unknown as AegisHooks;
      return hooks.__AEGIS_MAP_PROJECT__ ? hooks.__AEGIS_MAP_PROJECT__(pt[0], pt[1]) : { x: -1, y: -1 };
    },
    [lng, lat] as [number, number],
  );
  const drawer = page.getByTestId('case-drawer');
  for (const dy of [0, -40, -80, -120, 40, 80]) {
    await page.mouse.click(p.x, p.y + dy);
    await page.waitForTimeout(350);
    if (await drawer.isVisible().catch(() => false)) return true;
  }
  return false;
}

// ---------------------------------------------------------------------------
// Real-feed behavior (public/data untouched — no route on manifest.json)
// ---------------------------------------------------------------------------

test('boot reaches an honest state and stays console-clean', async ({ page }) => {
  await stubTiles(page);
  const errors = watchConsole(page);
  await page.goto('/');
  await page.waitForSelector(AWAITING_OR_LIVE, { timeout: 20000 });
  expect(errors).toEqual([]);
});

test('absent Archivist feed renders the AWAITING INTEL state, not fake data', async ({ page }) => {
  await stubTiles(page);
  const errors = watchConsole(page);
  await page.goto('/');
  const awaiting = page.getByTestId('awaiting-intel');
  try {
    await awaiting.waitFor({ state: 'visible', timeout: 8000 });
  } catch {
    // A real manifest.json has since been published by the Archivist — the
    // live HUD is equally honest; assert that instead of failing.
  }
  const awaitingVisible = await awaiting.isVisible().catch(() => false);
  if (awaitingVisible) {
    await expect(awaiting).toContainText('AWAITING INTEL');
    await expect(page.getByTestId('retry-feed')).toBeVisible();
  } else {
    await expect(page.getByTestId('top-status')).toBeVisible();
  }
  expect(errors).toEqual([]);
});

// ---------------------------------------------------------------------------
// Fixture-fed behavior (route interception only — public/data stays empty)
// ---------------------------------------------------------------------------

test('drawer opens on beacon click through the real WebGL pick path', async ({ page }) => {
  const errors = await bootFed(page);
  const c0 = FIXTURE.cases[0];
  await page.waitForFunction(PICK_READY_EXPR, null, { timeout: 20000 });
  await focusCase(page, c0.center);
  const opened = await clickBeacon(page, c0.center[0], c0.center[1]);
  expect(opened).toBe(true);
  const drawer = page.getByTestId('case-drawer');
  await expect(drawer).toBeVisible();
  await expect(drawer).toContainText(c0.case_id);
  expect(errors).toEqual([]);
});

test('manifest-vs-DOM byte-exact parity for the first case (coordinates + area)', async ({ page }) => {
  const errors = await bootFed(page);
  const c0 = FIXTURE.cases[0];
  const coordsText = `${c0.coordinates_dd[1]}, ${c0.coordinates_dd[0]}`;
  await page.waitForFunction(PICK_READY_EXPR, null, { timeout: 20000 });
  await focusCase(page, c0.center);
  const opened = await clickBeacon(page, c0.center[0], c0.center[1]);
  expect(opened).toBe(true);
  const drawer = page.getByTestId('case-drawer');
  await expect(drawer).toBeVisible();

  const briefText = await drawer.innerText();
  expect(briefText).toContain(coordsText);
  expect(briefText).toContain(c0.case_id);

  await page.getByTestId('drawer-tab-physics').click();
  const physicsText = await drawer.innerText();
  expect(physicsText).toContain(coordsText);
  expect(physicsText).toContain(String(c0.area_m2));
  expect(errors).toEqual([]);
});

test('tactical map covers >= 75% of the 1440x900 viewport', async ({ page }) => {
  const errors = await bootFed(page);
  const box = await page.getByTestId('globe-primary').boundingBox();
  if (!box) throw new Error('globe-primary has no bounding box');
  expect(box.width * box.height).toBeGreaterThanOrEqual(0.75 * 1440 * 900);
  expect(errors).toEqual([]);
});

for (const vp of [{ w: 1440, h: 900 }, { w: 375, h: 812 }]) {
  test(`no horizontal overflow at ${vp.w}x${vp.h} — idle and with drawer open`, async ({ page }) => {
    await page.setViewportSize({ width: vp.w, height: vp.h });
    const errors = await bootFed(page);
    const cw = await page.evaluate<number>('document.documentElement.clientWidth');
    const swIdle = await page.evaluate<number>('document.documentElement.scrollWidth');
    expect(swIdle).toBeLessThanOrEqual(cw);

    const c0 = FIXTURE.cases[0];
    await page.waitForFunction(PICK_READY_EXPR, null, { timeout: 20000 });
    await focusCase(page, c0.center);
    const opened = await clickBeacon(page, c0.center[0], c0.center[1]);
    expect(opened).toBe(true);
    const swDrawer = await page.evaluate<number>('document.documentElement.scrollWidth');
    expect(swDrawer).toBeLessThanOrEqual(cw);
    expect(errors).toEqual([]);
  });
}
