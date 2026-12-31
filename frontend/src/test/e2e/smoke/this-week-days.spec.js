import { test, expect, loginAndWaitForForecast } from './fixture.js';
import { pinnedUkToday } from './pinned-clock.js';

/**
 * This week leads with the answer: a day's sunrise and sunset cards, then "Also tomorrow" (its Yellow warning first, then at
 * most three topics) and the night sky apart. An Amber warning stays above its day's cards. The seeded briefing carries no
 * hot topic, so they are injected into it, in the served shape (`family`, `familyLabel`, `night`, `glance.inFamily` as
 * `TopicType` and the glance decorator write them); the warnings are the seeded ones (Yellow tomorrow, Amber the day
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

async function serveTopics(page, served = topics(tomorrow())) {
  await page.route('**/api/briefing', async (route) => {
    const headers = { ...route.request().headers() };
    delete headers['if-none-match'];
    const response = await route.fetch({ headers });
    const body = await response.json();
    body.days.forEach((day) => day.eventSummaries.forEach((es) => {
      if (es.window?.pick?.kind === 'BEST') es.window.pick.locationName = PICK_PLACE;
    }));
    return route.fulfill({ response, json: { ...body, hotTopics: served } });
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
      // The day list is `display: contents` (no box of its own), so positions are read from the grid and the lanes.
      const lanes = page.getByTestId('wf-glance-lanes');
      await expect(lanes.getByTestId('wf-glance-lane')).toHaveCount(3);
      const lastCard = await page.getByTestId('wf-heat-card').last().boundingBox();
      expect((await page.getByTestId('wf-lane-grid').boundingBox()).y).toBeGreaterThan(lastCard.y + lastCard.height - 1);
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

/** The owner's case: tomorrow full (warning, night, four day topics and more), the two days after with a Snow each, and
 * meteors on the last night. With {@code run}, a spring tide across those two days takes the two Snows' place. */
function ownersTopics(run) {
  const snowOn = (date) => topic('SNOW_FRESH', 'Snow', date, {
    family: 'SNOW', familyLabel: 'Snow', eventType: 'SUNRISE',
    glance: { weather: true, value: 'on the tops', inFamily: 'lying, fresh ~5 cm' },
  });
  const nightOf = (type, label, date, value) => topic(type, label, date, {
    night: true, eventType: 'NIGHT', glance: { weather: false, value },
  });
  const tide = (date, day) => topic('SPRING_TIDE', 'Spring tide', date, {
    tideRun: { runLabel: 'SPRING RUN', runStart: daysAhead(2), runEnd: daysAhead(3), dayNumber: day, dayCount: 2 },
    glance: { weather: false, value: '4.6 m' },
  });
  return [
    ...topics(tomorrow()),
    nightOf('NLC', 'Noctilucent cloud', tomorrow(), 'possible'),
    nightOf('METEOR', 'Meteors', tomorrow(), 'a few an hour'),
    ...(run ? [tide(daysAhead(2), 1), tide(daysAhead(3), 2)] : [snowOn(daysAhead(2)), snowOn(daysAhead(3))]),
    nightOf('METEOR', 'Meteors', daysAhead(3), 'up to 100 an hour'),
  ];
}

const weekday = (n) => new Intl.DateTimeFormat('en-GB', { weekday: 'long', timeZone: 'UTC' })
  .format(new Date(`${daysAhead(n)}T12:00:00Z`));

const bottom = async (locator) => {
  const box = await locator.boundingBox();
  return box.y + box.height;
};

/** The lanes whose spoken name says this day, and no run over two days. */
const dayLane = (page, type, n) => page.locator(`[data-testid="wf-glance-lane"][data-topic="${type}"]`)
  .filter({ hasText: weekday(n) });
const label = (page, text) => page.getByTestId('wf-lane-label').filter({ hasText: text });

