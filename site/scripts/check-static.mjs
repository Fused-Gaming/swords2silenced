// Static preflight: every local link and asset in public/ resolves, the
// dataset parses, and the Pages Function source compiles.
// Run inside a container: node scripts/check-static.mjs (cwd = site/)
import { readFile, readdir, stat } from 'node:fs/promises';
import { join, dirname, resolve } from 'node:path';
import { execFileSync } from 'node:child_process';

const root = resolve('public');
const failures = [];

async function walk(dir) {
  const out = [];
  for (const e of await readdir(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) out.push(...(await walk(p)));
    else out.push(p);
  }
  return out;
}

const files = await walk(root);
const htmlFiles = files.filter((f) => f.endsWith('.html'));
const attrRe = /(?:href|src)="([^"]+)"/g;

for (const file of htmlFiles) {
  const html = await readFile(file, 'utf8');
  for (const [, raw] of html.matchAll(attrRe)) {
    if (/^(https?:|mailto:|#|data:)/.test(raw)) continue;
    const [pathPart] = raw.split(/[?#]/);
    if (!pathPart) continue;
    // Clean URLs: "/properties" is served from properties.html.
    const candidates = [
      join(root, pathPart),
      join(root, pathPart + '.html'),
      join(root, pathPart, 'index.html'),
    ];
    let ok = false;
    for (const c of candidates) {
      try {
        if ((await stat(c)).isFile()) ok = true;
      } catch {
        /* keep looking */
      }
    }
    if (!ok) failures.push(`${file}: unresolved link "${raw}"`);
  }
}

// Dataset must parse and every record needs the fields the Function reads.
const dataPath = resolve('data/properties.json');
const data = JSON.parse(await readFile(dataPath, 'utf8'));
for (const p of data.properties) {
  for (const key of ['id', 'address', 'aliases', 'searchTerms', 'acquired']) {
    if (p[key] === undefined) failures.push(`properties.json: ${p.id ?? '?'} missing ${key}`);
  }
}
if (data.properties.length !== 6) {
  failures.push(`properties.json: expected 6 buildings, found ${data.properties.length}`);
}

// Pages Function and client scripts must at least parse.
for (const f of ['functions/api/properties.js', 'public/assets/properties.js', 'public/assets/take-action.js']) {
  try {
    execFileSync(process.execPath, ['--check', f], { stdio: 'pipe' });
  } catch (err) {
    failures.push(`${f}: syntax check failed\n${err.stderr?.toString() ?? err}`);
  }
}

console.log(`checked ${htmlFiles.length} html files, ${files.length} files total`);
if (failures.length) {
  console.error(failures.map((f) => `FAIL ${f}`).join('\n'));
  process.exit(1);
}
console.log('static checks passed');
