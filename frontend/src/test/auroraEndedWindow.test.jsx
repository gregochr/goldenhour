import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { useState } from 'react';
import { act, render, renderHook } from '@testing-library/react';
import { useBriefingNights } from '../hooks/useNights.js';
import { useMapWindowResets, useMapWindowState } from '../hooks/useMapWindow.js';
import { useNightChoices, useNightNav, useNightSequence } from '../hooks/useNightNav.js';
import { servedRunningNight } from '../utils/mapSequences.js';
import { ukDateStr } from '../utils/mapDates.js';
import { getNights } from '../api/nightsApi.js';
import { auroraBlock, night, readyNights } from './nightFixtures.js';

/**
 * What the map does when it shows the aurora layer and the night stops having one: it moves to dark sky on the SAME
 * night, says so where an alert had been running, and never chooses a date. The hooks run here in the order `MapView`
 * runs them, with a parent that holds the date as `App` does, and the served nights come from the real fetch hook.
 */
const alert = vi.hoisted(() => ({ status: null }));
vi.mock('../hooks/useAuroraStatus.js', () => ({ useAuroraStatus: () => ({ status: alert.status }) }));
vi.mock('../api/nightsApi.js', () => ({ getNights: vi.fn() }));

const YESTERDAY = '2026-12-25';
const TODAY = '2026-12-26';
const TOMORROW = '2026-12-27';
const DAWN = `${TODAY}T07:00:00Z`;
const LOCATIONS = [{
  name: 'Fixture', locationType: ['LANDSCAPE'],
  forecastsByDate: new Map([TODAY, TOMORROW].map((d) => [d, {
    sunrise: { solarEventTime: `${d}T08:25:00` }, sunset: { solarEventTime: `${d}T15:40:00` },
  }])),
}];
/** Each clock time and the night in progress then. */
const TIMES = [
  { at: '15:00', running: TODAY },
  { at: '20:00', running: TODAY },
  { at: '00:30', running: YESTERDAY },
  { at: '06:30', running: YESTERDAY },
];
const ENDED = 'The aurora alert has ended: now showing dark sky.';

beforeEach(() => { getNights.mockReset(); });
afterEach(() => { vi.useRealTimers(); });

/** The served answer: the running night first, then the next, with aurora on the nights named. */
function answer({ running, aurora }) {
  const dates = running === YESTERDAY ? [YESTERDAY, TODAY, TOMORROW] : [TODAY, TOMORROW];
  return {
    nights: dates.map((d) => night(d, { aurora: aurora.includes(d) ? auroraBlock() : null })),
    currentNightEndsAt: running === YESTERDAY ? DAWN : null,
  };
}

/** Mounts the hooks at `at`, on the aurora layer of `date`, with aurora served on the nights named. */
async function mount({
  at = '15:00', running = TODAY, date = running, aurora = [running], live = true,
} = {}) {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(`${TODAY}T${at}:00Z`));
  alert.status = { level: 'MODERATE', active: live, currentNightDate: running };
  getNights.mockResolvedValue(answer({ running, aurora }));
  const selected = vi.fn();
  const said = { current: null };
  const view = renderHook(() => {
    const [held, setHeld] = useState(date);
    const [onSelectDate] = useState(() => (d, flags) => { selected(d, flags); setHeld(d); });
    const nights = useBriefingNights(null, null);
    const choices = useNightChoices();
    const window = useMapWindowState({
      locations: LOCATIONS, date: held, served: servedRunningNight(nights.data),
      nightsReady: nights.status === 'ready',
    });
    const sequence = useNightSequence({
      nights, interests: null, choices, eventType: window.eventType, nightDate: window.nightDate,
      mapTodayStr: ukDateStr(), forecastDates: [YESTERDAY, TODAY, TOMORROW],
    });
    useMapWindowResets({ ...window, autoEventType: null });
    useNightNav({
      allRows: [], modeRows: [], activeRow: null, activeIndex: -1, eventType: window.eventType,
      nightDate: window.nightDate, date: held, sequence, choices, interests: null, selectRow: () => {},
      setEventType: window.setEventType, setLocalNightDate: window.setLocalNightDate,
      setUserHasOverriddenEvent: window.setUserHasOverriddenEvent, onSelectDate, mapScreen: null,
      autoEventType: null, pendingTopicAnnounceRef: said,
    });
    return { ...window, date: held, moveTo: setHeld, ready: nights.status === 'ready' };
  });
  await act(async () => { view.result.current.setEventType('AURORA'); });
  /** A new alert status asks the nights again, and the answer is what the next reply serves. */
  const poll = async (status, next = {}, change = () => {}) => {
    getNights.mockResolvedValue(answer({ running, aurora, ...next }));
    await act(async () => {
      alert.status = status;
      change(view.result.current);
      view.rerender();
    });
  };
  const endAlert = (change, next = { aurora: [] }) => poll({ ...alert.status, level: 'QUIET', active: false }, next, change);
  const moveClock = (iso) => vi.setSystemTime(new Date(iso));
  const shows = () => [view.result.current.date, view.result.current.eventType];
  return { view, selected, said, shows, poll, endAlert, moveClock };
}

