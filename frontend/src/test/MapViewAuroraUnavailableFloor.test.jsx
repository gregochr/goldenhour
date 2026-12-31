/**
 * `MapView` — when the alert ends under the reader, Night stays on the same night and moves to dark sky
 * (night-nav-plan.md "Staying put"), and leaves the rating floor as the reader had it: on the page, and for the next
 * visit.
 *
 * <h2>The defect this pins</h2>
 *
 * <p>The rating floor (`minStars`) is a "this and above" threshold that always holds a value: its initialiser returns
 * a saved 1–5 or `DEFAULT_MIN_STARS` (3★+). An earlier effect that moved the map off aurora set it to `null` and
 * cleared the saved floor, so every star button read pressed, the Filters chip counted a floor nobody chose, the pins
 * ignored it, and the next visit opened on the default. No reader asks for the change of layer, so it touches nothing
 * the reader set. (An explicit kind change still resets it: `MapViewStarFilter.test.jsx` pins that.)
 *
 * <h2>The route</h2>
 *
 * <p>The served night drops its aurora block once the alert is over (`GET /api/nights`), and the status goes quiet
 * with it. The layer falls back on the night on screen and the status region says so.
 *
 * <h2>Why the real provider</h2>
 *
 * <p>An alert ends through `AuroraStatusProvider`: a poll or a window focus publishes a fresh status through context.
 * `MapView` is `React.memo`'d, so the ref-backed `useAuroraStatus` stub the older sibling files use reaches it only on
 * a render something else causes. Only context delivers the change the way production does
 * (`MapViewAuroraLiveFetch.test.jsx` sets out the recipe).
 *
 * <p>The floor tests start on a SAVED 4★+ floor, or on none: a floor already at the default cannot tell "left alone"
 * from "reset to the default", and a saved one cannot tell "left alone" from a reset that happens to land on the same
 * value. The rest pin the other half of the decision: a drive-time filter stands.
 */
import './mapViewLeafletMocks.jsx';
import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, render, screen, fireEvent, within, waitFor } from '@testing-library/react';

let mockRole = 'PRO_USER';
vi.mock('../context/AuthContext.jsx', () => ({ useAuth: () => ({ role: mockRole }) }));
vi.mock('../hooks/useIsMobile.js', () => ({ useIsMobile: () => false }));
// ⚠️ `useAuroraStatus` and `AuroraStatusContext` are deliberately NOT mocked — see the file header.
vi.mock('../hooks/useAuroraViewline.js', () => ({ useAuroraViewline: () => ({ viewline: null }) }));
vi.mock('../api/auroraApi.js', () => ({
  getAuroraNights: vi.fn().mockResolvedValue({ nights: [], currentNightEndsAt: null }),
  getAuroraStatus: vi.fn(),
  getAuroraAlert: vi.fn().mockResolvedValue(null),
  getAuroraLocations: vi.fn(),
  getAuroraForecastResults: vi.fn(),
}));
vi.mock('../api/astroApi.js', () => ({
  getAstroConditions: vi.fn().mockResolvedValue([]),
}));
vi.mock('../api/settingsApi.js', () => ({}));
vi.mock('../api/travelDayApi.js', () => ({ fetchTravelDayRanges: vi.fn().mockResolvedValue([]) }));
vi.mock('../components/BottomSheet.jsx', () => ({ default: ({ children }) => <div>{children}</div> }));
vi.mock('../components/InfoTip.jsx', () => ({ default: () => null }));
vi.mock('../components/AuroraViewlineOverlay.jsx', () => ({ default: () => null }));
import { focusPastGap } from './pollGap.js';
import MapView from '../components/MapView.jsx';
import { AuroraStatusProvider } from '../context/AuroraStatusContext.jsx';
import { getAuroraStatus, getAuroraLocations, getAuroraForecastResults } from '../api/auroraApi.js';
import { auroraBlock, night, readyNights } from './nightFixtures.js';

/**
 * 15:00 UK on the 13th: tonight's alert, with the 13th's sunset (20:30 UK) still to come. An afternoon on
 * purpose. The map lands on THE_NIGHT's sunset whatever the hour, and only before that sunset is it a
 * window still ahead — after it, the overlay shows one already over, a question of its own. Nothing
 * this file pins about the floor depends on the hour.
 */
const AFTERNOON = '2026-08-13T14:00:00Z';
const THE_NIGHT = '2026-08-13';

/** A running alert, as `GET /api/aurora/status` reports one. */
const ALERT = { level: 'MODERATE', active: true, currentNightDate: THE_NIGHT };
/** The same endpoint once the alert is over: the state machine is back to IDLE. */
const ALL_CLEAR = { level: 'QUIET', active: false, currentNightDate: THE_NIGHT };

/** The floor this reader saved on an earlier visit — deliberately not the default (file header). */
const SAVED_FLOOR = '4';

/**
 * THE_NIGHT's sunset, one place at each rating from 2★ to 5★.
 */
