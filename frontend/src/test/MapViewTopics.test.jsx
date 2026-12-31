/**
 * `MapView` + the real `MapTopicChips`, `WindowControl` and `buildMapEvents`: the
 * Map's hot-topic chips (the toolbar row on desktop and tablet, the column on a phone), symbols and the SET of selected
 * topics, end to end through the `hotTopics` prop (hot-topics-by-day-plan §3 M1; Fell F5j T3).
 *
 * <p>Not mocked: `MapView`, the chips, the label layer, the window control, the event list. Mocked:
 * Leaflet, the heat layer, the callout (a probe) and the two label layers (probes that expose the
 * props `MapView` hands them and a button that selects the fixture spot).
 *
 * <p>Thursday 22 Oct 2026. Fixed dates, the wall clock frozen.
 */
import './mapViewQuietMocks.jsx';
import { fakeMap } from './mapViewLeafletMocks.jsx';
import React from 'react';
import {
  describe, it, expect, vi, beforeEach, afterEach,
} from 'vitest';
import {
  act, fireEvent, render, screen, within,
} from '@testing-library/react';

const VIEWPORT = { pad: () => ({ contains: () => true }) };
fakeMap.containerTestId = 'mock-leaflet';
fakeMap.extras = { getContainer: () => ({ clientHeight: 500 }), getBounds: () => VIEWPORT, removeLayer: () => {} };

vi.mock('../components/MapHeatLayer.jsx', () => ({ default: () => <div /> }));

/** The props each label layer last received: `chromeKey` is what this file asserts on. */
const labelProps = { labels: [] };
vi.mock('../components/map/MapLabels.jsx', () => ({
  default: (props) => {
    labelProps.labels.push(props);
    return (
      <button type="button" data-testid="probe-chip" onClick={() => props.onSelect('Bamburgh-0')}>
        chip
      </button>
    );
  },
}));
vi.mock('../components/map/MapCallout.jsx', () => ({
  default: (props) => (
    <div data-testid="probe-callout" data-index-windows={[...(props.topicIndex?.keys() ?? [])].join(' ')}>
      {(props.topicMarks ?? []).map((m) => m.type).join(' ')}
    </div>
  ),
}));
// MapView mounts the docked place panel on every width but the phone: it takes the card's probe above.
vi.mock('../components/map/MapPlacePanel.jsx', () => import('../components/map/MapCallout.jsx'));

let mockIsMobile = false;
vi.mock('../context/AuthContext.jsx', () => ({ useAuth: () => ({ role: 'PRO_USER' }) }));
vi.mock('../hooks/useIsMobile.js', () => ({ useIsMobile: () => mockIsMobile }));
vi.mock('../components/BottomSheet.jsx', () => ({ default: ({ children }) => <div>{children}</div> }));

import { openPulldown } from './mapPulldownHelpers.js';
import MapView from '../components/MapView.jsx';
import { chromeHeightOf } from '../utils/askCamera.js';
import { windowKey } from '../utils/windowKeys.js';
import { SATURDAY } from './bigSeasFixtures.js';

const TODAY = '2026-10-22';
const SAT = '2026-10-24';
const NE = 'North East';

const SPOT = {
  id: 1, name: 'Bamburgh-0', lat: 55.61, lng: -1.71, rid: NE, regionName: NE, bortleClass: 4,
};

function heatProp() {
  return {
    enabled: true,
    hasHome: false,
    spots: [SPOT],
    areaSpots: [SPOT],
    pointsByKey: new Map([[windowKey(TODAY, 'SUNSET'), [{
      id: SPOT.id, name: SPOT.name, lat: SPOT.lat, lng: SPOT.lng, rid: SPOT.rid, r: [5],
    }]]]),
    windows: [{
      key: windowKey(TODAY, 'SUNSET'),
      date: TODAY,
      targetType: 'SUNSET',
      label: 'Tonight sunset',
      time: '18:12',
      bestRating: 5,
      conf: 1,
    }],
    areaBounds: [[54.3, -3.4], [55.7, -1.3]],
    catalogueBounds: [[54.3, -3.4], [55.7, -1.3]],
    tideByWindow: new Map(),
  };
}

function makeLocation() {
  return {
    id: SPOT.id,
    name: SPOT.name,
    lat: SPOT.lat,
    lon: SPOT.lng,
    regionName: NE,
    bortleClass: SPOT.bortleClass,
    locationType: ['LANDSCAPE'],
    tideType: ['HIGH'],
    forecastsByDate: new Map([[TODAY, {
      sunset: { rating: 5, solarEventTime: `${TODAY}T17:12:00`, fierySkyPotential: 70, goldenHourPotential: 60 },
    }]]),
  };
}

/** A served topic. Row badges are NEVER involved: the chips must come from this list alone. */
function topic(overrides = {}) {
  return {
    type: 'KING_TIDE', label: 'King tide', date: TODAY, eventType: null, regions: [NE],
    locationNames: [SPOT.name], ...overrides,
  };
}

const HOT_TOPICS = [
  topic(),
  topic({ date: SAT }),
  topic({ type: 'DUST', label: 'Dust', eventType: 'SUNSET' }),
  topic({ type: 'AURORA', label: 'Aurora', eventType: 'NIGHT', regions: [], locationNames: [] }),
];

/**
 * The pane owns the date and the visibility; this stands in for it, with buttons to move to Saturday
 * and back and to hide and show the pane.
 */
