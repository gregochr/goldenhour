import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { test as base, expect } from '@playwright/test';
import { pinnedNow, pinnedUkToday } from './pinned-clock.js';
import { verdictWord } from '../../../utils/verdictWord.js';
import { STANDOUT_WORD, VERDICT_WORDS } from '../../../utils/verdictWords.js';

/**
 * The smoke suite's shared fixture (docs/engineering/engineering-gaps-plan.md, Phases 2 and 3a.1).
 *
 * Every test gets, automatically:
 *  - third parties FULFILLED, never aborted (an aborted request logs {@code net::ERR_FAILED} as a console
 *    error): the ArcGIS basemap tiles with a real 1x1 PNG, and the Turnstile script with a stub that
 *    verifies at once (the widget otherwise waits 10 s before the submit button enables);
 *  - hygiene recording: console messages of type {@code error}, {@code pageerror} events, responses with
 *    status >= 400 from the app's own origin, and every off-origin request that is not one of the two
 *    stubs above. Each test ends by asserting there were none, apart from the named {@link ALLOW_LIST}.
 *
 * {@code E2E_HYGIENE=record} (local discovery only) prints the findings instead of asserting them.
 *
 * The backend carries the SEEDED FIXTURE (`E2eLocalFixtureSeeder`): 3 regions x 6 places, rated for
 * T-3..T+4, with a BEST pick and no network call. The helpers below read the served `/api/forecast` as the
 * ORACLE for every star a spec asserts (never a re-derived number), and no spec leans on the first window,
 * so a run that crosses a sunrise or sunset still passes.
 */

/** A 1x1 transparent PNG, so the tile layer decodes a real image. */
const PNG_1X1 = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
  'base64',
);

export const TURNSTILE_STUB = `window.turnstile = {
  render: function (el, o) { o.callback('e2e-token'); return 'w1'; },
  remove: function () {},
};`;

/**
 * The named allow-list: findings that are known, with the reason each is tolerated and a pointer to its
 * fix. Each entry matches on {@code kind} ('console' | 'pageerror' | 'response' | 'offorigin') and a
 * {@code match} RegExp tested against the finding's text. An entry with no follow-up has no business here.
 */
export const ALLOW_LIST = [];

const RECORD_ONLY = process.env.E2E_HYGIENE === 'record';

const TILE_PREFIX = 'https://server.arcgisonline.com/';

function isAllowed(finding, extra) {
  return [...ALLOW_LIST, ...extra].some((entry) => entry.kind === finding.kind && entry.match.test(finding.text));
}

/**
 * The seeded accounts (`LocalAdminSeeder` for the admin, `E2eRoleUsers` for the other two; Phase 3a.2). The
 * passwords are fixed here and in the seeder; a drift fails the login in global setup.
 */
export const USERS = {
  admin: { username: 'admin', password: 'golden2026' },
  lite: { username: 'lite', password: 'E2eLite#Pass1' },
  pro: { username: 'pro', password: 'E2ePro#Pass1' },
};

/**
 * Signs in as one of the seeded accounts through the PREVIEW origin (so the dev proxy is exercised and no
 * backend port is hard-coded), then seeds the keys the app boots from.
 *
 * @param {import('@playwright/test').Page} page the page to sign in
 * @param {'admin'|'lite'|'pro'} [role] which seeded account
 */
export async function loginAs(page, role = 'admin') {
  const { username: name, password } = USERS[role];
  const response = await page.request.post('/api/auth/login', {
    data: { username: name, password, turnstileToken: 'e2e-token' },
  });
  expect(response.status(), `${role} login through the preview proxy`).toBe(200);
  const { accessToken, refreshToken, refreshExpiresAt, username, role: serverRole } = await response.json();
  await page.goto('/');
  await page.evaluate(
    ({ token, refresh, refreshExpires, user, userRole }) => {
      localStorage.setItem('goldenhour_token', token);
      localStorage.setItem('goldenhour_refresh', refresh);
      localStorage.setItem('goldenhour_role', userRole);
      localStorage.setItem('goldenhour_username', user);
      localStorage.setItem('goldenhour_refresh_expires', refreshExpires);
    },
    { token: accessToken, refresh: refreshToken, refreshExpires: refreshExpiresAt, user: username, userRole: serverRole },
  );
  await page.reload();
}

