import { test, expect, loginAndWaitForForecast } from './fixture.js';
import { pinnedUkToday } from './pinned-clock.js';

/**
 * This week leads with the answer: a day's sunrise and sunset cards, then "Also tomorrow" (its Yellow warning first, then at
 * most three topics) and the night sky apart. An Amber warning stays above its day's cards. The seeded briefing carries no
 * hot topic, so they are injected into it, in the served shape (`family`, `familyLabel`, `night`, `glance.inFamily` as
 * `TopicFamilies` and the glance decorator write them); the warnings are the seeded ones (Yellow tomorrow, Amber the day
 * after). The Best pick's place is renamed, so it differs from its card's own best place
 * (the pick is the forecast's, the card's is the reader's): the week line must follow the card. Only a browser can say
 * the first card is on screen clear of the Ask bar and nothing scrolls sideways.
 */
const daysAhead = (n) => new Date(Date.parse(`${pinnedUkToday()}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const tomorrow = () => daysAhead(1);

const top = async (locator) => (await locator.boundingBox()).y;
const lane = (scope, level) => scope.locator(`[data-testid="wf-warning-lane"][data-level="${level}"]`);

const topic = (type, label, date, extra = {}) => ({
  type, label, detail: '', date, priority: 1, filterAction: type, regions: [], description: '', night: false, ...extra,
});

function topics(date) {
  const snow = (type, inFamily) => topic(type, type, date, {
    family: 'SNOW', familyLabel: 'Snow', eventType: 'SUNRISE',
    glance: { weather: true, value: 'on the tops', inFamily },
  });
  return [
    snow('SNOW_FRESH', 'lying, fresh ~5 cm'),
    snow('SNOW_TOPS', 'tops: Helvellyn'),
    topic('MIST', 'Mist', date, {
      family: 'MIST', familyLabel: 'Mist', eventType: 'SUNRISE', glance: { weather: true, value: 'valley mist', inFamily: 'valley mist' },
    }),
    topic('DUST', 'Dust', date, { eventType: 'SUNSET', glance: { weather: true, value: 'Saharan dust' } }),
    topic('INVERSION', 'Inversion', date, { eventType: 'SUNRISE', glance: { weather: true, value: 'cloud below the tops' } }),
    topic('EQUINOX', 'Equinox', date, { glance: { weather: false, value: 'sun due east' } }),
    topic('AURORA', 'Aurora', date, { night: true, eventType: 'NIGHT', glance: { weather: false, value: 'Kp 6' } }),
  ];
}

async function serveTopics(page) {
  await page.route('**/api/briefing', async (route) => {
    const headers = { ...route.request().headers() };
    delete headers['if-none-match'];
    const response = await route.fetch({ headers });
    const body = await response.json();
    body.days.forEach((day) => day.eventSummaries.forEach((es) => {
      if (es.window?.pick?.kind === 'BEST') es.window.pick.locationName = PICK_PLACE;
    }));
    return route.fulfill({ response, json: { ...body, hotTopics: topics(tomorrow()) } });
  });
}

const PICK_PLACE = 'Pick Elsewhere Bay';

/** The week line and the best card name the same place, with no rating, never the pick's own place. */
async function expectOneBestPlace(page) {
  const card = page.getByTestId('wf-heat-card').filter({ has: page.getByRole('button', { name: /^Best this week/ }) });
  const printed = (await card.getByTestId('wf-heat-best').innerText()).replaceAll('\u00a0', ' ');
  const [, place] = /(?:Best|Standout): (.+)/.exec(printed.trim());
  const line = page.getByTestId('this-week-best');
  await expect(line).toContainText(place);
  await expect(line).not.toContainText('★');
  expect(printed, 'no rating beside the place').not.toContain('★');
  await expect(line).not.toContainText(PICK_PLACE);
}

const sideways = (page) => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);

for (const scheme of ['dark', 'light']) {
  test.describe(`phone, ${scheme}`, () => {
    test.use({ viewport: { width: 390, height: 844 }, colorScheme: scheme });

    test('a day reads cards, then its label, Yellow warning and topics, capped, with the night apart', async ({ page }) => {
      await serveTopics(page);
      await loginAndWaitForForecast(page, 'pro');
      // The first card's map and verdict word are on screen without scrolling, clear of the Ask bar at the foot.
      const ask = await page.getByTestId('ask-bar').boundingBox();
      const card = page.getByTestId('wf-heat-card').first();
      for (const part of ['wf-heat-well', 'wf-heat-verdict']) {
        const box = await card.getByTestId(part).boundingBox();
        expect(box.y + box.height, `${part} is above the Ask bar`).toBeLessThanOrEqual(ask.y);
      }
      await expectOneBestPlace(page);

      const day = page.getByTestId('wf-glance-lanes-day').filter({ hasText: 'Also tomorrow' });
      // Tomorrow reads its cards, then the label, the Yellow warning and the topics; nothing sits above the cards.
      const body = page.locator(`.wf-day-body[data-date="${tomorrow()}"]`);
      await expect(body.getByTestId('wf-warning-lanes-day')).toHaveCount(0);
      const cards = body.getByTestId('wf-heat-card');
      await expect(cards).toHaveCount(2);
      const lastCard = await cards.last().boundingBox();
      const labelAt = await top(day.getByTestId('wf-lane-label').first());
      expect(labelAt, 'the label is under the cards').toBeGreaterThan(lastCard.y + lastCard.height - 1);
      const yellowAt = await top(lane(day, 'YELLOW'));
      expect(yellowAt, 'the warning is under the label').toBeGreaterThan(labelAt);
      expect(await top(day.getByTestId('wf-glance-lane').first()), 'topics follow the warning').toBeGreaterThan(yellowAt);
      const suns = await body.getByTestId('wf-heat-sun').evaluateAll((els) => els
        .map((el) => (el.classList.contains('am') ? 'sunrise' : 'sunset')));
      expect(suns).toEqual(['sunrise', 'sunset']);
      // Amber stays above its day's cards.
      const later = page.locator(`.wf-day-body[data-date="${daysAhead(2)}"]`);
      const amber = lane(later.getByTestId('wf-warning-lanes-day'), 'AMBER');
      expect(await top(amber), 'Amber is above its cards').toBeLessThan(await top(later.getByTestId('wf-heat-card').first()));
      await expect(lane(later.getByTestId('wf-glance-lanes-day'), 'AMBER')).toHaveCount(0);
      await expect(day.getByTestId('wf-lane-label')).toHaveText(['Also tomorrow', 'Tomorrow night']);
      await expect(day.getByTestId('wf-glance-lane')).toHaveCount(4); // three day lanes and the aurora
      await expect(day.getByTestId('wf-glance-lane').first()).toContainText('Snow');
      await expect(day.getByTestId('wf-glance-lane').first()).toContainText('lying, fresh ~5 cm · tops: Helvellyn');
      const more = day.getByTestId('wf-lane-more');
      await expect(more).toHaveText(/^\+2 more/);
      expect((await more.boundingBox()).height).toBeGreaterThanOrEqual(43.5);
      await more.click();
      await expect(more).toBeFocused();
      await expect(day.getByTestId('wf-glance-lane')).toHaveCount(6);
      await expect(more).toHaveText(/^Show fewer/);
      await more.click();
      await expect(day.getByTestId('wf-glance-lane')).toHaveCount(4);
      expect(await sideways(page)).toBeLessThanOrEqual(0);
    });
  });

  test.describe(`desktop, ${scheme}`, () => {
    test.use({ viewport: { width: 1280, height: 800 }, colorScheme: scheme });

    test('the lanes follow the card rows, in their own day column', async ({ page }) => {
      await serveTopics(page);
      await loginAndWaitForForecast(page, 'pro');
      const lanes = page.getByTestId('wf-glance-lanes');
      await expect(lanes.getByTestId('wf-glance-lane')).toHaveCount(3);
      const lastCard = await page.getByTestId('wf-heat-card').last().boundingBox();
      expect((await lanes.boundingBox()).y).toBeGreaterThan(lastCard.y + lastCard.height - 1);
      const firstCard = await page.getByTestId('wf-heat-card').first().boundingBox();
      expect(await top(lane(page, 'AMBER')), 'Amber is above the cards').toBeLessThan(firstCard.y);
      expect(await top(lane(lanes, 'YELLOW')), 'Yellow is under the cards').toBeGreaterThan(lastCard.y + lastCard.height - 1);
      await expectOneBestPlace(page);
      await expect(page.getByTestId('wf-night-lanes').getByTestId('wf-glance-lane')).toHaveCount(1);
      await page.getByTestId('wf-lane-more').click();
      await expect(lanes.getByTestId('wf-glance-lane')).toHaveCount(5);
      await page.getByTestId('wf-lane-more').click();
      await expect(lanes.getByTestId('wf-glance-lane')).toHaveCount(3);
      expect(await sideways(page)).toBeLessThanOrEqual(0);
    });
  });
}

/** Tomorrow's night as `GET /api/nights` serves it, scored for both layers. */
async function serveNights(page, date) {
  const block = (name, rating) => ({
    scored: true, verdict: 'WORTH_IT', best: { locationId: 1, name, rating }, byTier: {}, order: [1],
  });
  await page.route('**/api/nights*', (route) => route.fulfill({
    json: {
      currentNightEndsAt: null,
      nights: [{
        date, nightStart: `${date}T18:00:00`, nightEnd: `${date}T23:00:00`,
        nightEvent: { kind: 'AURORA', label: 'Aurora', topicId: `AURORA:${date}` },
        darkSky: block('Blackhall Rocks', 4),
        aurora: { ...block('Copt Hill', 3), verdict: 'MAYBE', cloudAssumed: false },
      }],
    },
  }));
}

test.describe('the night cards', () => {
  test.use({ viewport: { width: 1280, height: 800 } });

  test('the aurora card names the best place and opens the map on that night', async ({ page }) => {
    await serveTopics(page);
    await serveNights(page, tomorrow());
    await loginAndWaitForForecast(page, 'pro');
    const card = page.getByTestId('wf-night-lanes').getByTestId('wf-glance-lane');
    await expect(card).toContainText('Best: Copt Hill, Maybe');
    const best = await card.getByTestId('wf-lane-note').boundingBox();
    const name = await card.locator('.wf-lane-name').boundingBox();
    expect(best.y, 'the best place is on its own line').toBeGreaterThan(name.y + name.height - 1);
    await card.click();
    await expect(page).toHaveURL(new RegExp(`#map/${tomorrow()}/aurora`));
  });
});

test.describe('phone at 320 with 200% text', () => {
  test.use({ viewport: { width: 320, height: 700 } });

  test('the lanes, the buttons and the warning line do not scroll sideways', async ({ page }) => {
    await serveTopics(page);
    await loginAndWaitForForecast(page, 'pro');
    await expect(page.getByTestId('wf-lane-more').first()).toBeAttached();
    await page.evaluate(() => {
      const sizes = [...document.querySelectorAll('*')].filter((el) => el.style)
        .map((el) => [el, Number.parseFloat(window.getComputedStyle(el).fontSize)]);
      sizes.forEach(([el, px]) => el.style.setProperty('font-size', `${px * 2}px`, 'important'));
    });
    await expect.poll(() => sideways(page)).toBeLessThanOrEqual(0);
  });
});
