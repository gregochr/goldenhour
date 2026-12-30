import {
  test, expect, loginAndWaitForForecast, openMapView, visibleChips, chipStars, settledChipStars, fetchForecast, starsOf,
  activeWindowId, verdictText, readChipName,
} from './fixture.js';
import { verdictWord } from '../../../utils/verdictWord.js';

/**
 * The Map tab on the seeded fixture: Leaflet draws, the basemap is requested, every visible chip carries the
 * rating the server served and says its word, and a chip opens a callout that agrees with it. Ratings are read from the served
 * `/api/forecast` (the oracle), never re-derived; chips are the visible ones by role, polled, never read once.
 */
test.describe('Map tab', () => {
  test.beforeEach(async ({ page }) => {
    await loginAndWaitForForecast(page);
    await openMapView(page);
  });

  test('Leaflet draws and the basemap tiles are requested', async ({ page, tiles }) => {
    const container = page.locator('.leaflet-container').first();
    await expect(container).toBeVisible();
    const box = await container.boundingBox();
    expect(box.width).toBeGreaterThan(200);
    expect(box.height).toBeGreaterThan(200);
    await expect(page.locator('.leaflet-tile-pane')).toHaveCount(1);
    await expect.poll(() => tiles.count, { message: 'basemap tile requests (stubbed)' }).toBeGreaterThan(0);
  });

  test('every visible chip carries the served rating and says its word', async ({ page }) => {
    const active = await activeWindowId(page);
    const oracle = starsOf(await fetchForecast(page), active);
    expect(oracle.size, `served stars for ${active}`).toBeGreaterThan(0);

    await expect.poll(async () => {
      const chips = await chipStars(page);
      return chips.filter((chip) => oracle.get(chip.name) !== chip.star || chip.said !== verdictWord(chip.star))
        .map((chip) => `${chip.name} ${chip.star} ${chip.said}`);
    }, { message: 'visible chips whose rating or word differs from /api/forecast' }).toEqual([]);
    expect((await chipStars(page)).length).toBeGreaterThan(0);
  });

  test('a chip opens its callout with the served rating\'s word; the close button and Escape both close it', async ({ page }) => {
    const active = await activeWindowId(page);
    const oracle = starsOf(await fetchForecast(page), active);
    const callout = page.getByTestId('map-callout');
    await expect(callout).toHaveCount(0);

    // First chip: open, check, close with the button.
    const first = visibleChips(page).first();
    const { name: firstName } = readChipName(await first.getAttribute('aria-label'));
    await first.click();
    await expect(callout).toBeVisible();
    await expect(callout).toContainText(firstName);
    await expect(page.getByTestId('map-callout-score')).toHaveText(verdictText(oracle.get(firstName)));
    await page.getByTestId('map-callout-close').click();
    await expect(callout).toHaveCount(0);

    // A different chip: open, then Escape. The first callout is closed before the second chip is pressed.
    const chips = await settledChipStars(page);
    const other = chips.find((chip) => chip.name !== firstName);
    expect(other, 'a second, different visible chip').toBeDefined();
    await page.getByRole('button', { name: new RegExp(`^${other.name}, `) }).click();
    await expect(callout).toBeVisible();
    await expect(page.getByTestId('map-callout-score')).toHaveText(verdictText(oracle.get(other.name)));
    await page.keyboard.press('Escape');
    await expect(callout).toHaveCount(0);
  });

  test('a chip pressed by keyboard still has focus once its callout is closed', async ({ page }) => {
    // The second chip in the DOM: selecting it moves it to the front, and closing moves it back.
    const chips = await settledChipStars(page);
    const chip = page.getByRole('button', { name: new RegExp(`^${chips[1].name}, `) });
    await chip.focus();
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('map-callout')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('map-callout')).toHaveCount(0);
    // The labels re-place a frame or two after the close, and the move happens then: read focus only after it.
    await settledChipStars(page);
    await expect(chip).toBeFocused();
  });
});
