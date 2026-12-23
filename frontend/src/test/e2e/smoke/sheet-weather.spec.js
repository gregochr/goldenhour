import {
  test, expect, loginAndWaitForForecast, openMapView, visibleChips,
} from './fixture.js';

/**
 * The map card prints the weather of the briefing slot, never the forecast row's, which keeps its nightly fetch's weather
 * (ux-findings-plan.md F7; the four-day sheet that once disagreed with it is gone, one-place-card-plan.md §6). The
 * responses are shaped here so that they DO differ: every slot gets its own temperature and wind, and every forecast row
 * gets another pair.
 */

/** The served body of a GET with no conditional headers, changed by `edit`. */
async function shape(route, edit) {
  const headers = { ...route.request().headers() };
  delete headers['if-none-match'];
  delete headers['if-modified-since'];
  const res = await route.fetch({ headers });
  const json = await res.json();
  edit(json);
  await route.fulfill({ response: res, json });
}

const ROW_TEMPERATURE = 7.2;
const ROW_WIND = 4.12;

test('the map card prints the briefing slot’s temperature and wind, not the forecast row’s', async ({ page }) => {
  test.setTimeout(60_000);
  await page.route(/\/api\/briefing(\?.*)?$/, (route) => shape(route, (json) => {
    let window = 0;
    for (const day of json.days) {
      for (const summary of day.eventSummaries) {
        window += 1;
        const slots = [...(summary.regions ?? []).flatMap((r) => r.slots ?? []), ...(summary.unregioned ?? [])];
        for (const slot of slots) {
          // A value of its own per window, so a sheet row reading another window's slot fails.
          Object.assign(slot, {
            temperatureCelsius: 13 + window, windSpeedMs: 8 + window / 10,
            apparentTemperatureCelsius: 11 + window, windDirectionDegrees: 270,
            precipitationProbabilityPercent: 20,
          });
        }
      }
    }
  }));
  await page.route(/\/api\/forecast(\?.*)?$/, (route) => shape(route, (rows) => {
    for (const row of rows) {
      Object.assign(row, {
        temperatureCelsius: ROW_TEMPERATURE, windSpeed: ROW_WIND,
        apparentTemperatureCelsius: 4, windDirection: 90, precipitationProbabilityPercent: 80,
      });
    }
  }));

  await loginAndWaitForForecast(page, 'pro');
  await openMapView(page);
  await visibleChips(page).first().click();

  const facts = page.getByTestId('map-callout-weather');
  await expect(facts).toBeVisible();
  const [, temperature, wind] = /(-?\d+°C).*? (\d+(?:\.\d)? mph)/.exec(await facts.textContent());
  expect(temperature, 'the panel reads the slot').not.toBe(`${Math.round(ROW_TEMPERATURE)}°C`);

  expect(Number.parseInt(temperature, 10), 'a slot temperature (13 + window)').toBeGreaterThanOrEqual(14);
  expect(Number.parseFloat(wind), 'a slot wind (over 8 m/s)').toBeGreaterThan(17);
  await expect(facts).not.toContainText(`${Math.round(ROW_TEMPERATURE)}°C`);
});
