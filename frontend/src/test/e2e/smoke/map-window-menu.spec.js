import { test, expect, loginAndWaitForForecast, openMapView } from './fixture.js';

/**
 * The window control's dropdown opens with its pull-down block (the window's light times and "Also this window") in
 * view, whichever window is active. The menu is a non-scrolling head (the pull-down) over a scrolling body (the list):
 * `useMenuScroll` brings the active row into view by scrolling the BODY, so a window far down the list can no longer
 * scroll the head off the top. Where the room the frame leaves is too short for the head plus about three rows the
 * menu falls back to one scroll box (`data-fit="short"`), the outer one, and the body stops scrolling on its own.
 */

const pill = (page) => page.getByTestId('wf-win-pill');
const menu = (page) => page.getByTestId('wf-win-menu');
const body = (page) => page.getByTestId('wf-win-menu-body');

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

/** The two scrollers' state: whether each can scroll and where it is. */
function scrollers(page) {
  return page.evaluate(() => {
    const read = (id) => {
      const el = document.querySelector(`[data-testid="${id}"]`);
      return el ? { top: el.scrollTop, canScroll: el.scrollHeight > el.clientHeight + 1, overflowY: getComputedStyle(el).overflowY } : null;
    };
    return { menu: read('wf-win-menu'), body: read('wf-win-menu-body') };
  });
}

test.describe('Map window control: the open menu keeps its pull-down in view', () => {
  test.describe('at 1440x900', () => {
    test.use({ viewport: { width: 1440, height: 900 } });

    test('a window far down the list opens with the pull-down visible and the active row in the body', async ({ page }) => {
      test.setTimeout(60_000);
      await loginAndWaitForForecast(page);
      await openMapView(page);
      await openMenuOnLastWindow(page);

      const menuBox = await menu(page).boundingBox();
      const pull = await page.getByTestId('wf-pulldown').boundingBox();
      expect(inside(pull, menuBox), 'the pull-down is inside the menu box').toBe(true);

      const active = page.locator('[data-testid="wf-win-row"][aria-selected="true"]');
      await expect(active).toHaveCount(1);
      const bodyBox = await body(page).boundingBox();
      expect(inside(await active.boundingBox(), bodyBox), 'the active option is inside the body').toBe(true);

      // The head is outside the body, and the body is the one scroller that moved.
      const state = await scrollers(page);
      expect(state.body.canScroll, 'the list is long enough to scroll').toBe(true);
      expect(state.body.top, 'the body scrolled to the active row').toBeGreaterThan(0);
      expect(state.menu.top, 'the outer box did not scroll').toBe(0);
      expect(state.menu.canScroll, 'no scroll box nested in a scrolling box').toBe(false);
      await expect(menu(page)).not.toHaveAttribute('data-fit', 'short');
    });

    test('a focused row is scrolled into the body and the pull-down stays put; choosing it closes the menu', async ({ page }) => {
      test.setTimeout(60_000);
      await loginAndWaitForForecast(page);
      await openMapView(page);
      await openMenuOnLastWindow(page);
      const pullBefore = await page.getByTestId('wf-pulldown').boundingBox();
      const rows = page.locator('[data-testid="wf-win-row"][data-ev-id]');
      await rows.first().focus();
      const bodyBox = await body(page).boundingBox();
      expect(inside(await rows.first().boundingBox(), bodyBox), 'a focused first row is scrolled into the body').toBe(true);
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
  });

  // 1024x600 and 768x560: the frame's room is short. Whether the head plus three rows fits is the model's call, so the
  // spec asserts the invariant that holds either way, then the branch the page took.
  // 1024x240 leaves the menu under the head plus three rows: the fallback.
  for (const [width, height, expectShort] of [[1024, 600, false], [768, 560, false], [1024, 240, true]]) {
    test.describe(`at ${width}x${height}`, () => {
      test.use({ viewport: { width, height: Math.max(height, 600) } });

      test('the pull-down is in view, or the menu is one scroll box with the body not scrolling', async ({ page }) => {
        test.setTimeout(60_000);
        await loginAndWaitForForecast(page);
        await openMapView(page);
        // The chips need a taller frame to place than the shortest case leaves, so shrink after the map is up: this
        // also proves the fit follows a resize.
        await page.setViewportSize({ width, height });
        await openMenuOnLastWindow(page);
        const fit = await menu(page).getAttribute('data-fit');
        expect(fit === 'short', `the fit mode is ${fit}`).toBe(expectShort);
        const state = await scrollers(page);
        const menuBox = await menu(page).boundingBox();
        const active = page.locator('[data-testid="wf-win-row"][aria-selected="true"]');
        if (fit === 'short') {
          // The fallback: the outer box scrolls the whole thing; the body does not scroll on its own.
          expect(state.body.overflowY).toBe('visible');
          expect(state.menu.canScroll).toBe(true);
          expect(inside(await active.boundingBox(), menuBox), 'the active option is in the menu box').toBe(true);
        } else {
          expect(state.menu.canScroll, 'never a scroller inside a scroller').toBe(false);
          expect(inside(await page.getByTestId('wf-pulldown').boundingBox(), menuBox)).toBe(true);
          expect(inside(await active.boundingBox(), await body(page).boundingBox())).toBe(true);
        }
        // Whatever the branch, the body holds at least about three rows (in the fallback it is the whole list).
        expect((await body(page).boundingBox()).height).toBeGreaterThanOrEqual(120);
        if (fit === 'short') {
          // The outer box scrolls and the pull-down is reachable by scrolling it to the top.
          await menu(page).evaluate((el) => { el.scrollTop = 0; });
          expect(inside(await page.getByTestId('wf-pulldown').boundingBox(), await menu(page).boundingBox())).toBe(true);
        }
      });
    });
  }
});
