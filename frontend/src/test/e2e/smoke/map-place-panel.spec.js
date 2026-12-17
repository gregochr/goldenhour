import { test, expect, loginAndWaitForForecast, openMapView } from './fixture.js';

/**
 * The place panel on arrival (Fell F5g, docs/engineering/screen-spec.md section 6.4): a window card opens the map with
 * the window's best place selected in the docked panel, headed "Why it's the best bet", with one amber go link. The panel
 * docks to the right edge, so its box must clear the top-left chrome (the window control and what hangs under it) at
 * the two desktop-ish widths the map is judged at.
 */

/** Whether two boxes share any area. */
function overlaps(a, b) {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
}

for (const W of [1024, 1440]) {
  test.describe(`The place panel opened on arrival at ${W}`, () => {
    test.use({ viewport: { width: W, height: 900 } });

    test('is the best place, with its reason and one go link, clear of the top-left chrome', async ({ page }) => {
      test.setTimeout(60_000);
      await loginAndWaitForForecast(page, 'pro');
      await openMapView(page, 0, { plain: true });

      const panel = page.getByTestId('map-callout');
      await expect(panel).toBeVisible();
      await expect(panel).toHaveAttribute('data-variant', 'panel');
      await expect(page.getByTestId('map-callout-bestbet-head')).toHaveText(/Why it.s (the best bet|also good)/);
      // One go link, opening a new tab, carrying coordinates and nothing else; no "Zoom to it" on a live window.
      const go = page.getByTestId('map-callout-go');
      await expect(go).toHaveAttribute('target', '_blank');
      await expect(go).toHaveAttribute('rel', 'noopener noreferrer');
      expect(await go.getAttribute('href')).toMatch(/^https:\/\/www\.google\.com\/maps\/dir\/\?api=1&destination=-?[\d.]+,-?[\d.]+$/);
      await expect(page.getByTestId('map-callout-zoom')).toHaveCount(0);
      // Its pill is gone: the pick names a place.
      await expect(page.getByTestId('map-best-bet-why')).toHaveCount(0);
      // Focus stayed where the door put it: on the view's title, not in the panel.
      await expect(page.getByTestId('map-screen-title')).toBeFocused();

      const panelBox = await panel.boundingBox();
      // The chrome wrapper has no box of its own and the window control is slotted elsewhere, so judge the control and
      // every visible element left in the wrapper.
      const kids = await page.locator('[data-testid="wf-win-control"], [data-testid="wf-map-chrome-tl"] *').evaluateAll((els) => els
        .map((el) => el.getBoundingClientRect())
        .filter((r) => r.width > 0 && r.height > 0)
        .map((r) => ({ x: r.x, y: r.y, width: r.width, height: r.height })));
      expect(kids.length, 'the top-left chrome draws something').toBeGreaterThan(0);
      for (const box of kids) expect(overlaps(panelBox, box), 'the panel overlaps the top-left chrome').toBe(false);
    });
  });
}
