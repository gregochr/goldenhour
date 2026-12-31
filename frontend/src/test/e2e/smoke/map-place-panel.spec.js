import {
  test, expect, loginAndWaitForForecast, closeMapView, mapZoom, openMapView, openWeekBest, visibleChips,
} from './fixture.js';
import { injectTopics } from './topic-helpers.js';

/**
 * The docked place panel (Fell F5g, docs/engineering/screen-spec.md section 6.4). A window card opens the map with nothing
 * selected (owner, 2026-12-31); a door that names a place, here This week's best, opens that place in the panel, headed
 * "Why it's the best bet", with one amber go link. The panel docks to the right edge, so its box must clear the top-left
 * chrome (the window control and what hangs under it) at the desktop-ish widths the map is judged at.
 *
 * On a phone the place is a full-width sheet above the peek bar instead (one-place-card-plan.md section 4): a place
 * opened by a door or a chip must stay visible above it, and its two views must fit a 320px screen.
 */

/** Whether two boxes share any area. */
function overlaps(a, b) {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
}

for (const W of [1024, 1280, 1440]) {
  test.describe(`The place panel opened by a named place at ${W}`, () => {
    test.use({ viewport: { width: W, height: 900 } });

    test('is the best place, with its reason and one go link, clear of the top-left chrome', async ({ page }) => {
      test.setTimeout(60_000);
      await loginAndWaitForForecast(page, 'pro');
      await openWeekBest(page);

      const panel = page.getByTestId('map-callout');
      await expect(panel).toBeVisible();
      await expect(panel).toHaveAttribute('data-variant', 'panel');
      await expect(page.getByTestId('map-callout-bestbet-head')).toHaveText(/Why it.s (the best bet|also good)/);
      // One go link, opening a new tab, carrying coordinates and nothing else; no "Zoom to it" on a live window.
      const go = page.getByTestId('map-callout-go');
      await expect(go).toHaveAttribute('target', '_blank');
      await expect(go).toHaveAttribute('rel', 'noopener noreferrer');
      expect(await go.getAttribute('href')).toMatch(/^https:\/\/www\.google\.com\/maps\/dir\/\?api=1&destination=-?[\d.]+,-?[\d.]+$/);
      await expect(page.getByTestId('map-callout-zoom')).toHaveCount(0);
      // Its pill is gone: the pick names a place.
      await expect(page.getByTestId('map-best-bet-why')).toHaveCount(0);
      // Focus stayed where the door put it: on the view's title, not in the panel.
      await expect(page.getByTestId('map-screen-title')).toBeFocused();
      // The action is pinned in view and says where it goes; nothing scrolls sideways.
      await expect(go).toBeInViewport({ ratio: 0.99 });
      await expect(page.getByTestId('map-callout-go-sub')).toHaveText(/ (to|drive to) \S|^To \S/);
      await expectNoSidewaysScroll(page);

      const panelBox = await panel.boundingBox();
      // The chrome wrappers have no box of their own and the window control is slotted elsewhere, so judge every visible
      // element inside them, the window control and the legend.
      const chrome = await page.locator([
        '[data-testid="wf-win-control"]',
        '[data-testid="wf-map-chrome-tl"] *',
        '[data-testid="wf-map-chrome-bl"] *',
        '[data-testid="photocast-scored-legend"]',
      ].join(', ')).evaluateAll((els) => els
        .map((el) => el.getBoundingClientRect())
        .filter((r) => r.width > 0 && r.height > 0)
        .map((r) => ({ x: r.x, y: r.y, width: r.width, height: r.height })));
      expect(chrome.length, 'the map chrome draws something').toBeGreaterThan(0);
      for (const box of chrome) expect(overlaps(panelBox, box), 'the panel overlaps the map chrome').toBe(false);

      // The place itself (its selection ring) was panned clear: inside the map's clear area and under no control. The
      // camera settles after the door's fit, so poll until it has.
      const ring = page.getByTestId('map-selection-ring');
      const mapBox = await page.locator('.leaflet-container').first().boundingBox();
      await expect.poll(async () => {
        const r = await ring.boundingBox();
        if (!r) return 'no ring';
        if (r.x < mapBox.x || r.y < mapBox.y || r.y + r.height > mapBox.y + mapBox.height) return 'off the map';
        if (r.x + r.width > panelBox.x) return 'under the panel';
        return chrome.some((box) => overlaps(r, box)) ? 'under a control' : 'clear';
      }, { timeout: 10_000 }).toBe('clear');
    });
  });
}

