// Retakes the public guide's screenshots (landing/guide/shots/*.webp and landing/shot-ahead.webp) from a LOCAL build.
//
// Run (from frontend/, after `npm run build` and with a backend jar built: see landing/README.md, "Retaking the
// guide's screenshots"):
//   bash scripts/e2e-smoke-backend.sh &                                  # seeded backend on :8083, fake key, no network
//   VITE_API_TARGET=http://127.0.0.1:8083 npx vite preview --host 127.0.0.1 --port 4173 --strictPort &
//   node scripts/guide-shots/capture.mjs [shot-name ...]                 # no names = every shot
// Needs `cwebp` on the PATH. Writes the webp files in place (same names, so the pages are untouched) and PNG copies
// to $GUIDE_SHOTS_TMP (default /tmp/guide-shots). Never touches landing/field-*.webp (genuine photographs).
//
// The seeded backend has no hot topics, tide curve, aurora alert or written summaries, so mock-data.mjs layers
// illustrative content over its real responses by intercepting the API in the browser. Ratings are illustrative.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { launch, openSession } from './session.mjs';
import * as M from './mock-data.mjs';
import { SHOTS } from './shots.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const LANDING = path.resolve(here, '../../../landing');
const TMP = process.env.GUIDE_SHOTS_TMP || path.join(os.tmpdir(), 'guide-shots');
fs.mkdirSync(TMP, { recursive: true });

const wanted = process.argv.slice(2);
const browser = await launch();
const ctx = { browser, openSession, M, LANDING, TMP, save };

/** Screenshots `clip` (CSS px) of the page and writes it as a webp at the original's pixel size. */
async function save(page, name, clip, { file, size, quality = 80 } = {}) {
  const png = path.join(TMP, `${name}.png`);
  // A map view is a fixed overlay: a full-page capture would stretch it, so clip the viewport instead.
  const overlay = (await page.getByTestId('map-screen').count()) > 0;
  await page.screenshot({ path: png, clip, fullPage: !overlay });
  const out = path.join(LANDING, file || `guide/shots/${name}.webp`);
  const args = ['-quiet', '-q', String(quality), '-m', '6'];
  if (size) args.push('-resize', String(size[0]), String(size[1]));
  execFileSync('cwebp', [...args, png, '-o', out]);
  console.log(`${name}: ${fs.statSync(out).size} bytes`);
}

for (const [name, fn] of Object.entries(SHOTS)) {
  if (wanted.length && !wanted.includes(name)) continue;
  try {
    await fn(ctx);
  } catch (e) {
    console.error(`FAILED ${name}: ${e.message.split('\n')[0]}`);
    process.exitCode = 1;
  }
}
await browser.close();
