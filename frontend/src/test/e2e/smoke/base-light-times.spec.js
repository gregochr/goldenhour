import { test, expect, loginAndWaitForForecast } from './fixture.js';
import { pinnedUkToday } from './pinned-clock.js';

/**
 * One window, one time (`docs/engineering/ux-findings-plan.md` F1): the This week card and the map header with no place
 * selected print the reader's base time, never the earliest of any place or the best place's own. The light answer is
 * fulfilled here with a minute no seeded place has, so the two cannot agree by coincidence.
 */

const SUNRISE = '03:41';
const SUNSET = '23:41';

/** The served light for T-2..T+4, every day the same invented pair. */
function lightBody() {
  const today = new Date(`${pinnedUkToday()}T12:00:00Z`);
  const days = [-2, -1, 0, 1, 2, 3, 4].map((offset) => {
    const date = new Date(today);
    date.setUTCDate(date.getUTCDate() + offset);
    return { date: date.toISOString().slice(0, 10), sunrise: SUNRISE, sunset: SUNSET };
  });
  return {
    label: 'Home', shortLabel: 'Home', civilDawn: '03:00', sunrise: SUNRISE, sunset: SUNSET, civilDusk: '23:59', days,
  };
}

/** A favourites body watching every served almanac date, fulfilled so that nothing is written to the shared fixture. */
async function watchEverything(page) {
  await page.route('**/api/user/settings/favourites', async (route) => {
    const headers = await route.request().allHeaders();
    const almanac = await page.request.get('/api/almanac', { headers: { authorization: headers.authorization } });
    const body = await almanac.json();
    const entries = body.events?.entries ?? [];
    const dates = entries.map((e) => ({ key: `${e.type}:${e.startDate}`, createdAt: '2026-01-01T00:00:00Z' }));
    return route.fulfill({ json: { places: [], areas: [], locationIds: [], dates } });
  });
}

test('a card, its watched lane and the unselected map header print the base time', async ({ page }) => {
  test.setTimeout(60_000);
  let release;
  const held = new Promise((resolve) => { release = resolve; });
  await page.route('**/api/user/settings/light**', async (route) => {
    await held;
    await route.fulfill({ json: lightBody() });
  });
  await watchEverything(page);
  await loginAndWaitForForecast(page);

  await expect.poll(() => page.getByTestId('wf-heat-card').count()).toBeGreaterThanOrEqual(6);
  const card = page.getByTestId('wf-heat-card').nth(2);
  const event = (await card.getByTestId('wf-heat-sun').innerText()).toLowerCase().includes('sunrise')
    ? 'SUNRISE' : 'SUNSET';
  const expected = event === 'SUNRISE' ? SUNRISE : SUNSET;

  // While the light is outstanding the card holds the time's space and prints nothing in it.
  await expect(card.getByTestId('wf-heat-time')).toHaveText(/^\s*$/);
  await expect(card.getByTestId('wf-heat-card-button')).not.toHaveAccessibleName(/\d\d:\d\d|undefined/);
  release();

  await expect(card.getByTestId('wf-heat-time')).toHaveText(expected);
  await expect(card.getByTestId('wf-heat-card-button')).toHaveAccessibleName(new RegExp(expected));
  const plans = page.getByTestId('wf-watched-plan').filter({ hasText: /\d\d:\d\d/ });
  await expect(plans.first()).toBeVisible();
  for (const text of await plans.allInnerTexts()) {
    expect(text).toMatch(new RegExp(`sunrise\\s+${SUNRISE}|sunset\\s+${SUNSET}`, 'i'));
  }

  await card.click();
  await expect(page.getByTestId('map-screen')).toBeVisible();
  // A card opens the map on its window with no place selected; a selected place would print its own time.
  await expect(page.getByTestId('map-callout')).toHaveCount(0);
  await expect(page.getByTestId('wf-win-pill')).toContainText(expected);
  await expect(page.getByTestId('wf-win-pill')).toHaveAccessibleName(new RegExp(expected));
});
