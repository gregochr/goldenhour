/**
 * `MapView` — the Night sequence offers no night that is over (map-tab-v2-plan.md §5 D-14).
 *
 * <p>Night rows come from the served nights (`GET /api/nights`, night-nav-plan.md): the server names the UK today and
 * the next three, plus the running night while it is before dawn. The history the map once listed (every night ever
 * stored) is never asked for. The client's own part is that a night held from an earlier answer leaves the list once it
 * is over, and that a night handed to `App` is moved off when it ends.
 *
 * <p>Most cases render `MapView` alone with a fixed `date` — a parent that never re-clamps. The night-ending cases need
 * `App`'s real behaviour instead: every night the reader picks is handed to `App` (`mapEvents.isForwardableRow`) and
 * it is `App`'s clamp that moves the map off it. {@link MapUnderAppClamp} is that clamp and nothing else.
 *
 * <p>⚠️ Every case pins the clock in BST, where the UK calendar and the runner's (UTC,
 * `src/test/setup.js`) name different days for an hour after UK midnight — the hour this is most exposed to.
 */
import './mapViewLeafletMocks.jsx';
import React, { useCallback, useState } from 'react';
import PropTypes from 'prop-types';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, fireEvent, render, screen, within } from '@testing-library/react';

vi.mock('../components/MapHeatLayer.jsx', () => ({ default: () => <div /> }));

/** A chip that selects the fixture's one location, so the callout — and its strip — can mount. */
vi.mock('../components/map/MapLabels.jsx', () => ({
  default: ({ onSelect }) => (
    <button type="button" onClick={() => onSelect('Kielder')}>Select Kielder</button>
  ),
}));

/**
 * The callout, reduced to the one thing this file asks of it: which rows its every-event strip was
 * handed. How it draws them is `MapCallout.test.jsx`'s job.
 */
vi.mock('../components/map/MapCallout.jsx', () => ({
  default: ({ evRows }) => (
    <ul>
      {(evRows ?? []).map((row) => (
        <li key={row.id} data-testid="probe-strip-cell" data-ev-id={row.id} />
      ))}
    </ul>
  ),
}));
// MapView mounts the docked place panel on every width but the phone: it takes the card's probe above.
vi.mock('../components/map/MapPlacePanel.jsx', () => import('../components/map/MapCallout.jsx'));

const mockUseAuth = vi.fn();
vi.mock('../context/AuthContext.jsx', () => ({ useAuth: (...args) => mockUseAuth(...args) }));
vi.mock('../hooks/useIsMobile.js', () => ({ useIsMobile: () => false }));

// Swapped per case, but ONE object for the length of a render — `MapView`'s effects key on its
// identity, so a fresh literal per call would re-run them forever.
const { auroraStatusRef } = vi.hoisted(() => ({
  auroraStatusRef: { current: null },
}));
vi.mock('../hooks/useAuroraStatus.js', () => ({
  useAuroraStatus: () => ({ status: auroraStatusRef.current }),
}));
vi.mock('../hooks/useAuroraViewline.js', () => ({ useAuroraViewline: () => ({ viewline: null }) }));
vi.mock('../api/auroraApi.js', () => ({
  getAuroraNights: vi.fn().mockResolvedValue({ nights: [], currentNightEndsAt: null }),
  getAuroraLocations: vi.fn().mockResolvedValue([]),
  getAuroraForecastResults: vi.fn().mockResolvedValue([]),
}));
vi.mock('../api/astroApi.js', () => ({
  getAstroConditions: vi.fn().mockResolvedValue([]),
}));
vi.mock('../api/settingsApi.js', () => ({}));
vi.mock('../api/travelDayApi.js', () => ({ fetchTravelDayRanges: vi.fn().mockResolvedValue([]) }));
vi.mock('../components/BottomSheet.jsx', () => ({ default: ({ children }) => <div>{children}</div> }));
vi.mock('../components/InfoTip.jsx', () => ({ default: () => null }));
vi.mock('../components/AuroraViewlineOverlay.jsx', () => ({ default: () => null }));

