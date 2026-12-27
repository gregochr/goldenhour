import {
  test, expect, loginAndWaitForForecast, openMapView, closeMapView, watchPageSettling,
} from './fixture.js';

/**
 * Screen spec D6 and P4 in a real browser: the lens belongs to This week (past it, at every width, it is hidden in place and
 * the page does not move), the phone masthead is one line, and the map view's header carries the window's light. jsdom has no
 * layout, so the heights here are the only place "no jump" and "one line" are actually measured.
 */

/** Gives the seeded reader a home for this page only (the seed has none), so the masthead is in its steady, one-line state. */
async function withHome(page) {
  await page.route(/\/api\/user\/settings$/, async (route) => {
    if (route.request().method() !== 'GET') return route.fallback();
    const response = await route.fetch();
    return route.fulfill({ response, json: { ...(await response.json()), homePostcode: 'NE66 1NG', homePlaceName: 'Alnwick' } });
  });
  await page.route(/\/api\/user\/settings\/light$/, (route) => route.fulfill({
    json: {
      label: 'Home · NE66 1NG', shortLabel: 'NE66 1NG', civilDawn: '07:11', sunrise: '07:54', sunset: '15:52', civilDusk: '16:34'
    },
  }));
}


/**
 * Plans from a region for this page only: the seed's regions have no base town, so the regions list is given one, and the
 * away light and reach answers are stubbed (nothing else is changed). Then Find picks the region, exactly as a reader would.
 */
async function goAway(page, baseName, regionName = 'Lake District') {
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
}

/** Chooses {@code regionName} in Find, which moves the origin. */
async function chooseRegion(page, regionName) {
  await page.getByTestId('window-first-search').click();
  await page.getByTestId('plan-search-input').fill(regionName);
  await page.getByRole('option', { name: new RegExp(regionName) }).first().click();
}

/** Two frames, so an effect the last scroll or focus change triggered (an observer's callback, a commit) has run. */
async function settle(page) {
  await page.evaluate(() => new Promise((resolve) => {
    requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
  }));
}

/** What the lens and Further ahead measure right now: the page's height, where Further ahead sits, and the sticky bar. */
function lensProbe(page) {
  return page.evaluate(() => {
    const lens = document.querySelector('[data-testid="window-first-lens"]');
    const further = document.getElementById('wf-further-ahead');
    const bar = document.querySelector('[data-testid="further-ahead-bar"]');
    const shell = document.querySelector('[data-testid="window-first-shell"]');
    return {
      docHeight: document.scrollingElement.scrollHeight,
      furtherTop: Math.round(further.getBoundingClientRect().top + window.scrollY),
      furtherViewportTop: further.getBoundingClientRect().top,
      lensHeight: lens.getBoundingClientRect().height,
      aheadBarTop: bar.getBoundingClientRect().top,
      barVar: shell.style.getPropertyValue('--wf-bar-h'),
      aheadTopVar: shell.style.getPropertyValue('--wf-ahead-top'),
    };
  });
}

/** Fails the test (skips, with the reason) if the seeded page is too short to scroll past This week. */
async function requireRoomToScroll(page) {
  const room = await page.evaluate(() => {
    const section = document.getElementById('wf-this-week');
    return document.documentElement.scrollHeight - window.innerHeight - (section.getBoundingClientRect().bottom + window.scrollY);
  });
  test.skip(room < 120, `the seeded forecast leaves only ${Math.round(room)}px below This week: not enough page to scroll past it`);
}

/** Scrolls (in one jump, the way a fling or the Further ahead jump does) so the end of This week is just above the viewport. */
async function scrollPastWeek(page) {
  await page.evaluate(() => {
    const section = document.getElementById('wf-this-week');
    window.scrollTo(0, window.scrollY + section.getBoundingClientRect().bottom + 40);
  });
}

/** How far the wide row's last control ends past the row's own right edge (the ☰ button's glyph box is not the control). */
function wideRowOverflow(page) {
  return page.getByTestId('window-first-mast-row-wide').evaluate((row) => {
    const edge = row.getBoundingClientRect().right;
    return Math.max(...[...row.querySelectorAll('button, [data-testid="masthead-today"]')]
      .map((el) => el.getBoundingClientRect().right - edge));
  });
}

