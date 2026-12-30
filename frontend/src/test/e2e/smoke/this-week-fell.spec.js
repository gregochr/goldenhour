import { test, expect, loginAndWaitForForecast } from './fixture.js';

/**
 * Fell F5d in a real browser: the phone lens is ONE row of two disclosure buttons (and so the first day starts well up the
 * page), a pick closes its popover and hands focus back, the This week warning lane is a filled level chip beside plain ink
 * text and is still a button that opens the map, and the desktop lens keeps its segmented controls. jsdom has no layout,
 * so the boxes here are the only place "one row" and "<= 220px down" (screen-spec.md section 4 targets) are measured.
 */
test.describe('Phone, 390', () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });

  test('the lens is one row of two disclosure buttons, and the first day starts <= 220px down', async ({ page }) => {
    await loginAndWaitForForecast(page, 'pro');
    const lens = await page.getByTestId('window-first-lens').boundingBox();
    expect(lens.height, 'one 30px row, not two chip rows').toBeLessThan(50);
    const drive = page.getByTestId('window-first-lens-tiers-trigger');
    const rating = page.getByTestId('window-first-lens-floors-trigger');
    await expect(drive).toBeVisible();
    await expect(rating).toHaveText('Any');
    const [d, r] = [await drive.boundingBox(), await rating.boundingBox()];
    expect(Math.abs(d.y - r.y), 'on the same row').toBeLessThan(4);
    expect(d.height, 'a 24px WCAG 2.5.8 target at least').toBeGreaterThanOrEqual(24);
    const firstDay = await page.getByTestId('wf-heat-day').first().evaluate((el) => el.getBoundingClientRect().top + window.scrollY);
    expect(firstDay, 'the first day starts <= 220px down').toBeLessThanOrEqual(220);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  });

  test('a pick closes the popover, shows its value on the button and returns focus; Escape and an outside press close it', async ({ page }) => {
    await loginAndWaitForForecast(page, 'pro');
    const rating = page.getByTestId('window-first-lens-floors-trigger');
    await rating.click();
    await expect(page.getByTestId('window-first-lens-floors')).toBeVisible();
    await page.getByTestId('window-first-lens-floors-option').nth(1).click();
    await expect(page.getByTestId('window-first-lens-floors')).toHaveCount(0);
    await expect(rating).toHaveText('Maybe and up');
    await expect(rating).toBeFocused();

    await rating.click();
    await expect(page.getByTestId('window-first-lens-floors')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('window-first-lens-floors')).toHaveCount(0);
    await expect(rating).toBeFocused();

    const drive = page.getByTestId('window-first-lens-tiers-trigger');
    await drive.click();
    await expect(page.getByTestId('window-first-lens-tiers')).toBeVisible();
    await page.getByTestId('window-first-lens-tiers-catcher').click({ position: { x: 5, y: 600 } });
    await expect(page.getByTestId('window-first-lens-tiers')).toHaveCount(0);
  });

  test('a Lite reader\'s Drive button carries the Pro pill and opens the worded upsell', async ({ page }) => {
    await loginAndWaitForForecast(page, 'lite');
    const drive = page.getByTestId('window-first-lens-tiers-trigger');
    await expect(drive.getByTestId('window-first-lens-upsell')).toHaveText('Pro');
    await drive.click();
    await expect(page.getByTestId('window-first-lens-upsell-body')).toBeVisible();
    await expect(page.getByTestId('window-first-lens-tiers')).toHaveCount(0);
  });

  test('the warning lane is a level chip then plain ink text, no taller than 28px, and a button that opens the map', async ({ page }) => {
    await loginAndWaitForForecast(page, 'pro');
    const lane = page.getByTestId('wf-warning-lane').filter({ visible: true }).first();
    await expect(lane).toBeVisible();
    await expect(lane).toHaveJSProperty('tagName', 'BUTTON');
    const chip = lane.getByTestId('wf-warning-lane-chip');
    await expect(chip).toHaveText(/^(Yellow|Amber|Red)$/);
    const colour = await chip.evaluate((el) => getComputedStyle(el).backgroundColor);
    expect(colour, 'an official level colour').toMatch(/^rgb\((255, 233, 35|255, 153, 0|202, 10, 55)\)$/);
    await expect(lane.locator('.wf-wlane-text')).toHaveText(/^Warning of /);
    expect(await lane.evaluate((el) => getComputedStyle(el).backgroundColor), 'the lane itself carries no fill').toBe('rgba(0, 0, 0, 0)');
    expect((await lane.boundingBox()).height).toBeLessThanOrEqual(28.5);
    await lane.click();
    await expect(page.getByTestId('map-screen')).toBeVisible();
  });
});

test.describe('Desktop, 1440', () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test('the lens keeps its segmented controls, with no disclosure buttons', async ({ page }) => {
    await loginAndWaitForForecast(page, 'pro');
    await expect(page.getByTestId('window-first-lens-tiers')).toBeVisible();
    await expect(page.getByTestId('window-first-lens-floors')).toBeVisible();
    await expect(page.getByTestId('window-first-lens-tiers-trigger')).toHaveCount(0);
    await expect(page.getByTestId('window-first-lens-floors-trigger')).toHaveCount(0);
  });

  test('the warning lane is a chip and plain text here too, and still opens the map', async ({ page }) => {
    await loginAndWaitForForecast(page, 'pro');
    const lane = page.getByTestId('wf-warning-lane').filter({ visible: true }).first();
    await expect(lane.getByTestId('wf-warning-lane-chip')).toBeVisible();
    await lane.click();
    await expect(page.getByTestId('map-screen')).toBeVisible();
  });
});
