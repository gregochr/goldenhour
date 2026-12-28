import { test, expect, loginAndWaitForForecast } from './fixture.js';
import { LONG, almanac, mockAlmanac } from './almanac-helpers.js';

/**
 * Further ahead, the bottom section of the screen (docs/engineering/one-screen-plan.md O2), on the seeded fixture:
 * the "Further ahead ↓" jump at the top of This week lands on its heading, and the filter chip the reader chose is
 * remembered across a reload (`localStorage['furtherAheadFilter']`, the owner's tides habit).
 *
 * <p>The screen is read as a reader meets it: both sections are labelled regions under sticky headings, and nothing
 * here depends on which dates the fixture happens to hold, because the seeded almanac may list none under a chip.
 */
// A long mocked list: the jump can only rest the heading at the top where the page is long enough (the short list is
// covered below).
test.describe('Further ahead jump with a long list', () => {
  test('the jump scrolls the section into view and focuses its heading', async ({ page }) => {
    await mockAlmanac(page, LONG);
    await loginAndWaitForForecast(page);
    await expect(page.getByTestId('further-ahead-jump')).toBeVisible();
    const heading = page.getByTestId('further-ahead-heading');

    await page.getByTestId('further-ahead-jump').click();

    await expect(heading).toBeInViewport();
    await expect(heading).toBeFocused();
    await expect(page.getByRole('region', { name: /Further ahead/ })).toBeVisible();
    // The lens belongs to This week: past it, it is not drawn, and the heading's bar sticks at the top of the screen
    // (the shape is pinned in lens-collapse.spec.js).
    await expect(page.getByTestId('window-first-lens')).toHaveCSS('visibility', 'hidden');
    expect((await heading.boundingBox()).y).toBeLessThanOrEqual(24);
  });
});

test.describe('Further ahead', () => {
  test.beforeEach(async ({ page }) => {
    await loginAndWaitForForecast(page);
    await expect(page.getByTestId('further-ahead-jump')).toBeVisible();
  });

  test('both sections are labelled regions with their own headings, This week above Further ahead', async ({ page }) => {
    await expect(page.getByRole('region', { name: /This week/ })).toBeVisible();
    await expect(page.getByRole('heading', { level: 2, name: 'This week' })).toBeVisible();
    await expect(page.getByRole('heading', { level: 2, name: 'Further ahead · dates known in advance' })).toHaveCount(1);
    const week = await page.getByTestId('this-week').boundingBox();
    const ahead = await page.getByTestId('further-ahead').boundingBox();
    expect(ahead.y).toBeGreaterThan(week.y);
  });

  test('the chosen filter is remembered across a reload', async ({ page }) => {
    await page.getByTestId('further-ahead-jump').click();
    const chip = (id) => page.locator(`[data-testid="coming-up-chip"][data-chip="${id}"]`);
    await expect(chip('all')).toHaveAttribute('aria-pressed', 'true');

    await chip('coastal').click();
    await expect(chip('coastal')).toHaveAttribute('aria-pressed', 'true');
    expect(await page.evaluate(() => localStorage.getItem('furtherAheadFilter'))).toBe('coastal');

    await page.reload();
    await expect(page.getByTestId('further-ahead-jump')).toBeVisible();
    await page.getByTestId('further-ahead-jump').click();

    await expect(chip('coastal')).toHaveAttribute('aria-pressed', 'true');
    await expect(chip('all')).toHaveAttribute('aria-pressed', 'false');
  });

  test('a stored value that is not a chip falls back to All', async ({ page }) => {
    await page.evaluate(() => localStorage.setItem('furtherAheadFilter', 'tides-only'));
    await page.reload();
    await expect(page.getByTestId('further-ahead-jump')).toBeVisible();
    await page.getByTestId('further-ahead-jump').click();

    await expect(page.locator('[data-testid="coming-up-chip"][data-chip="all"]')).toHaveAttribute('aria-pressed', 'true');
  });
});

/**
 * The phone layout of the sticky bar with its filter chips (strip-back-plan.md, SB3): the chip row scrolls sideways in the
 * bar's second line, so the page itself must never scroll sideways, and a row reached by keyboard must rest below the bar
 * (the bar is taller on a phone, and `useLensReserve` measures it). At 390 px and at 320 px, the narrowest supported.
 */
for (const width of [390, 320]) {
  test.describe(`Further ahead at ${width} px`, () => {
    test.use({ viewport: { width, height: 800 } });

    test.beforeEach(async ({ page }) => {
      await loginAndWaitForForecast(page);
      await expect(page.getByTestId('further-ahead-jump')).toBeVisible();
      await page.getByTestId('further-ahead-jump').click();
      await expect(page.getByTestId('further-ahead-heading')).toBeFocused();
    });

    test('the page does not scroll sideways, with the chips in the bar', async ({ page }) => {
      await expect(page.getByRole('group', { name: 'Filter Further ahead by topic' })).toBeVisible();
      const { scrollWidth, innerWidth } = await page.evaluate(() => ({
        scrollWidth: document.documentElement.scrollWidth, innerWidth: window.innerWidth,
      }));
      expect(scrollWidth).toBeLessThanOrEqual(innerWidth);
    });

    test('a row reached by keyboard rests below the sticky bar', async ({ page }) => {
      const rows = page.getByTestId('coming-up-row');
      const count = await rows.count();
      test.skip(count < 3, 'the seeded almanac lists too few rows to scroll');
      const target = rows.nth(Math.min(count - 1, 6));
      await target.focus();
      await expect(target).toBeFocused();
      const bar = await page.getByTestId('further-ahead-bar').boundingBox();
      const row = await target.boundingBox();
      expect(row.y).toBeGreaterThanOrEqual(bar.y + bar.height - 1);
    });
  });
}

