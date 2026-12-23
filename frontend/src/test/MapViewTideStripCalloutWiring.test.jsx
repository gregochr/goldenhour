/**
 * What only `MapView` can prove about its place card: the briefing's slot index, the reader's role and the outcome
 * ratings reach it, a phone mounts no tide strip, and the phone's counts footer stays in the accessibility tree. The
 * file keeps its name from the strip-height wiring it also held, which went with the marker-anchored phone card.
 */
import React from 'react';
import {
  describe, it, expect, vi, beforeEach, afterEach,
} from 'vitest';
import { act, render, fireEvent, screen } from '@testing-library/react';

vi.mock('leaflet', () => {
  const icon = () => ({});
  const divIcon = (options) => ({ options });
  const point = (x, y) => ({ x, y });
  return { default: { icon, divIcon, point }, icon, divIcon, point };
});
vi.mock('leaflet/dist/leaflet.css', () => ({}));

vi.mock('react-leaflet', () => ({
  MapContainer: ({ children }) => <div>{children}</div>,
  TileLayer: () => null,
  Popup: ({ children }) => <div>{children}</div>,
  Polyline: () => null,
  useMapEvents: () => null,
  useMap: () => ({
    eachLayer: () => {},
    getContainer: () => ({ clientHeight: 500 }),
    getZoom: () => 9,
    once: () => {},
    off: () => {},
    flyTo: () => {},
    fitBounds: () => {},
  }),
}));

vi.mock('../components/MapHeatLayer.jsx', () => ({ default: () => <div /> }));

/** The selection probe — `MapViewSelectionOrdering.test.jsx`'s own pattern: a button that selects
 * the fixture spot, so `selectedLoc && (activeMapEvent || hideDayCard)` goes true and the real
 * `MapCallout` mount (below, itself replaced with a probe) actually renders. */
vi.mock('../components/map/MapLabels.jsx', () => ({
  default: (props) => (
    <button type="button" data-testid="probe-chip" onClick={() => props.onSelect('Bamburgh-0')}>
      chip
    </button>
  ),
}));

/** Every `slotIndex` `MapCallout` was handed (unrated-verdict-plan.md U2, Codex #1140 round 2). */
const calloutSlotIndexes = [];
/** Every `{userRole, ratings}` pair `MapCallout` was handed (outcome-rating-plan.md §2 #5). */
const calloutRatingProps = [];
vi.mock('../components/map/MapCallout.jsx', () => ({
  default: (props) => {
    calloutSlotIndexes.push(props.slotIndex);
    calloutRatingProps.push({ userRole: props.userRole, ratings: props.ratings });
    return <div data-testid="probe-callout" />;
  },
}));
// MapView mounts the docked place panel on every width but the phone: it takes the card's probe above.
vi.mock('../components/map/MapPlacePanel.jsx', () => import('../components/map/MapCallout.jsx'));

/** Stands in for the toolbar, whose Tide button is the strip's only mount. */
vi.mock('../components/map/MapToolbar.jsx', () => ({
  default: () => {
    return (
      <button
        type="button"
        data-testid="probe-tide-strip"
      >
        tide strip
      </button>
    );
  },
}));

