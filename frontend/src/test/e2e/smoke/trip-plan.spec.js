import {
  test, expect, loginAndWaitForForecast, openMapView, fetchForecast,
} from './fixture.js';
import { pinnedNow } from './pinned-clock.js';

/**
 * A plan (plan-a-shoot-plan.md §4): the card's "＋ Plan", the strip in the map view and on This week, the page, Back and
 * ✕, at the two phone widths and on a desktop. The server's half is answered by this spec, with the bodies of the plan's
 * §3 kept in memory (only bodies the server can send: nothing is compared until the baseline has passed); the places and
 * their window are the seeded app's own. Then the plan opening by itself, the ✓ marks and "How was it?".
 */

const PLACE = 'Coniston Old Man';
const SECOND = 'Bamburgh Beach';
const NAMES = [PLACE, SECOND];

/** The plan server, held in memory: PUT and DELETE change it, and the update answers for whatever it holds. */
async function servePlans(page, { plans = [], opened = false } = {}) {
  const calls = [];
  const names = new Map();
  await page.route('**/api/user/plans**', async (route) => {
    const request = route.request();
    const parts = new URL(request.url()).pathname.split('/').slice(4);
    calls.push(`${request.method()} ${parts.join('/')}`);
    const [date, type, leaf, id] = parts;
    if (leaf === 'places') {
      let plan = plans.find((p) => p.date === date && p.type === type);
      if (!plan) {
        plan = {
          date, type, locationIds: [], openedAt: null, outcomeDoneAt: null,
        };
        plans.push(plan);
      }
      plan.locationIds = plan.locationIds.filter((each) => each !== Number(id));
      if (request.method() === 'PUT') {
        plan.locationIds.push(Number(id));
        // The specs add in NAMES' order, so an id's name is the one at its first arrival.
        if (!names.has(Number(id))) names.set(Number(id), NAMES[names.size]);
      }
      if (plan.locationIds.length === 0) plans.splice(plans.indexOf(plan), 1);
      return route.fulfill({ json: { plans } });
    }
    if (leaf === 'update') {
      const plan = plans.find((p) => p.date === date && p.type === type);
      const now = await page.evaluate(() => new Date().toISOString());
      const places = (plan?.locationIds ?? []).map((each) => [each, names.get(each) ?? PLACE]);
      return route.fulfill({ json: update(date, type, places, now, opened) });
    }
    if (leaf === 'opened' || leaf === 'outcome-done') {
      const plan = plans.find((p) => p.date === date && p.type === type);
      if (plan) plan[leaf === 'opened' ? 'openedAt' : 'outcomeDoneAt'] = new Date().toISOString();
    }
    return route.fulfill({ json: { plans } });
  });
  return { plans, calls };
}

/** The first place is the best, at 4★; the others stand at 3★. */
function update(date, type, places, now, opened) {
  const best = places.slice(0, 1).map(([locationId]) => locationId);
  return {
    date,
    type,
    baselineAt: now,
    baselinePassed: opened,
    latestForecastAt: now,
    places: places.map(([locationId, name], i) => {
      const stars = i === 0 ? 4 : 3;
      return {
        locationId,
        name,
        state: 'RATED',
        stars,
        tooChangeable: false,
        before: opened ? { state: 'RATED', stars } : null,
        reason: null,
        latestAt: now,
        fresh: opened,
        history: { points: [] },
      };
    }),
    best,
    bestBefore: opened ? best : [],
  };
}

const BIG_TEXT = {
  '--fs-kicker': '20px', '--fs-meta': '22px', '--fs-row': '25px', '--fs-ctl': '26px', '--fs-read': '28px', '--fs-title': '32px',
};

/** Through the CSSOM: the served CSP is `style-src 'self'`, which blocks an injected style element. */
const enlargeText = (page) => page.evaluate((tokens) => {
  Object.entries(tokens).forEach(([name, size]) => document.documentElement.style.setProperty(name, size, 'important'));
}, BIG_TEXT);

async function findPlace(page, name) {
  await page.getByTestId('map-screen-find').click();
  await page.getByTestId('plan-search-input').fill(name);
  await page.getByRole('option', { name: new RegExp(name) }).first().click();
  await expect(page.getByTestId('map-callout')).toContainText(name);
}

async function openPlace(page) {
  await loginAndWaitForForecast(page, 'pro');
  await openMapView(page, 2, { plain: true });
  await findPlace(page, PLACE);
}

