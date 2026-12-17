import { test, expect, loginAndWaitForForecast } from './fixture.js';
import { pinnedUkToday } from './pinned-clock.js';

/**
 * Further ahead's month bar and desktop list + detail (Fell F5h, D12), on a mocked almanac so the months, families and
 * counts are the same on every date the suite runs (the seeded almanac follows the calendar).
 *
 * <p>At 390 px (and 768 px, which keeps the phone layout) the month bar pins under Further ahead's own bar and a tap
 * lands the month's rule below the whole pinned stack; at 1440 px the list and the detail sit side by side and a row
 * press changes the detail without moving focus.
 */

const FAMILIES = ['coastal', 'aurora', 'air', 'night-sky', 'sun-moon', 'dust', 'eclipse'];

/** `YYYY-MM-DD` plus `days`, in UTC arithmetic (the pinned date is a civil date, not an instant). */
function plusDays(date, days) {
  const at = new Date(`${date}T12:00:00Z`);
  at.setUTCDate(at.getUTCDate() + days);
  return at.toISOString().slice(0, 10);
}

/** Fourteen rows, two a fortnight, so 90 days cover four months and every family appears. */
function almanac(today, { step = 6, tall = false } = {}) {
  const entries = Array.from({ length: 14 }, (_, i) => {
    const start = plusDays(today, 6 + i * step);
    const family = FAMILIES[i % FAMILIES.length];
    return {
      id: `${family}:${start}:${start}`,
      type: family === 'coastal' ? 'spring-tide' : 'meteor',
      startDate: start,
      endDate: start,
      kind: 'ALMANAC',
      family,
      title: `Fixture ${family} ${i + 1}`,
      superlative: null,
      metric: i % 2 === 0 ? `${i + 1}.5 m` : null,
      prose: tall && i === 0 ? 'A long run of tides. '.repeat(40) : `Prose for ${family} ${i + 1}.`,
      facts: tall && i === 0
        ? Array.from({ length: 30 }, (_, f) => ({ segments: [{ text: 'fact', tone: 'base' }, { text: `line ${f + 1}`, tone: 'strong' }] }))
        : [{ segments: [{ text: 'fact', tone: 'base' }, { text: `one ${i + 1}`, tone: 'strong' }] }],
      threshold: null,
      action: { label: 'Show spots →', kind: 'plan', date: start },
    };
  });
  return {
    builtFor: today,
    entries,
    counts: { fixed: entries.length, forecast: 0, byFamily: {} },
    bands: { list: entries.length, announce: 0, interrupt: 0 },
    conditions: [],
  };
}

async function mockAlmanac(page, options) {
  const body = JSON.stringify(almanac(pinnedUkToday(), options));
  await page.route('**/api/almanac*', (route) => route.fulfill({ status: 200, contentType: 'application/json', body }));
}

async function openFurtherAhead(page, options) {
  await mockAlmanac(page, options);
  await loginAndWaitForForecast(page);
  await expect(page.getByTestId('further-ahead-jump')).toBeVisible();
  await page.getByTestId('further-ahead-jump').click();
  await expect(page.getByTestId('further-ahead-heading')).toBeFocused();
  await expect(page.getByTestId('coming-up-month-bar')).toBeVisible();
}

test.describe('Further ahead month bar at 320 px with five months', () => {
  test.use({ viewport: { width: 320, height: 700 } });

  test('keeps every chip reachable inside the viewport and the page does not scroll sideways', async ({ page }) => {
    await openFurtherAhead(page, { step: 11 });
    const chips = page.getByTestId('coming-up-month-chip');
    expect(await chips.count()).toBeGreaterThanOrEqual(5);
    const { scrollWidth, innerWidth } = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth, innerWidth: window.innerWidth,
    }));
    expect(scrollWidth).toBeLessThanOrEqual(innerWidth);
    const box = await page.getByTestId('coming-up-month-bar').boundingBox();
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(innerWidth);
    // The last chip scrolls into the bar and works.
    const last = chips.last();
    await last.scrollIntoViewIfNeeded();
    await last.click();
    await expect(last).toHaveAttribute('aria-current', 'true');
  });
});

for (const width of [390, 768]) {
  test.describe(`Further ahead month bar at ${width} px (phone layout)`, () => {
    test.use({ viewport: { width, height: 800 } });

    test.beforeEach(async ({ page }) => { await openFurtherAhead(page); });

    test('is 46 px, pins directly under the section bar while the list scrolls, and the page does not scroll sideways', async ({ page }) => {
      const bar = page.getByTestId('further-ahead-bar');
      const months = page.getByTestId('coming-up-month-bar');
      expect((await months.boundingBox()).height).toBeCloseTo(46, 0);
      await page.evaluate(() => window.scrollBy(0, 700));
      const barBox = await bar.boundingBox();
      const monthBox = await months.boundingBox();
      // A 6px backing strip (the pin's own padding) sits between the section bar and the 46px bar, so rows never show
      // through the gap above it.
      expect(Math.abs(monthBox.y - (barBox.y + barBox.height + 6))).toBeLessThanOrEqual(1.5);
      expect(barBox.y).toBeLessThanOrEqual(24);
      const { scrollWidth, innerWidth } = await page.evaluate(() => ({
        scrollWidth: document.documentElement.scrollWidth, innerWidth: window.innerWidth,
      }));
      expect(scrollWidth).toBeLessThanOrEqual(innerWidth);
    });

    test('a tap rests that month\'s rule below the whole pinned stack and marks the month current', async ({ page }) => {
      const chips = page.getByTestId('coming-up-month-chip');
      expect(await chips.count()).toBeGreaterThanOrEqual(3);
      const third = chips.nth(2);
      await third.click();
      await expect(third).toHaveAttribute('aria-current', 'true');
      const key = await third.getAttribute('data-month-key');
      const rule = page.locator(`[data-testid="coming-up-month"][data-month-key="${key}"]`);
      await expect(rule).toBeInViewport();
      const monthBox = await page.getByTestId('coming-up-month-bar').boundingBox();
      await expect.poll(async () => (await rule.boundingBox()).y).toBeGreaterThanOrEqual(monthBox.y + monthBox.height - 1);
      // Focus follows the tap onto that month's rule, so the next Tab enters the month.
      await expect(rule).toBeFocused();
    });

    test('has a real button per month, reachable by keyboard, and draws no detail panel', async ({ page }) => {
      const first = page.getByTestId('coming-up-month-chip').first();
      await first.focus();
      await expect(first).toBeFocused();
      await page.keyboard.press('Tab');
      await expect(page.getByTestId('coming-up-month-chip').nth(1)).toBeFocused();
      await expect(page.getByTestId('further-ahead-detail')).toHaveCount(0);
      await expect(page.getByTestId('further-ahead-body')).toHaveAttribute('data-layout', 'stack');
    });

    test('draws one tile per row and opens a row in place', async ({ page }) => {
      const rows = page.getByTestId('coming-up-row');
      await expect(page.getByTestId('coming-up-tile').first()).toBeVisible();
      expect(await page.getByTestId('coming-up-tile').count()).toBe(await rows.count());
      await rows.first().click();
      await expect(rows.first()).toHaveAttribute('aria-expanded', 'true');
    });
  });
}

