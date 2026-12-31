/**
 * Tests for `utils/mapEvents.js` — the Map tab's Sun list (map-tab-v2-plan.md §3 P6), and how the
 * served nights of `utils/mapSequences.js` sit beside it (night-nav-plan.md "Client model (B0)").
 *
 * Covers: chronological ordering with night-after-sunset, D-13 beyond-briefing solar rows, the
 * forwarding rule, the served-figure discipline (neither solar nor night rows re-derive a rating),
 * and the empty-briefing degrade.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  buildMapEvents, findEvIndex, isForwardableRow, nightLabel, EVENT_KIND, solarRowPredicate, pastWindowBest,
  anySolarRow,
} from '../utils/mapEvents.js';
import { mergeSequences, nightRows } from '../utils/mapSequences.js';
import { auroraBlock, darkSkyBlock, night } from './nightFixtures.js';
import { ukDateStr, ukDateStrOffset, resolveMapDate } from '../utils/mapDates.js';
import { windowKey } from '../utils/windowKeys.js';
import { buildHeatSpots } from '../utils/heatSpots.js';
import { titleDateOf } from '../utils/dayNames.js';
import { setRewind } from '../utils/rewind.js';

const TODAY = '2026-09-02';
const TOMORROW = '2026-09-03';

/**
 * A served solar window, in the shape `WindowFirstMapPane`'s `heat.windows` builds.
 *
 * Any key not defaulted below is spread through verbatim, so a caller can supply the fields the
 * pane forwards without this helper needing a line per field — the verdict channel
 * (`verdict`/`verdictLabel`/`regionName`/`pick`, map-landing-plan.md §3 L1) arrives that way.
 * Spread LAST so an explicit override always wins over a default.
 */
function solarWindow(date, targetType, overrides = {}) {
  return {
    key: `${date}:${targetType}`,
    date,
    targetType,
    label: overrides.label ?? `${date} ${targetType}`,
    time: overrides.time ?? (targetType === 'SUNRISE' ? '06:30' : '19:45'),
    bestRating: 'bestRating' in overrides ? overrides.bestRating : 4,
    confidenceTier: overrides.confidenceTier ?? 'high',
    badges: overrides.badges ?? [],
    ...overrides,
  };
}

const baseArgs = () => ({
  solarWindows: [],
  forecastDates: [],
  todayStr: TODAY,
  tomorrowStr: TOMORROW,
  formatTimeUk: (v) => (v ? v.slice(11, 16) : null),
});

/** The night rows of {@code nights}, built under the same inputs as the Sun list. */
const rowsOfNights = (args, nights) => nightRows({
  nights, todayStr: args.todayStr, forecastDates: args.forecastDates, formatTimeUk: args.formatTimeUk,
});

/** Sun rows plus the served nights, as one chronological list. */
const withNights = (args, nights) => mergeSequences(buildMapEvents(args), rowsOfNights(args, nights));

describe('buildMapEvents — ordering', () => {
  it('is chronological across days, sunrise before sunset within a day', () => {
    const events = buildMapEvents({
      ...baseArgs(),
      solarWindows: [
        solarWindow(TODAY, 'SUNSET'),
        solarWindow(TODAY, 'SUNRISE'),
        solarWindow(TOMORROW, 'SUNRISE'),
        solarWindow(TOMORROW, 'SUNSET'),
      ],
      forecastDates: [TODAY, TOMORROW],
    });
    expect(events.map((e) => `${e.date}:${e.eventType}`)).toEqual([
      `${TODAY}:SUNRISE`, `${TODAY}:SUNSET`, `${TOMORROW}:SUNRISE`, `${TOMORROW}:SUNSET`,
    ]);
  });

  it('sorts a night event AFTER that day\'s sunset — it happens later', () => {
    const events = withNights({
      ...baseArgs(),
      solarWindows: [solarWindow(TODAY, 'SUNRISE'), solarWindow(TODAY, 'SUNSET')],
      forecastDates: [TODAY],
    }, [night(TODAY)]);
    expect(events.map((e) => e.eventType)).toEqual(['SUNRISE', 'SUNSET', 'ASTRO']);
  });

  it('places the NEXT day\'s sunrise immediately after tonight\'s astro row — no re-sort by kind (adversarial review, browser-pass #14)', () => {
    // The array itself is the stepper's whole contract (`WindowControl.test.jsx` proves the
    // steppers walk it verbatim) — so this pins the property one level down: tonight's night row
    // sits between today's sunset and TOMORROW's sunrise, never re-grouped so every night row
    // floats to one end of the list or every solar row sorts ahead of every night row.
    const events = withNights({
      ...baseArgs(),
      solarWindows: [
        solarWindow(TODAY, 'SUNRISE'), solarWindow(TODAY, 'SUNSET'),
        solarWindow(TOMORROW, 'SUNRISE'), solarWindow(TOMORROW, 'SUNSET'),
      ],
      forecastDates: [TODAY, TOMORROW],
    }, [night(TODAY)]);
    expect(events.map((e) => `${e.date}:${e.eventType}`)).toEqual([
      `${TODAY}:SUNRISE`, `${TODAY}:SUNSET`, `${TODAY}:ASTRO`,
      `${TOMORROW}:SUNRISE`, `${TOMORROW}:SUNSET`,
    ]);
  });

  it('holds one row for a night with both layers, on the aurora one', () => {
    const rows = withNights({ ...baseArgs(), forecastDates: [TODAY] }, [night(TODAY, { aurora: auroraBlock() })])
      .filter((e) => e.kind !== EVENT_KIND.SOLAR);
    expect(rows.map((e) => e.kind)).toEqual([EVENT_KIND.AURORA]);
  });
});

