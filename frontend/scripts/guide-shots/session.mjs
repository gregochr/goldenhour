// Shared plumbing for capture.mjs: a signed-in browser page with the third parties stubbed and the API patched.
import { chromium } from '@playwright/test';

import zlib from 'node:zlib';

export const ORIGIN = process.env.GUIDE_SHOTS_ORIGIN || 'http://127.0.0.1:4173';

// A flat dark-grey basemap tile (the smoke suite stubs tiles the same way), so the map draws only PhotoCast's own layers.
const PNG_1X1 = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAQAAAAEACAIAAADTED8xAAACv0lEQVR4nO3TMQEAIAzAMEDQDvyLQwZHEwV9umfugqrzOwB+MgBpBiDNAKQZgDQDkGYA0gxAmgFIMwBpBiDNAKQZgDQDkGYA0gxAmgFIMwBpBiDNAKQZgDQDkGYA0gxAmgFIMwBpBiDNAKQZgDQDkGYA0gxAmgFIMwBpBiDNAKQZgDQDkGYA0gxAmgFIMwBpBiDNAKQZgDQDkGYA0gxAmgFIMwBpBiDNAKQZgDQDkGYA0gxAmgFIMwBpBiDNAKQZgDQDkGYA0gxAmgFIMwBpBiDNAKQZgDQDkGYA0gxAmgFIMwBpBiDNAKQZgDQDkGYA0gxAmgFIMwBpBiDNAKQZgDQDkGYA0gxAmgFIMwBpBiDNAKQZgDQDkGYA0gxAmgFIMwBpBiDNAKQZgDQDkGYA0gxAmgFIMwBpBiDNAKQZgDQDkGYA0gxAmgFIMwBpBiDNAKQZgDQDkGYA0gxAmgFIMwBpBiDNAKQZgDQDkGYA0gxAmgFIMwBpBiDNAKQZgDQDkGYA0gxAmgFIMwBpBiDNAKQZgDQDkGYA0gxAmgFIMwBpBiDNAKQZgDQDkGYA0gxAmgFIMwBpBiDNAKQZgDQDkGYA0gxAmgFIMwBpBiDNAKQZgDQDkGYA0gxAmgFIMwBpBiDNAKQZgDQDkGYA0gxAmgFIMwBpBiDNAKQZgDQDkGYA0gxAmgFIMwBpBiDNAKQZgDQDkGYA0gxAmgFIMwBpBiDNAKQZgDQDkGYA0gxAmgFIMwBpBiDNAKQZgDQDkGYA0gxAmgFIMwBpBiDNAKQZgDQDkGYA0gxAmgFIMwBpBiDNAKQZgDQDkGYA0gxAmgFIMwBpBiDNAKQZgDQDkGYA0gxAmgFIMwBpBiDNAKQZgDQDkGYA0gxAmgFIMwBpBiDNAKQZgDQDkGYA0gxAmgFIMwBpBiDNAKQZgDQDkGYA0h7UEgKONNGxDQAAAABJRU5ErkJggg==',
  'base64',
);

// The labels-only reference layer: fully transparent, so the flat base tile shows no seams.
const PNG_CLEAR = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAQAAAAEACAYAAABccqhmAAABFUlEQVR4nO3BMQEAAADCoPVP7WsIoAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAeAMBPAABPO1TCQAAAABJRU5ErkJggg==',
  'base64',
);

/** A 256 x 256 PNG of one flat colour. */
function flatPng([r, g, b]) {
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type), data]);
    const out = Buffer.alloc(body.length + 8);
    out.writeUInt32BE(data.length, 0);
    body.copy(out, 4);
    out.writeUInt32BE(zlib.crc32(body), body.length + 4);
    return out;
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(256, 0);
  head.writeUInt32BE(256, 4);
  head.set([8, 2, 0, 0, 0], 8); // 8 bits, RGB
  const row = Buffer.alloc(1 + 256 * 3);
  for (let i = 0; i < 256; i += 1) row.set([r, g, b], 1 + i * 3);
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', head),
    chunk('IDAT', zlib.deflateSync(Buffer.concat(Array(256).fill(row)))),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

// The light page's basemap stub: a flat pale grey, and the container behind it to match.
const PNG_LIGHT = flatPng([212, 212, 213]);
const CONTAINER_BG = { dark: '#2e2e32', light: '#d4d4d5' };

const TURNSTILE_STUB = `window.turnstile = {
  render: function (el, o) { o.callback('e2e-token'); return 'w1'; },
  remove: function () {},
};`;

/** The seeded Pro reader (E2eRoleUsers). */
const PRO = { username: 'pro', password: 'E2ePro#Pass1' };