describe('an alert ending while the map shows aurora', () => {
  it.each(TIMES)('$at: moves to dark sky on the same night, and chooses no date', async ({ at, running }) => {
    const map = await mount({ at, running });
    expect(map.shows()).toEqual([running, 'AURORA']);

    await map.endAlert();

    expect(map.shows()).toEqual([running, 'ASTRO']);
    expect(map.view.result.current.nightDate).toBe(running);
    expect(map.selected).not.toHaveBeenCalled();
    expect(map.view.result.current.userHasOverriddenEvent).toBe(false);
    expect(map.said.current).toBe(ENDED);
  });

  it('stays on aurora while the night is still served one', async () => {
    const map = await mount();
    await map.endAlert(undefined, { aurora: [TODAY] });
    expect(map.shows()).toEqual([TODAY, 'AURORA']);
    expect(map.said.current).toBeNull();
  });

  it('holds while the served nights have not answered', async () => {
    getNights.mockImplementation(() => new Promise(() => {}));
    vi.useFakeTimers({ toFake: ['Date'] });
    alert.status = null;
    const said = { current: null };
    const view = renderHook(() => {
      const nights = useBriefingNights(null, null);
      const choices = useNightChoices();
      const window = useMapWindowState({ locations: LOCATIONS, date: TODAY });
      const sequence = useNightSequence({
        nights, interests: null, choices, eventType: window.eventType, nightDate: window.nightDate,
        mapTodayStr: TODAY, forecastDates: [TODAY],
      });
      useNightNav({
        allRows: [], modeRows: [], activeRow: null, activeIndex: -1, eventType: window.eventType,
        nightDate: window.nightDate, date: TODAY, sequence, choices, interests: null, selectRow: () => {},
        setEventType: window.setEventType, setLocalNightDate: window.setLocalNightDate,
        setUserHasOverriddenEvent: window.setUserHasOverriddenEvent, mapScreen: null, autoEventType: null,
        pendingTopicAnnounceRef: said,
      });
      return window;
    });
    await act(async () => { view.result.current.setEventType('AURORA'); });

    expect(view.result.current.eventType).toBe('AURORA');
    expect(said.current).toBeNull();
  });

  it('keeps a night it had kept local, on dark sky', async () => {
    const map = await mount({ aurora: [TODAY, TOMORROW] });
    await act(async () => { map.view.result.current.setLocalNightDate(TOMORROW); });
    await map.endAlert();
    expect(map.view.result.current.localNightDate).toBe(TOMORROW);
    expect(map.view.result.current.eventType).toBe('ASTRO');
  });

  it.each([
    ['AURORA', 'aurora served for tonight', [YESTERDAY, TODAY], [TODAY, 'AURORA', TODAY]],
    ['AURORA', 'none for tonight', [YESTERDAY], [TODAY, 'ASTRO', TODAY]],
    ['ASTRO', 'aurora served for tonight', [YESTERDAY, TODAY], [TODAY, 'ASTRO', TODAY]],
    ['ASTRO', 'none for tonight', [YESTERDAY], [TODAY, 'ASTRO', TODAY]],
  ])('after a kept %s night ends at dawn, with %s, lands without choosing a date', async (
    kind, _served, aurora, lands,
  ) => {
    const map = await mount({ at: '00:30', running: YESTERDAY, date: TODAY, aurora, live: false });
    await act(async () => {
      map.view.result.current.setEventType(kind);
      map.view.result.current.setLocalNightDate(YESTERDAY);
    });
    map.selected.mockClear();
    map.moveClock(`${TODAY}T08:00:00Z`);
    await map.poll({ level: 'QUIET', active: false, currentNightDate: TODAY });

    expect([...map.shows(), map.view.result.current.nightDate]).toEqual(lands);
    expect(map.selected).not.toHaveBeenCalled();
  });
});

