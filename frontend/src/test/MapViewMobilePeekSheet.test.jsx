/**
 * The Map tab's phone peek sheet, at the `MapView` integration level (map-mobile-sheet-plan.md
 * §3 M2). `MapPeekSheet.test.jsx`/`mapPeek.test.js` prove the new component and its pure logic in
 * isolation; this file proves the WIRING only a real `MapView` mount can: `.wf-map-toolbar` is
 * gone on the phone and present on desktop from the SAME fixture, the pill's phone override opens
 * the sheet's Windows section instead of the dropdown, a Windows row selects without closing the
 * sheet, the drilldown row opens the window panel and collapses the sheet by exclusivity, and a
 * Leaflet map touch collapses an open section (never a press inside the sheet itself).
 */
import React from 'react';
import {
  phoneState, resetPhoneState, mountsOf, makeLocation, heatProp, TODAY, SPOT,
} from './mapViewPhoneMocks.jsx';
import {
  describe, it, expect, vi, beforeEach, afterEach,
} from 'vitest';
import {
  act, screen, fireEvent, within,
} from '@testing-library/react';

vi.mock('../components/map/MapLabels.jsx', () => ({ default: () => null }));
// The REAL `BottomSheet` is deliberately not mocked here — the Layers section's Regions/Filters
// swap-not-stack behaviour is `MapViewResponsivePhone.test.jsx`'s own claim, not this file's; a
// stub keeps this file's assertions about the PEEK SHEET itself uncluttered by that portal.
vi.mock('../components/BottomSheet.jsx', () => ({ default: () => null }));

import MapView from '../components/MapView.jsx';

function mapElement(props = {}) {
  return (
    <MapView
      locations={[makeLocation()]}
      date={TODAY}
      autoEventType={null}
      heat={heatProp()}
      {...props}
    />
  );
}

/** A map-sourced handoff selecting the fixture spot - the structured way a location arrives. */
const SELECT_SPOT = {
  source: 'map', eventType: 'SUNSET', date: TODAY, locationName: SPOT.name, nonce: 1,
};

const { renderMap, rerenderMap } = mountsOf(mapElement);

beforeEach(() => {
  resetPhoneState();
  localStorage.clear();
});
afterEach(() => {
  localStorage.clear();
  vi.clearAllMocks();
});

describe('MapView (tab) — `.wf-map-toolbar` is gone on the phone, present on desktop, same fixture (map-mobile-sheet-plan.md §3 M2 task 6)', () => {
  it('desktop: mounts `.wf-map-toolbar` and no peek sheet', async () => {
    phoneState.isMobile = false;
    await renderMap();
    expect(screen.getByTestId('wf-map-toolbar')).toBeInTheDocument();
    expect(screen.queryByTestId('wf-map-peek')).not.toBeInTheDocument();
  });

  it('phone: mounts no `.wf-map-toolbar` at all, and the peek sheet instead', async () => {
    phoneState.isMobile = true;
    await renderMap();
    expect(screen.queryByTestId('wf-map-toolbar')).not.toBeInTheDocument();
    expect(screen.getByTestId('wf-map-peek')).toBeInTheDocument();
  });

  it('phone: draws none of the desktop toolbar, and keeps the counts as the one visually hidden line (Fell F5f)', async () => {
    phoneState.isMobile = true;
    await renderMap();
    for (const id of ['map-tide-button', 'map-list-button', 'wf-jump-chip', 'wf-filters-chip']) {
      expect(screen.queryByTestId(id), id).not.toBeInTheDocument();
    }
    expect(screen.getAllByTestId('wf-map-counts-footer')).toHaveLength(1);
    expect(screen.getByTestId('wf-map-counts-footer')).toHaveClass('sr-only');
  });

  it('⚠️ desktop invariance: the Legend chip still mounts, unaffected by anything this phase changed', async () => {
    phoneState.isMobile = false;
    await renderMap();
    expect(screen.getByTestId('wf-legend-chip')).toBeInTheDocument();
  });

  it('the Legend chip does not mount on the phone (unchanged pre-existing rule, not new this phase)', async () => {
    phoneState.isMobile = true;
    await renderMap();
    expect(screen.queryByTestId('wf-legend-chip')).not.toBeInTheDocument();
  });
});