/**
 * Signs in as the local admin (the default for every spec outside `roles.spec.js`).
 *
 * @param {import('@playwright/test').Page} page the page to sign in
 */
export function loginAsAdmin(page) {
  return loginAs(page, 'admin');
}

export const test = base.extend({
  // The pinned clock (pinned-clock.js): every page starts at the run's one fixed instant and ticks on in real time,
  // so the browser's "today" is the backend's. Timers stay real; only Date and friends are moved.
  context: async ({ context }, use) => {
    await context.clock.install({ time: pinnedNow() });
    // eslint-disable-next-line react-hooks/rules-of-hooks
    await use(context);
  },
  // How many basemap tile requests the page has made (each is fulfilled by the stub below). A spec polls it
  // with expect.poll rather than waitForRequest, which could arm after the request had already gone.
  tiles: async ({ page }, use) => {
    const counter = { count: 0 };
    page.on('request', (req) => {
      if (req.url().startsWith(TILE_PREFIX)) counter.count += 1;
    });
    // Playwright's fixture callback is named `use`, which the hooks rule mistakes for React's.
    // eslint-disable-next-line react-hooks/rules-of-hooks
    await use(counter);
  },
  hygiene: [
    async ({ page, baseURL, tiles }, use, testInfo) => {
      void tiles; // the tile counter listens from the very start of every test
      const origin = new URL(baseURL).origin;
      const findings = [];
      // Per-test expectations: a test that provokes an error on purpose (a wrong password) names it
      // here, with the reason, so the allowance cannot leak into any other test.
      const extra = [];
      findings.expect = (entry) => extra.push(entry);
      const turnstileUrl = 'https://challenges.cloudflare.com/turnstile/v0/api.js';

      await page.route(`${TILE_PREFIX}**`, (route) =>
        route.fulfill({ status: 200, contentType: 'image/png', body: PNG_1X1 }),
      );
      await page.route(turnstileUrl, (route) =>
        route.fulfill({ status: 200, contentType: 'application/javascript', body: TURNSTILE_STUB }),
      );

      page.on('console', (msg) => {
        if (msg.type() === 'error') {
          findings.push({ kind: 'console', text: `${msg.text()} @ ${msg.location().url}` });
        }
      });
      page.on('pageerror', (err) => findings.push({ kind: 'pageerror', text: String(err) }));
      page.on('response', (res) => {
        const url = res.url();
        if (url.startsWith(origin) && res.status() >= 400) {
          findings.push({ kind: 'response', text: `${res.status()} ${res.request().method()} ${url}` });
        }
      });
      page.on('request', (req) => {
        const url = req.url();
        if (/^(data|blob|about):/.test(url) || url.startsWith(origin)) return;
        if (url.startsWith(TILE_PREFIX) || url === turnstileUrl) return;
        findings.push({ kind: 'offorigin', text: `${req.method()} ${url}` });
      });

      await use(findings);

      const unexpected = findings.filter((f) => !isAllowed(f, extra));
      if (RECORD_ONLY) {
        for (const f of unexpected) {
          console.log(`[hygiene] ${testInfo.title} :: ${f.kind} :: ${f.text}`);
        }
        return;
      }
      expect(
        unexpected.map((f) => `${f.kind}: ${f.text}`),
        'console errors, page errors, non-2xx responses and unexpected off-origin requests',
      ).toEqual([]);
    },
    { auto: true },
  ],
});

// ---------------------------------------------------------------------------------------------------------
// Helpers shared by the seeded journeys
// ---------------------------------------------------------------------------------------------------------

