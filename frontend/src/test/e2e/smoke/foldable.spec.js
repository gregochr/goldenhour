import {
  test, expect, loginAndWaitForForecast, openMapView, visibleChips, historySettled, TURNSTILE_STUB,
} from './fixture.js';
import { pinnedNow } from './pinned-clock.js';
import { openPlaceFromFind } from './sheet-helpers.js';
import { PLACE, servePlans } from './plan-helpers.js';

/**
 * A folding phone held open (docs/engineering/foldable-layout-plan.md §3, §4, §6): the place sheet's first view is the
 * lower half upright, the docked panel's edge is on the fold sideways, and closing, opening and rotating keeps the place,
 * the window and the view, with no reload and no new history entry. One sign-in per test, few tests: the suite is a
 * required check.
 */

const CLOSED = { width: 382, height: 580 };
const SIDEWAYS = { width: 951, height: 585 };
const UPRIGHT = { width: 669, height: 867 };

const card = (page) => page.getByTestId('map-callout');
const state = async (page) => ({
  place: await card(page).getAttribute('aria-label'),
  window: await card(page).locator('[data-testid="map-callout-window"][aria-current="true"]').getAttribute('data-ev-id'),
  history: await page.evaluate(() => window.history.length),
  marker: await page.evaluate(() => window.__unreloaded),
  focusOnPage: await page.evaluate(() => document.activeElement === document.body),
});

test('unfolding, rotating and folding keeps the place, the window and the full view', async ({ page }) => {
  test.setTimeout(90_000);
  await page.setViewportSize(CLOSED);
  await loginAndWaitForForecast(page, 'pro');
  await openMapView(page, 0, { plain: true });
  await visibleChips(page).first().click();
  await expect(card(page)).toBeVisible();
  const more = page.getByTestId('map-sheet-more');
  await more.click();
  await expect(card(page)).toHaveAttribute('data-view', 'full');
  await page.evaluate(() => { window.__unreloaded = true; });
  await historySettled(page, 1);
  const before = await state(page);
  expect(before.focusOnPage).toBe(false);

  for (const size of [SIDEWAYS, UPRIGHT, CLOSED]) {
    await page.setViewportSize(size);
    await expect(card(page)).toHaveAttribute('data-variant', size === SIDEWAYS ? 'panel' : 'card');
    await historySettled(page, 1);
    const now = await state(page);
    expect({ ...now, focusOnPage: false }, `at ${size.width}x${size.height}`).toEqual(before);
    expect(now.focusOnPage, `focus is never dropped to the page at ${size.width}x${size.height}`).toBe(false);
  }
  await expect(card(page)).toHaveAttribute('data-view', 'full');
});

test('the split is the lower half and the book panel starts on the fold', async ({ page }) => {
  test.setTimeout(90_000);
  await page.setViewportSize(UPRIGHT);
  await loginAndWaitForForecast(page, 'pro');
  await openMapView(page, 0, { plain: true });
  await visibleChips(page).first().click();
  await expect(card(page)).toBeVisible();
  // The first view's top is the middle of the window, with and without a bottom inset.
  for (const inset of ['0px', '34px']) {
    await page.evaluate((value) => document.documentElement.style.setProperty('--safe-b', value), inset);
    for (const size of [UPRIGHT, { width: 744, height: 1133 }]) {
      await page.setViewportSize(size);
      // No warning on these: the floor is 300px, so the half holds at 669x867 even with the inset.
      const top = Math.min(size.height / 2, size.height - Number.parseInt(inset, 10) - 74 - 300);
      await expect.poll(async () => Math.abs((await card(page).boundingBox()).y - top),
        { message: `${size.width}x${size.height} with --safe-b ${inset}` }).toBeLessThanOrEqual(1);
    }
  }
  await page.evaluate(() => document.documentElement.style.removeProperty('--safe-b'));

  await page.setViewportSize(SIDEWAYS);
  await expect(card(page)).toHaveAttribute('data-variant', 'panel');
  await expect.poll(async () => Math.abs((await card(page).boundingBox()).x - SIDEWAYS.width / 2)).toBeLessThanOrEqual(1);
  // A large ordinary phone held sideways is not the book: the panel keeps its own width.
  await page.setViewportSize({ width: 956, height: 440 });
  await expect.poll(async () => (await card(page).boundingBox()).width).toBe(384);
});

