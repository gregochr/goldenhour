import { test, expect, loginAndWaitForForecast, openMapView, openMenu } from './fixture.js';

/**
 * Fell F5i, the edge states sweep (docs/engineering/fell-restyle-plan.md "F5i"; drawings §C, §D, §K) in a real browser:
 *
 *  - owner bug 2026-12-16: the Lite aurora popover was hidden under the 52px masthead on a phone; its top must sit at or
 *    below the masthead's bottom at 390 and 320;
 *  - the Ask upsell is the same sheet shape and stands clear of the Ask bar;
 *  - the passed sunrise ("Sunrise, 08:22, Gone"), the quiet fold and the filled sentence-case Pro pill are drawn, not just
 *    styled in a stylesheet nobody applies;
 *  - the one screen, its ☰ menu and the map at 320 and 768 have no horizontal overflow and no box outside the viewport.
 */

/** A level-only alert, as `GET /api/aurora/alert` serves a Lite reader during a real forecast alert. */
const LITE_ALERT = {
  level: 'MODERATE', active: true, triggerType: 'forecast', allOvercast: false, currentNightDate: null, currentNightEndsAt: null,
};

/**
 * Runs in the page: every visible box that leaves the viewport sideways outside a deliberate horizontal scroller, and the
 * document's own scroll width. Leaflet's panes and the label layer overhang by design.
 *
 * @param {number} W the emulated width
 * @returns {{doc: number, boxes: string[]}}
 */
function measureInPage(W) {
  const name = (el) => `${el.getAttribute('data-testid') || el.tagName.toLowerCase()}${typeof el.className === 'string' && el.className.trim() ? `.${el.className.trim().split(/\s+/)[0]}` : ''}`;
  const skip = (el) => el.closest('.leaflet-pane, .leaflet-container, [data-testid="map-labels"]');
  const inScroller = (el) => {
    for (let p = el.parentElement; p; p = p.parentElement) {
      if (['auto', 'scroll'].includes(getComputedStyle(p).overflowX)) return true;
    }
    return false;
  };
  const boxes = [];
  for (const el of document.body.querySelectorAll('*')) {
    if (skip(el) || !el.checkVisibility()) continue;
    const r = el.getBoundingClientRect();
    if (r.width <= 1 || r.height <= 1) continue;
    if ((r.left < -0.5 || r.right > W + 0.5) && !inScroller(el)) boxes.push(`${name(el)} ${r.left.toFixed(0)}..${r.right.toFixed(0)}`);
  }
  return { doc: document.documentElement.scrollWidth, boxes };
}

for (const W of [390, 320]) {
  test.describe(`Lite phone at ${W}`, () => {
    test.use({ viewport: { width: W, height: 800 }, isMobile: true, hasTouch: true });

    test('the aurora popover clears the masthead and the Ask bar, and the alert words stay readable', async ({ page }) => {
      await page.route(/\/api\/aurora\/alert$/, (route) => route.fulfill({ json: LITE_ALERT }));
      await loginAndWaitForForecast(page, 'lite');
      await expect(page.getByTestId('aurora-banner')).toBeVisible();
      // The strip wraps: the alert's own headline is no longer squeezed to an ellipsis by the door beside it.
      const head = page.getByTestId('aurora-banner-strip-headline');
      const headBox = await head.boundingBox();
      expect(headBox.width, 'the alert words have room (a squeezed one read "Moderat…")').toBeGreaterThan(100);
      const lines = await head.evaluate((el) => Math.round(el.getBoundingClientRect().height / parseFloat(getComputedStyle(el).lineHeight)));
      expect(lines, 'the headline wraps to at most two lines').toBeLessThanOrEqual(2);
      expect(await head.evaluate((el) => el.scrollWidth <= el.clientWidth + 1), 'the headline is not clipped').toBe(true);

      await page.getByTestId('aurora-banner-upsell-trigger').click();
      const popover = page.getByTestId('aurora-banner-upsell-popover');
      await expect(popover).toBeVisible();
      const masthead = await page.getByTestId('window-first-masthead').boundingBox();
      const box = await popover.boundingBox();
      expect(box.y, 'popover top is at or below the masthead bottom').toBeGreaterThanOrEqual(masthead.y + masthead.height);
      const bar = await page.getByTestId('ask-bar').boundingBox();
      expect(box.y + box.height, 'popover stands above the Ask bar').toBeLessThanOrEqual(bar.y);
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(W);
      // Escape closes it, as every door does.
      await page.keyboard.press('Escape');
      await expect(popover).toBeHidden();
    });

    test('the Ask upsell is the same sheet, above the bar', async ({ page }) => {
      await loginAndWaitForForecast(page, 'lite');
      await page.getByTestId('ask-bar').click();
      const sheet = page.locator('.wf-ask-upsell-pop');
      await expect(sheet).toBeVisible();
      const box = await sheet.boundingBox();
      const bar = await page.getByTestId('ask-bar').boundingBox();
      expect(box.y + box.height).toBeLessThanOrEqual(bar.y);
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(W);
    });

    test('a Pro pill is filled, sentence case and has no outline', async ({ page }) => {
      await loginAndWaitForForecast(page, 'lite');
      const pill = page.locator('.wf-lens-pro').first();
      await expect(pill).toBeVisible();
      await expect(pill).toHaveText('Pro');
      const style = await pill.evaluate((el) => {
        const cs = getComputedStyle(el);
        return { bg: cs.backgroundColor, border: cs.borderTopWidth, transform: cs.textTransform };
      });
      expect(style.transform).toBe('none');
      expect(style.border).toBe('0px');
      expect(style.bg, 'a filled pill').not.toMatch(/rgba\(0, 0, 0, 0\)|transparent/);
    });
  });
}

