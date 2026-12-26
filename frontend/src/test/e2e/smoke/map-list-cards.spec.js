import { test, expect, loginAndWaitForForecast, openMapView } from './fixture.js';

/**
 * The Map's List (ux-findings-plan.md F5): a card is as tall as its own content, at every width, however many cards
 * there are. The list is a height-limited grid, and its auto rows once collapsed to `.wf-spot`'s `min-height`, so the
 * last line of each card ("Open on map") printed over the next card's name. Only a real browser can see that.
 *
 * <p>The viewports are short enough that the listed places overflow, which is the condition for the fault on the dialog.
 * On a phone the list sits in a bottom sheet that scrolls as a whole, so the grid has no height limit there and the check
 * is that the sheet, not the list, takes the overflow.
 * The seeded admin has no drive times, so the served reach is given one for every place: a card then carries its drive
 * and "leave by" lines, as a reader's does, and is taller than `min-height`.
 */
const VIEWPORTS = [
  { width: 320, height: 568 },
  { width: 390, height: 640 },
  { width: 768, height: 540 },
  { width: 1280, height: 540 },
];

/** A 45-minute drive for every place the server lists, so each card draws its drive and "leave by" lines. */
async function withDrives(page) {
  await page.route('**/api/user/settings/reach', async (route) => {
    const res = await route.fetch();
    const entries = await res.json();
    await route.fulfill({
      response: res,
      json: entries.map((e) => ({ ...e, driveStatus: 'MEASURED', driveMinutes: 45, distanceMiles: 23 })),
    });
  });
}

/** Every card's box, its content's reach, and the list's own scroll state. */
function measure(page) {
  return page.getByTestId('window-spot-sheet-list').evaluate((list) => {
    const cards = [...list.querySelectorAll('[data-testid="window-spot"]')].map((card) => {
      const box = card.getBoundingClientRect();
      const content = [...card.children].map((c) => c.getBoundingClientRect()).filter((r) => r.width > 1);
      return {
        name: card.querySelector('span.text-ink')?.textContent ?? '',
        top: box.top, bottom: box.bottom, left: box.left, right: box.right, height: box.height,
        scroll: card.scrollHeight, client: card.clientHeight,
        contentBottom: Math.max(...content.map((r) => r.bottom)),
        content: content.map((r) => ({ top: r.top, bottom: r.bottom, left: r.left, right: r.right })),
      };
    });
    // The box that scrolls: the list in the dialog, the bottom sheet's body on a phone.
    let scroller = list;
    while (scroller && !(scroller.scrollHeight > scroller.clientHeight + 1
      && ['auto', 'scroll'].includes(getComputedStyle(scroller).overflowY))) scroller = scroller.parentElement;
    return {
      cards,
      listScrolls: scroller === list,
      overflow: scroller ? scroller.scrollHeight - scroller.clientHeight : 0,
    };
  });
}

/** Names of the cards whose content reaches into another card's box. */
function spills(cards) {
  return cards.filter((a) => a.content.some((r) => cards.some((b) => b !== a
    && r.left < b.right - 0.5 && r.right > b.left + 0.5 && r.top < b.bottom - 0.5 && r.bottom > b.top + 0.5)))
    .map((a) => a.name);
}

async function openList(page, width) {
  if (width < 640) {
    await openMapView(page, 0, { plain: true });
    if (!(await page.getByTestId('wf-map-peek-windows').isVisible())) {
      await page.getByTestId('wf-map-peek-btn-win').click();
    }
    await page.getByTestId('wf-map-peek-list').click();
  } else {
    await openMapView(page, 0, { plain: true });
    await page.getByTestId('map-list-button').click();
  }
  await expect(page.getByTestId('window-spot-sheet')).toBeVisible();
}

for (const viewport of VIEWPORTS) {
  test.describe(`Map List at ${viewport.width}`, () => {
    test.use({ viewport });

    test('no card prints over another, and the list scrolls inside the dialog', async ({ page }) => {
      test.setTimeout(60_000);
      await withDrives(page);
      await loginAndWaitForForecast(page);
      await openList(page, viewport.width);
      // A slide that has not started looks settled to the two-frame check below, so wait for the dialog's own animation
      // to end first. getAnimations() flushes style, so a slide is listed as soon as the dialog is in the page.
      await expect.poll(() => page.getByTestId('window-spot-sheet-list').evaluate((list) => list.closest('[role="dialog"]')
        .getAnimations().filter((a) => a.playState !== 'finished').length)).toBe(0);
      // A bottom sheet or dialog that is still sliding in would move the boxes between reads.
      await expect.poll(async () => {
        const first = await page.getByTestId('window-spot').first().boundingBox();
        await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
        const again = await page.getByTestId('window-spot').first().boundingBox();
        return Math.abs(first.y - again.y);
      }).toBeLessThan(0.5);

      const { cards, listScrolls, overflow } = await measure(page);

      expect(cards.length, 'the seeded places are all listed').toBeGreaterThanOrEqual(12);
      await expect(page.getByTestId('window-spot-leave').first()).toBeAttached();
      expect(overflow, 'the fault needs cards that overflow').toBeGreaterThan(20);
      if (viewport.width >= 640) expect(listScrolls, 'the list is its own scroller inside the dialog').toBe(true);
      expect(cards.filter((c) => c.scroll > c.client + 1).map((c) => c.name), 'content taller than its card').toEqual([]);
      expect(cards.filter((c) => c.contentBottom > c.bottom + 0.5).map((c) => c.name), 'content below its card').toEqual([]);
      expect(spills(cards), 'content over another card').toEqual([]);
      const rows = new Map();
      for (const c of cards) rows.set(Math.round(c.top), [...(rows.get(Math.round(c.top)) ?? []), c.height]);
      for (const heights of rows.values()) {
        expect(Math.max(...heights) - Math.min(...heights), 'cards in one row are equally tall').toBeLessThan(1);
      }

      // The last card can be brought into view, and the dialog does not grow past the window.
      const last = await page.getByTestId('window-spot-sheet-list').evaluate((list) => {
        const card = [...list.querySelectorAll('[data-testid="window-spot"]')].at(-1);
        card.scrollIntoView({ block: 'nearest' });
        const box = list.getBoundingClientRect();
        const at = card.getBoundingClientRect();
        return {
          inside: at.top >= -0.5 && at.bottom <= window.innerHeight + 0.5 && at.bottom <= box.bottom + 0.5,
          listBottom: box.bottom,
          viewport: window.innerHeight,
        };
      });
      if (viewport.width >= 640) expect(last.listBottom, 'the list ends inside the window').toBeLessThanOrEqual(last.viewport);
      expect(last.inside, 'the last card scrolls into view').toBe(true);
    });
  });
}