describe('buildMapEvents — D-13 beyond-briefing solar rows', () => {
  it('adds unscored sunrise+sunset rows for a forecast date the briefing never rendered', () => {
    const FAR = '2026-09-06';
    const events = buildMapEvents({
      ...baseArgs(),
      solarWindows: [solarWindow(TODAY, 'SUNSET')],
      forecastDates: [TODAY, FAR],
    });
    const far = events.filter((e) => e.date === FAR);
    expect(far.map((e) => e.eventType)).toEqual(['SUNRISE', 'SUNSET']);
    expect(far.every((e) => e.scored === false && e.bestRating === null)).toBe(true);
  });

  it('marks a filler row NOT served, and a briefing row served — the pastness gate\'s own field', () => {
    // ⚠️ `served` is what the landing card gates on, and it is a different question from `scored`.
    // The briefing withdraws an ELAPSED window (`PlanWindowProjector.hasPassed`); the filler branch
    // is gated only on `date >= todayStr`, so from this morning's sunrise until midnight the list
    // still leads with a filler SUNRISE row for a window hours in the past. "First two solar rows"
    // would open the card on a window the reader cannot reach.
    const FAR = '2026-09-06';
    const events = buildMapEvents({
      ...baseArgs(),
      solarWindows: [solarWindow(TODAY, 'SUNSET')],
      forecastDates: [TODAY, FAR],
    });

    expect(events.find((e) => e.date === TODAY && e.eventType === 'SUNSET').served).toBe(true);
    expect(events.filter((e) => e.date === FAR).every((e) => e.served === false)).toBe(true);
    // A filler is a date the briefing carried no window for at all, so it carries no away state.
    expect(events.filter((e) => e.date === FAR).every((e) => e.away === false)).toBe(true);
  });

  it('carries a served window\'s TRAVEL flag through, never inventing one', () => {
    const events = buildMapEvents({
      ...baseArgs(),
      solarWindows: [
        { ...solarWindow(TODAY, 'SUNRISE'), away: true },
        solarWindow(TODAY, 'SUNSET'),
      ],
      forecastDates: [TODAY],
    });

    expect(events.find((e) => e.eventType === 'SUNRISE').away).toBe(true);
    expect(events.find((e) => e.eventType === 'SUNSET').away).toBe(false);
  });

  it('never invents a solar row for a date outside forecastDates entirely', () => {
    // An astro-only admin backfill date with no colour forecast at all — the map's own domain
    // (forecastDates) must gate whether a solar row exists, not merely whether a night row does.
    const OUT_OF_RANGE = '2026-09-20';
    const events = withNights({ ...baseArgs(), forecastDates: [TODAY] }, [night(OUT_OF_RANGE)]);
    expect(events.some((e) => e.kind === EVENT_KIND.SOLAR && e.date === OUT_OF_RANGE)).toBe(false);
    expect(events.some((e) => e.kind === EVENT_KIND.ASTRO && e.date === OUT_OF_RANGE)).toBe(true);
    // And that astro row records it is NOT in the forwardable domain.
    expect(events.find((e) => e.kind === EVENT_KIND.ASTRO).inForecastDomain).toBe(false);
  });

  it('marks a served (in-briefing) row inForecastDomain true when its date is in forecastDates', () => {
    const events = buildMapEvents({
      ...baseArgs(),
      solarWindows: [solarWindow(TODAY, 'SUNSET')],
      forecastDates: [TODAY],
    });
    expect(events[0].inForecastDomain).toBe(true);
  });

  it('marks a SERVED row inForecastDomain true even when forecastDates omits its date (adversarial review, minor #7 follow-up)', () => {
    // A window the briefing actually rendered is, definitionally, a real forecast date — the
    // briefing is built from `GET /api/forecast`'s own data. `forecastDates` is a separate prop
    // and the two can be out of sync (as this fixture deliberately is); gating a served row on
    // `forecastDates` membership alone would make some real, rendered windows non-forwardable.
    const events = buildMapEvents({
      ...baseArgs(),
      solarWindows: [solarWindow(TODAY, 'SUNSET')],
      forecastDates: [], // deliberately does NOT include TODAY
    });
    const sunset = events.find((e) => e.eventType === 'SUNSET');
    expect(sunset.inForecastDomain).toBe(true);
  });

  it('does NOT extend that same leniency to night rows — results existing is not evidence of a colour forecast', () => {
    // The mirror of the test above: a night row's own presence must never be read as proof its
    // date has a colour forecast — that gap is exactly what the EV-ownership rule exists to name.
    // no colour forecast for TODAY at all
    const events = withNights({ ...baseArgs(), forecastDates: [] }, [night(TODAY)]);
    expect(events.find((e) => e.kind === EVENT_KIND.ASTRO).inForecastDomain).toBe(false);
  });
});

/**
 * Tide-window increment (T3, `docs/engineering/tide-window-plan.md` §3): the served
 * `BriefingWindowTide` is plumbing through this row, forwarded verbatim on a served solar row and
 * null on both a D-13 filler and a night row — never re-derived here.
 */
