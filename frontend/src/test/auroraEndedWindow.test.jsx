import { describe, it, expect, vi, afterEach } from 'vitest';
import { useState } from 'react';
import { act, render, renderHook } from '@testing-library/react';
import { useMapNight } from '../hooks/useMapNight.js';
import { useAuroraAutoJump, useMapWindowResets, useMapWindowState } from '../hooks/useMapWindow.js';
import { getAuroraForecastAvailableDates } from '../api/auroraApi.js';

/**
 * What the map does when it is in aurora mode and the alert ends: whether it leaves, and where it lands. The four
 * hooks run here in the order `MapView` runs them, with a parent that holds the date as `App` does.
 */
const alert = vi.hoisted(() => ({ status: null, loading: false, astro: [] }));
vi.mock('../hooks/useAuroraStatus.js', () => ({ useAuroraStatus: () => ({ status: alert.status, loading: alert.loading }) }));
vi.mock('../hooks/useAuroraViewline.js', () => ({ useAuroraViewline: () => ({ viewline: null }) }));
vi.mock('../api/auroraApi.js', () => ({
  getAuroraForecastAvailableDates: vi.fn(),
  getAuroraLocations: () => Promise.resolve([]),
  getAuroraNights: () => Promise.resolve({ nights: [] }),
  getAuroraForecastResults: () => Promise.resolve([]),
}));
vi.mock('../api/astroApi.js', () => ({
  getAstroAvailableDates: () => Promise.resolve(alert.astro),
  getAstroConditions: () => Promise.resolve([]),
}));

const YESTERDAY = '2026-12-25';
const TODAY = '2026-12-26';
const TOMORROW = '2026-12-27';
const OLDER = '2026-12-23';
const LOCATIONS = [{
  name: 'Fixture', locationType: ['LANDSCAPE'],
  forecastsByDate: new Map([TODAY, TOMORROW].map((d) => [d, {
    sunrise: { solarEventTime: `${d}T08:25:00` }, sunset: { solarEventTime: `${d}T15:40:00` },
  }])),
}];
/** Each clock time, the night in progress then, and the window the map opens on then. */
const TIMES = [
  { at: '15:00', night: TODAY, opensOn: [TODAY, 'SUNSET'] },
  { at: '20:00', night: TODAY, opensOn: [TOMORROW, 'SUNRISE'] },
  { at: '00:30', night: YESTERDAY, opensOn: [TODAY, 'SUNSET'] },
  { at: '06:30', night: YESTERDAY, opensOn: [TODAY, 'SUNSET'] },
];

afterEach(() => { vi.useRealTimers(); alert.astro = []; });

/** Mounts the hooks at `at`, in aurora mode on `date`, with a live alert for `night`. */
async function mount({
  at = '15:00', night = TODAY, date = night, stored = [], dates = 'answered', role = 'PRO_USER', live = true,
  locations = LOCATIONS, forecastDates = [YESTERDAY, TODAY, TOMORROW], handler = true, answeredStatus = true,
} = {}) {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(`${TODAY}T${at}:00Z`));
  Object.assign(alert, {
    status: answeredStatus ? { level: 'MODERATE', active: live, currentNightDate: night } : null,
    loading: !answeredStatus,
  });
  const showUnrated = vi.fn();
  let answer;
  getAuroraForecastAvailableDates.mockReset().mockImplementation(() => new Promise((resolve, reject) => {
    answer = () => resolve(stored);
    if (dates === 'answered') answer();
    if (dates === 'failed') reject(new Error('offline'));
  }));
  const selected = vi.fn();
  const said = { current: null };
  const view = renderHook(() => {
    const [held, setHeld] = useState(date);
    const [onSelectDate] = useState(() => (handler ? (d, flags) => { selected(d, flags); setHeld(d); } : null));
    const window = useMapWindowState({ locations, date: held });
    const host = useMapNight({ role, eventType: window.eventType, nightDate: window.nightDate });
    useMapWindowResets({
      ...window, ...host, setShowUnrated: showUnrated, autoEventType: null, locations, date: held, forecastDates,
      onSelectDate, pendingTopicAnnounceRef: said,
    });
    useAuroraAutoJump({
      ...window, ...host, isAuroraMode: window.eventType === 'AURORA', date: held, onSelectDate,
    });
    return { ...window, date: held, moveTo: setHeld };
  });
  await act(async () => { view.result.current.setEventType('AURORA'); });
  const poll = async (status, change = () => {}) => {
    await act(async () => {
      alert.status = status;
      change(view.result.current);
      view.rerender();
    });
  };
  const endAlert = (change) => poll({ ...alert.status, level: 'QUIET', active: false }, change);
  const moveClock = (iso) => vi.setSystemTime(new Date(iso));
  const shows = () => [view.result.current.date, view.result.current.eventType];
  return { view, selected, said, shows, poll, endAlert, showUnrated, moveClock, answer: async () => { await act(async () => answer()); } };
}

