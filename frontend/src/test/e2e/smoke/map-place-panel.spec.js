import {
  test, expect, loginAndWaitForForecast, openMapView, visibleChips,
} from './fixture.js';

/**
 * The place panel on arrival (Fell F5g, docs/engineering/screen-spec.md section 6.4): a window card opens the map with
 * the window's best place selected in the docked panel, headed "Why it's the best bet", with one amber go link. The panel
 * docks to the right edge, so its box must clear the top-left chrome (the window control and what hangs under it) at
 * the desktop-ish widths the map is judged at.
 *
 * On a phone the place is a full-width sheet above the peek bar instead (one-place-card-plan.md section 4): a place
 * opened by a door or a chip must stay visible above it, and its two views must fit a 320px screen.
 */

/** Whether two boxes share any area. */
function overlaps(a, b) {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
}

for (const W of [1024, 1280, 1440]) {
  test.describe(`The place panel opened on arrival at ${W}`, () => {
    test.use({ viewport: { width: W, height: 900 } });

    test('is the best place, with its reason and one go link, clear of the top-left chrome', async ({ page }) => {
      test.setTimeout(60_000);
      await loginAndWaitForForecast(page, 'pro');
      await openMapView(page, 0, { plain: true });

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

/**
 * Opens one place on the map view through its Find button, the door that names a place on a phone (a phone never opens
 * the best bet on arrival), flying there and then keeping it above the sheet.
 */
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

/** The sheet spans the frame and nothing in the page, or in the sheet, scrolls sideways. */
async function expectNoSidewaysScroll(page) {
  const width = page.viewportSize().width;
  const sheet = await page.getByTestId('map-callout').boundingBox();
  expect(sheet.x).toBeGreaterThanOrEqual(0);
  expect(sheet.x + sheet.width).toBeLessThanOrEqual(width);
  const overflow = await page.evaluate(() => {
    // The phone sheet's body; the desktop panel's one scroller.
    const body = document.querySelector('[data-testid="map-sheet-body"], [data-testid="map-callout-scroll"]');
    return {
      page: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      body: body.scrollWidth - body.clientWidth,
    };
  });
  expect(overflow).toEqual({ page: 0, body: 0 });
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
      expect(first.height).toBeLessThanOrEqual(Math.max(frame.height * 0.55, 300) + 1);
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