function Pane({
  hotTopics, bigSeas, origin = null, spots = [SPOT], extraLocations = [], planHandoff = null, heatEnabled = true,
}) {
  const [date, setDate] = React.useState(TODAY);
  const [paneVisible, setPaneVisible] = React.useState(true);
  return (
    <>
      <button type="button" data-testid="go-sat" onClick={() => setDate(SAT)}>sat</button>
      <button type="button" data-testid="go-today" onClick={() => setDate(TODAY)}>today</button>
      <button type="button" data-testid="hide-pane" onClick={() => setPaneVisible(false)}>hide</button>
      <button type="button" data-testid="show-pane" onClick={() => setPaneVisible(true)}>show</button>
      <MapView
        locations={[makeLocation(), ...extraLocations]}
        date={date}
        forecastDates={[TODAY, SAT]}
        autoEventType="SUNSET"
        heat={{ ...heatProp(), enabled: heatEnabled, spots, areaSpots: spots }}
        origin={origin}
        paneVisible={paneVisible}
        bigSeas={bigSeas}
        hotTopics={hotTopics}
        planHandoff={planHandoff}
        onSelectDate={(d) => setDate(d)}
      />
    </>
  );
}

/** Renders the pane; `open` also opens the pull-down (the light, the Pro tide line and the big-seas line: no chip is there). */
async function renderMap(props = {}, { open = false } = {}) {
  let result;
  await act(async () => {
    result = render(<Pane hotTopics={HOT_TOPICS} bigSeas={undefined} {...props} />);
  });
  if (open) await openPulldown({ phone: mockIsMobile });
  return result;
}

const chip = (type) => screen.getByTestId(`wf-topic-chip-${type}`);
const press = (type) => act(async () => { fireEvent.click(chip(type)); });
const pane = () => screen.getByTestId('wf-map-pane');
const status = () => screen.getByTestId('map-status').textContent;

beforeEach(() => {
  localStorage.clear();
  mockIsMobile = false;
  labelProps.labels.length = 0;
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(`${TODAY}T09:40:00Z`));
});
afterEach(() => {
  vi.useRealTimers();
  localStorage.clear();
});

describe('MapView: the chips', () => {
  it('desktop and tablet: the served topics of the window sit in the toolbar row, name only, after Filters', async () => {
    await renderMap();
    const toolbar = screen.getByTestId('wf-map-toolbar');
    const group = within(toolbar).getByRole('group', { name: 'Hot topics on this window' });
    expect(group).toHaveAttribute('data-layout', 'row');
    expect(within(group).getAllByRole('button').map((b) => b.getAttribute('data-topic-type')))
      .toEqual(['KING_TIDE', 'DUST', 'AURORA']);
    // The chips are the toolbar's LAST item: after Regions, List, Tide and Filters.
    expect(toolbar.lastElementChild).toBe(group);
    expect(chip('KING_TIDE')).toHaveAttribute('aria-label', 'King tide, 1 coastal place');
    expect(chip('DUST')).toHaveAttribute('aria-label', 'Dust, 1 place');
    expect(screen.queryByTestId('wf-topics-column')).toBeNull();
    expect(pane()).not.toHaveAttribute('data-topic-column');
  });

  it('⚠️ the pull-down holds no chip: it keeps the light, and the tide and big-seas lines', async () => {
    await renderMap({ bigSeas: [SEAS_TODAY] }, { open: true });
    const pulldown = screen.getByTestId('wf-pulldown');
    expect(within(pulldown).queryByTestId('wf-topics')).toBeNull();
    expect(within(pulldown).queryByRole('button', { name: /King tide|Dust|Aurora/ })).toBeNull();
    expect(within(pulldown).getByRole('heading', { name: 'Tide this window' })).toBeInTheDocument();
    expect(within(pulldown).getByTestId('wf-big-seas')).toBeInTheDocument();
  });

  it('draws no chips and no column when none is served', async () => {
    await renderMap({ hotTopics: [] });
    expect(screen.queryByTestId('wf-topics')).toBeNull();
    expect(screen.queryByTestId('wf-topics-column')).toBeNull();
    expect(pane()).not.toHaveAttribute('data-topic-column');
  });

  it('phone: the chips are a column of icon buttons at the frame level, never inside the top-left group', async () => {
    mockIsMobile = true;
    await renderMap();
    const column = screen.getByTestId('wf-topics-column');
    expect(column).toHaveClass('wf-topics--column');
    expect(within(column).getAllByRole('button').map((b) => b.getAttribute('data-topic-type')))
      .toEqual(['KING_TIDE', 'DUST', 'AURORA']);
    expect(screen.getByTestId('wf-map-chrome-tl').contains(column)).toBe(false);
    expect(column.parentElement).toBe(screen.getByTestId('wf-map-chrome-tl').parentElement);
    expect(screen.queryByTestId('wf-topics')).toBeNull();
    expect(chip('KING_TIDE').textContent).toBe('');
    expect(chip('KING_TIDE')).toHaveAccessibleName('King tide, 1 coastal place');
    // The pane tells the phone's top-left chrome to give the column its width.
    expect(pane()).toHaveAttribute('data-topic-column', 'true');
  });

  it('phone: no topics on the window, no column and no data-topic-column', async () => {
    mockIsMobile = true;
    await renderMap({ hotTopics: [] });
    expect(screen.queryByTestId('wf-topics-column')).toBeNull();
    expect(pane()).not.toHaveAttribute('data-topic-column');
  });
});

