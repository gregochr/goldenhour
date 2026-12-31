import { expect } from '@playwright/test';
import {
  test, loginAndWaitForForecast, openMenu, stubGuideFrame,
} from './fixture.js';

/**
 * The wide masthead row never overlaps itself, docked or not (from 640px).
 *
 * <p>A docked Ask or guide column narrows the row (to 568-984px for windows from 1024 to 1440px; wider windows give it
 * more) while the viewport stays 1024px or wider, and under 1024px the window itself is narrow. Either way what did not
 * fit in the tools cluster used to spill left over today's light and the wordmark. jsdom has no layout, so this is
 * measured: each role and strip is measured undocked from 640px to 1440px and beside both docked columns from 1024px,
 * and the UP and DOWN admin pills either side of their word thresholds, both docked and, under 1024px, undocked. One
 * login per role and strip (and one per pill reading and layout); the viewport is resized within the test.
 */

const WIDTHS = [1024, 1100, 1180, 1280];
// 695/696, 835/836 and 995/996 straddle row widths of 620, 760 and 920px (a row is the viewport less 76px).
const UNDOCKED_WIDTHS = [640, 695, 696, 768, 835, 836, 995, 996, 1023, 1024, 1440];
/** Under 760px an upright window is the phone layout (`utils/phoneLayout.js`), so the wide row is read landscape. */
const heightFor = (width) => (width < 760 ? 600 : 900);
/** Each dock's own width by band (under 1180px, then from it), and what the row is short of the viewport when wide. */
const DOCKS = {
  Ask: { selector: '.wf-ask-dock', widths: [360, 380], rowAt1024: 588, rowShortOfViewport: 456 },
  guide: { selector: '.wf-guide-dock', widths: [380, 440], rowAt1024: 568, rowShortOfViewport: 516 },
};
const VERSION = 'v2.45.10';
const LONG = "St Mary's Lighthouse, Whitley Bay";

/** The local build reports no release version and reads UP, so the status stream is replaced with a stubbed one. */
async function stubStatus(page, status = 'DEGRADED') {
  await page.addInitScript(([appVersion, state]) => {
    const real = window.fetch.bind(window);
    window.fetch = (input, init) => {
      if (!String(input).includes('/api/status/stream')) return real(input, init);
      const data = { status: state, degraded: state === 'UP' ? [] : ['mail'], appVersion };
      const event = `event: status\ndata: ${JSON.stringify(data)}\n\n`;
      // Left open: a stream that ends is retried and, in time, read as DOWN.
      const body = new ReadableStream({ start(controller) { controller.enqueue(new TextEncoder().encode(event)); } });
      return Promise.resolve(new Response(body, { headers: { 'content-type': 'text/event-stream' } }));
    };
  }, [VERSION, status]);
}

async function withHome(page) {
  await page.route(/\/api\/user\/settings$/, async (route) => {
    if (route.request().method() !== 'GET') return route.fallback();
    const response = await route.fetch();
    return route.fulfill({ response, json: { ...(await response.json()), homePostcode: 'NE66 1NG', homePlaceName: 'Alnwick' } });
  });
  await page.route(/\/api\/user\/settings\/light$/, (route) => route.fulfill({
    json: {
      label: 'Home', shortLabel: 'Home', civilDawn: '07:11', sunrise: '07:54', sunset: '15:52', civilDusk: '16:34',
    },
  }));
}

/** An away origin with a name long enough to hit the strip's 240px cap (as in `lens-collapse.spec.js`). */
async function goAway(page) {
  await page.route(/\/api\/regions$/, async (route) => {
    const response = await route.fetch();
    const regions = await response.json();
    await route.fulfill({
      response,
      json: regions.map((r) => (r.name === 'Lake District' ? { ...r, baseName: LONG, baseLat: 54.6, baseLon: -3.13 } : r)),
    });
  });
  await page.route(/\/api\/user\/settings\/light\?origin=/, (route) => route.fulfill({
    json: { label: LONG, shortLabel: LONG, civilDawn: '07:30', sunrise: '08:09', sunset: '15:58', civilDusk: '16:37' },
  }));
  await page.route(/\/api\/user\/settings\/reach-verdicts\?origin=/, (route) => route.fulfill({
    json: { origin: null, measured: false, tiers: {}, briefingVersion: null },
  }));
  // The server refuses a region with no base (400), and the base given above exists only in this page.
  await page.route(/\/api\/nights\?origin=/, (route) => route.fulfill({ json: { currentNightEndsAt: null, nights: [] } }));
}