import { VERDICT_WORDS } from '../utils/verdictWords.js';
import MapView from '../components/MapView.jsx';
import { useAuroraStatus } from '../hooks/useAuroraStatus.js';
import { resolveMapDate, resolveRunningNight, ukDateStr } from '../utils/mapDates.js';
import { servedRunningNight } from '../utils/mapSequences.js';
import { auroraBlock, night, readyNights, switchSequence } from './nightFixtures.js';

// ── Fixtures ─────────────────────────────────────────────────────────────────

/** A Thursday. At 02:00 on Friday this is still the night in progress; by midday it is over. */
const THURSDAY = '2026-08-13';
const FRIDAY = '2026-08-14';
const SATURDAY = '2026-08-15';

/** 23:30 BST on Thursday — "Tonight" is Thursday's night, and it has only just begun. */
const THURSDAY_LATE = '2026-08-13T22:30:00Z';
/** 00:30 BST on Friday. UTC still says Thursday; the UK calendar has moved on. */
const FRIDAY_JUST_AFTER_MIDNIGHT = '2026-08-13T23:30:00Z';
/** 02:00 BST on Friday — Thursday's night is still running until dawn. */
const FRIDAY_SMALL_HOURS = '2026-08-14T01:00:00Z';
/** 04:05 BST on Friday — nautical dawn at the backend's reference point, where Thursday's night ends. */
const FRIDAY_DAWN = '2026-08-14T03:05:00Z';
/** 07:00 BST on Friday — past dawn, so the backend's night in progress has moved on. */
const FRIDAY_AFTER_DAWN = '2026-08-14T06:00:00Z';
/** 13:00 BST on Friday. */
const FRIDAY_MIDDAY = '2026-08-14T12:00:00Z';

const SPOT = { id: 1, name: 'Kielder', lat: 55.23, lng: -2.58, rid: 'Northumberland' };

function makeLocations(dates) {
  return [{
    id: SPOT.id,
    name: SPOT.name,
    lat: SPOT.lat,
    lon: SPOT.lng,
    regionName: SPOT.rid,
    bortleClass: 2,
    locationType: ['LANDSCAPE'],
    forecastsByDate: new Map(dates.map((d) => [d, {
      sunrise: { rating: 4, solarEventTime: `${d}T04:50:00`, fierySkyPotential: 60, goldenHourPotential: 50 },
      sunset: { rating: 4, solarEventTime: `${d}T19:40:00`, fierySkyPotential: 70, goldenHourPotential: 60 },
    }])),
  }];
}

/** Just enough of `WindowFirstMapPane`'s `heat` for the Heat view, and so the label chips, to mount. */
const HEAT = {
  enabled: true,
  hasHome: false,
  spots: [SPOT],
  areaSpots: [SPOT],
  pointsByKey: new Map(),
  windows: [],
  areaBounds: [[54.3, -3.4], [55.7, -1.3]],
  catalogueBounds: [[54.3, -3.4], [56.4, -1.3]],
};

/** The served nights: an aurora block each unless {@code aurora} is null, the first ending at dawn when it runs. */
function servedNights(dates, { currentNightEndsAt = null, aurora = auroraBlock() } = {}) {
  return readyNights(dates.map((d) => night(d, { aurora })), { currentNightEndsAt });
}
/** The answer of the small hours: Thursday's night is still running until dawn. */
const RUNNING_THURSDAY = servedNights([THURSDAY, FRIDAY, SATURDAY], { currentNightEndsAt: FRIDAY_DAWN });
/** The answer by day. */
const FROM_FRIDAY = servedNights([FRIDAY, SATURDAY]);