const sunsetOn = (rating) => new Map([[THE_NIGHT, {
  sunset: { rating, solarEventTime: `${THE_NIGHT}T19:30:00`, fierySkyPotential: 60, goldenHourPotential: 55 },
}]]);
const LOCATIONS = [
  { name: 'Kielder', lat: 55.23, lon: -2.58, forecastsByDate: sunsetOn(2), locationType: ['LANDSCAPE'] },
  { name: 'Cheviot', lat: 55.48, lon: -2.15, forecastsByDate: sunsetOn(3), locationType: ['LANDSCAPE'] },
  { name: 'Hexham', lat: 54.97, lon: -2.10, forecastsByDate: sunsetOn(4), locationType: ['LANDSCAPE'] },
  { name: 'Alnmouth', lat: 55.39, lon: -1.61, forecastsByDate: sunsetOn(5), locationType: ['SEASCAPE'] },
];

/** The live alert's scores. */
const LIVE = [
  { location: { name: 'Kielder', lat: 55.23, lon: -2.58 }, stars: 4, summary: 'Clear to the north' },
  { location: { name: 'Cheviot', lat: 55.48, lon: -2.15 }, stars: 3, summary: 'Thin cloud' },
];

/** The dates `GET /api/forecast` serves around THE_NIGHT — handed to the tab as the pane hands them. */
const FORECAST_DATES = ['2026-08-13', '2026-08-14', '2026-08-15'];

/** The served night while the alert runs, and once it is over: the aurora block goes. */
const NIGHTS_ALERT = readyNights([night(THE_NIGHT, { aurora: auroraBlock() })]);
const NIGHTS_CLEAR = readyNights([night(THE_NIGHT, { nightEvent: null })], { stamp: 's2' });

const ENDED = 'The aurora alert has ended: now showing dark sky.';

/** What `GET /api/aurora/status` answers with right now — each test moves it. */
let serverStatus;

/**
 * The provider first, and the map only once the status has landed. A map mounted in the same commit
 * renders with `status: null`, finds aurora unavailable, and leaves aurora mode before the alert is
 * known — so the change of event would happen on mount, not when the alert ends.
 */
async function openMap(mapElement) {
  let result;
  await act(async () => { result = render(<AuroraStatusProvider>{null}</AuroraStatusProvider>); });
  await act(async () => { result.rerender(<AuroraStatusProvider>{mapElement}</AuroraStatusProvider>); });
  return result;
}

/** Proves the live alert's scores have been requested and applied before the alert is ended. */
async function liveScoresLoaded() {
  await waitFor(() => expect(getAuroraLocations).toHaveBeenCalled());
  await act(async () => { await Promise.resolve(); });
}

const FLOOR_NAMES = ['Any', 'Maybe and up', 'Worth it'];

/** Asserts that the saved 4★+ floor is the one in force: "Worth it" pressed, the other two not. */
function expectWorthItPressed(group) {
  FLOOR_NAMES.forEach((name) => {
    expect(within(group).getByRole('button', { name }))
      .toHaveAttribute('aria-pressed', String(name === 'Worth it'));
  });
}

beforeEach(() => {
  localStorage.clear();
  mockRole = 'PRO_USER';
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(AFTERNOON));
  serverStatus = ALERT;
  getAuroraStatus.mockReset();
  // A new object per call, as a parsed response body is.
  getAuroraStatus.mockImplementation(() => Promise.resolve({ ...serverStatus }));
  getAuroraLocations.mockReset();
  getAuroraLocations.mockResolvedValue(LIVE);
  getAuroraForecastResults.mockReset();
  getAuroraForecastResults.mockResolvedValue([]);
});
afterEach(() => {
  vi.useRealTimers();
  localStorage.clear();
});