/** The masthead row's controls as boxes: any two that overlap, or one that leaves the row, is returned by name. */
function collisions() {
  const row = document.querySelector('[data-testid="window-first-mast-row-wide"]');
  const bounds = row.getBoundingClientRect();
  const selectors = {
    brand: '[data-testid="brand-lockup"] h1',
    today: '.wf-today',
    find: '.wf-findfield',
    pill: '[data-testid="health-indicator"]',
    ask: '.wf-askf',
    menu: '.wf-mast-menu-btn',
  };
  const boxes = Object.entries(selectors)
    .map(([name, selector]) => [name, row.querySelector(selector)?.getBoundingClientRect()])
    .filter(([, box]) => box);
  const bad = [];
  boxes.forEach(([name, box], i) => {
    if (box.left < bounds.left - 1 || box.right > bounds.right + 1) bad.push(`${name} outside the row`);
    boxes.slice(i + 1).forEach(([other, next]) => {
      if (box.left < next.right - 0.5 && next.left < box.right - 0.5) bad.push(`${name}/${other}`);
    });
  });
  return { bad, names: boxes.map(([name]) => name) };
}

const namesFor = (role) => ['brand', 'today', 'find', ...(role === 'admin' ? ['pill'] : []), 'ask', 'menu'];

const widthOf = async (locator) => Math.round((await locator.boundingBox()).width);

/**
 * Sizes the viewport and waits for the docked column to finish: its width animates in over .28s, and a row measured
 * mid-animation is still wide. The band (and so the width) follows the viewport by a React render, so the final width is
 * polled for before the running animations are awaited (a cancelled one rejects, and is as good as finished).
 */
async function sizeDocked(page, dock, width) {
  const { selector, widths } = DOCKS[dock];
  const column = page.locator(selector);
  await page.setViewportSize({ width, height: 900 });
  await column.evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished.catch(() => {}))));
  await expect.poll(() => widthOf(column), { message: `${dock} dock at ${width}px` }).toBe(widths[width < 1180 ? 0 : 1]);
}

async function expectClean(page, role, message) {
  await expect.poll(() => page.evaluate(collisions), { message }).toEqual({ bad: [], names: namesFor(role) });
}

const rowOf = (page) => page.getByTestId('window-first-mast-row-wide');

async function expectNoOverlap(page, dock, role) {
  for (const width of WIDTHS) {
    await sizeDocked(page, dock, width);
    if (width === 1024) expect(await widthOf(rowOf(page))).toBe(DOCKS[dock].rowAt1024);
    await expectClean(page, role, `${dock} dock at ${width}px`);
  }
}

/** Width of a visually hidden word is 1px; drawn, it is many. */
const drawnWidth = (locator) => locator.evaluate((el) => el.getBoundingClientRect().width);

/** The away strip's full words and 240px cap come back at a 920px row: measured just under it and just over. */
async function expectAwayBoundary(page, dock, role) {
  const { rowShortOfViewport } = DOCKS[dock];
  const word = page.locator('.wf-today-word').first();
  const place = page.locator('.wf-today-place');
  for (const [row, full] of [[919, false], [921, true]]) {
    await sizeDocked(page, dock, row + rowShortOfViewport);
    expect(await widthOf(rowOf(page))).toBe(row);
    if (full) expect(await drawnWidth(word)).toBeGreaterThan(20);
    else expect(await drawnWidth(word)).toBeLessThanOrEqual(1);
    expect(await widthOf(place)).toBe(full ? 240 : 160);
    await expectClean(page, role, `${dock} dock, away strip, ${row}px row`);
  }
}

for (const role of ['admin', 'pro', 'lite']) {
  for (const strip of ['nudge', 'home', 'away']) {
    test(`${role}, ${strip} strip: nothing in the masthead row overlaps with a column docked`, async ({ page, hygiene }) => {
      test.setTimeout(90_000);
      await stubGuideFrame(page, hygiene);
      if (role === 'admin') await stubStatus(page);
      if (strip !== 'nudge') await withHome(page);
      if (strip === 'away') await goAway(page);
      await page.setViewportSize({ width: 1440, height: 900 });
      await loginAndWaitForForecast(page, role);
      if (strip === 'away') {
        await page.getByTestId('window-first-search').click();
        await page.getByTestId('plan-search-input').fill('Lake District');
        await page.getByRole('option', { name: /Lake District/ }).first().click();
        await expect(page.getByTestId('masthead-today-label')).toHaveText(`Today at ${LONG}`);
      }
      const pill = page.getByTestId('health-indicator');
      if (role === 'admin') await expect(pill).toContainText(VERSION);

      for (const width of UNDOCKED_WIDTHS) {
        await page.setViewportSize({ width, height: heightFor(width) });
        await expectClean(page, role, `undocked at ${width}px`);
      }

      // Lite has no Ask dock: its Ask field opens the upsell.
      if (role !== 'lite') {
        await page.getByTestId('ask-field').click();
        // The dock itself, not its stand-in (which also draws `.wf-ask-dock`): a swap mid-measurement would race.
        await expect(page.getByTestId('ask-dock')).toBeVisible();
        await expectNoOverlap(page, 'Ask', role);
        if (strip === 'away') await expectAwayBoundary(page, 'Ask', role);
      }

      await openMenu(page);
      await page.getByTestId('masthead-menu').getByRole('button', { name: /guide/i }).first().click();
      await expect(page.locator('.wf-guide-dock')).toBeVisible();
      await expectNoOverlap(page, 'guide', role);
      if (strip === 'away') await expectAwayBoundary(page, 'guide', role);

      if (role === 'admin') {
        // The narrowest docked row: the pill is its dot, a 24px target, still named and still versioned.
        await sizeDocked(page, 'guide', 1024);
        await expect.poll(async () => (await pill.boundingBox()).width).toBeLessThanOrEqual(30);
        const box = await pill.boundingBox();
        expect(box.width).toBeGreaterThanOrEqual(24);
        expect(box.height).toBeGreaterThanOrEqual(24);
        await expect(pill).toHaveAccessibleName('System status: DEGRADED');
        await expect(pill).toHaveAttribute('title', `DEGRADED ${VERSION}`);
      }
    });
  }
}

