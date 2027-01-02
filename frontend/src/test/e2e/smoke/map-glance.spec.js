import {
  test, expect, loginAndWaitForForecast, openMapView, openWeekBest, activeWindowId, SOLAR_ID, visibleChips,
  installDialogDepthObserver, dialogDepth, mapZoom,
} from './fixture.js';
import { pinnedUkToday } from './pinned-clock.js';
import { injectTopics } from './topic-helpers.js';
import { openPlaceFromFind } from './sheet-helpers.js';

/**
 * The Glance-to-Map doors on the seeded fixture (docs/engineering/glance-to-map-plan.md): a Plan card opens the Map on its
 * own window, the Map's List door opens the ranked list and a row of it lands on the place's callout, and the Best bet
 * pill opens and closes its reason panel.
 *
 * <p>No spec leans on the first window (it may be passing) and none asserts a fixed count or star. The window a card
 * opens is read back from the card's own accessible name and the pill's menu, never re-derived. The warning
 * chip opens its popover on the first of the two Met Office warnings the seeded fixture carries (`E2eWarningFixture`): a
 * Yellow rain warning over the Lake District's six places, valid only for the T+1 sunset window, so the spec opens
 * the Map on exactly that window by its `data-ev-id`, where it is the only chip. The second (updated, Amber, three
 * regions) is valid for the T+2 sunset window only and never overlaps T+1; the user guide's shots use it.
 */
/** Tomorrow's UK civil date as YYYY-MM-DD (the fixture's T+1), computed in Europe/London so no UTC day-lag shows. */
function nextUkDay() {
  const today = pinnedUkToday();
  const next = new Date(`${today}T12:00:00Z`);
  next.setUTCDate(next.getUTCDate() + 1);
  return next.toISOString().slice(0, 10);
}

/**
 * Opens the Map's window on the T+1 sunset (the one window the fixture's warning is valid for) and waits for the warning
 * chip and the placed labels.
 *
 * @returns {Promise<string>} the window's id
 */
async function openWarnedWindow(page) {
  const target = `solar:${nextUkDay()}:SUNSET`;
  await page.getByTestId('wf-win-pill').click();
  await page.locator(`[data-testid="wf-win-row"][data-ev-id="${target}"]`).click();
  await expect(page.getByTestId('wf-win-menu')).toBeHidden();
  await expect(page.getByTestId('map-warning-chip')).toHaveCount(1);
  await expect(page.locator('[data-testid="map-labels"][data-placed="true"]')).toHaveCount(1);
  return target;
}

