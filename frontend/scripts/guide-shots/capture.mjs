// Retakes the public guide's screenshots (landing/guide/shots/*.webp and landing/shot-ahead.webp) from a LOCAL build.
// Some committed pictures are captures from the live app instead (PRODUCTION_CAPTURES below).
//
// Run (from frontend/, after `npm run build` and with a backend jar built: see landing/README.md, "Retaking the
// guide's screenshots"):
//   bash scripts/e2e-smoke-backend.sh &                                  # seeded backend on :8083, fake key, no network
//   VITE_API_TARGET=http://127.0.0.1:8083 npx vite preview --host 127.0.0.1 --port 4173 --strictPort &
//   node scripts/guide-shots/capture.mjs [shot-name ...]                 # no names = every shot but the production ones
//   node scripts/guide-shots/capture.mjs --warnings                      # every shot that shows a weather warning
// The WARNING_SHOTS pictures are live captures, so naming one, or --warnings, overwrites it with a local sample.
// A shot in WARNING_SHOTS (shots.mjs) is taken twice, dark then light; the light picture is written beside the dark one
// with a `-light` suffix. Those shots also draw the real basemap, so a run that takes one needs to reach
// server.arcgisonline.com (through HTTPS_PROXY where set); every other shot stubs the tiles with a flat colour.
// Needs `cwebp` (libwebp), found by absolute path: $CWEBP (absolute) or /opt/homebrew/bin, /usr/local/bin, /usr/bin. Writes the webp files in place (same names, so the pages are untouched) and PNG copies
// to $GUIDE_SHOTS_TMP (default: a private mkdtemp directory, removed at the end of the run). Never touches landing/field-*.webp (genuine photographs).
//
// The seeded backend has no hot topics, tide curve, aurora alert or written summaries, so mock-data.mjs layers
// illustrative content over its real responses by intercepting the API in the browser. Ratings are illustrative.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { closeTiles, launch, openSession, settleTiles } from './session.mjs';
import * as M from './mock-data.mjs';
import { SHOTS, WARNING_SHOTS } from './shots.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const LANDING = path.resolve(here, '../../../landing');
const OWN_TMP = !process.env.GUIDE_SHOTS_TMP;
// mkdtemp creates the directory with mode 0700, so other users cannot pre-create or read it.
const TMP = OWN_TMP ? fs.mkdtempSync(path.join(os.tmpdir(), 'guide-shots-')) : process.env.GUIDE_SHOTS_TMP;
if (!OWN_TMP) fs.mkdirSync(TMP, { recursive: true });

/** Removes the temp directory when this run created it (never a directory supplied through the environment). */
function cleanTmp() {
  if (OWN_TMP) fs.rmSync(TMP, { recursive: true, force: true });
}

/** Resolves cwebp to an absolute path (no PATH lookup): $CWEBP if set, else the first standard install location. */
function resolveCwebp() {
  const fromEnv = process.env.CWEBP;
  if (fromEnv) {
    if (!path.isAbsolute(fromEnv)) {
      console.error(`CWEBP must be an absolute path, got "${fromEnv}".`);
      cleanTmp();
      process.exit(1);
    }
    return fromEnv;
  }
  const found = ['/opt/homebrew/bin/cwebp', '/usr/local/bin/cwebp', '/usr/bin/cwebp'].find((p) => fs.existsSync(p));
  if (!found) {
    console.error('cwebp not found: install libwebp (e.g. `brew install webp`) or set CWEBP to its absolute path.');
    cleanTmp();
    process.exit(1);
  }
  return found;
}
// GUIDE_SHOTS_TRIAL=<dir> writes each shot there as a PNG at its final pixel size, leaves landing/ alone, and needs no cwebp.
const TRIAL = process.env.GUIDE_SHOTS_TRIAL;
if (TRIAL) fs.mkdirSync(TRIAL, { recursive: true });
const CWEBP_PATH = TRIAL ? null : resolveCwebp();

const args = process.argv.slice(2);
const wanted = args.includes('--warnings')
  ? [...new Set([...args.filter((a) => a !== '--warnings'), ...WARNING_SHOTS])]
  : args;
const unknown = wanted.filter((n) => !Object.hasOwn(SHOTS, n));
if (unknown.length) {
  console.error(`No such shot: ${unknown.join(', ')}`);
  cleanTmp();
  process.exit(1);
}
// These files are production captures, so a run with no names must not overwrite them with local ones.
const PRODUCTION_CAPTURES = new Set(['this-week-phone', 'shot-ahead', ...WARNING_SHOTS]);
const browser = await launch();