for (const W of [360, 375, 390]) {
  test.describe(`The phone masthead and lens at ${W}`, () => {
    test.use({ viewport: { width: W, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });

    test('the masthead is one line: brand, today\'s sunrise over sunset, Find and the menu, within 52px', async ({ page }) => {
      await withHome(page);
      await loginAndWaitForForecast(page, 'pro');
      const mast = await page.getByTestId('window-first-masthead').boundingBox();
      expect(mast.height, 'the whole masthead block, rule included').toBeLessThanOrEqual(52);
      // And nothing sits above it: the banner block's empty margin is not drawn, so the lens starts right under the line.
      expect(mast.y, 'no empty banner margin above the masthead').toBeLessThanOrEqual(1);
      expect((await page.getByTestId('window-first-lens').boundingBox()).y, 'the lens starts under the masthead').toBeLessThanOrEqual(53);
      await expect(page.getByTestId('window-first-search')).toBeVisible();
      await expect(page.getByTestId('window-first-search')).toHaveAccessibleName('Find');
      await expect(page.getByTestId('masthead-menu-button')).toBeVisible();
      await expect(page.getByTestId('window-first-origin-chip')).toHaveCount(0);
      await expect(page.getByTestId('window-first-tickline')).toHaveCount(0);
      // Fell F5c: sunrise over sunset, stacked, between the wordmark and Find, inside the same 52px.
      const light = page.getByTestId('masthead-light-button');
      await expect(light).toBeVisible();
      const lb = await light.boundingBox();
      const brand = await page.getByTestId('brand-lockup').boundingBox();
      const find = await page.getByTestId('window-first-search').boundingBox();
      expect(lb.x, 'after the wordmark').toBeGreaterThanOrEqual(brand.x + brand.width - 1);
      expect(lb.x + lb.width, 'before Find').toBeLessThanOrEqual(find.x + 1);
      expect(lb.y + lb.height, 'inside the masthead').toBeLessThanOrEqual(mast.y + mast.height + 1);
      // The disclosure: opens a non-modal popover, Escape closes it, focus returns to the button.
      await light.click();
      await expect(page.getByTestId('masthead-light-popover')).toBeVisible();
      await expect(light).toHaveAttribute('aria-expanded', 'true');
      await page.keyboard.press('Escape');
      await expect(page.getByTestId('masthead-light-popover')).toHaveCount(0);
      await expect(light).toBeFocused();
      // Find is one tap away, and opens the search dialog.
      await page.getByTestId('window-first-search').click();
      await expect(page.getByRole('dialog')).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth), 'no horizontal scroll').toBeLessThanOrEqual(W);
    });

    test('with no postcode saved "Set a postcode" sits in the row itself, adds no line, and Find is still there', async ({ page }) => {
      await loginAndWaitForForecast(page, 'pro');
      const nudge = page.getByTestId('masthead-set-postcode');
      await expect(nudge).toBeVisible();
      expect((await page.getByTestId('window-first-masthead').boundingBox()).height, 'no extra line').toBeLessThanOrEqual(52);
      await expect(page.getByTestId('window-first-mast-row').getByTestId('masthead-set-postcode')).toBeVisible();
      await expect(page.getByTestId('window-first-mast-row').getByTestId('window-first-search')).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth), 'no horizontal scroll').toBeLessThanOrEqual(W);
    });

    test('scrolling past This week hides the lens in place, and nothing in the page moves', async ({ page }) => {
      test.setTimeout(60_000);
      const { settled } = watchPageSettling(page);
      await loginAndWaitForForecast(page, 'pro');
      await requireRoomToScroll(page);
      const lens = page.getByTestId('window-first-lens');
      await expect(lens).toHaveCSS('visibility', 'visible');
      await settled();
      const before = await lensProbe(page);
      await scrollPastWeek(page);
      await expect(lens).toHaveCSS('visibility', 'hidden');
      await expect(lens).toHaveAttribute('inert', '');
      const after = await lensProbe(page);
      // `visibility` keeps the sticky slot: the document is exactly as tall as it was and the section below has not moved.
      expect(after.docHeight).toBe(before.docHeight);
      expect(after.furtherTop).toBe(before.furtherTop);
      expect(after.lensHeight, 'the box is the same box').toBeCloseTo(before.lensHeight, 0);
      // This week reads the shared variables, which keep the FULL lens; Further ahead's bar sits at the top without it.
      expect(after.barVar).toBe(before.barVar);
      expect(after.aheadTopVar).toBe('0px');
      expect(Math.abs(after.aheadBarTop), 'Further ahead\'s bar sticks at top: 0').toBeLessThanOrEqual(1);
      // Back at the top the lens is there again, whole.
      await page.evaluate(() => window.scrollTo(0, 0));
      await expect(lens).toHaveCSS('visibility', 'visible');
      await expect(lens).not.toHaveAttribute('inert');
      expect(Math.abs((await lens.boundingBox()).height - before.lensHeight)).toBeLessThanOrEqual(1);
    });

    test('the lens stays drawn under a keyboard-focused chip, and goes on the blur', async ({ page }) => {
      await loginAndWaitForForecast(page, 'pro');
      // The phone's lens is two disclosure buttons (Fell F5d), not segmented chips.
      const chip = page.getByTestId('window-first-lens-tiers-trigger');
      await requireRoomToScroll(page);
      await chip.focus();
      await scrollPastWeek(page);
      await settle(page);
      await expect(page.getByTestId('window-first-lens')).toHaveCSS('visibility', 'visible');
      await chip.blur();
      await expect(page.getByTestId('window-first-lens')).toHaveCSS('visibility', 'hidden');
    });

    test('a TAPPED chip (Android focuses it and a touch scroll never blurs it) does not hold the lens: focus moves to Further ahead', async ({ page }) => {
      await loginAndWaitForForecast(page, 'pro');
      await requireRoomToScroll(page);
      // A real pointer press: focus lands on the chip without :focus-visible.
      await page.getByTestId('window-first-lens-floors-trigger').click();
      await scrollPastWeek(page);
      await settle(page);
      await expect(page.getByTestId('window-first-lens')).toHaveCSS('visibility', 'hidden');
      // Focus was moved to Further ahead's heading, never left in the inert lens or on <body>.
      await expect(page.getByTestId('further-ahead-heading')).toBeFocused();
    });

    test('the real Further ahead jump lands with no lens and no gap: the section at the top, its bar and heading right there', async ({ page }) => {
      await loginAndWaitForForecast(page, 'pro');
      await requireRoomToScroll(page);
      await page.getByTestId('further-ahead-jump').click();
      await expect(page.getByTestId('further-ahead-heading')).toBeFocused();
      await settle(page);
      await expect(page.getByTestId('window-first-lens')).toHaveCSS('visibility', 'hidden');
      const probe = await lensProbe(page);
      expect(Math.abs(probe.aheadBarTop), 'the bar is at top: 0').toBeLessThanOrEqual(1);
      // No blank, lens-sized slot above the heading with the tail of This week showing in it.
      expect(Math.abs(probe.furtherViewportTop), 'the section starts at the top').toBeLessThanOrEqual(2);
      const heading = await page.getByTestId('further-ahead-heading').boundingBox();
      expect(heading.y, 'the heading is in the first line of the screen').toBeLessThanOrEqual(24);
    });

    test('a jump pressed before the feed arrives still lands at the section top once the rows and chips are drawn', async ({ page }) => {
      // The almanac is held until after the jump. The phone bar's chip row is its own line, so a bar that grew when the
      // feed landed made scroll anchoring move the page, and the section's top went off the screen.
      let release;
      const held = new Promise((resolve) => { release = resolve; });
      await page.route(/\/api\/almanac/, async (route) => {
        await held;
        await route.continue();
      });
      await loginAndWaitForForecast(page, 'pro');
      await requireRoomToScroll(page);
      await page.getByTestId('further-ahead-jump').click();
      await expect(page.getByTestId('further-ahead-heading')).toBeFocused();
      await expect(page.getByTestId('coming-up-loading')).toBeVisible();
      const loadingBar = (await page.getByTestId('further-ahead-bar').boundingBox()).height;
      release();
      await expect(page.getByTestId('coming-up-chips')).toBeVisible();
      await settle(page);
      const probe = await lensProbe(page);
      expect(Math.abs(probe.furtherViewportTop), 'the section starts at the top').toBeLessThanOrEqual(2);
      const listedBar = (await page.getByTestId('further-ahead-bar').boundingBox()).height;
      expect(Math.abs(listedBar - loadingBar), 'the bar does not grow when the chips arrive').toBeLessThanOrEqual(1);
    });

    test('the This week jump from Further ahead lands with its heading BELOW the lens, which has come back', async ({ page }) => {
      await loginAndWaitForForecast(page, 'pro');
      await requireRoomToScroll(page);
      await page.getByTestId('further-ahead-jump').click();
      await settle(page);
      await expect(page.getByTestId('window-first-lens')).toHaveCSS('visibility', 'hidden');
      // `focusSectionHeading(THIS_WEEK_HEADING_ID)`'s move, made directly: scroll the section to the top and focus its heading.
      // The only door that calls it is a Further ahead entry's "plan" action (`goToPlan`), which exists only for entries
      // that carry one, and the seeded almanac is not guaranteed to hold one. (The masthead and the strip never call it.)
      // What is under test is the CSS landing (`scroll-margin-top` reading the shared full-lens variables), which is the same.
      await page.evaluate(() => {
        const heading = document.getElementById('wf-this-week-h');
        heading.closest('section').scrollIntoView({ block: 'start' });
        heading.focus({ preventScroll: true });
      });
      await settle(page);
      const lens = page.getByTestId('window-first-lens');
      await expect(lens).toHaveCSS('visibility', 'visible');
      const lensBox = await lens.boundingBox();
      const heading = await page.locator('#wf-this-week-h').boundingBox();
      expect(heading.y, 'WCAG 2.4.11: the focused heading is not under the lens').toBeGreaterThanOrEqual(lensBox.y + lensBox.height - 1);
    });
  });
}