describe('buildMapEvents — tide forwarding (tide-window-plan.md T3)', () => {
  it('forwards a served window\'s tide fact verbatim', () => {
    const tide = { locationName: 'Bamburgh', state: 'HIGH', windowLevel: 0.94 };
    const events = buildMapEvents({
      ...baseArgs(),
      solarWindows: [solarWindow(TODAY, 'SUNSET', { tide })],
      forecastDates: [TODAY],
    });
    expect(events.find((e) => e.eventType === 'SUNSET').tide).toBe(tide);
  });

  it('reads null when a served window carries no tide fact', () => {
    const events = buildMapEvents({
      ...baseArgs(),
      solarWindows: [solarWindow(TODAY, 'SUNSET')],
      forecastDates: [TODAY],
    });
    expect(events.find((e) => e.eventType === 'SUNSET').tide).toBeNull();
  });

  it('lends a D-13 filler row the briefing\'s served tide and clock time for that window, and leaves it unscored', () => {
    const FAR = '2026-09-06';
    const tide = { locationName: 'Bamburgh', state: 'HIGH' };
    const events = buildMapEvents({
      ...baseArgs(),
      solarWindows: [solarWindow(TODAY, 'SUNSET')],
      forecastDates: [TODAY, FAR],
      tideByWindow: new Map([[windowKey(FAR, 'SUNRISE'), {
        tide, eventTime: `${FAR}T05:44:00`, time: '05:44',
      }]]),
    });
    const sunrise = events.find((e) => e.date === FAR && e.eventType === 'SUNRISE');
    expect(sunrise.tide).toBe(tide);
    expect(sunrise.time).toBe('05:44');
    expect(sunrise.served).toBe(false);
    expect(sunrise.scored).toBe(false);
    // Keyed per window: the sibling sunset got nothing, and no tide or time is invented for it.
    const sunset = events.find((e) => e.date === FAR && e.eventType === 'SUNSET');
    expect(sunset.tide).toBeNull();
    expect(sunset.time).toBe('');
  });

  it('never synthesises a time: a lent window with no formatted time leaves the filler\'s blank', () => {
    const FAR = '2026-09-06';
    const events = buildMapEvents({
      ...baseArgs(),
      forecastDates: [FAR],
      tideByWindow: new Map([[windowKey(FAR, 'SUNRISE'), {
        tide: { locationName: 'B' }, eventTime: null, time: null,
      }]]),
    });
    const sunrise = events.find((e) => e.date === FAR && e.eventType === 'SUNRISE');
    expect(sunrise.tide).toEqual({ locationName: 'B' });
    expect(sunrise.time).toBe('');
  });

  it('lends nothing to a filler whose window has elapsed (asked of the injected elapsed test)', () => {
    const FAR = '2026-09-06';
    const entry = { tide: { locationName: 'B' }, eventTime: `${FAR}T05:44:00`, time: '05:44' };
    const args = {
      ...baseArgs(),
      forecastDates: [FAR],
      tideByWindow: new Map([[windowKey(FAR, 'SUNRISE'), entry]]),
    };
    const asked = [];
    const past = buildMapEvents({ ...args, isEventTimePast: (t) => { asked.push(t); return true; } })
      .find((e) => e.date === FAR && e.eventType === 'SUNRISE');
    expect(asked).toContain(entry.eventTime);
    expect(past.tide).toBeNull();
    expect(past.time).toBe('');
    const current = buildMapEvents({ ...args, isEventTimePast: () => false })
      .find((e) => e.date === FAR && e.eventType === 'SUNRISE');
    expect(current.tide).toBe(entry.tide);
  });

  it('a served window with no tide stays null even when the index holds an entry for its key', () => {
    const events = buildMapEvents({
      ...baseArgs(),
      solarWindows: [solarWindow(TODAY, 'SUNSET')],
      forecastDates: [TODAY],
      tideByWindow: new Map([[windowKey(TODAY, 'SUNSET'), {
        tide: { locationName: 'Lent' }, eventTime: null, time: '16:12',
      }]]),
    });
    expect(events.find((e) => e.eventType === 'SUNSET').tide).toBeNull();
  });

  it('does not let the lent tide override a served window\'s own', () => {
    const own = { locationName: 'Own' };
    const events = buildMapEvents({
      ...baseArgs(),
      solarWindows: [solarWindow(TODAY, 'SUNSET', { tide: own })],
      forecastDates: [TODAY],
      tideByWindow: new Map([[windowKey(TODAY, 'SUNSET'), {
        tide: { locationName: 'Other' }, eventTime: null, time: null,
      }]]),
    });
    expect(events.find((e) => e.eventType === 'SUNSET').tide).toBe(own);
  });

  it('reads null on a D-13 filler row — the briefing served no window at all for that date', () => {
    const FAR = '2026-09-06';
    const events = buildMapEvents({
      ...baseArgs(),
      solarWindows: [solarWindow(TODAY, 'SUNSET')],
      forecastDates: [TODAY, FAR],
    });
    const far = events.filter((e) => e.date === FAR);
    expect(far.length).toBeGreaterThan(0);
    expect(far.every((e) => e.tide === null)).toBe(true);
  });

  it('carries no tide field on a night row — T3 touches solarRow alone, and stripModel\'s own visible check keys on kind first anyway', () => {
    const [astroRow] = rowsOfNights({ ...baseArgs(), forecastDates: [TODAY] }, [night(TODAY)]);
    expect(astroRow.kind).toBe(EVENT_KIND.ASTRO);
    expect(astroRow.tide == null).toBe(true);
  });

  it('does not disturb the chronological interleave (D-13) — a night row still sorts after its day\'s tide-carrying sunset', () => {
    // Deliberately a SMALLER fixture than `describe('buildMapEvents — ordering')`'s own
    // sunset-then-astro case above (one day, no tomorrow) — this proves adding `tide` to a row
    // doesn't perturb the sort itself, without re-proving multi-day chronology the ordering suite
    // already owns, and without re-asserting the tide VALUES `solarRow` tests above already pin.
    const tide = { locationName: 'Bamburgh' };
    const events = withNights({
      ...baseArgs(),
      solarWindows: [solarWindow(TODAY, 'SUNRISE'), solarWindow(TODAY, 'SUNSET', { tide })],
      forecastDates: [TODAY],
    }, [night(TODAY)]);
    expect(events.map((e) => e.eventType)).toEqual(['SUNRISE', 'SUNSET', 'ASTRO']);
  });
});

/**
 * Browser-pass finding: right after UK midnight, the live app led its EV list with "Tuesday
 * Sunrise / Sunset —" — a filler row for a date that had already elapsed, because `forecastDates`
 * can still carry yesterday's key for a tick after rollover. The clock is pinned here (never
 * let-the-wall-clock-in rule) and `todayStr`/`forecastDates` are both derived from the SAME frozen
 * instant via the production UK-calendar helpers (`mapDates.js`), so this proves the fix against
 * the real notion of "today" the app itself uses — not a hand-picked string that merely happens to
 * sort correctly.
 */
describe('buildMapEvents — D-13 filler clips to the UK civil today (browser-pass finding)', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    // 00:30 UK on a January date — safely after UK midnight, GMT so no BST ambiguity.
    vi.setSystemTime(new Date('2026-01-15T00:30:00Z'));
  });
  afterEach(() => { vi.useRealTimers(); });

  it('yields NO row for a forecastDates entry before the UK civil today', () => {
    const today = ukDateStr();
    const yesterday = ukDateStrOffset(-1);
    const events = buildMapEvents({
      ...baseArgs(),
      todayStr: today,
      tomorrowStr: ukDateStrOffset(1),
      forecastDates: [yesterday, today],
    });
    expect(events.some((e) => e.date === yesterday)).toBe(false);
    expect(events.filter((e) => e.date === today)).toHaveLength(2); // sunrise + sunset filler
  });

  it('still renders a SERVED window for a past date — the gate is on the FILLER branch only', () => {
    // A served row is never gated by this: the briefing only ever renders current/future events,
    // so its presence is already evidence the date belongs on screen. (Not expected in production,
    // but the module must not invent a second reason to hide server-supplied data.)
    const today = ukDateStr();
    const yesterday = ukDateStrOffset(-1);
    const events = buildMapEvents({
      ...baseArgs(),
      todayStr: today,
      tomorrowStr: ukDateStrOffset(1),
      solarWindows: [solarWindow(yesterday, 'SUNSET')],
      forecastDates: [yesterday, today],
    });
    expect(events.some((e) => e.date === yesterday && e.eventType === 'SUNSET')).toBe(true);
  });

  it('renders today\'s own filler rows normally — the gate excludes only what is strictly earlier', () => {
    const today = ukDateStr();
    const events = buildMapEvents({
      ...baseArgs(), todayStr: today, tomorrowStr: ukDateStrOffset(1), forecastDates: [today],
    });
    expect(events.map((e) => e.eventType)).toEqual(['SUNRISE', 'SUNSET']);
  });
});

/**
 * The nights the list holds come from the served nights (night-nav-plan.md): the server, not this
 * module, leaves an ended night out. What is left here is how a served night is named and which rows
 * the parent is handed.
 */
