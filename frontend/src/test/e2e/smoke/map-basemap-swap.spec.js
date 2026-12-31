/**
 * Stepping into an aurora window on the LIGHT theme swaps the basemap to the dark night island. The swap used to mutate
 * the two TileLayers' URL in place; Leaflet 1.9's `GridLayer.redraw()` then requested tiles at the map's FRACTIONAL zoom
 * (`zoomSnap: 0`), e.g. `.../tile/7.72/66/103`, which Esri truncates to another part of the world. The layers are now
 * keyed by URL and remount, so every tile request carries a whole-number z.
 *
 * <p>Tiles are stubbed by the fixture, but the request URL still carries z, which is what is asserted.
 */
import { test, expect, loginAndWaitForForecast, tokenOf } from './fixture.js';

test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, colorScheme: 'light' });

test('an aurora window on the light theme requests whole-number basemap zooms', async ({ page }) => {
  await loginAndWaitForForecast(page, 'admin');
  const token = await tokenOf(page);
  const today = await page.evaluate(() => new Date().toLocaleDateString('en-CA', { timeZone: 'Europe/London' }));
  const locations = await page.evaluate(async (t) => {
    const res = await fetch('/api/locations', { headers: { Authorization: `Bearer ${t}` } });
    return res.json();
  }, token);
  const rows = locations.slice(0, 12).map((l) => ({
    locationId: l.id, locationName: l.name, lat: l.lat, lon: l.lon, stars: 4, triaged: false,
  }));
  await page.route('**/api/aurora/forecast/results/available-dates', (route) => route.fulfill({ json: [today] }));
  await page.route('**/api/aurora/forecast/results?*', (route) => route.fulfill({ json: rows }));
  // Tonight has stored aurora stars, so Night opens on Aurora.
  const best = { locationId: rows[0].locationId, name: rows[0].locationName, rating: 4 };
  const block = { scored: true, verdict: 'WORTH_IT', best, byTier: {}, order: rows.map((row) => row.locationId) };
  await page.route(/\/api\/nights(\?.*)?$/, (route) => route.fulfill({
    json: {
      currentNightEndsAt: null,
      nights: [{
        date: today,
        nightStart: `${today}T18:00:00`,
        nightEnd: null,
        nightEvent: { kind: 'AURORA', label: 'Aurora', topicId: `AURORA:${today}` },
        darkSky: { scored: false, verdict: null, best: null, byTier: {}, order: [] },
        aurora: { ...block, cloudAssumed: false },
      }],
    },
  }));
  await page.reload();
  await expect.poll(() => page.getByTestId('wf-heat-card').count()).toBeGreaterThanOrEqual(6);

  const tileUrls = [];
  page.on('request', (req) => {
    const url = new URL(req.url());
    if (url.hostname === 'server.arcgisonline.com' && url.pathname.includes('/tile/')) tileUrls.push(req.url());
  });

  await page.getByTestId('wf-heat-card').filter({ visible: true }).first().click();
  await expect(page.getByTestId('map-screen')).toBeVisible();

  const pill = page.getByTestId('wf-win-pill');
  await page.getByRole('radio', { name: /^Night/ }).click();
  await expect(pill).toContainText('Aurora');

  await expect.poll(() => tileUrls.some((u) => u.includes('World_Dark_Gray_Base')), {
    message: 'the dark basemap is in use under the aurora window',
  }).toBe(true);
  // Only requests made after the swap matter: the earlier windows ran on the light pair.
  const fractional = () => tileUrls
    .filter((u) => u.includes('World_Dark_Gray'))
    .map((u) => u.match(/\/tile\/([^/]+)\//)?.[1])
    .filter((z) => z !== undefined && !/^\d+$/.test(z));
  await expect.poll(fractional, { message: 'every dark tile request carries an integer z' }).toEqual([]);

  const srcZooms = await page.locator('.leaflet-tile-container img').evaluateAll((imgs) =>
    imgs.map((i) => i.src.match(/\/tile\/([^/]+)\//)?.[1]).filter(Boolean));
  expect(srcZooms.length).toBeGreaterThan(0);
  for (const z of srcZooms) expect(z).toMatch(/^\d+$/);
});
