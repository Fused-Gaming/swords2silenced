// Renders the Open Graph cards from site/og/ into PNG files (1200x630).
// Run in the Playwright container: SRC=/src OUT=/out node render-og.mjs
import { chromium } from 'playwright';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';

const SRC = process.env.SRC ?? '/src';
const OUT = process.env.OUT ?? '/out';
const PAGES = ['home', 'properties', 'organizations', 'take-action'];
const TYPES = { '.html': 'text/html', '.json': 'application/json', '.css': 'text/css', '.woff2': 'font/woff2' };

const server = createServer(async (req, res) => {
  const path = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname)).replace(/^(\.\.[/\\])+/, '');
  const file = join(SRC, path === '/' ? 'template.html' : path);
  try {
    const body = await readFile(file);
    res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream' });
    res.end(body);
  } catch {
    res.writeHead(404).end();
  }
});
await new Promise((r) => server.listen(8799, '127.0.0.1', r));

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1200, height: 630 }, deviceScaleFactor: 1 });
for (const key of PAGES) {
  await page.goto(`http://127.0.0.1:8799/template.html?page=${key}`, { waitUntil: 'load' });
  await page.waitForSelector('body[data-ready="1"]');
  await page.locator('#card').screenshot({ path: join(OUT, `${key}.png`) });
  console.log(`rendered ${key}.png`);
}
await browser.close();
server.close();