for (const [name, viewport] of [['tablet', { width: 768, height: 1024 }], ['desktop', { width: 1280, height: 800 }]]) {
  test.describe(`The lens belongs to This week at ${name}`, () => {
    test.use({ viewport });

    test('is hidden in place past This week, and drawn again on the way back', async ({ page }) => {
      const { settled } = watchPageSettling(page);
      await loginAndWaitForForecast(page, 'pro');
      await requireRoomToScroll(page);
      const lens = page.getByTestId('window-first-lens');
      await settled();
      const before = await lensProbe(page);
      await scrollPastWeek(page);
      await expect(lens).toHaveCSS('visibility', 'hidden');
      const after = await lensProbe(page);
      expect(after.docHeight).toBe(before.docHeight);
      expect(after.furtherTop).toBe(before.furtherTop);
      expect(after.barVar).toBe(before.barVar);
      expect(Math.abs(after.aheadBarTop)).toBeLessThanOrEqual(1);
      await expect(page.getByTestId('window-first-lens-summary')).toHaveCount(0);
      await expect(page.getByTestId('window-first-lens-spacer')).toHaveCount(0);
      await page.evaluate(() => window.scrollTo(0, 0));
      await expect(lens).toHaveCSS('visibility', 'visible');
    });
  });
}

for (const W of [320, 390]) {
  test.describe(`The phone masthead is at most 52px tall at ${W}`, () => {
    test.use({ viewport: { width: W, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });

    test('with a home saved, and with none', async ({ page }) => {
      await withHome(page);
      await loginAndWaitForForecast(page, 'pro');
      expect((await page.getByTestId('window-first-masthead').boundingBox()).height).toBeLessThanOrEqual(52);
      await expect(page.getByTestId('masthead-light-button')).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth), 'no horizontal scroll').toBeLessThanOrEqual(W);
    });
  });
}