describe('MapView: the chrome height on a day WITHOUT big seas', () => {
  const original = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetHeight');
  beforeEach(() => {
    // jsdom has no layout: the chrome group is 96px tall (the rows in it stand in for real ones).
    Object.defineProperty(HTMLElement.prototype, 'offsetHeight', {
      configurable: true,
      get() { return this.dataset?.testid === 'wf-map-chrome-tl' ? 96 : 0; },
    });
  });
  afterEach(() => {
    if (original) Object.defineProperty(HTMLElement.prototype, 'offsetHeight', original);
    else delete HTMLElement.prototype.offsetHeight;
  });

  it('publishes --wf-chrome-tl-h, so the panel, phone toast and Ask all clear the chrome', async () => {
    await renderMap();
    expect(screen.queryByTestId('wf-big-seas')).toBeNull();
    const frame = screen.getByTestId('wf-map-chrome-tl').parentElement;
    expect(frame.style.getPropertyValue('--wf-chrome-tl-h')).toBe('96px');
    // Ask's camera reads the same published figure from any element in the frame.
    expect(chromeHeightOf(screen.getByTestId('mock-leaflet'))).toBe(96);
  });
});

/** One Big seas day on today's date with one structure that IS in this one-spot roster (locationId 1). */
const SEAS_TODAY = {
  ...SATURDAY,
  date: TODAY,
  structures: [{ ...SATURDAY.structures[0], locationId: 1 }],
};
const ui = (props = {}) => <Pane hotTopics={HOT_TOPICS} bigSeas={undefined} {...props} />;
/** The places the label layer was last told a selected topic marks (the symbols drawn on the map). */
const markedNow = () => labelProps.labels[labelProps.labels.length - 1].spots.filter((sp) => sp.topicMarks);

describe('MapView: the selection', () => {
  it('toggles a chip on and off; the pane is marked (the dim) while symbols are drawn', async () => {
    await renderMap();
    expect(pane()).not.toHaveAttribute('data-topic-selected');
    await press('KING_TIDE');
    expect(chip('KING_TIDE')).toHaveAttribute('aria-pressed', 'true');
    expect(pane()).toHaveAttribute('data-topic-selected', 'true');
    await press('KING_TIDE');
    expect(chip('KING_TIDE')).toHaveAttribute('aria-pressed', 'false');
    expect(pane()).not.toHaveAttribute('data-topic-selected');
  });

  it('⚠️ a second press ADDS: both chips stay pressed and a shared place carries both marks, in the order they were switched on', async () => {
    await renderMap();
    await press('DUST');
    await press('KING_TIDE');
    expect(chip('DUST')).toHaveAttribute('aria-pressed', 'true');
    expect(chip('KING_TIDE')).toHaveAttribute('aria-pressed', 'true');
    expect(markedNow()).toHaveLength(1);
    expect(markedNow()[0].topicMarks.map((m) => m.type)).toEqual(['DUST', 'KING_TIDE']);
    // Switching one off leaves the other.
    await press('DUST');
    expect(chip('DUST')).toHaveAttribute('aria-pressed', 'false');
    expect(chip('KING_TIDE')).toHaveAttribute('aria-pressed', 'true');
    expect(markedNow()[0].topicMarks.map((m) => m.type)).toEqual(['KING_TIDE']);
    expect(pane()).toHaveAttribute('data-topic-selected', 'true');
  });

  it('⚠️ dims nothing when no symbol is drawn: a whole-sky topic, or a topic with no place that joined', async () => {
    await renderMap({
      hotTopics: [
        topic({ locationNames: [] }),
        topic({ type: 'AURORA', label: 'Aurora', eventType: 'NIGHT', regions: [], locationNames: [] }),
      ],
    });
    await press('AURORA');
    expect(chip('AURORA')).toHaveAttribute('aria-pressed', 'true');
    expect(pane()).not.toHaveAttribute('data-topic-selected');
    await press('KING_TIDE');
    expect(chip('KING_TIDE')).toHaveAttribute('aria-pressed', 'true');
    expect(markedNow()).toHaveLength(0);
    expect(pane()).not.toHaveAttribute('data-topic-selected');
  });

  it('persists to a window that carries the same type; a type the window lacks drops ALONE, with its sentence', async () => {
    await renderMap();
    await press('KING_TIDE');
    await act(async () => { fireEvent.click(screen.getByTestId('go-sat')); });
    // Saturday carries a king tide: the selection followed.
    expect(chip('KING_TIDE')).toHaveAttribute('aria-pressed', 'true');
    expect(pane()).toHaveAttribute('data-topic-selected', 'true');

    await act(async () => { fireEvent.click(screen.getByTestId('go-today')); });
    await press('DUST');
    await act(async () => { fireEvent.click(screen.getByTestId('go-sat')); });
    // Saturday has no dust: Dust drops, the king tide stays, and the sentence names only Dust.
    expect(screen.queryByTestId('wf-topic-chip-DUST')).toBeNull();
    expect(chip('KING_TIDE')).toHaveAttribute('aria-pressed', 'true');
    expect(pane()).toHaveAttribute('data-topic-selected', 'true');
    expect(status()).toBe('Dust is not on this window.');
  });

  it('the This week door REPLACES the set with the one topic it names', async () => {
    const result = await renderMap();
    await press('KING_TIDE');
    expect(chip('KING_TIDE')).toHaveAttribute('aria-pressed', 'true');
    result.rerender(ui({
      planHandoff: {
        source: 'plan', eventType: 'SUNSET', date: TODAY, region: null, nonce: 7, topicType: 'DUST',
      },
    }));
    await act(async () => {});
    expect(chip('DUST')).toHaveAttribute('aria-pressed', 'true');
    expect(chip('KING_TIDE')).toHaveAttribute('aria-pressed', 'false');
    expect(status()).toContain('Dust on.');
  });

  const dustDoor = {
    source: 'plan', eventType: 'SUNSET', date: TODAY, region: null, nonce: 9, topicType: 'DUST',
  };

  it('a door that finds no chip is spent: a later poll that adds the chip selects nothing', async () => {
    const without = HOT_TOPICS.filter((t) => t.type !== 'DUST');
    const result = await renderMap({ hotTopics: without });
    result.rerender(ui({ hotTopics: without, planHandoff: dustDoor }));
    await act(async () => {});
    result.rerender(ui({ planHandoff: dustDoor }));
    await act(async () => {});
    expect(chip('DUST')).toHaveAttribute('aria-pressed', 'false');
  });

  it('a door waits for topics not yet served, then picks its chip', async () => {
    const result = await renderMap({ hotTopics: undefined });
    result.rerender(ui({ hotTopics: undefined, planHandoff: dustDoor }));
    await act(async () => {});
    result.rerender(ui({ planHandoff: dustDoor }));
    await act(async () => {});
    expect(chip('DUST')).toHaveAttribute('aria-pressed', 'true');
  });

  it('a poll with no topic list does not drop the selection', async () => {
    const result = await renderMap();
    await press('KING_TIDE');
    result.rerender(ui({ hotTopics: undefined }));
    await act(async () => {});
    expect(status()).not.toContain('not on this window');
    result.rerender(ui());
    await act(async () => {});
    expect(chip('KING_TIDE')).toHaveAttribute('aria-pressed', 'true');
  });

  it('does not touch the star floor, stand-down or any persisted filter', async () => {
    await renderMap();
    const before = JSON.stringify(Object.entries(localStorage));
    await press('KING_TIDE');
    await press('KING_TIDE');
    expect(JSON.stringify(Object.entries(localStorage))).toBe(before);
  });
});