describe('an alert ending while the map is in aurora mode', () => {
  const cases = TIMES.flatMap((time) => ['none', 'older', 'this night'].flatMap((kept) => (
    ['answered', 'unanswered', 'failed'].map((dates) => ({ ...time, kept, dates })))));

  it.each(cases)('$at, stored: $kept, dates list $dates', async ({ at, night, opensOn, kept, dates }) => {
    const stored = { none: [], older: [OLDER], 'this night': [OLDER, night] }[kept];
    const map = await mount({ at, night, stored, dates });
    expect(map.shows()).toEqual([night, 'AURORA']);

    await map.endAlert();

    const stays = dates === 'unanswered' || (dates === 'answered' && kept === 'this night');
    expect(map.shows()).toEqual(stays ? [night, 'AURORA'] : opensOn);
    if (!stays) expect(map.selected.mock.calls).toEqual([[opensOn[0], undefined]]);
    expect(map.view.result.current.userHasOverriddenEvent).toBe(false);
  });

  it('leaves once a slow dates list answers without the night on screen', async () => {
    const map = await mount({ stored: [OLDER], dates: 'unanswered' });
    await map.endAlert();
    await map.answer();
    expect(map.shows()).toEqual([TODAY, 'SUNSET']);
  });

  it('keeps a live alert on the calendar day after midnight with nothing stored', async () => {
    const map = await mount({ at: '00:30', night: YESTERDAY, date: TODAY });
    expect(map.shows()).toEqual([TODAY, 'AURORA']);
  });

  it('holds while the first status has not answered', async () => {
    const map = await mount({ answeredStatus: false, stored: [OLDER] });
    expect(map.shows()).toEqual([TODAY, 'AURORA']);
  });

  it.each([['nothing stored', []], ['an older night stored', [OLDER]]])(
    'leaves for the window the map would open on when a poll of a live alert is refused, with %s', async (_w, stored) => {
      const map = await mount({ stored });
      await map.poll(null);
      expect(map.shows()).toEqual([TODAY, 'SUNSET']);
    },
  );

  it('stays through a refused poll where tonight is stored', async () => {
    const map = await mount({ stored: [TODAY] });
    await map.poll(null);
    expect(map.shows()).toEqual([TODAY, 'AURORA']);
  });

  it('turns the unknown lens off and arms no forwarded date when it lands on the date already held', async () => {
    const map = await mount({ stored: [OLDER] });
    await map.endAlert();
    expect(map.shows()).toEqual([TODAY, 'SUNSET']);
    expect(map.showUnrated.mock.calls).toEqual([[false]]);
    expect(map.view.result.current.forwardedDateRef.current).toBeNull();
  });

  it('lets a Lite reader out at once, whose dates list is never asked for', async () => {
    const map = await mount({ role: 'LITE_USER', live: false });
    expect(map.view.result.current.eventType).toBe('SUNSET');
  });

  it('goes to the current night’s stored run, not away, when the list lands on another date', async () => {
    const map = await mount({ at: '00:30', night: YESTERDAY, date: TODAY, stored: [YESTERDAY], dates: 'unanswered' });
    await map.endAlert();
    await map.answer();
    expect(map.shows()).toEqual([YESTERDAY, 'AURORA']);
    expect(map.selected.mock.calls).toEqual([[YESTERDAY, { isNight: true }]]);
  });

  it('keeps the date something else chose in the same moment', async () => {
    const map = await mount({ stored: [OLDER, TODAY] });
    await map.endAlert((window) => window.moveTo(TOMORROW));
    expect(map.shows()).toEqual([TOMORROW, 'SUNSET']);
    expect(map.selected).not.toHaveBeenCalled();
  });

  it('takes sunset, not the astro night, on a map with solar rows where something else moved the date', async () => {
    alert.astro = [TOMORROW];
    const map = await mount({ stored: [OLDER] });
    await map.endAlert((window) => window.moveTo(TOMORROW));
    expect(map.shows()).toEqual([TOMORROW, 'SUNSET']);
  });

  it('drops a night it had kept, and lands from the clock', async () => {
    const map = await mount({ stored: [OLDER] });
    await act(async () => { map.view.result.current.setLocalNightDate('2026-12-30'); });
    await map.endAlert();
    expect(map.view.result.current.localNightDate).toBeNull();
    expect(map.shows()).toEqual([TODAY, 'SUNSET']);
  });

  it.each([
    ['no forecast names a next window', { locations: [] }],
    ['the parent has no forecast for the next window’s date', { forecastDates: [TODAY] }],
    ['there is no date handler', { handler: false }],
  ])('stays on its own date, on sunset, when %s', async (_why, over) => {
    const map = await mount({ at: '20:00', ...over });
    await map.endAlert();
    expect(map.shows()).toEqual([TODAY, 'SUNSET']);
    expect(map.selected).not.toHaveBeenCalled();
  });

  it.each([
    ['AURORA', 'a stored run', [OLDER, YESTERDAY, TODAY], [TODAY, 'AURORA', TODAY]],
    ['AURORA', 'no stored run', [OLDER, YESTERDAY], [TODAY, 'SUNSET', TODAY]],
    ['ASTRO', 'a stored run', [OLDER, YESTERDAY, TODAY], [TODAY, 'ASTRO', TODAY]],
    ['ASTRO', 'no stored run', [OLDER, YESTERDAY], [TODAY, 'ASTRO', TODAY]],
  ])('after a kept %s night ends at dawn, with %s for tonight, lands without choosing a date', async (
    kind, _run, stored, lands,
  ) => {
    const map = await mount({ at: '00:30', night: YESTERDAY, date: TODAY, stored, live: false });
    await act(async () => {
      map.view.result.current.moveTo(TODAY);
      map.view.result.current.setEventType(kind);
      map.view.result.current.setLocalNightDate(YESTERDAY);
    });
    map.selected.mockClear();
    map.moveClock(`${TODAY}T08:00:00Z`);
    await map.poll({ level: 'QUIET', active: false, currentNightDate: TODAY });

    expect([...map.shows(), map.view.result.current.nightDate]).toEqual(lands);
    expect(map.selected).not.toHaveBeenCalled();
  });

  it.each([
    ['tonight’s astro night stored', [TODAY], 'ASTRO'],
    ['only another date’s astro night stored', [TOMORROW], 'SUNSET'],
  ])('on a map of hides only, with %s, lands on %s', async (_what, astro, lands) => {
    alert.astro = astro;
    const hides = [{
      name: 'Hide', locationType: ['WILDLIFE'],
      forecastsByDate: new Map([TODAY, TOMORROW].map((d) => [d, { sunrise: null, sunset: null, hourly: [{}] }])),
    }];
    const map = await mount({ locations: hides, stored: [OLDER] });
    await map.endAlert();
    expect(map.shows()).toEqual([TODAY, lands]);
  });
});