/**
 * `App`'s half of the date handoff and nothing more: it holds the reader's choice and whether it
 * named a night, and shows `resolveMapDate`'s answer, reading the same aurora status `App` reads —
 * `App.jsx`'s `selectDate` and `effectiveDate`. A bespoke parent rather than `App` because `App`
 * mounts the whole shell, and what these cases need from it is exactly this: the clamp that moves
 * the map off a night once it is over.
 */
function MapUnderAppClamp({ forecastDates, onSelectDate, ...rest }) {
  const [choice, setChoice] = useState({ date: null, isNight: false });
  const { status } = useAuroraStatus();
  const date = resolveMapDate({
    selectedDate: choice.date,
    selectedIsNight: choice.isNight,
    autoDate: null,
    allDates: forecastDates,
    todayStr: ukDateStr(),
    nightDate: resolveRunningNight(servedRunningNight(rest.nights.data), status),
  });
  const select = useCallback((next, { isNight = false } = {}) => {
    onSelectDate(next, { isNight });
    setChoice({ date: next, isNight });
  }, [onSelectDate]);
  return <MapView {...rest} forecastDates={forecastDates} date={date} onSelectDate={select} />;
}

MapUnderAppClamp.propTypes = {
  forecastDates: PropTypes.arrayOf(PropTypes.string).isRequired,
  onSelectDate: PropTypes.func.isRequired,
};

/**
 * Every prop built ONCE per case and passed by the same reference to each render, so a rerender
 * changes only what the case itself changed — the clock, or the backend's night in progress.
 */
function baseProps(overrides = {}) {
  return {
    locations: makeLocations([THURSDAY, FRIDAY, SATURDAY]),
    date: FRIDAY,
    forecastDates: [FRIDAY, SATURDAY],
    heat: HEAT,
    autoEventType: null,
    onSelectDate: vi.fn(),
    nights: FROM_FRIDAY,
    // A dark-sky reader, so every served night is offered.
    interests: { nightSkyEvents: true, darkSkyNights: true },
    ...overrides,
  };
}

async function renderMap(props, Component = MapView) {
  let result;
  await act(async () => { result = render(<Component {...props} resizeNonce={0} />); });
  return result;
}

/** A new `resizeNonce` gets past `React.memo`; nothing else about the element changes. */
async function rerenderMap(result, props, nonce, Component = MapView) {
  await act(async () => { result.rerender(<Component {...props} resizeNonce={nonce} />); });
}

async function openWindowList() {
  await act(async () => { fireEvent.click(screen.getByTestId('wf-win-pill')); });
  return within(screen.getByRole('listbox', { name: 'Choose an event' }));
}

const optionIds = (list) => list.getAllByRole('option').map((o) => o.getAttribute('data-ev-id'));
/** The ids listed by the Night sequence, entering it first; the list is left open. */
async function nightIds() {
  await switchSequence('night');
  return optionIds(await openWindowList());
}
const optionFor = (list, id) => list.getAllByRole('option').find((o) => o.getAttribute('data-ev-id') === id);

async function pick(list, id) {
  const option = optionFor(list, id);
  expect(option?.getAttribute('data-ev-id')).toBe(id);
  await act(async () => { fireEvent.click(option); });
}

/**
 * The window pill, found by what a screen reader hears — its accessible name — rather than a test
 * id, because the claim these cases make is that the pill NAMES the night on screen.
 */
function expectPillNaming(pattern) {
  // The window pill is the listbox's button: a Lite reader's Pro door can name the same night.
  expect(screen.getAllByRole('button', { name: pattern }).map((b) => b.getAttribute('aria-haspopup')))
    .toContain('listbox');
}

/** Every row there is at Friday midday, the two sequences merged: nothing dated before Friday. */
const FRIDAY_MIDDAY_LIST = [
  `solar:${FRIDAY}:SUNRISE`, `solar:${FRIDAY}:SUNSET`, `night:${FRIDAY}`,
  `solar:${SATURDAY}:SUNRISE`, `solar:${SATURDAY}:SUNSET`, `night:${SATURDAY}`,
];