describe('MapView: the announcement', () => {
  it('goes through the existing map-status region - and there is no second live region', async () => {
    await renderMap();
    const liveRegions = screen.getAllByRole('status').length;
    await press('KING_TIDE');
    expect(status()).toBe('King tide on. Showing King tide.');
    // A topic sentence REPLACES the last one: the region never grows into an echo.
    await press('KING_TIDE');
    expect(status()).toBe('King tide off. No topics showing.');
    expect(screen.getAllByRole('status')).toHaveLength(liveRegions);
  });

  it('⚠️ two toggles in a row speak ONE current sentence, with no repeat of the first', async () => {
    await renderMap();
    await press('DUST');
    await press('KING_TIDE');
    expect(status()).toBe('King tide on. Showing Dust and King tide.');
  });

  it('names everything that is showing, and what is left when one goes', async () => {
    await renderMap();
    await press('DUST');
    await press('KING_TIDE');
    expect(status()).toContain('King tide on. Showing Dust and King tide.');
    await press('DUST');
    expect(status()).toContain('Dust off. Showing King tide.');
  });

  it('a whole-sky topic prints its one-line notice under the toolbar, with no symbols', async () => {
    await renderMap();
    // Aurora is a NIGHT topic: it sits on this evening's sunset window.
    await press('AURORA');
    expect(status()).toBe('Aurora on. Showing Aurora.');
    const line = screen.getByTestId('wf-topic-skywide');
    expect(line.textContent).toContain('Aurora possible · sky-wide — every location in range sees it or none does');
    // Under the toolbar row, inside the top-left group; not in the chips and not on the bottom-left stack.
    expect(screen.getByTestId('wf-map-chrome-tl').contains(line)).toBe(true);
    expect(screen.getByTestId('wf-map-toolbar').contains(line)).toBe(false);
    expect(markedNow()).toHaveLength(0);
    await press('AURORA');
    expect(screen.queryByTestId('wf-topic-skywide')).toBeNull();
  });

  it('phone: the whole-sky line is the short form, in the bottom-left stack', async () => {
    mockIsMobile = true;
    await renderMap();
    await press('AURORA');
    const line = screen.getByTestId('wf-topic-skywide');
    expect(line.textContent).toContain('Aurora possible · sky-wide');
    expect(line.textContent).not.toContain('every location');
    expect(screen.getByTestId('wf-map-chrome-bl').contains(line)).toBe(true);
    expect(screen.getByTestId('wf-map-chrome-tl').contains(line)).toBe(false);
  });

  it('several whole-sky topics on: one line each, in the order they were switched on', async () => {
    await renderMap({
      hotTopics: [
        ...HOT_TOPICS,
        topic({ type: 'METEOR', label: 'Meteors', eventType: 'NIGHT', regions: [], locationNames: [] }),
      ],
    });
    await press('METEOR');
    await press('AURORA');
    expect(screen.getAllByTestId('wf-topic-skywide').map((l) => l.dataset.topicType)).toEqual(['METEOR', 'AURORA']);
  });

  it('a located topic with no place that joined speaks the same sentence (no "N marked" clause any more)', async () => {
    await renderMap({ hotTopics: [topic({ locationNames: ['Nowhere Bay'] })] });
    await press('KING_TIDE');
    expect(status()).toBe('King tide on. Showing King tide.');
  });

  it('⚠️ is ONE-SHOT: hiding the pane empties the region, so showing it again re-speaks nothing', async () => {
    await renderMap();
    await press('KING_TIDE');
    expect(status()).not.toBe('');
    await act(async () => { fireEvent.click(screen.getByTestId('hide-pane')); });
    expect(status()).toBe('');
    await act(async () => { fireEvent.click(screen.getByTestId('show-pane')); });
    expect(status()).toBe('');
    // The shell keeps MapView mounted behind `hidden` when the map view closes, so the set outlives a visit.
    expect(chip('KING_TIDE')).toHaveAttribute('aria-pressed', 'true');
  });

  it('⚠️ is cleared when the window changes (a selection that follows says nothing new)', async () => {
    await renderMap();
    await press('KING_TIDE');
    expect(status()).not.toBe('');
    await act(async () => { fireEvent.click(screen.getByTestId('go-sat')); });
    expect(chip('KING_TIDE')).toHaveAttribute('aria-pressed', 'true');
    expect(status()).toBe('');
  });

  it('speaks the drop sentence ONCE: not after the pane is re-shown', async () => {
    await renderMap();
    await press('DUST');
    await act(async () => { fireEvent.click(screen.getByTestId('go-sat')); });
    expect(status()).toBe('Dust is not on this window.');
    await act(async () => { fireEvent.click(screen.getByTestId('hide-pane')); });
    await act(async () => { fireEvent.click(screen.getByTestId('show-pane')); });
    expect(status()).toBe('');
  });

  it('times out: the sentence is gone a few seconds after it was spoken', async () => {
    vi.useRealTimers();
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
    vi.setSystemTime(new Date(`${TODAY}T09:40:00Z`));
    await renderMap();
    await press('KING_TIDE');
    expect(status()).not.toBe('');
    await act(async () => { vi.advanceTimersByTime(5000); });
    expect(status()).not.toBe('');
    await act(async () => { vi.advanceTimersByTime(1500); });
    expect(status()).toBe('');
  });
});