// UP and DOWN pills are narrower than DEGRADED, so they keep their words in less room (the thresholds in index.css).
// A DOWN reading disables the Ask field, so that one is measured beside the guide column.
for (const { status, threshold, dock } of [
  { status: 'UP', threshold: 505, dock: 'Ask' },
  { status: 'DOWN', threshold: 526, dock: 'guide' },
]) {
  test(`admin, ${status} pill: words shed at ${threshold}px of tools room, drawn just over, never overlapping`, async ({ page, hygiene }) => {
    test.setTimeout(90_000);
    await stubGuideFrame(page, hygiene);
    await stubStatus(page, status);
    await page.setViewportSize({ width: 1440, height: 900 });
    await loginAndWaitForForecast(page, 'admin');
    const pill = page.getByTestId('health-indicator');
    await expect(pill).toContainText(VERSION);
    const word = pill.locator('.wf-mast-pill-word').first();
    if (dock === 'Ask') {
      await page.getByTestId('ask-field').click();
      await expect(page.getByTestId('ask-dock')).toBeVisible();
    } else {
      await openMenu(page);
      await page.getByTestId('masthead-menu').getByRole('button', { name: /guide/i }).first().click();
    }
    await expect(page.locator(DOCKS[dock].selector)).toBeVisible();

    await sizeDocked(page, dock, 1024);
    expect(await drawnWidth(word)).toBeLessThanOrEqual(1);
    await expect(pill).toHaveAccessibleName(`System status: ${status}`);
    await expectClean(page, 'admin', `${status} at 1024px`);

    // Under the row's 1036px cap the tools cluster grows 1px for each 1px of viewport, so the viewport that leaves it
    // exactly the threshold is found from one reading of it, whatever today's strip and fonts measure.
    await sizeDocked(page, dock, 1400);
    const room = await page.locator('.wf-mast-tools').evaluate((el) => el.getBoundingClientRect().width);
    const atThreshold = Math.floor(1400 + threshold - room);
    for (const [width, drawn] of [[atThreshold, false], [atThreshold + 1, true]]) {
      await sizeDocked(page, dock, width);
      if (drawn) expect(await drawnWidth(word)).toBeGreaterThan(10);
      else expect(await drawnWidth(word)).toBeLessThanOrEqual(1);
      await expectClean(page, 'admin', `${status} at ${width}px`);
    }
  });
}

// Under 1024px there is no dock and Ask is the folded button, so the same pills keep their words in less room.
for (const { status, threshold } of [{ status: 'UP', threshold: 312 }, { status: 'DOWN', threshold: 333 }]) {
  test(`admin, ${status} pill, undocked under 1024px: words shed at ${threshold}px of tools room, drawn just over`, async ({ page, hygiene }) => {
    test.setTimeout(90_000);
    await stubGuideFrame(page, hygiene);
    await stubStatus(page, status);
    await page.setViewportSize({ width: 1440, height: 900 });
    await loginAndWaitForForecast(page, 'admin');
    const pill = page.getByTestId('health-indicator');
    await expect(pill).toContainText(VERSION);
    const word = pill.locator('.wf-mast-pill-word').first();

    // Below a 760px row the strip is one width, so the tools cluster grows 1px for each 1px of viewport: the viewport
    // that leaves it exactly the threshold is found from one reading of it.
    await page.setViewportSize({ width: 700, height: heightFor(700) });
    const tools = page.locator('.wf-mast-tools');
    const room = () => tools.evaluate((el) => el.getBoundingClientRect().width);
    const atThreshold = Math.floor(700 + threshold - (await room()));
    for (const [width, drawn] of [[atThreshold, false], [atThreshold + 1, true]]) {
      await page.setViewportSize({ width, height: heightFor(width) });
      if (drawn) {
        expect(await room()).toBeGreaterThan(threshold);
        await expect.poll(() => drawnWidth(word)).toBeGreaterThan(10);
      } else {
        expect(await room()).toBeLessThanOrEqual(threshold);
        await expect.poll(() => drawnWidth(word)).toBeLessThanOrEqual(1);
      }
      await expect(pill).toHaveAccessibleName(`System status: ${status}`);
      await expectClean(page, 'admin', `${status} at ${width}px`);
    }
  });
}
