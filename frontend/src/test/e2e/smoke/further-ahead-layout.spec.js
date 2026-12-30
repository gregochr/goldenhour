import { test, expect, loginAndWaitForForecast } from './fixture.js';
import { mockAlmanac } from './almanac-helpers.js';

/**
 * Further ahead's list and desktop detail (Fell F5h, D12; the month bar was removed 2026-12-19), on a mocked almanac so the months, families and
 * counts are the same on every date the suite runs (the seeded almanac follows the calendar).
 *
 * <p>At 390 px (and 768 px, which keeps the phone layout) the list is one column of month groups under their
 * headings, with no month bar; at 1440 px the list and the detail sit side by side and a row
 * press changes the detail without moving focus.
 */

async function openFurtherAhead(page, options) {
  await mockAlmanac(page, options);
  await loginAndWaitForForecast(page);
  await expect(page.getByTestId('further-ahead-jump')).toBeVisible();
  await page.getByTestId('further-ahead-jump').click();
  await expect(page.getByTestId('further-ahead-heading')).toBeFocused();
  await expect(page.getByTestId('coming-up-month').first()).toBeVisible();
}

test.describe('Further ahead at 320 px with five months', () => {
  test.use({ viewport: { width: 320, height: 700 } });

  test('draws no month bar, keeps a heading per month and the page does not scroll sideways', async ({ page }) => {
    await openFurtherAhead(page, { step: 11 });
    await expect(page.getByTestId('coming-up-month-bar')).toHaveCount(0);
    await expect(page.locator('.wf-cu-mchip')).toHaveCount(0);
    expect(await page.getByTestId('coming-up-month').count()).toBeGreaterThanOrEqual(5);
    const { scrollWidth, innerWidth } = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth, innerWidth: window.innerWidth,
    }));
    expect(scrollWidth).toBeLessThanOrEqual(innerWidth);
  });
});

for (const width of [390, 768]) {
  test.describe(`Further ahead at ${width} px (phone layout)`, () => {
    test.use({ viewport: { width, height: 800 } });

    test.beforeEach(async ({ page }) => { await openFurtherAhead(page); });

    test('draws no month bar, no detail panel and does not scroll sideways', async ({ page }) => {
      await expect(page.getByTestId('coming-up-month-bar')).toHaveCount(0);
      await expect(page.locator('.wf-cu-mchip')).toHaveCount(0);
      await expect(page.getByTestId('further-ahead-detail')).toHaveCount(0);
      await expect(page.getByTestId('further-ahead-body')).toHaveAttribute('data-layout', 'stack');
      const { scrollWidth, innerWidth } = await page.evaluate(() => ({
        scrollWidth: document.documentElement.scrollWidth, innerWidth: window.innerWidth,
      }));
      expect(scrollWidth).toBeLessThanOrEqual(innerWidth);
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

  test('draws the list and the detail side by side, the list about 560 px wide', async ({ page }) => {
    const column = page.locator('.wf-cu-listcol');
    const detail = page.getByTestId('further-ahead-detail');
    await expect(detail).toBeVisible();
    const columnBox = await column.boundingBox();
    const detailBox = await detail.boundingBox();
    expect(columnBox.width).toBeGreaterThan(540);
    expect(columnBox.width).toBeLessThanOrEqual(562);
    expect(detailBox.x).toBeGreaterThanOrEqual(columnBox.x + columnBox.width);
    await expect(page.getByTestId('coming-up-month-bar')).toHaveCount(0);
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