beforeEach(() => {
  localStorage.clear();
  mockUseAuth.mockReturnValue({ role: 'PRO_USER' });
  auroraStatusRef.current = { level: 'QUIET', currentNightDate: FRIDAY };
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(FRIDAY_MIDDAY));
});
afterEach(() => {
  vi.useRealTimers();
  localStorage.clear();
});

describe('MapView — D-14: no night that is over is offered', () => {
  it('lists the sun windows in Sun and the served nights, and nothing older, in Night', async () => {
    await renderMap(baseProps());
    const sunList = await openWindowList();
    expect(optionIds(sunList)).toEqual(FRIDAY_MIDDAY_LIST.filter((id) => id.startsWith('solar:')));
    fireEvent.click(screen.getByTestId('wf-win-pill'));

    expect(await nightIds()).toEqual([`night:${FRIDAY}`, `night:${SATURDAY}`]);
  });

  it('stops the ‹ stepper at today\'s first window instead of walking back into history', async () => {
    await renderMap(baseProps());
    await pick(await openWindowList(), `solar:${FRIDAY}:SUNSET`);

    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Previous event' })); });

    expectPillNaming(/Sunrise/);
    expect(screen.getByRole('button', { name: 'Previous event' })).toBeDisabled();
  });

  it('hands the callout\'s every-event strip both sequences, clipped the same way', async () => {
    await renderMap(baseProps());
    fireEvent.click(await screen.findByRole('button', { name: 'Select Kielder' }));

    const cells = await screen.findAllByTestId('probe-strip-cell');
    expect(cells.map((c) => c.getAttribute('data-ev-id'))).toEqual(FRIDAY_MIDDAY_LIST);
  });

  it('offers the night in progress in the small hours — the one past date still on', async () => {
    vi.setSystemTime(new Date(FRIDAY_SMALL_HOURS));
    auroraStatusRef.current = { level: 'QUIET', currentNightDate: THURSDAY, currentNightEndsAt: FRIDAY_DAWN };
    await renderMap(baseProps({ nights: RUNNING_THURSDAY }));

    expect(await nightIds()).toEqual([`night:${THURSDAY}`, `night:${FRIDAY}`, `night:${SATURDAY}`]);
  });

  it('gives the night in progress its served best and its time', async () => {
    vi.setSystemTime(new Date(FRIDAY_SMALL_HOURS));
    const running = { ...night(THURSDAY, { aurora: auroraBlock({ rating: 3, verdict: 'MAYBE' }) }), nightStart: `${THURSDAY}T20:40:00` };
    await renderMap(baseProps({ nights: readyNights([running], { currentNightEndsAt: FRIDAY_DAWN }) }));

    await switchSequence('night');
    const row = optionFor(await openWindowList(), `night:${THURSDAY}`);
    expect(row).toHaveTextContent(`best ${VERDICT_WORDS.MAYBE}`);
    expect(row).toHaveTextContent('21:40'); // 20:40 UTC is 21:40 BST
  });

  it('keeps LITE on the running night past UK midnight, having the served nights to go on', async () => {
    // Aurora status is PRO/ADMIN-only; the served nights name the running night for every role (closes O-21).
    mockUseAuth.mockReturnValue({ role: 'LITE_USER' });
    auroraStatusRef.current = null;
    vi.setSystemTime(new Date(FRIDAY_SMALL_HOURS));
    await renderMap(baseProps({
      nights: servedNights([THURSDAY, FRIDAY, SATURDAY], { currentNightEndsAt: FRIDAY_DAWN, aurora: null }),
    }));

    expect(await nightIds()).toEqual([`night:${THURSDAY}`, `night:${FRIDAY}`, `night:${SATURDAY}`]);
  });

  it('drops an ended night even while the held answer still carries it — the polls failing across dawn', async () => {
    // Codex, on #841: with every fetch since failing, what is in hand at 07:00 is the 02:00 answer.
    auroraStatusRef.current = { level: 'QUIET', currentNightDate: THURSDAY, currentNightEndsAt: FRIDAY_DAWN };
    vi.setSystemTime(new Date(FRIDAY_AFTER_DAWN));
    await renderMap(baseProps({ nights: RUNNING_THURSDAY }));

    expect(await nightIds()).toEqual([`night:${FRIDAY}`, `night:${SATURDAY}`]);
  });
});

