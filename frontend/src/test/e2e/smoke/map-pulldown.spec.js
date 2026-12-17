import { test, expect, loginAndWaitForForecast, openMapView } from './fixture.js';

/**
 * Fell F5e: the map view's phone header lost the light facts and the origin to the stepper's pull-down. At 390 and 320
 * the header keeps its one title row plus the stepper (a measured box, not a screenshot), the pull-down opens as a
 * popover that floats over the map without growing the header, and it holds the light and the origin.
 *
 * <p>The ceiling below is the F5e header: title and verdict line, Find and close, the stepper and the warning row with
 * the Met Office credit. Before F5e the light facts and the origin added a further row at these widths.
 */
const HEADER_MAX = { 390: 130, 320: 130 };

for (const W of [390, 320]) {
  test.describe(`Map pull-down at ${W}`, () => {
    test.use({ viewport: { width: W, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 3 });

    test('the header keeps its height whether the pull-down is open or closed, and the light lives inside it', async ({ page }) => {
      test.setTimeout(60_000);
      await loginAndWaitForForecast(page);
      await openMapView(page, 0, { plain: true });
      const header = page.getByTestId('map-screen-header');
      const closed = await header.boundingBox();
      console.log(`F5e header at ${W}: ${closed.height.toFixed(1)}px closed`);
      expect(closed.height, 'phone header height').toBeLessThanOrEqual(HEADER_MAX[W]);
      await expect(page.getByTestId('map-screen-light-golden')).toHaveCount(0);

      const door = page.getByTestId('wf-win-pull');
      await expect(door).toHaveAttribute('aria-expanded', 'false');
      await door.click();
      await expect(door).toHaveAttribute('aria-expanded', 'true');
      const popover = page.getByTestId('wf-win-pulldown');
      await expect(popover).toBeVisible();
      const open = await header.boundingBox();
      expect(Math.abs(open.height - closed.height), 'the popover floats, the header does not grow').toBeLessThanOrEqual(1);
      const pop = await popover.boundingBox();
      expect(pop.x).toBeGreaterThanOrEqual(-0.5);
      expect(pop.x + pop.width).toBeLessThanOrEqual(W + 0.5);

      // Escape closes the pull-down on its own rung, and no history entry was written for it.
      const depth = await page.evaluate(() => window.history.length);
      await page.keyboard.press('Escape');
      await expect(popover).toHaveCount(0);
      await expect(door).toHaveAttribute('aria-expanded', 'false');
      expect(await page.evaluate(() => window.history.length)).toBe(depth);
      await expect(page.getByTestId('map-screen')).toBeVisible();
    });
  });
}

/**
 * The "Best bet · why" pill borrowed its width from the chips row F5e removed from the top-left chrome, and wrapped one
 * word per line on desktop and tablet. It sits on its own row with an intrinsic width now.
 */
for (const W of [1024, 1440]) {
  test.describe(`Best bet pill at ${W}`, () => {
    test.use({ viewport: { width: W, height: 900 } });

    test('is one line, however narrow the chrome group is', async ({ page }) => {
      test.setTimeout(60_000);
      await loginAndWaitForForecast(page, 'pro');
      await openMapView(page, 0, { plain: true });
      const pill = page.getByTestId('map-best-bet-why');
      await expect(pill).toBeVisible();
      const box = await pill.boundingBox();
      console.log(`F5e best-bet pill at ${W}: ${box.width.toFixed(1)} x ${box.height.toFixed(1)}`);
      expect(box.height, 'one line').toBeLessThanOrEqual(36);
      expect(box.width, 'wider than it is tall').toBeGreaterThan(box.height * 2);
    });
  });
}