/** The directions button's two lines are inside their box: nothing is cut. */
const labelCut = (page, testId) => page.getByTestId(testId).evaluate((button) => [...button.querySelectorAll('span')]
  .some((span) => window.getComputedStyle(span).overflow === 'hidden'
    && (span.scrollWidth > span.clientWidth + 1 || span.scrollHeight > span.clientHeight + 1)));

const sideways = (page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

for (const [W, H] of [[390, 844], [320, 568], [1280, 800]]) {
  test.describe(`A plan at ${W}x${H}`, () => {
    test.use({ viewport: { width: W, height: H } });

    test('is added from the card, shown by the strip and opened on its page', async ({ page }) => {
      test.setTimeout(60_000);
      const served = await servePlans(page);
      await openPlace(page);
      const add = page.getByTestId('map-callout-plan');
      await expect(add).toHaveAccessibleName(new RegExp(`^Plan ${PLACE} for `));
      await add.scrollIntoViewIfNeeded();
      expect((await add.boundingBox()).height).toBeGreaterThanOrEqual(48);
      expect(await labelCut(page, 'map-callout-go')).toBe(false);
      await add.click();
      await expect(add).toHaveAccessibleName(new RegExp(`^Planned: ${PLACE} for `));
      await expect.poll(() => served.calls.some((c) => c.startsWith('PUT '))).toBe(true);
      await expect(page.getByTestId('map-callout-planned')).toHaveCount(1);

      await expect(page.getByTestId('map-trip-plan-strip')).toContainText('plan · 1 place');
      await findPlace(page, SECOND);
      await add.click();
      await expect(add).toHaveAccessibleName(new RegExp(`^Planned: ${SECOND} for `));
      await expect(page.getByTestId('map-trip-plan-strip')).toContainText('plan · 2 places');
      await page.getByTestId('map-screen-close').click();
      const strip = page.getByTestId('trip-plan-strip');
      await expect(strip).toContainText('Opens by itself from about');
      expect((await strip.boundingBox()).height).toBeGreaterThanOrEqual(48);
      expect(await sideways(page)).toBe(0);

      await strip.click();
      const dialog = page.getByRole('dialog', { name: / plan$/ });
      await expect(dialog.getByTestId('trip-plan-headline')).toContainText(PLACE);
      await expect(dialog.getByTestId('trip-plan-card')).toHaveCount(2);
      // Before it opens no place is the one to drive to: plain directions on both.
      await expect(dialog.getByTestId('trip-plan-go')).toHaveCount(0);
      await expect(dialog.getByTestId('trip-plan-directions')).toHaveCount(2);
      expect(await sideways(page)).toBe(0);

      await enlargeText(page);
      expect(await dialog.locator('.wf-plan-body').evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0);

      for (const link of await dialog.locator('.wf-plan-go > a').all()) {
        expect(await link.evaluate((el) => el.scrollHeight - el.clientHeight)).toBeLessThanOrEqual(1);
      }

      await page.goBack();
      await expect(dialog).toHaveCount(0);
      await expect(strip).toBeFocused();

      await strip.click();
      await page.getByRole('button', { name: 'Close the plan' }).click();
      await expect(dialog).toHaveCount(0);

      await strip.click();
      await dialog.getByRole('button', { name: 'See on the map' }).click();
      await expect(dialog).toHaveCount(0);
      // Every place is on the map: no card left over them.
      await expect(page.getByTestId('map-callout')).toHaveCount(0);
      await expect(page.getByTestId('map-trip-plan-strip')).toBeVisible();
      // Both planned labels carry the ✓. On a 320x568 map the placer can find no room for either under the warning
      // panel, so only the taller screens are asked to show one.
      await expect(page.getByTestId('planned-mark')).toHaveCount(2);
      if (H > 600) await expect(page.getByTestId('planned-mark').filter({ visible: true }).first()).toBeVisible();

      // And the same from the map view's own strip, with a card open again.
      await findPlace(page, SECOND);
      await page.getByTestId('map-screen-find').focus();
      if (H > 600) {
        await page.getByTestId('map-trip-plan-strip').click();
        await dialog.getByRole('button', { name: 'See on the map' }).click();
        await expect(page.getByTestId('map-callout')).toHaveCount(0);
      }
      await page.getByTestId('map-screen-close').click();

      await strip.click();
      await page.getByRole('button', { name: `Remove ${PLACE}` }).click();
      await page.getByRole('button', { name: `Remove ${SECOND}` }).click();
      await expect(dialog).toHaveCount(0);
      await expect(strip).toHaveCount(0);
    });
  });
}

/** Signs in a Pro reader with a plan for PLACE at tomorrow's sunrise, and returns that sunrise's instant. */
async function planTomorrowsSunrise(page) {
  const date = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/London' })
    .format(new Date(pinnedNow().getTime() + 24 * 3_600_000));
  await loginAndWaitForForecast(page, 'pro');
  const rows = await fetchForecast(page);
  const row = rows.find((r) => r.locationName === PLACE && r.targetDate === date && r.targetType === 'SUNRISE');
  const locations = await (await page.request.get('/api/locations', {
    headers: { Authorization: `Bearer ${await page.evaluate(() => localStorage.getItem('goldenhour_token'))}` },
  })).json();
  const { id } = locations.find((l) => l.name === PLACE);
  const served = await servePlans(page, {
    opened: true,
    plans: [{
      date, type: 'SUNRISE', locationIds: [id], openedAt: null, outcomeDoneAt: null,
    }],
  });
  const sunrise = Date.parse(`${row.solarEventTime.replace('Z', '')}Z`);
  const openedPosts = () => served.calls.filter((c) => c.endsWith('/opened')).length;
  return { served, sunrise, openedPosts };
}

for (const [W, H] of [[390, 844], [320, 568], [1280, 800]]) {
  test.describe(`A plan near its event at ${W}x${H}`, () => {
    test.use({ viewport: { width: W, height: H } });

    test('opens by itself once, then asks how it was', async ({ page }) => {
      test.setTimeout(60_000);
      const { served, sunrise, openedPosts } = await planTomorrowsSunrise(page);
      await page.clock.setSystemTime(new Date(sunrise - 80 * 60_000));
      await page.goto('/');
      const dialog = page.getByRole('dialog', { name: / plan$/ });
      await expect(dialog.getByTestId('trip-plan-go')).toBeVisible();
      await expect.poll(openedPosts).toBe(1);
      expect(await sideways(page)).toBe(0);
      await page.getByRole('button', { name: 'Close the plan' }).click();
      await expect(dialog).toHaveCount(0);

      await page.reload();
      await expect(page.getByTestId('trip-plan-strip')).toBeVisible();
      await expect(dialog).toHaveCount(0);
      expect(openedPosts()).toBe(1);

      await page.clock.setSystemTime(new Date(sunrise + 40 * 60_000));
      await page.reload();
      const strip = page.getByTestId('trip-plan-strip');
      await expect(strip).toContainText('How was this morning\'s sunrise?');
      await expect(strip).not.toContainText(PLACE);
      expect(await sideways(page)).toBe(0);
      const notNow = page.getByTestId('trip-plan-not-now');
      expect((await notNow.boundingBox()).height).toBeGreaterThanOrEqual(24);
      await notNow.click();
      await expect(strip).toHaveCount(0);
      await expect.poll(() => served.calls.filter((c) => c.endsWith('/outcome-done')).length).toBe(1);
    });
  });
}

test.describe('A plan that has opened', () => {
  test.use({ viewport: { width: 320, height: 568 } });

  test('has one amber button, whose words are not cut at 200% text', async ({ page }) => {
    test.setTimeout(60_000);
    const { sunrise } = await planTomorrowsSunrise(page);
    await page.clock.setSystemTime(new Date(sunrise - 80 * 60_000));
    await page.goto('/');
    const dialog = page.getByRole('dialog', { name: / plan$/ });
    await expect(dialog.getByTestId('trip-plan-go')).toBeVisible();
    await enlargeText(page);
    await dialog.getByTestId('trip-plan-go').scrollIntoViewIfNeeded();
    expect(await labelCut(page, 'trip-plan-go')).toBe(false);
    // The dialog's own body: at this size the feed on the page behind already scrolls sideways, plan or no plan.
    expect(await dialog.locator('.wf-plan-body').evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0);
  });
});

test.describe('A plan for a Lite reader', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test('sends no request and draws no button or strip', async ({ page }) => {
    test.setTimeout(60_000);
    const served = await servePlans(page);
    await loginAndWaitForForecast(page, 'lite');
    await openMapView(page, 2, { plain: true });
    await page.getByTestId('map-screen-find').click();
    await page.getByTestId('plan-search-input').fill(PLACE);
    await page.getByRole('option', { name: new RegExp(PLACE) }).first().click();
    await expect(page.getByTestId('map-callout-go')).toBeVisible();
    await expect(page.getByTestId('map-callout-plan')).toHaveCount(0);
    await expect(page.getByTestId('map-trip-plan-strip')).toHaveCount(0);
    expect(served.calls).toEqual([]);
  });
});
