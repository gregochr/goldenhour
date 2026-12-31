import React from 'react';
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { render, screen, fireEvent, act, cleanup, waitFor } from '@testing-library/react';
import WindowFirstShell from '../components/WindowFirstShell.jsx';
import * as briefingContext from '../context/WindowFirstBriefingContext.jsx';
import { getAlmanac } from '../api/almanacApi.js';
import { withFavourites } from './favouritesKit.jsx';

let mockDesktop = false;
vi.mock('../hooks/useIsDesktop.js', () => ({ useIsDesktop: () => mockDesktop }));

/**
 * The shell's join between the days-ahead lanes and Further ahead (one-screen-plan.md O2,
 * further-ahead-keep-dates-plan.md). A lane that carries an almanac entry's jump draws that entry on the screen, and
 * Further ahead lists it all the same; the lane's tap goes to its window; a lane with nowhere to go is text. And the
 * "Further ahead ↓" jump stores the {@code comingUpFocus} request {@code openFurtherAhead} makes, which
 * {@code FurtherAhead} answers.
 *
 * <p>Scoped like {@code WindowFirstShellPlanWindowDoor.test.jsx}: what only the SHELL can be wrong about is that the
 * lanes and the section read one feed, and that the request reaches the section and is cleared exactly once.
 */

vi.mock('../api/almanacApi.js', () => ({
  getAlmanac: vi.fn(),
  ALMANAC_DAYS: 90,
}));

vi.mock('../utils/heatField.js', async (importOriginal) => {
  const actual = await importOriginal();
  return {
    ...actual,
    load: vi.fn(() => Promise.resolve({ type: 'FeatureCollection', features: [] })),
    land: vi.fn(() => ({ type: 'FeatureCollection', features: [] })),
    drawGeo: vi.fn(() => ([lng, lat]) => [lng * 10, lat * 10]),
  };
});

const TODAY = '2026-08-08';
const TOMORROW = '2026-08-09';
const KEY_A = `${TODAY}:SUNSET`;
const KEY_B = `${TOMORROW}:SUNRISE`;

const DUST_BADGE = { type: 'DUST', label: 'Saharan dust', rarityRank: 3 };
const INVERSION_BADGE = { type: 'INVERSION', label: 'Inversion', rarityRank: 5 };
const AURORA_BADGE = { type: 'AURORA', label: 'Aurora possible', rarityRank: 1 };

const HOT_TOPICS = [
  // Has an almanac counterpart: a pill for it jumps to the Coming up entry below.
  {
    type: 'SPRING_TIDE', label: 'Spring tide', date: TODAY, eventType: null, regions: [],
    tideRun: { dayNumber: 1, dayCount: 3, peak: false },
  },
  // Its lane carries its entry's jump.
  {
    type: 'SUPERMOON', label: 'Supermoon', date: TODAY, eventType: null, regions: [],
  },
  // No almanac counterpart (dust) and no window to anchor to: a pill for it has nowhere to go but Coming up itself.
  {
    type: 'DUST', label: 'Saharan dust', date: TODAY, eventType: null, regions: [],
  },
];

const SPOTS = [{
  key: 'Keswick', name: 'Keswick', locationName: 'Keswick', regionName: 'Lake District',
  rating: 4, driveMinutes: 30,
}];

const card = (key, date, allBadges) => ({
  key,
  date,
  targetType: key.endsWith('SUNSET') ? 'SUNSET' : 'SUNRISE',
  lead: key === KEY_A,
  kicker: null,
  when: key === KEY_A ? 'Tonight Sunset' : 'Tomorrow sunrise',
  time: '20:41',
  verdict: 'WORTH_IT',
  verdictLabel: 'Worth it',
  bestRating: 5,
  confidence: 'high',
  badges: allBadges,
  allBadges,
  rows: [],
  pick: null,
  spots: SPOTS,
  allSpots: SPOTS,
  reachMeasured: true,
  reachTotal: SPOTS.length,
});