describe('MapView (tab) — the pill\'s phone override (map-mobile-sheet-plan.md §3 M2 task 4)', () => {
  it('phone: pressing the pill opens the peek sheet\'s Windows section, never the listbox dropdown', async () => {
    phoneState.isMobile = true;
    await renderMap();
    fireEvent.click(screen.getByTestId('wf-win-pill'));
    expect(screen.getByTestId('wf-map-peek-body')).toBeInTheDocument();
    expect(screen.getByTestId('wf-map-peek').className).toContain('wf-map-peek-open');
    expect(screen.queryByTestId('wf-win-listbox')).not.toBeInTheDocument();
    // The pill itself carries no listbox popup semantics on the phone (task 4's contract).
    const pill = screen.getByTestId('wf-win-pill');
    expect(pill).not.toHaveAttribute('aria-haspopup');
    expect(pill).toHaveAttribute('aria-controls', 'wf-map-peek-body');
    expect(pill).toHaveAttribute('aria-expanded', 'true');
  });

  it('desktop: pressing the pill still opens the listbox dropdown, with its original popup semantics', async () => {
    phoneState.isMobile = false;
    await renderMap();
    fireEvent.click(screen.getByTestId('wf-win-pill'));
    expect(screen.getByTestId('wf-win-listbox')).toBeInTheDocument();
    expect(screen.queryByTestId('wf-map-peek')).not.toBeInTheDocument();
    const pill = screen.getByTestId('wf-win-pill');
    expect(pill).toHaveAttribute('aria-haspopup', 'listbox');
    expect(pill).toHaveAttribute('aria-controls', 'wf-win-listbox');
  });

  it('a SECOND pill press collapses the sheet again (the one "OTHER WINDOWS" toggle) on the phone', async () => {
    phoneState.isMobile = true;
    await renderMap();
    const pill = screen.getByTestId('wf-win-pill');
    fireEvent.click(pill);
    expect(screen.getByTestId('wf-map-peek-body')).toBeInTheDocument();
    fireEvent.click(pill);
    expect(screen.queryByTestId('wf-map-peek-body')).not.toBeInTheDocument();
  });
});

describe('MapView (tab) — the Windows section (map-mobile-sheet-plan.md §3 M2 task 5)', () => {
  it('a row press selects that window, and the sheet STAYS OPEN', async () => {
    phoneState.isMobile = true;
    await renderMap();
    fireEvent.click(screen.getByTestId('wf-win-pill'));
    const rows = screen.getAllByTestId('wf-map-peek-win-row');
    expect(rows.length).toBeGreaterThan(0);
    fireEvent.click(rows[0]);
    // Still open after the selection — rule for the Windows rows (unlike the desktop dropdown,
    // which closes on a row pick).
    expect(screen.getByTestId('wf-map-peek-body')).toBeInTheDocument();
  });

  it('a PAST row wears the pane\'s rated count (outcome-rating-plan.md §2 #6, O4b) — and keeps Past when unknown', async () => {
    phoneState.isMobile = true;
    const YESTERDAY = '2026-01-14';
    await renderMap({
      forecastDates: [YESTERDAY, TODAY],
      pastSolarWindows: [
        { date: YESTERDAY, targetType: 'SUNSET', earliestEventTime: `${YESTERDAY}T16:10:00` },
        { date: YESTERDAY, targetType: 'SUNRISE', earliestEventTime: `${YESTERDAY}T08:26:00` },
      ],
      ratedCounts: new Map([[`solar:${YESTERDAY}:SUNSET`, 2]]),
    });
    fireEvent.click(screen.getByTestId('wf-win-pill'));
    const row = (id) => screen.getAllByTestId('wf-map-peek-win-row').find((r) => r.getAttribute('data-ev-id') === id);
    expect(within(row(`solar:${YESTERDAY}:SUNSET`)).getByTestId('wf-win-rated')).toHaveTextContent('2 rated');
    expect(within(row(`solar:${YESTERDAY}:SUNRISE`)).getByTestId('wf-map-peek-wr-past')).toBeInTheDocument();
  });

  it('the drilldown row opens the window panel and collapses the sheet by exclusivity', async () => {
    phoneState.isMobile = true;
    await renderMap();
    fireEvent.click(screen.getByTestId('wf-win-pill'));
    const drilldown = screen.getByTestId('wf-map-peek-drilldown');
    fireEvent.click(drilldown);
    // `openMapMenu` moved to `'window-panel'`, which no longer starts with `'peek:'` — the sheet
    // collapses purely by `openMapMenu` exclusivity (D-1), with no dedicated close call.
    expect(screen.queryByTestId('wf-map-peek-body')).not.toBeInTheDocument();
    expect(screen.getByTestId('wf-win-panel')).toBeInTheDocument();
  });
});

