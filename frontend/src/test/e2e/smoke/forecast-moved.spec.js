import {
  test, expect, apiGet, loginAndWaitForForecast, openMapView,
} from './fixture.js';
import { pinnedNow } from './pinned-clock.js';

/**
 * How a forecast has moved, on the place card (forecast-moved-plan P2), at the two phone widths and on a desktop. The
 * history is answered by this spec (a one-star move and a gap), held until the card has drawn, so the verdict's height
 * can be measured before the answer arrives and after it: the block must not grow. Sideways scroll must stay at none,
 * and a Lite reader must send no request at all.
 */

const HOUR = 60 * 60 * 1000;

const PLACE = 'Coniston Old Man';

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
  await page.getByTestId('plan-search-input').fill(PLACE);
  await page.getByRole('option', { name: new RegExp(PLACE) }).first().click();
  await expect(page.getByTestId('map-callout')).toBeVisible();
  // A desktop opens the window's best place by itself, so wait until the card is on the place picked here.
  await expect(page.getByTestId('map-callout')).toHaveAttribute('aria-label', `${PLACE}, selected`);
}

/**
 * Reads of the picked place's history only. The place a desktop opens by itself asks for its own, and which place that
 * is changes with the date the fixture is seeded on.
 */
async function pickedReads(page, requests) {
  const served = await (await apiGet(page, '/api/locations')).json();
  const id = String(served.find((location) => location.name === PLACE).id);
  return () => requests.filter((url) => new URL(url).searchParams.get('locationId') === id).length;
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
      const reads = await pickedReads(page, held.requests);
      await expect.poll(reads).toBe(1);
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
      expect(reads()).toBe(1);
    });
  });
}

/** Takes the confidence words off every slot of the served briefing, so the sized line is the window's name alone. */
async function dropConfidence(page) {
  await page.route('**/api/briefing', async (route) => {
    const response = await route.fetch();
    if (response.status() !== 200) return route.fulfill({ response });
    const body = JSON.parse(await response.text(), (key, value) => (key === 'confidence' ? undefined : value));
    return route.fulfill({ response, json: body });
  });
}

/** A move made this afternoon, the longest words the line has: "4★ until this afternoon". */
async function serveAfternoonMove(page) {
  const at = new Date(pinnedNow());
  at.setUTCHours(14, 0, 0, 0);
  let release;
  const released = new Promise((resolve) => { release = resolve; });
  await page.route('**/api/forecast/history**', async (route) => {
    await released;
    const stars = Number.parseInt(await page.getByTestId('map-callout-score').textContent(), 10);
    const before = stars < 5 ? stars + 1 : stars - 1;
    const rated = (when, n) => ({ at: when, state: 'RATED', stars: n, tooChangeable: false });
    await route.fulfill({
      json: {
        points: [rated(ago(20), before), rated(at.toISOString(), stars)],
        move: { from: before, to: stars, at: at.toISOString(), acrossGap: false },
        reason: null,
      },
    });
  });
  return { release };
}

const BIG_TEXT = {
  '--fs-kicker': '20px', '--fs-meta': '22px', '--fs-row': '25px', '--fs-ctl': '26px', '--fs-read': '28px', '--fs-title': '32px',
};

/**
 * Doubles the text tokens. Through the CSSOM, never `addStyleTag`: the served CSP is `style-src 'self'`, which blocks
 * an injected style element.
 */
const enlargeText = (page) => page.evaluate((tokens) => {
  Object.entries(tokens).forEach(([name, size]) => document.documentElement.style.setProperty(name, size, 'important'));
}, BIG_TEXT);

/**
 * What the quiet line shows: the new words whole inside their box, or the window's name with the new words unseen.
 * Anything else is a cut.
 */
const quietLine = (page) => page.evaluate(() => {
  const box = document.querySelector('[data-testid="map-callout-moved-line"]');
  if (!box) return 'no answer yet';
  if (window.getComputedStyle(box).visibility === 'hidden') {
    const name = box.previousElementSibling;
    return window.getComputedStyle(name).visibility === 'visible' ? 'name' : 'nothing';
  }
  const room = box.getBoundingClientRect();
  const words = [...box.querySelector('.wf-place-kind').getClientRects()];
  const whole = words.every((r) => (r.top + r.bottom) / 2 <= room.bottom && r.right <= room.right + 0.5);
  return whole && box.textContent.includes('until this afternoon') ? 'words' : 'cut';
});

for (const W of [320, 390]) {
  for (const big of [false, true]) {
    for (const confident of [true, false]) {
      test.describe(`The first-view line at ${W}, ${big ? 200 : 100}% text, confidence ${confident}`, () => {
        test.use({ viewport: { width: W, height: 844 } });

        test('is never cut, and never makes the verdict taller', async ({ page }) => {
          test.setTimeout(60_000);
          if (!confident) await dropConfidence(page);
          const held = await serveAfternoonMove(page);
          await openPlace(page, 'pro');
          if (big) await enlargeText(page);
          await expect(page.getByTestId('map-callout-when')).toBeVisible();
          await expect(page.getByTestId('map-callout-when')).toHaveCSS('font-size', big ? '22px' : '11px');
          const before = await verdictHeight(page);
          held.release();
          await expect.poll(() => quietLine(page)).toMatch(big ? /^(words|name)$/ : /^words$/);
          await expect(page.getByTestId('map-callout-when')).toContainText(confident ? 'confidence' : 'until');
          expect(await verdictHeight(page)).toBe(before);
          expect(await sideways(page)).toEqual(expect.objectContaining({ card: 0 }));
        });
      });
    }
  }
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