test.describe('Further ahead list and detail at 1440 px', () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test.beforeEach(async ({ page }) => { await openFurtherAhead(page); });

  test('draws the list and the detail side by side, the list about 560 px wide, the month bar at the top of it', async ({ page }) => {
    const column = page.locator('.wf-cu-listcol');
    const detail = page.getByTestId('further-ahead-detail');
    await expect(detail).toBeVisible();
    const columnBox = await column.boundingBox();
    const detailBox = await detail.boundingBox();
    expect(columnBox.width).toBeGreaterThan(540);
    expect(columnBox.width).toBeLessThanOrEqual(562);
    expect(detailBox.x).toBeGreaterThanOrEqual(columnBox.x + columnBox.width);
    const monthBox = await page.getByTestId('coming-up-month-bar').boundingBox();
    expect(Math.abs(monthBox.x - columnBox.x)).toBeLessThanOrEqual(1);
    await expect(detail).toHaveAttribute('aria-labelledby', /.+/);
    await expect(page.getByRole('region', { name: /^Fixture/ })).toBeVisible();
  });

  test('selecting a row updates the detail and moves no focus', async ({ page }) => {
    const rows = page.getByTestId('coming-up-row');
    const third = rows.nth(2);
    const title = (await third.getByTestId('coming-up-title').textContent()).trim();
    await third.click();
    await expect(page.getByRole('region', { name: title })).toBeVisible();
    await expect(third).toHaveAttribute('aria-current', 'true');
    await expect(third).toBeFocused();
    // Keyboard: Tab to the next row and press Enter: the detail follows, focus stays on that row.
    // The first Tab stop after the selected row is "Go to details" (visually hidden until focused), then the next row.
    await page.keyboard.press('Tab');
    await expect(page.getByTestId('further-ahead-skip')).toBeFocused();
    await page.keyboard.press('Tab');
    const fourth = rows.nth(3);
    await expect(fourth).toBeFocused();
    const nextTitle = (await fourth.getByTestId('coming-up-title').textContent()).trim();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('region', { name: nextTitle })).toBeVisible();
    await expect(fourth).toBeFocused();
  });

  test('the month bar scrolls the list to a month and the detail stays in view', async ({ page }) => {
    await page.getByTestId('coming-up-month-chip').nth(2).click();
    await expect(page.getByTestId('further-ahead-detail')).toBeInViewport();
    await expect(page.getByTestId('coming-up-month-chip').nth(2)).toHaveAttribute('aria-current', 'true');
  });
});

test.describe('Further ahead detail at 1280 x 720 with a tall entry', () => {
  test.use({ viewport: { width: 1280, height: 720 } });

  test('caps the sticky detail to the viewport so its Watch toggle stays reachable mid-list', async ({ page }) => {
    await openFurtherAhead(page, { tall: true });
    const detail = page.getByTestId('further-ahead-detail');
    await expect(detail).toBeVisible();
    // Scroll the page so the list is at its middle.
    await page.getByTestId('coming-up-row').nth(7).evaluate((el) => el.scrollIntoView({ block: 'center' }));
    const box = await detail.boundingBox();
    expect(box.y + box.height, 'the detail ends inside the viewport').toBeLessThanOrEqual(720 + 1);
    const overflow = await detail.evaluate((el) => ({ scroll: el.scrollHeight, client: el.clientHeight }));
    expect(overflow.scroll).toBeGreaterThan(overflow.client);
    const toggle = detail.getByTestId('coming-up-watch-toggle');
    await toggle.focus();
    const bottom = await toggle.evaluate((el) => el.getBoundingClientRect().bottom);
    const innerHeight = await page.evaluate(() => window.innerHeight);
    expect(bottom).toBeLessThanOrEqual(innerHeight);
  });
});

test.describe('Further ahead tiles on the seeded almanac', () => {
  test('every served family has its own tile, never the calendar fallback', async ({ page }) => {
    await loginAndWaitForForecast(page);
    await page.getByTestId('further-ahead-jump').click();
    await expect(page.getByTestId('coming-up-tile').first()).toBeVisible();
    await expect(page.locator('[data-testid="coming-up-tile"][data-family="other"]')).toHaveCount(0);
  });
});