describe('night rows beside the Sun list', () => {
  const YESTERDAY = '2026-09-01';

  it('F5a: at 02:00 the night in progress is "<Yesterday\'s weekday> night", with no Yesterday word and no title date', () => {
    setRewind('2026-09-02T01:00:00Z'); // 02:00 BST on the 2nd
    try {
      const [row] = rowsOfNights({ ...baseArgs(), todayStr: ukDateStr() }, [night(YESTERDAY)]);
      expect(row.date).toBe(YESTERDAY);
      expect(row.label).toBe('Tuesday night');
      expect(row.label).not.toMatch(/Yesterday/);
      expect(titleDateOf(row, ukDateStr())).toBeNull();
    } finally {
      setRewind(null);
    }
  });

  it('forwards a row to the parent exactly when the parent would accept it — every other row stays local', () => {
    // The guard against #803's "row that goes nowhere": `isForwardableRow` is `resolveMapDate`'s
    // acceptance rule stated on a row, so no row is handed over that the parent then declines.
    // Built over every kind of row the list can offer — an in-domain night, an out-of-domain night,
    // the night in progress, an ended night and solar fillers — in every state of the night in
    // progress, and asked of both functions from one set of inputs.
    const NEXT_WEEK = '2026-09-09';
    const forecastDates = [YESTERDAY, TODAY, TOMORROW];
    for (const currentNightDate of [null, YESTERDAY, TODAY]) {
      const events = withNights({ ...baseArgs(), forecastDates }, [night(YESTERDAY), night(TODAY), night(NEXT_WEEK)]);
      expect(events.some((e) => e.id === `night:${YESTERDAY}`)).toBe(true);
      for (const row of events) {
        const forwarded = isForwardableRow(row, { todayStr: TODAY, currentNightDate });
        const accepted = resolveMapDate({
          selectedDate: row.date,
          selectedIsNight: row.kind !== EVENT_KIND.SOLAR,
          autoDate: null,
          allDates: forecastDates,
          todayStr: TODAY,
          nightDate: currentNightDate,
        }) === row.date;
        expect({ currentNightDate, id: row.id, forwarded }).toEqual({ currentNightDate, id: row.id, forwarded: accepted });
      }
    }
  });
});

/**
 * `isForwardableRow` — which picked rows `MapView` hands to `App` and which it keeps local. The
 * agreement with `resolveMapDate` over every row the list can build is the D-14 block's; these pin
 * each arm on its own, so a failure names the arm.
 */
describe('isForwardableRow — the EV-ownership forwarding rule', () => {
  const YESTERDAY = '2026-09-01';
  const night = (date, overrides = {}) => ({
    id: `astro:${date}:ASTRO`, kind: EVENT_KIND.ASTRO, eventType: 'ASTRO', date, inForecastDomain: true, ...overrides,
  });
  const solar = (date, overrides = {}) => ({
    id: `solar:${date}:SUNSET`, kind: EVENT_KIND.SOLAR, eventType: 'SUNSET', date, inForecastDomain: true, ...overrides,
  });

  it('forwards the night in progress — App takes a past date that names one', () => {
    expect(isForwardableRow(night(YESTERDAY), { todayStr: TODAY, currentNightDate: YESTERDAY })).toBe(true);
  });

  it('keeps a night local once it is over — App would refuse it', () => {
    expect(isForwardableRow(night(YESTERDAY), { todayStr: TODAY, currentNightDate: TODAY })).toBe(false);
  });

  it('keeps a night local when no night in progress is known — the calendar degrade', () => {
    expect(isForwardableRow(night(YESTERDAY), { todayStr: TODAY })).toBe(false);
  });

  it('forwards tonight', () => {
    expect(isForwardableRow(night(TODAY), { todayStr: TODAY, currentNightDate: YESTERDAY })).toBe(true);
  });

  it('keeps a night local when its date is not a forecast date, however current', () => {
    expect(isForwardableRow(night(TOMORROW, { inForecastDomain: false }), { todayStr: TODAY })).toBe(false);
  });

  it('judges a SOLAR row by the calendar alone — a night in progress licenses no solar date', () => {
    // The night arm must not leak into the solar one: yesterday's SUNSET is over whatever the night
    // in progress is, which is `resolveMapDate`'s provenance rule for a solar choice.
    expect(isForwardableRow(solar(YESTERDAY), { todayStr: TODAY, currentNightDate: YESTERDAY })).toBe(false);
    expect(isForwardableRow(solar(TODAY), { todayStr: TODAY, currentNightDate: YESTERDAY })).toBe(true);
  });

  it('forwards nothing for a missing row', () => {
    expect(isForwardableRow(null, { todayStr: TODAY })).toBe(false);
  });
});

describe('buildMapEvents — served figures only', () => {
  // Both fixtures below also carry a served SUNRISE window, so `forecastDates` including TODAY
  // does not silently add a D-13 filler row for the type under test — the SUNSET row's own index
  // is otherwise not stable, since an unserved SUNRISE would push it to position 1.
  it('a solar row\'s bestRating is the served figure verbatim, never recomputed', () => {
    const events = buildMapEvents({
      ...baseArgs(),
      solarWindows: [solarWindow(TODAY, 'SUNRISE'), solarWindow(TODAY, 'SUNSET', { bestRating: 2 })],
      forecastDates: [TODAY],
    });
    const sunset = events.find((e) => e.eventType === 'SUNSET');
    expect(sunset.bestRating).toBe(2);
    expect(sunset.scored).toBe(true);
  });

  it('a solar row with a served null bestRating is unscored, not defaulted to anything', () => {
    const events = buildMapEvents({
      ...baseArgs(),
      solarWindows: [solarWindow(TODAY, 'SUNRISE'), solarWindow(TODAY, 'SUNSET', { bestRating: null })],
      forecastDates: [TODAY],
    });
    const sunset = events.find((e) => e.eventType === 'SUNSET');
    expect(sunset.bestRating).toBeNull();
    expect(sunset.scored).toBe(false);
  });

  it('a night row takes the served best of its night, never a figure of its own', () => {
    const [astro] = rowsOfNights(baseArgs(), [night(TODAY, { darkSky: darkSkyBlock({ rating: 4 }) })]);
    expect(astro.bestRating).toBe(4);
    expect(astro.scored).toBe(true);
  });

  it('a night row whose served block is not scored is unscored', () => {
    const [astro] = rowsOfNights(baseArgs(), [night(TODAY, { darkSky: darkSkyBlock({ scored: false }) })]);
    expect(astro.bestRating).toBeNull();
    expect(astro.scored).toBe(false);
  });

  it('a non-finite served rating (a malformed row) degrades to unscored, not NaN', () => {
    const events = buildMapEvents({
      ...baseArgs(),
      solarWindows: [solarWindow(TODAY, 'SUNRISE'), solarWindow(TODAY, 'SUNSET', { bestRating: Number.NaN })],
      forecastDates: [TODAY],
    });
    const sunset = events.find((e) => e.eventType === 'SUNSET');
    expect(sunset.bestRating).toBeNull();
    expect(sunset.scored).toBe(false);
  });
});

