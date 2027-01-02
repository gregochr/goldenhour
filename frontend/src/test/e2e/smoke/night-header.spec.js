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

/**
 * The drawn kind of the window on screen: which glyph, and what the word says where it is drawn. The phone draws its
 * own line (`.wf-win-kindline`), every other layout the word after the day (`.wf-win-kind`).
 */
const drawnKind = (page) => page.getByTestId('wf-win-pill').evaluate((pill) => {
  const glyph = pill.querySelector('.wf-win-sun');
  const word = [...pill.querySelectorAll('.wf-win-kindline, .wf-win-kind')]
    .find((el) => el.getBoundingClientRect().width > 1 && el.parentElement.getBoundingClientRect().width > 1);
  const box = pill.getBoundingClientRect();
  const at = word?.getBoundingClientRect();
  return {
    glyphShown: glyph.getBoundingClientRect().width > 0,
    glyph: glyph.querySelector('path').getAttribute('d').includes('L12 2.5L') ? 'sunrise' : 'sunset',
    word: word ? word.textContent.trim().toLowerCase() : null,
    // Whole: neither the word nor what holds it is clipped, and it ends inside the pill.
    wordWhole: Boolean(word)
      && word.scrollWidth <= word.clientWidth + 1
      && word.parentElement.scrollWidth <= word.parentElement.clientWidth + 1
      && at.left >= box.left && at.right <= box.right && at.top >= box.top && at.bottom <= box.bottom,
    size: [Math.round(box.width), Math.round(box.height)],
  };
});

const headerHeightOf = (page) => page.getByTestId('map-screen-header')
  .evaluate((el) => Math.round(el.getBoundingClientRect().height));

/** Steps back until the window on screen is a past one. */
async function stepToPast(page) {
  const past = page.getByTestId('wf-win-past');
  for (let step = 0; step < 8 && !(await past.isVisible()); step += 1) {
    await page.getByTestId('wf-win-prev').click();
  }
  await expect(past).toBeVisible();
}

const PHONES = [[320, 640], [360, 780], [375, 812], [390, 844], [440, 956]];

for (const [width, height, headerHeight] of [...PHONES.map(([w, h]) => [w, h, 109]), [1280, 900, 54]]) {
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

    test('says sunrise or sunset on the button without moving the arrows', async ({ page }) => {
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
      expect(second.size).toEqual(first.size);
      expect(await headerHeightOf(page)).toBe(headerHeight);
      for (const kind of [first, second]) {
        expect([kind.word, kind.wordWhole]).toEqual([kind.glyph, true]);
        // Under 375 the word takes the glyph's room.
        expect(kind.glyphShown).toBe(width >= 375);
      }

      await stepToPast(page);
      const past = await drawnKind(page);
      expect([past.word, past.wordWhole]).toEqual([past.glyph, true]);
      // Under 440 the tag takes the glyph's room.
      expect(past.glyphShown).toBe(width >= 440);
      expect(await headerHeightOf(page)).toBe(headerHeight);
    });
  });
}

test.describe('The window button with text at 200%', () => {
  test.use({ viewport: { width: 320, height: 640 } });

  test('still draws the word whole', async ({ page }) => {
    await loginAndWaitForForecast(page, 'pro');
    await openMapView(page, 0);
    await page.evaluate(() => {
      const root = document.documentElement;
      for (const [name, px] of [['kicker', 10], ['meta', 11], ['row', 12.5], ['ctl', 13], ['read', 14], ['title', 16]]) {
        root.style.setProperty(`--fs-${name}`, `${px * 2}px`);
      }
    });
    await expect.poll(async () => (await drawnKind(page)).wordWhole).toBe(true);
    await stepToPast(page);
    expect((await drawnKind(page)).wordWhole).toBe(true);
  });
});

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