describe('MapView: a second sentence', () => {
  it('has its own full time on screen: the first sentence\'s timer does not cut it short', async () => {
    vi.useRealTimers();
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
    vi.setSystemTime(new Date(`${TODAY}T09:40:00Z`));
    await renderMap();
    await press('KING_TIDE');
    await act(async () => { vi.advanceTimersByTime(4000); });
    await press('DUST');
    await act(async () => { vi.advanceTimersByTime(3000); });
    expect(status()).toContain('Dust on.');
  });
});

describe('MapView: chips grouped by served family', () => {
  const snow = (type, date) => topic({
    type, label: type, family: 'SNOW', familyLabel: 'Snow', date, eventType: 'SUNSET',
  });
  const HOT = [snow('SNOW_TOPS', TODAY), snow('SNOW_POSSIBLE', SAT)];

  it('a selection survives a step to a window with another kind of snow', async () => {
    await renderMap({ hotTopics: HOT });
    await press('SNOW');
    await act(async () => { fireEvent.click(screen.getByTestId('go-sat')); });
    expect(chip('SNOW')).toHaveAttribute('aria-pressed', 'true');
    expect(chip('SNOW')).toHaveAttribute('aria-label', 'Snow, 1 place');
    expect(status()).not.toContain('not on this window');
  });

  it('a door naming a member type presses the family chip', async () => {
    const result = await renderMap({ hotTopics: HOT });
    result.rerender(ui({
      hotTopics: HOT,
      planHandoff: {
        source: 'plan', eventType: 'SUNSET', date: TODAY, region: null, nonce: 11, topicType: 'SNOW_TOPS',
      },
    }));
    await act(async () => {});
    expect(chip('SNOW')).toHaveAttribute('aria-pressed', 'true');
    expect(status()).toContain('Snow on.');
  });
});

describe('MapView: the symbols', () => {
  it('marks each place of a located topic, in Heat', async () => {
    await renderMap();
    expect(markedNow()).toHaveLength(0);
    await press('KING_TIDE');
    expect(markedNow()).toHaveLength(1);
    expect(markedNow()[0].topicMarks.map((m) => m.type)).toEqual(['KING_TIDE']);
    await press('KING_TIDE');
    expect(markedNow()).toHaveLength(0);
  });

  it('marks Big seas\' structures by id and keeps its chip on a full day', async () => {
    const { rerender } = await renderMap({ bigSeas: [{ ...SATURDAY, date: TODAY }] });
    // The fixture's structures (243, 28, 21) are not in this one-spot roster: the chip says so by
    // carrying no where text, and still lists.
    expect(chip('BIG_SEAS')).toHaveAttribute('aria-label', 'Big seas');
    rerender(ui({ bigSeas: [SEAS_TODAY] }));
    expect(chip('BIG_SEAS')).toHaveAttribute('aria-label', 'Big seas, 1 structure');
    await press('BIG_SEAS');
    expect(markedNow()).toHaveLength(1);
  });
});

describe('MapView: a map with no heat', () => {
  it('keeps the chip pressed but draws no symbol and marks no spot', async () => {
    await renderMap({ heatEnabled: false });
    await press('KING_TIDE');
    expect(chip('KING_TIDE')).toHaveAttribute('aria-pressed', 'true');
    expect(pane()).not.toHaveAttribute('data-topic-selected');
    expect(labelProps.labels.flatMap((l) => l.spots).some((sp) => sp.topicMarks)).toBe(false);
  });
});

describe('MapView: the selected place\'s topics', () => {
  it('hands the card the topics that mark the place it is open on', async () => {
    await renderMap();
    await press('KING_TIDE');
    await act(async () => { fireEvent.click(screen.getByTestId('probe-chip')); });
    expect(screen.getByTestId('probe-callout')).toHaveTextContent('KING_TIDE');
  });

  it('hands the card the served topics by window, which decide what it lists at the place', async () => {
    await renderMap();
    await act(async () => { fireEvent.click(screen.getByTestId('probe-chip')); });
    expect(screen.getByTestId('probe-callout').getAttribute('data-index-windows'))
      .toContain(windowKey(TODAY, 'SUNSET'));
  });
});