for (const scheme of ['dark', 'light']) {
  for (const viewport of [{ width: 1280, height: 800 }, { width: 768, height: 1024 }]) {
    test.describe(`nights under their own day, ${viewport.width}, ${scheme}`, () => {
      test.use({ viewport, colorScheme: scheme });

      test('a night starts 7px under its own day, not under the longest one', async ({ page }) => {
        await serveTopics(page, ownersTopics(false));
        await loginAndWaitForForecast(page, 'pro');
        const meteorNight = label(page, `${weekday(3)} night`);
        const snow = dayLane(page, 'SNOW_FRESH', 3);
        await expect(snow).toHaveCount(1);
        const gap = async () => (await top(meteorNight)) - (await bottom(snow));
        expect(Math.abs((await gap()) - 7), 'the meteor night is one block gap under its Snow').toBeLessThanOrEqual(1.5);
        const tomorrowLanes = page.getByTestId('wf-glance-lanes').getByTestId('wf-glance-lane').filter({ hasText: weekday(1) });
        const lastOfTomorrow = await bottom(tomorrowLanes.last());
        expect(await top(meteorNight), 'it does not wait for tomorrow\'s lanes').toBeLessThan(lastOfTomorrow - 10);

        // A label is over its own lanes.
        const meteor = dayLane(page, 'METEOR', 3);
        expect(await top(meteor)).toBeGreaterThan(await bottom(meteorNight) - 1);

        // Opening tomorrow's "+N more" moves nothing under the later days (measured from the grid: the click scrolls).
        const grid = page.getByTestId('wf-lane-grid');
        const inGrid = async () => (await top(meteorNight)) - (await top(grid));
        const before = await inGrid();
        const more = page.locator(`[data-testid="wf-lane-more"][data-block="day"][data-date="${tomorrow()}"]`);
        await more.click();
        await expect(more).toHaveText(/^Show fewer/);
        expect(Math.abs((await inGrid()) - before)).toBeLessThanOrEqual(0.5);
        // Tomorrow's own night follows its button.
        const night = label(page, 'Tomorrow night');
        expect(Math.abs((await top(night)) - (await bottom(more)) - 7)).toBeLessThanOrEqual(1.5);

        // The night's own "+N more" opens in place.
        const nightMore = page.locator('[data-testid="wf-lane-more"][data-block="night"]');
        const atNight = page.getByRole('list', { name: 'At night' }).getByTestId('wf-glance-lane');
        await expect(atNight).toHaveCount(3);
        await nightMore.click();
        await expect(atNight).toHaveCount(4);
        await expect(nightMore).toBeFocused();

        // The grid is as tall as its tallest column, and Further ahead follows it.
        const gridBottom = await bottom(page.getByTestId('wf-lane-grid'));
        for (const el of await page.getByTestId('wf-lane-grid').locator('.wf-lane, .wf-wlane, .wf-lanemore-btn').all()) {
          expect(await bottom(el)).toBeLessThanOrEqual(gridBottom + 0.5);
        }
        expect(await top(page.getByTestId('further-ahead'))).toBeGreaterThanOrEqual(gridBottom - 0.5);
        expect(await sideways(page)).toBeLessThanOrEqual(0);
      });

      test('a run still spans its two days, and their nights sit under it', async ({ page }) => {
        await serveTopics(page, ownersTopics(true));
        await loginAndWaitForForecast(page, 'pro');
        const tide = page.locator('[data-testid="wf-glance-lane"][data-topic="SPRING_TIDE"]');
        const span = await tide.boundingBox();
        // Tomorrow's topic lanes are one column wide.
        const own = await dayLane(page, 'SNOW_FRESH', 1).boundingBox();
        expect(Math.abs(span.width - (own.width * 2 + 8)), 'the run spans both columns').toBeLessThanOrEqual(2);
        const meteorNight = label(page, `${weekday(3)} night`);
        expect(Math.abs((await top(meteorNight)) - (span.y + span.height) - 7)).toBeLessThanOrEqual(1.5);
        expect(await sideways(page)).toBeLessThanOrEqual(0);
      });
    });
  }
}

/** Two days on, four day topics, the fourth wrapping to several lines; the day after, four ("+1 more") and a night. */
function twoFullDays() {
  const day = (type, label, n, value) => topic(type, label, daysAhead(n), {
    eventType: 'SUNRISE', glance: { weather: true, value },
  });
  const four = (n, last) => [
    day('DUST', 'Dust', n, 'Saharan dust'), day('INVERSION', 'Inversion', n, 'cloud below'),
    day('EQUINOX', 'Equinox', n, 'due east'), day('BLUEBELL', 'Bluebell', n, last),
  ];
  return [
    ...four(2, 'a long wrapping detail about the woods being at their best this week, with still air under the trees, '
      + 'soft light early in the morning and the paths at their quietest before the middle of the day'),
    ...four(3, 'woods'),
    topic('METEOR', 'Meteors', daysAhead(3), { night: true, eventType: 'NIGHT', glance: { weather: false, value: 'a few' } }),
  ];
}

for (const viewport of [{ width: 1280, height: 800 }, { width: 768, height: 1024 }]) {
  test.describe(`opening one day, ${viewport.width}`, () => {
    test.use({ viewport });

    test('moves no other day\'s night, and its button is never covered', async ({ page }) => {
      await serveTopics(page, twoFullDays());
      await loginAndWaitForForecast(page, 'pro');
      const grid = page.getByTestId('wf-lane-grid');
      const night = label(page, `${weekday(3)} night`);
      const button = (n) => page.locator(`[data-testid="wf-lane-more"][data-block="day"][data-date="${daysAhead(n)}"]`);
      const inGrid = async () => (await top(night)) - (await top(grid));
      const under = async () => (await top(night)) - (await bottom(button(3)));
      await expect(button(3)).toHaveText(/^\+1 more/);
      const before = await inGrid();
      expect(Math.abs((await under()) - 7)).toBeLessThanOrEqual(1.5);
      await button(2).click();
      await expect(button(2)).toHaveText(/^Show fewer/);
      expect(Math.abs((await inGrid()) - before), 'the other night has not moved').toBeLessThanOrEqual(0.5);
      expect(Math.abs((await under()) - 7)).toBeLessThanOrEqual(1.5);

      // At 200% text the button keeps its height, stays clear of the night and is what a press at its centre reaches.
      await page.evaluate(() => {
        const sizes = [...document.querySelectorAll('*')].filter((el) => el.style)
          .map((el) => [el, Number.parseFloat(window.getComputedStyle(el).fontSize)]);
        sizes.forEach(([el, px]) => el.style.setProperty('font-size', `${px * 2}px`, 'important'));
      });
      for (const n of [2, 3]) {
        await button(n).evaluate((el) => el.scrollIntoView({ block: 'center' }));
        const [hit, spill] = await button(n).evaluate((el) => {
          const r = el.getBoundingClientRect();
          return [el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)),
            el.scrollHeight - el.clientHeight];
        });
        expect(hit, `day ${n}'s button is not covered`).toBe(true);
        expect(spill, `day ${n}'s button holds its label`).toBeLessThanOrEqual(0);
      }
      expect(await under()).toBeGreaterThanOrEqual(5.5);
    });
  });
}
