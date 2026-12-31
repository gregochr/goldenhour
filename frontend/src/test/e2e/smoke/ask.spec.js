import {
  test, expect, loginAndWaitForForecast, readWindowRows, chipsAtRest,
} from './fixture.js';
import { pinnedUkToday } from './pinned-clock.js';
import { openPlaceFromFind } from './sheet-helpers.js';

test.describe('Ask PhotoCast (stub engine)', () => {
  test('the box opens and shows its allowance', async ({ page }) => {
    await loginAndWaitForForecast(page);
    await expect(page.getByTestId('ask-field')).toBeVisible();
    await page.getByTestId('ask-field').click();
    await expect(page.getByTestId('ask-dock')).toBeVisible();
    await expect(page.getByTestId('ask-input')).toBeVisible();
    // Only the box and its allowance are asserted, on the seeded fixture as before. Nothing runs
    // AskReadyPrecompute here, so no Ready answers exist; and a typed question would go to the stub engine,
    // which has nothing it can answer from, so none is sent (a 503 TYPED_UNAVAILABLE would be a console error).
    await expect(page.getByTestId('ask-allowance')).toBeVisible();
  });
});

/** A typed answer served for whatever is asked next: the stub engine cannot answer one on this fixture. */
const typedAnswer = (picks) => ({
  answerable: true, kind: 'own', summary: 'Two good places.', picks, events: [], missing: null, try: [],
  allowanceLeft: 2, allowanceLimit: 3, charged: true, generatedAt: '2026-01-01T06:00:00', runLabel: '06:00',
});

/** Every button of the group: at least 44px tall, inside a `width`px screen, and nothing widens the page. */
async function expectButtonsFit(page, group, width) {
  for (const button of await group.getByRole('button').all()) {
    const box = await button.boundingBox();
    expect(box.height, 'the target is at least 44px tall').toBeGreaterThanOrEqual(44);
    expect(box.x, 'inside the left edge').toBeGreaterThanOrEqual(0);
    expect(box.x + box.width, 'inside the right edge').toBeLessThanOrEqual(width + 0.5);
  }
  expect(await group.evaluate((el) => el.scrollWidth - el.clientWidth), 'nothing overflows the group').toBe(0);
  expect(await page.evaluate(() => window.innerWidth), 'the layout viewport did not widen').toBe(width);
  expect(await page.evaluate(() => document.documentElement.scrollWidth), 'no horizontal scroll')
    .toBeLessThanOrEqual(width);
}

/** Two rated places of one served sunset, as the picks of a typed answer. */
async function picksFromTheBriefing(page) {
  const token = await page.evaluate(() => localStorage.getItem('goldenhour_token'));
  const briefing = await (await page.request.get('/api/briefing', { headers: { Authorization: `Bearer ${token}` } })).json();
  const day = briefing.days[2];
  const sunset = day.eventSummaries.find((summary) => summary.targetType === 'SUNSET');
  return sunset.regions
    .flatMap((region) => region.slots.map((slot) => ({ ...slot, regionName: region.regionName })))
    .slice(0, 2)
    .map((slot, index) => ({
      rank: index + 1,
      locationId: slot.locationId,
      locationName: slot.locationName,
      regionName: slot.regionName,
      date: day.date,
      targetType: 'SUNSET',
      windowId: `${day.date}_sunset`,
      why: 'Clear to the west.',
    }));
}

test.describe('Ask PhotoCast’s follow-ups, one after another, on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });

  test('the newest question is brought to the top, with its follow-ups in view', async ({ page }) => {
    await page.route(/\/api\/user\/settings$/, async (route) => {
      const response = await route.fetch();
      await route.fulfill({ response, json: { ...(await response.json()), homePlaceName: 'Newcastle' } });
    });
    await loginAndWaitForForecast(page);
    const picks = await picksFromTheBriefing(page);
    let answers = 0;
    // The first answer has two picks; a follow-up's answer has none, as a real "Why" answer does, so it is short.
    await page.route('**/api/ask', (route) => {
      answers += 1;
      return route.fulfill({ json: typedAnswer(answers === 1 ? picks : []) });
    });

    await page.getByTestId('ask-bar').click();
    await page.getByTestId('ask-input').fill('Best spot?');
    await page.getByTestId('ask-send').click();
    await page.getByTestId('ask-question-button-why').click();
    await page.getByTestId('ask-question-button-compare').click();

    await expect.poll(() => answers).toBe(3);
    const question = page.getByTestId('ask-question');
    await expect(question).toContainText('Which is better');
    await expect(question).toBeInViewport({ ratio: 1 });
    await expect(page.getByTestId('ask-question-buttons').getByRole('button').first()).toBeInViewport({ ratio: 1 });
  });
});