/**
 * A short list (owner, 2026-12-28): Further ahead is as tall as its content, so no blank screen sits above the footer. The
 * jump then lands as far down as the page scrolls, the heading in view, focused and never under the lens. A mocked almanac,
 * so the length is the same on every date.
 */
const SHORT = { count: 3, step: 20 };
/** Mostly night sky with two coastal rows: choosing Coastal shortens a list that is long under All. */
const MIXED = { count: 30, step: 3, familyOf: (i) => (i < 2 ? 'coastal' : 'night-sky') };
/** The space the footer's own margin and the shell's padding may leave after the section. */
const FOOTER_GAP = 100;

/** Where the section, its content and the footer are, in page coordinates. */
function ending(page) {
  return page.evaluate(() => {
    const section = document.getElementById('wf-further-ahead');
    const box = section.getBoundingClientRect();
    const content = Math.max(...[...section.children].map((child) => child.getBoundingClientRect().bottom));
    const footer = document.querySelector('footer').getBoundingClientRect();
    return { blank: box.bottom - content, toFooter: footer.top - box.bottom };
  });
}

/** The element is wholly in the viewport and nothing is drawn over its middle (the lens included). */
async function expectUncovered(page, testId) {
  const state = await page.getByTestId(testId).first().evaluate((el) => {
    const box = el.getBoundingClientRect();
    const hit = document.elementFromPoint(box.left + Math.min(box.width / 2, 40), box.top + box.height / 2);
    const lens = document.querySelector('[data-testid="window-first-lens"]');
    const lensDrawn = getComputedStyle(lens).visibility === 'visible';
    return {
      inside: box.top >= 0 && box.bottom <= window.innerHeight,
      onTop: el.contains(hit),
      belowLens: !lensDrawn || box.top >= lens.getBoundingClientRect().bottom - 1,
    };
  });
  expect(state).toEqual({ inside: true, onTop: true, belowLens: true });
}

for (const [width, height] of [[1280, 1400], [390, 844]]) {
  test.describe(`Further ahead with a short list at ${width} x ${height}`, () => {
    test.use({ viewport: { width, height } });

    async function open(page, options) {
      await mockAlmanac(page, options);
      await loginAndWaitForForecast(page);
      await expect(page.getByTestId('coming-up-row').first()).toBeVisible();
    }

    test('the section ends with its content and the footer follows it', async ({ page }) => {
      await open(page, SHORT);
      await expect(page.getByTestId('further-ahead')).not.toHaveAttribute('data-pending');
      const { blank, toFooter } = await ending(page);
      expect(Math.abs(blank), 'no room under the last row').toBeLessThanOrEqual(1);
      expect(toFooter, 'the footer follows the section').toBeLessThanOrEqual(FOOTER_GAP);
    });

    test('the jump leaves the heading focused, in view and not under the lens', async ({ page }) => {
      await open(page, SHORT);
      await page.getByTestId('further-ahead-jump').click();
      await expect(page.getByTestId('further-ahead-heading')).toBeFocused();
      await expect.poll(async () => (await page.getByTestId('further-ahead-heading').boundingBox()).y).toBeLessThan(height);
      await expectUncovered(page, 'further-ahead-heading');
    });

    test('a jump pressed before a short feed arrives rests at the section top, then keeps the heading in view', async ({ page }) => {
      let release;
      const held = new Promise((resolve) => { release = resolve; });
      const body = JSON.stringify(almanac(SHORT));
      await page.route('**/api/almanac*', async (route) => {
        await held;
        await route.fulfill({ status: 200, contentType: 'application/json', body });
      });
      await loginAndWaitForForecast(page);
      await page.getByTestId('further-ahead-jump').click();
      await expect(page.getByTestId('further-ahead-heading')).toBeFocused();
      await expect(page.getByTestId('further-ahead')).toHaveAttribute('data-pending', 'true');
      // The floor is what gives the room: without it the page could not scroll the section to the top.
      await expect.poll(async () => (await page.getByTestId('further-ahead-heading').boundingBox()).y).toBeLessThanOrEqual(24);
      release();
      await expect(page.getByTestId('coming-up-row')).toHaveCount(SHORT.count);
      await expect(page.getByTestId('further-ahead')).not.toHaveAttribute('data-pending');
      await expectUncovered(page, 'further-ahead-heading');
    });

    test('a filter that shortens the list keeps the chip and the heading in view', async ({ page }) => {
      await open(page, MIXED);
      await page.getByTestId('further-ahead-jump').click();
      await expect(page.getByTestId('further-ahead-heading')).toBeFocused();
      const chip = page.locator('[data-testid="coming-up-chip"][data-chip="coastal"]');
      await chip.click();
      await expect(chip).toHaveAttribute('aria-pressed', 'true');
      await expect(page.getByTestId('coming-up-row')).toHaveCount(2);
      await expect(chip).toBeInViewport({ ratio: 1 });
      await expectUncovered(page, 'further-ahead-heading');
    });
  });
}