describe('the frame between an alert ending and the map leaving the aurora layer', () => {
  /** The pill says "No forecast" exactly while the layer is aurora and the night has no aurora block. */
  function Pill({ flip }) {
    const [nights, setNights] = useState(() => readyNights([night(TODAY, { aurora: auroraBlock() })]));
    const choices = useNightChoices();
    const window = useMapWindowState({ locations: LOCATIONS, date: TODAY });
    const sequence = useNightSequence({
      nights, interests: null, choices, eventType: window.eventType, nightDate: window.nightDate,
      mapTodayStr: TODAY, forecastDates: [TODAY, TOMORROW],
    });
    useNightNav({
      allRows: [], modeRows: [], activeRow: null, activeIndex: -1, eventType: window.eventType,
      nightDate: window.nightDate, date: TODAY, sequence, choices, interests: null, selectRow: () => {},
      setEventType: window.setEventType, setLocalNightDate: window.setLocalNightDate,
      setUserHasOverriddenEvent: window.setUserHasOverriddenEvent, mapScreen: null, autoEventType: null,
      pendingTopicAnnounceRef: { current: null },
    });
    flip.enter = () => window.setEventType('AURORA');
    flip.end = () => setNights(readyNights([night(TODAY)]));
    const noAurora = window.eventType === 'AURORA' && sequence.onScreen && !sequence.onScreen.aurora;
    return <span>{noAurora ? 'No forecast' : window.eventType}</span>;
  }

  it('is never painted: the leaving happens before the page yields', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(`${TODAY}T15:00:00Z`));
    alert.status = { level: 'MODERATE', active: true, currentNightDate: TODAY };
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
      setTimeout(() => flip.end(), 0);
      await new Promise((resolve) => { setTimeout(resolve, 100); });
    } finally {
      observer.disconnect();
      globalThis.IS_REACT_ACT_ENVIRONMENT = true;
    }

    expect(container.textContent).toBe('ASTRO');
    expect(seen).not.toContain('No forecast');
  });
});

describe('what is said about a move no reader asked for', () => {
  it('says nothing where no alert was ever running: aurora asked for on a night without one', async () => {
    // A LITE reader's nights carry no aurora block, and nor does a door or Ask asking for one never served.
    const map = await mount({ live: false, aurora: [] });

    expect(map.shows()).toEqual([TODAY, 'ASTRO']);
    expect(map.said.current).toBeNull();
  });

  it('says nothing where the date moved as the alert ended: the reader, or a door, chose it', async () => {
    const map = await mount();

    await map.endAlert((window) => window.moveTo(TOMORROW));

    expect(map.shows()).toEqual([TOMORROW, 'ASTRO']);
    expect(map.said.current).toBeNull();
  });

  it('forgets an alert seen in an earlier visit to the aurora layer', async () => {
    const map = await mount();
    await act(async () => { map.view.result.current.setEventType('SUNSET'); });
    await map.endAlert();

    await act(async () => { map.view.result.current.setEventType('AURORA'); });

    expect(map.shows()).toEqual([TODAY, 'ASTRO']);
    expect(map.said.current).toBeNull();
  });
});