test.describe('Glance to Map', () => {
  /** Opens the Plan tab and waits for the matrix. */
  async function openPlan(page) {
    await expect.poll(() => page.getByTestId('wf-heat-card').count()).toBeGreaterThanOrEqual(6);
  }

  test('a Plan card opens the Map with that card\'s window selected', async ({ page }) => {
    test.setTimeout(60_000);
    await loginAndWaitForForecast(page);
    await openPlan(page);
    // Never the first card: it may be the window that is about to pass. A control card (not an away one) only.
    const card = page.locator('[data-testid="wf-heat-card"][data-control="true"]').nth(2);
    const button = card.getByTestId('wf-heat-card-button');
    const label = await page.evaluate(
      (id) => document.getElementById(id)?.textContent ?? '',
      await button.getAttribute('aria-labelledby'),
    );
    expect(label, 'the card says which window it opens').toMatch(/^Open .+ on the map/);
    await card.click();

    await expect(page.getByTestId('map-screen')).toBeVisible();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    const active = await activeWindowId(page);
    expect(active, 'a solar window is selected').toMatch(SOLAR_ID);
    // The pill names the selected window with the card's own day name and event, in its own order ("Thu 17 sunrise"
    // or "Tomorrow sunrise" on the card, "Sunrise Thu 17" or "Sunrise Tomorrow" on the pill; Fell F5a's one formatter).
    const [, day, event] = /^Open (.+?) (sunrise|sunset) on the map/i.exec(label);
    const pill = page.getByTestId('wf-win-pill');
    await expect(pill).toContainText(new RegExp(day, 'i'));
    await expect(pill).toContainText(new RegExp(event, 'i'));
  });

  test('Map to List to a row: the callout opens, the list closes, and Escape peels one layer', async ({ page }) => {
    test.setTimeout(60_000);
    await installDialogDepthObserver(page);
    await loginAndWaitForForecast(page);
    await openMapView(page);
    const callout = page.getByTestId('map-callout');
    await expect(callout).toHaveCount(0);

    const list = page.getByTestId('map-list-button');
    await expect(list).toBeVisible();
    await expect(list).not.toHaveAttribute('aria-disabled', 'true');
    await list.click();
    const sheet = page.getByTestId('window-spot-sheet');
    await expect(sheet).toBeVisible();
    await expect(page.getByTestId('window-spot').first()).toBeVisible();

    // One dialog deep: Escape closes the list and leaves the Map as it was.
    await page.keyboard.press('Escape');
    await expect(sheet).toHaveCount(0);
    await expect(callout).toHaveCount(0);

    await list.click();
    await expect(sheet).toBeVisible();
    const row = page.getByTestId('window-spot').first();
    const name = (await row.locator('span.text-ink').first().innerText()).trim();
    await row.click();

    await expect(sheet).toHaveCount(0);
    await expect(callout).toBeVisible();
    await expect(callout).toContainText(name);
    await expect(page.getByTestId('map-screen')).toBeVisible();

    const depth = await dialogDepth(page);
    expect(depth.maxDialogs, 'concurrent dialogs').toBeLessThanOrEqual(2);
    expect(depth.maxModal, 'concurrent aria-modal elements').toBeLessThanOrEqual(1);
    expect(depth.nowDialogs).toBe(0);
  });

  test('the Best bet reason opens and closes', async ({ page }) => {
    test.setTimeout(60_000);
    await loginAndWaitForForecast(page);
    await openPlan(page);
    // The pill draws only for a window whose card carries a served pick: open the Map on a card that has one.
    const cards = page.locator('[data-testid="wf-heat-card"][data-control="true"]');
    const total = await cards.count();
    const pill = page.getByTestId('map-best-bet-why');
    let found = false;
    for (let i = 2; i < total && !found; i += 1) {
      await cards.nth(i).click();
      await expect(page.getByTestId('map-screen')).toBeVisible();
      await expect(page.locator('[data-testid="map-labels"][data-placed="true"]')).toHaveCount(1);
      found = (await pill.count()) > 0;
      if (!found) {
        // Back to the screen for the next card: the view is closed with its button.
        await page.getByTestId('map-screen-close').click();
        await expect(page.getByTestId('map-screen')).toBeHidden();
      }
    }
    test.skip(!found, 'no window the fixture serves a pick for');

    await expect(pill).toHaveAttribute('aria-expanded', 'false');
    await pill.click();
    await expect(pill).toHaveAttribute('aria-expanded', 'true');
    const body = page.getByTestId('map-best-bet-body');
    await expect(body).toBeVisible();
    await expect(page.getByTestId('map-best-bet-headline')).not.toBeEmpty();

    await page.getByTestId('map-best-bet-close').click();
    await expect(body).toHaveCount(0);
    await expect(pill).toHaveAttribute('aria-expanded', 'false');

    await pill.click();
    await expect(body).toBeVisible();
    await pill.click();
    await expect(body).toHaveCount(0);
    expect(await visibleChips(page).count()).toBeGreaterThan(0);
  });

  test('the warning chip opens and closes the warning in full', async ({ page }) => {
    test.setTimeout(90_000);
    await loginAndWaitForForecast(page);
    await openMapView(page);

    // Open the Map on the T+1 sunset window (the one window the fixture's warning is valid for), never the first.
    const target = `solar:${nextUkDay()}:SUNSET`;
    await page.getByTestId('wf-win-pill').click();
    await expect(page.getByTestId('wf-win-menu')).toBeVisible();
    await page.locator(`[data-testid="wf-win-row"][data-ev-id="${target}"]`).click();
    await expect(page.getByTestId('wf-win-menu')).toBeHidden();
    expect(await activeWindowId(page), 'the Map is on the warned window').toBe(target);

    const row = page.getByTestId('map-warning-chip');
    await expect(row, 'the seeded warning shows as a chip on the Map').toContainText(/rain/i);
    await expect(page.getByTestId('map-warning-stale-line'), 'the seeded feed is fresh').toHaveCount(0);
    await expect(page.getByTestId('warning-stale')).toHaveCount(0);
    await expect(page.getByTestId('wf-map-credit')).toContainText(/Met Office/);
    await expect(row).toHaveCount(1);
    const region = page.getByTestId('map-warning-region');
    await expect(row).toHaveAttribute('aria-expanded', 'false');
    await expect(row).toHaveAccessibleName(/UK time/);
    await expect(region).toHaveCount(0);

    // Open, then close with the chip itself.
    await row.click();
    await expect(row).toHaveAttribute('aria-expanded', 'true');
    await expect(row).toHaveAttribute('aria-controls', /.+/);
    await expect(region).toBeVisible();
    await expect(region.getByTestId('window-warning-headline'))
      .toHaveText('Heavy rain may cause travel disruption across the Lake District.');
    await expect(region.getByTestId('window-warning-expect'))
      .toContainText('Spray and standing water could make some fell roads and bridges difficult to use.');
    await expect(region.getByTestId('map-warning-source-link')).toBeVisible();
    await expect(region.getByTestId('warning-attribution')).toBeVisible();
    await row.click();
    await expect(row).toHaveAttribute('aria-expanded', 'false');
    await expect(region).toHaveCount(0);

    // Open, then one Escape closes it (map-tab.md: before anything else), focus returns to the chip and the chip stays.
    await row.click();
    await expect(region).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(region).toHaveCount(0);
    await expect(row).toHaveAttribute('aria-expanded', 'false');
    await expect(row).toBeVisible();
    await expect(row).toBeFocused();
  });

  test('the warning popover picks out its places: the strip, the fade, and ✕ puts it back', async ({ page }) => {
    test.setTimeout(90_000);
    await loginAndWaitForForecast(page);
    await openMapView(page);

    const target = await openWarnedWindow(page);

    await page.getByTestId('map-warning-chip').click();
    const door = page.getByTestId('window-warning-places-door');
    await expect(door).toHaveText(/^Pick out these \d+ places$/);
    await door.click();

    // The popover closes, focus goes to the strip, and the strip says how many places are inside.
    const strip = page.getByTestId('map-warn-lens');
    await expect(strip).toBeVisible();
    await expect(strip).toBeFocused();
    await expect(page.getByTestId('map-warning-region')).toHaveCount(0);
    await expect(page.getByTestId('map-warn-lens-text')).toHaveText(/^\d+ places inside/);
    expect(await activeWindowId(page), 'the lens kept the window the warning applies to').toBe(target);
    await expect(page.getByTestId('wf-map-pane')).toHaveAttribute('data-warn-lens', 'true');

    // Every chip says which side it is on; the places inside the warning are never faded and say nothing about it.
    const inside = page.locator('[data-testid="map-label-chip"][data-warn="in"]');
    const outside = page.locator('[data-testid="map-label-chip"][data-warn="out"]');
    await expect.poll(() => inside.count()).toBeGreaterThan(0);
    await expect(outside.first()).toHaveAttribute('aria-label', /, not in this warning$/);
    await expect(inside.first()).not.toHaveAttribute('aria-label', /not in this warning/);
    // Nothing is drawn for the warning's area.
    await expect(page.locator('.leaflet-overlay-pane path')).toHaveCount(0);

    await page.getByTestId('map-warn-lens-clear').click();
    await expect(strip).toHaveCount(0);
    await expect(page.getByTestId('wf-map-pane')).not.toHaveAttribute('data-warn-lens', /.*/);
    await expect(page.locator('[data-testid="map-label-chip"][data-warn]')).toHaveCount(0);
  });

  test('the Where row, in the popover, says what is under the warning: the region label chip, and one press of Show on map', async ({ page }) => {
    test.setTimeout(90_000);
    await loginAndWaitForForecast(page);
    await openMapView(page);

    await openWarnedWindow(page);

    // The Lake District's region label carries the warning (best effort, below zoom 11.2): a text chip and "N of M places".
    const chip = page.getByTestId('map-label-region-chip').first();
    await expect(chip).toHaveText(/^Warning: rain$/);
    await expect(page.getByTestId('map-label-region-count').first()).toHaveText(/^\d+ of \d+ places$/);

    // The popover's Where row is the guaranteed carrier: names, count, and a pressed-state toggle.
    await page.getByTestId('map-warning-chip').click();
    const where = page.getByTestId('map-warning-where');
    await expect(where).toContainText('Lake District');
    const toggle = page.getByTestId('map-warning-where-toggle');
    await expect(toggle).toHaveAttribute('aria-pressed', 'false');
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-pressed', 'true');
    await expect(toggle, 'focus stays on the toggle').toBeFocused();
    await expect(page.getByTestId('map-warn-lens')).toBeVisible();
    await expect(page.getByTestId('wf-map-pane')).toHaveAttribute('data-warn-lens', 'true');
    // Nothing is drawn for the warning's area.
    await expect(page.locator('.leaflet-overlay-pane path')).toHaveCount(0);
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-pressed', 'false');
    await expect(page.getByTestId('map-warn-lens')).toHaveCount(0);
  });
});