const CARDS = [
  card(KEY_A, TODAY, [AURORA_BADGE, DUST_BADGE, INVERSION_BADGE]),
  card(KEY_B, TOMORROW, [AURORA_BADGE]),
];

const DAYS = [
  { date: TODAY, eventSummaries: [{ targetType: 'SUNSET', regions: [] }] },
  { date: TOMORROW, eventSummaries: [{ targetType: 'SUNRISE', regions: [] }] },
];

const ctx = (overrides = {}) => ({
  briefing: { generatedAt: `${TODAY}T12:00:00`, hotTopics: HOT_TOPICS, days: DAYS },
  loading: false,
  heatStripCards: [
    { key: KEY_A, date: TODAY, targetType: 'SUNSET', dow: 'Sat', sunrise: false, label: 'Tonight Sunset', time: '20:41' },
    { key: KEY_B, date: TOMORROW, targetType: 'SUNRISE', dow: 'Sun', sunrise: true, label: 'Tomorrow sunrise', time: '05:20' },
  ],
  heatSpots: [{
    id: 1, name: 'Keswick', lat: 6, lng: 4, regionName: 'Lake District', rid: 'Lake District', scores: [5, 4],
  }],
  heatPointSets: new Map(),
  regionSeries: new Map(),
  windowCards: CARDS,
  paneItems: CARDS.map((c) => ({ kind: 'card', key: c.key, card: c })),
  upcomingEvents: [],
  travelDayDates: new Set(),
  evaluationScores: new Map(),
  scoreIndex: new Map(),
  reachById: new Map(),
  todayStr: TODAY,
  tomorrowStr: TOMORROW,
  homePlace: 'Newcastle',
  isPro: true,
  isLiteUser: false,
  origin: null,
  reachLens: {
    tier: { id: '45', label: '45 min', limitMinutes: 45 },
    tierId: '45',
    defaultTier: { id: 'any', limitMinutes: null, label: 'Any' },
    defaultTierId: 'any',
    overridden: true,
    locked: false,
    selectTier: vi.fn(),
    resetToDefault: vi.fn(),
  },
  ratingLens: {
    floor: { id: 'any', min: null, label: 'Any' }, floorId: 'any', minRating: null, selectFloor: vi.fn(),
  },
  ...overrides,
});

const entry = (over = {}) => ({
  id: 'meteor:2026-08-12:2026-08-12',
  type: 'meteor',
  startDate: '2026-08-12',
  endDate: '2026-08-12',
  kind: 'ALMANAC',
  family: 'night-sky',
  title: 'Perseids',
  superlative: null,
  metric: null,
  prose: null,
  facts: [],
  threshold: null,
  action: { label: 'Show dark-sky spots for 12 Aug →', kind: 'dark-sky-spots', date: '2026-08-12' },
  coincidence: [],
  dayRanges: [],
  ...over,
});
const TIDE_ENTRY = entry({
  id: 'spring-tide:2026-08-08:2026-08-11',
  type: 'spring-tide',
  family: 'coastal',
  title: 'Spring tide run',
  startDate: TODAY,
  endDate: '2026-08-11',
  action: { label: 'Show coastal spots for 8 Aug →', kind: 'coastal-spots', date: TODAY },
});
const MOON_ENTRY = entry({
  id: 'supermoon:2026-08-08:2026-08-09',
  type: 'supermoon',
  family: 'sun-moon',
  title: 'Supermoon',
  startDate: TODAY,
  endDate: '2026-08-09',
  action: { label: 'Show coastal spots for 8 Aug →', kind: 'coastal-spots', date: TODAY },
});
const FEED = {
  builtFor: TODAY,
  bands: null,
  counts: { fixed: 2, forecast: 0, byFamily: { 'night-sky': 1, coastal: 1 } },
  conditions: [],
  entries: [entry(), TIDE_ENTRY, MOON_ENTRY],
};

