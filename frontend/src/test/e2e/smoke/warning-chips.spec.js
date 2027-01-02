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

const KINDS = ['WIND', 'RAIN', 'SNOW', 'ICE', 'FOG', 'THUNDERSTORM', 'LIGHTNING', 'HEAT'];
const LEVELS = ['RED', 'AMBER', 'YELLOW'];

/** Opens the Map with `count` warnings in force on every window, each the seeded warning under another name. */
async function openMany(page, size, count) {
  await page.route('**/api/warnings', async (route) => {
    const served = await (await route.fetch()).json();
    const warnings = KINDS.slice(0, count).map((kind, i) => ({
      ...served.warnings[0],
      warningId: `many-${i}`,
      level: LEVELS[i % LEVELS.length],
      weatherTypes: [kind],
      validFrom: '2000-01-01T00:00:00Z',
      validTo: '2100-01-01T00:00:00Z',
    }));
    await route.fulfill({ json: { ...served, warnings } });
  });
  await page.setViewportSize(size);
  await loginAndWaitForForecast(page);
  await openMapView(page, 2, { plain: true });
  await expect(page.getByTestId('map-warning-chip').first()).toBeVisible();
  await expect(page.locator('[data-testid="map-labels"][data-placed="true"]')).toHaveCount(1);
  await expect(page.getByTestId('wf-map-credit')).toBeVisible();
  // A peek section left open by the entry would stand where the popover is judged.
  const section = page.getByTestId('wf-map-peek-body');
  if (await section.isVisible()) await page.keyboard.press('Escape');
}

/** Draws every chip: "+N more" pressed, where it is there. */
async function showAll(page) {
  const more = page.getByTestId('map-warning-more');
  if (await more.count()) await more.click();
  await expect(more).toHaveCount(0);
}

/**
 * The open popover is inside the map, never over the credit, on top at its foot, and at least 240px tall, or the whole
 * room between the map's top and the credit where that is less.
 */
async function expectPopoverInFrame(page) {
  await expect.poll(() => page.getByTestId('map-warning-region').evaluate((el) => {
    const box = el.getBoundingClientRect();
    const pane = el.closest('.wf-map-tab').getBoundingClientRect();
    const credit = document.querySelector('[data-testid="wf-map-credit"]')
      .closest('.leaflet-control-attribution').getBoundingClientRect();
    const bottom = Math.min(pane.bottom, window.innerHeight);
    const room = credit.top - Math.max(pane.top, 0);
    if (box.top < pane.top - 1 || box.left < pane.left - 1 || box.right > pane.right + 1 || box.bottom > bottom + 1) {
      return `outside the map ${JSON.stringify({ box, pane })}`;
    }
    if (box.bottom > credit.top + 1) return `over the credit: ${box.bottom} > ${credit.top}`;
    if (box.height < Math.min(240, room) - 2) return `short: ${box.height} in ${room}`;
    const foot = document.elementFromPoint(box.left + box.width / 2, box.bottom - 4);
    return el.contains(foot) ? 'in frame' : `covered at its foot by ${foot?.outerHTML.slice(0, 120)}`;
  })).toBe('in frame');
}

test('a phone turned on its side with a popover open keeps it in the frame and off the credit', async ({ page }) => {
  test.setTimeout(90_000);
  await openMany(page, { width: 390, height: 844 }, 3);
  await page.getByTestId('map-warning-chip').first().click();
  await expectPopoverInFrame(page);
  await page.setViewportSize({ width: 844, height: 390 });
  const region = page.getByTestId('map-warning-region');
  await expect(region).toBeVisible();
  await expect.poll(() => region.evaluate((el) => [el.style.getPropertyValue('--wf-fit-room') !== '', el.style.left !== '']))
    .toEqual([true, true]);
  await expectPopoverInFrame(page);
  await expectCreditOnTop(page);
});

test('"+N more" pressed under an open popover moves it without losing the credit', async ({ page }) => {
  test.setTimeout(90_000);
  await openMany(page, { width: 900, height: 560 }, 8);
  await page.getByTestId('map-warning-chip').first().click();
  await expectPopoverInFrame(page);
  const before = await page.getByTestId('map-warning-chip').count();
  await page.getByTestId('map-warning-more').click();
  await expect(page.getByTestId('map-warning-chip')).not.toHaveCount(before);
  await expect(page.getByTestId('map-warning-region')).toBeVisible();
  await expectPopoverInFrame(page);
  await expectCreditOnTop(page);
});

for (const [width, height, count] of [[568, 320, 3], [320, 480, 3], [320, 480, 5], [375, 553, 5], [320, 568, 5]]) {
  test(`${width}x${height}, ${count} warnings: the popover keeps its height, clear of the credit`, async ({ page }) => {
    test.setTimeout(90_000);
    await openMany(page, { width, height }, count);
    await showAll(page);
    const chip = page.getByTestId('map-warning-chip').first();
    await chip.click();
    await expectPopoverInFrame(page);
    await expectCreditOnTop(page);
    await expectNoSidewaysScroll(page);
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('map-warning-region')).toHaveCount(0);
    await expect(chip).toBeFocused();
  });
}

test('on a short phone a tap outside a raised popover still closes it', async ({ page }) => {
  test.setTimeout(90_000);
  await openMany(page, { width: 320, height: 568 }, 5);
  await page.getByTestId('map-warning-chip').first().click();
  await expectPopoverInFrame(page);
  // Any bare ground or chrome the popover leaves: the header above the map is always there.
  const title = await page.locator('.wf-map-tab').boundingBox();
  await page.mouse.click(title.x + title.width / 2, Math.max(title.y - 10, 2));
  await expect(page.getByTestId('map-warning-region')).toHaveCount(0);
});

// The window list's rows carry screen-reader words, absolutely placed. If they escape the section's scroller they
// stretch the map view's `overflow: hidden` body, and bringing one into view drags the whole map under the header.
for (const size of SIZES.slice(1)) {
  test(`${size.width}: the open window list gives the map view nothing to scroll`, async ({ page }) => {
    test.setTimeout(90_000);
    await openWarned(page, size);
    // Choosing the window through the phone's pill can leave the section open: open it if it is not.
    const section = page.getByTestId('wf-map-peek-body');
    if (!(await section.isVisible())) await page.getByTestId('wf-map-peek-btn-win').click();
    await expect(section.getByTestId('wf-map-peek-win-row').first()).toBeAttached();
    // Once the sheet's slide has ended. The one pixel is the map's counts footer, which sits that much low with the
    // section closed too.
    await expect.poll(() => page.locator('.wf-map-screen-body')
      .evaluate((el) => el.scrollHeight - el.clientHeight)).toBeLessThanOrEqual(1);
  });
}