/** Whether two boxes share any area. */
function overlaps(a, b) {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
}

/** The visible boxes of every chrome control the map draws, by name (Fell F5f: the toolbar, the legend bar, the rest). */
async function chromeBoxes(page) {
  const ids = [
    'wf-jump-chip', 'map-list-button', 'map-tide-button', 'wf-filters-chip', 'wf-legend-chip',
    'map-best-bet-why', 'map-warning-chip', 'photocast-scored-legend',
  ];
  const boxes = {};
  for (const id of ids) {
    const el = page.getByTestId(id).first();
    if (await el.isVisible()) boxes[id] = await el.boundingBox();
  }
  const zoom = page.locator('.leaflet-control-zoom').first();
  if (await zoom.isVisible()) boxes['leaflet-control-zoom'] = await zoom.boundingBox();
  return boxes;
}

/** The zoom the Map settles at on one opened place (`HOME_AND_PLACE_MAX_ZOOM`, cameraGeometry.js). */
const PLACE_ZOOM = 11;

/**
 * Resolves once the camera has finished its move to the opened place: at that place's zoom, with the map's own
 * transforms and the toolbar's buttons identical on both sides of three animation frames. Which controls the toolbar
 * draws (Tide: only with a coast in view) is decided when the move ends, so nothing may be read before.
 */
