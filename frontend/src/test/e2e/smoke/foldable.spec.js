import {
  test, expect, loginAndWaitForForecast, openMapView, visibleChips, historySettled,
} from './fixture.js';
import { openPlaceFromFind } from './sheet-helpers.js';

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
