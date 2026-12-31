import { test, expect, loginAndWaitForForecast, openMapView } from './fixture.js';
import { pinnedUkToday } from './pinned-clock.js';

/**
 * The map header with the Sun | Night switch (night-nav-plan.md "Navigation"): the picker is one row, the header is as
 * tall in Night as in Sun, and the event's name is drawn whole or not at all. Heights and widths, so only a browser can
 * say. The nights are mocked, so the longest event name is on screen.
 */
const plusDays = (date, n) => {
  const at = new Date(`${date}T12:00:00Z`);
  at.setUTCDate(at.getUTCDate() + n);
  return at.toISOString().slice(0, 10);
};

async function serveNights(page) {
  const today = pinnedUkToday();
  const sky = {
    scored: true, verdict: 'MAYBE', best: { locationId: 1, name: 'x', rating: 3 }, byTier: {}, order: [1],
  };
  await page.route(/\/api\/nights(\?.*)?$/, (route) => route.fulfill({
    json: {
      currentNightEndsAt: null,
      nights: [0, 1, 2, 3].map((n) => ({
        date: plusDays(today, n),
        nightStart: `${plusDays(today, n)}T18:00:00`,
        nightEnd: null,
        nightEvent: { kind: 'NLC', label: 'Noctilucent cloud', topicId: null },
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
    const event = document.querySelector('.wf-sun-night-event');
    const pill = document.querySelector('[data-testid="wf-win-pill"]');
    return {
      header: Math.round(document.querySelector('.wf-map-screen-head').getBoundingClientRect().height),
      oneRow: Math.max(...parts) - Math.min(...parts) <= 8,
      eventCut: getComputedStyle(event).display !== 'none' && event.scrollWidth > event.clientWidth + 1,
      verdictCut: [...pill.querySelectorAll('.wf-win-verdict')]
        .some((el) => getComputedStyle(el).position !== 'absolute' && el.scrollWidth > el.clientWidth + 1),
    };
  });
}

for (const [width, height, headerHeight] of [[375, 812, 109], [1280, 900, 54]]) {
  test.describe(`The map header with the Sun | Night switch at ${width}`, () => {
    test.use({ viewport: { width, height } });

    test('is one row, and as tall in Night as in Sun', async ({ page }) => {
      await serveNights(page);
      await loginAndWaitForForecast(page, 'pro');
      await openMapView(page, 0);
      const whole = { header: headerHeight, oneRow: true, eventCut: false, verdictCut: false };
      await expect.poll(() => measure(page)).toEqual(whole);
      const night = page.getByRole('radio', { name: /^Night, noctilucent cloud forecast/ });
      await night.click();
      await expect(night).toHaveAttribute('aria-checked', 'true');
      await expect.poll(() => measure(page)).toEqual(whole);
    });
  });
}