/**
 * A chip's accessible name is "{name}, {its rating}" plus optional ", ..." clauses: the verdict word on a sunrise or
 * sunset still to come, "{n} star" on a past window. Seeded names carry no ", ".
 */
const CHIP_NAME = new RegExp(`^(.+?), (${Object.values(VERDICT_WORDS).join('|')}|\\d star)(?:,|$)`);

/** The name and the spoken rating in a chip's accessible name; throws, naming the label, where it is not one. */
export function readChipName(label) {
  const match = CHIP_NAME.exec(label);
  if (!match) throw new Error(`Not a map chip's rated name: ${JSON.stringify(label)}`);
  const [, name, said] = match;
  return { name, said };
}

/** A Lite reader's chip for a place outside their picks: "{name}, outside your sub-regions" (no star). */
export const OUTSIDE_CHIP = /^(.+?), outside your sub-regions$/;

/** A solar window row id: `solar:YYYY-MM-DD:SUNRISE|SUNSET`. */
export const SOLAR_ID = /^solar:(\d{4}-\d\d-\d\d):(SUNRISE|SUNSET)$/;

/**
 * Installs the dialog-depth observer BEFORE the page loads. A polling check would miss a transient third
 * dialog; a MutationObserver sees every DOM change. It records the maximum concurrent `.app-safe-modal`
 * dialogs and the maximum concurrent `aria-modal="true"` elements, and the current counts.
 *
 * @param {import('@playwright/test').Page} page
 */
export async function installDialogDepthObserver(page) {
  await page.addInitScript(() => {
    const depth = { maxDialogs: 0, maxModal: 0, nowDialogs: 0, nowModal: 0 };
    window.__dialogDepth = depth;
    const measure = () => {
      depth.nowDialogs = document.querySelectorAll('.app-safe-modal[role="dialog"]').length;
      depth.nowModal = document.querySelectorAll('[aria-modal="true"]').length;
      depth.maxDialogs = Math.max(depth.maxDialogs, depth.nowDialogs);
      depth.maxModal = Math.max(depth.maxModal, depth.nowModal);
    };
    new MutationObserver(measure).observe(document, {
      subtree: true, childList: true, attributes: true, attributeFilter: ['aria-modal', 'role', 'class'],
    });
  });
}

/**
 * The dialog counts the observer has recorded so far.
 *
 * @param {import('@playwright/test').Page} page
 * @returns {Promise<{maxDialogs: number, maxModal: number, nowDialogs: number, nowModal: number}>}
 */
export function dialogDepth(page) {
  return page.evaluate(() => ({ ...window.__dialogDepth }));
}

/**
 * Waits for the dialog-history engine to settle at `depth` (0 when no layer is left), from `<html data-back-depth>`,
 * which reads `busy` while anything is outstanding. Call it before `reload`, `goto`, `goBack`, `goForward` or a hash
 * write, above all after closing a layer: the layer leaves the DOM BEFORE its history entry is stepped off (one
 * asynchronous `history.go`), and a traversal that starts during a reload cancels it (`net::ERR_ABORTED`).
 *
 * @param {import('@playwright/test').Page} page
 * @param {number} depth the number of history entries the open layers should own
 */
export async function historySettled(page, depth) {
  await expect
    .poll(
      async () => {
        const value = await page.evaluate(() => document.documentElement.getAttribute('data-back-depth'));
        // A page that never registered a layer has no attribute at all: that is idle, depth 0.
        return value === null && depth === 0 ? '0' : value;
      },
      { message: `data-back-depth settles at ${depth}` },
    )
    .toBe(String(depth));
}

/**
 * The signed-in reader's bearer token, from the keys the login seeds.
 *
 * @param {import('@playwright/test').Page} page
 * @returns {Promise<string>}
 */
export function tokenOf(page) {
  return page.evaluate(() => localStorage.getItem('goldenhour_token'));
}

/**
 * The served forecast: `/api/forecast` (T-2..T+4; the Map lists to T+3), or one older day (`?date=`). Always the oracle for a star.
 *
 * @param {import('@playwright/test').Page} page
 * @param {string} [date] an ISO date for the older-day read
 * @returns {Promise<Array<object>>}
 */
