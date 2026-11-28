/**
 * MapView's own selection-callout wiring (map-tab-v2-plan.md §3 P9), separate from the callout's
 * own content/anchoring (`MapCallout.test.jsx`) and from the chip-click reveal mechanics
 * (`MapViewChipSelect.test.jsx`). Covers:
 *
 * - The close ordering rule, which since map-landing L3 applies to `Esc` ALONE: one press closes
 *   the nearest open layer — a popover, if one is open — and takes the callout only on a second.
 *   A background CLICK no longer orders anything, because it no longer closes panels at all; it
 *   deselects, and that is its whole job (`docs/design/map-landing/README.md` §5).
 * - The inbound location handoff: the tab selects the location (a map-sourced `planHandoff`); there
 *   is no Leaflet popup to open any more (the overlay's went in overlay convergence C5).
 * - The four-day-sheet handoff: BOTH of the callout's routes reach `onOpenLocationSheet` with the
 *   `{id, name, regionName}` shape `WindowFirstShell.jsx`'s `sheetSpotOf` already normalises onto,
 *   differing only in the `inPlan` flag that says whether the tab moves with them.
 * - PR #734 review: a DELIBERATE selection outranks the pool's own rating/subject/drive/dark-sky
 *   filters. `selectedLoc` used to be resolved from `visibleLocations` (the FILTERED pool), so the
 *   every-window strip switching to a window where the selection sits below the min-stars default
 *   or is unscored dropped it out of the pool and unmounted the callout mid-interaction, and an
 *   inbound handoff to a location the reader's current filters exclude never produced a callout at
 *   all. Fixed by resolving `selectedLoc` from `locations` — the full enabled catalogue — instead.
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

/** Captured from whichever `useMapEvents({ click: ... })` call registers it — only
 * `MapBackgroundClickController` uses the `click` key on this tab (`BoundsTracker`'s `moveend`/
 * `zoomend` pair and `ZoomTracker`'s bare `zoomend` never collide with it). */
let capturedBackgroundClick = null;