test.describe('Lite phone, short viewport (320 x 568)', () => {
  test.use({ viewport: { width: 320, height: 568 }, isMobile: true, hasTouch: true });

  test('after scrolling into This week the open aurora sheet paints over the sticky lens bar', async ({ page }) => {
    await page.route(/\/api\/aurora\/alert$/, (route) => route.fulfill({ json: LITE_ALERT }));
    await loginAndWaitForForecast(page, 'lite');
    await expect(page.getByTestId('aurora-banner')).toBeVisible();
    // Past the banner and the masthead, so the lens bar is stuck at the top of the viewport.
    await page.getByTestId('wf-heat-card').first().scrollIntoViewIfNeeded();
    await page.evaluate(() => window.scrollBy(0, 400));
    const lens = await page.getByTestId('window-first-lens').boundingBox();
    expect(lens.y, 'the lens bar is stuck at the top').toBeLessThanOrEqual(1);
    // The banner is scrolled away: the door's trigger is reached by the keyboard, as a reader would after Shift+Tab.
    await page.getByTestId('aurora-banner-upsell-trigger').focus();
    await page.keyboard.press('Enter');
    const sheet = page.getByTestId('aurora-banner-upsell-popover');
    await expect(sheet).toBeVisible();
    const box = await sheet.boundingBox();
    const lensNow = await page.getByTestId('window-first-lens').boundingBox();
    expect(box.y, 'the sheet top is at or below the lens bar bottom').toBeGreaterThanOrEqual(lensNow.y + lensNow.height);
    const heading = await page.getByTestId('aurora-banner-upsell-heading').boundingBox();
    const hit = await page.evaluate(({ x, y }) => {
      const el = document.elementFromPoint(x, y);
      return Boolean(el && el.closest('[data-testid="aurora-banner-upsell-popover"]'));
    }, { x: heading.x + heading.width / 2, y: heading.y + heading.height / 2 });
    expect(hit, 'the sheet heading is the element under its own centre').toBe(true);
  });
});

for (const role of ['lite', 'pro']) {
  test.describe(`${role} masthead at 768`, () => {
    test.use({ viewport: { width: 768, height: 900 } });

    test('Find and the folded Ask do not overlap', async ({ page }) => {
      await loginAndWaitForForecast(page, role);
      const find = await page.locator('.wf-findfield').boundingBox();
      const ask = await page.getByTestId('ask-field').boundingBox();
      expect(find.x + find.width, 'Find ends before Ask begins').toBeLessThanOrEqual(ask.x + 0.5);
      expect(ask.x + ask.width).toBeLessThanOrEqual(768);
      if (role === 'lite') {
        await expect(page.getByTestId('ask-field-upsell')).toBeHidden();
        // Still the upsell's trigger: pressing it opens the worded upsell.
        await page.getByTestId('ask-field').click();
        await expect(page.locator('.wf-ask-upsell-pop')).toBeVisible();
      }
    });
  });
}

