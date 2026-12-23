import {
  test, expect, loginAndWaitForForecast, openMapView, visibleChips, fetchForecast,
  installDialogDepthObserver, dialogDepth, fetchBriefing,
} from './fixture.js';
import {
  servedRow, servedSlot, mapWindowKey, regionPanelFirstPlace, pickPlaceFromRegionPanel,
} from './sheet-helpers.js';

/**
 * Drilling into one forecast from the Map: chip, card, the region panel, and a panel row selecting its place in turn.
 * Figures are checked against the served rows; the dialogs are counted by an observer installed before the page loads,
 * so a transient dialog cannot be missed.
 */
test.describe('Forecast drill-down from the Map', () => {
  test('chip, card, a region panel row, and the Escape order back out', async ({ page }) => {
    test.setTimeout(60_000);
    await installDialogDepthObserver(page);
    await loginAndWaitForForecast(page);
    await openMapView(page);
    const forecast = await fetchForecast(page);
    const briefing = await fetchBriefing(page);

    // Chip -> card. The card names the place and prints its served written why. Never the region panel's first row:
    // the next step must move the card to another place.
    const panelFirst = await regionPanelFirstPlace(page);
    const chip = visibleChips(page).filter({ hasNotText: panelFirst }).first();
    await chip.click();
    const callout = page.getByTestId('map-callout');
    await expect(callout).toBeVisible();
    await expect(callout.getByTestId('map-callout-reason')).toContainText('Seeded E2E fixture');

    // A region panel row replaces the card with that place's, and the panel closes: no dialog, no layer over the map.
    const name = await pickPlaceFromRegionPanel(page);
    expect(name).toBe(panelFirst);
    await expect(callout).toContainText(name);
    const key = await mapWindowKey(page);
    const served = servedRow(forecast, name, key);
    await expect(callout.getByTestId('map-callout-scores')).toContainText(`Red Sky${served.fierySkyPotential}`);
    await expect(callout.getByTestId('map-callout-scores')).toContainText(`Golden Hour${served.goldenHourPotential}`);
    await expect(callout.getByTestId('map-callout-weather'))
      .toContainText(`${Math.round(servedSlot(briefing, name, key).temperatureCelsius)}°C`);

    await page.keyboard.press('Escape');
    await expect(callout).toHaveCount(0);
    await expect(page.getByTestId('map-screen')).toBeVisible();

    const depth = await dialogDepth(page);
    expect(depth.maxModal, 'concurrent aria-modal elements').toBeLessThanOrEqual(1);
    expect(depth.nowDialogs).toBe(0);
  });
});