describe('the Map, when the alert ends while it is in aurora mode', () => {
  // An aurora handoff into the tab, as the banner's door hands one over. The forecast dates are passed so the
  // solar-window gate works as it does in production.
  const tab = (props = {}) => (
    <MapView
      locations={LOCATIONS}
      date={THE_NIGHT}
      forecastDates={FORECAST_DATES}
      autoEventType="AURORA"
      nights={NIGHTS_ALERT}
      {...props}
    />
  );

  /** Opens the tab in aurora mode and proves it is there, with the chip named `chipLabel`. */
  async function openInAurora(chipLabel, props = {}) {
    const view = await openMap(tab(props));
    await liveScoresLoaded();
    expect(screen.getByRole('button', { name: chipLabel })).toBeInTheDocument();
    expect(screen.getByTestId('wf-win-pill')).toHaveTextContent('Aurora');
    return view;
  }

  /** The alert ends: the status goes quiet, the served night drops its aurora, and the page regains focus. */
  async function endAlert(view, props = {}) {
    serverStatus = ALL_CLEAR;
    await act(async () => { focusPastGap(); });
    await act(async () => {
      view.rerender(<AuroraStatusProvider>{tab({ ...props, nights: NIGHTS_CLEAR })}</AuroraStatusProvider>);
    });
  }

  function openFilters(chip) {
    fireEvent.click(chip);
    expect(chip).toHaveAttribute('aria-expanded', 'true');
    return screen.getByRole('dialog', { name: 'Map filters' });
  }

  it('says that the alert has ended and keeps the same night, on dark sky', async () => {
    const view = await openInAurora('Filters');
    expect(screen.getByTestId('map-status').textContent).toBe('');

    await endAlert(view);

    expect(screen.getByTestId('map-status').textContent).toBe(ENDED);
    expect(screen.getByTestId('wf-win-pill')).toHaveTextContent('Tonight');
    expect(screen.getByTestId('wf-win-pill')).not.toHaveTextContent('Aurora');
  });

  it('says nothing where no alert was running: a stored night left by a door to tomorrow\'s sunrise', async () => {
    serverStatus = ALL_CLEAR;
    const view = await openMap(tab());

    await act(async () => {
      view.rerender(
        <AuroraStatusProvider>
          {tab({
            date: FORECAST_DATES[1],
            planHandoff: { source: 'plan', nonce: 2, date: FORECAST_DATES[1], eventType: 'SUNRISE', locationName: null },
          })}
        </AuroraStatusProvider>,
      );
    });

    expect(screen.getByTestId('map-status').textContent).toBe('');
  });

  describe('on a saved 4★+ floor', () => {
    beforeEach(() => { localStorage.setItem('mapFilterMinStars', SAVED_FLOOR); });

    it('still counts the saved floor as a filter', async () => {
      const view = await openInAurora('Filters 1');

      await endAlert(view);

      expect(screen.getByTestId('map-status').textContent).toBe(ENDED);
      // Reset to the default instead, the chip would read "Filters" and Clear all would be gone.
      const panel = openFilters(screen.getByRole('button', { name: 'Filters 1' }));
      expect(within(panel).getByRole('button', { name: 'Clear all' })).toBeInTheDocument();
    });

    it('keeps 4★+ pressed in the popover', async () => {
      const view = await openInAurora('Filters 1');

      await endAlert(view);
      // Opened by its test id, not its name: the count is the test above's to pin, so a floor reset to
      // the default fails here at the pressed state rather than at the chip.
      const panel = openFilters(screen.getByTestId('wf-filters-chip'));

      // Broken, `star >= null` pressed all five, so a lower floor read pressed.
      expectWorthItPressed(within(panel).getByRole('group', { name: 'Minimum rating' }));
    });

    it('keeps 4★+ saved, so the next map opens on it', async () => {
      const view = await openInAurora('Filters 1');

      await endAlert(view);
      expect(screen.getByTestId('map-status').textContent).toBe(ENDED);
      expect(localStorage.getItem('mapFilterMinStars')).toBe(SAVED_FLOOR);

      // The next visit: a fresh tab on THE_NIGHT's sunset, with no aurora handoff to leave.
      view.unmount();
      await openMap(tab({ autoEventType: 'SUNSET', nights: NIGHTS_CLEAR }));

      // Broken, the saved floor was cleared and this map opened on the 3★+ default (chip "Filters").
      const panel = openFilters(screen.getByRole('button', { name: 'Filters 1' }));
      expectWorthItPressed(within(panel).getByRole('group', { name: 'Minimum rating' }));
    });
  });

  describe('with a drive-time filter chosen in aurora mode', () => {
    it('keeps the drive-time filter', async () => {
      // A filter the reader sets for this visit only, never saved: it stands like the saved ones.
      // A measured reader: the tier buttons are disabled for one with no drive times (reach-scoped-card-plan R3).
      const props = { reachById: new Map([[1, { driveMinutes: 20, driveStatus: 'MEASURED' }]]) };
      const view = await openInAurora('Filters', props);
      fireEvent.click(screen.getByTestId('wf-filters-chip'));
      fireEvent.click(screen.getByTestId('drive-time-filter-45'));
      expect(screen.getByTestId('drive-time-filter-45')).toHaveAttribute('aria-pressed', 'true');

      await endAlert(view, props);

      expect(screen.getByTestId('map-status').textContent).toBe(ENDED);
      // Broken, the filter was reset to Any.
      expect(screen.getByTestId('drive-time-filter-45')).toHaveAttribute('aria-pressed', 'true');
    });
  });

  describe('on no saved floor', () => {
    it('counts no filter — the chip reads "Filters"', async () => {
      const view = await openInAurora('Filters');

      await endAlert(view);

      expect(screen.getByTestId('map-status').textContent).toBe(ENDED);
      // Broken, a null floor is not the default either, so the chip read "Filters (1)". (No separate
      // check that Clear all is absent: it shows exactly when the chip carries a count, so this exact
      // name already fails first.)
      openFilters(screen.getByRole('button', { name: 'Filters' }));
    });
  });
});