/** A map opened on nothing: no card, no ring and an address that ends at the sunrise or sunset. */
async function expectNothingSelected(page) {
  await expect(page.getByTestId('map-screen')).toBeVisible();
  await expect(page.locator('[data-testid="map-labels"][data-placed="true"]')).toHaveCount(1);
  await expect.poll(() => visibleChips(page).count()).toBeGreaterThan(0);
  await expect(page.getByTestId('map-callout')).toHaveCount(0);
  await expect(page.getByTestId('map-selection-ring')).toHaveCount(0);
  await expect.poll(() => new URL(page.url()).hash).toMatch(/^#map\/\d{4}-\d{2}-\d{2}\/(sunrise|sunset)$/);
}

for (const [W, H] of [[1280, 900], [768, 1024], [390, 844]]) {
  test.describe(`A door onto the map at ${W}`, () => {
    test.use({ viewport: { width: W, height: H } });

    test('a card selects no place, and the first Escape closes the view', async ({ page }) => {
      test.setTimeout(60_000);
      await loginAndWaitForForecast(page, 'pro');
      await openMapView(page, 0);
      await expectNothingSelected(page);
      await page.keyboard.press('Escape');
      await expect(page.getByTestId('map-screen')).toBeHidden();
    });

    test('a lane that names no place selects none', async ({ page }) => {
      test.setTimeout(60_000);
      await injectTopics(page);
      await loginAndWaitForForecast(page, 'pro');
      await page.getByTestId('wf-glance-lane').filter({ visible: true }).filter({ hasText: 'Mist' }).first().click();
      await expectNothingSelected(page);
    });

    test('the week line opens its place, and the next card drops it', async ({ page }) => {
      test.setTimeout(60_000);
      await loginAndWaitForForecast(page, 'pro');
      await openWeekBest(page);
      await expect.poll(() => new URL(page.url()).hash).toMatch(/\/(sunrise|sunset)\/\d+$/);
      await page.getByTestId('map-screen-close').click();
      await expect(page.getByTestId('map-screen')).toBeHidden();
      await openMapView(page, 0);
      await expectNothingSelected(page);
    });
  });
}

/** Serves a rating for one place only (the first the forecast lists); returns its name once read. */
async function rateOnePlace(page) {
  const rated = { name: null };
  await page.route(/\/api\/briefing\/evaluate\/scores$/, (route) => route.fulfill({ json: [] }));
  await page.route(/\/api\/forecast$/, async (route) => {
    const res = await route.fetch();
    const rows = await res.json();
    rated.name ??= rows[0].locationName;
    await route.fulfill({
      response: res, json: rows.map((row) => ({ ...row, rating: row.locationName === rated.name ? 4 : null })),
    });
  });
  return rated;
}

test('a card with one rated place opens on the area, not zoomed on its pin, and again on reopening', async ({ page }) => {
  test.setTimeout(60_000);
  const rated = await rateOnePlace(page);
  await loginAndWaitForForecast(page, 'pro');
  const pin = () => page.locator(`[data-testid="map-label-chip"][aria-label^=${JSON.stringify(`${rated.name},`)}]`);

  await openMapView(page, 0);
  await expectNothingSelected(page);
  await expect(pin()).toBeInViewport();
  // A fit on the one pin clamps to zoom 12.
  await expect.poll(() => mapZoom(page)).toBeLessThan(11);
  const framed = await mapZoom(page);

  // The reader moves the map, so the reopened door has to frame it again.
  await page.locator('.leaflet-control-zoom-in').click();
  await expect.poll(() => mapZoom(page)).toBeGreaterThan(framed + 0.5);
  await closeMapView(page);
  await openMapView(page, 0);
  await expectNothingSelected(page);
  await expect(pin()).toBeInViewport();
  await expect.poll(async () => Math.abs((await mapZoom(page)) - framed)).toBeLessThan(0.3);
});

/** Opens one place on the map view through its Find button, flying there and then keeping it above the sheet. */
async function openPlaceByFind(page, name) {
  await openMapView(page, 0, { plain: true });
  await page.getByTestId('map-screen-find').click();
  await page.getByTestId('plan-search-input').fill(name);
  await page.getByRole('option', { name: new RegExp(name) }).first().click();
  await expect(page.getByTestId('map-callout')).toBeVisible();
}

/** The selection ring's place on the map against the sheet: 'clear' once it is inside the map and above the sheet. */
async function ringAboveSheet(page) {
  const ring = await page.getByTestId('map-selection-ring').boundingBox();
  const sheet = await page.getByTestId('map-callout').boundingBox();
  const map = await page.locator('.leaflet-container').first().boundingBox();
  if (!ring || !sheet) return 'no ring';
  if (ring.x < map.x || ring.x + ring.width > map.x + map.width || ring.y < map.y) return 'off the map';
  return ring.y + ring.height <= sheet.y ? 'clear' : 'under the sheet';
}

/** The card (sheet or panel) spans the frame and nothing in the page, or in the sheet, scrolls sideways. */
async function expectNoSidewaysScroll(page) {
  const width = page.viewportSize().width;
  const sheet = await page.getByTestId('map-callout').boundingBox();
  expect(sheet.x).toBeGreaterThanOrEqual(0);
  expect(sheet.x + sheet.width).toBeLessThanOrEqual(width);
  const overflow = await page.evaluate(() => {
    // The phone sheet's body; the desktop panel's one scroller.
    const body = document.querySelector('[data-testid="map-sheet-body"], [data-testid="map-callout-scroll"]');
    const inner = document.querySelector('[data-testid="map-sheet-scroll"]');
    return {
      page: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      body: body.scrollWidth - body.clientWidth,
      inner: inner ? inner.scrollWidth - inner.clientWidth : 0,
    };
  });
  expect(overflow).toEqual({ page: 0, body: 0, inner: 0 });
}

/** A real finger: CDP touch events, from one point to another in steps. */
async function swipe(page, from, to) {
  const cdp = await page.context().newCDPSession(page);
  const send = (type, point) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: point ? [point] : [] });
  await send('touchStart', from);
  for (let i = 1; i <= 8; i += 1) {
    await send('touchMove', { x: from.x + ((to.x - from.x) * i) / 8, y: from.y + ((to.y - from.y) * i) / 8 });
  }
  await send('touchEnd');
  await cdp.detach();
}

