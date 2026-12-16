import { test, expect } from './fixture.js';

/**
 * No flash of the wrong theme (Fell F4b). The inline boot script in `index.html` sets `data-theme` before the stylesheet
 * paints, so a light reader never sees the dark page while the bundle loads.
 *
 * The bundle is HELD here, not merely slowed: every bundle script request under assets wait on a promise the test releases, the page is
 * navigated to `commit`, and the test reads the page at `document.readyState === 'interactive'` with React certainly not
 * mounted (`#root` empty). `domcontentloaded` would not do: it waits for module scripts, so by then the bundle has run.
 *
 * The rest of the smoke suite stays pinned dark (`playwright.smoke.config.js`); this spec asks for the system scheme itself.
 */
const LIGHT_BG = 'rgb(242, 245, 248)';
const DARK_BG = 'rgb(14, 20, 27)';
const KEY = 'photocast.appearance';

/** Holds every bundle script until `release()` is called. */
async function holdBundle(page) {
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  await page.route('**/assets/*.js', async (route) => {
    await gate;
    await route.continue();
  });
  return release;
}

/** Navigates to `commit`, waits for the parser to finish (bundle still held), and reads what a reader would see. */
async function readBeforeBundle(page) {
  const release = await holdBundle(page);
  await page.goto('/', { waitUntil: 'commit' });
  await page.waitForFunction(() => document.readyState === 'interactive', null, { timeout: 15_000 });
  const seen = await page.evaluate(() => ({
    state: document.readyState,
    theme: document.documentElement.dataset.theme,
    bg: getComputedStyle(document.body).backgroundColor,
    meta: document.querySelector('meta[name="theme-color"]')?.getAttribute('content'),
    rootChildren: document.getElementById('root').children.length,
  }));
  return { seen, release };
}

test.describe('the theme is set before the bundle runs', () => {
  test.describe('a light system', () => {
    test.use({ colorScheme: 'light' });

    test('paints the light page and theme-color with React not yet mounted', async ({ page }) => {
      const { seen, release } = await readBeforeBundle(page);
      expect(seen.rootChildren, 'the bundle is held: nothing of React is on the page').toBe(0);
      expect(seen.theme).toBe('light');
      expect(seen.bg).toBe(LIGHT_BG);
      expect(seen.meta).toBe('#F2F5F8');
      release();
    });

    test('a stored dark choice wins over a light system, still before the bundle runs', async ({ page }) => {
      await page.addInitScript((key) => localStorage.setItem(key, 'dark'), KEY);
      const { seen, release } = await readBeforeBundle(page);
      expect(seen.rootChildren).toBe(0);
      expect(seen.theme).toBe('dark');
      expect(seen.bg).toBe(DARK_BG);
      expect(seen.meta).toBe('#0E141B');
      release();
    });
  });

  test.describe('a dark system', () => {
    test.use({ colorScheme: 'dark' });

    test('paints the dark page, and a stored light choice wins', async ({ page }) => {
      const first = await readBeforeBundle(page);
      expect(first.seen.rootChildren).toBe(0);
      expect(first.seen.theme).toBe('dark');
      expect(first.seen.bg).toBe(DARK_BG);
      first.release();
      await page.addInitScript((key) => localStorage.setItem(key, 'light'), KEY);
      const second = await readBeforeBundle(page);
      expect(second.seen.rootChildren).toBe(0);
      expect(second.seen.theme).toBe('light');
      expect(second.seen.bg).toBe(LIGHT_BG);
      second.release();
    });
  });
});
