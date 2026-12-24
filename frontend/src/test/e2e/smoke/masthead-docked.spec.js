import { expect } from '@playwright/test';
import {
  test, loginAndWaitForForecast, openMenu, stubGuideFrame,
} from './fixture.js';

/**
 * The wide masthead row never overlaps itself, docked or not (from 1024px).
 *
 * <p>A docked Ask or guide column leaves the row 568-984px while the viewport stays 1024px or wider, and what did not fit
 * in the tools cluster used to spill left over today's light and the wordmark. jsdom has no layout, so this is measured.
 * One login per role and strip; the viewport is resized within the test.
 */

const WIDTHS = [1024, 1100, 1180, 1280];
const VERSION = 'v2.45.10';
const LONG = "St Mary's Lighthouse, Whitley Bay";

/** The local build reports no release version and reads UP, so the status stream is replaced with a DEGRADED one. */
async function stubStatus(page) {
  await page.addInitScript((appVersion) => {
    const real = window.fetch.bind(window);
    window.fetch = (input, init) => {
      if (!String(input).includes('/api/status/stream')) return real(input, init);
      const event = `event: status\ndata: ${JSON.stringify({ status: 'DEGRADED', degraded: ['mail'], appVersion })}\n\n`;
      // Left open: a stream that ends is retried and, in time, read as DOWN.
      const body = new ReadableStream({ start(controller) { controller.enqueue(new TextEncoder().encode(event)); } });
      return Promise.resolve(new Response(body, { headers: { 'content-type': 'text/event-stream' } }));
    };
  }, VERSION);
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

async function expectNoOverlap(page, dock, role) {
  for (const width of WIDTHS) {
    await page.setViewportSize({ width, height: 900 });
    const expected = ['brand', 'today', 'find', ...(role === 'admin' ? ['pill'] : []), 'ask', 'menu'];
    // The dock animates its width in, and the container queries settle with it.
    await expect.poll(() => page.evaluate(collisions), { message: `${dock} dock at ${width}px` })
      .toEqual({ bad: [], names: expected });
  }
}

for (const role of ['admin', 'pro', 'lite']) {
  for (const strip of ['nudge', 'home', 'away']) {
    test(`${role}, ${strip} strip: nothing in the masthead row overlaps with a column docked`, async ({ page, hygiene }) => {
      test.setTimeout(60_000);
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

      // Lite has no Ask dock: its Ask field opens the upsell.
      if (role !== 'lite') {
        await page.getByTestId('ask-field').click();
        await expect(page.locator('.wf-ask-dock')).toBeVisible();
        await expectNoOverlap(page, 'Ask', role);
      }

      await openMenu(page);
      await page.getByTestId('masthead-menu').getByRole('button', { name: /guide/i }).first().click();
      await expect(page.locator('.wf-guide-dock')).toBeVisible();
      await expectNoOverlap(page, 'guide', role);

      if (role === 'admin') {
        // The narrowest docked row: the pill is its dot, a 24px target, still named and still versioned.
        await page.setViewportSize({ width: 1024, height: 900 });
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
