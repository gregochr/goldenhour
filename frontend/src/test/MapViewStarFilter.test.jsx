/**
 * Tests for MapView's min-stars filter and localStorage persistence.
 *
 * MapView mounts Leaflet, which needs heavy mocking in JSDOM. Everything map-related
 * is stubbed here; tests focus solely on the star filter UI behaviour.
 */
import './mapViewLeafletMocks.jsx';
import { rosterHeat } from './rosterHeat.js';
import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, within } from '@testing-library/react';

// ── App dependencies ─────────────────────────────────────────────────────────

let mockRole = 'ADMIN';
vi.mock('../context/AuthContext.jsx', () => ({
  useAuth: () => ({ role: mockRole }),
}));

vi.mock('../hooks/useIsMobile.js', () => ({
  useIsMobile: () => false,
}));

vi.mock('../hooks/useAuroraStatus.js', () => ({
  useAuroraStatus: () => ({ status: null }),
}));

vi.mock('../api/auroraApi.js', () => ({
  getAuroraNights: vi.fn().mockResolvedValue({ nights: [], currentNightEndsAt: null }),
  getAuroraLocations: vi.fn().mockResolvedValue([]),
  getAuroraForecastResults: vi.fn().mockResolvedValue([]),
  getAuroraForecastAvailableDates: vi.fn().mockResolvedValue([]),
}));

// Stub heavy child components to keep render fast
vi.mock('../components/BottomSheet.jsx', () => ({
  default: ({ children }) => <div>{children}</div>,
}));
vi.mock('../components/InfoTip.jsx', () => ({
  default: () => null,
}));
// `MapLabels` needs a real Leaflet pane to place a chip (its own test's job); the counts footer, which
// reads the same filtered set, is what this file counts. Stubbed so a heat field can be offered.
vi.mock('../components/map/MapLabels.jsx', () => ({ default: () => <div data-testid="map-labels-stub" /> }));

// ── Test helpers ─────────────────────────────────────────────────────────────

import MapView from '../components/MapView.jsx';
import { buildScoreIndex } from '../utils/locationSheet.js';

// Fixed "today" + a pinned noon clock so the test's date and MapView's computed today always
// agree — previously flaked near local midnight when the machine-local date diverged from the
// component's. Only Date is faked, so testing-library's real timer-based waits keep working.
const TODAY = '2026-01-15';

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(`${TODAY}T12:00:00Z`));
});

afterEach(() => {
  vi.useRealTimers();
});

function makeForecastsByDate(rating = 4) {
  return new Map([
    [TODAY, {
      sunset: { rating, solarEventTime: `${TODAY}T18:00:00`, fierySkyPotential: 70, goldenHourPotential: 60 },
      sunrise: { rating, solarEventTime: `${TODAY}T06:00:00`, fierySkyPotential: 60, goldenHourPotential: 50 },
    }],
  ]);
}

function makeLocations(ratings = [4, 3, 2]) {
  return ratings.map((r, i) => ({
    name: `Loc${i}`,
    lat: 55 + i * 0.1,
    lon: -1.7,
    forecastsByDate: makeForecastsByDate(r),
    locationType: ['LANDSCAPE'],
  }));
}

/**
 * How many locations the map draws: the N of the counts footer's "N of M shown" (the filtered set).
 */
function visibleCount() {
  const match = /(\d+) of \d+ shown/.exec(screen.getByTestId('wf-map-counts-footer').textContent);
  return match ? Number(match[1]) : NaN;
}

/**
 * Renders the Map tab and — unless {@code openFilters: false} is passed — opens the filters
 * popover immediately (map-tab-v2-plan.md §3 P7 moved every control this file exercises off the
 * always-rendered drawer and into `FiltersPopover`, which mounts its rows only while open). Nearly
 * every test below wants the panel open to reach a row; the handful that test the CHIP's own
 * open/closed state pass {@code openFilters: false} and drive it explicitly.
 */
function renderMap({ openFilters = true, ...overrides } = {}) {
  const props = {
    locations: makeLocations(),
    date: TODAY,
    // A SUNRISE row needs to exist for `switchToSunrise` below to find — every test that calls it
    // renders with the default fixture, so this is here rather than repeated per call site.
    forecastDates: [TODAY],
    autoEventType: null,
    ...overrides,
  };
  const result = render(<MapView {...props} heat={props.heat ?? rosterHeat(props.locations)} />);
  if (openFilters) fireEvent.click(screen.getByTestId('wf-filters-chip'));
  return result;
}

