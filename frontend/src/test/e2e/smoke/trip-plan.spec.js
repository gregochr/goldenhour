import {
  test, expect, loginAndWaitForForecast, openMapView,
} from './fixture.js';

/**
 * A plan (plan-a-shoot-plan.md §4): the card's "＋ Plan", the strip in the map view and on This week, the page, Back and
 * ✕, at the two phone widths and on a desktop. The server's half is answered by this spec, with the bodies of the plan's
 * §3 kept in memory; the place, its window and its star are the seeded app's own.
 */

const PLACE = 'Coniston Old Man';

/** The plan server, held in memory: PUT and DELETE change it, and the update answers for whatever it holds. */
async function servePlans(page, { fail = false } = {}) {
  const plans = [];
  const calls = [];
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
      if (request.method() === 'PUT') plan.locationIds.push(Number(id));
      if (plan.locationIds.length === 0) plans.splice(plans.indexOf(plan), 1);
      return route.fulfill({ json: { plans } });
    }
    if (leaf === 'update') {
      if (fail) return route.fulfill({ status: 404, json: { error: 'none' } });
      const plan = plans.find((p) => p.date === date && p.type === type);
      const now = await page.evaluate(() => new Date().toISOString());
      return route.fulfill({ json: update(date, type, plan?.locationIds ?? [], now) });
    }
    return route.fulfill({ json: { plans } });
  });
  return { plans, calls };
}

function update(date, type, ids, now) {
  return {
    date,
    type,
    baselineAt: now,
    baselinePassed: false,
    latestForecastAt: now,
    places: ids.map((locationId) => ({
      locationId,
      name: PLACE,
      state: 'RATED',
      stars: 4,
      tooChangeable: false,
      before: { state: 'RATED', stars: 4 },
      reason: null,
      latestAt: now,
      fresh: false,
      history: { points: [] },
    })),
    best: ids.slice(0, 1),
    bestBefore: ids.slice(0, 1),
  };
}

const BIG_TEXT = {
  '--fs-kicker': '20px', '--fs-meta': '22px', '--fs-row': '25px', '--fs-ctl': '26px', '--fs-read': '28px', '--fs-title': '32px',
};

/** Through the CSSOM: the served CSP is `style-src 'self'`, which blocks an injected style element. */
const enlargeText = (page) => page.evaluate((tokens) => {
  Object.entries(tokens).forEach(([name, size]) => document.documentElement.style.setProperty(name, size, 'important'));
}, BIG_TEXT);

async function openPlace(page) {
  await loginAndWaitForForecast(page, 'pro');
  await openMapView(page, 2, { plain: true });
  await page.getByTestId('map-screen-find').click();
  await page.getByTestId('plan-search-input').fill(PLACE);
  await page.getByRole('option', { name: new RegExp(PLACE) }).first().click();
  await expect(page.getByTestId('map-callout')).toBeVisible();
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

      await expect(page.getByTestId('map-trip-plan-strip')).toContainText('plan · 1 place');
      await page.getByTestId('map-screen-close').click();
      const strip = page.getByTestId('trip-plan-strip');
      await expect(strip).toContainText('Update from about');
      expect((await strip.boundingBox()).height).toBeGreaterThanOrEqual(48);
      expect(await sideways(page)).toBe(0);

      await strip.click();
      const dialog = page.getByRole('dialog', { name: / plan$/ });
      await expect(dialog.getByTestId('trip-plan-headline')).toContainText(PLACE);
      await expect(dialog.getByTestId('trip-plan-card')).toHaveCount(1);
      await expect(dialog.getByTestId('trip-plan-go')).toBeVisible();
      expect(await sideways(page)).toBe(0);

      await enlargeText(page);
      await dialog.getByTestId('trip-plan-go').scrollIntoViewIfNeeded();
      expect(await labelCut(page, 'trip-plan-go')).toBe(false);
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
      await page.getByRole('button', { name: `Remove ${PLACE}` }).click();
      await expect(dialog).toHaveCount(0);
      await expect(strip).toHaveCount(0);
    });
  });
}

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
