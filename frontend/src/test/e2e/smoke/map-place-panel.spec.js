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
      // The chrome wrappers have no box of their own and the window control is slotted elsewhere, so judge every visible
      // element inside them, the window control and the legend.
      const chrome = await page.locator([
        '[data-testid="wf-win-control"]',
        '[data-testid="wf-map-chrome-tl"] *',
        '[data-testid="wf-map-chrome-tr"] *',
        '[data-testid="wf-map-chrome-bl"] *',
        '[data-testid="photocast-scored-legend"]',
      ].join(', ')).evaluateAll((els) => els
        .map((el) => el.getBoundingClientRect())
        .filter((r) => r.width > 0 && r.height > 0)
        .map((r) => ({ x: r.x, y: r.y, width: r.width, height: r.height })));
      expect(chrome.length, 'the map chrome draws something').toBeGreaterThan(0);
      for (const box of chrome) expect(overlaps(panelBox, box), 'the panel overlaps the map chrome').toBe(false);

      // The place itself (its selection ring) was panned clear: inside the map's clear area and under no control. The
      // camera settles after the door's fit, so poll until it has.
      const ring = page.getByTestId('map-selection-ring');
      const mapBox = await page.locator('.leaflet-container').first().boundingBox();
      await expect.poll(async () => {
        const r = await ring.boundingBox();
        if (!r) return 'no ring';
        if (r.x < mapBox.x || r.y < mapBox.y || r.y + r.height > mapBox.y + mapBox.height) return 'off the map';
        if (r.x + r.width > panelBox.x) return 'under the panel';
        return chrome.some((box) => overlaps(r, box)) ? 'under a control' : 'clear';
      }, { timeout: 10_000 }).toBe('clear');
    });
  });
}

test.describe('The place sheet on the smallest phone', () => {
  test.use({ viewport: { width: 320, height: 568 } });

  test('keeps a usable scroll area, with the go button reachable', async ({ page }) => {
    test.setTimeout(60_000);
    await loginAndWaitForForecast(page, 'pro');
    await openMapView(page, 0, { plain: true });
    await page.locator('[data-testid="map-labels"] button').filter({ visible: true }).first().click();
    const card = page.getByTestId('map-callout');
    await expect(card).toBeVisible();
    const go = page.getByTestId('map-callout-go');
    const secondary = page.getByTestId('map-callout-open-in-plan');
    await expect(go).toBeVisible();
    await expect(secondary).toBeVisible();
    const goBox = await go.boundingBox();
    const secondaryBox = await secondary.boundingBox();
    const body = await page.locator('.wf-callout-body').first().boundingBox();
    const view = page.viewportSize();
    console.log(`F5g phone 320x568: go ${goBox.height.toFixed(0)}px, secondary ${secondaryBox.height.toFixed(0)}px, scroll area ${body.height.toFixed(0)}px`);
    expect(body.height, 'the card body keeps a usable scroll area').toBeGreaterThanOrEqual(160);
    expect(goBox.y + goBox.height, 'the go button is on screen').toBeLessThanOrEqual(view.height);
    expect(goBox.x + goBox.width, 'the go button is inside the width').toBeLessThanOrEqual(view.width);
  });
});