export async function fetchForecast(page, date) {
  const token = await tokenOf(page);
  const path = date ? `/api/forecast?date=${date}` : '/api/forecast';
  const response = await page.request.get(path, { headers: { Authorization: `Bearer ${token}` } });
  expect(response.status(), `GET ${path}`).toBe(200);
  return response.json();
}

/**
 * The briefing as this session is served it (the weather oracle for the place card's weather).
 *
 * @param {import('@playwright/test').Page} page a signed-in page
 * @returns {Promise<object>}
 */
export async function fetchBriefing(page) {
  const token = await tokenOf(page);
  const response = await page.request.get('/api/briefing', { headers: { Authorization: `Bearer ${token}` } });
  expect(response.status(), 'GET /api/briefing').toBe(200);
  return response.json();
}

/**
 * The served rows of one window, from a forecast read.
 *
 * @param {Array<object>} rows `fetchForecast`'s rows
 * @param {string} evId a `solar:DATE:TYPE` id
 * @returns {Array<object>}
 */
export function rowsOf(rows, evId) {
  const [, date, type] = SOLAR_ID.exec(evId);
  return rows.filter((row) => row.targetDate === date && row.targetType === type);
}

/**
 * The served stars of one window, by place name.
 *
 * @param {Array<object>} rows `fetchForecast`'s rows
 * @param {string} evId a `solar:DATE:TYPE` id
 * @returns {Map<string, number>}
 */
export function starsOf(rows, evId) {
  const stars = new Map();
  for (const row of rowsOf(rows, evId)) {
    if (row.rating != null) stars.set(row.locationName, row.rating);
  }
  return stars;
}

/**
 * What the place card prints for a sunrise or sunset still to come that the server rated {@code rating}.
 *
 * @param {number} rating 1 to 5
 * @returns {string}
 */
export function verdictText(rating) {
  return rating === 5 ? `${verdictWord(rating)} ${STANDOUT_WORD}` : verdictWord(rating);
}

/**
 * Opens the ☰ menu and waits for its rows. The menu is one mount at every width (one-screen-plan.md D9, D14).
 *
 * @param {import('@playwright/test').Page} page
 */
export async function openMenu(page) {
  await page.getByTestId('masthead-menu-button').click();
  await expect(page.getByTestId('masthead-menu')).toBeVisible();
}

/**
 * Opens Operations through the ☰ menu's row (admin only) and waits for the view and its content.
 *
 * @param {import('@playwright/test').Page} page
 */
export async function openOperations(page) {
  await openMenu(page);
  await page.getByTestId('masthead-menu-operations').click();
  await expect(page.getByTestId('operations-screen')).toBeVisible();
}

/**
 * Goes to Further ahead, the bottom section of the screen, by the "Further ahead ↓" jump at the top of This week, and
 * waits until its heading is the focused element (one-screen-plan.md O2). The Coming up tab no longer shows a panel: it
 * is a door onto this section, and nothing else links to it.
 *
 * @param {import('@playwright/test').Page} page
 */
export async function openFurtherAhead(page) {
  await page.getByTestId('further-ahead-jump').click();
  await expect(page.getByTestId('further-ahead-heading')).toBeFocused();
}

/**
 * Signs in, waits for the shell, and waits for the forecast to land: the heat strip's window cards are what the map
 * view's doors hang from (every device opens on This week, one-screen-plan.md §7 Q1, so there is no landing to settle).
 *
 * @param {import('@playwright/test').Page} page
 * @param {'admin'|'lite'|'pro'} [role] which seeded account
 */
export async function loginAndWaitForForecast(page, role = 'admin') {
  await loginAs(page, role);
  await expect(page.getByTestId('window-first-shell')).toBeVisible();
  await expect.poll(() => page.getByTestId('wf-heat-card').count()).toBeGreaterThanOrEqual(6);
}