/** The selected place's ring is in the part of the map the card does not cover. */
async function expectPlaceClear(page, at) {
  await expect.poll(async () => {
    const ring = await page.locator('.wf-selmk').boundingBox();
    const map = await page.getByTestId('map-container').boundingBox();
    const box = await card(page).boundingBox();
    const panel = await card(page).getAttribute('data-variant') === 'panel';
    const x = ring.x + ring.width / 2;
    const y = ring.y + ring.height / 2;
    const right = panel ? box.x : map.x + map.width;
    const bottom = panel ? map.y + map.height : box.y;
    return x >= map.x && x <= right && y >= map.y && y <= bottom ? 'clear' : `ring ${x},${y} right ${right} bottom ${bottom}`;
  }, { message: at }).toBe('clear');
}

test('the place stays on the clear map through every change of shape', async ({ page }) => {
  test.setTimeout(90_000);
  await page.setViewportSize(CLOSED);
  await loginAndWaitForForecast(page, 'pro');
  await openMapView(page, 0, { plain: true });
  await visibleChips(page).first().click();
  await expect(card(page)).toBeVisible();
  await expectPlaceClear(page, 'as picked');
  for (const size of [SIDEWAYS, UPRIGHT, CLOSED, SIDEWAYS, UPRIGHT, CLOSED]) {
    await page.setViewportSize(size);
    await expect(card(page)).toHaveAttribute('data-variant', size === SIDEWAYS ? 'panel' : 'card');
    await expectPlaceClear(page, `${size.width}x${size.height}`);
  }

  // Sideways in the book, the Undo toast keeps to the left of the fold.
  await page.setViewportSize(SIDEWAYS);
  // Answered here, not by the server: the account is shared by every spec.
  await page.route('**/api/user/settings/favourites/**', (route) => route.fulfill({
    json: {
      places: [], areas: [], locationIds: [], dates: [],
    },
  }));
  await card(page).getByRole('button', { name: /^Bookmark / }).click();
  const toast = page.getByTestId('undo-toast');
  await expect(toast).toBeVisible();
  const box = await toast.boundingBox();
  expect(box.x + box.width).toBeLessThanOrEqual(SIDEWAYS.width / 2);
  await page.getByTestId('undo-toast-undo').click();
  await expect(card(page).getByRole('button', { name: /^Bookmark / })).toBeVisible();
});

/** The verdict row is inside the first view, not cut off under "More". */
async function expectVerdictWhole(page, at) {
  await expect.poll(async () => {
    const verdict = await card(page).getByTestId('map-callout-verdict').first().boundingBox();
    const more = await page.getByTestId('map-sheet-more').boundingBox();
    return verdict.y + verdict.height - more.y;
  }, { message: at }).toBeLessThanOrEqual(1);
}

/** Every place under one Yellow warning that covers the whole served fortnight. */
async function serveWarning(page) {
  await page.route('**/api/warnings', async (route) => {
    const served = await (await route.fetch()).json();
    return route.fulfill({
      json: {
        ...served,
        enabled: true,
        warnings: [{
          warningId: 'w-example',
          warningVersion: '1.0',
          level: 'YELLOW',
          weatherTypes: ['WIND'],
          likelihood: 3,
          impact: 2,
          validFrom: '2000-01-01T00:00:00Z',
          validTo: '2100-01-01T00:00:00Z',
          headline: 'Strong winds',
          whatToExpect: [],
          updated: false,
          affectedAreas: ['NE'],
          // Every id the roster could hold.
          locationIds: Array.from({ length: 2000 }, (_, i) => i + 1),
        }],
      },
    });
  });
}

for (const warned of [false, true]) {
  test(`a shorter split keeps the verdict whole, ${warned ? 'with' : 'without'} a warning`, async ({ page }) => {
    test.setTimeout(90_000);
    if (warned) await serveWarning(page);
    await page.setViewportSize({ width: 673, height: 690 });
    await loginAndWaitForForecast(page, 'pro');
    await openMapView(page, 0, { plain: true });
    await visibleChips(page).first().click();
    await expect(card(page).getByTestId('map-callout-warnings')).toHaveCount(warned ? 1 : 0);
    const floor = warned ? 340 : 300;
    for (const size of [{ width: 673, height: 690 }, { width: 605, height: 640 }]) {
      await page.setViewportSize(size);
      await expect.poll(async () => Math.abs((await card(page).boundingBox()).height - floor),
        { message: `${size.width}x${size.height}` }).toBeLessThanOrEqual(1);
      await expectVerdictWhole(page, `${size.width}x${size.height}`);
    }
    if (!warned) {
      await page.evaluate(() => document.documentElement.style.setProperty('--safe-b', '34px'));
      await page.setViewportSize(UPRIGHT);
      await expect.poll(async () => Math.abs((await card(page).boundingBox()).y - UPRIGHT.height / 2))
        .toBeLessThanOrEqual(1);
      await expectVerdictWhole(page, '669x867 with a 34px inset');
    }
  });
}