describe('MapView: Escape', () => {
  it('closes the pull-down first, then the callout, then clears the topics: one press, one level', async () => {
    await renderMap({ bigSeas: [SEAS_TODAY] }, { open: true });
    await press('KING_TIDE');
    await act(async () => { fireEvent.click(screen.getByTestId('probe-chip')); });
    expect(screen.getByTestId('probe-callout')).toBeInTheDocument();

    // Rung 1: the pull-down (the window menu) closes; the callout and the topic stay.
    fireEvent.keyDown(chip('KING_TIDE'), { key: 'Escape' });
    expect(screen.queryByTestId('wf-pulldown')).toBeNull();
    expect(screen.getByTestId('probe-callout')).toBeInTheDocument();
    expect(pane()).toHaveAttribute('data-topic-selected', 'true');

    // Rung 2: the callout. Rung 3: the topics.
    fireEvent.keyDown(pane(), { key: 'Escape' });
    expect(screen.queryByTestId('probe-callout')).toBeNull();
    expect(pane()).toHaveAttribute('data-topic-selected', 'true');

    fireEvent.keyDown(pane(), { key: 'Escape' });
    expect(pane()).not.toHaveAttribute('data-topic-selected');
    expect(status()).toContain('Topics cleared.');
  });

  it('⚠️ one press clears ALL the topics, with ONE announcement', async () => {
    await renderMap();
    await press('KING_TIDE');
    await press('DUST');
    await press('AURORA');
    fireEvent.keyDown(pane(), { key: 'Escape' });
    for (const type of ['KING_TIDE', 'DUST', 'AURORA']) {
      expect(chip(type)).toHaveAttribute('aria-pressed', 'false');
    }
    expect(pane()).not.toHaveAttribute('data-topic-selected');
    expect(screen.queryByTestId('wf-topic-skywide')).toBeNull();
    expect(status().match(/Topics cleared\./g)).toHaveLength(1);
  });

  it('⚠️ with focus on <body> an Escape leaves the topics selected; inside the pane it clears them (D6)', async () => {
    // map-landing-nocard-plan.md D6. The Safari body-focus branch (Safari does not focus a clicked
    // button, so the key lands on <body> and the pane's own `onKeyDown` never hears it) lived in the
    // landing card's document listener and went with the card. A body-focused Escape now does nothing
    // here, which is what every reader who had already dismissed the card always got.
    await renderMap();
    await press('KING_TIDE');
    expect(document.activeElement).toBe(document.body);

    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(chip('KING_TIDE')).toHaveAttribute('aria-pressed', 'true');
    expect(status()).not.toContain('Topics cleared.');

    fireEvent.keyDown(pane(), { key: 'Escape' });
    expect(pane()).not.toHaveAttribute('data-topic-selected');
    expect(status()).toContain('Topics cleared.');
  });
});

describe('MapView: the phone', () => {
  it('the column is icons: no words, no where text, and the name is the accessible name', async () => {
    mockIsMobile = true;
    await renderMap();
    const group = screen.getByTestId('wf-topics-column');
    expect(within(group).getAllByRole('button')).toHaveLength(3);
    expect(group.querySelector('.wf-tch-w')).toBeNull();
    expect(group.querySelector('.wf-tch-n')).toBeNull();
  });

  it('shows the chips AND the big-seas line together (the line no longer suppresses the chips)', async () => {
    mockIsMobile = true;
    await renderMap({ bigSeas: [SEAS_TODAY] }, { open: true });
    expect(screen.getByTestId('wf-big-seas')).toBeInTheDocument();
    expect(screen.getByTestId('wf-topics-column')).toBeInTheDocument();
    // The pull-down popover holds the line, not the chips.
    expect(within(screen.getByTestId('wf-win-pulldown')).queryByTestId('wf-topics-column')).toBeNull();
  });

  it('the compact big-seas form (a later day) shows with the chips too', async () => {
    mockIsMobile = true;
    await renderMap({ bigSeas: [SATURDAY] }, { open: true });
    expect(screen.getByTestId('wf-big-seas').dataset.form).toBe('compact');
    expect(screen.getByTestId('wf-topics-column')).toBeInTheDocument();
  });

  it('desktop is the same: the chips AND the big-seas line show together, the chips on the toolbar and the line in the menu', async () => {
    mockIsMobile = false;
    await renderMap({ bigSeas: [SEAS_TODAY] }, { open: true });
    expect(screen.getByTestId('wf-big-seas')).toBeInTheDocument();
    expect(screen.getByTestId('wf-topics')).toBeInTheDocument();
    expect(screen.getByTestId('wf-pulldown').contains(screen.getByTestId('wf-topics'))).toBe(false);
  });

  it('⚠️ a selection stays when the pull-down closes: symbols still draw, Escape clears it a rung later', async () => {
    mockIsMobile = true;
    await renderMap({ bigSeas: [SEAS_TODAY] }, { open: true });
    await press('KING_TIDE');
    expect(markedNow()).toHaveLength(1);

    fireEvent.keyDown(pane(), { key: 'Escape' });
    expect(screen.queryByTestId('wf-win-pulldown')).toBeNull();
    expect(screen.getByTestId('wf-win-pull')).toHaveAttribute('aria-expanded', 'false');
    // Selection and symbols survive the closed pull-down, and so does the dim.
    expect(markedNow()).toHaveLength(1);
    expect(pane()).toHaveAttribute('data-topic-selected', 'true');

    fireEvent.keyDown(pane(), { key: 'Escape' });
    expect(markedNow()).toHaveLength(0);
    expect(pane()).not.toHaveAttribute('data-topic-selected');
  });
});

