import { test, expect, loginAs } from './fixture.js';

/**
 * The first screen must not jump while it loads (cumulative layout shift, the browser's own measure): This week is
 * held in place, Further ahead is not displayed until the cards are drawn, and Your places keeps its remembered height.
 * "Cold" is a signed-in load with nothing cached; "warm" is the reload after it. The one looser bound is a first
 * desktop load: with no remembered height, the places hint and the cards land in one frame and the This week heading
 * moves by the hint's height (measured 0.035 to 0.17; it was 0.5 to 0.9 before the screen was held).
 */
const OBSERVE = () => {
  window.__shifts = [];
  new PerformanceObserver((list) => {
    for (const entry of list.getEntries()) {
      if (!entry.hadRecentInput) window.__shifts.push({ at: entry.startTime, value: entry.value });
    }
  }).observe({ type: 'layout-shift', buffered: true });
};

/** The largest session window: shifts less than 1 s apart, at most 5 s long (the Web Vitals definition). */
function cumulativeShift(shifts) {
  let best = 0;
  let sum = 0;
  let first = 0;
  let last = -Infinity;
  for (const { at, value } of shifts) {
    if (at - last > 1000 || at - first > 5000) {
      sum = 0;
      first = at;
    }
    sum += value;
    last = at;
    best = Math.max(best, sum);
  }
  return best;
}

/** Waits for the drawn screen, then for the shifts to stop arriving, and returns the load's score. */
async function scoreOfThisLoad(page) {
  await expect(page.getByTestId('wf-heat-card').first()).toBeAttached();
  await expect(page.getByTestId('further-ahead')).toBeVisible();
  await expect(page.getByTestId('draw-reserve')).toHaveCount(0);
  let seen = -1;
  await expect.poll(async () => {
    const count = await page.evaluate(() => window.__shifts.length);
    const quiet = count === seen;
    seen = count;
    return quiet;
  }, { intervals: [1500] }).toBe(true);
  return cumulativeShift(await page.evaluate(() => window.__shifts));
}

for (const [width, height, coldLimit] of [[390, 844, 0.1], [1440, 900, 0.2]]) {
  test(`the screen does not jump while it loads, cold or warm, at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.addInitScript(OBSERVE);
    await loginAs(page, 'admin');

    expect(await scoreOfThisLoad(page), 'cold load').toBeLessThan(coldLimit);

    await page.reload();
    expect(await scoreOfThisLoad(page), 'warm load').toBeLessThan(0.1);
  });
}
