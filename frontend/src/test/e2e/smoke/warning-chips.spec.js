import {
  test, expect, loginAndWaitForForecast, openMapView, visibleChips,
} from './fixture.js';
import { pinnedUkToday } from './pinned-clock.js';

/**
 * The Map's warning chips and the Met Office credit (docs/engineering/weather-warnings-plan.md section 18), on the
 * seeded fixture: a Yellow rain warning over the T+1 sunset and an updated Amber wind warning over the T+2 sunset.
 * What breaks if these fail: a panel stands under the chips again and hides the map, or the licence line is clipped,
 * covered or off the screen while a warning shows.
 */
const SIZES = [
  { width: 1280, height: 800 },
  { width: 390, height: 844 },
  { width: 320, height: 640 },
];

/** The UK civil date `days` after the pinned today. */
function ukDay(days) {
  const next = new Date(`${pinnedUkToday()}T12:00:00Z`);
  next.setUTCDate(next.getUTCDate() + days);
  return next.toISOString().slice(0, 10);
}

/** Chooses a day's sunset from the window pill: its menu off a phone, the peek sheet's window list on one. */
async function toSunset(page, days) {
  const target = `solar:${ukDay(days)}:SUNSET`;
  await page.getByTestId('wf-win-pill').click();
  await page.locator(`[data-testid="wf-win-row"][data-ev-id="${target}"], [data-testid="wf-map-peek-win-row"][data-ev-id="${target}"]`)
    .first().click();
}

/** Opens the Map on the warned T+1 sunset at this size, the chip drawn and the labels placed. */
async function openWarned(page, size, days = 1) {
  await page.setViewportSize(size);
  await loginAndWaitForForecast(page);
  await openMapView(page, 2, { plain: true });
  await toSunset(page, days);
  await expect(page.getByTestId('map-warning-chip').first()).toBeVisible();
  await expect(page.locator('[data-testid="map-labels"][data-placed="true"]')).toHaveCount(1);
  await expect(page.getByTestId('wf-map-credit')).toBeVisible();
}

/** The credit is whole, inside the window, unclipped and on top at its start, middle and end. */
async function expectCreditOnTop(page) {
  await expect.poll(() => page.getByTestId('wf-map-credit').evaluate((el) => {
    const box = el.getBoundingClientRect();
    const control = el.closest('.leaflet-control-attribution');
    if (box.left < 0 || box.top < 0 || box.right > window.innerWidth + 0.5 || box.bottom > window.innerHeight + 0.5) {
      return `outside ${JSON.stringify(box)}`;
    }
    if (el.scrollWidth > el.clientWidth + 1 || control.scrollHeight > control.clientHeight + 1) return 'clipped';
    const rects = [...el.querySelector('a').getClientRects()];
    const points = [
      [rects[0].left + 2, rects[0].top + rects[0].height / 2],
      [box.left + box.width / 2, rects[0].top + rects[0].height / 2],
      [rects.at(-1).right - 2, rects.at(-1).top + rects.at(-1).height / 2],
    ];
    const covered = points.filter(([x, y]) => !el.contains(document.elementFromPoint(x, y)));
    return covered.length ? `covered at ${JSON.stringify(covered)}` : 'on top';
  })).toBe('on top');
}

/** Nothing scrolls sideways. */
async function expectNoSidewaysScroll(page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
}

for (const scheme of ['dark', 'light']) {
  test.describe(`warning chips, ${scheme}`, () => {
    test.use({ colorScheme: scheme });

    for (const size of SIZES) {
      test(`${size.width}: no standing panel, the map clear under the chips, the credit on top`, async ({ page }) => {
        test.setTimeout(90_000);
        await openWarned(page, size);
        await expect(page.getByTestId('map-warning-region')).toHaveCount(0);
        await expect(page.getByTestId('warning-footer')).toHaveCount(0);
        await expect(page.getByTestId('map-warning-where')).toHaveCount(0);
        // Just below the lowest chip, at its left, the top thing is the map or one of its marks, never a panel.
        const chip = await page.getByTestId('map-warning-chip').last().boundingBox();
        const under = await page.evaluate(([x, y]) => {
          const hit = document.elementFromPoint(x, y);
          return hit?.closest('.leaflet-container, [data-testid="map-labels"]') ? 'map' : hit?.outerHTML.slice(0, 120);
        }, [chip.x + 8, chip.y + chip.height + 24]);
        expect(under).toBe('map');
        await expectNoSidewaysScroll(page);
        await expectCreditOnTop(page);

        // Open: the popover holds the full warning, inside the window; Escape closes it and focus returns.
        const first = page.getByTestId('map-warning-chip').first();
        await first.click();
        const region = page.getByTestId('map-warning-region');
        await expect(region).toBeVisible();
        const box = await region.boundingBox();
        expect(box.x).toBeGreaterThanOrEqual(0);
        expect(box.x + box.width).toBeLessThanOrEqual(size.width);
        expect(box.y + box.height).toBeLessThanOrEqual(size.height);
        await expect(region.getByTestId('map-warning-issued').first()).toContainText('Issued');
        await expectNoSidewaysScroll(page);
        await expectCreditOnTop(page);
        await page.keyboard.press('Escape');
        await expect(region).toHaveCount(0);
        await expect(first).toBeFocused();
      });
    }

    for (const size of SIZES.slice(1)) {
      test(`${size.width}: the credit stays on top with the place sheet and a peek section open`, async ({ page }) => {
        test.setTimeout(90_000);
        await openWarned(page, size);
        const section = page.getByTestId('wf-map-peek-body');
        const button = page.getByTestId('wf-map-peek-btn-win');
        // Choosing the window through the phone's pill can leave the section open: open it if it is not.
        if (!(await section.isVisible())) await button.click();
        await expect(section).toBeVisible();
        await expectCreditOnTop(page);
        await button.click();
        await expect(section).toHaveCount(0);
        await visibleChips(page).first().click();
        await expect(page.getByTestId('map-callout')).toBeVisible();
        await expectCreditOnTop(page);
        await page.getByTestId('map-sheet-more').click();
        await expectCreditOnTop(page);
      });
    }

    for (const size of [{ width: 768, height: 1024 }, { width: 1280, height: 800 }]) {
      test(`${size.width}: the credit stays on top with the docked place panel`, async ({ page }) => {
        test.setTimeout(90_000);
        await openWarned(page, size);
        await visibleChips(page).first().click();
        await expect(page.getByTestId('map-callout')).toBeVisible();
        await expectCreditOnTop(page);
        await expectNoSidewaysScroll(page);
      });
    }
  });
}

test('a window with no warning has no chip and no credit', async ({ page }) => {
  test.setTimeout(90_000);
  await openWarned(page, SIZES[0]);
  await toSunset(page, 3);
  await expect(page.getByTestId('map-warning-chip')).toHaveCount(0);
  await expect(page.getByTestId('wf-map-credit')).toHaveCount(0);
});