vi.mock('react-leaflet', () => ({
  MapContainer: ({ children }) => <div>{children}</div>,
  TileLayer: () => null,
  Popup: ({ children }) => <div>{children}</div>,
  Polyline: () => null,
  useMapEvents: (handlers) => {
    if (handlers?.click) capturedBackgroundClick = handlers.click;
    return null;
  },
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

/** Every props object `MapView` has ever handed `MapLabels`, in render order (`MapViewReach
 * Measured.test.jsx`'s own pattern) — PR #734 review's own "verify the joined spot data exists"
 * ask: `spots` is `labelSpots`, and `chipCandidates`' P8 "the selected location always gets its
 * chip" guarantee can only force a chip for a spot that actually appears in this array. */
const mapLabelsCalls = [];
/** The probe: a button that selects the fixture spot, exactly like `MapViewChipSelect.test.jsx`'s
 * own mock. Its own placement/measurement is not this file's concern. */
vi.mock('../components/map/MapLabels.jsx', () => ({
  default: (props) => {
    mapLabelsCalls.push(props);
    return (
      <button type="button" data-testid="probe-chip" onClick={() => props.onSelect('Bamburgh-0')}>
        chip
      </button>
    );
  },
}));

/** The callout, mocked to a probe that exposes exactly what this file asserts on: whether it is
 * mounted at all (the selection state MapView feeds it), its own `rating` (PR #734 review — proves
 * a strip-switch shows that window's HONEST state rather than unmounting), a button that plays the
 * every-window strip's own `onSelectEv` action, and its TWO sheet routes (`onOpenSheet`, the prose's
 * `Four days here ›` peek, and `onOpenInPlan`, the actions row's tab move). Its own
 * content/anchoring is `MapCallout.test.jsx`'s job. */
vi.mock('../components/map/MapCallout.jsx', () => ({
  default: (props) => (
    <div data-testid="probe-callout">
      <span data-testid="probe-callout-name">{props.location?.name ?? ''}</span>
      <span data-testid="probe-callout-rating">{JSON.stringify(props.rating ?? null)}</span>
      <span data-testid="probe-callout-hourly">{JSON.stringify(props.hourlyRows ?? null)}</span>
      <span data-testid="probe-callout-daymode">{String(Boolean(props.dayMode))}</span>
      <span data-testid="probe-callout-event">{props.event?.id ?? 'none'}</span>
      {(props.evRows ?? []).map((row) => (
        <button
          key={row.id}
          type="button"
          data-testid={`probe-callout-select-ev-${row.kind}`}
          onClick={() => props.onSelectEv?.(row)}
        >
          {`select ${row.kind}`}
        </button>
      ))}
      <button type="button" data-testid="probe-callout-open-in-plan" onClick={() => props.onOpenInPlan?.()}>
        open in plan
      </button>
      <button type="button" data-testid="probe-callout-open-sheet" onClick={() => props.onOpenSheet?.()}>
        four days here
      </button>
    </div>
  ),
}));
// The docked place panel is what MapView mounts on every width but the phone; it takes the same probe as the card so the
// desktop cases below keep seeing the props MapView hands the place card.
vi.mock('../components/map/MapPlacePanel.jsx', () => ({
  default: (props) => (
    <div data-testid="probe-callout">
      <span data-testid="probe-callout-name">{props.location?.name ?? ''}</span>
      <span data-testid="probe-callout-rating">{JSON.stringify(props.rating ?? null)}</span>
      <span data-testid="probe-callout-hourly">{JSON.stringify(props.hourlyRows ?? null)}</span>
      <span data-testid="probe-callout-daymode">{String(Boolean(props.dayMode))}</span>
      <span data-testid="probe-callout-event">{props.event?.id ?? 'none'}</span>
      {(props.evRows ?? []).map((row) => (
        <button
          key={row.id}
          type="button"
          data-testid={`probe-callout-select-ev-${row.kind}`}
          onClick={() => props.onSelectEv?.(row)}
        >
          {`select ${row.kind}`}
        </button>
      ))}
      <button type="button" data-testid="probe-callout-open-in-plan" onClick={() => props.onOpenInPlan?.()}>
        open in plan
      </button>
      <button type="button" data-testid="probe-callout-open-sheet" onClick={() => props.onOpenSheet?.()}>
        four days here
      </button>
    </div>
  ),
}));

vi.mock('../context/AuthContext.jsx', () => ({ useAuth: () => ({ role: 'PRO_USER' }) }));
vi.mock('../hooks/useIsMobile.js', () => ({ useIsMobile: () => false }));
vi.mock('../hooks/useAuroraStatus.js', () => ({ useAuroraStatus: () => ({ status: null }) }));
vi.mock('../hooks/useAuroraViewline.js', () => ({ useAuroraViewline: () => ({ viewline: null }) }));
vi.mock('../api/auroraApi.js', () => ({
  getAuroraNights: vi.fn().mockResolvedValue({ nights: [], currentNightEndsAt: null }),
  getAuroraLocations: vi.fn().mockResolvedValue([]),
  getAuroraForecastResults: vi.fn().mockResolvedValue([]),
  getAuroraForecastAvailableDates: vi.fn().mockResolvedValue([]),
}));
vi.mock('../api/settingsApi.js', () => ({ getDriveTimes: vi.fn().mockResolvedValue({}) }));
/** Controllable per test (PR #734 review's strip-switch case needs a real ASTRO row to switch
 * to) — defaults to none, matching every OTHER describe block's fixture, which never mounts a
 * night row at all. */
let astroAvailableDatesResponse = [];
vi.mock('../api/astroApi.js', () => ({
  getAstroConditions: vi.fn().mockResolvedValue([]),
  getAstroAvailableDates: vi.fn(() => Promise.resolve(astroAvailableDatesResponse)),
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

async function screenFindProbe(testId = 'probe-chip') {
  await act(async () => {
    await new Promise((resolve) => { setTimeout(resolve, 0); });
  });
  const node = document.querySelector(`[data-testid="${testId}"]`);
  expect(node).toBeTruthy();
  return node;
}

async function selectTheSpot() {
  fireEvent.click(await screenFindProbe());
}

/**
 * A genuine background click, `mousedown` then `click` — the same two events one physical click
 * fires in a real browser, and in that order (`MapBackgroundClickController`'s own class doc: the
 * close-ordering fix depends on the snapshot happening on `mousedown`, before `WindowControl`'s own
 * `document`-level `mousedown` listener can close the menu the `click` handler still needs to see
 * as "was open"). Invoking the captured `click` handler alone — this suite's own shape before the
 * fix — skipped the snapshot entirely and always read the ref's initial `null`.
 */
function clickBackground() {
  act(() => {
    // ⚠️ No `mousedown` companion since map-landing L3: the controller no longer registers one,
    // because the branch that needed a trustworthy pre-`document` snapshot of `openMapMenu` is
    // gone with the popover-closing it guarded. `MapBackgroundClickController`'s class doc keeps
    // the timeline, since a future decision here would need the snapshot back.
    capturedBackgroundClick();
  });
}

beforeEach(() => {
  localStorage.clear();
  capturedBackgroundClick = null;
  astroAvailableDatesResponse = [];
  mapLabelsCalls.length = 0;
});

afterEach(() => {
  localStorage.clear();
  vi.clearAllMocks();
  vi.useRealTimers();
});

describe('MapView — a forecast of wildlife hides alone (no map event at all)', () => {
  // `heat.windows` empty and no forecast dates: `buildMapEvents` draws nothing, there is no
  // `activeMapEvent`, and until this the only selection surface (the callout) was mounted behind it —
  // a hide could be picked and nothing came of it.
  const hourly = (date) => [{
    solarEventTime: `${date}T08:00:00`, temperatureCelsius: 8, apparentTemperatureCelsius: 6,
    windSpeed: 4, windDirection: 180, precipitationProbabilityPercent: 20,
  }];
  const hide = (extra = {}) => ({
    ...makeLocation(),
    locationType: ['WILDLIFE'],
    forecastsByDate: new Map([[TODAY, { sunrise: null, sunset: null, hourly: hourly(TODAY) }]]),
    ...extra,
  });
  const noEvents = () => ({ ...heatProp(), windows: [] });

  it('⚠️ mounts the callout in DAY mode for a selected hide — with no event, and no synthetic one', async () => {
    await renderMap({ locations: [hide()], heat: noEvents(), forecastDates: [] });
    await selectTheSpot();
    expect(screen.getByTestId('probe-callout')).toBeInTheDocument();
    expect(screen.getByTestId('probe-callout-daymode')).toHaveTextContent('true');
    expect(screen.getByTestId('probe-callout-event')).toHaveTextContent('none');
  });

  it('says what is true in place of "No forecast to show." when hides carry a forecast', async () => {
    await renderMap({ locations: [hide()], heat: noEvents(), forecastDates: [] });
    expect(screen.getByTestId('wf-map-no-forecast'))
      .toHaveTextContent('No sunrise or sunset forecast to show. Wildlife hides still carry a comfort forecast.');
  });

  it('⚠️ the empty-state pill is for the UNSELECTED state: gone while the day card is up, back when it closes', async () => {
    // The card paints over the pill and leaves its two ends sticking out from behind it.
    await renderMap({ locations: [hide()], heat: noEvents(), forecastDates: [] });
    expect(screen.getByTestId('wf-map-no-forecast')).toBeInTheDocument();

    await selectTheSpot();
    expect(screen.getByTestId('probe-callout')).toBeInTheDocument();
    expect(screen.queryByTestId('wf-map-no-forecast')).toBeNull();

    clickBackground();
    expect(screen.queryByTestId('probe-callout')).toBeNull();
    expect(screen.getByTestId('wf-map-no-forecast')).toBeInTheDocument();
  });

  it('⚠️ a SKY location with no event keeps "No forecast to show." and gets no card', async () => {
    await renderMap({ locations: [makeLocation()], heat: noEvents(), forecastDates: [] });
    expect(screen.getByTestId('wf-map-no-forecast')).toHaveTextContent('No forecast to show.');
    await selectTheSpot();
    expect(screen.queryByTestId('probe-callout')).toBeNull();
  });

  it('a hide with NO hourly rows at all keeps "No forecast to show." — nothing true to add', async () => {
    await renderMap({
      locations: [hide({ forecastsByDate: new Map() })], heat: noEvents(), forecastDates: [],
    });
    expect(screen.getByTestId('wf-map-no-forecast')).toHaveTextContent('No forecast to show.');
  });

  it('⚠️ a roster WITH an event never takes day mode, for a hide or anything else', async () => {
    await renderMap({ locations: [hide()] });
    await selectTheSpot();
    expect(screen.getByTestId('probe-callout-daymode')).toHaveTextContent('false');
    expect(screen.getByTestId('probe-callout-event')).not.toHaveTextContent('none');
    expect(screen.queryByText(/Wildlife hides still carry/)).toBeNull();
  });
});

describe('MapView — hides with no solar forecast anywhere are not a "no forecast" window', () => {
  // (c) The regression the no-forecast hide rule must not touch: `forecastDates` holds only a PAST
  // date and the briefing serves nothing, so no solar row exists anywhere. That is the hides-only
  // state, not a rowless window, and the hide stays drawn with its comfort forecast.
  const YESTERDAY = '2026-01-14';
  const hide = () => ({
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
  });

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(`${TODAY}T12:00:00Z`));
  });

  it('keeps the hide drawn, says the comfort sentence, and selecting it mounts the day-mode callout', async () => {
    await renderMap({
      locations: [hide()], heat: { ...heatProp(), windows: [] }, forecastDates: [YESTERDAY],
    });

    expect(mapLabelsCalls.at(-1).spots).toHaveLength(1);
    expect(screen.getByTestId('wf-map-no-forecast'))
      .toHaveTextContent('Wildlife hides still carry a comfort forecast.');
    await selectTheSpot();
    expect(screen.getByTestId('probe-callout-daymode')).toHaveTextContent('true');
  });
});

describe('MapView — a selected place\'s hourly comfort rows reach the callout for the ACTIVE window\'s date', () => {
  // The callout reads them for a pure wildlife hide only; MapView's job is to hand it the rows of
  // the date on screen, straight off the per-date entry, and null when there are none.
  const hourly = (date) => [{
    solarEventTime: `${date}T08:00:00`, temperatureCelsius: 8, apparentTemperatureCelsius: 6,
    windSpeed: 4, windDirection: 180, precipitationProbabilityPercent: 20,
  }];
  const withHourly = (byDate) => ({
    ...makeLocation(),
    locationType: ['WILDLIFE'],
    forecastsByDate: new Map(byDate.map(([date, rows]) => [date, { sunrise: null, sunset: null, hourly: rows }])),
  });

  it('hands over the rows served for the window\'s own date', async () => {
    await renderMap({ locations: [withHourly([[TODAY, hourly(TODAY)]])] });
    await selectTheSpot();
    expect(JSON.parse(screen.getByTestId('probe-callout-hourly').textContent)).toEqual(hourly(TODAY));
  });

  it('follows the window: switching the callout to the next day\'s window hands over THAT day\'s rows', async () => {
    // The parent owns `date` in the app (`App` takes the forwarded date), so the harness does too.
    const NEXT = '2026-01-16';
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(`${TODAY}T12:00:00Z`));
    const heat = heatProp();
    heat.windows = [
      ...heat.windows,
      { key: `${NEXT}:SUNSET`, date: NEXT, targetType: 'SUNSET', label: 'Tomorrow sunset', time: '16:14', bestRating: 4, conf: 1 },
    ];
    heat.pointsByKey.set(`${NEXT}:SUNSET`, [{
      id: SPOT.id, name: SPOT.name, lat: SPOT.lat, lng: SPOT.lng, rid: SPOT.rid, r: [4],
    }]);
    const locations = [withHourly([[TODAY, hourly(TODAY)], [NEXT, hourly(NEXT)]])];
    function Harness() {
      const [d, setD] = React.useState(TODAY);
      return (
        <MapView
          locations={locations} date={d} onSelectDate={setD} forecastDates={[TODAY, NEXT]}
          autoEventType={null} heat={heat}
        />
      );
    }
    await act(async () => { render(<Harness />); });
    await selectTheSpot();
    expect(JSON.parse(screen.getByTestId('probe-callout-hourly').textContent)).toEqual(hourly(TODAY));

    const solarButtons = await screen.findAllByTestId('probe-callout-select-ev-solar');
    await act(async () => { fireEvent.click(solarButtons[solarButtons.length - 1]); });

    expect(JSON.parse(screen.getByTestId('probe-callout-hourly').textContent)).toEqual(hourly(NEXT));
  });

  it('⚠️ hands over null on an astro NIGHT window even though the `date` prop holds daylight rows', async () => {
    // The night row is kept local, so `date` stays TODAY while the active window is the night. The
    // rows are a daylight forecast: reading `.get(date)` would hand today's through under a night.
    astroAvailableDatesResponse = [TODAY];
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(`${TODAY}T12:00:00Z`));
    await renderMap({ locations: [withHourly([[TODAY, hourly(TODAY)]])] });
    await selectTheSpot();
    expect(JSON.parse(screen.getByTestId('probe-callout-hourly').textContent)).toEqual(hourly(TODAY));

    const astroButton = await screenFindProbe('probe-callout-select-ev-astro');
    await act(async () => { fireEvent.click(astroButton); });

    expect(screen.getByTestId('probe-callout-hourly')).toHaveTextContent('null');
  });

  it('hands over null, not another day\'s rows, when the window\'s date holds none', async () => {
    await renderMap({ locations: [withHourly([['2026-01-16', hourly('2026-01-16')]])] });
    await selectTheSpot();
    expect(screen.getByTestId('probe-callout-hourly')).toHaveTextContent('null');
  });
});

describe('MapView — a background click deselects, and closes no panel (L3)', () => {
  it('a click WITH a popover open leaves the popover AND deselects — one press, one job', async () => {
    // ⚠️ **Inverted at map-landing L3.** This used to assert the opposite: the press closed the
    // popover and spared the callout, under an ordering rule that existed because one press could
    // do two things. It cannot any more — a press on the map closes no panel at all — so the only
    // thing left for it to do is the one the design carves out: "tapping bare ground still
    // deselects a location, because that is a selection, not a panel".
    await renderMap();
    await selectTheSpot();
    expect(screen.getByTestId('probe-callout')).toBeInTheDocument();

    fireEvent.click(screen.getByTestId('wf-win-pill'));
    expect(screen.getByTestId('wf-win-menu')).toBeInTheDocument();

    expect(capturedBackgroundClick).toBeTypeOf('function');
    clickBackground();

    expect(screen.getByTestId('wf-win-menu')).toBeInTheDocument();
    expect(screen.queryByTestId('probe-callout')).toBeNull();
  });

  it('a click with NO popover open closes the callout instead', async () => {
    await renderMap();
    await selectTheSpot();
    expect(screen.getByTestId('probe-callout')).toBeInTheDocument();

    expect(capturedBackgroundClick).toBeTypeOf('function');
    clickBackground();

    expect(screen.queryByTestId('probe-callout')).toBeNull();
  });

});

describe('MapView — Esc closes menus, THEN the callout', () => {
  it('the first Esc closes an open menu and leaves the callout selected', async () => {
    await renderMap();
    await selectTheSpot();
    fireEvent.click(screen.getByTestId('wf-win-pill'));
    expect(screen.getByTestId('wf-win-menu')).toBeInTheDocument();

    fireEvent.keyDown(screen.getByTestId('wf-win-pill'), { key: 'Escape' });

    expect(screen.queryByTestId('wf-win-menu')).toBeNull();
    expect(screen.getByTestId('probe-callout')).toBeInTheDocument();
  });

  it('a SECOND Esc, with no menu left open, closes the callout', async () => {
    await renderMap();
    await selectTheSpot();
    fireEvent.click(screen.getByTestId('wf-win-pill'));
    fireEvent.keyDown(screen.getByTestId('wf-win-pill'), { key: 'Escape' });
    expect(screen.queryByTestId('wf-win-menu')).toBeNull();

    fireEvent.keyDown(screen.getByTestId('wf-win-pill'), { key: 'Escape' });

    expect(screen.queryByTestId('probe-callout')).toBeNull();
  });

  it('Esc with nothing open at all does nothing (no crash, no stray selection change)', async () => {
    await renderMap();
    fireEvent.keyDown(screen.getByTestId('wf-win-pill'), { key: 'Escape' });
    expect(screen.queryByTestId('probe-callout')).toBeNull();
  });

  it('stands down for a PANEL too, not just the selection — one press must not reach two layers', async () => {
    // ⚠️ **The arm the sibling test's word "entirely" was claiming and never reached.** It opens no
    // panel, so it never exercises the branch that closes one — and L3's first cut put that branch
    // ABOVE the foreign-modal check, making the stand-down unreachable whenever a panel was open.
    // The state is ordinary since L3: a press on the map no longer closes the panel on the way to
    // opening the sheet, so "panel open behind a foreign modal" is what a reader who opened Filters
    // and then pressed `Four days here ›` is looking at. One Escape then closed the sheet AND the
    // panel behind it — `map-tab-v2-plan.md` O-20's named defect — and with a modal that does not
    // close on Escape at all (`UserSettingsModal`), a panel the reader could not see.
    await renderMap();
    fireEvent.click(screen.getByTestId('wf-win-pill'));
    expect(screen.getByTestId('wf-win-menu')).toBeInTheDocument();

    const foreign = document.createElement('div');
    foreign.setAttribute('role', 'dialog');
    foreign.setAttribute('aria-modal', 'true');
    document.body.appendChild(foreign);
    // ⚠️ The key goes to the map frame, NOT the pill: the pill is inside `WindowControl`'s own
    // root, so its subtree handler would close the menu on its own and the pane-level branch this
    // test is about would never be the thing under observation. Pressing on the frame is also the
    // realistic case — L3 is what makes "panel open, focus on the map" ordinary.
    try {
      fireEvent.keyDown(screen.getByTestId('map-container'), { key: 'Escape' });
      expect(screen.getByTestId('wf-win-menu')).toBeInTheDocument();
    } finally {
      foreign.remove();
    }

    // And it lands the moment the modal goes — a stand-down, not a latch.
    fireEvent.keyDown(screen.getByTestId('map-container'), { key: 'Escape' });
    expect(screen.queryByTestId('wf-win-menu')).toBeNull();
  });

  it('stands DOWN entirely while a foreign modal is over the map — the peek keeps its selection', async () => {
    // ⚠️ Measured in a real browser before the guard existed: `Four days here ›` opens the four-day
    // sheet WITHOUT leaving the Map tab, the sheet dismisses on a document-level Escape listener of
    // its own, and the callout button underneath it still held focus — so one press closed the
    // sheet AND deselected the location, which is the whole of what the peek is for. The sheet is
    // rendered by the shell, outside this pane, so it is stood in for here by a modal appended to
    // `document.body`.
    await renderMap();
    await selectTheSpot();
    const foreign = document.createElement('div');
    foreign.setAttribute('role', 'dialog');
    foreign.setAttribute('aria-modal', 'true');
    document.body.appendChild(foreign);
    try {
      fireEvent.keyDown(screen.getByTestId('wf-win-pill'), { key: 'Escape' });
      expect(screen.getByTestId('probe-callout')).toBeInTheDocument();
    } finally {
      foreign.remove();
    }
    // And the press lands again the moment that modal goes, so this is a stand-down, not a latch.
    fireEvent.keyDown(screen.getByTestId('wf-win-pill'), { key: 'Escape' });
    expect(screen.queryByTestId('probe-callout')).toBeNull();
  });

  it('a modal INSIDE the pane does not suppress it — containment, not "any dialog"', async () => {
    // The overlay's phone `BottomSheet` is rendered by this component; a future in-pane dialog would
    // be too. Suppressing on "any open dialog" would silently change their behaviour, so the guard
    // tests containment and this pins the half a `querySelector` alone would get wrong.
    await renderMap();
    await selectTheSpot();
    const pill = screen.getByTestId('wf-win-pill');
    const inPane = document.createElement('div');
    inPane.setAttribute('role', 'dialog');
    inPane.setAttribute('aria-modal', 'true');
    pill.closest('.wf-map-tab').appendChild(inPane);
    try {
      fireEvent.keyDown(pill, { key: 'Escape' });
      expect(screen.queryByTestId('probe-callout')).toBeNull();
    } finally {
      inPane.remove();
    }
  });
});

describe('MapView — both callout routes reach the shell handoff', () => {
  it('calls onOpenLocationSheet with the sheet-spot shape AND the window on screen', async () => {
    const onOpenLocationSheet = vi.fn();
    await renderMap({ onOpenLocationSheet });
    await selectTheSpot();
    fireEvent.click(screen.getByTestId('probe-callout-open-in-plan'));
    expect(onOpenLocationSheet).toHaveBeenCalledTimes(1);
    const [handoff] = onOpenLocationSheet.mock.calls[0];
    expect(handoff).toMatchObject({ id: SPOT.id, name: SPOT.name, regionName: SPOT.rid });
    // ⚠️ The window is load-bearing, not decoration (increment §1). Without it the sheet seeds its
    // expansion on its own BEST window and its footer hands back the best-RATED one — so a reader
    // who clicked a narrative on Tonight Sunset arrived to find it behind a closed disclosure.
    // Two review lenses found that independently against the first cut of this handoff.
    expect(handoff.date).toBeTruthy();
    expect(handoff.targetType).toBeTruthy();
  });

  it('marks the routes apart by `inPlan` ALONE — same spot, same window, different destination', async () => {
    // ⚠️ The whole of what separates the peek from the tab move. Anything else that differed
    // between the two payloads would be a way for one route to seed a sheet the other could not.
    const onOpenLocationSheet = vi.fn();
    await renderMap({ onOpenLocationSheet });
    await selectTheSpot();
    fireEvent.click(screen.getByTestId('probe-callout-open-sheet'));
    fireEvent.click(screen.getByTestId('probe-callout-open-in-plan'));
    expect(onOpenLocationSheet).toHaveBeenCalledTimes(2);
    const [peek] = onOpenLocationSheet.mock.calls[0];
    const [toPlan] = onOpenLocationSheet.mock.calls[1];
    expect(peek.inPlan).toBe(false);
    expect(toPlan.inPlan).toBe(true);
    expect({ ...peek, inPlan: null }).toEqual({ ...toPlan, inPlan: null });
  });
});

describe('MapView — an inbound location handoff (map-tab-v2-plan.md §3 P9)', () => {
  it('selects the location and shows its callout', async () => {
    vi.useFakeTimers();
    await renderMap({
      planHandoff: { source: 'map', eventType: 'SUNSET', date: TODAY, locationName: 'Bamburgh-0', nonce: 1 },
    });
    await act(async () => { vi.advanceTimersByTime(700); });
    expect(screen.getByTestId('probe-callout-name')).toHaveTextContent('Bamburgh-0');
  });
});

describe('MapView — a deliberate selection outranks the pool\'s own filters (PR #734 review)', () => {
  it('a strip-switch to an UNSCORED window keeps the callout mounted, showing that window\'s honest state', async () => {
    // A real ASTRO row to switch to — `astroAvailableDatesResponse` makes `buildMapEvents` build
    // one for TODAY; `getAstroConditions` (mocked to `[]` file-wide) means NOBODY has an astro
    // rating, so this location's own is `null` — below-threshold in the sense that matters here:
    // `getRatingForLocation`'s ASTRO branch returns null, and the default filter (showUnrated
    // false) would drop a null-rated, non-wildlife location from `visibleLocations` outright.
    astroAvailableDatesResponse = [TODAY];
    // ⚠️ Pinned to TODAY, because the astro row this test switches to exists only while its night is
    // not over (D-14, map-tab-v2-plan.md §5). TODAY is a fixed January date: against the real wall
    // clock it has been over since then, and this test passed only because night rows used to carry
    // no clip at all — the wall clock was in the fixture without anyone having put it there.
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(`${TODAY}T12:00:00Z`));
    await renderMap();
    await selectTheSpot();
    expect(screen.getByTestId('probe-callout-name')).toHaveTextContent('Bamburgh-0');
    // The SUNSET window's own served rating (5★) — the premise, not incidental: proves the
    // callout really did start on a SCORED window before the switch.
    expect(screen.getByTestId('probe-callout-rating')).toHaveTextContent('5');

    const astroButton = await screenFindProbe('probe-callout-select-ev-astro');
    await act(async () => { fireEvent.click(astroButton); });

    // The regression this test exists to catch: reading `selectedLoc` off `visibleLocations`
    // dropped this location from the pool the instant its CURRENT window's rating went null,
    // unmounting the callout mid-interaction — exactly when the reader asked "how is THIS place
    // on THAT window". The fix keeps it mounted, showing the honest (unscored) state rather than
    // vanishing or lying about a rating that does not exist for this window.
    expect(screen.getByTestId('probe-callout')).toBeInTheDocument();
    expect(screen.getByTestId('probe-callout-name')).toHaveTextContent('Bamburgh-0');
    expect(screen.getByTestId('probe-callout-rating')).toHaveTextContent('null');
  });

  it('an inbound handoff to a location the current filters exclude still opens the callout', async () => {
    // Rated 1★ — below `DEFAULT_MIN_STARS` (3), so this location never appears in
    // `visibleLocations`/`labelSpots` under the map's own default filter. The handoff's `locationName`
    // already resolves against `locations` (the full roster) to set `selectedLocationName`
    // correctly; the regression was `selectedLoc` — the variable the callout actually reads —
    // still coming from the filtered pool, so the callout never appeared.
    const FILTERED_OUT_SPOT = {
      id: 2, name: 'Low-rated', lat: 55.7, lon: -1.8, regionName: 'North East', bortleClass: 4,
    };
    const filteredOutLocation = {
      ...FILTERED_OUT_SPOT,
      lng: FILTERED_OUT_SPOT.lon,
      locationType: ['LANDSCAPE'],
      forecastsByDate: new Map([[TODAY, {
        sunset: { rating: 1, solarEventTime: `${TODAY}T16:12:00`, fierySkyPotential: 10, goldenHourPotential: 10 },
      }]]),
    };
    vi.useFakeTimers();
    await renderMap({
      locations: [makeLocation(), filteredOutLocation],
      planHandoff: { source: 'map', eventType: 'SUNSET', date: TODAY, locationName: 'Low-rated', nonce: 1 },
    });
    await act(async () => { vi.advanceTimersByTime(700); });

    expect(screen.getByTestId('probe-callout')).toBeInTheDocument();
    expect(screen.getByTestId('probe-callout-name')).toHaveTextContent('Low-rated');
    // The label-chip guarantee (P8's "the selected location always gets its chip", `chipCandidates`
    // in `utils/mapLabels.js`) can only fire for a spot that exists in `labelSpots` at all — a
    // location filtered out of `scopedVisibleLocations` never reaches it unless `MapView` appends
    // the selected location's own row. Verified directly here rather than assumed: `spots` is the
    // exact array `MapLabels`/`chipCandidates` see.
    const lastSpots = mapLabelsCalls.at(-1).spots;
    expect(lastSpots.some((s) => s.name === 'Low-rated')).toBe(true);
  });
});
