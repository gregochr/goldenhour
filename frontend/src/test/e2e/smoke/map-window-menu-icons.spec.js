import { test, expect, loginAndWaitForForecast, openMapView } from './fixture.js';
import { pinnedUkToday } from './pinned-clock.js';

/**
 * The window menu's topic icons (ux-findings-plan.md F8): every icon stays in its own box inside its row's cell and
 * the menu, and the score column sits at the same x on every row whatever a row's icon count. Each row is its own grid,
 * so only a real browser can see either. Widths: 768 and 1280 draw the dropdown; 320 and 390 open the phone sheet,
 * whose rows carry no topic icons (only the High-water row's drawn wave), which is checked instead.
 *
 * <p>The served briefing is shaped, because the seeded fixture's topics follow the calendar: rows get 0 to 6 topic
 * channels, a sunset-aligned big-seas day adds the wave (so one row has a wave and two icons), one day is a daylight
 * High water, and one stored astro night adds a night row.
 */
const CHANNELS = [
  [], ['SPRING_TIDE'], ['SPRING_TIDE', 'SNOW_FRESH'], ['SPRING_TIDE', 'SNOW_FRESH', 'AURORA'],
  ['SPRING_TIDE', 'SNOW_FRESH', 'AURORA', 'NLC', 'ECLIPSE', 'MIST'],
];

/** `YYYY-MM-DD` `days` after `date`. */
function plusDays(date, days) {
  const at = new Date(`${date}T12:00:00Z`);
  at.setUTCDate(at.getUTCDate() + days);
  return at.toISOString().slice(0, 10);
}

async function shape(page) {
  const today = pinnedUkToday();
  const highWaterDay = plusDays(today, 2);
  await page.route(/\/api\/briefing(\?.*)?$/, async (route) => {
    const res = await route.fetch();
    const json = await res.json();
    let i = 0;
    for (const day of json.days) {
      if (day.date < today) continue;
      for (const summary of day.eventSummaries) {
        if (!summary.window) continue;
        // Today's sunset (the second future window) gets two channels, so with the wave it holds three icons.
        const types = CHANNELS[[0, 2, 3, 1, 4][i % CHANNELS.length]];
        summary.window.badges = types.map((type) => ({ type, label: type, detail: null }));
        i += 1;
      }
    }
    json.bigSeas = json.days.filter((day) => day.date >= today).map((day) => ({
      date: day.date,
      windowStart: `${day.date}T00:00:00`,
      windowEnd: `${day.date}T23:59:00`,
      hwTime: `${day.date}T12:00:00`,
      waveHeightM: 3,
      structures: [],
      ...(day.date === highWaterDay ? { daylightHighWater: true } : { alignedEvent: 'SUNSET' }),
    }));
    await route.fulfill({ response: res, json });
  });
  await page.route('**/api/astro/conditions/available-dates', (route) => route.fulfill({ json: [plusDays(today, 1)] }));
  await page.route(/\/api\/astro\/conditions\?/, (route) => route.fulfill({ json: [] }));
}

/**
 * The menu's rows: each option's cells and, per drawn icon, its box. An icon is the drawn wave (an `svg`) or one glyph of
 * the cell's text, measured directly rather than through the element that holds it, so the check does not depend on
 * how the cell is marked up.
 */
function measureMenu(page) {
  return page.getByTestId('wf-win-menu').evaluate((menu) => {
    const box = (el) => {
      const r = el.getBoundingClientRect();
      return { left: r.left, right: r.right, width: r.width };
    };
    const icons = (cell) => {
      const out = [...cell.querySelectorAll('svg')].map(box);
      const segmenter = new Intl.Segmenter();
      const walker = document.createTreeWalker(cell, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        for (const { segment, index } of segmenter.segment(node.data)) {
          const range = document.createRange();
          range.setStart(node, index);
          range.setEnd(node, index + segment.length);
          const r = range.getBoundingClientRect();
          out.push({ left: r.left, right: r.right, width: r.width });
        }
      }
      return out.sort((a, b) => a.left - b.left);
    };
    return {
      menu: box(menu),
      menuOverflow: menu.scrollWidth - menu.clientWidth,
      rows: [...menu.querySelectorAll('[role="option"]')].map((row) => {
        const cell = row.querySelector('.wf-win-row-topics');
        const score = row.querySelector('.wf-win-row-score');
        return {
          id: row.getAttribute('data-ev-id'),
          past: row.getAttribute('data-past') === 'true',
          overflow: row.scrollWidth - row.clientWidth,
          height: Math.round(row.getBoundingClientRect().height),
          score: score && box(score),
          // A word row (a night's included) draws its verdict's shape, a past row a swatch.
          scored: Boolean(score?.querySelector('i, .wf-rmark[data-mark]')),
          cell: cell && box(cell),
          icons: cell ? icons(cell) : [],
          pending: Boolean(row.querySelector('[data-testid="wf-clock-held"]')),
        };
      }),
    };
  });
}

