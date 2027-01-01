/**
 * The map's Subject row and filter by served season (place-highlights-plan.md section 4): a code and an icon the client
 * has never seen draws a chip and filters. Places and seasons are invented.
 */
import { fakeMap } from './mapViewLeafletMocks.jsx';
import { useState } from 'react';
import { rosterHeat } from './rosterHeat.js';
import {
  describe, it, expect, vi, beforeEach, afterEach,
} from 'vitest';
import {
  act, fireEvent, render, screen,
} from '@testing-library/react';
import MapView from '../components/MapView.jsx';
import { SeasonsProvider } from '../context/SeasonsContext.jsx';
import { fetchSeasons } from '../api/seasons.js';
import {
  auroraBlock, darkSkyBlock, night, readyNights, switchSequence,
} from './nightFixtures.js';

// A container with a parent is what lets the place card mount.
fakeMap.extras = {
  getContainer: () => ({ clientHeight: 500, clientWidth: 800, parentElement: document.body }),
  invalidateSize: () => {},
};

const auth = vi.hoisted(() => ({ role: 'PRO_USER' }));
vi.mock('../context/AuthContext.jsx', () => ({ useAuth: () => ({ role: auth.role }) }));
vi.mock('../hooks/useIsMobile.js', () => ({ useIsMobile: () => false }));
vi.mock('../hooks/useAuroraStatus.js', () => ({ useAuroraStatus: () => ({ status: null }) }));
vi.mock('../api/auroraApi.js', () => ({
  getAuroraNights: vi.fn().mockResolvedValue({ nights: [], currentNightEndsAt: null }),
  getAuroraLocations: vi.fn().mockResolvedValue([]),
  getAuroraForecastResults: vi.fn().mockResolvedValue([]),
  getAuroraForecastAvailableDates: vi.fn().mockResolvedValue([]),
}));
vi.mock('../api/seasons.js', () => ({ fetchSeasons: vi.fn() }));
vi.mock('../api/astroApi.js', () => ({
  getAstroConditions: vi.fn(async () => ['Moor', 'Wood', 'Farm'].map((n) => ({ locationName: `Example ${n}`, stars: 4 }))),
}));
vi.mock('../components/BottomSheet.jsx', () => ({ default: ({ children }) => <div>{children}</div> }));
vi.mock('../components/InfoTip.jsx', () => ({ default: () => null }));
vi.mock('../components/map/MapLabels.jsx', () => ({ default: () => <div data-testid="map-labels-stub" /> }));

const TODAY = '2026-01-15';
const TOMORROW = '2026-01-16';
const forecasts = () => new Map([TODAY, TOMORROW].map((date) => [date, {
  sunset: { rating: 4, solarEventTime: `${date}T18:00:00`, fierySkyPotential: 70, goldenHourPotential: 60 },
}]));
const place = (id, name, lat, types, seasons) => ({
  id, name, lat, lon: -1.7, forecastsByDate: forecasts(), locationType: types, seasons, bortleClass: 2,
});
const LOCATIONS = [
  place(1, 'Example Moor', 55.0, ['LANDSCAPE'], [{ code: 'MOSSFORTNIGHT', note: null }, { code: 'BELLDAYS', note: null }]),
  place(2, 'Example Wood', 55.1, ['WOODLAND'], []),
  place(3, 'Example Farm', 55.2, ['SEASCAPE'], [{ code: 'MOSSFORTNIGHT', note: null }]),
];
const NIGHTS = readyNights([TODAY, TOMORROW].map((date) => night(date, { darkSky: darkSkyBlock() })));
const INTERESTS = { nightSkyEvents: true, darkSkyNights: true };
const HEAT = rosterHeat(LOCATIONS);
const SEASON = {
  code: 'MOSSFORTNIGHT', label: 'Moss fortnight', icon: 'toadstool', when: 'January', reported: null,
  windows: [{ start: '2026-01-10', end: '2026-01-20' }],
};

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(`${TODAY}T12:00:00Z`));
  localStorage.clear();
  auth.role = 'PRO_USER';
  fetchSeasons.mockResolvedValue([SEASON]);
});
afterEach(() => {
  vi.useRealTimers();
  localStorage.clear();
});

async function renderMap(date = TODAY) {
  await act(async () => {
    render(
      <SeasonsProvider>
        <MapView locations={LOCATIONS} date={date} forecastDates={[date]} autoEventType={null} heat={HEAT} />
      </SeasonsProvider>,
    );
  });
  fireEvent.click(screen.getByTestId('wf-filters-chip'));
}
const shown = () => Number(/(\d+) of \d+ shown/.exec(screen.getByTestId('wf-map-counts-footer').textContent)[1]);
const chip = () => screen.queryByTestId('season-filter-MOSSFORTNIGHT');