let originalGetContext;

async function renderShell(ctxOverrides = {}, { favourites } = {}) {
  originalGetContext = HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.getContext = () => ({});
  vi.spyOn(briefingContext, 'useWindowFirstBriefing').mockReturnValue(ctx(ctxOverrides));
  const onOpenMapTab = vi.fn();
  const shell = (
    <WindowFirstShell
      onOpenSettings={vi.fn()}
      onSignOut={vi.fn()}
      onShowOnMap={vi.fn()}
      onOpenMapTab={onOpenMapTab}
      locations={[]}
    />
  );
  await act(async () => { render(favourites ? withFavourites(shell, favourites) : shell); });
  return { onOpenMapTab };
}

beforeEach(() => {
  mockDesktop = false;
  sessionStorage.clear();
  localStorage.clear();
  getAlmanac.mockReset();
  getAlmanac.mockResolvedValue(FEED);
  Element.prototype.scrollIntoView = vi.fn();
  window.scrollTo = vi.fn();
});

afterEach(() => {
  if (originalGetContext) HTMLCanvasElement.prototype.getContext = originalGetContext;
  delete Element.prototype.scrollIntoView;
  cleanup();
  vi.restoreAllMocks();
});


const pillFor = async (type) => (await screen.findAllByTestId('wf-glance-lane'))
  .find((b) => b.getAttribute('data-topic') === type);

/** The entries Further ahead lists, by id. */
const listedIds = () => Array.from(document.querySelectorAll('[data-testid="further-ahead"] [data-entry-id]'))
  .map((node) => node.getAttribute('data-entry-id'));

describe('WindowFirstShell — Further ahead lists every date, whether or not This week draws it as a lane', () => {
  const METEOR_ENTRY = entry({
    id: 'meteor:2026-08-08:2026-08-08', title: 'Perseids', startDate: TODAY, endDate: TODAY,
  });
  const ECLIPSE_ENTRY = entry({
    id: 'lunar-eclipse:2026-08-09', type: 'lunar-eclipse', family: 'eclipse', title: 'Lunar eclipse',
    startDate: TOMORROW, endDate: TOMORROW, action: null,
  });
  const LANE_TOPICS = [
    { type: 'METEOR', label: 'Perseids', date: TODAY, eventType: null, regions: [] },
    { type: 'SUPERMOON', label: 'Supermoon', date: TODAY, eventType: null, regions: [] },
    { type: 'LUNAR_ECLIPSE', label: 'Lunar eclipse', date: TOMORROW, eventType: null, regions: [] },
  ];
  const CARRIED = [METEOR_ENTRY.id, MOON_ENTRY.id, ECLIPSE_ENTRY.id];
  const LANE_TYPES = ['METEOR', 'SUPERMOON', 'LUNAR_ECLIPSE'];
  const overrides = () => ({ briefing: { generatedAt: `${TODAY}T12:00:00`, hotTopics: LANE_TOPICS, days: DAYS } });

  beforeEach(() => {
    getAlmanac.mockResolvedValue({
      ...FEED,
      counts: { fixed: 3, forecast: 0, byFamily: { 'night-sky': 1, 'sun-moon': 1, eclipse: 1 } },
      entries: [METEOR_ENTRY, MOON_ENTRY, ECLIPSE_ENTRY],
    });
  });

  /** Waits for the three lanes to be drawn, so a list read after it is read with the lanes on screen. */
  const lanesDrawn = async () => {
    for (const type of LANE_TYPES) {
      await waitFor(async () => expect(await pillFor(type)).toBeDefined());
    }
  };

  it('keeps a meteor shower, a supermoon and an eclipse listed although each is drawn as a lane', async () => {
    await renderShell(overrides());
    await lanesDrawn();
    expect(listedIds()).toEqual(CARRIED);
  });

  it('draws the Night sky and Sun and moon chips although lanes carry their only dates', async () => {
    await renderShell(overrides());
    await lanesDrawn();
    const chips = screen.getAllByTestId('coming-up-chip').map((c) => c.getAttribute('data-chip'));
    expect(chips).toEqual(['all', 'night-sky', 'sun-moon']);
  });

  it('phone: watched dates with a lane stay listed, marked and open, and the lanes keep the mark', async () => {
    await renderShell(overrides(), {
      favourites: { dates: ['meteor:2026-08-08', 'supermoon:2026-08-08', 'lunar-eclipse:2026-08-09'] },
    });
    await lanesDrawn();
    expect(listedIds()).toEqual(CARRIED);
    for (const id of CARRIED) {
      const row = document.querySelector(`[data-testid="further-ahead"] [data-entry-id="${id}"]`);
      expect(row).toHaveAttribute('data-watched', 'true');
      expect(row).toHaveAttribute('data-open', 'true');
    }
    for (const type of LANE_TYPES) expect(await pillFor(type)).toHaveAttribute('data-watched', 'true');
  });

  it('desktop: a watched date that has a lane is the detail shown by default, not the first row', async () => {
    mockDesktop = true;
    await renderShell(overrides(), { favourites: { dates: ['lunar-eclipse:2026-08-09'] } });
    await lanesDrawn();
    expect(listedIds()[0]).toBe(METEOR_ENTRY.id);
    expect(screen.getByTestId('further-ahead-detail-title')).toHaveTextContent('Lunar eclipse');
  });

  it('keeps a tide run listed with its lane, and every other entry with it', async () => {
    getAlmanac.mockResolvedValue(FEED);
    await renderShell();
    expect(await pillFor('SPRING_TIDE')).toHaveAccessibleName(/opens that window on the map$/);
    expect(listedIds()).toEqual(['meteor:2026-08-12:2026-08-12', TIDE_ENTRY.id, MOON_ENTRY.id]);
  });
});