describe('MapView — D-14: how a night ends while the reader is on it', () => {
  /** The map under App's clamp, on {@code night:THURSDAY}, picked from the Night list. */
  async function onThursdayNight(overrides = {}) {
    const onSelectDate = vi.fn();
    const props = baseProps({
      forecastDates: [THURSDAY, FRIDAY, SATURDAY], onSelectDate, nights: RUNNING_THURSDAY, ...overrides,
    });
    delete props.date;
    const result = await renderMap(props, MapUnderAppClamp);
    await switchSequence('night');
    await pick(await openWindowList(), `night:${THURSDAY}`);
    expect(onSelectDate).toHaveBeenCalledWith(THURSDAY, { isNight: true });
    return { props, result };
  }

  async function expectMovedOn() {
    expectPillNaming(/Tonight/);
    expect(optionIds(await openWindowList())).not.toContain(`night:${THURSDAY}`);
  }

  it.each([
    ['at 23:30 on Thursday, as "Tonight"', THURSDAY_LATE, /Tonight/],
    ['at 02:00 on Friday, as "Thu 13 night"', FRIDAY_SMALL_HOURS, /Thu 13 night/],
  ])('a night picked %s is handed to App, and App moves the map on at dawn', async (_, pickedAt, pillBefore) => {
    auroraStatusRef.current = { level: 'QUIET', currentNightDate: THURSDAY };
    vi.setSystemTime(new Date(pickedAt));
    const { props, result } = await onThursdayNight();
    expectPillNaming(pillBefore);

    auroraStatusRef.current = { level: 'QUIET', currentNightDate: FRIDAY };
    vi.setSystemTime(new Date(FRIDAY_AFTER_DAWN));
    await rerenderMap(result, props, 1, MapUnderAppClamp);

    // App refused the ended night and fell back to today, so the map is on Friday's night.
    await expectMovedOn();
  });

  it('moves the map on at dawn even when no status lands after it — the one from 02:00 is still in hand', async () => {
    // Every fetch since 02:00 failing: the status at 07:00 still names Thursday, and so do the held nights. The
    // served end has passed, which is enough. The rerender stands in for the clock boundary's own re-render.
    auroraStatusRef.current = { level: 'QUIET', currentNightDate: THURSDAY, currentNightEndsAt: FRIDAY_DAWN };
    vi.setSystemTime(new Date(FRIDAY_SMALL_HOURS));
    const { props, result } = await onThursdayNight();
    expectPillNaming(/Thu 13 night/);

    vi.setSystemTime(new Date(FRIDAY_AFTER_DAWN));
    await rerenderMap(result, props, 1, MapUnderAppClamp);

    await expectMovedOn();
  });

  it('keeps LITE on the night past UK midnight, and moves on at dawn', async () => {
    mockUseAuth.mockReturnValue({ role: 'LITE_USER' });
    auroraStatusRef.current = null;
    vi.setSystemTime(new Date(THURSDAY_LATE));
    const { props, result } = await onThursdayNight();
    expectPillNaming(/Tonight/);

    vi.setSystemTime(new Date(FRIDAY_JUST_AFTER_MIDNIGHT));
    await rerenderMap(result, props, 1, MapUnderAppClamp);
    expectPillNaming(/Thu 13 night/);

    vi.setSystemTime(new Date(FRIDAY_AFTER_DAWN));
    await rerenderMap(result, props, 2, MapUnderAppClamp);

    await expectMovedOn();
  });
});