test.describe('The desktop masthead: Today, then the sunrise and sunset, on one line with the Find and Ask fields', () => {
  for (const width of [1024, 1280, 1440]) {
    test(`${width}px: a statement, not a control, and the row does not wrap`, async ({ page }) => {
      await page.setViewportSize({ width, height: 800 });
      await withHome(page);
      await loginAndWaitForForecast(page, 'pro');
      const today = page.getByTestId('masthead-today');
      await expect(today).toBeVisible();
      await expect(page.getByTestId('masthead-today-label')).toHaveText('Today');
      await expect(page.getByTestId('masthead-sunrise')).toBeVisible();
      await expect(page.getByTestId('masthead-sunset')).toBeVisible();
      expect(await today.locator('button').count(), 'the desktop "Today" is never a control').toBe(0);
      await expect(page.getByTestId('window-first-search')).toHaveClass(/wf-findfield/);
      // Ask keeps its LABELLED field (not the 34px button) whenever a desktop row has room; Find gives way first.
      const askBox = await page.getByTestId('masthead-ask-room').boundingBox();
      expect(askBox.width, 'Ask keeps at least 260px').toBeGreaterThanOrEqual(259);
      const askLabel = await page.getByTestId('masthead-ask-room').locator('.wf-askf-q').boundingBox();
      expect(askLabel.width, 'the Ask label is drawn, not clipped').toBeGreaterThan(40);
      const row = await page.getByTestId('window-first-mast-row-wide').boundingBox();
      expect(row.height, 'one line, not two').toBeLessThanOrEqual(60);
      const strip = await today.boundingBox();
      expect(strip.height, 'the strip does not wrap').toBeLessThanOrEqual(26);
      expect(await wideRowOverflow(page), 'nothing overflows the row').toBeLessThanOrEqual(1);
      const find = await page.getByTestId('window-first-search').boundingBox();
      expect(find.x, 'Find is after the strip').toBeGreaterThanOrEqual(strip.x + strip.width - 1);
      expect(await page.evaluate(() => document.documentElement.scrollWidth), 'no horizontal scroll').toBeLessThanOrEqual(width);
    });
  }
});

