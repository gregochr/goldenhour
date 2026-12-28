import {
  test, expect, loginAndWaitForForecast, openMapView, visibleChips,
} from './fixture.js';

/**
 * A folding phone held open (docs/engineering/foldable-layout-plan.md §3, §4, §6): the place sheet's first view is the
 * lower half upright, the docked panel's edge is on the fold sideways, and closing, opening and rotating keeps the place,
 * the window and the view, with no reload and no new history entry. One sign-in per test, few tests: the suite is a
 * required check.
 */

const CLOSED = { width: 382, height: 580 };
const SIDEWAYS = { width: 951, height: 585 };
const UPRIGHT = { width: 669, height: 867 };

/** Waits for the history store to have nothing outstanding. */
async function settled(page) {
  await page.waitForFunction(() => document.documentElement.getAttribute('data-back-depth') !== 'busy');
}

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
  await settled(page);
  const before = await state(page);
  expect(before.focusOnPage).toBe(false);

  for (const size of [SIDEWAYS, UPRIGHT, CLOSED]) {
    await page.setViewportSize(size);
    await expect(card(page)).toHaveAttribute('data-variant', size === SIDEWAYS ? 'panel' : 'card');
    await settled(page);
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
      await expect.poll(async () => Math.abs((await card(page).boundingBox()).y - size.height / 2),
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
