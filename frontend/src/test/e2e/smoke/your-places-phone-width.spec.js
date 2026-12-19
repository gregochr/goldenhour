import { test, expect, tokenOf, loginAndWaitForForecast } from './fixture.js';

/**
 * Your places is one line of text above This week that WRAPS (docs/engineering/your-places-line-plan.md): on a phone the
 * label sits on its own line and every place is visible without scrolling sideways, and the list never widens the layout
 * viewport. (It was a sideways scroller whose spoken text, `.sr-only`, escaped it: three bookmarks turned 390 into 742
 * and every fixed bar, Ask included, followed. With nothing scrolling, the spoken comma sits inside the wrapped box; the
 * 360/375/390 checks here prove it.) The seeded fixture has no bookmarks, so this one writes three through the API first.
 *
 * <p>It WRITES shared server state (the Pro reader's bookmarks, and the first one stamps the one-time hint away for good),
 * so it runs in the `roles-write` project, after the whole read-only suite, and removes the bookmarks it added.
 */
const PLACES = ['Craster Rocks', 'Druridge Bay', 'Bamburgh Beach'];

for (const W of [360, 375, 390]) {
  test.describe(`Your places at ${W}`, () => {
    test.use({ viewport: { width: W, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });

    test('three bookmarked places wrap, all visible, and do not widen the layout viewport', async ({ page }) => {
      test.setTimeout(60_000);
      await loginAndWaitForForecast(page, 'pro');
      const headers = { Authorization: `Bearer ${await tokenOf(page)}` };
      const locations = await (await page.request.get('/api/locations', { headers })).json();
      const ids = PLACES.map((name) => locations.find((l) => l.name === name)?.id).filter((id) => id != null);
      expect(ids, 'the three seeded places exist').toHaveLength(PLACES.length);
      try {
        for (const id of ids) {
          const res = await page.request.post(`/api/user/settings/favourites/places/${id}`, { headers });
          expect(res.status()).toBe(200);
        }
        await page.reload();
        await expect(page.getByTestId('your-places-chip')).toHaveCount(PLACES.length);
        // Every place sits inside the viewport: nothing is scrolled away.
        const rights = await page.getByTestId('your-places-chip').evaluateAll((nodes) => nodes.map((n) => n.getBoundingClientRect().right));
        expect(Math.max(...rights), 'every place is inside the viewport').toBeLessThanOrEqual(W);

        expect(await page.evaluate(() => window.innerWidth), 'the layout viewport did not widen').toBe(W);
        expect(await page.evaluate(() => document.documentElement.scrollWidth), 'no horizontal scroll').toBeLessThanOrEqual(W);
        const bar = await page.getByTestId('ask-bar').boundingBox();
        expect(bar.x + bar.width, 'the fixed Ask bar stays inside the viewport').toBeLessThanOrEqual(W + 0.5);

        // The list does not scroll, and the label sits above it (one column on a phone).
        const list = page.getByTestId('your-places-row');
        expect(await list.evaluate((el) => el.scrollWidth - el.clientWidth), 'the list does not scroll sideways').toBe(0);
        const labelBottom = await page.locator('#your-places-h').evaluate((el) => el.getBoundingClientRect().bottom);
        const listTop = await list.evaluate((el) => el.getBoundingClientRect().top);
        expect(labelBottom, 'the label is above the list').toBeLessThanOrEqual(listTop);

        // The strip precedes This week's heading and is ruled off.
        const stripBottom = await page.getByTestId('your-places').evaluate((el) => el.getBoundingClientRect().bottom);
        const barTop = await page.getByTestId('this-week-bar').evaluate((el) => el.getBoundingClientRect().top);
        // The strip's rule is its own foot; the only space between it and the bar is `.wf-body`'s 10px gap.
        expect(barTop - stripBottom, 'the strip sits one 10px gap above the This week bar').toBeGreaterThan(9);
        expect(barTop - stripBottom, 'and no more than that').toBeLessThan(11);
      } finally {
        for (const id of ids) await page.request.delete(`/api/user/settings/favourites/places/${id}`, { headers });
      }
    });
  });
}
