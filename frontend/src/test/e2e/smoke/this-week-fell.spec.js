import {
  test, expect, loginAndWaitForForecast, stubGuideFrame,
} from './fixture.js';

/**
 * The phone lens in a real browser (screen-spec.md C5): ONE button saying both values, opening a bottom sheet (and so the
 * first day starts well up the page), the This week warning lane is a filled level chip beside plain ink
 * text and is still a button that opens the map, and the desktop lens keeps its segmented controls. jsdom has no layout,
 * so the boxes here are the only place "one row" and "<= 220px down" (screen-spec.md section 4 targets) are measured.
 */
test.describe('Phone, 390', () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });

  test('the lens is one 44px button and the first day starts <= 220px down', async ({ page }) => {
    await loginAndWaitForForecast(page, 'pro');
    const lens = await page.getByTestId('window-first-lens').boundingBox();
    expect(lens.height, 'one button row').toBeLessThan(50);
    const filters = page.getByTestId('window-first-lens-filters');
    await expect(filters).toHaveText(/drive.*Any rating/);
    expect((await filters.boundingBox()).height, 'a 44px touch target').toBeGreaterThanOrEqual(44);
    const firstDay = await page.getByTestId('wf-heat-day').first().evaluate((el) => el.getBoundingClientRect().top + window.scrollY);
    expect(firstDay, 'the first day starts <= 220px down').toBeLessThanOrEqual(220);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  });

  test('the sheet applies a choice at once; Escape, the scrim and Close all return focus to the button', async ({ page }) => {
    await loginAndWaitForForecast(page, 'pro');
    const filters = page.getByTestId('window-first-lens-filters');
    const sheet = page.getByRole('dialog', { name: 'Drive and rating' });
    await filters.click();
    await expect(sheet).toBeVisible();
    await sheet.getByRole('button', { name: 'Maybe and up' }).click();
    await expect(filters).toContainText('Maybe and up');
    await expect(sheet).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(sheet).toHaveCount(0);
    await expect(filters).toBeFocused();

    await filters.click();
    await page.getByTestId('bottom-sheet-overlay').click({ position: { x: 5, y: 5 } });
    await expect(sheet).toHaveCount(0);

    await filters.click();
    await page.getByTestId('bottom-sheet-close').click();
    await expect(sheet).toHaveCount(0);
    await expect(filters).toBeFocused();
  });

  test('today only and Back to Any live in the sheet, without growing the bar', async ({ page }) => {
    await loginAndWaitForForecast(page, 'pro');
    const filters = page.getByTestId('window-first-lens-filters');
    const before = (await page.getByTestId('window-first-lens').boundingBox()).height;
    await filters.click();
    await page.getByTestId('window-first-lens-tiers-option').first().click();
    await page.getByTestId('window-first-lens-reset').click();
    await expect(page.getByTestId('window-first-lens-tiers-option').last()).toBeFocused();
    await expect(page.getByTestId('window-first-lens-reset')).toHaveCount(0);
    await page.getByTestId('window-first-lens-tiers-option').first().click();
    await page.keyboard.press('Escape');
    await expect(filters).toContainText('today only');
    expect((await page.getByTestId('window-first-lens').boundingBox()).height).toBeLessThanOrEqual(before + 1);
  });

  test('a Lite reader\'s button carries the Pro pill and the sheet the worded upsell', async ({ page }) => {
    await loginAndWaitForForecast(page, 'lite');
    const filters = page.getByTestId('window-first-lens-filters');
    await expect(filters.getByTestId('window-first-lens-upsell')).toHaveText('Pro');
    await filters.click();
    await expect(page.getByTestId('window-first-lens-upsell-body')).toBeVisible();
    await expect(page.getByTestId('window-first-lens-tiers')).toHaveCount(0);
  });

  for (const how of ['a press', 'Enter']) {
    test(`a Lite reader's "What does this do?" opens the guide by ${how}, and focus comes back to the button`, async ({ page, hygiene }) => {
      await stubGuideFrame(page, hygiene);
      await loginAndWaitForForecast(page, 'lite');
      const filters = page.getByTestId('window-first-lens-filters');
      await filters.click();
      const why = page.getByTestId('guide-why');
      if (how === 'Enter') await why.press('Enter');
      else await why.click();
      await expect(page.getByTestId('guide-frame')).toBeAttached();
      await expect(page.getByRole('dialog', { name: 'Drive and rating' })).toHaveCount(0);
      await page.keyboard.press('Escape');
      await expect(page.getByTestId('guide-frame')).toHaveCount(0);
      await expect(filters).toBeFocused();
    });
  }

  test('rotating to a wide layout with the sheet open leaves focus on the pressed drive tier', async ({ page }) => {
    await loginAndWaitForForecast(page, 'pro');
    await page.getByTestId('window-first-lens-filters').click();
    await expect(page.getByRole('dialog', { name: 'Drive and rating' })).toBeVisible();
    await page.setViewportSize({ width: 844, height: 390 });
    await expect(page.getByRole('dialog', { name: 'Drive and rating' })).toHaveCount(0);
    await expect(page.getByTestId('window-first-lens-tiers-option').last()).toBeFocused();
  });

  test('the warning lane is a level chip then plain ink text, no taller than 28px, and a button that opens the map', async ({ page }) => {
    await loginAndWaitForForecast(page, 'pro');
    const lane = page.locator('[data-testid="wf-warning-lane"][data-level="YELLOW"]').filter({ visible: true });
    await expect(lane).toBeVisible();
    await expect(lane).toHaveJSProperty('tagName', 'BUTTON');
    const chip = lane.getByTestId('wf-warning-lane-chip');
    await expect(chip).toHaveText(/^(Yellow|Amber|Red)$/);
    const colour = await chip.evaluate((el) => getComputedStyle(el).backgroundColor);
    expect(colour, 'an official level colour').toMatch(/^rgb\((255, 233, 35|255, 153, 0|202, 10, 55)\)$/);
    await expect(lane.locator('.wf-wlane-text')).toHaveText(/^Warning: /);
    expect(await lane.evaluate((el) => getComputedStyle(el).backgroundColor), 'the lane itself carries no fill').toBe('rgba(0, 0, 0, 0)');
    expect((await lane.boundingBox()).height).toBeLessThanOrEqual(28.5);
    await lane.click();
    await expect(page.getByTestId('map-screen')).toBeVisible();
  });
});

test.describe('Desktop, 1440', () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test('the lens keeps its segmented controls, with no filters button', async ({ page }) => {
    await loginAndWaitForForecast(page, 'pro');
    await expect(page.getByTestId('window-first-lens-tiers')).toBeVisible();
    await expect(page.getByTestId('window-first-lens-floors')).toBeVisible();
    await expect(page.getByTestId('window-first-lens-filters')).toHaveCount(0);
  });

  test('the warning lane is a chip and plain text here too, and still opens the map', async ({ page }) => {
    await loginAndWaitForForecast(page, 'pro');
    const lane = page.locator('[data-testid="wf-warning-lane"][data-level="AMBER"]').filter({ visible: true });
    await expect(lane.getByTestId('wf-warning-lane-chip')).toBeVisible();
    await lane.click();
    await expect(page.getByTestId('map-screen')).toBeVisible();
  });
});