const centre = (box) => ({ x: box.x + box.width / 2, y: box.y + box.height / 2 });

/**
 * Whether a press across {@code button}'s box, top to bottom and side to side, lands on it. Sampled 5px in from the
 * edges: the very corners are rounded away and are nobody's.
 */
async function pressedAcross(button) {
  return button.evaluate((el) => {
    const r = el.getBoundingClientRect();
    const xs = [r.left + 5, r.left + r.width / 2, r.right - 5];
    const ys = [r.top + 5, r.top + r.height / 2, r.bottom - 5];
    return xs.every((x) => ys.every((y) => el.contains(document.elementFromPoint(x, y))));
  });
}

for (const [W, H] of [[390, 844], [320, 568]]) {
  test.describe(`The place sheet on a ${W}x${H} phone`, () => {
    test.use({ viewport: { width: W, height: H } });

    test('a door opens a place above the sheet, and the sheet opens and closes', async ({ page }) => {
      test.setTimeout(60_000);
      await loginAndWaitForForecast(page, 'pro');
      // The southernmost place of the Lakes: low in the fitted frame, where a sheet would cover it.
      await openPlaceByFind(page, 'Coniston Old Man');

      const sheet = page.getByTestId('map-callout');
      await expect(sheet).toBeVisible();
      await expect(sheet).toHaveAttribute('data-view', 'first');
      await expect.poll(() => ringAboveSheet(page), { timeout: 10_000 }).toBe('clear');
      await expectNoSidewaysScroll(page);

      // The first view: the go button on screen, the rest not mounted, the sheet capped and standing on the peek bar.
      const go = page.getByTestId('map-callout-go');
      // Sub-pixel rounding at the sheet's edge: all but a fraction of a pixel.
      await expect(go).toBeInViewport({ ratio: 0.99 });
      await expect(page.getByTestId('map-sheet-rest')).toHaveCount(0);
      const frame = await page.locator('.leaflet-container').first().boundingBox();
      const first = await sheet.boundingBox();
      expect(first.height).toBeLessThanOrEqual(Math.max(frame.height * 0.55, 340) + 1);
      const peek = await page.locator('.wf-map-peek').boundingBox();
      expect(first.y + first.height).toBeLessThanOrEqual(peek.y + 1);

      const grabber = page.getByTestId('map-sheet-grabber');
      expect((await grabber.boundingBox()).height).toBeGreaterThanOrEqual(44);
      await page.getByTestId('map-sheet-more').click();
      await expect(sheet).toHaveAttribute('data-view', 'full');
      await expect(grabber).toHaveAttribute('aria-expanded', 'true');
      const secondary = page.getByTestId('map-callout-light');
      await secondary.scrollIntoViewIfNeeded();
      // Sub-pixel rounding at the sheet's clipped edge: all but a fraction of a pixel.
      await expect(secondary).toBeInViewport({ ratio: 0.95 });
      // Scrolled away from the top, the action is still pinned in view.
      await expect(go).toBeInViewport({ ratio: 0.99 });
      await expectNoSidewaysScroll(page);
      const full = await sheet.boundingBox();
      expect(full.height).toBeGreaterThan(first.height);
      const control = await page.getByTestId('wf-win-control').boundingBox();
      expect(full.y).toBeGreaterThanOrEqual(control.y + control.height - 1);

      await grabber.click();
      await expect(sheet).toHaveAttribute('data-view', 'first');
      await expect.poll(() => ringAboveSheet(page), { timeout: 10_000 }).toBe('clear');
    });

    test('the bookmark and close are pressable over their whole box, clear of the grabber', async ({ page }) => {
      test.setTimeout(60_000);
      await loginAndWaitForForecast(page, 'pro');
      await openPlaceByFind(page, 'Coniston Old Man');
      for (const id of ['map-callout-favourite', 'map-callout-close']) {
        expect(await pressedAcross(page.getByTestId(id)), `${id} is pressable across its box`).toBe(true);
      }
    });

    test('a marker tap keeps its place above the sheet, and × closes it', async ({ page }) => {
      test.setTimeout(60_000);
      await loginAndWaitForForecast(page, 'pro');
      await openMapView(page, 0, { plain: true });
      await expect(page.getByTestId('map-callout')).toHaveCount(0);

      // The lowest chip on the screen is the one a sheet would cover.
      const chips = visibleChips(page);
      const boxes = await chips.evaluateAll((els) => els.map((el) => el.getBoundingClientRect().bottom));
      await chips.nth(boxes.indexOf(Math.max(...boxes))).click();
      await expect(page.getByTestId('map-callout')).toBeVisible();
      await expect.poll(() => ringAboveSheet(page), { timeout: 10_000 }).toBe('clear');

      await page.getByTestId('map-callout-close').click();
      await expect(page.getByTestId('map-callout')).toHaveCount(0);
    });
  });
}