test('a Lite reader reaches the sub-region button in the split without opening More', async ({ page }) => {
  test.setTimeout(90_000);
  await page.setViewportSize(UPRIGHT);
  await loginAndWaitForForecast(page, 'lite');
  await openPlaceFromFind(page, 'Hardraw Force');
  const button = page.getByTestId('map-callout-subregion-action');
  await expect(button).toBeVisible();
  const more = page.getByTestId('map-sheet-more');
  await expect.poll(async () => {
    const [b, m] = [await button.boundingBox(), await more.boundingBox()];
    return b.y + b.height - m.y;
  }).toBeLessThanOrEqual(0);
});

// A warning is the case that once looped the renders in the compact shape (the fade's mark changed the box's size).
for (const warned of [false, true]) {
  test(`a short phone gets one header line and a card with its buttons, ${warned ? 'with' : 'without'} a warning`, async ({ page }) => {
    test.setTimeout(90_000);
    if (warned) await serveWarning(page);
    await page.setViewportSize(CLOSED);
    await loginAndWaitForForecast(page, 'pro');
    await openMapView(page, 0, { plain: true });
    await visibleChips(page).first().click();
    await expect(card(page).getByTestId('map-callout-warnings')).toHaveCount(warned ? 1 : 0);
    const header = page.getByTestId('map-screen-header');
    await expect.poll(async () => (await header.boundingBox()).height).toBeLessThanOrEqual(64);
    await expect(page.getByTestId('wf-win-control').getByTestId('wf-win-next')).toBeHidden();
    // The verdict sits wholly above the buttons (the ⌄ is in the head here, so it is no floor to measure to).
    const [verdict, buttons] = [
      await card(page).getByTestId('map-callout-verdict').boundingBox(), await card(page).locator('.wf-callout-actions').boundingBox(),
    ];
    expect(verdict.y + verdict.height).toBeLessThanOrEqual(buttons.y);
    await expect(card(page).getByTestId('map-callout-go')).toBeInViewport({ ratio: 1 });
    const more = page.getByTestId('map-sheet-more');
    const square = await more.boundingBox();
    expect([Math.round(square.width), Math.round(square.height)]).toEqual([44, 44]);
    // 200px of map for a card without + Plan, 180 with it (plan §5, acceptance).
    const [head, sheet] = [await header.boundingBox(), await card(page).boundingBox()];
    expect(sheet.y - (head.y + head.height)).toBeGreaterThanOrEqual(warned ? 150 : 180);
    await page.getByTestId('wf-win-pull').click();
    await expect(page.getByTestId('wf-win-pulldown')).toBeInViewport({ ratio: 1 });
    await page.keyboard.press('Escape');
    // Closing the card gives the picker row back.
    await page.getByTestId('map-callout-close').click();
    await expect(page.getByTestId('wf-win-next')).toBeVisible();
  });
}

async function findOnMap(page, name) {
  await page.getByTestId('map-screen-find').click();
  await page.getByTestId('plan-search-input').fill(name);
  await page.getByRole('option', { name: new RegExp(name) }).first().click();
}

/** Ids the plan server holds beside the place added by hand, each drawn as a card. */
const MORE_PLACES = [9001, 9002, 9003, 9004, 9005, 9006, 9007, 9008];

/** The four windows of a folding phone (plan §1); `fold` is the axis and place its crease takes, where it has one. */
const POSES = [
  { name: 'closed', size: CLOSED },
  { name: 'two apps', size: { width: 385, height: 590 } },
  { name: 'split', size: UPRIGHT, fold: { axis: 'y', at: UPRIGHT.height / 2 } },
  { name: 'book', size: SIDEWAYS, fold: { axis: 'x', at: SIDEWAYS.width / 2 } },
];

/**
 * The controls and words that cross the fold inside `root`. The map (and what is drawn over it on the map) may cross, and
 * so may the map's header, which spans the book's fold in the design too.
 */
