import { devices } from '@playwright/test';
import {
  test, expect, loginAndWaitForForecast, fetchForecast, fetchBriefing, installDialogDepthObserver, dialogDepth,
} from './fixture.js';
import { openPlaceFromFind, servedRow, servedSlot, mapWindowKey, expectSkyWords } from './sheet-helpers.js';

/**
 * Drilling into one forecast from the Plan matrix (glance-to-map-plan.md G2a): a heat card opens the MAP with that
 * window selected, and a place reached through Find opens its card on the map view, not a dialog (one-place-card-plan.md §6).
 * The card's figures are checked against the served rows.
 */
test.describe('Forecast drill-down from the Plan matrix', () => {
  test('a heat card opens the Map on that window', async ({ page }) => {
    test.setTimeout(60_000);
    await loginAndWaitForForecast(page);
    await expect.poll(() => page.getByTestId('wf-heat-card').count()).toBeGreaterThanOrEqual(6);
    // Never the first card: it may be the window that is about to pass.
    await page.getByTestId('wf-heat-card').nth(2).click();
    await expect(page.getByTestId('map-screen')).toBeVisible();
    await expect(page.getByRole('dialog')).toHaveCount(0);
  });

  for (const name of ['Bamburgh Beach', 'Ingleborough']) {
    test(`a place from Find opens its card on the map with the served figures, and closing returns: ${name}`, async ({ page }) => {
      test.setTimeout(60_000);
      await installDialogDepthObserver(page);
      await loginAndWaitForForecast(page);
      const forecast = await fetchForecast(page);
      const briefing = await fetchBriefing(page);
      await openPlaceFromFind(page, name);

      const key = await mapWindowKey(page);
      const card = page.getByTestId('map-callout');
      const served = servedRow(forecast, name, key);
      await expectSkyWords(card, served);
      await expect(card.getByTestId('map-callout-weather'))
        .toContainText(`${Math.round(servedSlot(briefing, name, key).temperatureCelsius)}°C`);

      await page.getByTestId('map-screen-close').click();
      await expect(page.getByTestId('map-screen')).toBeHidden();
      await expect(page.getByTestId('window-first-search')).toBeFocused();

      const depth = await dialogDepth(page);
      expect(depth.maxDialogs, 'concurrent dialogs').toBeLessThanOrEqual(2);
      expect(depth.maxModal, 'concurrent aria-modal elements').toBeLessThanOrEqual(1);
      expect(depth.nowDialogs).toBe(0);
    });
  }

  /**
   * The heat card's control is a stretched button inside a `div` card (docs/engineering/a11y-heat-card-plan.md): the
   * keyboard and assistive tech use the button, a pointer lands on the card. These two tests pin both routes in a
   * real browser, where `pointer-events` and focus restoration are real.
   */
  test('keyboard: Tab onto a card, Enter opens its window on the Map', async ({ page }) => {
    test.setTimeout(60_000);
    await loginAndWaitForForecast(page);
    const buttons = page.getByTestId('wf-heat-card-button');
    await expect.poll(() => buttons.count()).toBeGreaterThanOrEqual(6);

    // Start on one card's button and Tab until the next card's button takes focus: one stop per card.
    await buttons.nth(1).focus();
    const stops = [];
    const everyStop = [];
    for (let i = 0; i < 8 && stops.length < 1; i += 1) {
      await page.keyboard.press('Tab');
      const hit = await page.evaluate(() => {
        const el = document.activeElement;
        return { testId: el?.getAttribute('data-testid') ?? null, name: el?.getAttribute('aria-labelledby') ?? null };
      });
      everyStop.push(hit.testId);
      if (hit.testId === 'wf-heat-card-button') stops.push(hit.name);
    }
    expect(stops, 'Tab reached the next card\'s button').toHaveLength(1);
    // One stop per card: the card `div` is never a tab stop, and the very next stop after card 1 is card 2's button.
    expect(everyStop, 'no tab stop is the card itself').not.toContain('wf-heat-card');
    expect(stops[0], 'the stop after card 1 is card 2\'s button').toBe(await buttons.nth(2).getAttribute('aria-labelledby'));
    const focusedButton = page.locator('[data-testid="wf-heat-card-button"]:focus');
    await expect(focusedButton).toHaveAttribute('aria-labelledby', stops[0]);

    await page.keyboard.press('Enter');
    await expect(page.getByTestId('map-screen')).toBeVisible();
    await expect(page.getByRole('dialog')).toHaveCount(0);
  });

  test('pointer: the notch\'s overhang opens its window, and the hit button never takes a pointer', async ({ page }) => {
    test.setTimeout(60_000);
    await loginAndWaitForForecast(page);
    await expect.poll(() => page.getByTestId('wf-heat-card').count()).toBeGreaterThanOrEqual(6);

    // `pointer-events: none` on `.wf-hc-hit`: the element under the pointer at a card's centre, and under the
    // place line with its `title` tooltip, is the card's own content, never the button. Were the button to take
    // the pointer, those tooltips and the card's `cursor` would stop working. (Scrolled into view first:
    // `elementFromPoint` answers null for a point off the viewport.)
    const under = await page.evaluate(() => {
      const card = document.querySelector('[data-testid="wf-heat-legend"]').closest('[data-testid="wf-heat-card"]');
      const hist = card.querySelector('[data-testid="wf-heat-best"]');
      hist.scrollIntoView({ block: 'center' });
      const r = hist.getBoundingClientRect();
      const inHist = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
      const middle = card.getBoundingClientRect();
      const inMiddle = document.elementFromPoint(middle.x + middle.width / 2, middle.y + middle.height / 2);
      const isHit = (el) => !!el?.closest('.wf-hc-hit');
      return {
        histogramHit: isHit(inHist),
        centreHit: isHit(inMiddle),
        inHistogram: !!inHist && hist.contains(inHist),
        titled: !!inHist?.closest('[title]'),
        centreIsCard: !!inMiddle && card.contains(inMiddle),
        cursor: inMiddle ? getComputedStyle(inMiddle).cursor : null,
      };
    });
    expect(under.histogramHit, 'the place line is under the pointer, not the hit button').toBe(false);
    expect(under.centreHit, 'the card\'s centre is under the pointer, not the hit button').toBe(false);
    expect(under.inHistogram, 'the point probed is the place line').toBe(true);
    expect(under.centreIsCard, 'the point probed is inside the card').toBe(true);
    expect(under.titled, 'the place line\'s title tooltip is reachable').toBe(true);
    expect(under.cursor, 'the card keeps its pointer cursor').toBe('pointer');

    // The week's best notch ("Best this week", the one label still on the edge) rides the card's top border and overhangs it by ~8px: a click on its TOP EDGE is above the
    // card's own box, so only the legend's span can receive it, and it must still open the window.
    const notch = '[data-testid="wf-heat-legend"][data-best-week]';
    await page.evaluate((selector) => {
      document.querySelector(selector).scrollIntoView({ block: 'center' });
    }, notch);
    const legend = page.locator(notch);
    await expect(legend).toBeVisible();
    const box = await legend.boundingBox();
    expect(box, 'the legend is laid out').not.toBeNull();
    const probe = { x: box.x + box.width / 2, y: box.y + 1 };
    const legendCard = page.getByTestId('wf-heat-card').filter({ has: page.locator(notch) });
    const cardBox = await legendCard.boundingBox();
    expect(probe.y, 'the probe is ABOVE the card\'s own box, so only the legend can receive it').toBeLessThan(cardBox.y);
    const atTop = await page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.getAttribute('data-testid') ?? null, probe);
    expect(atTop, 'the legend\'s top edge lands on the legend').toBe('wf-heat-legend');

    await page.mouse.click(probe.x, probe.y);
    await expect(page.getByTestId('map-screen')).toBeVisible();
  });
});