test.describe('The place sheet under a finger', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test('a drag on the grabber opens and closes it, and a swipe on its body never moves the map', async ({ page }) => {
    test.setTimeout(60_000);
    await loginAndWaitForForecast(page, 'pro');
    await openPlaceByFind(page, 'Coniston Old Man');
    const sheet = page.getByTestId('map-callout');
    const grabber = page.getByTestId('map-sheet-grabber');
    await expect.poll(() => ringAboveSheet(page), { timeout: 10_000 }).toBe('clear');

    let from = centre(await grabber.boundingBox());
    await swipe(page, from, { x: from.x, y: from.y - 120 });
    await expect(sheet).toHaveAttribute('data-view', 'full');
    from = centre(await grabber.boundingBox());
    await swipe(page, from, { x: from.x, y: from.y + 120 });
    await expect(sheet).toHaveAttribute('data-view', 'first');
    // A touch drag fires no click: the grabber's next press must still count.
    await grabber.focus();
    await page.keyboard.press('Enter');
    await expect(sheet).toHaveAttribute('data-view', 'full');

    const ring = page.getByTestId('map-selection-ring');
    const before = await ring.boundingBox();
    const body = await page.getByTestId('map-sheet-body').boundingBox();
    const start = centre(body);
    await swipe(page, start, { x: start.x + 60, y: start.y - 100 });
    await swipe(page, start, { x: start.x - 60, y: start.y + 60 });
    await page.waitForTimeout(500);
    expect(await ring.boundingBox()).toEqual(before);
  });
});