describe('MapView (tab, phone) — where focus goes after a window is chosen', () => {
  it('moves to the window pill when › steps onto the last window and disables', async () => {
    phoneState.isMobile = true;
    await renderMap();
    const next = () => screen.getByTestId('wf-win-next');
    // The map opens on the last window here: step back one, then forward onto it again.
    await act(async () => { fireEvent.click(screen.getByTestId('wf-win-prev')); });
    act(() => next().focus());
    await act(async () => { fireEvent.click(next()); });
    expect(next()).toBeDisabled();
    expect(document.activeElement).toBe(screen.getByTestId('wf-win-pill'));
  });

  it('guard on selectEvRow: choosing a peek row leaves focus on the row', async () => {
    phoneState.isMobile = true;
    await renderMap();
    fireEvent.click(screen.getByTestId('wf-win-pill'));
    const row = screen.getAllByTestId('wf-map-peek-win-row')[1];
    act(() => row.focus());
    await act(async () => { fireEvent.click(row); });
    expect(document.activeElement).toBe(screen.getAllByTestId('wf-map-peek-win-row')[1]);
  });
});

describe('MapView (tab) — the Layers section carries no Heat | Pins "Show" row (Pins mode removed)', () => {
  // The row existed to flip between the heat field and a one-dot-per-location Pins view. Pins is
  // gone, so heat is the map and there is nothing to choose. The absence is asserted with the Layers
  // pane OPEN and heat OFFERED (the Regions and Filters rows prove the pane rendered), so it is not
  // vacuous.
  it('draws no view segment when heat is offered, and the rest of Layers is there', async () => {
    phoneState.isMobile = true;
    await renderMap();
    fireEvent.click(screen.getByTestId('wf-map-peek-btn-lay'));
    expect(screen.getByTestId('wf-map-peek-layers')).toBeInTheDocument();
    expect(screen.getByTestId('wf-map-peek-lay-regions')).toBeInTheDocument();
    expect(screen.getByTestId('wf-map-peek-lay-filters')).toBeInTheDocument();
    expect(screen.queryByTestId('wf-map-peek-view-heat')).not.toBeInTheDocument();
    expect(screen.queryByTestId('wf-map-peek-view-pins')).not.toBeInTheDocument();
  });

  it('draws none when heat is not offered either', async () => {
    phoneState.isMobile = true;
    await renderMap({ heat: { ...heatProp(), enabled: false } });
    fireEvent.click(screen.getByTestId('wf-map-peek-btn-lay'));
    expect(screen.getByTestId('wf-map-peek-layers')).toBeInTheDocument();
    expect(screen.queryByTestId('wf-map-peek-view-heat')).not.toBeInTheDocument();
    expect(screen.queryByTestId('wf-map-peek-view-pins')).not.toBeInTheDocument();
    expect(screen.getByTestId('wf-map-peek-lay-regions')).toBeInTheDocument();
  });
});

