import { test, expect, loginAndWaitForForecast, openMapView } from './fixture.js';
import { pinnedUkToday } from './pinned-clock.js';

/**
 * The map header with the Day | Night switch (night-nav-plan.md "Navigation"): the picker is one row, the header is as
 * tall in Night as in Day, the switch's two segments are equal and the same width whatever the night's event, and the
 * window button shows sunrise or sunset. Heights and widths, so only a browser can say.
 */
const plusDays = (date, n) => {
  const at = new Date(`${date}T12:00:00Z`);
  at.setUTCDate(at.getUTCDate() + n);
  return at.toISOString().slice(0, 10);
};

const EVENTS = {
  NLC: { kind: 'NLC', label: 'Noctilucent cloud', name: /^Night, noctilucent cloud forecast/ },
  AURORA: { kind: 'AURORA', label: 'Aurora', name: /^Night, aurora forecast/ },
  NONE: { kind: null, name: /^Night$/ },
};

const NIGHTS_URL = /\/api\/nights(\?.*)?$/;

async function serveNights(page, event = EVENTS.NLC) {
  const today = pinnedUkToday();
  const sky = {
    scored: true, verdict: 'MAYBE', best: { locationId: 1, name: 'x', rating: 3 }, byTier: {}, order: [1],
  };
  await page.route(NIGHTS_URL, (route) => route.fulfill({
    json: {
      currentNightEndsAt: null,
      nights: [0, 1, 2, 3].map((n) => ({
        date: plusDays(today, n),
        nightStart: `${plusDays(today, n)}T18:00:00`,
        nightEnd: null,
        nightEvent: event.kind ? { kind: event.kind, label: event.label, topicId: null } : null,
        darkSky: sky,
        aurora: null,
      })),
    },
  }));
}

function measure(page) {
  return page.evaluate(() => {
    const parts = [...document.querySelectorAll(
      '[data-testid="wf-win-control"] > :not(.sr-only, .wf-win-pulldown, .wf-win-menu)',
    )].map((el) => el.getBoundingClientRect()).map((box) => box.top + box.height / 2);
    const pill = document.querySelector('[data-testid="wf-win-pill"]');
    const [day, night] = [...document.querySelectorAll('[data-testid="sun-night-option"]')]
      .map((el) => el.getBoundingClientRect().width);
    return {
      header: Math.round(document.querySelector('.wf-map-screen-head').getBoundingClientRect().height),
      oneRow: Math.max(...parts) - Math.min(...parts) <= 8,
      equalSegments: Math.abs(day - night) <= 0.5,
      pillCut: pill.scrollWidth > pill.clientWidth + 1,
      verdictCut: [...pill.querySelectorAll('.wf-win-verdict')]
        .some((el) => getComputedStyle(el).position !== 'absolute' && el.scrollWidth > el.clientWidth + 1),
    };
  });
}

const switchWidth = (page) => page.getByTestId('sun-night-switch').evaluate((el) => el.getBoundingClientRect().width);
const nextX = (page) => page.getByTestId('wf-win-next').evaluate((el) => el.getBoundingClientRect().x);

/** The drawn kind of the window on screen: which glyph, and what the word says where it is drawn. */
const drawnKind = (page) => page.getByTestId('wf-win-pill').evaluate((pill) => {
  const glyph = pill.querySelector('.wf-win-sun');
  const word = pill.querySelector('.wf-win-kind');
  const drawn = word && word.getBoundingClientRect().width > 0;
  return {
    glyphShown: Boolean(glyph) && glyph.getBoundingClientRect().width > 0,
    glyph: glyph?.querySelector('path').getAttribute('d').includes('L12 2.5L') ? 'sunrise' : 'sunset',
    word: drawn ? word.textContent.trim() : null,
    // Whole: the label holding it is not clipped, and the word ends inside the pill.
    wordWhole: drawn
      && word.parentElement.scrollWidth <= word.parentElement.clientWidth + 1
      && word.getBoundingClientRect().right <= pill.getBoundingClientRect().right,
  };
});

for (const [width, height, headerHeight] of [[320, 640, 109], [375, 812, 109], [1280, 900, 54]]) {
  test.describe(`The map header with the Day | Night switch at ${width}`, () => {
    test.use({ viewport: { width, height } });

    test('is one row, and as tall in Night as in Day', async ({ page }) => {
      await serveNights(page);
      await loginAndWaitForForecast(page, 'pro');
      await openMapView(page, 0);
      const whole = {
        header: headerHeight, oneRow: true, equalSegments: true, pillCut: false, verdictCut: false,
      };
      await expect.poll(() => measure(page)).toEqual(whole);
      const night = page.getByRole('radio', { name: EVENTS.NLC.name });
      await night.click();
      await expect(night).toHaveAttribute('aria-checked', 'true');
      await expect.poll(() => measure(page)).toEqual(whole);
    });

    test('shows sunrise or sunset on the button without moving the arrows', async ({ page }) => {
      await serveNights(page);
      await loginAndWaitForForecast(page, 'pro');
      await openMapView(page, 0);
      const first = await drawnKind(page);
      const x = await nextX(page);
      await page.getByTestId('wf-win-next').click();
      // The seeded windows alternate, so one step is the other kind.
      const other = first.glyph === 'sunrise' ? 'sunset' : 'sunrise';
      await expect.poll(async () => (await drawnKind(page)).glyph).toBe(other);
      const second = await drawnKind(page);
      expect(await nextX(page)).toBe(x);
      for (const kind of [first, second]) {
        expect(kind.glyphShown).toBe(true);
        if (width >= 1280) expect([kind.word, kind.wordWhole]).toEqual([kind.glyph, true]);
        else expect(kind.word).toBeNull();
      }
    });
  });
}

test.describe('The Day | Night switch', () => {
  test.use({ viewport: { width: 1280, height: 900 } });

  test('is the same width whatever the night holds', async ({ page }) => {
    await loginAndWaitForForecast(page, 'pro');
    const widths = [];
    for (const event of [EVENTS.NONE, EVENTS.AURORA, EVENTS.NLC]) {
      await page.unroute(NIGHTS_URL);
      await serveNights(page, event);
      // A fresh load of This week: a reload would reopen the map view from its address.
      await page.goto('/');
      await openMapView(page, 0);
      await expect(page.getByRole('radio', { name: event.name })).toBeVisible();
      widths.push(await switchWidth(page));
    }
    expect(new Set(widths).size).toBe(1);
    expect(widths[0]).toBeLessThan(160);
  });
});