/**
 * Switches to SUNRISE through the real window control — opens the pill and clicks the row whose
 * id names SUNRISE. Replaces the old mocked `ForecastTypeSelector`'s `type-sunrise` button
 * (map-tab-v2-plan.md §3 P6 removed that selector from the Map tab entirely).
 */
function switchToSunrise() {
  fireEvent.click(screen.getByTestId('wf-win-pill'));
  const row = screen.getAllByTestId('wf-win-row')
    .find((r) => r.getAttribute('data-ev-id')?.endsWith(':SUNRISE'));
  expect(row).toBeTruthy();
  fireEvent.click(row);
}

// ── Tests ─────────────────────────────────────────────────────────────────────

// ⚠️ Rewritten in full for map-tab-v2-plan.md §3 P7, which retired the Map tab's slide-down
// drawer (`advanced-filters-toggle`/`advanced-filters-panel`, `filter-summary`'s text) in favour
// of `FiltersPopover` — a click-to-open chip (`wf-filters-chip`) whose panel (`wf-filters-panel`)
// mounts its rows only while open, and whose chip shows a COUNT rather than a text summary
// (README §4: "chip `Filters (N)`"). (The Plan-tab overlay's own drawer went with the overlay,
// overlay convergence C5.) Old pins named in-line below, each replaced rather than deleted.
describe('MapView filters popover', () => {
  beforeEach(() => { localStorage.clear(); });
  afterEach(() => { localStorage.clear(); });

  const chip = () => screen.getByTestId('wf-filters-chip');
  const chipOpen = () => chip().getAttribute('aria-expanded') === 'true';

  // Replaces "advanced filters panel is collapsed on fresh load" + "Filters toggle button is
  // present".
  it('is present and collapsed on fresh load, with no active-filter count', () => {
    renderMap({ openFilters: false });
    expect(chip()).toBeInTheDocument();
    expect(chipOpen()).toBe(false);
    expect(screen.queryByTestId('wf-filters-panel')).not.toBeInTheDocument();
    // At the default (3★+, nothing else) the chip shows no count and no active styling — the
    // count deliberately excludes the always-a-value quality floor at ITS default, matching
    // `hasNonDefaultFilters`'s own "3★+ is never a no-op, but it is the DEFAULT" framing.
    expect(chip()).toHaveTextContent('Filters');
    expect(chip().className).not.toContain('active');
  });

  // Replaces "Filters summary shows the default threshold..." + "...reflects a non-default star
  // threshold": the chip now shows a NUMERIC COUNT, never text, and the count is what drives the
  // active-chip styling.
  it('shows an active count and styling once a non-default filter is chosen', () => {
    renderMap({ openFilters: false });
    fireEvent.click(chip());
    fireEvent.click(screen.getByTestId('star-filter-4'));
    expect(chip()).toHaveTextContent('Filters 1');
    expect(chip().className).toContain('active');
  });

  // Replaces "clicking the toggle opens the advanced panel" + "...collapses the panel again".
  it('opens the panel on chip click and closes it on a second click', () => {
    renderMap({ openFilters: false });
    expect(screen.queryByTestId('wf-filters-panel')).not.toBeInTheDocument();

    fireEvent.click(chip());
    expect(chipOpen()).toBe(true);
    expect(screen.getByTestId('wf-filters-panel')).toBeInTheDocument();

    fireEvent.click(chip());
    expect(chipOpen()).toBe(false);
    expect(screen.queryByTestId('wf-filters-panel')).not.toBeInTheDocument();
  });

  it('closes on an outside click and on Escape', () => {
    renderMap({ openFilters: false });
    fireEvent.click(chip());
    expect(screen.getByTestId('wf-filters-panel')).toBeInTheDocument();

    fireEvent.mouseDown(document.body);
    expect(screen.queryByTestId('wf-filters-panel')).not.toBeInTheDocument();

    fireEvent.click(chip());
    fireEvent.keyDown(screen.getByTestId('wf-filters-panel'), { key: 'Escape' });
    expect(screen.queryByTestId('wf-filters-panel')).not.toBeInTheDocument();
  });

  it('opening the window control closes an open filters panel, and vice versa — the two share one exclusivity switch', () => {
    renderMap({ openFilters: false });
    fireEvent.click(chip());
    expect(screen.getByTestId('wf-filters-panel')).toBeInTheDocument();

    fireEvent.click(screen.getByTestId('wf-win-pill'));
    expect(screen.queryByTestId('wf-filters-panel')).not.toBeInTheDocument();
    expect(screen.getByTestId('wf-win-menu')).toBeInTheDocument();

    fireEvent.click(chip());
    expect(screen.queryByTestId('wf-win-menu')).not.toBeInTheDocument();
    expect(screen.getByTestId('wf-filters-panel')).toBeInTheDocument();
  });
});