test.describe('Ask PhotoCast’s sheet over the map view (tablet)', () => {
  test.use({ viewport: { width: 800, height: 900 } });

  /** Signs in and serves a typed answer to whatever is asked next: two picks, or what `adapt` makes of them. */
  async function serveAnswer(page, adapt = (two) => two) {
    await loginAndWaitForForecast(page);
    const picks = adapt(await picksFromTheBriefing(page));
    // The stub engine cannot answer a typed question on this fixture, so the answer is served here.
    await page.route('**/api/ask', (route) => route.fulfill({ json: typedAnswer(picks) }));
    return picks;
  }

  /** Types the question into Ask's sheet, from whichever view is showing. */
  async function askBestSpot(page) {
    await page.getByTestId('ask-field').click();
    await page.getByTestId('ask-input').fill('Best spot?');
    await page.getByTestId('ask-send').click();
  }

  /** The window a heat card opens, as its button names it. */
  async function cardWindow(card) {
    return /Open (.+?) on the map/.exec(await card.getByTestId('wf-heat-card-button').textContent())[1];
  }

  /** A typed answer on the map view, planned, then “Show on map”. The first pick is returned. */
  async function showOnMap(page) {
    const picks = await serveAnswer(page);
    await page.getByTestId('wf-heat-card').filter({ visible: true }).first().click();
    await expect(page.locator('[data-testid="map-labels"][data-placed="true"]')).toBeAttached();
    await askBestSpot(page);
    await page.getByTestId('ask-plan-this-1').click();
    await page.getByTestId('ask-plan-open').click();
    return picks[0];
  }

  test('“Show on map” keeps the map open on the pick’s place, with its card', async ({ page }) => {
    const pick = await showOnMap(page);

    await expect(page.getByTestId('map-screen')).toBeVisible();
    await expect(page.getByTestId('map-callout')).toContainText(pick.locationName);
    await expect(page.getByTestId('plan-error')).toHaveCount(0);
  });

  test('after “Show on map”, the next card opens the map on its own window, not the pick’s', async ({ page }) => {
    await showOnMap(page);
    await page.getByTestId('map-screen-close').click();
    await expect(page.getByTestId('map-screen')).toBeHidden();

    const card = page.getByTestId('wf-heat-card').filter({ visible: true }).first();
    const window = await cardWindow(card);
    await card.click();

    await expect(page.getByTestId('map-screen')).toBeVisible();
    await expect(page.getByTestId('map-screen-title')).toHaveText(new RegExp(`^${window}`, 'i'));
  });

  test('after “Plan this” on This week, a card opens the map on its own window, not the pick’s', async ({ page }) => {
    const [pick] = await serveAnswer(page);
    await askBestSpot(page);
    await page.getByTestId('ask-plan-this-1').click();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog', { name: 'Ask PhotoCast' })).toHaveCount(0);

    const card = page.getByTestId('wf-heat-card').filter({ visible: true }).first();
    // The premise: the card is another day's window than the pick's.
    await expect(card).not.toHaveAttribute('data-date', pick.date);
    const window = await cardWindow(card);
    await card.click();

    await expect(page.getByTestId('map-screen-title')).toHaveText(new RegExp(`^${window}`, 'i'));
  });

  /**
   * A night pick chosen by its card while the served nights are held back, so it has no row to apply to yet.
   * `land()` delivers them and waits until the map has drawn them (the Night segment names the night's event).
   */
  async function showWaitingNightPick(page) {
    let release;
    const held = new Promise((resolve) => { release = resolve; });
    let night;
    let other;
    await page.route(/\/api\/nights(\?.*)?$/, async (route) => {
      await held;
      const today = pinnedUkToday();
      const dates = [...new Set([today, night.date])].sort();
      const best = { locationId: night.locationId, name: night.locationName, rating: 5 };
      await route.fulfill({
        json: {
          currentNightEndsAt: null,
          nights: dates.map((date) => ({
            date,
            nightStart: `${date}T18:00:00`,
            nightEnd: `${date}T23:59:00`,
            nightEvent: { kind: 'METEOR', label: 'Meteors', topicId: null },
            darkSky: {
              scored: true, verdict: 'WORTH_IT', best, byTier: {}, order: [night.locationId],
            },
            aurora: null,
          })),
        },
      });
    });
    // The pick's card is drawn from the night's conditions, so they are served straight away.
    await page.route(/\/api\/astro\/conditions\?/, (route) => route.fulfill({
      json: [{
        locationId: night.locationId, locationName: night.locationName, bortleClass: 3, stars: 5, summary: 'Clear.',
        cloudExplanation: 'Clear.', visibilityExplanation: 'Good.', moonExplanation: 'No moon.',
        forecastDate: night.date, moonPhase: 'NEW_MOON', moonIlluminationPct: 1,
        nightStart: `${night.date}T18:00:00`, nightEnd: `${night.date}T23:59:00`,
      }],
    }));
    await serveAnswer(page, ([first, second]) => {
      night = { ...first, targetType: 'ASTRO', windowId: `${first.date}_astro` };
      other = second.locationName;
      return [night];
    });
    await askBestSpot(page);
    await page.getByTestId('ask-show-on-map-1').click();
    const rowId = `night:${night.date}`;
    return {
      other,
      rowId,
      land: async () => {
        release();
        // The served nights are on the page, so the pick could have been applied by now.
        await expect(page.getByTestId('sun-night-switch')).toContainText('Meteors');
      },
    };
  }

  test('a place picked in Find beats a night pick still waiting for its rows', async ({ page }) => {
    const { other: place, land } = await showWaitingNightPick(page);
    await page.getByTestId('map-screen-find').click();
    await page.getByTestId('plan-search-input').fill(place);
    await page.locator('[data-testid="plan-search-row"][data-kind="location"]').filter({ hasText: place }).first().click();
    await expect(page.getByTestId('map-callout-head')).toContainText(place);
    const title = await page.getByTestId('map-screen-title').textContent();
    const active = (await readWindowRows(page)).find((row) => row.active).id;

    await land();

    expect((await readWindowRows(page)).find((row) => row.active).id).toBe(active);
    await expect(page.getByTestId('map-screen-title')).toHaveText(title);
    await expect(page.getByTestId('map-callout-head')).toContainText(place);
  });

  test('a place tapped while a night pick waits stays open, and the window follows the pick', async ({ page }) => {
    const { rowId, land } = await showWaitingNightPick(page);
    await expect(page.locator('[data-testid="map-labels"][data-placed="true"]')).toBeAttached();
    // An ordinary place's chip, never the pick's own numbered one.
    // "Show on map" is still flying the camera to the pick, and chips leave the frame as it goes: one chosen now can
    // be gone, or no longer the first, by the time of the tap. So choose only once no chip has moved for three frames.
    await chipsAtRest(page);
    const chips = page.locator('[data-testid="map-label-chip"]:not([data-ask="pick"])').filter({ visible: true });
    const place = await chips.first().locator('.wf-maplab-chip-n').textContent();
    const chip = chips.filter({ has: page.getByText(place, { exact: true }) });
    await chip.click();
    await expect(page.getByTestId('map-callout-head')).toContainText(place);
    const title = await page.getByTestId('map-screen-title').textContent();

    await land();

    await expect.poll(async () => (await readWindowRows(page)).find((row) => row.active).id).toBe(rowId);
    await expect(page.getByTestId('map-screen-title')).not.toHaveText(title);
    await expect(page.getByTestId('map-callout-head')).toContainText(place);
  });

  test('“Show on map” from This week opens on the pick’s window', async ({ page }) => {
    const [pick] = await serveAnswer(page);
    const pickCard = page.locator(`[data-testid="wf-heat-card"][data-date="${pick.date}"]`)
      .filter({ visible: true, hasText: /sunset/i });
    const window = await cardWindow(pickCard);
    await askBestSpot(page);

    await page.getByTestId('ask-show-on-map-1').click();

    await expect(page.getByTestId('map-screen-title')).toHaveText(new RegExp(`^${window}`, 'i'));
  });
});