test.describe('Stepping windows on the place card', () => {
  for (const [name, viewport] of [['phone 390', { width: 390, height: 844 }], ['desktop 1280', { width: 1280, height: 800 }]]) {
    test(`Next and a cell change the window and keep the card on the same place (${name})`, async ({ page }) => {
      test.setTimeout(60_000);
      await page.setViewportSize(viewport);
      await loginAndWaitForForecast(page, 'pro');
      await openPlaceByFind(page, 'Coniston Old Man');
      const card = page.getByTestId('map-callout');
      const currentCell = () => card.locator('[data-testid="map-callout-window"][aria-current="true"]');
      const next = card.getByTestId('map-callout-window-next');
      // Start from the first cell so that Next has somewhere to go.
      await card.getByTestId('map-callout-window').first().click();
      const before = await currentCell().getAttribute('data-ev-id');
      await next.click();
      await expect(currentCell()).not.toHaveAttribute('data-ev-id', before);
      await expect(card.getByTestId('map-callout-head')).toContainText('Coniston Old Man');
      const stepped = await currentCell().getAttribute('data-ev-id');
      const other = card.getByTestId('map-callout-window').last();
      const target = await other.getAttribute('data-ev-id');
      await other.click();
      await expect(currentCell()).toHaveAttribute('data-ev-id', target);
      expect(target).not.toBe(stepped);
      await expect(card.getByTestId('map-callout-head')).toContainText('Coniston Old Man');
      for (const testId of ['map-callout-window-prev', 'map-callout-window-next']) {
        const box = await card.getByTestId(testId).boundingBox();
        expect(box.width).toBeGreaterThanOrEqual(44);
        expect(box.height).toBeGreaterThanOrEqual(44);
      }
      await expectNoSidewaysScroll(page);
    });
  }
});

test.describe('Drive times landing under an open place sheet', () => {
  test.use({ viewport: { width: 390, height: 667 }, hasTouch: true, isMobile: true });

  // The reader's 45 min tier only takes hold once drives are measured: the "Carrying within 45 min" line then shortens
  // the map in the same commit that grows the sheet. The seeded admin has no drives, so the served reach is given them.
  test('the place stays above the sheet as the map shortens and the sheet grows', async ({ page }) => {
    test.setTimeout(60_000);
    await page.addInitScript(() => {
      const reachDay = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/London' }).format(new Date());
      localStorage.setItem('photocast.planReach', JSON.stringify({ reach: '45', reachDay }));
    });
    let land;
    const held = new Promise((resolve) => { land = resolve; });
    await page.route('**/api/user/settings/reach', async (route) => {
      const res = await route.fetch();
      const entries = await res.json();
      await held;
      await route.fulfill({
        response: res,
        json: entries.map((e) => ({ ...e, driveStatus: 'MEASURED', driveMinutes: 45, distanceMiles: 23 })),
      });
    });
    await loginAndWaitForForecast(page, 'pro');
    await openMapView(page, 0, { plain: true });
    await page.getByTestId('wf-map-peek-btn-win').click();
    await page.getByTestId('wf-map-peek-list').click();
    await page.getByTestId('window-spot').filter({ hasText: 'Druridge Bay' }).click();
    await expect(page.getByTestId('map-callout')).toBeVisible();
    await expect.poll(() => ringAboveSheet(page), { timeout: 10_000 }).toBe('clear');
    // The reader drags the place to just above the sheet, where the shorter map will carry it under.
    const ring = centre(await page.getByTestId('map-selection-ring').boundingBox());
    const top = (await page.getByTestId('map-callout').boundingBox()).y;
    const x = 40;
    await page.mouse.move(x, ring.y);
    await page.mouse.down();
    await page.mouse.move(x, ring.y + (top - 30 - ring.y), { steps: 12 });
    await page.waitForTimeout(400);
    await page.mouse.up();
    await page.waitForTimeout(600);
    await expect.poll(() => ringAboveSheet(page)).toBe('clear');
    const before = await page.locator('.leaflet-container').first().boundingBox();

    land();
    await expect.poll(async () => (await page.locator('.leaflet-container').first().boundingBox()).height)
      .toBeLessThan(before.height);
    await expect(page.getByTestId('map-callout')).toContainText('45 min');
    await expect.poll(() => ringAboveSheet(page), { timeout: 10_000 }).toBe('clear');
  });
});