vi.mock('../context/AuthContext.jsx', () => ({ useAuth: () => ({ role: 'PRO_USER' }) }));
let mockIsMobile = false;
vi.mock('../hooks/useIsMobile.js', () => ({ useIsMobile: () => mockIsMobile }));
vi.mock('../hooks/useAuroraStatus.js', () => ({ useAuroraStatus: () => ({ status: null }) }));
vi.mock('../hooks/useAuroraViewline.js', () => ({ useAuroraViewline: () => ({ viewline: null }) }));
vi.mock('../api/auroraApi.js', () => ({
  getAuroraNights: vi.fn().mockResolvedValue({ nights: [], currentNightEndsAt: null }),
  getAuroraLocations: vi.fn().mockResolvedValue([]),
  getAuroraForecastResults: vi.fn().mockResolvedValue([]),
  getAuroraForecastAvailableDates: vi.fn().mockResolvedValue([]),
}));
vi.mock('../api/settingsApi.js', () => ({}));
vi.mock('../api/astroApi.js', () => ({
  getAstroConditions: vi.fn().mockResolvedValue([]),
  getAstroAvailableDates: vi.fn().mockResolvedValue([]),
}));
vi.mock('../api/travelDayApi.js', () => ({ fetchTravelDayRanges: vi.fn().mockResolvedValue([]) }));
vi.mock('../components/BottomSheet.jsx', () => ({ default: ({ children }) => <div>{children}</div> }));
vi.mock('../components/InfoTip.jsx', () => ({ default: () => null }));
vi.mock('../components/AuroraViewlineOverlay.jsx', () => ({ default: () => null }));

import MapView from '../components/MapView.jsx';

const TODAY = '2026-01-15';

const SPOT = {
  id: 1, name: 'Bamburgh-0', lat: 55.61, lng: -1.71, rid: 'North East', bortleClass: 4,
};

function heatProp() {
  return {
    enabled: true,
    hasHome: false,
    spots: [SPOT],
    areaSpots: [SPOT],
    pointsByKey: new Map([[`${TODAY}:SUNSET`, [{
      id: SPOT.id, name: SPOT.name, lat: SPOT.lat, lng: SPOT.lng, rid: SPOT.rid, r: [5],
    }]]]),
    windows: [{
      key: `${TODAY}:SUNSET`, date: TODAY, targetType: 'SUNSET', label: 'Tonight sunset', time: '16:12', bestRating: 5, conf: 1,
    }],
    areaBounds: [[54.3, -3.4], [55.7, -1.3]],
    catalogueBounds: [[54.3, -3.4], [55.7, -1.3]],
  };
}

function makeLocation() {
  return {
    id: SPOT.id,
    name: SPOT.name,
    lat: SPOT.lat,
    lon: SPOT.lng,
    regionName: SPOT.rid,
    bortleClass: SPOT.bortleClass,
    locationType: ['LANDSCAPE'],
    forecastsByDate: new Map([[TODAY, {
      sunset: { rating: 5, solarEventTime: `${TODAY}T16:12:00`, fierySkyPotential: 70, goldenHourPotential: 60 },
    }]]),
  };
}

async function renderMap(props = {}) {
  let result;
  await act(async () => {
    result = render(
      <MapView
        locations={[makeLocation()]}
        date={TODAY}
        autoEventType={null}
        heat={heatProp()}
        {...props}
      />,
    );
  });
  return result;
}

async function screenFindProbe(testId) {
  await act(async () => {
    await new Promise((resolve) => { setTimeout(resolve, 0); });
  });
  const node = document.querySelector(`[data-testid="${testId}"]`);
  expect(node).toBeTruthy();
  return node;
}

async function selectTheSpot() {
  fireEvent.click(await screenFindProbe('probe-chip'));
}

beforeEach(() => {
  localStorage.clear();
  mockIsMobile = false;
  calloutSlotIndexes.length = 0;
  calloutRatingProps.length = 0;
});

afterEach(() => {
  localStorage.clear();
  vi.clearAllMocks();
});

describe('MapView — slotIndex reaches MapCallout (unrated-verdict-plan.md U2, Codex #1140 round 2)', () => {
  it('hands the callout the SAME briefing slot index it was given, by identity', async () => {
    // The callout reads a slot's own served verdict from it where the scores endpoint has no row.
    // `MapCallout.test.jsx` hands the prop in directly, so only this proves MapView forwards it.
    const slotIndex = { byId: new Map(), byName: new Map() };
    await renderMap({ slotIndex });
    await selectTheSpot();
    expect(screen.getByTestId('probe-callout')).toBeInTheDocument();
    expect(calloutSlotIndexes.at(-1)).toBe(slotIndex);
  });
});