test.describe('This week, edge states at 390', () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

  test('a passed sunrise is a small filled card reading "Sunrise, Gone"', async ({ page }) => {
    await loginAndWaitForForecast(page, 'pro');
    const gone = page.getByTestId('wf-heat-gone').first();
    await expect(gone).toBeVisible();
    await expect(gone).toHaveText(/^Sunrise(, \d\d:\d\d)?, Gone$/);
    const style = await gone.evaluate((el) => {
      const cs = getComputedStyle(el);
      return { bg: cs.backgroundColor, border: cs.borderTopWidth, height: el.getBoundingClientRect().height };
    });
    expect(style.bg).not.toMatch(/rgba\(0, 0, 0, 0\)/);
    expect(style.border).toBe('0px');
    expect(style.height, 'a card that never sets its row\'s height').toBeLessThan(140);
  });

  test('a quiet day folds to a filled bar, 44px or more, with no dashed border', async ({ page }) => {
    await page.route(/\/api\/briefing(\?.*)?$/, async (route) => {
      const res = await route.fetch();
      const json = await res.json();
      json.days.forEach((day, index) => day.eventSummaries.forEach((es) => {
        if (es.window && index !== 1) es.window.bestRating = 2;
      }));
      await route.fulfill({ response: res, json });
    });
    await loginAndWaitForForecast(page, 'pro');
    const fold = page.getByTestId('wf-quiet-fold').first();
    await expect(fold).toBeVisible();
    const style = await fold.evaluate((el) => {
      const cs = getComputedStyle(el);
      return { bg: cs.backgroundColor, border: cs.borderTopStyle, height: el.getBoundingClientRect().height };
    });
    expect(style.border, 'no dashed border').toBe('none');
    expect(style.bg).not.toMatch(/rgba\(0, 0, 0, 0\)/);
    expect(style.height).toBeGreaterThanOrEqual(44);
  });

  test('a Pro reader with nothing bookmarked sees the filled hint, "Your places appear here"', async ({ page }) => {
    // Forced, never skipped: the hint is due and the list is empty, whatever the seeded reader has saved or dismissed.
    await page.route(/\/api\/user\/settings$/, async (route) => {
      const res = await route.fetch();
      const json = await res.json();
      await route.fulfill({ response: res, json: { ...json, placesHintDue: true } });
    });
    await page.route(/\/api\/user\/settings\/favourites$/, async (route) => {
      if (route.request().method() !== 'GET') return route.continue();
      const res = await route.fetch();
      const json = await res.json();
      const empty = Object.fromEntries(Object.entries(json).map(([k, v]) => [k, Array.isArray(v) ? [] : v]));
      return route.fulfill({ response: res, json: empty });
    });
    await loginAndWaitForForecast(page, 'pro');
    const hint = page.getByTestId('your-places-hint');
    await expect(hint).toBeVisible();
    await expect(hint).toContainText('Your places appear here. Bookmark one from the map.');
    const style = await hint.locator('.wf-yp-hint').evaluate((el) => {
      const cs = getComputedStyle(el);
      return { bg: cs.backgroundColor, border: cs.borderTopWidth, height: el.getBoundingClientRect().height };
    });
    expect(style.bg).not.toMatch(/rgba\(0, 0, 0, 0\)/);
    expect(style.border).toBe('0px');
    expect(style.height).toBeGreaterThanOrEqual(44);
  });
});

for (const W of [320, 768]) {
  for (const role of ['pro', 'lite']) {
    test.describe(`${role} at ${W}`, () => {
      test.use({ viewport: { width: W, height: 900 } });

      test('the one screen, its menu and the map never overflow sideways', async ({ page }) => {
        await loginAndWaitForForecast(page, role);
        await page.evaluate(() => document.fonts.ready);
        let m = await page.evaluate(measureInPage, W);
        expect(m.doc, 'the screen').toBeLessThanOrEqual(W);
        expect(m.boxes, 'the screen').toEqual([]);

        // Tablet: Find has room for its words and Ask is the folded button with a visible word.
        if (W === 768) {
          const find = await page.locator('.wf-findfield-q').evaluate((el) => el.scrollWidth <= el.clientWidth + 1);
          expect(find, 'Find shows its whole prompt').toBe(true);
          await expect(page.locator('.wf-askf-short')).toBeVisible();
        }

        await page.getByTestId('wf-heat-card').first().scrollIntoViewIfNeeded();
        await openMenu(page);
        m = await page.evaluate(measureInPage, W);
        expect(m.doc, 'the ☰ menu').toBeLessThanOrEqual(W);
        expect(m.boxes, 'the ☰ menu').toEqual([]);
        await page.keyboard.press('Escape');

        await openMapView(page, 2);
        m = await page.evaluate(measureInPage, W);
        expect(m.doc, 'the map').toBeLessThanOrEqual(W);
        expect(m.boxes, 'the map').toEqual([]);
      });
    });
  }
}