describe('MapView season filter', () => {
  it('offers a chip for a season it has never heard of, and filters to the places that have it', async () => {
    await renderMap();
    expect(chip()).toHaveAccessibleName('Moss fortnight');
    expect(shown()).toBe(3);

    fireEvent.click(chip());

    expect(chip()).toHaveAttribute('aria-pressed', 'true');
    expect(shown()).toBe(2);
    fireEvent.click(chip());
    expect(shown()).toBe(3);
  });

  it('adds to a type chip rather than narrowing it', async () => {
    await renderMap();
    fireEvent.click(chip());
    fireEvent.click(screen.getByTestId('location-type-filter-WOODLAND'));

    expect(shown()).toBe(3);
  });

  it('is cleared by Clear all', async () => {
    await renderMap();
    fireEvent.click(chip());
    fireEvent.click(screen.getByTestId('clear-all-filters'));

    expect(chip()).toHaveAttribute('aria-pressed', 'false');
    expect(shown()).toBe(3);
  });

  it('draws no chip when the season is not on at the date on screen', async () => {
    await renderMap('2026-02-15');

    expect(chip()).toBeNull();
  });

  it('is locked for a Lite reader', async () => {
    auth.role = 'LITE_USER';
    await renderMap();

    expect(chip()).toBeDisabled();
    expect(chip()).toHaveAttribute('title', 'The Moss fortnight filter is part of Pro');
    expect(shown()).toBe(3);
  });

  it('keeps every place when a Pro season choice is still held after the role drops to Lite', async () => {
    const map = (locations) => (
      <SeasonsProvider>
        <MapView locations={locations} date={TODAY} forecastDates={[TODAY]} autoEventType={null} heat={HEAT} />
      </SeasonsProvider>
    );
    let view;
    await act(async () => { view = render(map(LOCATIONS)); });
    fireEvent.click(screen.getByTestId('wf-filters-chip'));
    fireEvent.click(chip());
    expect(shown()).toBe(2);

    // A Lite reader's rows carry no seasons.
    auth.role = 'LITE_USER';
    await act(async () => { view.rerender(map(LOCATIONS.map((row) => ({ ...row, seasons: [] })))); });

    expect(chip()).toBeDisabled();
    expect(shown()).toBe(3);
  });
});

/** The map under a parent that holds the date, as the app does. */
function Held(props) {
  const [date, setDate] = useState(TODAY);
  return (
    <SeasonsProvider>
      <MapView
        locations={LOCATIONS} date={date} forecastDates={[TODAY, TOMORROW]} autoEventType="SUNSET" heat={HEAT}
        nights={NIGHTS} interests={INTERESTS} onSelectDate={(next) => setDate(next ?? TODAY)} {...props}
      />
    </SeasonsProvider>
  );
}

async function nightMap(props) {
  await act(async () => { render(<Held {...props} />); });
}
const filtersChip = () => screen.getByTestId('wf-filters-chip');
const openFilters = () => {
  if (filtersChip().getAttribute('aria-expanded') !== 'true') fireEvent.click(filtersChip());
};

/** Picks tomorrow night in the window menu. */
async function toTomorrowNight() {
  await act(async () => { fireEvent.click(screen.getByTestId('wf-win-pill')); });
  const row = screen.queryAllByRole('option').concat(screen.queryAllByRole('menuitemradio'))
    .find((item) => item.textContent.startsWith('Fri 16'));
  await act(async () => { fireEvent.click(row); });
}

/** Makes a choice in Sun, goes to Night and comes back, reading the map at each step. */
async function there(choose) {
  await nightMap();
  openFilters();
  choose.forEach((id) => fireEvent.click(screen.getByTestId(id)));
  const read = () => {
    openFilters();
    return {
      badge: filtersChip().textContent,
      shown: shown(),
      chips: choose.map((id) => screen.queryByTestId(id)?.classList.contains('on') ?? null),
      clear: screen.queryByTestId('clear-all-filters') != null,
    };
  };
  const sun = read();
  await switchSequence('night');
  const dark = read();
  await switchSequence('sun');
  return { sun, dark, back: read() };
}

describe('MapView season filter in Sun and Night', () => {
  it.each([
    ['a season it has never heard of', 'season-filter-MOSSFORTNIGHT', 2],
    ['a type', 'location-type-filter-LANDSCAPE', 1],
  ])('ignores %s on a night and brings it back in Sun', async (_, id, sunShown) => {
    const { sun, dark, back } = await there([id]);

    expect(sun).toMatchObject({ shown: sunShown, chips: [true], clear: true });
    // Night draws no Subject row, so nothing is narrowed, counted or offered to be cleared.
    expect(dark).toEqual({ badge: 'Filters', shown: 3, chips: [null], clear: false });
    expect(back).toEqual(sun);
  });

  it('ignores them on the aurora layer too', async () => {
    const nights = readyNights([night(TODAY, { aurora: auroraBlock(), darkSky: darkSkyBlock() })]);
    await nightMap({ nights });
    openFilters();
    fireEvent.click(chip());
    await switchSequence('night');
    expect(screen.getByTestId('wf-win-pill').textContent).toMatch(/Tonight/);
    openFilters();

    expect(chip()).toBeNull();
    expect(filtersChip().textContent).toBe('Filters');
    expect(screen.queryByTestId('clear-all-filters')).toBeNull();
  });

  it('opens the List on every place, whatever subject is chosen in Sun', async () => {
    const onOpenList = vi.fn(() => true);
    await nightMap({ onOpenList });
    openFilters();
    fireEvent.click(chip());
    await switchSequence('night');
    await act(async () => { fireEvent.click(screen.getByTestId('map-list-button')); });

    expect(onOpenList.mock.calls.at(-1)[0].spotKeys.size).toBe(3);
  });

  it("gives the card's Highlights the date on screen, sun or night", async () => {
    fetchSeasons.mockResolvedValue([
      { ...SEASON, windows: [{ start: TODAY, end: TODAY }] },
      { ...SEASON, code: 'BELLDAYS', label: 'Bell days', windows: [{ start: TOMORROW, end: TOMORROW }] },
    ]);
    await nightMap({
      planHandoff: {
        source: 'map', eventType: 'SUNSET', date: TODAY, locationName: 'Example Moor', nonce: 1,
      },
    });
    await screen.findByTestId('map-callout-highlights');
    const highlights = () => screen.getByTestId('map-callout-highlights').textContent;
    expect(highlights()).toContain('Moss fortnight');
    await switchSequence('night');
    expect(highlights()).toContain('Moss fortnight');
    await toTomorrowNight();

    expect(highlights()).toContain('Bell days');
    expect(highlights()).not.toContain('Moss fortnight');
    await switchSequence('sun');
    expect(highlights()).toContain('Bell days');
  });
});