describe('MapView — the rating block\'s inputs reach MapCallout (outcome-rating-plan.md §2 #5)', () => {
  it('hands the callout the reader\'s role and the pane\'s outcomeRatings object, by identity', async () => {
    // `MapCallout.test.jsx` hands both in directly, and `WindowFirstMapPaneRatings.test.jsx` proves
    // the pane hands `MapView` the object; only this proves `MapView` forwards them, role from its
    // own `useAuth` (mocked above as PRO_USER).
    const outcomeRatings = {
      loaded: true, mine: new Map(), saving: new Set(), saveError: new Set(), rate: () => {}, clearSaveError: () => {},
    };
    await renderMap({ outcomeRatings });
    await selectTheSpot();
    expect(calloutRatingProps.at(-1)).toEqual({ userRole: 'PRO_USER', ratings: outcomeRatings });
    expect(calloutRatingProps.at(-1).ratings).toBe(outcomeRatings);
  });

  it('hands the callout NO ratings when the pane offers none (a rewind)', async () => {
    await renderMap();
    await selectTheSpot();
    expect(calloutRatingProps.at(-1).ratings).toBeNull();
  });
});

describe('MapView — the MapTideStrip mount', () => {
  it('⚠️ M3: no MapTideStrip mounts on the phone at all any more — the peek sheet\'s Tide section replaced it', async () => {
    mockIsMobile = true;
    await renderMap();
    await selectTheSpot();

    expect(document.querySelectorAll('[data-testid="probe-tide-strip"]')).toHaveLength(0);
  });

  it('exactly ONE MapTideStrip mount exists on the desktop/tablet viewport — the phone caller is gone, not merely inert', async () => {
    await renderMap();
    expect(document.querySelectorAll('[data-testid="probe-tide-strip"]')).toHaveLength(1);
  });
});

/**
 * §6 Q8 (tide-window-plan.md, decided 2026-09-18, option 2): the phone counts footer used to be
 * `display: none` while the strip was on, which also removed it from the accessibility tree —
 * fixed by an `sr-only`-shaped CSS clip instead (pinned at the cascade level by
 * `mapPhoneChromeCascade.test.jsx`). jsdom does not resolve `index.css`'s real cascade (no
 * component test here renders a `<style>` tag full of it), so what THIS file can and must prove is
 * the React/DOM half of the fix: nothing in `MapView`'s own markup hides the footer from assistive
 * tech, or stops rendering it, once `wf-tide-strip-on` is the class in force — regardless of that
 * class, which is a pure CSS hook the real `MapTideStrip` toggles via `pane.classList.add`
 * (`MapTideStrip.jsx`), simulated here directly the same way `MapCallout.test.jsx`'s own tide-strip
 * band tests build a bare DOM sibling rather than wiring up a real served tide fact.
 */
describe('MapView — phone counts footer stays in the accessibility tree while the tide strip is on (tide-window-plan.md §6 Q8, decided)', () => {
  it('is present, carries no aria-hidden on itself or an ancestor, and its count text is still reachable', async () => {
    mockIsMobile = true;
    await renderMap();

    const pane = document.querySelector('.wf-map-tab');
    expect(pane).toBeTruthy();
    pane.classList.add('wf-tide-strip-on');

    const footer = screen.getByTestId('wf-map-counts-footer');
    expect(footer).not.toHaveAttribute('aria-hidden');
    for (let node = footer.parentElement; node; node = node.parentElement) {
      expect(node).not.toHaveAttribute('aria-hidden', 'true');
    }
    // `toHaveTextContent` reads accessibility-relevant text off real DOM nodes rather than
    // trusting a static stub — exact string (not merely the denominator) so a numerator
    // regression fails here too. This file's own scope is the React/DOM half of the fix (see the
    // doc comment above); the CSS half — that the footer paints nowhere while this class is set —
    // is `mapPhoneChromeCascade.test.jsx`'s job, since jsdom never applies `index.css` here.
    expect(footer).toHaveTextContent('1 of 1 shown');
  });
});
