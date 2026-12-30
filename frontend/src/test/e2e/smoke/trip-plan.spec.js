import {
  test, expect, loginAndWaitForForecast, openMapView, fetchForecast, historySettled, apiGet,
} from './fixture.js';
import { pinnedNow } from './pinned-clock.js';
import { PLACE, SECOND, servePlans } from './plan-helpers.js';

/**
 * A plan (plan-a-shoot-plan.md §4): the card's "＋ Plan", the strip in the map view and on This week, the page, Back and
 * ✕, at the two phone widths and on a desktop. The server's half is answered by this spec, with the bodies of the plan's
 * §3 kept in memory (only bodies the server can send: nothing is compared until the baseline has passed); the places and
 * their window are the seeded app's own. Then the plan opening by itself, the ✓ marks and "How was it?".
 */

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

      await historySettled(page, 1);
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
      await historySettled(page, 0);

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
    // The dialog's own body; the page behind is `large-text-width.spec.js`'s.
    expect(await dialog.locator('.wf-plan-body').evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0);
  });
});

test.describe('A plan with a long history', () => {
  test.use({ viewport: { width: 320, height: 568 } });

  test('draws all twelve forecasts clear of the row labels at 200% text', async ({ page }) => {
    test.setTimeout(60_000);
    const date = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/London' })
      .format(new Date(pinnedNow().getTime() + 24 * 3_600_000));
    await loginAndWaitForForecast(page, 'pro');
    const locations = await (await apiGet(page, '/api/locations')).json();
    const { id } = locations.find((l) => l.name === PLACE);
    // Twelve is the server's most; most of them crowd into the last few hours.
    const points = [[48, 1], [44, 5], [30, 4], [9, 3], [8, 2], [7, 5], [6, 1], [5, 4], [4, 3], [3, 4], [2, 3], [1, 4]];
    await servePlans(page, {
      history: { [PLACE]: points },
      plans: [{
        date, type: 'SUNRISE', locationIds: [id], openedAt: null, outcomeDoneAt: null,
      }],
    });
    await page.reload();
    const strip = page.getByTestId('trip-plan-strip');
    await expect(strip).toBeVisible();
    // Before the page opens, so the graph measures the large text as it mounts.
    await enlargeText(page);
    await strip.click();
    const card = page.getByTestId('trip-plan-card');
    await expect(card.getByTestId('moved-point')).toHaveCount(12);

    const drawn = await card.locator('.wf-moved-graph svg').evaluate((svg) => ({
      labels: [...svg.querySelectorAll('.wf-moved-label')].filter((n) => n.textContent.endsWith('★'))
        .map((n) => n.getBoundingClientRect().right),
      points: [...svg.querySelectorAll('[data-testid="moved-point"]')].map((n) => n.getBoundingClientRect())
        .map((box) => ({ left: box.left, right: box.right, centre: box.left + box.width / 2 })),
      fontSize: Number.parseFloat(window.getComputedStyle(svg.querySelector('.wf-moved-label')).fontSize),
      edge: svg.closest('li').getBoundingClientRect().right,
    }));
    expect(drawn.fontSize, 'the graph\'s text grew').toBe(22);
    expect(drawn.labels).toHaveLength(5);
    expect(Math.min(...drawn.points.map((p) => p.left))).toBeGreaterThan(Math.max(...drawn.labels));
    expect(Math.max(...drawn.points.map((p) => p.right))).toBeLessThanOrEqual(drawn.edge);
    const centres = drawn.points.map((p) => p.centre);
    expect(centres).toEqual([...centres].sort((a, b) => a - b));
    expect(await sideways(page)).toBe(0);
    expect(await page.locator('.wf-plan-body').evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0);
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