describe('buildMapEvents — empty briefing', () => {
  it('returns an empty list when nothing is served and there is no forecast domain', () => {
    expect(buildMapEvents(baseArgs())).toEqual([]);
  });

  it('still builds D-13 rows off forecastDates alone, with no briefing data at all', () => {
    const events = buildMapEvents({ ...baseArgs(), forecastDates: [TODAY] });
    expect(events.map((e) => e.eventType)).toEqual(['SUNRISE', 'SUNSET']);
    expect(events.every((e) => e.scored === false)).toBe(true);
  });
});

describe('buildMapEvents — night labels', () => {
  it('names the same day "Tonight"', () => {
    expect(nightLabel(TODAY, TODAY)).toBe('Tonight');
  });

  it('names tomorrow "Tomorrow night"', () => {
    expect(nightLabel(TOMORROW, TODAY)).toBe('Tomorrow night');
  });

  it('names a further day "<Weekday> night" (Saturday night)', () => {
    // 2026-09-05 is a Saturday.
    expect(nightLabel('2026-09-05', TODAY)).toBe('Saturday night');
  });
});

/**
 * `dayLabel` — the design bundle's `dayOnly` rule (map-tab-v2.js ~:104): the kind chip already
 * reads SUNRISE/SUNSET, so the day text beside it must not repeat the word. `label` itself is
 * untouched, because the pin tooltip and the callout strip cell's `title` have no kind chip and
 * still need the full form.
 */
describe('buildMapEvents — dayLabel strips the trailing kind word (kind-chip dedup)', () => {
  it('strips a lead served label\'s trailing capitalised event word: "Tonight Sunset" -> "Tonight"', () => {
    const events = buildMapEvents({
      ...baseArgs(),
      solarWindows: [solarWindow(TODAY, 'SUNSET', { label: 'Tonight Sunset' })],
      forecastDates: [TODAY],
    });
    const sunset = events.find((e) => e.eventType === 'SUNSET');
    expect(sunset.label).toBe('Tonight Sunset');
    expect(sunset.dayLabel).toBe('Tonight');
  });

  it('strips a non-lead served label\'s trailing lower-case event word: "Today sunrise" -> "Today"', () => {
    const events = buildMapEvents({
      ...baseArgs(),
      solarWindows: [solarWindow(TODAY, 'SUNRISE', { label: 'Today sunrise' })],
      forecastDates: [TODAY],
    });
    const sunrise = events.find((e) => e.eventType === 'SUNRISE');
    expect(sunrise.label).toBe('Today sunrise');
    expect(sunrise.dayLabel).toBe('Today');
  });

  it('strips a D-13 filler row\'s own label the same way: "Thu 10 sunset" -> "Thu 10"', () => {
    const FAR = '2026-09-10'; // a Thursday
    const events = buildMapEvents({
      ...baseArgs(),
      forecastDates: [TODAY, FAR],
    });
    const far = events.find((e) => e.date === FAR && e.eventType === 'SUNSET');
    expect(far.label).toBe('Thu 10 sunset');
    expect(far.dayLabel).toBe('Thu 10');
  });

  it('a night row\'s dayLabel is identical to its label — no event word to strip', () => {
    const [astro] = rowsOfNights({ ...baseArgs(), forecastDates: [TODAY] }, [night(TODAY)]);
    expect(astro.label).toBe('Tonight');
    expect(astro.dayLabel).toBe('Tonight');
  });

  it('falls back to the untouched label when stripping would leave nothing', () => {
    const events = buildMapEvents({
      ...baseArgs(),
      solarWindows: [solarWindow(TODAY, 'SUNSET', { label: 'Sunset' })],
      forecastDates: [TODAY],
    });
    const sunset = events.find((e) => e.eventType === 'SUNSET');
    expect(sunset.label).toBe('Sunset');
    expect(sunset.dayLabel).toBe('Sunset');
  });
});

describe('buildMapEvents — what the dayLabel kind-word pattern accepts', () => {
  const dayLabelOf = (label) => buildMapEvents({
    ...baseArgs(), solarWindows: [solarWindow(TODAY, 'SUNSET', { label })],
  }).find((row) => row.eventType === 'SUNSET').dayLabel;

  it.each([
    ['Tonight Sunset', 'Tonight'],
    ['Today sunrise', 'Today'],
    ['Thu 10 SUNSET', 'Thu 10'],
    ['Tonight \t\n Sunset \u00a0 ', 'Tonight'],
    ['  Tonight Sunset', 'Tonight'],
    ['Tonight-Sunset', 'Tonight-'],
    ['Sunrise sunset', 'Sunrise'],
    ['  Tonight  ', 'Tonight'],
  ])('reads %j as %j', (label, expected) => {
    expect(dayLabelOf(label)).toBe(expected);
  });

  it.each([
    'Sunset',
    '  Sunset  ',
    'Sunsets',
    'PreSunset',
    'Tonight_sunset',
    'Sunset tonight',
    'Tonight Sunset.',
  ])('keeps %j as served', (label) => {
    expect(dayLabelOf(label)).toBe(label);
  });
});

/**
 * The successor to the deleted `DateStripToday.test.jsx` (adversarial review, browser-pass #15),
 * which pinned "Today"/"Tomorrow" chip labelling through the UK-civil small-hours window under
 * BST. `DateStrip` is gone; this module — specifically {@link nightLabel} and `buildMapEvents`'s
 * own D-13 filler labels — is the successor's label source (map-tab-v2-plan.md §3 P6). Both are
 * exercised here through the REAL `ukDateStr`/`ukDateStrOffset` (never a hand-picked string that
 * merely happens to sort correctly), under the exact instant the deleted suite used, so this
 * proves the fix against the app's own notion of "today" rather than a reimplementation of it.
 */
