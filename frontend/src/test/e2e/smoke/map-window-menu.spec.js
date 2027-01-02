import {
  test, expect, loginAndWaitForForecast, openMapView, visibleChips,
} from './fixture.js';

/**
 * The window control's dropdown opens with its pull-down block (the window's light times and "Tide this window") in
 * view, whichever window is active. The menu is a non-scrolling head (the pull-down) over a scrolling body (the list):
 * `useMenuScroll` opens the BODY on the active row's day heading, so a window far down the list can no longer
 * scroll the head off the top. Where the room the frame leaves is too short for the head plus about three rows the menu
 * falls back to one scroll box (`data-fit="short"`), the outer one, and the body stops scrolling on its own. A phone
 * never mounts the dropdown (its pill opens the peek sheet), and the unit tests pin that the split and the fit stand down there.
 *
 * <p>Nothing here depends on the fixture's data: where a mode is expected it is DERIVED from the measured head height
 * and the menu's max-height by the same rule as `menuFitMode` (short under head + 144 + 8), and the claims are the
 * invariants that hold in either mode.
 */

const pill = (page) => page.getByTestId('wf-win-pill');
const menu = (page) => page.getByTestId('wf-win-menu');
const body = (page) => page.getByTestId('wf-win-menu-body');
const activeRow = (page) => page.locator('[data-testid="wf-win-row"][aria-selected="true"]');

/** Opens the menu, picks its LAST row (the window furthest down the list), and reopens the menu on it. */
async function openMenuOnLastWindow(page) {
  await pill(page).click();
  await expect(menu(page)).toBeVisible();
  await page.locator('[data-testid="wf-win-row"][data-ev-id]').last().click();
  await expect(menu(page)).toBeHidden();
  await pill(page).click();
  await expect(menu(page)).toBeVisible();
  await expect(page.getByTestId('wf-pulldown')).toBeVisible();
}

/** A box A is inside box B, to half a pixel. */
function inside(a, b) {
  return a.y >= b.y - 0.5 && a.y + a.height <= b.y + b.height + 0.5
    && a.x >= b.x - 0.5 && a.x + a.width <= b.x + b.width + 0.5;
}

/** The mode `menuFitMode` must have chosen, from what is measured now. */
function expectedMode(page) {
  return page.evaluate(() => {
    const m = document.querySelector('[data-testid="wf-win-menu"]');
    const head = m.querySelector('.wf-win-menu-head');
    const maxHeight = parseFloat(getComputedStyle(m).maxHeight);
    return maxHeight < (head ? head.offsetHeight : 0) + 144 + 8 ? 'short' : 'split';
  });
}

/** The two scrollers' state. */
function scrollers(page) {
  return page.evaluate(() => {
    const read = (id) => {
      const el = document.querySelector(`[data-testid="${id}"]`);
      return el ? {
        top: el.scrollTop, canScroll: el.scrollHeight > el.clientHeight + 1, overflowY: getComputedStyle(el).overflowY,
      } : null;
    };
    return { menu: read('wf-win-menu'), body: read('wf-win-menu-body') };
  });
}

/** The invariants of whichever mode the menu is in; returns the mode. */
async function expectInvariants(page) {
  const fit = await menu(page).getAttribute('data-fit');
  expect(fit, 'the mode is the one menuFitMode derives from the measured head and room').toBe(await expectedMode(page));
  const state = await scrollers(page);
  const menuBox = await menu(page).boundingBox();
  const active = await activeRow(page).boundingBox();
  if (fit === 'short') {
    expect(state.body.overflowY, 'the body does not scroll on its own in the fallback').toBe('visible');
    expect(inside(active, menuBox), 'the active option is in the menu box').toBe(true);
  } else {
    expect(state.menu.canScroll, 'never a scroller inside a scroller').toBe(false);
    expect(state.menu.top, 'the outer box did not scroll').toBe(0);
    // A past window carries no pull-down block (no light times, no topics), so there is nothing to place.
    if (await page.getByTestId('wf-pulldown').count()) {
      expect(inside(await page.getByTestId('wf-pulldown').boundingBox(), menuBox), 'the pull-down is inside the menu box').toBe(true);
    }
    expect(inside(active, await body(page).boundingBox()), 'the active option is inside the body').toBe(true);
  }
  return fit;
}

