/** `MapView`'s module-level helpers: none holds React state. */
import { appNow } from './rewind.js';
import { ukDateStr } from './mapDates.js';
import { placePanelWidth } from './mapCallout.js';

/**
 * Escape closes the Tide strip with focus possibly inside it: the strip unmounts with the press, so focus goes back to the
 * Tide button (Fell F5f), never to {@code <body>}. A reader whose focus is elsewhere keeps it.
 *
 * @param {?HTMLElement} pane the map pane root
 */
export function returnTideButtonFocus(pane) {
  const panel = pane?.querySelector('[data-testid="wf-map-tide-panel"]');
  if (panel?.contains(document.activeElement)) {
    pane.querySelector('[data-testid="map-tide-button"]')?.focus({ preventScroll: true });
  }
}

/**
 * The map room left of the docked place panel, as the pane's `--wf-room-w` (px), or no style before the pane is measured.
 *
 * @param {number} paneWidth the pane's width, px
 * @param {boolean} placePanelOpen whether the place panel is docked
 * @param {boolean} [book] the window is the book shape
 * @returns {?object} the style, or undefined
 */
export function toolbarRoomStyle(paneWidth, placePanelOpen, book = false) {
  if (!(paneWidth > 0)) return undefined;
  return { '--wf-room-w': `${paneWidth - (placePanelOpen ? placePanelWidth(paneWidth, book) : 0)}px` };
}

/**
 * Determines whether the next solar event is sunrise or sunset based on the
 * current time relative to today's sunrise. For future dates, defaults to SUNSET.
 *
 * @param {Array} locations - Location data with forecastsByDate maps.
 * @param {string} date - The selected date (YYYY-MM-DD).
 * @returns {string} 'SUNRISE' or 'SUNSET'.
 */
export function getNextEventType(locations, date) {
  const now = appNow();
  // UK calendar — `date` is a backend date keyed to Europe/London, so judging it on the browser's
  // zone made a reader outside the UK take the future-date branch on the actual current day.
  const todayStr = ukDateStr(now);
  if (date !== todayStr) return 'SUNSET';

  for (const loc of locations) {
    // ⚠️ Not `isWildlifeOnly`: `.every` with no length guard, so an UNTYPED location also skips here.
    // Left as it was (a known divergent site, named in `isWildlifeOnly`'s JSDoc).
    if ((loc.locationType ?? []).every((t) => t === 'WILDLIFE')) continue;
    const dayData = loc.forecastsByDate.get(date);
    const sunriseTime = dayData?.sunrise?.solarEventTime;
    if (sunriseTime) {
      return new Date(sunriseTime + 'Z') > now ? 'SUNRISE' : 'SUNSET';
    }
  }
  return 'SUNSET';
}

/**
 * Whether a followed Ask choice leaves the selection alone: a place the reader tapped since the choice always
 * stays; a choice that wants its callout also yields to the reopened Ask section and to another selected place
 * (one a Pick ‹ › step is replacing excepted).
 *
 * @returns {boolean}
 */
export function keepsSelectionOverAsk({ selected, tappedSince, wantsCallout, askSectionOpen, place, freshStep }) {
  if (selected != null && tappedSince) return true;
  return wantsCallout && (askSectionOpen || (selected != null && selected !== place && !freshStep));
}