describe('MapView star filter — localStorage persistence', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  afterEach(() => {
    localStorage.clear();
  });

  /** Which of the three floors is pressed. */
  const pressed = () => [1, 3, 4]
    .filter((floor) => screen.getByTestId(`star-filter-${floor}`).getAttribute('aria-pressed') === 'true');

  describe('initialisation', () => {
    it('offers Any, Maybe and up and Worth it', () => {
      renderMap();
      const group = within(screen.getByRole('group', { name: 'Minimum rating' }));
      expect(group.getAllByRole('button').map((b) => b.textContent)).toEqual(['Any', 'Maybe and up', 'Worth it']);
    });

    it.each([
      ['nothing saved', null, 3],
      ['a saved 1', '1', 1],
      ['a saved 2, which is Any now', '2', 1],
      ['a saved 3', '3', 3],
      ['a saved 4', '4', 4],
      ['a saved 5, which is Worth it now', '5', 4],
      ['an unreadable value', 'banana', 3],
      ['an out-of-range value', '9', 3],
    ])('presses one floor for %s', (_name, stored, floor) => {
      if (stored !== null) localStorage.setItem('mapFilterMinStars', stored);
      renderMap();
      expect(pressed()).toEqual([floor]);
    });

    // These three `useState` initialisers (min stars, stand-down, advanced-open) run during the
    // very first render, before any error boundary around MapView has anything mounted to catch —
    // a storage-denied browser (Safari "Block all cookies", an enterprise site-data policy) throws
    // `SecurityError` on bare `localStorage` access, and unguarded that would crash the whole app,
    // not just the map. Falls back to the same default as an empty store; the app must not care why
    // the read failed.
    it('mounts on the default threshold rather than crashing when localStorage.getItem throws', () => {
      const getItemSpy = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
        throw new DOMException('The operation is insecure.', 'SecurityError');
      });
      expect(() => renderMap()).not.toThrow();
      expect(pressed()).toEqual([3]);
      getItemSpy.mockRestore();
    });

    // The write side: clicking a star still updates the ON-SCREEN state even though persisting it
    // fails, because the filter is still useful for the rest of this session.
    it('still updates the filter when localStorage.setItem throws', () => {
      const setItemSpy = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
        throw new DOMException('The operation is insecure.', 'SecurityError');
      });
      renderMap();
      expect(() => fireEvent.click(screen.getByTestId('star-filter-4'))).not.toThrow();
      expect(pressed()).toEqual([4]);
      setItemSpy.mockRestore();
    });
  });

  describe('choosing a floor', () => {
    it('presses the chosen floor alone and saves it', () => {
      renderMap();
      fireEvent.click(screen.getByTestId('star-filter-4'));
      expect(pressed()).toEqual([4]);
      expect(localStorage.getItem('mapFilterMinStars')).toBe('4');
    });

    it('replaces an existing floor when another is chosen', () => {
      renderMap();
      fireEvent.click(screen.getByTestId('star-filter-4'));
      fireEvent.click(screen.getByTestId('star-filter-1'));
      expect(pressed()).toEqual([1]);
      expect(localStorage.getItem('mapFilterMinStars')).toBe('1');
    });

    it('keeps the floor when it is chosen again (it never toggles off)', () => {
      renderMap();
      fireEvent.click(screen.getByTestId('star-filter-4'));
      fireEvent.click(screen.getByTestId('star-filter-4'));
      expect(pressed()).toEqual([4]);
      expect(localStorage.getItem('mapFilterMinStars')).toBe('4');
    });
  });

  describe('clear all filters button', () => {
    it('is not shown at the default threshold with no other filters active', () => {
      renderMap();
      // Default is 3★+ and nothing else → hasNonDefaultFilters is false → no Clear button.
      expect(screen.queryByTestId('clear-all-filters')).not.toBeInTheDocument();
    });

    it('appears when a non-default floor is active', () => {
      renderMap();
      fireEvent.click(screen.getByTestId('star-filter-4'));
      expect(screen.getByTestId('clear-all-filters')).toBeInTheDocument();
    });

    it('puts the default floor back on click', () => {
      renderMap();
      fireEvent.click(screen.getByTestId('star-filter-4'));
      fireEvent.click(screen.getByTestId('clear-all-filters'));
      expect(pressed()).toEqual([3]);
    });

    it('removes mapFilterMinStars from localStorage on click', () => {
      renderMap();
      // Select a non-default threshold so the Clear button appears, then clear it.
      fireEvent.click(screen.getByTestId('star-filter-4'));
      fireEvent.click(screen.getByTestId('clear-all-filters'));
      expect(localStorage.getItem('mapFilterMinStars')).toBeNull();
    });
  });

  describe('event type change clears star filter', () => {
    it('clears localStorage when the window control changes the event type', () => {
      localStorage.setItem('mapFilterMinStars', '4');
      renderMap();
      // The SUNRISE row is a different kind from the SUNSET the map opened on (`selectEvRow`).
      switchToSunrise();
      expect(localStorage.getItem('mapFilterMinStars')).toBeNull();
    });

    it('puts the page on the Maybe and up default too, not only the saved value', () => {
      // ⚠️ A storage check passes for a floor with no value as well, so this one reads the page. The
      // reset that ran when aurora became unavailable wrote a null floor, and no test read the floor
      // it left (`MapViewAuroraUnavailableFloor.test.jsx` covers that route now). What this pins — an
      // explicit kind change resets the floor and clears the saved one — is inherited behaviour that
      // map-landing-plan.md §4 #21(a) records rather than chooses; it is here to catch a floor with
      // no value, and moves with that decision.
      localStorage.setItem('mapFilterMinStars', '4');
      renderMap({ openFilters: false });
      expect(screen.getByRole('button', { name: 'Filters 1' })).toBeInTheDocument();

      switchToSunrise();
      // The chip's count is what catches a floor of the wrong type: the string '3' presses the right
      // buttons below, but it is not the default, so it still counts as a filter.
      const chip = screen.getByTestId('wf-filters-chip');
      expect(chip).toHaveAccessibleName('Filters');
      fireEvent.click(chip);

      const floor = within(screen.getByRole('group', { name: 'Minimum rating' }));
      // The switch landed on a sunrise, so the floors are still words.
      expect(floor.getByRole('button', { name: 'Maybe and up' })).toHaveAttribute('aria-pressed', 'true');
    });
  });
});

