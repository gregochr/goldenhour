import { expect, activeWindowId, SOLAR_ID } from './fixture.js';
import { scoreWord } from '../../../utils/verdictWord.js';

/** The served `/api/forecast` row for one place in one window, the oracle for what the card shows. */
export function servedRow(forecast, name, windowKey) {
  const [date, type] = windowKey.split(':');
  const row = forecast.find((r) => r.locationName === name && r.targetDate === date && r.targetType === type);
  expect(row, `a served row for ${name} ${windowKey}`).toBeTruthy();
  return row;
}

/** The briefing slot for one place in one window: the weather the card prints. */
export function servedSlot(briefing, name, windowKey) {
  const [date, type] = windowKey.split(':');
  const summary = briefing.days.find((d) => d.date === date)?.eventSummaries.find((e) => e.targetType === type);
  const slot = [...(summary?.regions ?? []).flatMap((r) => r.slots ?? []), ...(summary?.unregioned ?? [])]
    .find((s) => s.locationName === name);
  expect(slot, `a served slot for ${name} ${windowKey}`).toBeTruthy();
  return slot;
}

/** `YYYY-MM-DD:SUNRISE|SUNSET` for the window the map is on. */
export async function mapWindowKey(page) {
  const id = await activeWindowId(page);
  const [, date, type] = SOLAR_ID.exec(id);
  return `${date}:${type}`;
}

/** Opens the window menu's region panel for the first region. */
async function openRegionPanel(page) {
  await page.getByTestId('wf-win-pill').click();
  await page.getByTestId('wf-win-more').click();
  await page.getByTestId('wf-win-panel-row').first().click();
}

/** The place in the region panel's first row, read with the panel closed again. */
export async function regionPanelFirstPlace(page) {
  await openRegionPanel(page);
  const rows = page.getByTestId('wf-reg-panel-row');
  const name = await rows.first().getAttribute('data-location');
  for (let i = 0; i < 3 && (await rows.count()) > 0; i += 1) await page.keyboard.press('Escape');
  await expect(rows).toHaveCount(0);
  return name;
}

/**
 * Selects a place by the region panel: the window pill, "more", the first region, then its first place row. The panel
 * closes and the place's card opens. Returns the place's name.
 */
export async function pickPlaceFromRegionPanel(page) {
  await openRegionPanel(page);
  const row = page.getByTestId('wf-reg-panel-row').first();
  const name = await row.getAttribute('data-location');
  await row.click();
  await expect(page.getByTestId('wf-reg-panel')).toHaveCount(0);
  return name;
}

/**
 * From This week, picks a place in Find: the map view opens on it with its card.
 *
 * @param {import('@playwright/test').Page} page
 * @param {string} name the place
 */
export async function openPlaceFromFind(page, name) {
  await expect.poll(() => page.getByTestId('wf-heat-card').count()).toBeGreaterThanOrEqual(6);
  await page.getByTestId('window-first-search').click();
  await page.getByTestId('plan-search-input').fill(name);
  await page.getByTestId('plan-search-row').filter({ hasText: name }).first().click();
  await expect(page.getByTestId('map-screen')).toBeVisible();
  await expect(page.getByTestId('map-callout')).toContainText(name);
}

/** The card's sky words are the ones the served scores earn. */
export async function expectSkyWords(card, served) {
  const scores = card.getByTestId('map-callout-scores');
  await expect(scores).toContainText(`Red Sky ${scoreWord(served.fierySkyPotential, 'fiery')}`);
  await expect(scores).toContainText(`Golden Hour ${scoreWord(served.goldenHourPotential, 'golden')}`);
}