describe('buildMapEvents — "Today"/"Tomorrow" follow the UK civil date through BST (browser-pass #15)', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    // 00:30 BST on 14 Aug — UTC still reads 13 Aug. The exact instant `DateStripToday.test.jsx`
    // used to catch the UTC-vs-UK-civil defect (measured: `2026-08-13T23:30:00Z` gave the UTC
    // date '2026-08-13' where the UK was already on the 14th).
    vi.setSystemTime(new Date('2026-08-13T23:30:00Z'));
  });
  afterEach(() => { vi.useRealTimers(); });

  it('nightLabel calls the UK-civil today "Tonight", not the UTC date', () => {
    const today = ukDateStr(); // '2026-08-14' — the UK date, one day ahead of raw UTC
    expect(today).toBe('2026-08-14');
    expect(nightLabel(today, today)).toBe('Tonight');
  });

  it('nightLabel calls the UK-civil tomorrow "Tomorrow night"', () => {
    const today = ukDateStr();
    const tomorrow = ukDateStrOffset(1);
    expect(nightLabel(tomorrow, today)).toBe('Tomorrow night');
  });

  it('a D-13 filler row for the UK-civil today reads "Today sunrise"/"Today sunset", not the UTC date\'s label', () => {
    // Lower-case event word — matches `windowFirstStrip.js`'s own non-lead served form
    // (`${day} ${eventWord}`), so a filler row is not the only place on the map tab that
    // capitalises it.
    const today = ukDateStr();
    const tomorrow = ukDateStrOffset(1);
    const events = buildMapEvents({
      ...baseArgs(), todayStr: today, tomorrowStr: tomorrow, forecastDates: [today],
    });
    expect(events.map((e) => e.label)).toEqual(['Today sunrise', 'Today sunset']);
  });

  it('a D-13 filler row for the UK-civil tomorrow reads "Tomorrow sunrise"/"Tomorrow sunset"', () => {
    const today = ukDateStr();
    const tomorrow = ukDateStrOffset(1);
    const events = buildMapEvents({
      ...baseArgs(), todayStr: today, tomorrowStr: tomorrow, forecastDates: [tomorrow],
    });
    expect(events.map((e) => e.label)).toEqual(['Tomorrow sunrise', 'Tomorrow sunset']);
  });
});

describe('buildMapEvents — astro roster note', () => {
  it('carries a dark-sky-only note on astro rows, since the astro roster is bortle-enriched by construction', () => {
    const [row] = rowsOfNights(baseArgs(), [night(TODAY)]);
    expect(row.rosterNote).toMatch(/dark-sky/i);
  });

  it('carries no roster note on aurora rows', () => {
    const [row] = rowsOfNights(baseArgs(), [night(TODAY, { aurora: auroraBlock() })]);
    expect(row.kind).toBe(EVENT_KIND.AURORA);
    expect(row.rosterNote).toBeNull();
  });
});

describe('buildMapEvents — the served pick (map-landing-plan.md §3 L1)', () => {
  it('copies the served pick kind onto a solar row', () => {
    const [row] = buildMapEvents({
      ...baseArgs(),
      solarWindows: [solarWindow(TODAY, 'SUNSET', { pickKind: 'best' })],
    });

    expect(row.pickKind).toBe('best');
  });

  it('nulls it on a served window that is neither pick — the normal case', () => {
    const [row] = buildMapEvents({
      ...baseArgs(),
      solarWindows: [solarWindow(TODAY, 'SUNSET')],
    });

    expect(row.pickKind).toBeNull();
  });

  it('nulls it on a D-13 filler row, which had no served window to carry one', () => {
    const rows = buildMapEvents({ ...baseArgs(), forecastDates: [TODAY] });

    expect(rows).toHaveLength(2);
    for (const row of rows) {
      expect(row.scored).toBe(false);
      expect(row.pickKind).toBeNull();
    }
  });

  it('carries NO verdict on any solar row — the map derives its own from the reader\'s scope', () => {
    // ⚠️ The verdict is deliberately not on the EV row. It is a property of the scope segment, not
    // of the served window, and shipping the served word here as well would put two answers for one
    // window on one pill. `utils/mapVerdict.js` is the single channel.
    const [row] = buildMapEvents({
      ...baseArgs(),
      solarWindows: [solarWindow(TODAY, 'SUNSET', {
        verdict: 'WORTH_IT', verdictLabel: 'Worth it', regionName: 'Cumbria',
      })],
    });

    expect(row.verdict).toBeUndefined();
    expect(row.verdictLabel).toBeUndefined();
    expect(row.regionName).toBeUndefined();
  });

  it('gives a night row no pick either — only solar windows can be a forecast pick', () => {
    const rows = rowsOfNights(baseArgs(), [
      night(TODAY, { darkSky: darkSkyBlock({ rating: 4 }) }),
      night(TOMORROW, { aurora: auroraBlock({ rating: 3 }) }),
    ]);

    expect(rows).toHaveLength(2);
    expect(rows.map((r) => r.bestRating)).toEqual([4, 3]);
    for (const row of rows) {
      expect(row.pickKind).toBeUndefined();
    }
  });
});

describe('findEvIndex', () => {
  it('finds the row matching kind and date', () => {
    const events = buildMapEvents({
      ...baseArgs(),
      solarWindows: [solarWindow(TODAY, 'SUNRISE'), solarWindow(TODAY, 'SUNSET')],
      forecastDates: [TODAY],
    });
    expect(findEvIndex(events, 'SUNSET', TODAY)).toBe(1);
  });

  it('returns -1 when nothing matches', () => {
    const events = buildMapEvents({ ...baseArgs(), forecastDates: [TODAY] });
    expect(findEvIndex(events, 'AURORA', TODAY)).toBe(-1);
  });

  /**
   * Doors D2 (`plan-to-map-doors-plan.md` §7 #1) — the app's own form of the increment's check 1
   * ("each door lands on the correct window, one whose EV index differs from its Plan index").
   * The app has no Plan index to compare against at all (`§4 #2` — a door crosses the seam as
   * `{date, targetType}`, never an index), so the equivalent proof is that `findEvIndex` still
   * resolves the right ROW when an interleaved astro row has pushed it off the position a plain
   * date+kind walk would expect. With `ordering`'s own "places the NEXT day's sunrise immediately
   * after tonight's astro row" test as the layout: TODAY's astro row sits between TODAY's sunset
   * (index 2) and TOMORROW's sunrise (index 3), so tomorrow's SUNSET — the row this test resolves
   * — sits at index 4, not the index 3 a caller counting solar rows alone would land on.
   */
  it('resolves tomorrow\'s sunset to the row with id solar:<date>:SUNSET even with an astro row interleaved before it', () => {
    const events = withNights({
      ...baseArgs(),
      solarWindows: [
        solarWindow(TODAY, 'SUNRISE'), solarWindow(TODAY, 'SUNSET'),
        solarWindow(TOMORROW, 'SUNRISE'), solarWindow(TOMORROW, 'SUNSET'),
      ],
      forecastDates: [TODAY, TOMORROW],
    }, [night(TODAY)]);
    // The interleave really did move it — the premise, not incidental.
    const index = findEvIndex(events, 'SUNSET', TOMORROW);
    expect(index).toBe(4);
    expect(events[index].id).toBe(`solar:${TOMORROW}:SUNSET`);
  });
});