// ── Ruled-out places filter as Poor (stood-down-is-poor-plan.md §3 C2) ──────

const RULED_OUT = 'RuledOutLoc';

/** A place the weather ruled out: no rating, and a score row saying it stood down. */
function makeRuledOutLocation(name = RULED_OUT, over = {}) {
  return {
    name,
    lat: 55.5,
    lon: -1.7,
    forecastsByDate: new Map([
      [TODAY, {
        sunset: { rating: null, solarEventTime: `${TODAY}T18:00:00` },
        sunrise: { rating: null, solarEventTime: `${TODAY}T06:00:00` },
      }],
    ]),
    locationType: ['LANDSCAPE'],
    ...over,
  };
}

/** The served score rows for the named places, both solar events, stood down for `triageReason`. */
function stoodScores(names = [RULED_OUT], triageReason = 'HIGH_CLOUD') {
  return buildScoreIndex(names.flatMap((locationName) => ['SUNSET', 'SUNRISE'].map((targetType) => ({
    locationName, date: TODAY, targetType, rating: null, displayVerdict: 'STAND_DOWN', triageReason,
  }))));
}

const hiddenPoor = () => screen.queryByTestId('wf-map-counts-hidden-poor')?.textContent ?? null;

describe('MapView ruled-out places and the rating filter', () => {
  beforeEach(() => { mockRole = 'ADMIN'; localStorage.clear(); });
  afterEach(() => { localStorage.clear(); });

  const renderPools = (over = {}) => renderMap({
    locations: [...makeLocations([5, 4, 2]), makeRuledOutLocation()],
    scoreIndex: stoodScores(),
    ...over,
  });

  it('has no stand-down toggle, and clears the retired key', () => {
    localStorage.setItem('mapFilterShowStandDown', '1');
    renderPools();
    expect(screen.queryByTestId('star-filter-standdown')).toBeNull();
    expect(localStorage.getItem('mapFilterShowStandDown')).toBeNull();
  });

  it('shows the ruled-out place beside the rated Poor one under Any, and hides neither', () => {
    renderPools();
    fireEvent.click(screen.getByTestId('star-filter-1'));
    expect(visibleCount()).toBe(4);
    expect(hiddenPoor()).toBeNull();
  });

  it('hides both under Maybe and up, and says how many Poor places it hid', () => {
    renderPools();
    fireEvent.click(screen.getByTestId('star-filter-3'));
    expect(visibleCount()).toBe(2);
    expect(hiddenPoor()).toBe(' · 2 Poor hidden by filter');
  });

  it('counts them under Worth it too', () => {
    renderPools();
    fireEvent.click(screen.getByTestId('star-filter-4'));
    expect(visibleCount()).toBe(2);
    expect(hiddenPoor()).toBe(' · 2 Poor hidden by filter');
  });

  it('explains a window where every place is ruled out: 0 shown, with the count', () => {
    renderMap({
      locations: [makeRuledOutLocation('A'), makeRuledOutLocation('B')],
      scoreIndex: stoodScores(['A', 'B']),
    });
    expect(visibleCount()).toBe(0);
    expect(hiddenPoor()).toBe(' · 2 Poor hidden by filter');
  });

  it('never counts a ruled-out place as rated', () => {
    renderPools();
    fireEvent.click(screen.getByTestId('star-filter-1'));
    expect(screen.getByTestId('wf-map-counts-rated')).toHaveTextContent('3 rated');
  });

  it('a tide-only stand-down is not ruled out: hidden as unrated, and not counted Poor', () => {
    renderPools({ scoreIndex: stoodScores([RULED_OUT], 'TIDE_MISALIGNED') });
    fireEvent.click(screen.getByTestId('star-filter-1'));
    expect(visibleCount()).toBe(3);
    expect(hiddenPoor()).toBeNull();
  });

  it('a rating beats a stand-down row: the place is filtered on its stars', () => {
    renderPools({
      locations: [...makeLocations([4]), makeRuledOutLocation(RULED_OUT, {
        forecastsByDate: makeForecastsByDate(4),
      })],
    });
    expect(visibleCount()).toBe(2);
  });

  it('does not call a pure wildlife place ruled out', () => {
    renderPools({
      locations: [...makeLocations([4]), makeRuledOutLocation(RULED_OUT, { locationType: ['WILDLIFE'] })],
    });
    expect(visibleCount()).toBe(2);
    expect(hiddenPoor()).toBeNull();
  });

  it('keeps the floor count unchanged by a ruled-out place, and Clear all returns to Maybe and up', () => {
    renderPools();
    fireEvent.click(screen.getByTestId('star-filter-4'));
    fireEvent.click(screen.getByTestId('clear-all-filters'));
    expect(screen.getByTestId('star-filter-3').className).toMatch(/\bon\b/);
  });

  it('gives a ruled-out place no unknown toggle: it is not unknown', () => {
    renderPools();
    expect(screen.getByTestId('star-filter-unrated')).toBeDisabled();
  });
});