describe('the frame between an alert ending and the map leaving aurora mode', () => {
  /** The pill says "No forecast" exactly while the mode is aurora and can no longer be. */
  function Pill({ flip }) {
    const [held, setHeld] = useState(TODAY);
    const [, setPolls] = useState(0);
    const window = useMapWindowState({ locations: LOCATIONS, date: held });
    const host = useMapNight({ role: 'PRO_USER', eventType: window.eventType, nightDate: window.nightDate });
    useMapWindowResets({
      ...window, ...host, setShowUnrated: () => {}, autoEventType: null, locations: LOCATIONS, date: held,
      forecastDates: [TODAY, TOMORROW], onSelectDate: setHeld, pendingTopicAnnounceRef: { current: null },
    });
    flip.enter = () => window.setEventType('AURORA');
    flip.poll = () => setPolls((n) => n + 1);
    return <span>{window.eventType === 'AURORA' && !host.auroraAvailable ? 'No forecast' : window.eventType}</span>;
  }

  it('is never painted: the leaving happens before the page yields', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(`${TODAY}T15:00:00Z`));
    const live = { level: 'MODERATE', active: true, currentNightDate: TODAY };
    Object.assign(alert, { status: live, loading: false });
    getAuroraForecastAvailableDates.mockReset().mockResolvedValue([]);
    const flip = {};
    const { container } = render(<Pill flip={flip} />);
    await act(async () => {});
    await act(async () => { flip.enter(); });
    expect(container.textContent).toBe('AURORA');

    // Outside `act`, which would flush every effect at once: an observer is told between tasks, as a paint would be.
    const seen = [];
    const observer = new MutationObserver(() => { seen.push(container.textContent); });
    observer.observe(container, { subtree: true, childList: true, characterData: true });
    globalThis.IS_REACT_ACT_ENVIRONMENT = false;
    try {
      alert.status = { ...live, level: 'QUIET', active: false };
      setTimeout(() => flip.poll(), 0);
      await new Promise((resolve) => { setTimeout(resolve, 100); });
    } finally {
      observer.disconnect();
      globalThis.IS_REACT_ACT_ENVIRONMENT = true;
    }

    expect(container.textContent).toBe('SUNSET');
    expect(seen).not.toContain('No forecast');
  });
});