/**
 * `solarRowPredicate` — the reusable half of the rule `buildMapEvents` applies when it decides
 * whether to emit a solar row at all.
 *
 * <p>The agreement suite is the important one: `MapView` gates every per-window rating read on
 * this predicate precisely so the star chips cannot answer for a window the pill has just called
 * "No forecast", and that guarantee is worth exactly as much as the two staying identical. Each
 * case is therefore driven through BOTH functions from one set of inputs, so a fixture cannot
 * pre-satisfy its own predicate.
 */
describe('solarRowPredicate', () => {
  const YESTERDAY = '2026-09-01';
  const DAY_AFTER = '2026-09-04';

  /** Every (date, targetType) `buildMapEvents` actually emitted a solar row for. */
  function emittedSolarKeys(args) {
    return new Set(
      buildMapEvents({ ...baseArgs(), ...args })
        .filter((r) => r.kind === EVENT_KIND.SOLAR)
        .map((r) => `${r.date}:${r.eventType}`),
    );
  }

  it.each([
    ['a served window', { solarWindows: [solarWindow(TODAY, 'SUNSET')] }],
    ['a forecast date, today-forward', { forecastDates: [TODAY, TOMORROW] }],
    ['a forecast date in the PAST', { forecastDates: [YESTERDAY, TODAY] }],
    ['a served window on a date outside the forecast domain', {
      solarWindows: [solarWindow(DAY_AFTER, 'SUNRISE')], forecastDates: [TODAY],
    }],
    ['both, overlapping', {
      solarWindows: [solarWindow(TODAY, 'SUNSET'), solarWindow(TOMORROW, 'SUNRISE')],
      forecastDates: [YESTERDAY, TODAY, TOMORROW],
    }],
  ])('agrees with buildMapEvents for %s', (_label, args) => {
    const emitted = emittedSolarKeys(args);
    const predicate = solarRowPredicate({ ...args, todayStr: TODAY });
    // Probed over a window wider than any fixture's own inputs, so a date neither side was told
    // about is asserted on too.
    for (const date of [YESTERDAY, TODAY, TOMORROW, DAY_AFTER]) {
      for (const targetType of ['SUNRISE', 'SUNSET']) {
        expect(
          predicate(date, targetType),
          `${date}:${targetType}`,
        ).toBe(emitted.has(`${date}:${targetType}`));
      }
    }
  });

  it('is false for a PAST date the forecast endpoint still serves — the reported defect', () => {
    // `GET /api/forecast` serves `today-2` onward, so `forecastDates` legitimately carries dates
    // `buildMapEvents` clips away. That gap is what let a stale run's stars survive on the map.
    const predicate = solarRowPredicate({
      forecastDates: [YESTERDAY, TODAY], todayStr: TODAY,
    });
    expect(predicate(YESTERDAY, 'SUNSET')).toBe(false);
    expect(predicate(TODAY, 'SUNSET')).toBe(true);
  });

  it('is true for an ELAPSED window that still has a row — never a "has it passed" test', () => {
    // Today's sunrise after sunrise: the briefing retires it, but D-13 keeps it in the map's own
    // domain and the `‹` stepper walks straight into it. Its rating is the real answer for it.
    const predicate = solarRowPredicate({ forecastDates: [TODAY], todayStr: TODAY });
    expect(predicate(TODAY, 'SUNRISE')).toBe(true);
  });

  it('distinguishes the two events of one date', () => {
    const predicate = solarRowPredicate({
      solarWindows: [solarWindow(DAY_AFTER, 'SUNSET')], forecastDates: [], todayStr: TODAY,
    });
    expect(predicate(DAY_AFTER, 'SUNSET')).toBe(true);
    expect(predicate(DAY_AFTER, 'SUNRISE')).toBe(false);
  });

  it('answers TRUE for everything when it has no domain at all — unknown is not "no"', () => {
    // An empty EV list draws no pill, so there is no second surface for a rating to contradict.
    // Suppressing here would blank every rating on a mount that has not been handed the props.
    const predicate = solarRowPredicate({ todayStr: TODAY });
    expect(predicate(YESTERDAY, 'SUNSET')).toBe(true);
    expect(predicate(DAY_AFTER, 'SUNRISE')).toBe(true);
  });

  it('starts gating as soon as EITHER input is non-empty', () => {
    // The fail-open is keyed on having nothing at all, never on one of the two being absent —
    // otherwise a pane that has its forecast domain but not yet its briefing would go ungated.
    expect(solarRowPredicate({ forecastDates: [TODAY], todayStr: TODAY })(YESTERDAY, 'SUNSET'))
      .toBe(false);
    expect(
      solarRowPredicate({ solarWindows: [solarWindow(TODAY, 'SUNSET')], todayStr: TODAY })(YESTERDAY, 'SUNSET'),
    ).toBe(false);
  });
});

describe('pastWindowBest — the max over the PAINTED points (outcome-rating-plan.md §2 #3)', () => {
  const YESTERDAY = '2026-09-01';
  const EVENTS = [
    { date: YESTERDAY, targetType: 'SUNSET' },
    { date: YESTERDAY, targetType: 'SUNRISE' },
  ];
  const loc = (id, name, extra = {}) => ({
    id, name, lat: 55 + id / 10, lon: -1.5, regionName: 'North East', locationType: ['LANDSCAPE'], ...extra,
  });
  const rowOf = (id, name, rating, targetType = 'SUNSET') => ({
    locationId: id, locationName: name, date: YESTERDAY, targetType, rating,
  });

  it('is the highest star any painted place holds in the window', () => {
    const spots = buildHeatSpots(
      [loc(1, 'A'), loc(2, 'B'), loc(3, 'C')],
      [rowOf(1, 'A', 2), rowOf(2, 'B', 4), rowOf(3, 'C', 3)],
      EVENTS,
    );
    expect(pastWindowBest(spots, 0)).toBe(4);
  });

  it('reads the window it is told, not another window\'s ratings', () => {
    const spots = buildHeatSpots(
      [loc(1, 'A'), loc(2, 'B')],
      [rowOf(1, 'A', 5, 'SUNRISE'), rowOf(2, 'B', 2, 'SUNSET')],
      EVENTS,
    );
    expect(pastWindowBest(spots, 0)).toBe(2);
    expect(pastWindowBest(spots, 1)).toBe(5);
  });

  it('is null when nothing is rated', () => {
    const spots = buildHeatSpots([loc(1, 'A')], [rowOf(1, 'A', null)], EVENTS);
    expect(pastWindowBest(spots, 0)).toBeNull();
    expect(pastWindowBest([], 0)).toBeNull();
    expect(pastWindowBest(undefined, 0)).toBeNull();
  });

  it('ignores a wood\'s rating — a canopy score never reaches the field, so it cannot raise the key', () => {
    // Codex, #1185 round 8: the raw rows would say 5; the painted points hold nothing, so the key
    // must be withheld rather than drawn over an empty field.
    const spots = buildHeatSpots(
      [loc(1, 'Wood', { locationType: ['WOODLAND'] })],
      [rowOf(1, 'Wood', 5)],
      EVENTS,
    );
    expect(pastWindowBest(spots, 0)).toBeNull();
  });

  it('ignores an unregioned place and one with no coordinates, which the join drops', () => {
    const spots = buildHeatSpots(
      [loc(1, 'Unregioned', { regionName: null }), loc(2, 'Nowhere', { lat: null }), loc(3, 'Real')],
      [rowOf(1, 'Unregioned', 5), rowOf(2, 'Nowhere', 5), rowOf(3, 'Real', 3)],
      EVENTS,
    );
    expect(pastWindowBest(spots, 0)).toBe(3);
  });

  it('keeps a wood\'s rating out while a sky place beside it still counts', () => {
    const spots = buildHeatSpots(
      [loc(1, 'Wood', { locationType: ['WOODLAND'] }), loc(2, 'Sky')],
      [rowOf(1, 'Wood', 5), rowOf(2, 'Sky', 2)],
      EVENTS,
    );
    expect(pastWindowBest(spots, 0)).toBe(2);
  });
});