describe('MapView: the phone pull-down is not a history layer', () => {
  it('opens and closes without a history entry, and answers an outside press', async () => {
    mockIsMobile = true;
    const push = vi.spyOn(window.history, 'pushState');
    const replace = vi.spyOn(window.history, 'replaceState');
    const lengthBefore = window.history.length;
    await renderMap({ bigSeas: [SEAS_TODAY] });
    const door = screen.getByTestId('wf-win-pull');
    expect(door).toHaveAttribute('aria-expanded', 'false');
    await act(async () => { fireEvent.click(door); });
    expect(door).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByTestId('wf-win-pulldown')).not.toHaveAttribute('aria-modal');
    await act(async () => { fireEvent.mouseDown(document.body); });
    expect(screen.queryByTestId('wf-win-pulldown')).toBeNull();
    await act(async () => { fireEvent.click(door); });
    fireEvent.keyDown(pane(), { key: 'Escape' });
    expect(door).toHaveAttribute('aria-expanded', 'false');
    expect(push).not.toHaveBeenCalled();
    expect(replace).not.toHaveBeenCalled();
    expect(window.history.length).toBe(lengthBefore);
    push.mockRestore();
    replace.mockRestore();
  });
});

describe('MapView: the scope is the Plan tab\'s own list', () => {
  const AWAY_CUMBRIA = { name: 'Cumbria' };

  it('⚠️ away from home, with that region having NO heat spots, region-scoped topics are still filtered to it', async () => {
    // `areaSpots` is empty (no spot in Cumbria): derived from it the scope would be [] = no filter, and
    // the North East's dust and tide would show on a Cumbria plan. `scopeRegions` says [Cumbria].
    await renderMap({ origin: AWAY_CUMBRIA, spots: [] });
    expect(screen.queryByTestId('wf-topic-chip-DUST')).toBeNull();
    expect(screen.queryByTestId('wf-topic-chip-KING_TIDE')).toBeNull();
    // Whole-sky topics are exempt from the scope.
    expect(screen.getByTestId('wf-topic-chip-AURORA')).toBeInTheDocument();
  });

  it('at home the North East topics show', async () => {
    await renderMap();
    expect(screen.getByTestId('wf-topic-chip-DUST')).toBeInTheDocument();
  });
});

describe('MapView: the scope at home follows the reader’s drive times', () => {
  const CUMBRIA_SPOT = {
    id: 2, name: 'Buttermere-0', lat: 54.54, lng: -3.28, rid: 'Cumbria', regionName: 'Cumbria', bortleClass: 3,
  };

  it('leaves out the topics of a region measured to be beyond the planning area', async () => {
    const spots = [SPOT, CUMBRIA_SPOT];
    await act(async () => {
      render(
        <MapView
          locations={[makeLocation()]}
          date={TODAY}
          forecastDates={[TODAY, SAT]}
          autoEventType="SUNSET"
          heat={{ ...heatProp(), spots, areaSpots: spots }}
          hotTopics={HOT_TOPICS}
          reachById={new Map([[SPOT.id, { driveMinutes: 500 }], [CUMBRIA_SPOT.id, { driveMinutes: 20 }]])}
        />,
      );
    });

    expect(screen.queryByTestId('wf-topic-chip-DUST')).toBeNull();
    expect(screen.getByTestId('wf-topic-chip-AURORA')).toBeInTheDocument();
  });
});

describe('MapView: the repaint key', () => {
  const OriginalRO = globalThis.ResizeObserver;
  const original = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetHeight');
  let observers;
  let height;
  beforeEach(() => {
    observers = [];
    height = 70;
    globalThis.ResizeObserver = class {
      constructor(cb) { this.cb = cb; observers.push(this); }

      observe() {}

      disconnect() {}
    };
    Object.defineProperty(HTMLElement.prototype, 'offsetHeight', {
      configurable: true,
      get() { return this.dataset?.testid === 'wf-map-chrome-tl' ? height : 0; },
    });
  });
  afterEach(() => {
    globalThis.ResizeObserver = OriginalRO;
    if (original) Object.defineProperty(HTMLElement.prototype, 'offsetHeight', original);
    else delete HTMLElement.prototype.offsetHeight;
  });

  const lastKey = () => labelProps.labels[labelProps.labels.length - 1].chromeKey;

  it('hands the label layer a key that moves when the chrome group\'s height does, and only then', async () => {
    await renderMap();
    const before = lastKey();
    // A resize that leaves the height alone repaints nothing.
    await act(async () => { observers.forEach((o) => o.cb()); });
    expect(lastKey()).toBe(before);
    // A taller group (a toggled sky-wide line, a wrapped toolbar row) does.
    height = 104;
    await act(async () => { observers.forEach((o) => o.cb()); });
    expect(lastKey()).not.toBe(before);
  });
});

describe('MapView: the topic chip count and the repaint key (phone column)', () => {
  it('a change in how many chips the window carries changes the label layer\'s chromeKey', async () => {
    mockIsMobile = true;
    const result = await renderMap();
    const before = labelProps.labels[labelProps.labels.length - 1].chromeKey;
    await act(async () => { result.rerender(ui({ hotTopics: [topic()] })); });
    const after = labelProps.labels[labelProps.labels.length - 1].chromeKey;
    expect(after).not.toBe(before);
  });
});

