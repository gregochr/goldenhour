/**
 * Page-only stubs that put the seeded reader at home, or plan from a region, shared by the layout specs. Nothing is
 * written to the server.
 */

/** Gives the seeded reader a home for this page only (the seed has none), so the masthead is in its steady, one-line state. */
export async function withHome(page) {
  await page.route(/\/api\/user\/settings$/, async (route) => {
    if (route.request().method() !== 'GET') return route.fallback();
    const response = await route.fetch();
    return route.fulfill({ response, json: { ...(await response.json()), homePostcode: 'NE66 1NG', homePlaceName: 'Alnwick' } });
  });
  await page.route(/\/api\/user\/settings\/light$/, (route) => route.fulfill({
    json: {
      label: 'Home · NE66 1NG', shortLabel: 'NE66 1NG', civilDawn: '07:11', sunrise: '07:54', sunset: '15:52', civilDusk: '16:34',
    },
  }));
}

/**
 * Plans from a region for this page only: the seed's regions have no base town, so the regions list is given one, and the
 * away light and reach answers are stubbed (nothing else is changed). Then Find picks the region, exactly as a reader would.
 */
export async function goAway(page, baseName, regionName = 'Lake District') {
  await page.route(/\/api\/regions$/, async (route) => {
    const response = await route.fetch();
    const regions = await response.json();
    await route.fulfill({
      response,
      json: regions.map((r) => (r.name === regionName ? { ...r, baseName, baseLat: 54.6, baseLon: -3.13 } : r)),
    });
  });
  await page.route(/\/api\/user\/settings\/light\?origin=/, (route) => route.fulfill({
    json: { label: baseName, shortLabel: baseName, civilDawn: '07:30', sunrise: '08:09', sunset: '15:58', civilDusk: '16:37' },
  }));
  await page.route(/\/api\/user\/settings\/reach-verdicts\?origin=/, async (route) => {
    const response = await route.fetch().catch(() => null);
    if (response && response.ok()) return route.fulfill({ response });
    return route.fulfill({ json: { origin: null, measured: false, tiers: {}, briefingVersion: null } });
  });
  // The server refuses a region with no base (400), and the base given above exists only in this page.
  await page.route(/\/api\/nights\?origin=/, (route) => route.fulfill({ json: { currentNightEndsAt: null, nights: [] } }));
}

/** Chooses {@code regionName} in Find, which moves the origin. */
export async function chooseRegion(page, regionName) {
  await page.getByTestId('window-first-search').click();
  await page.getByTestId('plan-search-input').fill(regionName);
  await page.getByRole('option', { name: new RegExp(regionName) }).first().click();
}