describe('MapView (tab) — map-touch collapse (map-mobile-sheet-plan.md §3 M2 task 7, README rule 4)', () => {
  it('a Leaflet `dragstart` collapses an open section', async () => {
    phoneState.isMobile = true;
    await renderMap();
    fireEvent.click(screen.getByTestId('wf-win-pill'));
    expect(screen.getByTestId('wf-map-peek-body')).toBeInTheDocument();
    // `act`, not a bare loop — the handler's own `setOpenMapMenu` must flush before the assertion
    // reads the DOM, and a direct (non-`fireEvent`) call is not itself wrapped by anything.
    await act(async () => {
      for (const handlers of phoneState.handlers) handlers.dragstart?.({});
    });
    expect(screen.queryByTestId('wf-map-peek-body')).not.toBeInTheDocument();
  });

  it('a Leaflet `zoomstart` collapses an open section', async () => {
    phoneState.isMobile = true;
    await renderMap();
    fireEvent.click(screen.getByTestId('wf-win-pill'));
    await act(async () => {
      for (const handlers of phoneState.handlers) handlers.zoomstart?.({});
    });
    expect(screen.queryByTestId('wf-map-peek-body')).not.toBeInTheDocument();
  });

  it('a press INSIDE the sheet never reaches the map listener, so it does not collapse the section', async () => {
    phoneState.isMobile = true;
    await renderMap();
    fireEvent.click(screen.getByTestId('wf-win-pill'));
    // Firing a real DOM click on the sheet's own body — this never dispatches Leaflet's
    // `mousedown`/`dragstart`, which is the whole point: the sheet's markup lives outside
    // Leaflet's container, so a tap on it can never be misread as a map touch.
    fireEvent.mouseDown(screen.getByTestId('wf-map-peek-body'));
    expect(screen.getByTestId('wf-map-peek-body')).toBeInTheDocument();
  });

  it('⚠️ D-7\'s REVERSE order: a peek press clears an existing selection FIRST, so the callout and an open sheet never coexist', async () => {
    phoneState.isMobile = true;
    const result = await renderMap();
    // Install a selection the same way a chip/pin/handoff would — the callout mock renders once
    // `selectedLocationName` resolves to a real location.
    await rerenderMap(result, { planHandoff: SELECT_SPOT });
    expect(screen.getByTestId('mock-callout')).toHaveTextContent(SPOT.name);

    // A peek press (the Layers button, so this does not depend on the Windows section's own
    // content) must clear that selection BEFORE growing the sheet — never the other way round,
    // which would place a card for the collapsed 74px under a 356px sheet a beat later.
    fireEvent.click(screen.getByTestId('wf-map-peek-btn-lay'));
    expect(screen.queryByTestId('mock-callout')).not.toBeInTheDocument();
    expect(screen.getByTestId('wf-map-peek-body')).toBeInTheDocument();
  });

  it('an INSTALLED selection collapses an open section, however it arrived — a Plan-tab handoff (map-mobile-sheet-plan.md §3 M2 task 7)', async () => {
    phoneState.isMobile = true;
    const result = await renderMap();
    fireEvent.click(screen.getByTestId('wf-win-pill'));
    expect(screen.getByTestId('wf-map-peek-body')).toBeInTheDocument();
    // A location handoff (a map-sourced `planHandoff`) is one of the several writers of
    // `selectedLocationName` the plan names — chips and pins stop click propagation before the
    // map-touch listener ever sees them, so this effect is what catches THEM too, not merely this
    // one prop-driven route.
    await rerenderMap(result, { planHandoff: SELECT_SPOT });
    expect(screen.queryByTestId('wf-map-peek-body')).not.toBeInTheDocument();
  });

  it('does nothing on desktop — no `SheetDismissOnMapTouch` is mounted there at all', async () => {
    phoneState.isMobile = false;
    await renderMap();
    fireEvent.click(screen.getByTestId('wf-win-pill'));
    expect(screen.getByTestId('wf-win-listbox')).toBeInTheDocument();
    await act(async () => {
      for (const handlers of phoneState.handlers) handlers.dragstart?.({});
    });
    // The desktop dropdown is untouched by a map drag — it has its own outside-dismiss/Escape
    // rules, none of which this fires.
    expect(screen.getByTestId('wf-win-listbox')).toBeInTheDocument();
  });
});

describe('MapView (tab, phone) — a forecast of wildlife hides alone still gives a selected hide its card', () => {
  // No event at all (`heat.windows` empty, no forecast dates), so the callout used to be unmounted
  // behind `activeMapEvent` and the phone's selection surface — the callout; the peek sheet holds no
  // selected-place facts — had nothing to show for the one place a hide-only forecast is about.
  const HIDE = {
    ...makeLocation(),
    locationType: ['WILDLIFE'],
    forecastsByDate: new Map([[TODAY, {
      sunrise: null,
      sunset: null,
      hourly: [{
        solarEventTime: `${TODAY}T08:00:00`, temperatureCelsius: 8, apparentTemperatureCelsius: 6,
        windSpeed: 4, windDirection: 180, precipitationProbabilityPercent: 20,
      }],
    }]]),
  };
  const noEvents = () => ({ ...heatProp(), windows: [] });

  it('mounts the callout for a selected hide on the phone, beside the peek sheet', async () => {
    phoneState.isMobile = true;
    const result = await renderMap({ locations: [HIDE], heat: noEvents(), forecastDates: [] });
    expect(screen.queryByTestId('mock-callout')).not.toBeInTheDocument();
    await rerenderMap(result, {
      locations: [HIDE], heat: noEvents(), forecastDates: [], planHandoff: SELECT_SPOT,
    });
    expect(screen.getByTestId('mock-callout')).toHaveTextContent(SPOT.name);
    expect(screen.getByTestId('wf-map-peek')).toBeInTheDocument();
  });

  it('⚠️ mounts none for a SKY location with no event on the phone', async () => {
    phoneState.isMobile = true;
    const result = await renderMap({ heat: noEvents(), forecastDates: [] });
    await rerenderMap(result, {
      heat: noEvents(), forecastDates: [], planHandoff: SELECT_SPOT,
    });
    expect(screen.queryByTestId('mock-callout')).not.toBeInTheDocument();
  });
});