function getDot(pill) {
  return pill.querySelector('span[aria-hidden="true"]');
}

describe('MapView rating floor marks — shape, one fixed colour per word', () => {
  beforeEach(() => {
    mockRole = 'ADMIN';
    localStorage.clear();
  });

  it.each([[3, 'maybe'], [4, 'worth-it']])('floor %s wears the %s mark, its colour left to the stylesheet', (floor, mark) => {
    renderMap();
    const drawn = screen.getByTestId(`star-filter-${floor}`).querySelector('.wf-rmark');
    expect(drawn).toHaveAttribute('data-mark', mark);
    expect(drawn).toHaveAttribute('aria-hidden', 'true');
    expect(drawn.getAttribute('style')).toBeNull();
  });

  it('gives Any no mark', () => {
    renderMap();
    expect(screen.getByTestId('star-filter-1').querySelector('.wf-rmark')).toBeNull();
  });

  it('admin ? unknown pill dot is transparent with dashed outline', () => {
    renderMap({
      locations: [
        ...makeLocations([4]),
        { name: 'Unknown', lat: 55.9, lon: -1.7,
          forecastsByDate: new Map([[TODAY, { sunset: { rating: null }, sunrise: { rating: null } }]]),
          locationType: ['LANDSCAPE'] },
      ],
    });
    const dot = getDot(screen.getByTestId('star-filter-unrated'));
    expect(dot.style.backgroundColor).toBe('transparent');
    // React serialises border shorthand into one inline style; assert it contains dashed
    const style = dot.getAttribute('style') ?? '';
    expect(style).toMatch(/1px dashed/);
  });

});

