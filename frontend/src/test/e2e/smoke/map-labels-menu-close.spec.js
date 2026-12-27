import {
  test, expect, loginAndWaitForForecast, openMapView, visibleChips,
} from './fixture.js';

/**
 * Closing a map menu re-places the labels. Clearing the door's lens from the Filters popover changes the roster while
 * the popover (and the docked place panel) are obstacles, so that pass can leave every chip unboxed (hidden). Nothing
 * moves the map when the popover closes, so without a repaint keyed on the open menu the labels stay hidden until a
 * pan or zoom. Regression for the intermittent `map-glance.spec.js` failure at 768.
 */
test.describe('Map labels after a menu closes at 768', () => {
  test.use({ viewport: { width: 768, height: 900 } });

  test('Clear in the Filters popover, then closing it, leaves the chips visible', async ({ page }) => {
    test.setTimeout(90_000);
    await loginAndWaitForForecast(page, 'pro');
    // A rating floor on the Plan is what the door carries onto the map, and so what the Filters popover's Clear lifts.
    await page.getByTestId('window-first-lens-floors-option').nth(1).click();
    // Not `plain`: the lens the door carried is still there for Clear to lift.
    await openMapView(page, 0);
    // Pans must not animate, so the settle pass lands inside the open popover.
    await page.emulateMedia({ reducedMotion: 'reduce' });

    await page.getByTestId('wf-filters-chip').click();
    const clear = page.getByTestId('wf-filters-door-lens-clear');
    await expect(clear).toBeVisible();
    await clear.click();

    await expect.poll(() => page.evaluate(() => (
      !document.querySelector('.leaflet-pan-anim, .leaflet-zoom-anim')
      && !!document.querySelector('[data-testid="map-labels"][data-placed="true"]')
    ))).toBe(true);

    await page.getByTestId('wf-filters-chip').click();
    await expect(page.getByTestId('wf-filters-panel')).toHaveCount(0);
    await expect.poll(() => visibleChips(page).count(), { timeout: 1000 }).toBeGreaterThan(0);
  });
});
