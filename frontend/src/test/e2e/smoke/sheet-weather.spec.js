import {
  test, expect, loginAndWaitForForecast, openMapView, visibleChips,
} from './fixture.js';

/**
 * The map card and the location sheet print the same temperature and wind for one place and window
 * (ux-findings-plan.md F7). The panel reads the briefing slot; the sheet used to read the forecast row, which keeps its
 * nightly fetch's weather, so the two could print different figures. The responses are shaped here so that they DO
 * differ: every slot gets its own temperature and wind, and every forecast row gets another pair.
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

test('the map card and the location sheet print the same temperature and wind', async ({ page }) => {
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

  // The sheet for the same place and window, over the map by the region panel.
  const name = await page.getByTestId('map-callout-head').locator('b').first().textContent();
  await page.getByTestId('wf-win-pill').click();
  await page.getByTestId('wf-win-more').click();
  await page.getByTestId('wf-win-panel-row').first().click();
  await page.getByTestId('wf-reg-panel-row').filter({ hasText: name }).first().click();
  const sheet = page.getByTestId('location-sheet');
  await expect(sheet).toBeVisible();
  const open = sheet.locator('[data-testid="location-sheet-row"]', {
    has: page.locator('[data-testid="location-sheet-row-toggle"][aria-expanded="true"]'),
  });
  await expect(open).toHaveCount(1);
  const comfort = open.getByTestId('location-sheet-comfort');
  await expect(comfort).toContainText(temperature);
  await expect(comfort).toContainText(wind);
  await expect(comfort).toContainText('20% rain chance');
  await expect(comfort).not.toContainText('80% rain chance');
  // The row's run time would date figures it did not produce, so no footer is printed over the slot's.
  await expect(open.getByTestId('location-sheet-generated')).toHaveCount(0);
});