/** What a shot is handed: its sessions and its saved files follow the theme it is being taken in. */
function contextFor(theme, realTiles) {
  return {
    browser,
    openSession: (b, opts) => openSession(b, { ...opts, colorScheme: theme, realTiles }),
    M,
    LANDING,
    TMP,
    save: (page, name, clip, opts = {}) => save(page, name, clip, { ...opts, theme }),
  };
}

/** Screenshots `clip` (CSS px) of the page and writes it as a webp at the original's pixel size. */
async function save(page, name, clip, { file, size, quality = 80, pad = null, theme = 'dark' } = {}) {
  const suffix = theme === 'light' ? '-light' : '';
  const label = `${name}${suffix}`;
  const png = path.join(TMP, `${label}.png`);
  // A map view is a fixed overlay: a full-page capture would stretch it, so clip the viewport instead.
  const overlay = (await page.getByTestId('map-screen').count()) > 0;
  await settleTiles(page);
  await page.screenshot({ path: png, clip, fullPage: !overlay });
  // A pad (CSS px per side) adds guide-crop background around the capture, so annotation pins can sit beside content.
  if (pad) await padPng(png, await page.evaluate(() => window.devicePixelRatio), pad);
  if (TRIAL) {
    await trialPng(png, path.join(TRIAL, `${label}.png`), size);
    console.log(`${label}: trial`);
    return;
  }
  const out = path.join(LANDING, (file || `guide/shots/${name}.webp`).replace(/\.webp$/, `${suffix}.webp`));
  const args = ['-quiet', '-q', String(quality), '-m', '6'];
  if (size) args.push('-resize', String(size[0]), String(size[1]));
  execFileSync(CWEBP_PATH, [...args, png, '-o', out]);
  console.log(`${label}: ${fs.statSync(out).size} bytes`);
}

/** Writes a PNG at the size the finished picture would have. */
async function trialPng(from, to, size) {
  if (!size) return fs.copyFileSync(from, to);
  const page = await browser.newPage();
  const b64 = fs.readFileSync(from).toString('base64');
  const out = await page.evaluate(async ({ data, w, h }) => {
    const img = new Image();
    img.src = `data:image/png;base64,${data}`;
    await img.decode();
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const g = canvas.getContext('2d');
    g.imageSmoothingQuality = 'high';
    g.drawImage(img, 0, 0, w, h);
    return canvas.toDataURL('image/png').split(',')[1];
  }, { data: b64, w: size[0], h: size[1] });
  fs.writeFileSync(to, Buffer.from(out, 'base64'));
  return page.close();
}

/** Draws the PNG onto a larger canvas of the figure's own background colour and writes it back. */
async function padPng(png, dpr, { top = 0, right = 0, bottom = 0, left = 0 }) {
  const page = await browser.newPage();
  const b64 = fs.readFileSync(png).toString('base64');
  const out = await page.evaluate(async ({ b64: data, dpr: r, top: t, right: rt, bottom: bt, left: lf }) => {
    const img = new Image();
    img.src = `data:image/png;base64,${data}`;
    await img.decode();
    const canvas = document.createElement('canvas');
    canvas.width = img.width + Math.round((lf + rt) * r);
    canvas.height = img.height + Math.round((t + bt) * r);
    const g = canvas.getContext('2d');
    g.fillStyle = '#140f0c';
    g.fillRect(0, 0, canvas.width, canvas.height);
    g.drawImage(img, Math.round(lf * r), Math.round(t * r));
    return canvas.toDataURL('image/png').split(',')[1];
  }, { b64, dpr, top, right, bottom, left });
  fs.writeFileSync(png, Buffer.from(out, 'base64'));
  await page.close();
}

try {
  for (const [name, fn] of Object.entries(SHOTS)) {
    if (wanted.length ? !wanted.includes(name) : PRODUCTION_CAPTURES.has(name)) continue;
    for (const theme of WARNING_SHOTS.includes(name) ? ['dark', 'light'] : ['dark']) {
      try {
        await fn(contextFor(theme, WARNING_SHOTS.includes(name)));
      } catch (e) {
        console.error(`FAILED ${name} (${theme}): ${e.message.split('\n')[0]}`);
        process.exitCode = 1;
      }
    }
  }
  await browser.close();
  const tiles = await closeTiles();
  if (tiles) console.log(`basemap tiles fetched: ${tiles}`);
} finally {
  cleanTmp();
}