describe('MapView: the phone column keeps focus when its last topic goes', () => {
  it('focus on a column chip is parked on the pane (not <body>) when the window has no topic left', async () => {
    mockIsMobile = true;
    const result = await renderMap({ hotTopics: [topic()] });
    chip('KING_TIDE').focus();
    expect(document.activeElement).toBe(chip('KING_TIDE'));
    await act(async () => { result.rerender(ui({ hotTopics: [] })); });
    expect(screen.queryByTestId('wf-topics-column')).toBeNull();
    expect(document.activeElement).not.toBe(document.body);
    expect(document.activeElement).toBe(pane());
    expect(pane()).not.toHaveAttribute('data-topic-column');
  });
});

describe('MapView: the marked places are named (topic-ring-names-plan.md)', () => {
  /** A place the default floor withholds (unrated for this window), yet one the topic marks. */
  const HIDDEN = {
    id: 2, name: 'Hidden-2', lat: 55.2, lng: -1.6, rid: NE, regionName: NE, bortleClass: 4,
  };
  const hiddenLocation = () => ({
    id: HIDDEN.id, name: HIDDEN.name, lat: HIDDEN.lat, lon: HIDDEN.lng, regionName: NE,
    bortleClass: 4, locationType: ['LANDSCAPE'], tideType: ['HIGH'], forecastsByDate: new Map(),
  });
  const surge = (names) => [
    topic({
      type: 'STORM_SURGE', label: 'Storm surge', eventType: 'SUNSET', locationNames: names,
    }),
    topic({ type: 'AURORA', label: 'Aurora', eventType: 'NIGHT', regions: [], locationNames: [] }),
  ];
  const withHidden = (names = [SPOT.name, HIDDEN.name]) => ({
    hotTopics: surge(names), spots: [SPOT, HIDDEN], extraLocations: [hiddenLocation()],
  });
  const lastLabels = () => labelProps.labels[labelProps.labels.length - 1].spots;
  const namesOf = (spots) => spots.map((sp) => sp.name);

  it('with no topic selected the layer gets the plain label spots: nothing marked, nothing appended', async () => {
    await renderMap(withHidden());
    expect(namesOf(lastLabels())).toEqual([SPOT.name]);
    expect(lastLabels().some((sp) => sp.topicMarks || sp.topicMarkAdded)).toBe(false);
    // (With nothing marked `chipSpots` IS `labelSpots`, the very list the tide strip and counts read.)
  });

  it('⚠️ marks a marked place that is already drawn and APPENDS the marked one the floor withheld, in Heat', async () => {
    await renderMap(withHidden());
    const footer = screen.getByTestId('wf-map-counts-footer').textContent;
    await press('STORM_SURGE');
    // The counts footer (and the tide strip) read `labelSpots`: selecting a topic moves neither.
    expect(screen.getByTestId('wf-map-counts-footer').textContent).toBe(footer);
    const spots = lastLabels();
    expect(namesOf(spots)).toEqual([SPOT.name, HIDDEN.name]);
    expect(spots[0]).toMatchObject({ topicMarks: [{ type: 'STORM_SURGE', name: 'Storm surge' }] });
    expect(spots[0].topicMarkAdded).toBeUndefined();
    expect(spots[1]).toMatchObject({
      name: HIDDEN.name, topicMarks: [expect.objectContaining({ type: 'STORM_SURGE' })], topicMarkAdded: true, lat: HIDDEN.lat, lng: HIDDEN.lng, id: HIDDEN.id,
    });
    // Deselecting removes it again.
    await press('STORM_SURGE');
    expect(namesOf(lastLabels())).toEqual([SPOT.name]);
  });

  it('skips a marked place with no catalogue row, and one with no finite coordinates', async () => {
    const broken = { ...hiddenLocation(), id: 3, name: 'Broken-3', lat: null };
    await renderMap({
      hotTopics: surge([SPOT.name, HIDDEN.name, 'Broken-3']),
      spots: [SPOT, HIDDEN, { ...HIDDEN, id: 3, name: 'Broken-3' }],
      extraLocations: [broken],
    });
    await press('STORM_SURGE');
    expect(namesOf(lastLabels())).toEqual([SPOT.name]);
  });

  it('marks the place past the filters and names it too: a drive filter drops nothing from the appended names', async () => {
    await renderMap(withHidden());
    await press('STORM_SURGE');
    expect(markedNow()).toHaveLength(2);
    expect(namesOf(lastLabels())).toHaveLength(2);
  });

  it('Big seas marks its structure where it already is and appends nothing: the big-seas chips name them', async () => {
    await renderMap({ bigSeas: [SEAS_TODAY] });
    const before = lastLabels();
    await press('BIG_SEAS');
    expect(markedNow()).toHaveLength(1);
    expect(markedNow()[0].topicMarks.map((m) => m.type)).toEqual(['BIG_SEAS']);
    expect(lastLabels().some((sp) => sp.topicMarkAdded)).toBe(false);
    expect(namesOf(lastLabels())).toEqual(namesOf(before));
  });

  it('a whole-sky topic (no symbols drawn) leaves the spots untouched', async () => {
    await renderMap(withHidden());
    await press('AURORA');
    expect(lastLabels().some((sp) => sp.topicMarks || sp.topicMarkAdded)).toBe(false);
  });
});