describe('what is said about a move no reader asked for', () => {
  const ENDED = 'The aurora alert has ended: now showing';

  it.each([
    ['before dawn', '20:00', 'sunrise'],
    ['in the afternoon', '15:00', 'sunset'],
  ])('names the window an ended alert lands on, %s', async (_when, at, shown) => {
    const map = await mount({ at });

    await map.endAlert();

    expect(map.said.current).toBe(`${ENDED} ${shown}.`);
  });

  it('says nothing where no alert was ever running: a stored night left for another date', async () => {
    const map = await mount({ live: false, stored: [TODAY] });
    expect(map.shows()).toEqual([TODAY, 'AURORA']);

    await act(async () => { map.view.result.current.moveTo(TOMORROW); });

    expect(map.view.result.current.eventType).not.toBe('AURORA');
    expect(map.said.current).toBeNull();
  });

  it('says nothing where aurora mode opens with nothing standing', async () => {
    const map = await mount({ live: false });

    expect(map.view.result.current.eventType).not.toBe('AURORA');
    expect(map.said.current).toBeNull();
  });

  it('says nothing where the date moved as the alert ended: the reader, or a door, chose it', async () => {
    const map = await mount();

    await map.endAlert((window) => window.moveTo(TOMORROW));

    expect(map.view.result.current.eventType).not.toBe('AURORA');
    expect(map.said.current).toBeNull();
  });

  it('forgets an alert seen in an earlier visit to aurora mode', async () => {
    const map = await mount({ stored: [TODAY] });
    await act(async () => { map.view.result.current.setEventType('SUNSET'); });
    await map.endAlert();
    await act(async () => { map.view.result.current.setEventType('AURORA'); });

    await act(async () => { map.view.result.current.moveTo(TOMORROW); });

    expect(map.said.current).toBeNull();
  });
});
