import {
  test, expect, apiGet, loginAndWaitForForecast, openMapView, fetchForecast, starsOf,
} from './fixture.js';
import { pinnedNow } from './pinned-clock.js';

/**
 * How a forecast has moved, on the place card (forecast-moved-plan P2), at the two phone widths and on a desktop. The
 * history is answered by this spec (a change of word and a gap), held until the card has drawn, so the verdict's height
 * can be measured before the answer arrives and after it: the block must not grow. Sideways scroll must stay at none,
 * and a Lite reader must send no request at all.
 */

const HOUR = 60 * 60 * 1000;

const PLACE = 'Coniston Old Man';

const ago = (hours) => new Date(pinnedNow().getTime() - hours * HOUR).toISOString();

/**
 * For each rating the card may print: the star the history moves from, chosen so that the word changes (one star away
 * where a word line is that near, else two), what the first view's line says of it, and how the block's sentence opens.
 */
const CHANGE = {
  1: { before: 3, line: 'Maybe until', sentence: /^Down from Maybe to Poor / },
  2: { before: 3, line: 'slipped slightly since', sentence: /^Poor, slipped slightly since / },
  3: { before: 4, line: 'slipped slightly since', sentence: /^Maybe, slipped slightly since / },
  4: { before: 3, line: 'improved slightly since', sentence: /^Worth it, improved slightly since / },
  5: { before: 3, line: 'Maybe until', sentence: /^Up from Maybe to Worth it / },
};

const rated = (at, stars) => ({ at, state: 'RATED', stars, tooChangeable: false });

/** A change three hours old, after a "not rated" gap, ending on the star the card shows. */
function history(stars) {
  const { before } = CHANGE[stars];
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

/** The rating the card shows: the served one of the place, in the window the card is on. */
async function cardRating(page) {
  const windowId = await page.locator('[data-testid="map-callout-window"][aria-current="true"]')
    .getAttribute('data-ev-id');
  return starsOf(await fetchForecast(page), windowId).get(PLACE);
}

/** Holds every history request until released, then answers it with a history ending on the card's own star. */
async function holdHistory(page) {
  let release;
  const released = new Promise((resolve) => { release = resolve; });
  const requests = [];
  await page.route('**/api/forecast/history**', async (route) => {
    requests.push(route.request().url());
    await released;
    await route.fulfill({ json: history(await cardRating(page)) });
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

      const change = CHANGE[await cardRating(page)];
      held.release();
      await expect(page.getByTestId('map-callout-moved-line')).toContainText(change.line);
      expect(await verdictHeight(page)).toBe(before);
      expect(await sideways(page)).toEqual({ page: 0, card: 0 });

      if (W < 640) await page.getByTestId('map-sheet-more').click();
      const block = page.getByTestId('map-callout-moved');
      await block.scrollIntoViewIfNeeded();
      await expect(page.getByRole('img', { name: /^Rating at each forecast: / })).toBeVisible();
      await expect(page.getByTestId('map-callout-moved-sentence')).toHaveText(change.sentence);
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

/** A change made this afternoon, the longest words the line has: "improved slightly since this afternoon". */
async function serveAfternoonMove(page) {
  const at = new Date(pinnedNow());
  at.setUTCHours(14, 0, 0, 0);
  let release;
  const released = new Promise((resolve) => { release = resolve; });
  await page.route('**/api/forecast/history**', async (route) => {
    await released;
    const stars = await cardRating(page);
    const { before } = CHANGE[stars];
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
  return whole && box.textContent.includes('this afternoon') ? 'words' : 'cut';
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
          await expect(page.getByTestId('map-callout-when')).toContainText(confident ? 'confidence' : 'this afternoon');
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