describe('MapView admin-gated ? unknown pill', () => {
  beforeEach(() => {
    localStorage.clear();
  });
  afterEach(() => {
    mockRole = 'ADMIN';
    localStorage.clear();
  });

  it('admin sees the ? unknown pill', () => {
    mockRole = 'ADMIN';
    renderMap();
    expect(screen.getByTestId('star-filter-unrated')).toBeInTheDocument();
  });

  it('PRO user does not see the ? unknown pill', () => {
    mockRole = 'PRO_USER';
    renderMap();
    expect(screen.queryByTestId('star-filter-unrated')).not.toBeInTheDocument();
  });

  it('LITE user does not see the ? unknown pill', () => {
    mockRole = 'LITE_USER';
    renderMap();
    expect(screen.queryByTestId('star-filter-unrated')).not.toBeInTheDocument();
  });
});

// ── Filter behaviour: count the footer's N to verify hide/show semantics ──
// `renderMap` offers a heat roster over the rendered locations, so the counts footer is mounted and
// its N ("N of M shown") counts the visible locations.

function makeUnratedLocation(name = 'Unknown') {
  return {
    name, lat: 56.0, lon: -1.7,
    forecastsByDate: new Map([[TODAY, {
      sunset: { rating: null, solarEventTime: `${TODAY}T18:00:00` },
      sunrise: { rating: null, solarEventTime: `${TODAY}T06:00:00` },
    }]]),
    locationType: ['LANDSCAPE'],
  };
}

describe('MapView filter behaviour — unrated', () => {
  beforeEach(() => { mockRole = 'ADMIN'; localStorage.clear(); });
  afterEach(() => { localStorage.clear(); });

  it('truly unrated locations (no triage) are hidden by default and revealed by the admin unknown toggle', () => {
    renderMap({ locations: [...makeLocations([4]), makeUnratedLocation()] });
    // With the always-on default 3★+ threshold, truly-unrated non-wildlife locations
    // are hidden by default → only the 4★ is visible.
    expect(visibleCount()).toBe(1);
    // The admin "unknown" toggle reveals them.
    fireEvent.click(screen.getByTestId('star-filter-unrated'));
    expect(visibleCount()).toBe(2);
  });

  it('setting a star threshold hides truly unrated locations', () => {
    renderMap({ locations: [...makeLocations([4]), makeUnratedLocation()] });
    fireEvent.click(screen.getByTestId('star-filter-3'));
    // Only the 4★ survives
    expect(visibleCount()).toBe(1);
  });

  it('admin ? pill restores unrated locations when a star threshold is active', () => {
    renderMap({ locations: [...makeLocations([4]), makeUnratedLocation()] });
    fireEvent.click(screen.getByTestId('star-filter-3'));
    expect(visibleCount()).toBe(1);
    fireEvent.click(screen.getByTestId('star-filter-unrated'));
    expect(visibleCount()).toBe(2);
  });
});
