import { test, expect, loginAndWaitForForecast, openMapView } from './fixture.js';

/**
 * Fell F5j T3 (docs/engineering/map-topics-back-plan.md): the hot-topic chips are back on the map, and several can be on
 * at once. The seeded fixture serves no hot topics, so the briefing is intercepted and two place-marking topics are added
 * to every sunrise and sunset (as the guide-shots script does with its `topicBriefing()`): MIST and SNOW_FRESH, sharing
 * one place. At 390 (the phone's column) and 1280 (the toolbar row): both chips switch on and stay pressed, and the page
 * never scrolls sideways. At 390 the column's computed `flex-direction` is `column` and it sits at the right edge, which
 * jsdom cannot show (it does not evaluate the media query or the layout).
 */
const REGIONS = ['Northumberland Coast', 'Lake District', 'Yorkshire Dales'];
const MIST_PLACES = ['Blencathra', 'Haweswater', 'Cheviot Edge'];
const SNOW_PLACES = ['Blencathra', 'Coniston Old Man', 'Ingleborough'];

/** A served place-marking topic on one window. */
function topic(type, label, date, eventType, locationNames) {
  return {
    type, label, date, eventType, regions: REGIONS, locationNames, priority: 3, filterAction: null,
    description: label, glance: { value: null, badge: null, weather: false },
  };
}

/** Adds MIST and SNOW_FRESH to every sunrise and sunset the briefing serves. */
async function injectTopics(page) {
  await page.route(/\/api\/briefing(\?.*)?$/, async (route) => {
    const res = await route.fetch();
    const json = await res.json();
    const topics = [];
    for (const day of json.days) {
      for (const eventType of ['SUNRISE', 'SUNSET']) {
        topics.push(topic('MIST', 'Mist', day.date, eventType, MIST_PLACES));
        topics.push(topic('SNOW_FRESH', 'Fresh snow', day.date, eventType, SNOW_PLACES));
      }
    }
    await route.fulfill({ response: res, json: { ...json, hotTopics: topics } });
  });
}

/** Switches both topics on and checks they both stay on, and the page does not widen. */
async function pressBoth(page, W) {
  const mist = page.getByTestId('wf-topic-chip-MIST');
  const snow = page.getByTestId('wf-topic-chip-SNOW_FRESH');
  await expect(mist).toBeVisible();
  await mist.click();
  await snow.click();
  await expect(mist).toHaveAttribute('aria-pressed', 'true');
  await expect(snow).toHaveAttribute('aria-pressed', 'true');
  expect(await page.evaluate(() => document.documentElement.scrollWidth), 'no horizontal scroll').toBeLessThanOrEqual(W);
  expect(await page.evaluate(() => window.innerWidth), 'the layout viewport did not widen').toBe(W);
}

test.describe('Map topics at 1280', () => {
  test.use({ viewport: { width: 1280, height: 800 } });

  test('the chips sit in the toolbar row, both stay pressed, and the pull-down holds none', async ({ page }) => {
    test.setTimeout(60_000);
    await injectTopics(page);
    await loginAndWaitForForecast(page);
    await openMapView(page, 2, { plain: true });
    const toolbar = page.getByTestId('wf-map-toolbar');
    await expect(toolbar.getByTestId('wf-topics')).toBeVisible();
    await expect(page.getByTestId('wf-topics-column')).toHaveCount(0);
    await pressBoth(page, 1280);
    await page.getByTestId('wf-win-pill').click();
    await expect(page.getByTestId('wf-pulldown').getByTestId('wf-topic-chip-MIST')).toHaveCount(0);
  });
});

test.describe('Map topics at 390', () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 3 });

  test('the chips are a column at the right edge, both stay pressed', async ({ page }) => {
    test.setTimeout(60_000);
    await injectTopics(page);
    await loginAndWaitForForecast(page);
    await openMapView(page, 2, { plain: true });
    const column = page.getByTestId('wf-topics-column');
    await expect(column).toBeVisible();
    expect(await column.evaluate((el) => getComputedStyle(el).flexDirection)).toBe('column');
    const box = await column.boundingBox();
    expect(box.x + box.width, 'the column sits at the right edge').toBeGreaterThan(390 - 12);
    expect(box.x + box.width).toBeLessThanOrEqual(390 + 0.5);
    await pressBoth(page, 390);
    const chip = await page.getByTestId('wf-topic-chip-MIST').boundingBox();
    expect(chip.width, 'a 36px round button').toBeCloseTo(36, 0);
    await expect(page.getByTestId('wf-map-pane')).toHaveAttribute('data-topic-column', 'true');
  });
});
