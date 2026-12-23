/**
 * The time a window prints (docs/engineering/ux-findings-plan.md F1): the reader's base, else the card's named best
 * place's own, else the served (earliest) one.
 *
 * <p>What breaks if these fail: a card and the map print different minutes for one window again; home's minute prints
 * under an away origin; a card flips from one minute to another as the light arrives.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { baseTimeFor, windowTime, withBaseTimes } from '../utils/baseLight.js';
import { buildWindowCards } from '../utils/windowFirstCards.js';
import { buildHeatStripCards } from '../utils/windowFirstStrip.js';
import { buildLocationSheet, buildSlotIndex } from '../utils/locationSheet.js';
import { buildPlanConflict } from '../utils/planConflicts.js';
import { buildSearchGroups } from '../utils/planSearch.js';
import { buildWatchedLanes } from '../utils/watchedDates.js';
import { isEventTimePast } from '../utils/briefingDisplay.js';

const TODAY = '2026-01-15';
const TOMORROW = '2026-01-16';
// January: UTC is UK time. Served (earliest anywhere) 08:18, the best place 08:33, the base 08:28.
const SERVED_ISO = `${TODAY}T08:18:00`;
const BEST_ISO = `${TODAY}T08:33:00`;
const LIGHT = { label: 'Home', days: [{ date: TODAY, sunrise: '08:28', sunset: '16:14' }] };
const SETTLED = { light: LIGHT, pending: false };

const EVENTS = [{ date: TODAY, targetType: 'SUNRISE' }];
const slot = (id, name, iso, rating) => ({
  locationId: id, locationName: name, solarEventTime: iso, claudeRating: rating,
});
const daysOf = ({ rating = 4, eventTime = SERVED_ISO } = {}) => [{
  date: TODAY,
  eventSummaries: [{
    targetType: 'SUNRISE',
    window: { verdict: 'WORTH_IT', badges: [], eventTime },
    unregioned: [],
    regions: [{
      regionName: 'North', slots: [slot(1, 'Angel', SERVED_ISO, 2), slot(2, 'Thrunton Wood', BEST_ISO, rating)],
    }],
  }],
}];

const cardFor = (base, options, travel = new Set()) => buildWindowCards(
  EVENTS, daysOf(options), TODAY, TOMORROW, travel, new Map(), { limitMinutes: null, base },
)[0];

afterEach(() => vi.useRealTimers());

describe('a shaped Lite card', () => {
  // The earliest and highest-rated place is outside the reader's sub-regions, so it is never the card's best place.
  const days = [{
    date: TODAY,
    eventSummaries: [{
      targetType: 'SUNRISE',
      window: { verdict: 'WORTH_IT', badges: [], eventTime: SERVED_ISO },
      unregioned: [],
      regions: [{
        regionName: 'North',
        slots: [
          { ...slot(1, 'Angel', SERVED_ISO, null), gated: true },
          slot(2, 'Thrunton Wood', BEST_ISO, 4),
        ],
      }],
    }],
  }];
  const liteCard = (base) => buildWindowCards(
    EVENTS, days, TODAY, TOMORROW, new Set(), new Map(),
    { limitMinutes: null, allowedIds: new Set([2]), locations: [], base },
  )[0];

  it('prints the base\'s time, and with no postcode its own best place\'s', () => {
    expect(liteCard(SETTLED).time).toBe('08:28');
    expect(liteCard({ light: null, pending: false }).time).toBe('08:33');
    expect(liteCard({ light: null, pending: false }).bestReach.locationName).toBe('Thrunton Wood');
  });
});

describe('the plan-conflict line', () => {
  const line = (base) => buildPlanConflict({
    cards: buildWindowCards(
      EVENTS, daysOf(), TODAY, TOMORROW, new Set(), new Map(), { limitMinutes: null, minRating: 5, base },
    ), tierId: 'any', limitMinutes: null, floorId: '5', minRating: 5,
  }).line;

  it('names the window with the base\'s time', () => {
    expect(line(SETTLED).announce).toContain('08:28');
  });

  it('names the window with no time, and no "undefined", while the light loads', () => {
    const { announce, text } = line({ light: undefined, pending: true });
    expect(`${announce} ${text}`).not.toMatch(/\d\d:\d\d|undefined/);
  });
});

describe('the location sheet\'s own time', () => {
  const windows = () => buildHeatStripCards(EVENTS, [cardFor(SETTLED)], new Set(), daysOf(), TODAY);

  it('is the place\'s own slot time where the base\'s differs', () => {
    const sheet = buildLocationSheet({ id: 2, name: 'Thrunton Wood' }, windows(), {
      slotIndex: buildSlotIndex(daysOf()), todayStr: TODAY,
    });
    expect(windows()[0].time).toBe('08:28');
    expect(sheet.rows[0].time).toBe('08:33');
  });

  it('is empty, never the base\'s, for a window with no instant at all', () => {
    const [cell] = windows();
    const sheet = buildLocationSheet({ id: 2, name: 'Thrunton Wood' }, [{ ...cell, eventIso: null }], {
      todayStr: TODAY,
    });
    expect(sheet.rows[0].time).toBe('');
  });
});

describe('baseTimeFor', () => {
  it('looks the time up by date and event', () => {
    expect(baseTimeFor(LIGHT, TODAY, 'SUNRISE')).toBe('08:28');
    expect(baseTimeFor(LIGHT, TODAY, 'SUNSET')).toBe('16:14');
  });

  it.each([
    ['no light', undefined, TODAY, 'SUNRISE'],
    ['no home saved', null, TODAY, 'SUNRISE'],
    ['a body without days', { sunrise: '08:00' }, TODAY, 'SUNRISE'],
    ['a date outside the days', LIGHT, '2025-06-01', 'SUNRISE'],
    ['a kind that is neither', LIGHT, TODAY, 'ASTRO'],
    ['a malformed value', { days: [{ date: TODAY, sunrise: '8:28am' }] }, TODAY, 'SUNRISE'],
    ['a missing value', { days: [{ date: TODAY }] }, TODAY, 'SUNRISE'],
  ])('is null for %s', (_name, light, date, type) => {
    expect(baseTimeFor(light, date, type)).toBeNull();
  });
});

describe('windowTime', () => {
  it('takes the base, then the best place, then the served time', () => {
    expect(windowTime(SETTLED, TODAY, 'SUNRISE', BEST_ISO, SERVED_ISO)).toBe('08:28');
    expect(windowTime({ light: null, pending: false }, TODAY, 'SUNRISE', BEST_ISO, SERVED_ISO)).toBe('08:33');
    expect(windowTime(undefined, TODAY, 'SUNRISE', null, SERVED_ISO)).toBe('08:18');
    expect(windowTime(undefined, TODAY, 'SUNRISE', null, null)).toBe('');
  });

  it('is blank while the light loads, whatever else is known', () => {
    expect(windowTime({ light: LIGHT, pending: true }, TODAY, 'SUNRISE', BEST_ISO, SERVED_ISO)).toBe('');
  });
});

describe('the card\'s time', () => {
  it('is the base\'s minute, not the earliest of any place nor the best place\'s own', () => {
    const card = cardFor(SETTLED);
    expect(card.time).toBe('08:28');
    expect(card.bestReach.locationName).toBe('Thrunton Wood');
  });

  it('is the named best place\'s own time with no base, and after the light failed', () => {
    expect(cardFor({ light: null, pending: false }).time).toBe('08:33');
    expect(cardFor({ light: undefined, pending: false }).time).toBe('08:33');
    expect(cardFor(undefined).time).toBe('08:33');
  });

  it('is the served time where no best place is named', () => {
    expect(cardFor({ light: null, pending: false }, { rating: null }).time).toBe('08:18');
  });

  it('is blank while the light loads', () => {
    expect(cardFor({ light: undefined, pending: true }).time).toBe('');
  });

  it('leaves the served instant alone, so whether a window is over does not move', () => {
    // A base 15 minutes after the earliest place: the card prints it, and expiry still reads 08:18's instant.
    const later = { light: { days: [{ date: TODAY, sunrise: '08:33', sunset: '16:14' }] }, pending: false };
    const card = cardFor(later);
    expect(card.time).toBe('08:33');
    // 08:55: past the served 08:18 and its half hour, not yet past the base's 08:33 and its half hour.
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(`${TODAY}T08:55:00Z`));
    expect(isEventTimePast(card.eventIso)).toBe(true);
  });
});

describe('everything that repeats the card', () => {
  const strip = (base) => buildHeatStripCards(EVENTS, [cardFor(base)], new Set(), daysOf(), TODAY);
  const windowRow = (base, query) => buildSearchGroups(query, { windows: strip(base) })
    .find((group) => group.id === 'windows')?.rows[0];

  it('Find prints and matches the card\'s time, and drops it (never "undefined") while loading', () => {
    expect(windowRow(SETTLED, '08:28').sub.startsWith('08:28')).toBe(true);
    const loading = windowRow({ light: undefined, pending: true }, '');
    expect(loading.sub).not.toMatch(/\d\d:\d\d|undefined|^ ·/);
  });

  it('the watched lane\'s plan carries the card\'s time', () => {
    const [cell] = strip(SETTLED);
    const lanes = buildWatchedLanes({
      dates: [{ key: `king-tide:${TODAY}` }],
      entries: [{
        id: `king-tide:${TODAY}:${TODAY}`, type: 'king-tide', family: 'coastal', title: 'King tide',
        startDate: TODAY, endDate: TODAY, coincidence: [],
      }],
      windows: [{ ...cell, tide: { lightAlignment: 'HW' } }],
      hotTopics: [],
      todayStr: TODAY,
    });
    expect(lanes[0].plan.event).toBe('sunrise 08:28');
  });

  it('the location sheet keeps the place\'s own time, and the served one as its last resort', () => {
    const windows = strip(SETTLED);
    const own = buildLocationSheet({ id: 2, name: 'Thrunton Wood' }, windows, {
      slotIndex: null, scoreIndex: null, todayStr: TODAY,
    });
    // No slot or score index: the last resort is the served instant, never the base's 08:28.
    expect(own.rows[0].time).toBe('08:18');
  });
});

describe('away cells of the strip', () => {
  const awayDays = daysOf();
  const cells = buildHeatStripCards(EVENTS, [], new Set([TODAY]), awayDays, TODAY);

  it('takes the base\'s time, and keeps the served instant for the sheet', () => {
    const [cell] = withBaseTimes(cells, SETTLED);
    expect(cell.time).toBe('08:28');
    expect(cell.awayEventIso).toBe(SERVED_ISO);
    expect(buildLocationSheet({ id: 2, name: 'Thrunton Wood' }, [cell], { todayStr: TODAY }).rows[0].time)
      .toBe('08:18');
  });

  it('is blank while loading and keeps its served time with no base', () => {
    expect(withBaseTimes(cells, { light: undefined, pending: true })[0].time).toBe('');
    expect(withBaseTimes(cells, { light: null, pending: false })[0]).toBe(cells[0]);
  });

  it('leaves a forecast cell as the same object', () => {
    const live = buildHeatStripCards(EVENTS, [cardFor(SETTLED)], new Set(), awayDays, TODAY);
    expect(withBaseTimes(live, SETTLED)[0]).toBe(live[0]);
  });
});