describe('anySolarRow — the date set buildMapEvents iterates for solar rows', () => {
  const YESTERDAY = '2026-09-01';
  const shapes = {
    empty: {},
    'only past forecastDates': { forecastDates: [YESTERDAY] },
    'a future forecast date': { forecastDates: [TOMORROW] },
    'served windows': { solarWindows: [solarWindow(TOMORROW, 'SUNRISE')] },
    'a served window flagged past': { solarWindows: [solarWindow(YESTERDAY, 'SUNSET', { past: true })] },
    'a past window on a forecast date': {
      forecastDates: [YESTERDAY],
      pastSolarWindows: [{ date: YESTERDAY, targetType: 'SUNSET', earliestEventTime: `${YESTERDAY}T19:45:00` }],
    },
    'a past window outside the domain': {
      pastSolarWindows: [{ date: YESTERDAY, targetType: 'SUNSET', earliestEventTime: `${YESTERDAY}T19:45:00` }],
    },
  };

  for (const [name, extra] of Object.entries(shapes)) {
    it(`agrees with buildMapEvents' solar rows for: ${name}`, () => {
      const args = { ...baseArgs(), ...extra };
      const solarRowExists = solarRowPredicate({
        solarWindows: args.solarWindows, forecastDates: args.forecastDates,
        pastSolarWindows: args.pastSolarWindows ?? [], todayStr: TODAY,
      });
      const emitted = buildMapEvents(args).some((r) => r.kind === EVENT_KIND.SOLAR);
      expect(anySolarRow({
        solarRowExists, forecastDates: args.forecastDates, solarWindows: args.solarWindows,
      })).toBe(emitted);
    });
  }

  it('is false with nothing served and true once a forecast date carries a row', () => {
    const none = solarRowPredicate({ todayStr: TODAY });
    expect(anySolarRow({ solarRowExists: none })).toBe(false);
    const some = solarRowPredicate({ forecastDates: [TOMORROW], todayStr: TODAY });
    expect(anySolarRow({ solarRowExists: some, forecastDates: [TOMORROW] })).toBe(true);
  });

  it('ignores malformed and past-flagged windows when collecting dates', () => {
    const exists = vi.fn(() => false);
    anySolarRow({
      solarRowExists: exists,
      solarWindows: [null, { date: TODAY }, solarWindow(YESTERDAY, 'SUNSET', { past: true })],
    });
    expect(exists).not.toHaveBeenCalled();
  });
});

/**
 * The Map ends at T+3 (whole-day-horizon-plan.md §5). `App.allDates` hands this builder
 * `colourForecastDates` bounded at `lastPlanDateStr(today)`; with T+4 and later out of
 * `forecastDates`, and with no served window on those dates (this builder does not cut served windows;
 * `App` never cuts a date the briefing serves, see `AppMapHorizon.test.jsx`), there is no solar row
 * past T+3 and no daylight High-water row to orphan, while a night that far out still has its row,
 * outside the forecast domain, so it is kept local rather than forwarded.
 */
describe('buildMapEvents — the Map ends at T+3', () => {
  const CUT_TODAY = '2026-09-02';
  const CUT_TOMORROW = '2026-09-03';
  const T3 = '2026-09-05';
  const T4 = '2026-09-06';
  const T5 = '2026-09-07';
  const WITHIN = [CUT_TODAY, CUT_TOMORROW, '2026-09-04', T3];
  const cutArgs = () => ({
    ...baseArgs(),
    todayStr: CUT_TODAY,
    tomorrowStr: CUT_TOMORROW,
    forecastDates: WITHIN,
    solarWindows: WITHIN.flatMap((d) => [solarWindow(d, 'SUNRISE'), solarWindow(d, 'SUNSET')]),
    now: new Date('2026-09-02T09:00:00Z'),
  });

  it('lists solar rows through T+3 and none after it', () => {
    const events = buildMapEvents(cutArgs());
    const solar = events.filter((e) => e.kind === EVENT_KIND.SOLAR);

    expect(solar).toHaveLength(8);
    expect(solar.at(-1)).toMatchObject({ date: T3, eventType: 'SUNSET' });
    expect(events.some((e) => e.date === T4 || e.date === T5)).toBe(false);
  });

  it('still lists a T+4 night, outside the forecast domain, so a pick of it is kept local', () => {
    const events = withNights(cutArgs(), [night(T4, { aurora: auroraBlock() })]);
    const nights = events.filter((e) => e.date === T4);

    expect(nights.map((e) => e.kind)).toEqual([EVENT_KIND.AURORA]);
    expect(events.some((e) => e.date === T4 && e.kind === EVENT_KIND.SOLAR)).toBe(false);
    for (const row of nights) {
      expect(row.inForecastDomain).toBe(false);
      expect(isForwardableRow(row, { todayStr: CUT_TODAY })).toBe(false);
    }
  });

  it('leaves no orphan daylight High-water row on T+4: with its solar rows gone the row goes too', () => {
    const events = withNights({
      ...cutArgs(),
      bigSeas: [{
        date: T4,
        windowStart: `${T4}T10:30:00`,
        windowEnd: `${T4}T13:00:00`,
        hwTime: `${T4}T11:40:00`,
        daylightHighWater: true,
        daylightStart: `${T4}T06:20:00`,
        daylightEnd: `${T4}T16:40:00`,
      }],
    }, [night(T4)]);

    expect(events.some((e) => e.kind === EVENT_KIND.HW)).toBe(false);
    expect(events.filter((e) => e.date === T4).map((e) => e.kind)).toEqual([EVENT_KIND.ASTRO]);
  });
});