/** The longest best-place suffix the header test gives a briefing slot: long enough to overflow any width's facts line. */
const LONG_NAME = ' Riverside Footpath, the Old Railway Viaduct and the Lower Footbridge below the Weir';

/**
 * A reader with a 2h 30min reach and measured drives (so the header says "within 2h 30min"), and a briefing whose
 * windows alternate: even ones "medium confidence" (the longest) with a long best name, odd ones no confidence and the served name.
 */
async function serveAlternatingWindows(page) {
  await page.addInitScript(() => {
    const reachDay = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/London' }).format(new Date());
    localStorage.setItem('photocast.planReach', JSON.stringify({ reach: '150', reachDay }));
  });
  await page.route('**/api/user/settings/reach', async (route) => {
    const res = await route.fetch();
    const entries = await res.json();
    await route.fulfill({
      response: res,
      json: entries.map((e) => ({ ...e, driveStatus: 'MEASURED', driveMinutes: 45, distanceMiles: 23 })),
    });
  });
  const order = new Map();
  const isLow = (date, type) => order.get(`${date}:${type}`) % 2 === 0;
  await page.route('**/api/briefing', async (route) => {
    const res = await route.fetch({ headers: { ...route.request().headers(), 'if-none-match': '' } });
    const body = await res.json();
    for (const day of body.days) {
      for (const es of day.eventSummaries) {
        const key = `${day.date}:${es.targetType}`;
        if (!order.has(key)) order.set(key, order.size);
        if (!es.window) continue;
        es.window.confidence = isLow(day.date, es.targetType) ? 'medium' : null;
        for (const region of es.regions) {
          region.confidence = es.window.confidence;
          if (!isLow(day.date, es.targetType)) continue;
          for (const slot of region.slots) slot.locationName += LONG_NAME;
        }
      }
    }
    await route.fulfill({ response: res, json: body });
  });
  await page.route('**/api/user/settings/reach-verdicts**', async (route) => {
    const res = await route.fetch();
    const body = await res.json();
    for (const windows of Object.values(body.tiers ?? {})) {
      for (const w of windows) w.confidence = isLow(w.date, w.targetType) ? 'medium' : null;
    }
    await route.fulfill({ response: res, json: body });
  });
}

/** A saved home, long enough to draw the origin chip at its widest (200px) among the header's tools. */
async function serveHome(page) {
  await page.route('**/api/user/settings', async (route) => {
    if (route.request().method() !== 'GET') return route.continue();
    const res = await route.fetch({ headers: { ...route.request().headers(), 'if-none-match': '' } });
    return route.fulfill({
      response: res, json: { ...(await res.json()), homePlaceName: 'Stockton-on-Tees, County Durham' },
    });
  });
}

/** What the header and the card's top measure for the window on screen. */
function measureWindow(page) {
  return page.evaluate(() => {
    const el = (sel) => document.querySelector(sel);
    const box = (id) => el(`[data-testid="${id}"]`).getBoundingClientRect();
    const facts = box('map-screen-facts');
    const confidence = el('[data-testid="map-screen-confidence"]')?.getBoundingClientRect();
    const head = el('.wf-map-screen-best-head');
    const title = el('[data-testid="map-screen-title"]');
    const within = el('.wf-map-screen-best-within');
    return {
      header: box('map-screen-header').height,
      facts: facts.height,
      row: box('map-callout-window-row').top,
      card: box('map-callout').top,
      low: confidence != null,
      // A fact that never shrinks must end inside the line.
      confidenceCut: confidence != null && confidence.right > facts.right + 0.5,
      nameCut: head != null && head.scrollWidth > head.clientWidth,
      headWidth: head?.clientWidth ?? null,
      titleCut: title.scrollWidth > title.clientWidth,
      within: within == null ? null : !within.hidden,
    };
  });
}