// Fell F5f round 2: the Plan door's narrowing is stated on every width. Desktop: a row of the Filters panel (real
// popover, here). Phone: the one `MapLensLine` above the map frame, and the same +1 in the Layers "Filters (N)".
describe('MapView (tab) — what a Plan door applied is stated on the phone too, and Clear lifts it everywhere', () => {
  const DOOR = {
    source: 'plan', eventType: 'SUNSET', date: TODAY, region: null, minRating: null, limitMinutes: null,
    locationName: null, focusNames: [SPOT.name], title: 'Moors', caption: '1 spot', nonce: 1,
  };

  it('phone: a line above the map names the narrowing, the sheet has no row, and Filters counts it', async () => {
    phoneState.isMobile = true;
    await renderMap({ planHandoff: DOOR });
    expect(screen.getByTestId('map-lens-note')).toHaveTextContent('Showing 1 spot');
    fireEvent.click(screen.getByTestId('wf-map-peek-btn-lay'));
    const filters = screen.getByTestId('wf-map-peek-lay-filters');
    expect(filters).toHaveTextContent('Filters (2)');
  });

  it('phone: the counts line says "filtered" for a door narrowing alone, as the badge counts it', async () => {
    phoneState.isMobile = true;
    await renderMap({ planHandoff: { ...DOOR, minRating: 3 } });
    expect(screen.getByTestId('wf-map-counts-footer')).toHaveTextContent(/filtered/);
  });

  it('phone: Clear lifts the narrowing, the line goes and the Filters count with it', async () => {
    phoneState.isMobile = true;
    await renderMap({ planHandoff: DOOR });
    fireEvent.click(screen.getByTestId('map-lens-note-clear'));
    expect(screen.queryByTestId('map-lens-note')).not.toBeInTheDocument();
    fireEvent.click(screen.getByTestId('wf-map-peek-btn-lay'));
    expect(screen.getByTestId('wf-map-peek-lay-filters')).not.toHaveTextContent('Filters (');
  });

  it('phone: a door that applied no lens draws no line', async () => {
    phoneState.isMobile = true;
    await renderMap({ planHandoff: { ...DOOR, focusNames: undefined, title: undefined, caption: undefined } });
    expect(screen.queryByTestId('map-lens-note')).not.toBeInTheDocument();
  });

  it('desktop: no line above the map; the Filters panel carries the row and the badge counts it', async () => {
    phoneState.isMobile = false;
    await renderMap({ planHandoff: DOOR });
    expect(screen.queryByTestId('map-lens-note')).not.toBeInTheDocument();
    expect(screen.getByTestId('wf-filters-badge')).toHaveTextContent('2');
    fireEvent.click(screen.getByTestId('wf-filters-chip'));
    expect(screen.getByTestId('wf-filters-door-lens-text')).toHaveTextContent('Showing 1 spot');
  });

  it('desktop: Clear inside the panel lifts the lens, keeps the panel open and puts focus on its first control', async () => {
    phoneState.isMobile = false;
    await renderMap({ planHandoff: DOOR });
    fireEvent.click(screen.getByTestId('wf-filters-chip'));
    await act(async () => { fireEvent.click(screen.getByTestId('wf-filters-door-lens-clear')); });
    const panel = screen.getByTestId('wf-filters-panel');
    expect(screen.queryByTestId('wf-filters-door-lens')).not.toBeInTheDocument();
    expect(panel).toBeInTheDocument();
    expect(panel.contains(document.activeElement)).toBe(true);
    expect(screen.queryByTestId('wf-filters-badge')).not.toBeInTheDocument();
  });

  it('desktop: "Clear all" lifts a door lens that stands alone', async () => {
    phoneState.isMobile = false;
    await renderMap({ planHandoff: DOOR });
    fireEvent.click(screen.getByTestId('wf-filters-chip'));
    await act(async () => { fireEvent.click(screen.getByTestId('clear-all-filters')); });
    expect(screen.queryByTestId('wf-filters-door-lens')).not.toBeInTheDocument();
    expect(screen.queryByTestId('wf-filters-badge')).not.toBeInTheDocument();
  });
});