describe('WindowFirstShell — one badge, counted from what Further ahead lists', () => {
  it('shows the same number on the jump and the heading, counting a new entry a lane also draws', async () => {
    const fresh = { bits: 8.2, interim: false, enteredWindow: '2026-08-08' };
    getAlmanac.mockResolvedValue({
      ...FEED,
      bands: { list: 5, announce: 7.5, interrupt: 10 },
      entries: [entry(fresh), { ...TIDE_ENTRY, ...fresh }, { ...MOON_ENTRY, ...fresh }],
    });
    vi.spyOn(briefingContext, 'useWindowFirstBriefing').mockReturnValue(ctx({ comingUpLastSeenDate: '2026-08-01' }));
    await act(async () => {
      render(<WindowFirstShell onOpenSettings={vi.fn()} onSignOut={vi.fn()} onShowOnMap={vi.fn()} onOpenMapTab={vi.fn()} locations={[]} />);
    });
    // The supermoon has a lane and is counted all the same, with the meteor shower and the tide run.
    await waitFor(() => expect(listedIds()).toHaveLength(3));
    expect(await pillFor('SUPERMOON')).toBeDefined();
    expect(screen.getByTestId('further-ahead-jump-badge')).toHaveTextContent('3');
    expect(screen.getByTestId('further-ahead-heading-badge')).toHaveTextContent('3');
    expect(screen.getByRole('button', { name: 'Further ahead, 3 new dates' })).toBeInTheDocument();
  });
});