// 720 and 1026 sit just past a point where the header's row wraps, and 1100 with the Ask dock is a narrow view in a
// wide window: each is where the title block was once squeezed until the confidence was clipped.
// 1366 with a home is a common laptop: the header must still be one row beside the widest origin chip.
for (const [W, H, extra] of [
  [1390, 800], [1366, 768, 'home'], [1100, 800, 'dock'], [1026, 768], [1024, 768], [720, 600], [720, 800], [390, 844], [320, 640],
]) {
  const titled = { dock: ' with the Ask dock open', home: ' with a home' }[extra] ?? '';
  // The phone layout is a shape (`utils/phoneLayout.js`): under 640px, or upright under 760px.
  const phone = W < 640 || (H >= W && W < 760);
  const shape = W === 720 ? ` x ${H}` : '';
  test.describe(`The map header while stepping windows at ${W}${shape}${titled}`, () => {
    test.use({ viewport: { width: W, height: H } });

    test('keeps one height, and the card below it does not move', async ({ page }) => {
      test.setTimeout(90_000);
      await serveAlternatingWindows(page);
      if (extra === 'home') await serveHome(page);
      await loginAndWaitForForecast(page, 'pro');
      if (extra === 'dock') {
        await page.getByTestId('ask-field').click();
        await expect(page.getByTestId('ask-dock')).toBeVisible();
      }
      // Not `plain`: clearing the door's lens would drop the reach tier, and with it the header's "within" clause.
      await openMapView(page, 0);
      if (extra === 'home') await expect(page.getByTestId('map-screen-origin')).toBeVisible();
      await page.getByTestId('map-screen-find').click();
      await page.getByTestId('plan-search-input').fill('Craster Rocks');
      await page.getByRole('option', { name: /Craster Rocks/ }).first().click();
      const card = page.getByTestId('map-callout');
      await expect(card).toBeVisible();
      await card.getByTestId('map-callout-window').first().click();
      const current = card.locator('[data-testid="map-callout-window"][aria-current="true"]');
      const next = card.getByTestId('map-callout-window-next');
      const seen = [];
      for (let step = 0; step < 24; step += 1) {
        await expect(current).toHaveCount(1);
        const id = await current.getAttribute('data-ev-id');
        await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
        seen.push({ id, ...(await measureWindow(page)) });
        if ((await next.getAttribute('aria-disabled')) === 'true') break;
        await next.click();
        await expect(current).not.toHaveAttribute('data-ev-id', id);
      }
      expect(seen.length).toBeGreaterThanOrEqual(6);
      if (extra === 'home') expect(seen[0].header, 'one row').toBeLessThan(60);
      for (const s of seen) {
        expect(Math.abs(s.header - seen[0].header), `header height at ${s.id}`).toBeLessThanOrEqual(0.5);
        expect(Math.abs(s.facts - seen[0].facts), `facts line height at ${s.id}`).toBeLessThanOrEqual(0.5);
        expect(s.confidenceCut, `confidence cut at ${s.id}`).toBe(false);
        expect(s.titleCut, `title cut at ${s.id}`).toBe(false);
        // A Best fact is readable, not a sliver; at 320 the confidence leaves it less.
        if (W >= 390 && s.headWidth != null) expect(s.headWidth, `best width at ${s.id}`).toBeGreaterThanOrEqual(60);
        // The docked panel hangs from the header; the phone's sheet stands on the peek bar, so its row is read
        // against the sheet's own top.
        const rowTop = phone ? s.row - s.card : s.row;
        const firstTop = phone ? seen[0].row - seen[0].card : seen[0].row;
        expect(Math.abs(rowTop - firstTop), `card row top at ${s.id}`).toBeLessThanOrEqual(0.5);
      }
      // The fixture really alternates: a long best name with confidence, and windows with none.
      expect(seen.some((s) => s.low && s.nameCut), 'a long name beside a confidence').toBe(true);
      // At 320, and beside the home chip at 1366, the reach has no room even beside a short name.
      expect(seen.some((s) => !s.low && s.within === true), 'a short name keeps its reach')
        .toBe(W >= 390 && extra !== 'home');
      expect(seen.filter((s) => s.nameCut && s.within === true), 'the reach gives way before the name').toEqual([]);
    });
  });
}