/**
 * Where the pick's words sit (owner, 2027-01-02): "Also good", "Early promise" and a "Best bet" that is not the week's
 * best are inside their card, in the top row; only "Best this week" hangs over its ringed card's edge.
 */
test.describe('the pick\'s words sit inside their card', () => {
  for (const width of [320, 390, 1440]) {
    test(`at ${width} wide`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await loginAndWaitForForecast(page);
      await expect.poll(() => page.getByTestId('wf-heat-card').count()).toBeGreaterThanOrEqual(6);
      await expect(page.locator('[data-testid="wf-heat-legend"][data-pick="also"]').first()).toBeVisible();

      const found = await page.evaluate(() => [...document.querySelectorAll('.wf-hc-lg:not([data-best-week])')]
        .map((label) => {
          const l = label.getBoundingClientRect();
          const c = label.closest('[data-testid="wf-heat-card"]').getBoundingClientRect();
          return {
            text: label.textContent,
            inside: l.left >= c.left && l.right <= c.right && l.top >= c.top && l.bottom <= c.bottom,
          };
        }));
      expect(found.length, 'the fixture has a label in a top row').toBeGreaterThan(0);
      expect(found.filter((f) => !f.inside), 'every label lies inside its card').toEqual([]);

      const overflow = await page.evaluate(() => ({
        page: document.documentElement.scrollWidth - document.documentElement.clientWidth,
        cards: [...document.querySelectorAll('[data-testid="wf-heat-card"] .wf-hc-top')]
          .filter((row) => row.scrollWidth > row.clientWidth).length,
      }));
      expect(overflow, 'nothing overflows sideways').toEqual({ page: 0, cards: 0 });
    });
  }
});

/**
 * The two "Best this week" notches as the browser computes them. Both their rules are two classes strong, so which wins
 * is decided by order and only the whole built stylesheet can tell: the grey card's notch has no fill above the border
 * line (so no tab shows outside the card), and the amber card's takes the ring's colour.
 */