/** Every icon in its own box, the box in the cell and the menu; the score column in one place. */
function expectTidy({ menu, menuOverflow, rows }) {
  const inside = (a, b) => a.left >= b.left - 0.5 && a.right <= b.right + 0.5;
  const bad = [];
  for (const row of rows) {
    row.icons.forEach((icon, index) => {
      if (!inside(icon, row.cell)) bad.push(`${row.id}: icon ${index} leaves its cell`);
      if (!inside(icon, menu)) bad.push(`${row.id}: icon ${index} leaves the menu`);
      if (index > 0 && icon.left - row.icons[index - 1].right < 1) {
        bad.push(`${row.id}: icons ${index - 1} and ${index} touch or overlap`);
      }
    });
    if (row.overflow > 0) bad.push(`${row.id}: the row overflows by ${row.overflow}px`);
  }
  expect.soft(bad, 'icons').toEqual([]);
  expect(menuOverflow, 'the menu has no sideways overflow').toBeLessThanOrEqual(0);
  const scores = rows.filter((row) => row.score);
  const rights = scores.map((row) => row.score.right);
  expect(Math.max(...rights) - Math.min(...rights), 'the score column ends at one x on every row').toBeLessThan(0.5);
  const lefts = scores.filter((row) => row.scored).map((row) => row.score.left);
  expect(lefts.length, 'more than one scored row to compare').toBeGreaterThan(1);
  expect(Math.max(...lefts) - Math.min(...lefts), 'scored rows start at one x').toBeLessThan(0.5);
}

for (const viewport of [{ width: 768, height: 900 }, { width: 1280, height: 900 }]) {
  test.describe(`Window menu topic icons at ${viewport.width}`, () => {
    test.use({ viewport });

    test('no icon overlaps or leaves its cell, and the score column does not move', async ({ page }) => {
      test.setTimeout(60_000);
      let release;
      const held = new Promise((resolve) => { release = resolve; });
      // The reader's base light is held, so the rows are first measured while their times are still to come.
      await page.route('**/api/user/settings/light**', async (route) => {
        await held;
        await route.continue();
      });
      await shape(page);
      await loginAndWaitForForecast(page);
      // A card that names no place: with a place open the rows print its own times, and none is ever pending.
      await openMapView(page);
      await expect(page.getByTestId('map-callout')).toHaveCount(0);
      await page.getByTestId('wf-win-pill').click();
      await expect(page.getByTestId('wf-win-menu')).toBeVisible();

      const pending = await measureMenu(page);
      expect(pending.rows.some((row) => row.pending), 'a row whose time is still loading').toBe(true);
      expectTidy(pending);
      release();
      await expect(page.getByTestId('wf-clock-held')).toHaveCount(0);

      const settled = await measureMenu(page);

      // The shaped fixture really has the rows the claim is about.
      expect(settled.rows.some((row) => row.icons.length === 3), 'a wave and two icons').toBe(true);
      expect(settled.rows.some((row) => row.icons.length >= 6), 'every channel').toBe(true);
      expect(settled.rows.some((row) => !row.past && row.icons.length === 0), 'a row with no icon').toBe(true);
      expect(settled.rows.some((row) => row.past), 'a past row').toBe(true);
      expect(settled.rows.some((row) => row.id.startsWith('hw:')), 'the High-water row').toBe(true);
      expect(settled.rows.some((row) => row.id.startsWith('astro:')), 'a night row').toBe(true);
      expectTidy(settled);

      // The Load row and the drilldown row keep their own columns.
      for (const selector of ['.wf-win-load', '.wf-win-more']) {
        const row = page.locator(`[data-testid="wf-win-menu"] ${selector}`);
        await expect(row).toHaveCount(1);
        expect(await row.evaluate((el) => el.scrollWidth - el.clientWidth), selector).toBeLessThanOrEqual(0);
      }
      expect(Math.round(settled.menu.width), 'the menu is no wider than the control').toBe(504);
    });
  });
}

for (const viewport of [{ width: 320, height: 640 }, { width: 390, height: 844 }]) {
  test.describe(`Window rows on a phone at ${viewport.width}`, () => {
    test.use({ viewport });

    test('the High-water wave stays in its cell and no row overflows', async ({ page }) => {
      test.setTimeout(60_000);
      await shape(page);
      await loginAndWaitForForecast(page);
      await openMapView(page, 0, { plain: true });
      if (!(await page.getByTestId('wf-map-peek-windows').isVisible())) {
        await page.getByTestId('wf-map-peek-btn-win').click();
      }
      await expect(page.getByTestId('wf-map-peek-windows')).toBeVisible();
      const hw = page.locator('[data-testid="wf-map-peek-wr-hw"]').first();
      await expect(hw).toBeAttached();
      const out = await page.getByTestId('wf-map-peek-windows').evaluate((list) => {
        const rows = [...list.querySelectorAll('[data-testid="wf-map-peek-win-row"]')];
        const wave = list.querySelector('[data-testid="wf-map-peek-wr-hw"] svg').getBoundingClientRect();
        const cell = list.querySelector('[data-testid="wf-map-peek-wr-hw"]').getBoundingClientRect();
        return {
          overflowing: rows.filter((row) => row.scrollWidth > row.clientWidth + 1).map((row) => row.getAttribute('data-ev-id')),
          waveInside: wave.left >= cell.left - 0.5 && wave.right <= cell.right + 0.5 && cell.right <= window.innerWidth + 0.5,
        };
      });
      expect(out.overflowing).toEqual([]);
      expect(out.waveInside).toBe(true);
    });
  });
}
