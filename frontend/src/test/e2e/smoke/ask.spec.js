import { test, expect, loginAndWaitForForecast } from './fixture.js';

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

test.describe('Ask PhotoCast’s sheet over the map view (tablet)', () => {
  test.use({ viewport: { width: 800, height: 900 } });

  /** Signs in and serves a typed answer of two picks to whatever is asked next. The picks are returned. */
  async function serveAnswer(page) {
    await loginAndWaitForForecast(page);
    const picks = await picksFromTheBriefing(page);
    // The stub engine cannot answer a typed question on this fixture, so the answer is served here.
    await page.route('**/api/ask', (route) => route.fulfill({
      json: {
        answerable: true, kind: 'own', summary: 'Two good places.', picks, events: [], missing: null, try: [],
        allowanceLeft: 2, allowanceLimit: 3, charged: true, generatedAt: '2026-01-01T06:00:00', runLabel: '06:00',
      },
    }));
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

  /** A typed answer on the map view, planned, then “Show in This week”. The first pick is returned. */
  async function showInThisWeek(page) {
    const picks = await serveAnswer(page);
    await page.getByTestId('wf-heat-card').filter({ visible: true }).first().click();
    await expect(page.locator('[data-testid="map-labels"][data-placed="true"]')).toBeAttached();
    await askBestSpot(page);
    await page.getByTestId('ask-plan-this-1').click();
    await page.getByTestId('ask-plan-open').click();
    await expect(page.getByTestId('location-sheet')).toBeVisible();
    return picks[0];
  }

  test('“Show in This week” opens the sheet on the screen', async ({ page }) => {
    await showInThisWeek(page);

    await expect(page.getByTestId('map-screen')).toBeHidden();
    await expect(page.getByTestId('plan-error')).toHaveCount(0);
  });

  test('the sheet’s map button then opens the map on the place', async ({ page }) => {
    const pick = await showInThisWeek(page);

    await page.getByTestId('location-sheet-map').first().click();

    await expect(page.getByTestId('map-callout-head')).toContainText(pick.locationName);
  });

  test('after “Show in This week”, the next card opens the map on its own window, not the pick’s', async ({ page }) => {
    await showInThisWeek(page);
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('location-sheet')).toHaveCount(0);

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