async function cameraAtRest(page) {
  await expect.poll(() => mapZoom(page), { message: 'the Map to reach the opened place', timeout: 10_000 })
    .toBe(PLACE_ZOOM);
  let previous = null;
  await expect.poll(async () => {
    const current = await page.evaluate(() => new Promise((resolve) => {
      requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(() => resolve(JSON.stringify([
        ...[...document.querySelectorAll('.leaflet-map-pane, .leaflet-tile-container')].map((el) => el.style.transform),
        ...[...document.querySelectorAll('[data-testid="wf-map-toolbar"] button')].map((el) => el.dataset.testid),
      ])))));
    }));
    const unchanged = current === previous;
    previous = current;
    return unchanged;
  }, { message: 'the Map camera and toolbar to come to rest' }).toBe(true);
}

for (const W of [768, 1024, 1440]) {
  test.describe(`The map chrome at ${W}`, () => {
    test.use({ viewport: { width: W, height: 900 } });

    // The week's best place, with whatever hot topics the calendar puts on the window and with two topic chips certainly
    // on it; then a coastal place, because the best may be inland with no coast in view and so no Tide button or strip.
    for (const { injected, coastal, suffix } of [
      { injected: false, suffix: '' },
      { injected: true, suffix: ', with topic chips' },
      { injected: false, coastal: 'Bamburgh Beach', suffix: ', on a coastal place' },
    ]) {
      test(`toolbar, legend bar and the rest overlap neither each other nor the place panel, and the place stays clear of the toolbar${suffix}`, async ({ page }) => {
        test.setTimeout(90_000);
        if (injected) await injectTopics(page);
        await loginAndWaitForForecast(page, 'pro');
        if (coastal) await openPlaceFromFind(page, coastal);
        else await openWeekBest(page);
        await cameraAtRest(page);
        if (coastal) await expect(page.getByTestId('map-tide-button')).toBeVisible();

        const toolbar = page.getByTestId('wf-map-toolbar');
        await expect(toolbar).toBeVisible();
        await expect(toolbar).toHaveAttribute('role', 'group');
        await expect(page.getByTestId('wf-legend-chip')).toBeVisible();
        // The old top-right cluster and the bottom-centre footer are gone.
        await expect(page.getByTestId('wf-map-chrome-tr')).toHaveCount(0);

        const panel = page.getByTestId('map-callout');
        await expect(panel).toBeVisible();
        const panelBox = await panel.boundingBox();

        // The toolbar's order (screen-spec.md, "Map chrome"): Regions, List, Tide, Filters, then the window's Met Office
        // warning chips, then its hot-topic chips. List and Tide are drawn only where they have something to open, and
        // whether a warning is in force on the opened window depends on the time of day the suite runs.
        if (injected) await expect(toolbar.getByTestId('wf-topics')).toBeVisible();
        const order = await toolbar.locator('button').evaluateAll(
          (els) => els.map((el) => el.getAttribute('data-testid')).filter(Boolean),
        );
        const isTopic = (id) => id.startsWith('wf-topic-chip-');
        const isWarning = (id) => id === 'map-warning-chip' || id === 'map-warning-more';
        const controls = order.filter((id) => !isTopic(id) && !isWarning(id));
        expect(order[0], 'Regions leads the toolbar').toBe('wf-jump-chip');
        expect(controls.at(-1), 'Filters is the last of the controls').toBe('wf-filters-chip');
        expect(controls, 'Regions, List, Tide, Filters, in that order').toEqual(
          ['wf-jump-chip', 'map-list-button', 'map-tide-button', 'wf-filters-chip'].filter((id) => controls.includes(id)),
        );
        const warningChips = order.filter(isWarning);
        expect(order, 'controls, then warning chips, then topic chips').toEqual(
          [...controls, ...warningChips, ...order.filter(isTopic)],
        );
        if (injected) {
          expect(order.slice(controls.length + warningChips.length).sort()).toEqual(['wf-topic-chip-MIST', 'wf-topic-chip-SNOW']);
        }

        const check = async (label) => {
          const boxes = await chromeBoxes(page);
          const names = Object.keys(boxes);
          expect(names.length, `${label}: the chrome draws something`).toBeGreaterThan(3);
          for (const name of names) {
            expect(overlaps(panelBox, boxes[name]), `${label}: ${name} overlaps the place panel`).toBe(false);
          }
          for (let i = 0; i < names.length; i += 1) {
            for (let j = i + 1; j < names.length; j += 1) {
              expect(overlaps(boxes[names[i]], boxes[names[j]]), `${label}: ${names[i]} overlaps ${names[j]}`).toBe(false);
            }
          }
          return boxes;
        };
        const resting = await check('at rest');

        // The selected place's ring settles clear of the toolbar (its pan reads the toolbar as an obstacle).
        const ring = page.getByTestId('map-selection-ring');
        const toolbarBox = await toolbar.boundingBox();
        await expect.poll(async () => {
          const r = await ring.boundingBox();
          if (!r) return 'no ring';
          return overlaps(r, toolbarBox) ? 'under the toolbar' : 'clear';
        }, { timeout: 10_000 }).toBe('clear');

        // The legend popover opens above its bar and stays out of the panel.
        await page.getByTestId('wf-legend-chip').click();
        const legendPanel = page.getByTestId('wf-legend-panel');
        await expect(legendPanel).toBeVisible();
        expect(overlaps(panelBox, await legendPanel.boundingBox()), 'the legend popover overlaps the place panel').toBe(false);
        expect(overlaps(toolbarBox, await legendPanel.boundingBox()), 'the legend popover overlaps the toolbar').toBe(false);
        await expect(page.getByTestId('wf-map-counts-footer')).toBeVisible();
        await page.keyboard.press('Escape');
        await expect(legendPanel).toHaveCount(0);

        // The Filters panel opens under the toolbar and stays out of the place panel, even on a 768 tablet.
        await page.getByTestId('wf-filters-chip').click();
        const filtersPanel = page.getByTestId('wf-filters-panel');
        await expect(filtersPanel).toBeVisible();
        expect(overlaps(panelBox, await filtersPanel.boundingBox()), 'the Filters panel overlaps the place panel').toBe(false);
        expect((await filtersPanel.boundingBox()).height, 'the Filters panel has real room, not a sliver').toBeGreaterThan(150);
        await page.keyboard.press('Escape');
        await expect(filtersPanel).toHaveCount(0);

        // The Tide strip opens under the toolbar, left-anchored, and stays out of the panel.
        if (resting['map-tide-button']) {
          await page.getByTestId('map-tide-button').click();
          const tide = page.getByTestId('wf-tide-strip');
          await expect(tide).toBeVisible();
          expect(overlaps(panelBox, await tide.boundingBox()), 'the tide strip overlaps the place panel').toBe(false);
          await expect(page.getByTestId('map-tide-button')).toHaveAttribute('aria-expanded', 'true');
          await page.getByTestId('wf-legend-chip').click();
          await expect(tide).toHaveCount(0);
          await expect(page.getByTestId('map-tide-button')).toHaveAttribute('aria-expanded', 'false');
          await page.keyboard.press('Escape');
        }
      });
    }
  });
}
