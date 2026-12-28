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
      // Where the lower half is under 340px (669x867 with the inset), the floor wins and the top sits above the fold.
      const top = Math.min(size.height / 2, size.height - Number.parseInt(inset, 10) - 74 - 340);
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

test('a shorter split keeps the first view at 340px', async ({ page }) => {
  test.setTimeout(90_000);
  await page.setViewportSize({ width: 673, height: 690 });
  await loginAndWaitForForecast(page, 'pro');
  await openMapView(page, 0, { plain: true });
  await visibleChips(page).first().click();
  for (const size of [{ width: 673, height: 690 }, { width: 605, height: 640 }]) {
    await page.setViewportSize(size);
    await expect.poll(async () => (await card(page).boundingBox()).height, { message: `${size.width}x${size.height}` })
      .toBeGreaterThanOrEqual(339);
  }
});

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