test.describe('Map window control: the open menu keeps its pull-down in view', () => {
  test.describe('at 1440x900', () => {
    test.use({ viewport: { width: 1440, height: 900 } });

    test('a window far down the list opens with the pull-down visible and the active row in the body', async ({ page }) => {
      test.setTimeout(60_000);
      await loginAndWaitForForecast(page);
      await openMapView(page);
      await openMenuOnLastWindow(page);
      expect(await expectInvariants(page)).toBe('split');
    });

    test('a focused row is scrolled into the body and the pull-down stays put; choosing it closes the menu', async ({ page }) => {
      test.setTimeout(60_000);
      await loginAndWaitForForecast(page);
      await openMapView(page);
      await openMenuOnLastWindow(page);
      const pullBefore = await page.getByTestId('wf-pulldown').boundingBox();
      const rows = page.locator('[data-testid="wf-win-row"][data-ev-id]');
      await rows.first().focus();
      expect(inside(await rows.first().boundingBox(), await body(page).boundingBox()), 'a focused first row is in the body').toBe(true);
      expect((await scrollers(page)).menu.top).toBe(0);
      expect(await page.getByTestId('wf-pulldown').boundingBox()).toEqual(pullBefore);
      await rows.first().click();
      await expect(menu(page)).toBeHidden();
    });

    test('Escape closes the menu from the pill and from a row, and the pill keeps the keyboard', async ({ page }) => {
      test.setTimeout(60_000);
      await loginAndWaitForForecast(page);
      await openMapView(page);
      await pill(page).click();
      await expect(menu(page)).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(menu(page)).toBeHidden();
      await expect(pill(page)).toBeFocused();
      await expect(page.getByTestId('map-screen')).toBeVisible();
      await pill(page).click();
      await page.locator('[data-testid="wf-win-row"][data-ev-id]').nth(2).focus();
      await page.keyboard.press('Escape');
      await expect(menu(page)).toBeHidden();
      await expect(page.getByTestId('map-screen')).toBeVisible();
    });

    test('a press outside the menu closes it', async ({ page }) => {
      test.setTimeout(60_000);
      await loginAndWaitForForecast(page);
      await openMapView(page);
      await pill(page).click();
      await expect(menu(page)).toBeVisible();
      await page.getByTestId('map-screen-title').click();
      await expect(menu(page)).toBeHidden();
    });

    test('the reading order is pull-down, list scope note, listbox, and the listbox keeps its id', async ({ page }) => {
      test.setTimeout(60_000);
      await loginAndWaitForForecast(page);
      await openMapView(page);
      await pill(page).click();
      await expect(menu(page)).toBeVisible();
      const order = await page.evaluate(() => {
        const root = document.querySelector('[data-testid="wf-win-menu"]');
        const rank = (sel) => {
          const el = root.querySelector(sel);
          return el ? [...root.querySelectorAll('*')].indexOf(el) : -1;
        };
        return {
          pulldown: rank('[data-testid="wf-pulldown"]'),
          listbox: rank('[role="listbox"]'),
          guide: rank('[data-testid="wf-win-guide"]'),
          bodyParent: root.querySelector('[role="listbox"]').closest('[data-testid="wf-win-menu-body"]')?.parentElement === root,
          controls: document.querySelector('[data-testid="wf-win-pill"]').getAttribute('aria-controls'),
          listboxId: root.querySelector('[role="listbox"]').id,
        };
      });
      expect(order.pulldown).toBeGreaterThan(-1);
      expect(order.pulldown).toBeLessThan(order.listbox);
      expect(order.listbox).toBeLessThan(order.guide);
      expect(order.bodyParent).toBe(true);
      expect(order.controls).toBe(order.listboxId);
    });

    test('wheeling inside the body does not scroll the page', async ({ page }) => {
      test.setTimeout(60_000);
      await loginAndWaitForForecast(page);
      await openMapView(page);
      await openMenuOnLastWindow(page);
      const box = await body(page).boundingBox();
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      for (let i = 0; i < 6; i += 1) await page.mouse.wheel(0, 400);
      const pageScroll = await page.evaluate(() => window.scrollY + document.scrollingElement.scrollTop);
      expect(pageScroll).toBe(0);
      expect((await scrollers(page)).menu.top).toBe(0);
    });

    test('wheeling over the pull-down head neither zooms nor pans the map, nor scrolls the page or the box', async ({ page }) => {
      test.setTimeout(60_000);
      await loginAndWaitForForecast(page);
      await openMapView(page);
      await openMenuOnLastWindow(page);
      const chipBoxes = () => visibleChips(page).evaluateAll((els) => els.map((el) => {
        const r = el.getBoundingClientRect();
        return `${el.getAttribute('aria-label')}@${Math.round(r.x)},${Math.round(r.y)}`;
      }).sort());
      const mapTransform = () => page.evaluate(() => document.querySelector('.leaflet-map-pane').style.transform);
      const chipsBefore = await chipBoxes();
      const transformBefore = await mapTransform();
      const head = await page.getByTestId('wf-pulldown').boundingBox();
      await page.mouse.move(head.x + head.width / 2, head.y + head.height / 2);
      for (let i = 0; i < 4; i += 1) await page.mouse.wheel(0, i % 2 ? -300 : 300);
      await page.waitForTimeout(600);
      expect(await mapTransform(), 'the map did not pan').toBe(transformBefore);
      expect(await chipBoxes(), 'no chip moved, so the map neither zoomed nor panned').toEqual(chipsBefore);
      expect(await page.evaluate(() => window.scrollY + document.scrollingElement.scrollTop)).toBe(0);
      expect((await scrollers(page)).menu.top).toBe(0);
    });
  });

  // It opens ON the current window (owner, 2027-01-02): past days stay just above, what is next reads below. The seeded
  // fixture carries T-2 and T-1, which the list draws under EARLIER ahead of the days to come.
  test.describe('opening on the current window, with past days above it', () => {
    test.use({ viewport: { width: 1440, height: 900 } });

    test('the active day heading is at the top of the body and the next windows are below it', async ({ page }) => {
      test.setTimeout(60_000);
      await loginAndWaitForForecast(page);
      // The FIRST card: the soonest window, with later windows to read below it.
      await openMapView(page, 0);
      await pill(page).click();
      await expect(menu(page)).toBeVisible();
      await expect(menu(page)).toHaveAttribute('data-fit', 'split');
      expect(await page.getByTestId('wf-win-sub').count(), 'past days head the list').toBeGreaterThan(0);
      const geometry = () => page.evaluate(() => {
        const scroller = document.querySelector('[data-testid="wf-win-menu-body"]');
        const row = scroller.querySelector('[role="option"][aria-selected="true"]');
        const box = scroller.getBoundingClientRect();
        const rows = [...scroller.querySelectorAll('[role="option"]')];
        const next = rows.slice(rows.indexOf(row) + 1, rows.indexOf(row) + 3);
        const within = (el) => {
          const r = el.getBoundingClientRect();
          return r.top >= box.top - 1 && r.bottom <= box.bottom + 1;
        };
        return {
          offset: row.parentElement.firstElementChild.getBoundingClientRect().top - box.top,
          scrollTop: scroller.scrollTop,
          atMax: scroller.scrollTop >= scroller.scrollHeight - scroller.clientHeight - 1,
          rowInside: within(row),
          next: next.length,
          nextInside: next.every(within),
        };
      });
      const state = await geometry();
      expect(state.scrollTop, 'past days are above, reachable by scrolling up').toBeGreaterThan(0);
      expect(Math.abs(state.offset) <= 1 || state.atMax, `heading offset ${state.offset}`).toBe(true);
      expect(state.rowInside).toBe(true);
      expect(state.next).toBe(2);
      expect(state.nextInside, 'the next windows are visible').toBe(true);
    });
  });

  // The longest list the fixture allows: every earlier day the Load row can fetch (T-3 loads, T-4 is the floor), then
  // the first, a middle and the last window active, at the desktop sizes an owner reads the map at.
  for (const [width, height] of [[1440, 900], [1280, 800], [1024, 768]]) {
    test.describe(`a long list at ${width}x${height}`, () => {
      test.use({ viewport: { width, height } });

      test('every window active in turn keeps the pull-down fixed, the active row in the body, and nothing else scrolling', async ({ page }) => {
        test.setTimeout(90_000);
        await loginAndWaitForForecast(page, 'pro');
        await openMapView(page);
        const rows = page.locator('[data-testid="wf-win-row"][data-ev-id]');
        const pageScroll = () => page.evaluate(() => window.scrollY + document.scrollingElement.scrollTop);
        const mapTransform = () => page.evaluate(() => document.querySelector('.leaflet-map-pane').style.transform);
        // Load every earlier day: each press closes the menu and fetches, so reopen it until the Load row is gone.
        for (let i = 0; i < 6; i += 1) {
          await pill(page).click();
          await expect(menu(page)).toBeVisible();
          const load = page.getByTestId('wf-win-load');
          if (!(await load.count())) break;
          await load.click();
          await expect(menu(page)).toBeHidden();
          await expect(page.getByTestId('wf-win-status')).not.toContainText('Loading');
        }
        await page.keyboard.press('Escape');
        await expect(menu(page)).toBeHidden();
        await pill(page).click();
        await expect(menu(page)).toBeVisible();
        const count = await rows.count();
        expect(count, 'the list is long enough to scroll its body').toBeGreaterThan(12);
        await page.keyboard.press('Escape');
        for (const index of [0, Math.floor(count / 2), count - 1]) {
          await pill(page).click();
          await expect(menu(page)).toBeVisible();
          await rows.nth(index).click();
          await expect(menu(page)).toBeHidden();
          await pill(page).click();
          await expect(menu(page)).toBeVisible();
          expect(await expectInvariants(page), `window ${index} of ${count}`).toBe('split');
          // The body can scroll (the list is longer than it), and scrolling it to the end and wheeling past the end
          // moves neither the page, the map, the outer box nor the head.
          const state = await scrollers(page);
          expect(state.body.canScroll, 'the body scrolls').toBe(true);
          const head = page.getByTestId('wf-pulldown');
          const headBefore = (await head.count()) ? await head.boundingBox() : null;
          // Choosing a window re-fits the map, so the baselines are taken once it has settled, with the menu open.
          await page.waitForTimeout(800);
          const baseScroll = await pageScroll();
          const baseMap = await mapTransform();
          const box = await body(page).boundingBox();
          await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
          for (let i = 0; i < 10; i += 1) await page.mouse.wheel(0, 600);
          await page.waitForTimeout(300);
          for (let i = 0; i < 10; i += 1) await page.mouse.wheel(0, 600);
          expect((await scrollers(page)).body.top, 'the body reached its end').toBeGreaterThan(0);
          expect((await scrollers(page)).menu.top, 'the outer box never scrolled').toBe(0);
          expect(await pageScroll(), 'the page did not scroll').toBe(baseScroll);
          expect(await mapTransform(), 'the map did not pan').toBe(baseMap);
          if (headBefore) expect(await head.boundingBox(), 'the pull-down stayed put').toEqual(headBefore);
          expect((await menu(page).boundingBox()).y + (await menu(page).boundingBox()).height).toBeLessThanOrEqual(height);
          await page.keyboard.press('Escape');
          await expect(menu(page)).toBeHidden();
        }
      });
    });
  }

  // 1024x600 and 768x560 are normal frames; 1024x240 leaves the menu under the head plus three rows: the fallback.
  for (const [width, height, forcedShort] of [[1024, 600, false], [768, 560, false], [1024, 240, true]]) {
    test.describe(`at ${width}x${height}`, () => {
      test.use({ viewport: { width, height: Math.max(height, 600) } });

      test('the invariants of the mode the room allows hold, and the body keeps about three rows', async ({ page }) => {
        test.setTimeout(60_000);
        await loginAndWaitForForecast(page);
        await openMapView(page);
        // The chips need a taller frame to place than the shortest case leaves, so shrink after the map is up: this
        // also proves the fit follows a resize.
        await page.setViewportSize({ width, height });
        await openMenuOnLastWindow(page);
        const fit = await expectInvariants(page);
        if (forcedShort) expect(fit).toBe('short');
        expect((await body(page).boundingBox()).height).toBeGreaterThanOrEqual(120);
        if (fit === 'short') {
          // The outer box scrolls and the pull-down is reachable by scrolling it to the top.
          await menu(page).evaluate((el) => { el.scrollTop = 0; });
          expect(inside(await page.getByTestId('wf-pulldown').boundingBox(), await menu(page).boundingBox())).toBe(true);
        }
      });
    });
  }

  test.describe('a viewport resize while the menu is open', () => {
    test.use({ viewport: { width: 1024, height: 700 } });

    test('crossing the split/short threshold both ways keeps the active option visible and the head reachable', async ({ page }) => {
      test.setTimeout(60_000);
      await loginAndWaitForForecast(page);
      await openMapView(page);
      await openMenuOnLastWindow(page);
      expect(await expectInvariants(page)).toBe('split');

      await page.setViewportSize({ width: 1024, height: 240 });
      await expect(menu(page)).toHaveAttribute('data-fit', 'short');
      await expect.poll(async () => inside(await activeRow(page).boundingBox(), await menu(page).boundingBox())).toBe(true);
      await expectInvariants(page);

      await page.setViewportSize({ width: 1024, height: 700 });
      await expect(menu(page)).toHaveAttribute('data-fit', 'split');
      await expect.poll(async () => inside(await activeRow(page).boundingBox(), await body(page).boundingBox())).toBe(true);
      await expectInvariants(page);
    });
  });

  // The phone's Windows section opens on the current window too (owner, 2027-01-02), through the sheet's height
  // transition. The seeded fixture's T-2 and T-1 head its list under EARLIER.
  for (const [width, height, reducedMotion] of [[390, 844, false], [320, 640, false], [390, 844, true]]) {
    test.describe(`the phone Windows section at ${width}x${height}${reducedMotion ? ', reduced motion' : ''}`, () => {
      test.use({
        viewport: { width, height }, isMobile: true, hasTouch: true, reducedMotion: reducedMotion ? 'reduce' : 'no-preference',
      });

      test('opens on the active day, past days above, and does so again when reopened', async ({ page }) => {
        test.setTimeout(60_000);
        await loginAndWaitForForecast(page);
        await openMapView(page, 0, { plain: true });
        const list = page.getByTestId('wf-map-peek-windows');
        const button = page.getByTestId('wf-map-peek-btn-win');
        const geometry = () => page.evaluate(() => {
          const sheet = document.querySelector('[data-testid="wf-map-peek"]');
          const scroller = sheet.querySelector('.wf-map-peek-body');
          const row = scroller.querySelector('[role="option"][aria-selected="true"]');
          const listbox = row.closest('[role="listbox"]');
          const start = row.parentElement === listbox
            ? listbox.querySelector(`:scope > [data-date="${row.dataset.date}"]`) : row.parentElement.firstElementChild;
          const box = scroller.getBoundingClientRect();
          const rowBox = row.getBoundingClientRect();
          const credit = document.querySelector('.wf-map-tab[data-credit] .leaflet-control-attribution');
          const floor = Math.min(box.bottom, sheet.getBoundingClientRect().bottom, window.innerHeight,
            credit ? credit.getBoundingClientRect().top : Infinity);
          return {
            animating: sheet.getAnimations().length,
            offset: start.getBoundingClientRect().top - box.top,
            scrollTop: scroller.scrollTop,
            atMax: scroller.scrollTop >= scroller.scrollHeight - scroller.clientHeight - 1,
            rowInside: rowBox.top >= box.top - 1 && rowBox.bottom <= floor + 1,
            pageScroll: window.scrollY + document.scrollingElement.scrollTop,
            mapScroll: document.querySelector('[data-testid="map-screen"]').scrollTop,
            pastDays: scroller.querySelectorAll('[data-testid="wf-map-peek-sub"]').length,
          };
        });
        for (const pass of ['first open', 'reopen']) {
          if (!(await list.isVisible())) await button.click();
          await expect(list).toBeVisible();
          await expect.poll(async () => (await geometry()).animating).toBe(0);
          const state = await geometry();
          expect(state.pastDays, 'past days head the list').toBeGreaterThan(0);
          expect(state.scrollTop, `${pass}: past days are above`).toBeGreaterThan(0);
          expect(Math.abs(state.offset) <= 1.5 || state.atMax, `${pass}: day start offset ${state.offset}`).toBe(true);
          expect(state.rowInside, `${pass}: the active row is wholly visible`).toBe(true);
          expect(state.pageScroll).toBe(0);
          expect(state.mapScroll).toBe(0);
          await button.click();
          await expect(list).toHaveCount(0);
        }
      });
    });
  }

  test.describe('on a phone (390px)', () => {
    test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 3 });

    test('the pill opens the peek sheet, never the dropdown: no menu, head, body or fit is ever mounted', async ({ page }) => {
      test.setTimeout(60_000);
      await loginAndWaitForForecast(page);
      await openMapView(page, 0, { plain: true });
      await pill(page).click();
      // The phone's pill toggles the peek sheet's Windows section (`pillOverride`); the control's own dropdown stays
      // permanently closed there, so the split and the fit have nothing to apply to.
      await expect(pill(page)).toHaveAttribute('aria-expanded', 'true');
      await expect(page.getByTestId('wf-map-peek')).toBeVisible();
      await expect(menu(page)).toHaveCount(0);
      await expect(body(page)).toHaveCount(0);
      await expect(page.locator('.wf-win-menu-head, .wf-win-menu-split, [data-fit]')).toHaveCount(0);
      expect(await page.evaluate(() => [...document.querySelectorAll('*')].some((el) => el.style.getPropertyValue('--wf-fit-room')))).toBe(false);
    });
  });
});
