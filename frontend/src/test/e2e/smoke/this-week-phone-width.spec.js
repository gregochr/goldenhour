import { test, expect, loginAndWaitForForecast } from './fixture.js';

/**
 * This week's bar, the one-time hint and a folded quiet day must never widen a phone's layout viewport (screen-spec P3).
 * CI once measured a 379px layout at 360 and 375 wide because the bar's spoken text (absolutely positioned, `.sr-only`)
 * escaped the best button's ellipsis clip and sat past the edge under a wider font. This stresses the same thing on any
 * machine: a long name, two folded days, and text made wider than any real fallback font.
 */

/** Rewrites every briefing slot, and the Best pick's region, before the app reads them. */
async function routeBriefing(page, { slot: editSlot }) {
  await page.route(/\/api\/briefing(\?.*)?$/, async (route) => {
    const res = await route.fetch();
    const json = await res.json();
    json.days.forEach((day, index) => day.eventSummaries.forEach((es) => {
      (es.regions ?? []).forEach((region) => (region.slots ?? []).forEach(editSlot));
      if (es.window && index !== 1) es.window.bestRating = 2;
    }));
    await route.fulfill({ response: res, json });
  });
}

/** The line's stars (or area word) sit inside the clipped line, never merely inside the button. */
async function expectMarkWhole(page, mark) {
  const best = page.getByTestId('this-week-best');
  const line = await best.locator('.wf-sec-best-t').boundingBox();
  const box = await best.locator(`.wf-sec-best-s ${mark}`).boundingBox();
  expect(box.x + box.width, 'the mark ends inside the line').toBeLessThanOrEqual(line.x + line.width + 0.5);
  expect(box.y + box.height, 'the mark is on the first line').toBeLessThanOrEqual(line.y + line.height + 0.5);
}

async function expectNoSidewaysScroll(page, width) {
  expect(await page.evaluate(() => window.innerWidth), 'the layout viewport did not widen').toBe(width);
  expect(await page.evaluate(() => document.documentElement.scrollWidth), 'no horizontal scroll').toBeLessThanOrEqual(width);
}

const truncated = (page) => page.getByTestId('this-week-best').locator('.wf-sec-best-s .wf-sec-best-n')
  .evaluate((el) => el.scrollWidth > el.clientWidth);

/** The drawn space between the window's day and its event word: two elements, so a collapsed space joins them. */
const wordGap = (page) => page.getByTestId('this-week-best').evaluate((best) => {
  const day = best.querySelector('.wf-sec-best-day');
  const letter = document.createRange();
  letter.setStart(best.querySelector('.wf-sec-best-ev').firstChild, 1);
  letter.setEnd(best.querySelector('.wf-sec-best-ev').firstChild, 2);
  return letter.getBoundingClientRect().left - day.getBoundingClientRect().right;
});

/** The event word as drawn: not at all (on the clipped second line), or how much of " sun" its box holds. */
const eventWord = (page) => page.getByTestId('this-week-best').evaluate((best) => {
  const box = best.querySelector('.wf-sec-best-ev');
  const line = best.querySelector('.wf-sec-best-t').getBoundingClientRect();
  const three = document.createRange();
  three.setStart(box.firstChild, 0);
  three.setEnd(box.firstChild, 4);
  return {
    shown: box.getBoundingClientRect().top < line.bottom - 1,
    room: box.getBoundingClientRect().width - three.getBoundingClientRect().width,
  };
});

for (const W of [320, 360, 375, 390]) {
  test.describe(`This week at ${W}`, () => {
    test.use({ viewport: { width: W, height: 812 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });

    test('the bar, the hint and a fold stay inside the viewport with a long place name and wide text', async ({ page }) => {
      await routeBriefing(page, {
        slot: (slot) => { slot.locationName = `Extraordinarily Long Place Name Beach And Dunes ${slot.locationId ?? ''}`; },
      });
      await loginAndWaitForForecast(page, 'pro');
      // Through the CSSOM, never `addStyleTag`: the app's CSP is `style-src 'self'`, which blocks an injected <style>.
      await page.evaluate(() => {
        const sheet = [...document.styleSheets].find((x) => {
          try { return Boolean(x.cssRules); } catch { return false; }
        });
        sheet.insertRule('[data-testid="window-first-pane"] * { letter-spacing: 0.9px !important; }', sheet.cssRules.length);
      });
      await expect(page.getByTestId('this-week-best')).toContainText('Extraordinarily Long');
      await expectMarkWhole(page, '.wf-sec-best-r');
      await expect(page.getByTestId('your-places-hint')).toBeVisible();
      await expect(page.getByTestId('wf-quiet-fold').first()).toBeVisible();

      await expectNoSidewaysScroll(page, W);
      for (const id of ['this-week-bar', 'your-places-hint']) {
        const box = await page.getByTestId(id).boundingBox();
        expect(box.x + box.width, `${id} right edge`).toBeLessThanOrEqual(W + 0.5);
      }
      const fold = await page.getByTestId('wf-quiet-fold').first().boundingBox();
      expect(fold.x + fold.width, 'fold right edge').toBeLessThanOrEqual(W + 0.5);
    });

    test('the week\'s best keeps a normal place name and its stars whole', async ({ page }) => {
      await routeBriefing(page, { slot: (slot) => { slot.locationName = 'Craster Rocks'; } });
      await loginAndWaitForForecast(page, 'pro');

      await expect(page.getByTestId('this-week-best')).toContainText('Craster Rocks');
      await expectMarkWhole(page, '.wf-sec-best-r');
      if (W >= 360) {
        expect(await truncated(page), 'the place is not truncated').toBe(false);
        if ((await eventWord(page)).shown) {
          expect(await wordGap(page), 'a space is drawn between the day and sunrise or sunset').toBeGreaterThan(1);
        }
      }
      await expectNoSidewaysScroll(page, W);
    });

    test('the week\'s best keeps an area\'s word whole', async ({ page }) => {
      // With no rated slot anywhere the card has no best place, so the line names the pick's area.
      await routeBriefing(page, { slot: (slot) => { delete slot.claudeRating; } });
      await loginAndWaitForForecast(page, 'pro');

      await expect(page.getByTestId('this-week-best')).toContainText(/, (Worth it|Maybe|Poor)/);
      await expectMarkWhole(page, '.wf-sec-best-r');
      await expectNoSidewaysScroll(page, W);
    });

    for (const place of ['Bamburgh Beach', 'Saltwick Bay Lookout']) {
      test(`beside "${place}" the event word is readable or gone`, async ({ page }) => {
        await routeBriefing(page, { slot: (slot) => { slot.locationName = place; } });
        await loginAndWaitForForecast(page, 'pro');
        await expect(page.getByTestId('this-week-best')).toContainText(place);

        const word = await eventWord(page);
        if (word.shown) expect(word.room, 'at least three letters of it').toBeGreaterThanOrEqual(-0.5);
        await expectMarkWhole(page, '.wf-sec-best-r');
        await expectNoSidewaysScroll(page, W);
      });
    }
  });
}