/**
 * Opens a signed-in page.
 *
 * @param {import('@playwright/test').Browser} browser the launched browser
 * @param {{width:number, height:number, now?:string, patch?:Record<string,(body:any)=>any>,
 *   replace?:Record<string,(body:any)=>any>, colorScheme?:'dark'|'light'}} opts
 *   `now` fixes the browser clock (ISO instant); `patch` maps an API path to a function that edits the REAL response
 *   body; `replace` maps a path to a function that supplies the whole body (no backend call).
 * @returns {Promise<{page:import('@playwright/test').Page, context:import('@playwright/test').BrowserContext}>}
 */
export async function openSession(browser, { width, height, scale = 2, now, patch = {}, replace = {}, role = PRO, colorScheme = 'dark' }) {
  const context = await browser.newContext({
    viewport: { width, height },
    deviceScaleFactor: scale,
    serviceWorkers: 'block',
    baseURL: ORIGIN,
    reducedMotion: 'reduce',
    // Always named, never the machine's own (Fell F4a pins every launcher): the app follows the system scheme.
    colorScheme,
  });
  const page = await context.newPage();
  await page.route('https://server.arcgisonline.com/**', (r) => r.fulfill({ status: 200, contentType: 'image/png', body: PNG_1X1 }));
  await page.route('https://server.arcgisonline.com/**/World_Light_Gray_Base/**', (r) => r.fulfill({ status: 200, contentType: 'image/png', body: PNG_LIGHT }));
  await page.route('https://server.arcgisonline.com/**/World_*_Gray_Reference/**', (r) => r.fulfill({ status: 200, contentType: 'image/png', body: PNG_CLEAR }));
  await page.route('https://challenges.cloudflare.com/turnstile/v0/api.js', (r) =>
    r.fulfill({ status: 200, contentType: 'application/javascript', body: TURNSTILE_STUB }));

  const login = await page.request.post('/api/auth/login', {
    data: { ...role, turnstileToken: 'e2e-token' },
  });
  if (login.status() !== 200) throw new Error(`login ${login.status()}`);
  const j = await login.json();

  const byPath = (path) => new RegExp(`${path.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(\\?.*)?$`);
  for (const [path, fn] of Object.entries(replace)) {
    await page.route(byPath(`/api${path}`), (route) => {
      if (route.request().method() !== 'GET') return route.continue();
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(fn()) });
    });
  }
  for (const [path, fn] of Object.entries(patch)) {
    await page.route(byPath(`/api${path}`), async (route) => {
      if (route.request().method() !== 'GET') return route.continue();
      const res = await route.fetch();
      const body = await res.json();
      const out = fn(body) ?? body;
      return route.fulfill({ response: res, body: JSON.stringify(out) });
    });
  }

  // Belt and braces: match the container to the flat tile's colour. The real cause of any seam is the browser: see the
  // comment on launch() below.
  await page.addInitScript((bg) => {
    document.addEventListener('DOMContentLoaded', () => {
      const s = document.createElement('style');
      s.textContent = `.leaflet-container{background:${bg} !important}`;
      document.head.appendChild(s);
    });
  }, CONTAINER_BG[colorScheme]);
  await page.goto('/');
  await page.evaluate(({ a, r, e, u, ro }) => {
    localStorage.setItem('goldenhour_token', a);
    localStorage.setItem('goldenhour_refresh', r);
    localStorage.setItem('goldenhour_role', ro);
    localStorage.setItem('goldenhour_username', u);
    localStorage.setItem('goldenhour_refresh_expires', e);
  }, { a: j.accessToken, r: j.refreshToken, e: j.refreshExpiresAt, u: j.username, ro: j.role });
  if (now) await page.clock.install({ time: new Date(now) });
  await page.reload();
  return { page, context };
}

/**
 * Launches full Chromium in new headless, not Playwright's default headless shell. The map runs at a fractional zoom
 * (`zoomSnap: 0`), so Leaflet's tiles are CSS-scaled with anti-aliased edges, and Leaflet blends them with
 * `mix-blend-mode: plus-lighter` so two edges' coverage sums to 1. The shell composites in software and at some
 * edges the sum exceeds 1, which draws bright 1px lines along the tile edges. Full Chromium uses the GPU compositor,
 * as real browsers do, and the edges are seamless.
 */
export async function launch() {
  // E2E_CHROMIUM_PATH points at a full Chromium binary (as the smoke and a11y configs do) where Playwright's own download is absent.
  const exe = process.env.E2E_CHROMIUM_PATH;
  return exe ? chromium.launch({ executablePath: exe, args: ['--headless=new'] }) : chromium.launch({ channel: 'chromium' });
}
