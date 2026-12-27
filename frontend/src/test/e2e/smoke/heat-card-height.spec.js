import { test, expect, loginAndWaitForForecast, watchPageSettling } from './fixture.js';

/**
 * A heat card has its final height before the coastline arrives, so nothing below it jumps when the picture paints.
 * The coastline chunk is held back until the page has been measured. jsdom has no layout, so only a browser can see this.
 */

const VIEWPORTS = [
  { width: 390, height: 844 },
  { width: 768, height: 1024 },
  { width: 1280, height: 800 },
];

function boxes(page) {
  return page.evaluate(() => [...document.querySelectorAll('[data-testid="wf-heat-card"]')]
    .map((card) => card.getBoundingClientRect().height));
}

for (const viewport of VIEWPORTS) {
  test(`no card changes height when the coastline arrives late (${viewport.width}px)`, async ({ page }) => {
    await page.setViewportSize(viewport);
    let release;
    const held = new Promise((resolve) => { release = resolve; });
    await page.route(/uk-land-50m/, async (route) => {
      await held;
      await route.continue();
    });
    const { answered, settled } = watchPageSettling(page);
    await loginAndWaitForForecast(page, 'pro');
    const canvas = page.getByTestId('wf-heat-canvas').first();
    await expect(canvas).toBeVisible();
    await answered();
    await expect.poll(async () => {
      const first = await boxes(page);
      return JSON.stringify(first) === JSON.stringify(await boxes(page));
    }).toBe(true);
    expect(await canvas.evaluate((el) => el.style.height), 'not painted yet').toBe('');
    const before = await boxes(page);

    release();
    await settled();
    expect(await canvas.evaluate((el) => el.style.height), 'painted').not.toBe('');
    const after = await boxes(page);

    expect(after).toHaveLength(before.length);
    after.forEach((height, i) => expect(Math.abs(height - before[i]), `card ${i}`).toBeLessThanOrEqual(1));
  });
}
