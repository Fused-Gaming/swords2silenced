// Browser smoke test for the Swords to Silenced site.
// Runs in the Playwright container against BASE_URL (wrangler pages dev).
// Screenshots go to SHOT_DIR when set.
import { chromium } from 'playwright';
import assert from 'node:assert/strict';

const BASE = process.env.BASE_URL ?? 'http://localhost:8788';
const SHOT_DIR = process.env.SHOT_DIR ?? null;
const results = [];

async function check(name, fn) {
  try {
    await fn();
    results.push({ name, ok: true });
    console.log(`PASS ${name}`);
  } catch (err) {
    results.push({ name, ok: false, err });
    console.log(`FAIL ${name}\n     ${String(err.message).split('\n').join('\n     ')}`);
  }
}

// PROXY_SERVER is for sandboxes where the browser must go through an egress proxy; unset by default.
const browser = await chromium.launch(
  process.env.PROXY_SERVER ? { proxy: { server: process.env.PROXY_SERVER } } : {}
);
// IGNORE_HTTPS_ERRORS=1 is for sandboxes whose egress proxy re-signs TLS; off by default.
const ctx = await browser.newContext({
  viewport: { width: 1280, height: 900 },
  deviceScaleFactor: 2,
  ignoreHTTPSErrors: process.env.IGNORE_HTTPS_ERRORS === '1',
});
const page = await ctx.newPage();
const consoleErrors = [];
page.on('pageerror', (e) => consoleErrors.push(String(e)));

const pages = [
  ['/', 'Same building. Different number.'],
  ['/properties', 'What number is on your door?'],
  ['/organizations', 'Whose job was it?'],
  ['/take-action', 'Get it in writing'],
];

for (const [path, h1] of pages) {
  await check(`GET ${path} renders heading`, async () => {
    const res = await page.goto(BASE + path, { waitUntil: 'domcontentloaded' });
    assert.equal(res.status(), 200, `status ${res.status()}`);
    const text = (await page.locator('h1').first().textContent()).trim();
    assert.equal(text, h1);
  });
}

await check('nav marks the current page with aria-current', async () => {
  await page.goto(BASE + '/properties');
  const current = await page.locator('header nav a[aria-current="page"]').textContent();
  assert.equal(current.trim(), 'Properties');
});

await check('unknown path serves the designed 404 page', async () => {
  const res = await page.goto(BASE + '/no-such-page-xyz', { waitUntil: 'domcontentloaded' });
  assert.equal(res.status(), 404);
  assert.match(await page.textContent('h1'), /Nothing at this address/);
});

await check('properties search: "1055" matches one building', async () => {
  await page.goto(BASE + '/properties');
  await page.fill('#q', '1055');
  await page.waitForFunction(() => document.getElementById('msg').textContent.includes('matches'));
  assert.equal((await page.textContent('#msg')).trim(), '1 building matches.');
  const visible = await page.locator('[data-rec]:not([hidden])').count();
  assert.equal(visible, 1);
});

await check('properties search: "mead" matches two buildings', async () => {
  await page.goto(BASE + '/properties');
  await page.fill('#q', 'mead');
  await page.waitForFunction(() => document.getElementById('msg').textContent.includes('buildings match'));
  assert.equal(await page.locator('[data-rec]:not([hidden])').count(), 2);
});

await check('properties search: no-match message', async () => {
  await page.goto(BASE + '/properties');
  await page.fill('#q', 'zzzz');
  await page.waitForFunction(() => document.getElementById('msg').textContent.startsWith('No match'));
  assert.equal(await page.locator('[data-rec]:not([hidden])').count(), 0);
});

await check('take-action: tabs switch letter panes', async () => {
  await page.goto(BASE + '/take-action');
  const tabs = page.locator('[data-tab]');
  const panes = page.locator('[data-pane]');
  assert.equal(await tabs.count(), 5);
  assert.equal(await panes.nth(0).isHidden(), false);
  await tabs.nth(3).click();
  assert.equal(await panes.nth(3).isHidden(), false);
  assert.equal(await panes.nth(0).isHidden(), true);
  assert.equal(await tabs.nth(3).getAttribute('aria-pressed'), 'true');
});

await check('dynamic API: counts match the search rule', async () => {
  const cases = [
    ['', 6],
    ['37th', 2],
    ['1055', 1],
    ['mead', 2],
    ['apgar', 1],
    ['zzzz', 0],
  ];
  for (const [q, want] of cases) {
    const res = await page.request.get(`${BASE}/api/properties?q=${encodeURIComponent(q)}`);
    assert.equal(res.status(), 200, `status for q=${q}`);
    const body = await res.json();
    assert.equal(body.count, want, `count for q="${q}"`);
    assert.equal(body.results.length, want);
  }
});

await check('dynamic API: rejects non-GET methods', async () => {
  const res = await page.request.post(`${BASE}/api/properties`, { data: {} });
  assert.equal(res.status(), 405);
});

await check('dynamic API: responses are not cached', async () => {
  const res = await page.request.get(`${BASE}/api/properties?q=mead`);
  assert.match(res.headers()['cache-control'] ?? '', /no-store/);
});

await check('no uncaught page errors on the four pages', async () => {
  assert.deepEqual(consoleErrors, []);
});

if (SHOT_DIR) {
  for (const [path, name] of [['/', 'home'], ['/properties', 'properties'], ['/organizations', 'organizations'], ['/take-action', 'take-action']]) {
    await page.goto(BASE + path, { waitUntil: 'domcontentloaded' });
    await page.screenshot({ path: `${SHOT_DIR}/${name}.png`, fullPage: true });
  }
}

await browser.close();
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
process.exit(failed.length ? 1 : 0);
