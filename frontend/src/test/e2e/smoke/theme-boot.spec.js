import { test, expect } from './fixture.js';

/**
 * No flash of the wrong theme (Fell F4b). The inline boot script in `index.html` sets `data-theme` before the stylesheet
 * paints, so a light reader never sees the dark page while the bundle loads. The bundle is delayed here so the page
 * can be read before React has mounted anything: only the boot script and the stylesheet decide the colour.
 *
 * The rest of the smoke suite stays pinned dark (`playwright.smoke.config.js`); this spec asks for the system scheme itself.
 */
const LIGHT_BG = 'rgb(242, 245, 248)';
const DARK_BG = 'rgb(14, 20, 27)';
const KEY = 'photocast.appearance';

async function delayBundle(page) {
  await page.route('**/assets/*.js', async (route) => {
    await new Promise((resolve) => { setTimeout(resolve, 1500); });
    await route.continue();
  });
}

const bodyBg = (page) => page.evaluate(() => getComputedStyle(document.body).backgroundColor);

test.describe('the theme is set before the bundle loads', () => {
  test.describe('a light system', () => {
    test.use({ colorScheme: 'light' });

    test('paints the light page, and the light theme-color, while the bundle is still loading', async ({ page }) => {
      await delayBundle(page);
      await page.goto('/', { waitUntil: 'domcontentloaded' });
      await expect(page.getByTestId('login-username')).toHaveCount(0); // React has not mounted yet
      expect(await page.evaluate(() => document.documentElement.dataset.theme)).toBe('light');
      expect(await bodyBg(page)).toBe(LIGHT_BG);
      await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute('content', '#F2F5F8');
    });

    test('a stored dark choice wins over a light system, before the bundle loads', async ({ page }) => {
      await page.addInitScript((key) => localStorage.setItem(key, 'dark'), KEY);
      await delayBundle(page);
      await page.goto('/', { waitUntil: 'domcontentloaded' });
      expect(await page.evaluate(() => document.documentElement.dataset.theme)).toBe('dark');
      expect(await bodyBg(page)).toBe(DARK_BG);
      await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute('content', '#0E141B');
    });
  });

  test.describe('a dark system', () => {
    test.use({ colorScheme: 'dark' });

    test('paints the dark page, and a stored light choice wins', async ({ page }) => {
      await delayBundle(page);
      await page.goto('/', { waitUntil: 'domcontentloaded' });
      expect(await bodyBg(page)).toBe(DARK_BG);
      await page.addInitScript((key) => localStorage.setItem(key, 'light'), KEY);
      await page.goto('/', { waitUntil: 'domcontentloaded' });
      expect(await page.evaluate(() => document.documentElement.dataset.theme)).toBe('light');
      expect(await bodyBg(page)).toBe(LIGHT_BG);
    });
  });
});