const crossing = (page, root, { axis, at }) => page.locator(root).evaluate((node, fold) => [...node.querySelectorAll('button, a, input, select, p, h2, h3')]
  .filter((el) => !el.closest('.leaflet-container, .wf-map-screen-head, .sr-only') && el.checkVisibility())
  .filter((el) => {
    const r = el.getBoundingClientRect();
    const [from, to] = fold.axis === 'x' ? [r.left, r.right] : [r.top, r.bottom];
    return r.width > 1 && from < fold.at - 1 && to > fold.at + 1;
  })
  .map((el) => `${el.tagName} ${el.getAttribute('data-testid') ?? el.textContent.slice(0, 30)}`), { axis, at });

/** Every control drawn inside `root` that reaches past `right` or off the left edge, less what scrolls sideways. */
const offEdge = (page, root, right) => page.locator(root).evaluate((node, edge) => [...node.querySelectorAll('button, a')]
  .filter((el) => !el.closest('.leaflet-container, .sr-only') && el.checkVisibility())
  .filter((el) => {
    for (let up = el.parentElement; up && up !== node; up = up.parentElement) {
      if (['auto', 'scroll'].includes(window.getComputedStyle(up).overflowX) && up.scrollWidth > up.clientWidth) return false;
    }
    const r = el.getBoundingClientRect();
    return r.width > 1 && (r.right > edge + 0.5 || r.left < -0.5);
  })
  .map((el) => `${el.getAttribute('data-testid') ?? el.textContent.slice(0, 30)} ${Math.round(el.getBoundingClientRect().right)}`), right);