describe('WindowFirstShell — a days-ahead lane goes to its window, never to Coming up', () => {
  it('a lane with an almanac entry opens its window on the map, with the topic emphasised', async () => {
    const { onOpenMapTab } = await renderShell();
    await waitFor(async () => expect(await pillFor('SPRING_TIDE')).toHaveAccessibleName(/opens that window on the map$/));

    await act(async () => { fireEvent.click(await pillFor('SPRING_TIDE')); });

    expect(onOpenMapTab).toHaveBeenCalledTimes(1);
    // A window door: it names no place, so it asks for no camera frame.
    expect(onOpenMapTab).toHaveBeenCalledWith(expect.objectContaining({ kind: 'event' }));
    expect(onOpenMapTab.mock.calls[0][0]).not.toHaveProperty('frame');
    // Nothing scrolled to an entry, nothing moved to a tab.
    expect(Element.prototype.scrollIntoView).not.toHaveBeenCalled();
    expect(screen.getByTestId('this-week-heading')).toBeInTheDocument();
  });

  it('names no Coming up destination on any lane', async () => {
    await renderShell();
    await waitFor(() => expect(getAlmanac).toHaveBeenCalled());
    await waitFor(async () => expect(await pillFor('SPRING_TIDE')).toBeTruthy());
    for (const lane of await screen.findAllByTestId('wf-glance-lane')) {
      expect(lane.textContent).not.toMatch(/Coming up/);
    }
  });

  it('a lane with no route (dust, no window to anchor to) is text, not a button that opens nothing', async () => {
    await renderShell();
    const dust = await pillFor('DUST');
    expect(dust.tagName).toBe('DIV');
    await act(async () => { fireEvent.click(dust); });
    expect(screen.getByTestId('this-week-heading')).toBeInTheDocument();
    expect(Element.prototype.scrollIntoView).not.toHaveBeenCalled();
  });
});

describe('WindowFirstShell — a Further ahead row\'s "plan" door goes up to This week', () => {
  it('scrolls This week\'s heading into view and focuses it, staying on the Plan pane', async () => {
    getAlmanac.mockResolvedValue({
      ...FEED,
      entries: [entry({
        id: 'meteor:2026-12-01', startDate: '2026-12-01', endDate: '2027-02-28',
        action: { label: 'See the plan for 1 Dec →', kind: 'plan', date: '2026-12-01' },
      })],
    });
    await renderShell();
    await waitFor(() => expect(screen.getByTestId('coming-up-row')).toBeInTheDocument());
    // The row starts closed; the door is in the panel it opens.
    fireEvent.click(screen.getByTestId('coming-up-row'));

    await act(async () => { fireEvent.click(screen.getByTestId('coming-up-action')); });

    expect(Element.prototype.scrollIntoView).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('this-week-heading')).toHaveFocus();
    expect(screen.getByTestId('this-week-heading')).toBeInTheDocument();
  });
});

describe('WindowFirstShell — the "Further ahead ↓" jump', () => {
  it('scrolls Further ahead\'s heading to the top and focuses it, once the request is answered', async () => {
    await renderShell();
    await waitFor(() => expect(getAlmanac).toHaveBeenCalled());

    await act(async () => { fireEvent.click(screen.getByTestId('further-ahead-jump')); });
    await act(async () => { await Promise.resolve(); });

    // The request names no entry, so the section answers "not found" and the shell falls back to its heading.
    expect(Element.prototype.scrollIntoView).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('further-ahead-heading')).toHaveFocus();
    expect(screen.getByTestId('this-week-heading')).toBeInTheDocument();
  });

  it('a second press is a new request, answered again', async () => {
    await renderShell();
    await act(async () => { fireEvent.click(screen.getByTestId('further-ahead-jump')); });
    await act(async () => { fireEvent.click(screen.getByTestId('further-ahead-jump')); });
    expect(Element.prototype.scrollIntoView).toHaveBeenCalledTimes(2);
  });

  it('opens the section at the heading even while the feed has not loaded', async () => {
    getAlmanac.mockReturnValue(new Promise(() => {}));
    await renderShell();
    await act(async () => { fireEvent.click(screen.getByTestId('further-ahead-jump')); });
    expect(screen.getByTestId('further-ahead-heading')).toHaveFocus();
  });
});