test.describe('An away origin is named in the header and never overflows it', () => {
  const LONG = "St Mary's Lighthouse, Whitley Bay";
  for (const width of [640, 768, 1024, 1440]) {
    test(`${width}px: "Today at <long place>" is visible, capped, and the row holds`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await withHome(page);
      await goAway(page, LONG);
      await loginAndWaitForForecast(page, 'pro');
      await chooseRegion(page, 'Lake District');
      const label = page.getByTestId('masthead-today-label');
      await expect(label).toBeVisible();
      await expect(label).toHaveText(`Today at ${LONG}`);
      expect((await label.boundingBox()).width, 'capped').toBeLessThanOrEqual(241);
      expect((await page.getByTestId('window-first-mast-row-wide').boundingBox()).height, 'one line').toBeLessThanOrEqual(60);
      expect(await wideRowOverflow(page), 'nothing overflows the row').toBeLessThanOrEqual(1);
    });
  }

  for (const width of [390, 320]) {
    test(`${width}px phone: the place is named in the button and the row stays within 52px`, async ({ browser }) => {
      const context = await browser.newContext({ viewport: { width, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
      const page = await context.newPage();
      await withHome(page);
      await goAway(page, LONG);
      await loginAndWaitForForecast(page, 'pro');
      await chooseRegion(page, 'Lake District');
      await expect(page.getByTestId('masthead-today-away')).toHaveText(`At ${LONG}`);
      expect((await page.getByTestId('window-first-masthead').boundingBox()).height).toBeLessThanOrEqual(52);
      // The masthead's own row holds (the stubbed away lens below it is not this test's subject).
      const rowFits = await page.getByTestId('window-first-mast-row')
        .evaluate((el) => [...el.children].every((c) => c.getBoundingClientRect().right <= el.getBoundingClientRect().right + 1));
      expect(rowFits, 'the masthead row holds').toBe(true);
      await context.close();
    });
  }
});

test.describe('The 640-809px band keeps the masthead on one line', () => {
  for (const width of [640, 700, 768, 809]) {
    test(`${width}px: the row does not wrap, and the labels are read rather than drawn`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await withHome(page);
      await loginAndWaitForForecast(page, 'pro');
      expect((await page.getByTestId('window-first-mast-row-wide').boundingBox()).height, 'one line').toBeLessThanOrEqual(60);
      expect(await wideRowOverflow(page), 'nothing overflows the row').toBeLessThanOrEqual(1);
      await expect(page.getByTestId('masthead-sunrise')).toBeVisible();
    });
  }
});

test.describe('The map view pull-down carries the light', () => {
  test('a window opened from a card names its blue and golden hour in the window menu, from the served score rows', async ({ page }) => {
    test.setTimeout(90_000);
    await page.setViewportSize({ width: 1280, height: 800 });
    await loginAndWaitForForecast(page, 'pro');
    // Not "the third card": which windows are served, and which have a score row with a light time, depends on the date the
    // suite runs. Open each visible card in turn and keep the first whose menu names its light (Fell F5e: the light left
    // the header for the top of the window menu, outside the listbox).
    const count = await page.getByTestId('wf-heat-card').filter({ visible: true }).count();
    let found = false;
    for (let index = 0; index < Math.min(count, 8) && !found; index += 1) {
      await openMapView(page, index);
      await page.getByTestId('wf-win-pill').click();
      found = await page.getByTestId('wf-pulldown-light-golden').isVisible();
      if (!found) await closeMapView(page);
    }
    test.skip(!found, 'no visible window in the seeded forecast has a served light row');
    await expect(page.getByTestId('wf-pulldown-light-golden')).toHaveText(/^Golden hour \d\d:\d\d.\d\d:\d\d/);
    await expect(page.getByTestId('wf-pulldown-light-blue')).toHaveText(/^Blue hour \d\d:\d\d.\d\d:\d\d/);
    await expect(page.getByTestId('wf-win-listbox').getByTestId('wf-pulldown')).toHaveCount(0);
    await expect(page.getByTestId('map-screen-header').getByTestId('map-screen-light-golden')).toHaveCount(0);
    // The golden hour's name is in the sun colour (--color-sun); the blue hour's is not.
    const colours = await page.getByTestId('wf-pulldown').evaluate((el) => ({
      golden: getComputedStyle(el.querySelector('[data-testid="wf-pulldown-light-golden"] .wf-pd-light-name')).color,
      blue: getComputedStyle(el.querySelector('[data-testid="wf-pulldown-light-blue"] .wf-pd-light-name')).color,
    }));
    expect(colours.golden).toBe('rgb(242, 169, 75)');
    expect(colours.blue).not.toBe(colours.golden);
    await closeMapView(page);
  });
});