test.describe('the "Best this week" notch, computed', () => {
  for (const [ring, verdict] of [['bestquiet', 'MAYBE'], ['bestweek', 'WORTH_IT']]) {
    test(`on a ${verdict} week's best`, async ({ page }) => {
      await page.route('**/api/briefing', async (route) => {
        const response = await route.fetch({ headers: { ...route.request().headers(), 'if-none-match': '' } });
        const body = await response.json();
        const best = body.days.flatMap((d) => d.eventSummaries).find((es) => es.window?.pick?.kind === 'BEST');
        best.window.verdict = verdict;
        await route.fulfill({ response, json: body });
      });
      await loginAndWaitForForecast(page);

      const notch = page.locator(`.wf-hc-${ring} > [data-best-week]`);
      await expect(notch).toHaveText('Best this week');
      const painted = await notch.evaluate((el) => {
        const probe = el.appendChild(document.createElement('i'));
        probe.style.color = 'var(--color-accent)';
        const accent = getComputedStyle(probe).color;
        probe.remove();
        const { backgroundImage, color } = getComputedStyle(el);
        return { backgroundImage, color, accent };
      });
      if (ring === 'bestquiet') {
        expect(painted.backgroundImage).toContain('linear-gradient');
        expect(painted.color).not.toBe(painted.accent);
      } else {
        expect(painted.backgroundImage).toBe('none');
        expect(painted.color).toBe(painted.accent);
      }
    });
  }
});

/**
 * Touch (a11y-heat-card-plan.md, review): on a coarse pointer the hit button takes the touch and everything else in
 * the card passes it through, so TalkBack and VoiceOver explore-by-touch (which follow layout hit testing) land on
 * the NAMED button; on a fine pointer the card's own spans take it, so their tooltips work.
 */
// `defaultBrowserType` cannot be set inside a describe.
const PIXEL_7 = { ...devices['Pixel 7'] };
delete PIXEL_7.defaultBrowserType;

/** Opens the Plan and returns the elements at four points of one card: its centre, canvas, time and verdict. */
async function elementsAtCardPoints(page) {
  await expect.poll(() => page.getByTestId('wf-heat-card').count()).toBeGreaterThanOrEqual(6);
  return page.evaluate(() => {
    const card = document.querySelectorAll('[data-testid="wf-heat-card"]')[2];
    card.scrollIntoView({ block: 'center' });
    const centre = (el) => {
      const r = el.getBoundingClientRect();
      return document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
    };
    const kind = (el) => (el?.closest('.wf-hc-hit') ? 'hit' : el && card.contains(el) ? 'card-content' : 'outside');
    return {
      coarse: matchMedia('(pointer: coarse)').matches,
      points: ['card', 'wf-heat-canvas', 'wf-heat-time', 'wf-heat-verdict'].map((id) => {
        const target = id === 'card' ? card : card.querySelector(`[data-testid="${id}"]`);
        const hit = centre(target);
        return { id, kind: kind(hit), tag: hit?.tagName, titled: !!hit?.closest('[title]') };
      }),
    };
  });
}

test.describe('Heat card hit test on a coarse pointer (Pixel 7)', () => {
  test.use({ ...PIXEL_7 });

  test('every probed point of the card resolves to the named button, and a tap opens the window once', async ({ page }) => {
    test.setTimeout(60_000);
    await loginAndWaitForForecast(page);
    const seen = await elementsAtCardPoints(page);
    expect(seen.coarse, 'the Pixel 7 profile is a coarse pointer').toBe(true);
    seen.points.forEach((point) => expect(point.kind, `${point.id} resolves to the hit button`).toBe('hit'));

    await page.evaluate(() => {
      window.__clicks = 0;
      document.addEventListener('click', () => { window.__clicks += 1; }, true);
    });
    // A real touch at the verdict-time text's centre: the point sits on the card's spans, which let it through.
    const time = await page.getByTestId('wf-heat-card').nth(2).getByTestId('wf-heat-time').boundingBox();
    await page.touchscreen.tap(time.x + time.width / 2, time.y + time.height / 2);
    await expect(page.getByTestId('map-screen')).toBeVisible();
    expect(await page.evaluate(() => window.__clicks), 'a tap is one click, so one open').toBe(1);
  });
});

test.describe('Heat card hit test on a fine pointer (desktop)', () => {
  test('the probed points resolve to the card\'s own content, so the tooltips work', async ({ page }) => {
    test.setTimeout(60_000);
    await loginAndWaitForForecast(page);
    const seen = await elementsAtCardPoints(page);
    expect(seen.coarse).toBe(false);
    seen.points.forEach((point) => expect(point.kind, `${point.id} resolves to the card's content`).toBe('card-content'));
  });
});
