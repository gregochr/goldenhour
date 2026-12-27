import {
  test, expect, loginAndWaitForForecast, openMapView,
} from './fixture.js';
import { pinnedNow } from './pinned-clock.js';

/**
 * How a forecast has moved, on the place card (forecast-moved-plan P2), at the two phone widths and on a desktop. The
 * history is answered by this spec (a one-star move and a gap), held until the card has drawn, so the verdict's height
 * can be measured before the answer arrives and after it: the block must not grow. Sideways scroll must stay at none,
 * and a Lite reader must send no request at all.
 */

const HOUR = 60 * 60 * 1000;

const ago = (hours) => new Date(pinnedNow().getTime() - hours * HOUR).toISOString();

/** A one-star move three hours old, after a "not rated" gap, ending on the star the card prints. */
function history(stars) {
  const before = stars < 5 ? stars + 1 : stars - 1;
  const rated = (at, n) => ({ at, state: 'RATED', stars: n, tooChangeable: false });
  return {
    points: [
      rated(ago(50), before),
      { at: ago(30), state: 'NOT_RATED', stars: null, tooChangeable: true },
      rated(ago(20), before),
      rated(ago(3), stars),
    ],
    move: { from: before, to: stars, at: ago(3), acrossGap: false },
    reason: 'more low cloud expected on the horizon',
  };
}

/** Holds every history request until released, then answers it with a history ending on the card's own star. */
async function holdHistory(page) {
  let release;
  const released = new Promise((resolve) => { release = resolve; });
  const requests = [];
  await page.route('**/api/forecast/history**', async (route) => {
    requests.push(route.request().url());
    await released;
    const pill = await page.getByTestId('map-callout-score').textContent();
    await route.fulfill({ json: history(Number.parseInt(pill, 10)) });
  });
  return { requests, release };
}

async function openPlace(page, role) {
  await loginAndWaitForForecast(page, role);
  await openMapView(page, 0, { plain: true });
  await page.getByTestId('map-screen-find').click();
  await page.getByTestId('plan-search-input').fill('Coniston Old Man');
  await page.getByRole('option', { name: /Coniston Old Man/ }).first().click();
  await expect(page.getByTestId('map-callout')).toBeVisible();
}

const verdictHeight = async (page) => (await page.getByTestId('map-callout-verdict').boundingBox()).height;

const sideways = (page) => page.evaluate(() => {
  const scroller = document.querySelector('[data-testid="map-sheet-scroll"], [data-testid="map-callout-scroll"]');
  return {
    page: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    card: scroller.scrollWidth - scroller.clientWidth,
  };
});

for (const [W, H] of [[390, 844], [320, 568], [1280, 800]]) {
  test.describe(`How a forecast has moved at ${W}x${H}`, () => {
    test.use({ viewport: { width: W, height: H } });

    test('the line replaces the window name without the verdict growing, and the block fits', async ({ page }) => {
      test.setTimeout(60_000);
      const held = await holdHistory(page);
      await openPlace(page, 'pro');
      await expect(page.getByTestId('map-callout-when')).toBeVisible();
      await expect.poll(() => held.requests.length).toBe(1);
      const before = await verdictHeight(page);
      await expect(page.getByTestId('map-callout-moved-line')).toHaveCount(0);

      held.release();
      await expect(page.getByTestId('map-callout-moved-line')).toContainText(/\d★ until /);
      expect(await verdictHeight(page)).toBe(before);
      expect(await sideways(page)).toEqual({ page: 0, card: 0 });

      if (W < 640) await page.getByTestId('map-sheet-more').click();
      const block = page.getByTestId('map-callout-moved');
      await block.scrollIntoViewIfNeeded();
      await expect(page.getByRole('img', { name: /^Rating at each forecast: / })).toBeVisible();
      await expect(page.getByTestId('map-callout-moved-sentence')).toHaveText(/★ now, \d★ before\. A one-star change is common\./);
      await expect(page.getByTestId('moved-key')).toHaveText('○ not rated');
      expect(await sideways(page)).toEqual({ page: 0, card: 0 });
      expect(held.requests.length).toBe(1);
    });
  });
}

test.describe('How a forecast has moved, for a Lite reader', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test('sends no request and draws no block', async ({ page }) => {
    test.setTimeout(60_000);
    const held = await holdHistory(page);
    await openPlace(page, 'lite');
    await page.getByTestId('map-sheet-more').click();
    await expect(page.getByTestId('map-sheet-rest')).toBeVisible();
    await expect(page.getByTestId('map-callout-moved-slot')).toHaveCount(0);
    expect(held.requests).toEqual([]);
  });
});
