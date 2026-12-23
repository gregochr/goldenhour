/**
 * The Map's two wall-clock timers and the High-water expiry hand-off (mapview-split-plan.md section 5, step M0). No
 * other suite noticed when a timer stopped re-arming, stopped checking in slices or stopped listening for the tab, or
 * when expiry stopped telling the app which day it had moved to.
 *
 * <p>What breaks if these fail: a High-water row that has ended stays offered after a second one, a machine's sleep or
 * a hidden tab; or the Map moves to a later day while the app stays on the old one.
 */
import {
  describe, it, expect, vi,
} from 'vitest';
import { act, fireEvent, screen } from '@testing-library/react';
import './mapViewMocks.jsx';
import { installGlanceHooks } from './mapViewGlanceHarness.jsx';
import { heatProp, TODAY, TOMORROW } from './mapViewGlanceFixtures.js';
import { FRIDAY_HW } from './bigSeasFixtures.js';
import { windowKey } from '../utils/windowKeys.js';

const { renderMap } = installGlanceHooks();

const LATER = '2026-01-17';
/** The longer of the two timers' slices, with room: a check is due within it. */
const ONE_SLICE = 61 * 1000;

const highWater = (date, endsAt) => ({
  ...FRIDAY_HW,
  date,
  windowStart: `${date}T10:30:00`,
  windowEnd: `${date}T${endsAt}:00`,
  hwTime: `${date}T11:40:00`,
  daylightStart: `${date}T08:00:00`,
  daylightEnd: `${date}T16:30:00`,
});
const BIG_SEAS = [highWater(TOMORROW, '13:00'), highWater(LATER, '14:00')];
const idOf = (date) => `hw:${date}:HIGH_WATER`;

const solar = (date, targetType) => ({
  key: windowKey(date, targetType), date, targetType, label: targetType, time: '16:12', bestRating: 4, conf: 1,
});

/** Fakes the timers too, and puts the clock an hour before tomorrow's high water ends. */
function fakeClock() {
  vi.useRealTimers();
  vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
  vi.setSystemTime(new Date(`${TOMORROW}T12:00:00Z`));
}
const advance = (ms) => act(async () => { vi.advanceTimersByTime(ms); });
/** The clock moves with no timer running, as it does while a machine sleeps. */
const sleepUntil = (iso) => vi.setSystemTime(new Date(iso));

const openWeek = () => fireEvent.click(screen.getByTestId('wf-win-pill'));
const offered = () => screen.getAllByTestId('wf-win-row').map((r) => r.getAttribute('data-ev-id'))
  .filter((id) => id.startsWith('hw:'));

async function openOnTomorrow(props = {}) {
  const onSelectDate = vi.fn();
  const view = await renderMap({
    date: TOMORROW,
    forecastDates: [TODAY, TOMORROW, LATER],
    autoEventType: 'SUNRISE',
    bigSeas: BIG_SEAS,
    onSelectDate,
    ...props,
  });
  openWeek();
  return { view, onSelectDate };
}

async function choose(id) {
  await act(async () => {
    fireEvent.click(screen.getAllByTestId('wf-win-row').find((r) => r.getAttribute('data-ev-id') === id));
  });
}

describe('the rows that drop as their windows end', () => {
  it('drops a second High-water row after the first', async () => {
    fakeClock();
    await openOnTomorrow();
    expect(offered()).toEqual([idOf(TOMORROW), idOf(LATER)]);
    // Past the first slice, so what is waiting now is a re-armed timer.
    await advance(ONE_SLICE);

    sleepUntil(`${TOMORROW}T13:00:30Z`);
    await advance(ONE_SLICE);
    expect(offered()).toEqual([idOf(LATER)]);

    sleepUntil(`${LATER}T14:00:30Z`);
    await advance(ONE_SLICE);
    expect(offered()).toEqual([]);
  });

  it('drops it as soon as a sleeping tab is shown again, with no timer run', async () => {
    fakeClock();
    await openOnTomorrow();
    sleepUntil(`${TOMORROW}T13:00:30Z`);

    await act(async () => { document.dispatchEvent(new Event('visibilitychange')); });

    expect(offered()).toEqual([idOf(LATER)]);
  });
});

describe('the selected High-water row ending', () => {
  it('is noticed within one slice of the machine waking, not after the whole wait', async () => {
    fakeClock();
    await openOnTomorrow();
    await choose(idOf(TOMORROW));
    await advance(ONE_SLICE);
    expect(screen.getByTestId('wf-win-pill')).toHaveTextContent('High water');

    sleepUntil(`${TOMORROW}T13:00:30Z`);
    await advance(ONE_SLICE);

    expect(screen.getByTestId('wf-win-pill')).not.toHaveTextContent('High water');
  });

  it('tells the app the new day when the next window is on a later one', async () => {
    fakeClock();
    const heat = { ...heatProp(), windows: [solar(TOMORROW, 'SUNRISE'), solar(LATER, 'SUNSET')] };
    const { onSelectDate } = await openOnTomorrow({ heat, forecastDates: [TODAY, LATER] });
    await choose(idOf(TOMORROW));
    onSelectDate.mockClear();

    await advance(61 * 60 * 1000);

    expect(onSelectDate).toHaveBeenCalledWith(LATER, { isNight: false });
  });
});