for (const W of [320, 390]) {
  test.describe(`Ask PhotoCast’s question buttons on a phone at ${W}`, () => {
    test.use({ viewport: { width: W, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });

    test('the opening view\'s four fit the width with 44px targets; none is pressed', async ({ page }) => {
      // The home and the bookmarks are served here rather than written, so no shared state moves.
      await page.route(/\/api\/user\/settings$/, async (route) => {
        const response = await route.fetch();
        await route.fulfill({ response, json: { ...(await response.json()), homePlaceName: 'Newcastle' } });
      });
      await page.route(/\/api\/user\/settings\/favourites$/, (route) => route.fulfill({
        json: { places: [], areas: [], dates: [], locationIds: [1] },
      }));
      await loginAndWaitForForecast(page);
      await openPlaceFromFind(page, 'Bamburgh Beach');

      await page.getByTestId('wf-map-peek-btn-ask').click();

      const group = page.getByTestId('ask-question-buttons');
      await expect(group.getByRole('button')).toHaveText(
        [/Worth going out\?/, /Best near home\?/, /Best of my places\?/, /How is Bamburgh Beach\?/],
      );
      await expectButtonsFit(page, group, W);
    });

    test('the follow-ups under an answer fit the width with 44px targets; none is pressed', async ({ page }) => {
      await page.route(/\/api\/user\/settings$/, async (route) => {
        const response = await route.fetch();
        await route.fulfill({ response, json: { ...(await response.json()), homePlaceName: 'Newcastle' } });
      });
      await loginAndWaitForForecast(page);
      const picks = await picksFromTheBriefing(page);
      await page.route('**/api/ask', (route) => route.fulfill({ json: typedAnswer(picks) }));

      await page.getByTestId('ask-bar').click();
      await page.getByTestId('ask-input').fill('Best spot?');
      await page.getByTestId('ask-send').click();

      const group = page.getByTestId('ask-question-buttons');
      await expect(group.getByRole('button')).toHaveText([
        `Why ${picks[0].locationName}?`,
        `${picks[0].locationName} or ${picks[1].locationName}?`,
        /instead\?$/,
      ]);
      await expectButtonsFit(page, group, W);
    });
  });
}