/** The guide site's origin, which the app frames. Stubbed by {@link stubGuideFrame}: the suite never reaches it. */
const GUIDE_ORIGIN = 'https://photocast.online';

/** The REAL embed-mode script the landing site ships, so the suite tests what the guide does, not a copy of it. */
const GUIDE_SCRIPT = fs.readFileSync(
  fileURLToPath(new URL('../../../../../landing/guide/guide.js', import.meta.url)),
  'utf8',
);

/**
 * Replaces the in-app guide's iframe with local pages, so a spec can drive the guide with no network call.
 *
 * <p>The pages are plain HTML (a guide-to-guide link, a `#section` link and a section to scroll to) that load
 * the repo's real `landing/guide/guide.js`, served from the stubbed origin: the real script rewrites the link,
 * reports itself with the `photocast-guide` message and navigates with `location.replace` / `replaceState`, as the
 * embed-mode guide does (a plain navigation would add an entry to the joint session history, which the Back store
 * cannot see). The guide's host is registered as an expected off-origin request for this test only, with the
 * reason: the frame IS the one third party this test means to load.
 *
 * @param {import('@playwright/test').Page} page
 * @param {Array<object>} hygiene the test's hygiene findings (the `hygiene` fixture)
 */
export async function stubGuideFrame(page, hygiene) {
  hygiene.expect({ kind: 'offorigin', match: /^GET https:\/\/photocast\.online\/guide\// });
  await page.route(`${GUIDE_ORIGIN}/guide/**`, (route) => {
    const { pathname } = new URL(route.request().url());
    if (pathname.endsWith('/guide.js')) {
      return route.fulfill({ status: 200, contentType: 'application/javascript', body: GUIDE_SCRIPT });
    }
    const name = pathname.split('/').pop() || 'index.html';
    const body = `<!doctype html><html><head><title>Guide stub ${name}</title></head><body>
<h1>Guide stub ${name}</h1>
<a id="next" href="map.html">Go to the Map page</a>
<a id="sect" href="#sec">Jump to the section</a>
<div style="height:1500px"></div>
<h2 id="sec">The section</h2>
<script src="guide.js"></script>
</body></html>`;
    return route.fulfill({ status: 200, contentType: 'text/html', body });
  });
}

/**
 * The rated chips a reader can see now (hidden and culled chips stay in the DOM but not in the role tree). Scoped to
 * chips: a "Your places" button under the view is named "{name}, {its word}" too.
 */
export function visibleChips(page) {
  return page.getByTestId('map-label-chip').and(page.getByRole('button', { name: CHIP_NAME }));
}

/**
 * Opens the map VIEW through a This week card (the third, never the first: it may be the window about to pass) and waits
 * until its label layer has measured and placed its chips (`data-placed`), the fonts have loaded and at least one chip is
 * visible, so no spec reads a position mid-placement. (The Map is a view, not a tab, and has no button of its own:
 * one-screen-plan.md D1.)
 *
 * @param {import('@playwright/test').Page} page
 * @param {number} [index] which window card to press
 * @param {{plain?: boolean}} [options] `plain` presses the Filters popover's door-lens Clear, so the map reads as it did when its own
 *        button opened it: no card's reach tier or rating floor carried over (a few specs assert on the whole roster)
 */
export async function openMapView(page, index = 2, { plain = false } = {}) {
  // Visible cards only: a card inside a folded quiet day is mounted but hidden, and is not a card the reader can press.
  await page.getByTestId('wf-heat-card').filter({ visible: true }).nth(index).click();
  await expect(page.getByTestId('map-screen')).toBeVisible();
  await expect(page.locator('[data-testid="map-labels"][data-placed="true"]')).toHaveCount(1);
  if (plain) {
    // Only once the pane has placed its chips is the door's lens drawn or absent for good: a check earlier would skip it.
    // Since Fell F5f the lens is a row in the Filters popover on tablet and desktop, so open it, clear, close it again.
    // The phone has no Filters chip: it keeps the lens line above the map frame, with its own Clear.
    const phoneClear = page.getByTestId('map-lens-note-clear');
    if (await phoneClear.isVisible()) await phoneClear.click();
    const chip = page.getByTestId('wf-filters-chip');
    if (await chip.isVisible()) {
      // The door leaves focus on the view's title: pressing the chip takes it, so hand it back after.
      const title = page.getByTestId('map-screen-title');
      const titleHadFocus = await title.evaluate((el) => el === document.activeElement).catch(() => false);
      await chip.click();
      const clear = page.getByTestId('wf-filters-door-lens-clear');
      if (await clear.isVisible()) await clear.click();
      if (await page.getByTestId('wf-filters-panel').isVisible()) await chip.click();
      await expect(page.getByTestId('wf-filters-panel')).toHaveCount(0);
      if (titleHadFocus) await title.focus();
    }
  }
  await page.evaluate(() => document.fonts.ready);
  await expect.poll(() => visibleChips(page).count()).toBeGreaterThan(0);
}

/**
 * Opens This week's best from its line: the map view on that window with that place selected in the place panel. The
 * door for a spec that needs a place open, since a card selects none.
 */
export async function openWeekBest(page) {
  await page.getByTestId('this-week-best').click();
  await expect(page.getByTestId('map-screen')).toBeVisible();
  await expect(page.locator('[data-testid="map-labels"][data-placed="true"]')).toHaveCount(1);
  await page.evaluate(() => document.fonts.ready);
  await expect(page.getByTestId('map-callout')).toBeVisible();
}

/** The basemap zoom the map is showing: the `z` of the front tile level plus its CSS scale. */
export async function mapZoom(page) {
  return page.evaluate(() => {
    const levels = [...document.querySelectorAll('.leaflet-tile-container')]
      .filter((l) => l.querySelector('img'))
      .sort((a, b) => Number(b.style.zIndex || 0) - Number(a.style.zIndex || 0));
    const front = levels[0];
    if (!front) return null;
    const z = Number(front.querySelector('img').src.match(/\/tile\/(\d+)\//)[1]);
    const m = (front.style.transform || '').match(/scale\(([\d.]+)\)/);
    return z + Math.log2(m ? Number(m[1]) : 1);
  });
}

/**
 * Closes the map view with its close button and waits for it to be gone.
 *
 * @param {import('@playwright/test').Page} page
 */
export async function closeMapView(page) {
  await page.getByTestId('map-screen-close').click();
  await expect(page.getByTestId('map-screen')).toBeHidden();
}

/**
 * Every visible chip as `{name, star, said}`: the star is the chip's `data-rating`, `said` the rating its name speaks.
 *
 * @param {import('@playwright/test').Page} page
 * @returns {Promise<Array<{name: string, star: number, said: string}>>}
 */
export async function chipStars(page) {
  const chips = await visibleChips(page).evaluateAll((els) => els.map((el) => (
    [el.getAttribute('aria-label'), el.getAttribute('data-rating')])));
  return chips.map(([label, rating]) => {
    const { name, said } = readChipName(label);
    return { name, star: Number(rating), said };
  });
}

/**
 * Every visible chip, read only once the label layer has re-placed after whatever just changed it.
 *
 * ⚠️ `data-placed` cannot say this: the layer measures and places in one layout effect, so it is never observed
 * false. Closing a callout changes `bottomInset`/`chromeKey`, which re-places the labels a frame or two LATER (a
 * passive effect, then a rAF-throttled repaint), so a read straight after the close sees the previous frame's
 * chips, one of which the repaint can then take away. This polls until the chip list is identical across three
 * animation frames, which is longer than that effect-then-rAF chain.
 *
 * @param {import('@playwright/test').Page} page
 * @returns {Promise<Array<{name: string, star: number}>>}
 */
export async function settledChipStars(page) {
  await unchangedOverThreeFrames(page, () => chipStars(page), 'the Map labels to settle after the last change');
  return chipStars(page);
}

/** Polls until {@code read} returns the same thing on both sides of three animation frames. */
async function unchangedOverThreeFrames(page, read, message) {
  let previous = null;
  await expect.poll(async () => {
    await page.evaluate(() => new Promise((resolve) => {
      requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
    }));
    const current = JSON.stringify(await read());
    const unchanged = current === previous;
    previous = current;
    return unchanged;
  }, { message }).toBe(true);
}

/**
 * Resolves once no visible chip has moved for three animation frames: the camera has come to rest. A flight can
 * leave the chip LIST alone for longer than that while every chip is still travelling, so this compares positions.
 *
 * @param {import('@playwright/test').Page} page
 */
export async function chipsAtRest(page) {
  await unchangedOverThreeFrames(page, () => visibleChips(page).evaluateAll((els) => els.map((el) => {
    const box = el.getBoundingClientRect();
    return [el.getAttribute('aria-label'), Math.round(box.left), Math.round(box.top)];
  })), 'the Map labels to come to rest');
}

/**
 * The window rows from the pill's menu (desktop): ids in order and which is active. Opens the menu once and
 * closes it with Escape.
 *
 * @param {import('@playwright/test').Page} page
 * @returns {Promise<Array<{id: string, active: boolean}>>}
 */
export async function readWindowRows(page) {
  await page.getByTestId('wf-win-pill').click();
  const menu = page.getByTestId('wf-win-menu');
  await expect(menu).toBeVisible();
  const rows = await page.locator('[data-testid="wf-win-row"][data-ev-id]').evaluateAll((els) => els.map((el) => ({
    id: el.getAttribute('data-ev-id'),
    active: el.getAttribute('aria-selected') === 'true',
  })));
  await page.keyboard.press('Escape');
  await expect(menu).toBeHidden();
  return rows;
}

/**
 * The active window's id, read from the menu.
 *
 * @param {import('@playwright/test').Page} page
 * @returns {Promise<string|undefined>}
 */
export async function activeWindowId(page) {
  const rows = await readWindowRows(page);
  return rows.find((row) => row.active)?.id;
}

/**
 * Clicks the visible chip nearest the vertical middle of the viewport and waits for its callout. A Map callout
 * opens beside its chip and cannot scroll, so a chip low on the map can leave the callout's lower controls (the
 * "How was it?" stars) below the fold, and which chip is first in the DOM varies with how the label layer culled
 * them. A middle chip always leaves room both ways.
 *
 * ⚠️ The label layer re-places its chips a frame or two after a window change or a close (see `settledChipStars`),
 * so this first waits for the chips to settle, then clicks the chosen chip by its accessible name rather than by
 * index: a repaint between measuring and clicking can re-order or drop chips, and an index would then land the
 * click on bare map (the roles.spec.js "no LITE locks" flake, which saw no callout at all). It finishes by
 * asserting the callout opened, which every caller expects.
 *
 * @param {import('@playwright/test').Page} page
 */
export async function clickMiddleChip(page) {
  await settledChipStars(page);
  const middle = page.viewportSize().height / 2;
  const measured = await visibleChips(page).evaluateAll((els, mid) => els.map((el) => {
    const box = el.getBoundingClientRect();
    return { label: el.getAttribute('aria-label'), distance: Math.abs(box.top + box.height / 2 - mid) };
  }), middle);
  const nearest = measured.reduce((best, chip) => (chip.distance < best.distance ? chip : best));
  await page.getByRole('button', { name: nearest.label, exact: true }).first().click();
  await expect(page.getByTestId('map-callout')).toBeVisible();
}

/**
 * Steps the Map's window control back until a past window is active (the pill reads "Past"). Each step waits for
 * the pill to change, so no press is lost to a re-render.
 *
 * @param {import('@playwright/test').Page} page
 */
export async function stepIntoPast(page) {
  const pill = page.getByTestId('wf-win-pill');
  for (let i = 0; i < 12 && (await page.getByTestId('wf-win-past').count()) === 0; i += 1) {
    const before = await pill.innerText();
    await page.getByTestId('wf-win-prev').click();
    await expect(pill).not.toHaveText(before);
  }
  await expect(page.getByTestId('wf-win-past')).toBeVisible();
}

/**
 * Steps the Map's window control back until the active window is a past window on an EARLIER DAY than today's UK
 * date (the pill reads "Past" and the window id `solar:YYYY-MM-DD:TYPE` carries an earlier date). Use it, not
 * `stepIntoPast`, at every "How was it?" step.
 *
 * Why: two clocks disagree. The window's "Past" pill flips 30 min after the EARLIEST place's event, but each place
 * opens its rating block 30 min after ITS OWN event, and the seeder's real sunrise and sunset times spread its places
 * over about 14 minutes. In that gap `stepIntoPast` stops on today's window while most places are not yet ratable,
 * and the middle chip often has no rating block. Every place's event on an earlier day is more than 30 min old, so
 * every chip is ratable whatever the time of day. Each step waits for the pill to change, so no press is lost.
 *
 * @param {import('@playwright/test').Page} page
 */
export async function stepIntoPastDay(page) {
  const pill = page.getByTestId('wf-win-pill');
  const today = pinnedUkToday();
  const isEarlierDay = async () => {
    const id = await activeWindowId(page);
    const date = id === undefined ? null : SOLAR_ID.exec(id)?.[1];
    return date !== null && date !== undefined && date < today;
  };
  for (let i = 0; i < 12 && !(await isEarlierDay()); i += 1) {
    const before = await pill.innerText();
    await page.getByTestId('wf-win-prev').click();
    await expect(pill).not.toHaveText(before);
  }
  expect(await isEarlierDay(), 'the active window is on an earlier day than today').toBe(true);
  await expect(page.getByTestId('wf-win-past')).toBeVisible();
}

/**
 * A served JSON body, read with the signed-in reader's own token through `page.request`, which the page's
 * hygiene recorder never sees (so a refusal can be asserted without being a finding).
 *
 * @param {import('@playwright/test').Page} page
 * @param {string} path an API path
 * @returns {Promise<import('@playwright/test').APIResponse>}
 */
export async function apiGet(page, path) {
  return page.request.get(path, { headers: { Authorization: `Bearer ${await tokenOf(page)}` } });
}

export { expect };

/**
 * Waits for the home page to stop changing height, so a later probe compares like with like. Call it BEFORE signing in (it
 * has to see the answers go by). `answered()` resolves once the answers that move the height (warnings, settings,
 * favourites) are in; `settled()` also waits for every thumbnail on show to be painted and for two reads of the height a
 * poll apart to agree. No fixed sleep, and not `networkidle`, which this page never reaches.
 *
 * Pro or Admin only: a Lite page never asks for the favourites, so these waits would time out there.
 *
 * @param {import('@playwright/test').Page} page the page, not yet signed in
 * @returns {{answered: function(): Promise<*>, settled: function(): Promise<void>}} the two waits
 */
export function watchPageSettling(page) {
  const answers = ['/api/warnings', '/api/user/settings', '/api/user/settings/favourites'].map((path) => page.waitForResponse(
    (response) => new URL(response.url()).pathname === path));
  // Joined and marked handled at once: a test that skips or ends without awaiting would otherwise turn red on the
  // unhandled "Test ended" rejections. Awaiting `answered()` still rejects.
  const all = Promise.all(answers);
  all.catch(() => {});
  const answered = () => all;
  const settled = async () => {
    await answered();
    await page.waitForFunction(() => [...document.querySelectorAll('[data-testid="wf-heat-canvas"]')]
      .every((canvas) => canvas.offsetParent === null || canvas.style.height !== ''));
    let last = null;
    await expect.poll(async () => {
      const height = await page.evaluate(() => document.scrollingElement.scrollHeight);
      const same = height === last;
      last = height;
      return same;
    }, { message: 'the page height holds steady', intervals: [250] }).toBe(true);
  };
  return { answered, settled };
}