const sidewaysOverflow = (page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

test('the four windows in both themes: nothing sideways, nothing on the crease, nothing past the right edge', async ({ page }) => {
  test.setTimeout(120_000);
  await page.setViewportSize(CLOSED);
  await loginAndWaitForForecast(page, 'pro');
  const check = async (root, pose, at) => {
    await expect.poll(() => sidewaysOverflow(page), { message: at }).toBeLessThanOrEqual(0);
    await expect.poll(() => offEdge(page, root, pose.size.width), { message: at }).toEqual([]);
  };
  const eachPose = async (run) => {
    for (const theme of ['dark', 'light']) {
      await page.evaluate((value) => { document.documentElement.dataset.theme = value; }, theme);
      for (const pose of POSES) {
        await page.setViewportSize(pose.size);
        await run(pose, `${pose.name}, ${theme}`);
      }
    }
  };
  await eachPose((pose, at) => check('[data-testid="window-first-shell"]', pose, `This week, ${at}`));

  await page.setViewportSize(CLOSED);
  await openMapView(page, 0, { plain: true });
  await visibleChips(page).first().click();
  await expect(card(page)).toBeVisible();
  await eachPose(async (pose, at) => {
    await expect(card(page)).toHaveAttribute('data-variant', pose.name === 'book' ? 'panel' : 'card');
    await check('[data-testid="map-screen"]', pose, `map, ${at}`);
    if (pose.fold) {
      await expect.poll(() => crossing(page, '[data-testid="map-screen"]', pose.fold), { message: `map, ${at}` }).toEqual([]);
    }
  });

  // A phone browser's side column on the right (a non-zero safe area): the right-edge controls keep inside it.
  await page.setViewportSize(CLOSED);
  await page.evaluate(() => document.documentElement.style.setProperty('--safe-r', '34px'));
  await expect.poll(() => offEdge(page, '[data-testid="map-screen"]', CLOSED.width - 34)).toEqual([]);
});

test('the plan page is a book on the fold, and one column elsewhere', async ({ page }) => {
  test.setTimeout(90_000);
  const served = await servePlans(page);
  await page.setViewportSize(CLOSED);
  await loginAndWaitForForecast(page, 'pro');
  await openMapView(page, 2, { plain: true });
  await findOnMap(page, PLACE);
  await page.getByTestId('map-callout-plan').click();
  await page.getByTestId('map-screen-close').click();
  // Enough places that the cards scroll.
  served.plans[0].locationIds.push(...MORE_PLACES);
  await historySettled(page, 0); // the closed map's entry is stepped off before the load, or the step cancels it
  await page.goto('/'); // the app reads the plans again
  await page.getByTestId('trip-plan-strip').click();
  const dialog = page.getByTestId('trip-plan-page');
  await expect(dialog.getByTestId('trip-plan-card')).toHaveCount(9);

  await page.setViewportSize(SIDEWAYS);
  const left = dialog.getByRole('group', { name: 'Your plan' });
  await expect.poll(async () => Math.round((await left.boundingBox()).x + (await left.boundingBox()).width))
    .toBeLessThanOrEqual(Math.ceil(SIDEWAYS.width / 2));
  expect((await dialog.getByTestId('trip-plan-card').first().boundingBox()).x).toBeGreaterThanOrEqual(SIDEWAYS.width / 2);
  await expect.poll(() => sidewaysOverflow(page)).toBeLessThanOrEqual(0);
  await left.focus();
  await expect(left).toBeFocused();
  // A Remove right before measuring: the toast lives ten seconds.
  await dialog.getByTestId('trip-plan-remove').last().click();
  const toast = await page.getByTestId('undo-toast').boundingBox();
  expect(toast.x + toast.width).toBeLessThanOrEqual(SIDEWAYS.width / 2);
  await expect.poll(() => crossing(page, '[data-testid="trip-plan-page"] .wf-plan-body', { axis: 'x', at: SIDEWAYS.width / 2 }))
    .toEqual([]);

  await page.setViewportSize({ width: 1280, height: 800 });
  await expect(left).toHaveCount(0);
  const card1 = await dialog.getByTestId('trip-plan-card').first().boundingBox();
  const headline = await dialog.getByTestId('trip-plan-headline').boundingBox();
  expect(card1.y).toBeGreaterThan(headline.y);
});

const SMALLEST = { width: 320, height: 568 };

/** The window row and the verdict are inside the first view's middle, not cut off or faded. */
async function expectHeadWhole(page, at) {
  await expect.poll(async () => {
    const middle = await card(page).locator('.wf-psheet-first').boundingBox();
    const verdict = await card(page).getByTestId('map-callout-verdict').boundingBox();
    return verdict.y + verdict.height - (middle.y + middle.height);
  }, { message: at }).toBeLessThanOrEqual(0.5);
}

// A past window: the rating block takes the squeeze. The admin's is taller (the list of everyone's ratings).
for (const who of ['pro', 'admin']) {
  test(`a short phone keeps a past window's verdict whole above "How was it?", ${who}`, async ({ page }) => {
    test.setTimeout(90_000);
    await page.setViewportSize(CLOSED);
    await loginAndWaitForForecast(page, who);
    await openMapView(page, 0, { plain: true });
    await visibleChips(page).first().click();
    const rating = card(page).getByTestId('outcome-rating-block');
    for (let i = 0; i < 4 && !(await rating.count()); i += 1) {
      await card(page).getByTestId('map-callout-window-prev').click();
    }
    await expect(rating).toBeAttached();
    for (const size of [CLOSED, SMALLEST]) {
      await page.setViewportSize(size);
      await expectHeadWhole(page, `${size.width}x${size.height}`);
    }
  });
}

/** Coniston Old Man as an unrated wildlife hide with a day's hourly comfort rows. */
async function serveHide(page) {
  const hide = (name) => name?.startsWith('Coniston');
  await page.route('**/api/locations', async (route) => {
    const served = await (await route.fetch()).json();
    return route.fulfill({ json: served.map((l) => (hide(l.name) ? { ...l, locationType: ['WILDLIFE'] } : l)) });
  });
  await page.route('**/api/forecast**', async (route) => {
    const rows = await (await route.fetch()).json();
    if (!Array.isArray(rows)) return route.fulfill({ json: rows });
    const days = new Map(rows.filter((r) => hide(r.locationName)).map((r) => [r.targetDate, r]));
    const hourly = [...days.values()].flatMap((r) => Array.from({ length: 16 }, (_, h) => ({
      ...r,
      targetType: 'HOURLY',
      rating: null,
      solarEventTime: `${r.targetDate}T${String(h + 7).padStart(2, '0')}:00:00`,
      temperatureCelsius: 5,
      apparentTemperatureCelsius: 2,
      windSpeed: 6,
      windDirection: 270,
      precipitationProbabilityPercent: 40,
    })));
    const unrated = rows.map((r) => (hide(r.locationName) ? { ...r, rating: null, summary: null } : r));
    return route.fulfill({ json: [...unrated, ...hourly] });
  });
  await page.route('**/api/briefing/evaluate/scores**', async (route) => {
    const served = await (await route.fetch()).json();
    return route.fulfill({ json: served.filter((r) => !hide(r.locationName)) });
  });
}

test('a warned wildlife hide on a short phone shows the warning on one line and a comfort line', async ({ page }) => {
  test.setTimeout(90_000);
  await serveWarning(page);
  await serveHide(page);
  await page.setViewportSize(CLOSED);
  await loginAndWaitForForecast(page, 'pro');
  await openPlaceFromFind(page, 'Coniston Old Man');
  await expect(card(page).getByTestId('map-callout-hide-note')).toBeAttached();
  for (const size of [CLOSED, SMALLEST]) {
    await page.setViewportSize(size);
    await expect.poll(async () => {
      const middle = await card(page).locator('.wf-psheet-first').boundingBox();
      const line = await card(page).getByTestId('map-callout-comfort-line').first().boundingBox();
      return line.y + line.height - (middle.y + middle.height);
    }, { message: `${size.width}x${size.height}` }).toBeLessThanOrEqual(0.5);
  }
});

test('with the card capped under a warning, the place rests in the gap; the header ⌄ takes a 44px press', async ({ page }) => {
  test.setTimeout(90_000);
  await serveWarning(page);
  await page.setViewportSize(CLOSED);
  await loginAndWaitForForecast(page, 'pro');
  await openMapView(page, 0, { plain: true });
  await visibleChips(page).first().click();
  await expect(card(page).getByTestId('map-callout-warnings')).toHaveCount(1);
  const strip = page.getByTestId('wf-map-chrome-tl').getByTestId('warning-footer');
  await expect.poll(async () => {
    const ring = await page.locator('.wf-selmk').boundingBox();
    const above = await strip.boundingBox();
    const sheet = await card(page).boundingBox();
    const middle = ring.y + ring.height / 2;
    return middle > above.y + above.height && middle < sheet.y ? 'clear' : `ring ${middle}, ${above.y + above.height} to ${sheet.y}`;
  }).toBe('clear');
  const pull = await page.getByTestId('wf-win-pull').boundingBox();
  const [x, y] = [pull.x + pull.width / 2, pull.y + pull.height / 2];
  const hits = await page.evaluate((points) => points.map(([px, py]) => document.elementFromPoint(px, py)
    ?.closest('[data-testid="wf-win-pull"]') != null), [[x - 21.5, y], [x + 21.5, y], [x, y - 21.5], [x, y + 21.5]]);
  expect(hits).toEqual([true, true, true, true]);
});

test('folding a scrolled plan keeps the card being read, and never drops focus', async ({ browser, baseURL }) => {
  test.setTimeout(90_000);
  // A touch phone: the pointer is coarse.
  const context = await browser.newContext({
    baseURL, viewport: CLOSED, hasTouch: true, isMobile: true,
  });
  await context.clock.install({ time: pinnedNow() });
  await context.route('https://challenges.cloudflare.com/turnstile/v0/api.js', (route) => route.fulfill({
    status: 200, contentType: 'application/javascript', body: TURNSTILE_STUB,
  }));
  const page = await context.newPage();
  const served = await servePlans(page);
  await loginAndWaitForForecast(page, 'pro');
  await openMapView(page, 2, { plain: true });
  await findOnMap(page, PLACE);
  await page.getByTestId('map-callout-plan').click();
  await page.getByTestId('map-screen-close').click();
  served.plans[0].locationIds.push(...Array.from({ length: 20 }, (_, i) => 9001 + i));
  await historySettled(page, 0); // the closed map's entry is stepped off before the load, or the step cancels it
  await page.goto('/'); // the app reads the plans again
  await page.getByTestId('trip-plan-strip').click();
  const dialog = page.getByTestId('trip-plan-page');
  const cards = dialog.getByTestId('trip-plan-card');
  await expect(cards).toHaveCount(21);
  await page.setViewportSize(SIDEWAYS);

  for (const control of ['trip-plan-remove', 'trip-plan-directions', 'trip-plan-map']) {
    await expect.poll(async () => (await dialog.getByTestId(control).first().boundingBox()).height, { message: control })
      .toBeGreaterThanOrEqual(44);
  }

  // Far enough down to be off screen from the top in either shape, with enough after it to reach the top of the pane.
  const seen = cards.nth(12);
  // Two frames, so the page has heard the scroll before the window changes.
  const scrollTo = () => seen.evaluate((node) => new Promise((done) => {
    node.scrollIntoView({ block: 'start' });
    window.requestAnimationFrame(() => window.requestAnimationFrame(done));
  }));
  for (const size of [UPRIGHT, SIDEWAYS]) {
    await scrollTo();
    await page.setViewportSize(size);
    await expect(seen, `${size.width}x${size.height}`).toBeInViewport();
  }

  const left = dialog.getByRole('group', { name: 'Your plan' });
  await left.focus();
  await expect(left).toBeFocused();
  await page.setViewportSize(UPRIGHT);
  await expect(dialog.getByTestId('trip-plan-close')).toBeFocused();
  await context.close();
});
