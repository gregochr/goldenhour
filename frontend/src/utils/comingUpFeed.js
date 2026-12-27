import { isNewEntry } from './comingUpArrivals.js';
import { lastPlanDateStr } from './comingUpHandoff.js';
import { isWarningEntry } from './comingUpWarnings.js';
import { compareText } from './compareText.js';
import { formatDate } from './intlFormat.js';

/**
 * The "Coming up" chronology's presentation layer — {@code ComingUpEntry[]} from
 * {@code GET /api/almanac} into the view models {@code WindowFirstComingUp} and
 * {@code WindowComingUpEntry} paint.
 *
 * <h2>Why this file is now thin, when it used to be the whole feature</h2>
 *
 * <p>Before plan P2, this module derived almost everything a row showed — facts, whose figures
 * they were, the "we know when, not how big" degrade line — by reading an {@code AlmanacEvent}'s
 * raw {@code meta} map. P2's {@code ComingUpAssembler} moved every one of those derivations to the
 * backend: {@code facts}, {@code prose}, {@code threshold}, {@code superlative}, {@code metric}
 * and {@code action} now arrive on the wire, server-formatted, per
 * {@code docs/engineering/coming-up-plan.md} §13. Reading {@code meta} on the client again would
 * silently re-derive something the server already decided, which is exactly the class of client
 * aggregation CLAUDE.md's Backend-heavy bullet forbids.
 *
 * <p>What is left for the client, and the reason it has to stay here rather than move to the
 * backend, is presentation arithmetic over already-served fields — the licensed "filter/map" class
 * plan D12 distinguishes from the per-user-join class: month grouping, the date rail's day/month/
 * countdown strings (today is the READER's clock, not the build's), and which family a filter chip
 * covers. None of it adds a fact the server did not already state.
 *
 * <h2>The date rail</h2>
 *
 * <p>Three shapes, per {@code docs/design/coming-up/Coming Up.html}'s {@code .dn}/{@code .mo}
 * fields: a single day carries a day-of-week, a same-month span carries a dash range
 * ({@code 10–15}) and one month, and a span that crosses a month carries BOTH slots — the day and
 * month of each end, never collapsed to a single range. {@code buildDateRail} returns the two
 * strings the rail actually prints; the component decides layout from {@code isRange} alone.
 *
 * <h2>Month abbreviation: `Sept`, not the design's `SEP`</h2>
 *
 * <p>The design bundle spells every month as three letters (`SEP`, `OCT`, `NOV` — see
 * {@code Coming Up.html}'s {@code EV} fixture). This app already has an established house
 * convention for the same job — {@code en-GB} {@code Intl} short months, which render September as
 * {@code Sept} — used identically by {@code conversions.js} and every other
 * date column in this codebase. Recreating the design's literal three-letter spelling here would
 * make this one pane the only place that disagrees with itself about how long "September" is
 * allowed to be. Kept as the house form; recorded as a disagreement with the design bundle
 * (plan §11.22) rather than silently drifting from it.
 */

/** Midday UTC, so no timezone can push a bare `YYYY-MM-DD` onto the day either side. */
function atMidday(dateStr) {
  return new Date(`${dateStr}T12:00:00Z`);
}

/** `12` — day of the month, no padding. */
function dayNum(dateStr) {
  return formatDate(atMidday(dateStr), 'en-GB', { day: 'numeric', timeZone: 'UTC' });
}

/** `Sept` — short month, en-GB form (house convention; see the class doc). */
function monthName(dateStr) {
  return formatDate(atMidday(dateStr), 'en-GB', { month: 'short', timeZone: 'UTC' });
}

/** `Wed` — short weekday, en-GB form. Rail-only: nothing else in this file needs a day name. */
function weekday(dateStr) {
  return formatDate(atMidday(dateStr), 'en-GB', { weekday: 'short', timeZone: 'UTC' });
}

/**
 * Whether an entry's own span (the union span of a merged card) overlaps the four-day plan window
 * (coming-up-glance-plan §2.3). The server serves every entry that has not ended, so an entry wholly
 * inside the window is normal and the `endDate >= todayStr` half is a real test, not a guard. When
 * BOTH dates are missing (`buildDateRail` tolerates that), or before a usable `todayStr` exists, the
 * answer is false.
 */
function overlapsNext4Days(entry, todayStr) {
  if (!entry.startDate || !entry.endDate || !todayStr) return false;
  return entry.startDate <= lastPlanDateStr(todayStr) && entry.endDate >= todayStr;
}

/**
 * Whole days from `todayStr` to `dateStr`; negative when `dateStr` is earlier, NaN when either is
 * not a date (the empty-string default `todayStr` carries before a usable "today" exists).
 */
function daysBetween(todayStr, dateStr) {
  const ms = atMidday(dateStr).getTime() - atMidday(todayStr).getTime();
  return Math.round(ms / 86400000);
}

/**
 * The rail's countdown line — exactly the three forms the design specifies (README §4): `now`,
 * `tomorrow`, `in N days`. There is no fourth "already passed" form to build: the server's
 * eligibility rule (coming-up-near-term-plan.md) admits only entries whose `endDate` is today or
 * later — so nothing reaching this feed has ended, and a `startDate` in the past means a span under
 * way, not history this file has to explain away. A span already under way (a straddling run) reads
 * `now`, the same word a span starting today reads; the two are not distinguished, matching the
 * design's own vocabulary of exactly three words.
 *
 * @param {string} startDate the entry's first day, `YYYY-MM-DD`
 * @param {string} todayStr  the reader's today, `YYYY-MM-DD`, or `''` before it is known
 * @returns {?string} null when there is no usable today to count from
 */
function countdownFor(startDate, todayStr) {
  const until = daysBetween(todayStr, startDate);
  if (!Number.isFinite(until)) return null;
  if (until <= 0) return 'now';
  if (until === 1) return 'tomorrow';
  return `in ${until} days`;
}

/**
 * The date-rail box's content for one entry (design README §4, plan §6).
 *
 * @param {string} startDate first day of the span, inclusive
 * @param {string} endDate   last day of the span, inclusive
 * @param {string} todayStr  the reader's today, `YYYY-MM-DD`, or `''` before it is known
 * @returns {{dow: ?string, day: string, month: string, text: string, from: ?string, to: ?string,
 *          isRange: boolean, countdown: ?string}}
 *          `dow` is null on any span (design: "omit for date ranges"). On a span crossing a month,
 *          `day` carries the START day+month (`26 Sept`) and `month` carries the END, dash-led
 *          (`–1 Oct`) — the design's "runs crossing a month use both slots" rule, never collapsed
 *          to a single range. {@code text} is the whole date as the one-line row prints it
 *          (`Sun 13 Dec`, `23–29 Dec`, `30 Dec–2 Jan`); on a span {@code from} and {@code to} are its two
 *          ends, so the row can draw the dash and speak "to" in its place (`23`/`29 Dec`, `30 Dec`/`2 Jan`).
 */
export function buildDateRail(startDate, endDate, todayStr) {
  const singleDay = startDate === endDate;
  // Compared as `YYYY-MM` slices of the ISO strings, not as formatted month NAMES — a name
  // collision across years (an (unrealistic) run spanning August of one year to August of the
  // next) would otherwise read as "same month" and print a false same-month range.
  const crossesMonth = !singleDay && startDate.slice(0, 7) !== endDate.slice(0, 7);

  let dow = null;
  let day;
  let month;
  let text;
  let from = null;
  let to = null;
  if (singleDay) {
    dow = weekday(startDate);
    day = dayNum(startDate);
    month = monthName(startDate);
    text = `${dow} ${day} ${month}`;
  } else if (crossesMonth) {
    day = `${dayNum(startDate)} ${monthName(startDate)}`;
    month = `–${dayNum(endDate)} ${monthName(endDate)}`;
    text = `${day}${month}`;
    from = day;
    to = month.slice(1);
  } else {
    day = `${dayNum(startDate)}–${dayNum(endDate)}`;
    month = monthName(startDate);
    text = `${day} ${month}`;
    from = dayNum(startDate);
    to = `${dayNum(endDate)} ${month}`;
  }

  return {
    dow, day, month, text, from, to, isRange: !singleDay, countdown: countdownFor(startDate, todayStr),
  };
}

/**
 * `12 Sept` — day and house-form short month together, the same two primitives the date rail
 * already formats separately. Used wherever a served date needs a single readable string rather
 * than the rail's split day/month slots — currently only the since-line's "entered the window,
 * {date}" clause (plan §6/P5).
 *
 * @param {string} dateStr an ISO `YYYY-MM-DD` date
 * @returns {string}
 */
export function formatArrivalDate(dateStr) {
  return `${dayNum(dateStr)} ${monthName(dateStr)}`;
}

/**
 * The run types: an entry of one of these never graduates out of Further ahead, whatever its length, watched or not
 * (screen-spec.md D5, amended 2026-12-20). A lane shows one day of a run and opens the map; the row is the only door
 * to the run's sparkline, day strip and threshold line, so hiding it left a run in progress with no way to its
 * details. The test is the TYPE, never {@code startDate !== endDate}: tide runs and supermoons can be one day or
 * several, and the rule must not flip within a family.
 */
export const NEVER_GRADUATES = new Set(['spring-tide', 'king-tide', 'equinox', 'solstice', 'nlc-season']);

/**
 * Whether Further ahead leaves an entry out because This week carries it as a lane: its id is among the lanes' ids and
 * it is not a run ({@link NEVER_GRADUATES}).
 *
 * @param {?{id: string, type: ?string}} entry a served almanac entry
 * @param {?Set<string>} graduatedIds ids of the entries a lane carries
 * @returns {boolean} true when the entry is hidden from the listed feed
 */
export function isGraduated(entry, graduatedIds) {
  if (!entry || !graduatedIds || !graduatedIds.has(entry.id)) return false;
  return !NEVER_GRADUATES.has(entry.type);
}

/**
 * The filter chips (design README §5, plan D6) — five, `All` plus four families. `aurora` is a
 * legal wire family with no chip of its own (unreachable in v1, plan §1.4); it is deliberately
 * absent from every entry below rather than folded into one, so a later chip can claim it without
 * disturbing the other four.
 *
 * @type {Array<{id: string, label: string, families: string[]}>}
 */
export const FILTER_CHIPS = [
  { id: 'all', label: 'All', families: null },
  { id: 'coastal', label: 'Coastal', families: ['coastal'] },
  { id: 'night-sky', label: 'Night sky', families: ['night-sky'] },
  { id: 'sun-moon', label: 'Sun & moon', families: ['sun-moon', 'eclipse'] },
  { id: 'air-dust', label: 'Air & dust', families: ['air', 'dust'] },
];

/**
 * Each chip's served count, from {@code counts.byFamily} (All: {@code fixed + forecast}) — never
 * from the (possibly filtered) rendered list, so a chip's own number cannot change when a DIFFERENT chip is selected (design
 * §7: "counts stay static; they describe the unfiltered set").
 *
 * @param {?object} counts the wire's {@code ComingUpCounts}, or null/undefined before it arrives
 * @returns {Array<{id: string, label: string, count: number}>}
 */
export function chipCounts(counts) {
  const byFamily = counts?.byFamily ?? {};
  // All is fixed + forecast, never the sum of byFamily: a merged card counts under EVERY family it
  // holds there (so the family filter and its chip agree), and summing would count it twice.
  const total = (counts?.fixed ?? 0) + (counts?.forecast ?? 0);
  return FILTER_CHIPS.map((chip) => ({
    id: chip.id,
    label: chip.label,
    count: chip.families
      ? chip.families.reduce((sum, family) => sum + (byFamily[family] ?? 0), 0)
      : total,
  }));
}

/**
 * Each chip's count over a given list of entries, for a list that has had entries taken out of it (Further ahead
 * drops the dates This week already shows as lanes, so the served {@code counts} would promise rows that are not
 * there). The same membership rule as the list itself ({@link matchesFilter}), so a chip's number and its rows agree.
 *
 * @param {Array} entries the entries Further ahead lists, unfiltered
 * @returns {Array<{id: string, label: string, count: number}>}
 */
export function chipCountsOf(entries) {
  const list = Array.isArray(entries) ? entries : [];
  return FILTER_CHIPS.map((chip) => ({
    id: chip.id,
    label: chip.label,
    count: list.filter((entry) => matchesFilter(entry, chip.id)).length,
  }));
}

/**
 * Whether `entry` belongs to the selected chip — `all` always matches, and every other chip
 * matches on {@code entry.family} OR any {@code entry.coincidence[].family} against its own family
 * list (D6's "Sun & moon covers eclipse, Air & dust covers air+dust" mapping) — a merged card is
 * found under every family it holds, exactly as the server counts it.
 */
function matchesFilter(entry, filterId) {
  if (filterId === 'all') return true;
  const chip = FILTER_CHIPS.find((c) => c.id === filterId);
  if (!chip?.families) return false;
  // A merged card is found under EVERY family it holds (its host's and each coincidence line's),
  // which is how the server counts it in byFamily — so a chip's count and its list agree.
  return chip.families.includes(entry.family)
    || (entry.coincidence ?? []).some((line) => chip.families.includes(line.family));
}

/** Every served `action.kind` with a real destination as of P3b (D8) — see {@link buildEntryView}. */
const INTERACTIVE_ACTION_KINDS = ['plan', 'coastal-spots', 'dark-sky-spots'];

/**
 * The two kinds whose destination is the map overlay on {@code action.date} — the only ones that
 * need a colour forecast for that date to open onto anything. `plan` is exempt, but not because
 * its date is always covered (the backend emits a `plan` action at the event's own date anywhere
 * in the 90-day feed): the shell's {@code goToPlan} discards the date and only switches tabs, so a
 * Plan door never opens onto a date at all.
 */
const MAP_ACTION_KINDS = ['coastal-spots', 'dark-sky-spots'];

/** What each withheld map door names, so the note keeps what the served label said. */
const DOOR_NAMES = {
  'coastal-spots': 'Coastal spots',
  'dark-sky-spots': 'Dark-sky spots',
  // A plan entry's chips open the map with no subject filter (plan §11.26).
  plan: 'All spots',
};

/**
 * Every kind whose entry gets the day-chip row when it has a date: the two map doors, which decide
 * the subject filter, and {@code plan}, which filters nothing. The door kind only decides which spots
 * the map shows (plan §11.26).
 */
const CHIP_ACTION_KINDS = [...MAP_ACTION_KINDS, 'plan'];

/**
 * The reason a withheld map door prints in place of its served label — it names the door and the
 * date: `Coastal spots: no forecast for 11 Oct`, `Dark-sky spots: no forecast for 21 Oct`. A
 * missing date reads `Coastal spots: no forecast`.
 */
function withheldNote(kind, dateStr) {
  const door = DOOR_NAMES[kind];
  return dateStr ? `${door}: no forecast for ${formatArrivalDate(dateStr)}` : `${door}: no forecast`;
}

/**
 * The longest run, in days inclusive, that gets a row of per-day doors instead of one. A tide run is
 * five or six days but can be longer (`TideAlmanacSource` walks up to ten days each side), and a run
 * over the cap would silently fall back to the single peak door — the defect the chips fix — so the
 * cap is ten, with the row wrapping to fit. A multi-night supermoon (two or three nights,
 * `dark-sky-spots`) gets chips too. The NLC season is months, so it keeps its single (gated) door.
 */
export const MAX_CHIP_DAYS = 10;

/**
 * The cap for an entry that serves {@code dayMarks} (a merged tide run and supermoon): the union of
 * the two spans can push a long run past {@link MAX_CHIP_DAYS}, and an unchipped run would fall back
 * to its single peak door. Unmerged entries keep the ten.
 */
export const MAX_MARKED_CHIP_DAYS = 14;

/** Whole days a span covers, both ends counted; NaN when either end is not a date. */
function inclusiveSpanDays(startDate, endDate) {
  return daysBetween(startDate, endDate) + 1;
}

/**
 * The span that gets chips, with the entry's {@code dayMarks} (null when it serves none), or null when the entry does
 * not get them: the door kind, both dates, the length cap, and a day to call the peak.
 */
function chipSpan(entry, action) {
  if (!CHIP_ACTION_KINDS.includes(action.kind)) return null;
  const { startDate, endDate } = entry;
  if (!startDate || !endDate) return null;
  const span = inclusiveSpanDays(startDate, endDate);
  const dayMarks = Array.isArray(entry.dayMarks) && entry.dayMarks.length > 0 ? entry.dayMarks : null;
  if (!(span >= 1 && span <= (dayMarks ? MAX_MARKED_CHIP_DAYS : MAX_CHIP_DAYS))) return null;
  // A dateless single-day action keeps its single line: there is no served day to call the peak.
  if (span === 1 && !action.date) return null;
  return { startDate, endDate, dayMarks };
}

/**
 * The first day of the walk and its length. The walk covers the EXTENDED span: a served shoulder day (a near miss
 * just outside the run) sits before the first or after the last run day. The chip-count caps count run days only.
 */
function walkSpan(ranges, startDate, endDate) {
  const shoulderDates = ranges
    .filter((r) => r.shoulder === true)
    .map((r) => r.date)
    .sort(compareText);
  const walkStart = shoulderDates.length > 0 && shoulderDates[0] < startDate ? shoulderDates[0] : startDate;
  const lastShoulder = shoulderDates.at(-1);
  const walkEnd = lastShoulder !== undefined && lastShoulder > endDate ? lastShoulder : endDate;
  return { walkStart, walkDays: inclusiveSpanDays(walkStart, walkEnd) };
}

/** One drawn day's chip; {@code served} is its {@code dayRanges} row, if any. */
function dayChip(date, served, monthWord, {
  peakDate, dayMarks, todayStr, forecastDates,
}) {
  const gone = date < todayStr;
  const known = Array.isArray(forecastDates);
  return {
    date,
    dow: weekday(date),
    day: dayNum(date),
    monthWord,
    dateLabel: `${weekday(date)} ${dayNum(date)} ${monthName(date)}`,
    today: date === todayStr,
    gone,
    peak: date === peakDate,
    marks: dayMarks
      ? dayMarks.filter((m) => m.date === date).map(({ label, family }) => ({ label, family }))
      : null,
    // Served per-day tidal range (supermoon-tide-run-plan S4); `rangePeak` is the server's.
    rangeMetres: typeof served?.rangeMetres === 'number' ? served.rangeMetres : null,
    rangePeak: Boolean(served?.peak),
    // A near-miss day beside the run (tide-source-integrity-plan.md P3): drawn outlined, never ranked
    // as a peak, and never one of the run's days.
    shoulder: served?.shoulder === true,
    // Served rank of the day's range among the past year's (tide-range-rank-plan R1), or null.
    rangePercentile: Number.isInteger(served?.rangePercentile) ? served.rangePercentile : null,
    live: !gone && (!known || forecastDates.includes(date)),
  };
}

/**
 * The per-day door chips for a dated entry, or null when the entry does not get them. The rule is
 * keyed on the door KIND, never on the family: any {@code coastal-spots}, {@code dark-sky-spots} or
 * {@code plan} entry whose span is at most {@link MAX_CHIP_DAYS} days. A single-day entry (a meteor
 * shower, a supermoon night, an eclipse) gets a one-chip row, so the same fact is not drawn two ways
 * a few cards apart (owner decision 2026-10-07, plan §11.26); the kind decides only which spots the
 * chip's map shows. A months-long season and a single-day entry whose action carries no date are
 * null; so is a reversed or unparseable span (never an empty list).
 *
 * <p>Each chip is {@code {date, dow, day, monthWord, dateLabel, today, gone, peak, marks, live}}:
 * {@code peak} is the served action date (the day the card's figures describe), {@code marks} the
 * served {@code dayMarks} on that date ({@code [{label, family}]}, in served order, possibly empty)
 * or null on EVERY chip of an entry that serves none — decided once per entry, so an unmerged card
 * keeps its {@code peak} word and a merged one takes "peak" only from a served {@code peak} mark
 * (a partial-coverage run's action date is its figures day, not a true peak), {@code today} the
 * reader's today, {@code gone} is a day before today (the forecast window reaches two days back, so
 * a passed day can still be listed, and the Map tab refuses a past date), {@code monthWord} is set
 * only on the first chip of a NEW month when the run crosses one, and {@code live} is never true for
 * a gone day and otherwise follows the same three-valued contract as the single door's withholding
 * — null or undefined {@code forecastDates} is not known yet (every day live), an array is known
 * (live iff it lists the date). A today whose light has passed stays live, as the single door does.
 * Lookups of served dates in the client's forecast-date domain, a comparison against
 * {@code todayStr} and a walk of a served span: the already-licensed filter/map/select class (plan
 * §11.25), not a new derivation.
 *
 * @returns {?Array<object>}
 */
function buildDayChips(entry, action, todayStr, forecastDates) {
  const span = chipSpan(entry, action);
  if (span === null) return null;
  const { startDate, endDate, dayMarks } = span;
  const ranges = Array.isArray(entry.dayRanges) ? entry.dayRanges : [];
  const { walkStart, walkDays } = walkSpan(ranges, startDate, endDate);
  const context = {
    peakDate: action.date, dayMarks, todayStr, forecastDates,
  };
  const chips = [];
  let previousMonth = null;
  for (let i = 0; i < walkDays; i += 1) {
    const date = new Date(atMidday(walkStart).getTime() + i * 86400000).toISOString().slice(0, 10);
    const served = ranges.find((r) => r.date === date);
    const shoulder = served?.shoulder === true;
    // A shoulder before today is dropped (client side, via the appNow()-derived todayStr, beside the
    // `gone` logic): it is context for a run already under way, not a day to look back at. A filter
    // over served values, licensed in architecture-decisions.md.
    if (shoulder && date < todayStr) continue;
    // A day outside the run that is not a served shoulder cannot occur on a well-formed wire (a
    // shoulder per side, adjacent to the run) but is skipped rather than drawn as a run day.
    if (!shoulder && (date < startDate || date > endDate)) continue;
    const month = monthName(date);
    const crossed = previousMonth !== null && month !== previousMonth;
    previousMonth = month;
    chips.push(dayChip(date, served, crossed ? month : null, context));
  }
  return chips;
}

/** Track geometry of the range bars (px): the bar's floor and the track's height. */
const RANGE_BAR_FLOOR_PX = 13;
const RANGE_BAR_SPAN_PX = 19;
const RANGE_BAR_FLAT_PX = 18;
/** A day ranking in the biggest this-many percent of the year wears the "big" tier. */
export const BIG_RANGE_PERCENTILE = 5;

/**
 * The scale of a chip row's range bars, or null unless at least two chips carry a served range (a
 * single value has no scale). {@code min}/{@code max} span the run's days; {@code lo}/{@code hi} also
 * take in the served average so the dashed line always sits inside the bars' track. {@code
 * hasPercentiles} is true only when every ranged day serves one (the server's all-or-none rule).
 * Shoulder chips (near-miss days beside the run) are ranged chips like any other, so their values
 * are inside {@code min}/{@code max}: an outlined bar must never overflow the track.
 * Geometry over served values: the licensed filter/map class.
 */
function buildRangeScale(dayChips, average) {
  if (dayChips === null) return null;
  const ranged = dayChips.filter((c) => c.rangeMetres !== null);
  if (ranged.length < 2) return null;
  const values = ranged.map((c) => c.rangeMetres);
  const min = Math.min(...values);
  const max = Math.max(...values);
  return {
    min,
    max,
    lo: average === null ? min : Math.min(min, average),
    hi: average === null ? max : Math.max(max, average),
    hasPercentiles: ranged.every((c) => c.rangePercentile !== null),
  };
}

/**
 * The height in px (13..32) of a range bar, or of the average line, on a scale from
 * {@code buildRangeScale}; every bar is 18px when the scale is flat.
 */
export function rangeBarHeight(value, scale) {
  if (scale.hi === scale.lo) return RANGE_BAR_FLAT_PX;
  return Math.round(RANGE_BAR_FLOOR_PX + ((value - scale.lo) / (scale.hi - scale.lo)) * RANGE_BAR_SPAN_PX);
}

/**
 * The card's single door. With chips each day carries its own state, so the single-door gate does not apply: it
 * serves only a map entry over the cap (the months-long NLC season, or a run longer than its cap) or one with no
 * served date.
 */
function singleDoor(action, dayChips, forecastDates) {
  const actionWithheld = dayChips === null
    && MAP_ACTION_KINDS.includes(action.kind)
    && Array.isArray(forecastDates)
    && !forecastDates.includes(action.date);
  return {
    interactive: dayChips === null && INTERACTIVE_ACTION_KINDS.includes(action.kind) && !actionWithheld,
    doorNoun: dayChips === null ? null : DOOR_NAMES[action.kind],
    actionWithheld,
    actionNote: actionWithheld ? withheldNote(action.kind, action.date) : null,
  };
}

/**
 * Turns one wire entry into the view a card renders. Almost entirely a pass-through — P2 already
 * decided every fact, tag and label — plus two client-only additions: the date rail (needs the
 * reader's clock, which the server does not have) and {@code isNew} (plan D3/D12 — whether this
 * entry arrived since the reader last opened the tab, computed by {@code utils/comingUpArrivals.js}'s
 * {@code isNewEntry}, the ONE per-user-join derivation this file threads through rather than owns; see
 * that module's class doc for why the computation lives there and not here). {@code detail} (one plain
 * sentence) passes through for the opened row to lead with when the entry has no {@code prose}.
 *
 * <p>All three served actions now have a real destination (plan §6b, D8): {@code plan} switches tabs
 * and focuses Plan; {@code coastal-spots}/{@code dark-sky-spots} open the map overlay through the
 * new {@code kind:'further-ahead'} channel. {@code interactive} names all three — the P3a-era refusal
 * (the map channel did not exist yet) no longer applies.
 *
 * <p>A map door ({@code coastal-spots}/{@code dark-sky-spots}) is also withheld when the reader holds
 * no colour forecast for its date. The feed covers 90 days but the client holds colour forecasts for
 * only the next few, so "Show coastal spots for 11 Oct" days ahead would open a map of unscored pins
 * (an owner decision, 2026-10-07 — plan §11.24). That is a lookup of the action date in the client's
 * forecast-date domain ({@code App}'s {@code allDates}, the one the Map tab windows on) — the
 * already-licensed filter/map/select class CLAUDE.md's Backend-heavy bullet names, not a new client
 * aggregation. It is a PROXY for "would the overlay draw anything scored": the list is the union over
 * every visible location of dates with a sunrise or sunset row, so a date can be listed on one inland
 * location's row while every seascape pin is unscored. It lives client-side because
 * {@code GET /api/almanac} is day-cached and ETag-shared, while which dates carry a forecast changes
 * every pipeline cycle. A withheld view carries {@code actionWithheld: true} and {@code actionNote},
 * the reason the card prints in place of the served label; a live door carries {@code false} and
 * null. {@code plan} actions are never withheld: their single-line destination is the tab, not a date.
 *
 * <p>The list is three-valued. {@code null}/{@code undefined} means the forecast is not known yet,
 * and no door is withheld — the card renders as it did before the gate, making no claim either way.
 * An array means known: a map door is withheld when its date is not in it, so an empty array
 * withholds every one.
 *
 * <p>Every dated entry of at most {@link MAX_CHIP_DAYS} days ({@link MAX_MARKED_CHIP_DAYS} when it
 * serves {@code dayMarks}) gets {@code dayChips} instead of that
 * single door (plan §11.25, §11.26 — an exception to §6's one action link and D8's single card
 * action): one door per day of a run, because its single door named only the peak day and left the
 * reachable days with nowhere to go, and a one-box row for a single-day entry so the same fact is
 * not drawn two ways. That includes {@code plan} entries, whose chips open the map unfiltered. So
 * this single-door withholding now serves only a map entry over the cap (the months-long NLC
 * season, or a run longer than its cap) or one with no served date.
 * With chips the card is no longer the control, so {@code interactive}, {@code actionWithheld} and
 * {@code actionNote} are all false/null — each chip carries its own state — and {@code doorNoun}
 * names the door for the row's lead word and group label.
 *
 * @param {object}  entry        a {@code ComingUpEntry} as served
 * @param {string}  todayStr     the reader's today, `YYYY-MM-DD`
 * @param {?string} lastSeenDate the reader's stored `comingUpLastSeenDate`, or null/undefined
 *                               before it is known — passed to {@code isNewEntry} unchanged
 * @param {?Array<string>} forecastDates the dates (`YYYY-MM-DD`) the reader holds a colour forecast
 *                               for; null/undefined means not known yet and withholds nothing, an
 *                               empty array means known-empty and withholds every map door
 * @returns {object} the view model
 */
export function buildEntryView(entry, todayStr, lastSeenDate, forecastDates) {
  const action = entry.action ?? { label: '', kind: null, date: entry.startDate };
  const dayChips = buildDayChips(entry, action, todayStr, forecastDates);
  const rangeAverage = typeof entry.rangeAverageMetres === 'number' ? entry.rangeAverageMetres : null;
  const door = singleDoor(action, dayChips, forecastDates);
  return {
    id: entry.id,
    type: entry.type,
    startDate: entry.startDate,
    // Passed through for the watch match (utils/watchedDates.js): the entry's own span and, on a merged entry, the
    // tide's own days.
    endDate: entry.endDate,
    dayRanges: entry.dayRanges ?? null,
    inNext4Days: overlapsNext4Days(entry, todayStr),
    family: entry.family,
    isForecast: entry.kind === 'FORECAST',
    rail: buildDateRail(entry.startDate, entry.endDate, todayStr),
    title: entry.title,
    superlative: entry.superlative ?? null,
    metric: entry.metric ?? null,
    prose: entry.prose ?? null,
    // The one or two plain sentences the opened row leads with when the entry carries no prose (SB3).
    detail: entry.detail ?? null,
    facts: entry.facts ?? [],
    threshold: entry.threshold ?? null,
    action,
    interactive: door.interactive,
    dayChips,
    rangeAverage,
    rangeScale: buildRangeScale(dayChips, rangeAverage),
    doorNoun: door.doorNoun,
    actionWithheld: door.actionWithheld,
    actionNote: door.actionNote,
    // Tide entries only (P2); the sparkline (plan §6b) and the coincidence card (D10) are both
    // straight passthroughs — nothing here is derived, only placed.
    tide: entry.tide ?? null,
    coincidence: entry.coincidence ?? null,
    joinNote: entry.joinNote ?? null,
    // Lite only: the server stripped this card's event-water rows (tide-light-pro-plan.md B2). A bare
    // passthrough; WindowFirstComingUp decides which single card carries the Pro door.
    lightRowsWithheld: entry.lightRowsWithheld === true,
    // The NEW flag + fresh box-shadow (design §4, plan P5) — D12's per-user-join computation,
    // imported rather than re-derived here (see this file's own class doc and comingUpArrivals.js's).
    isNew: isNewEntry(entry, lastSeenDate),
    // A Met Office warning entry (W3b), reconciled against the polled warnings by `reconcileFeed`: `warning` is the
    // polled warning the card draws from. It has no map door and no per-day chips (the plan door is its own button
    // inside the card), so those are cleared whatever the served `plan` action would otherwise have built.
    ...(isWarningEntry(entry) ? {
      warning: entry.warning ?? null,
      // A warning is never an arrival: it carries no rarity, so it never earns the NEW flag or the fresh shadow.
      isNew: false,
      interactive: false, dayChips: null, rangeScale: null, doorNoun: null, actionWithheld: false, actionNote: null,
    } : {}),
  };
}

/**
 * Groups already-filtered, already-ordered views into month sections (design README §4's month
 * rule; plan §6). Never re-sorts — {@code AlmanacService} already sorts by start date, and a run
 * grouping by consecutive month is only correct because the input stays chronological.
 *
 * <p>Grouped on the entry's OWN start month, even for a run that crosses one — the design bundle
 * groups its month-crossing tide run (26 Sept – 1 Oct) under September, the month it begins, and
 * does not duplicate it under October.
 *
 * @param {Array} views entry views, in server order
 * @returns {Array<{key: string, monthLabel: string, year: string, entries: Array}>}
 */
export function groupEntriesByMonth(views) {
  const groups = [];
  let current = null;
  for (const view of views) {
    const year = view.startDate.slice(0, 4);
    const monthLabel = monthName(view.startDate);
    const key = view.startDate.slice(0, 7);
    if (!current || current.key !== key) {
      current = { key, monthLabel, year, entries: [] };
      groups.push(current);
    }
    current.entries.push(view);
  }
  return groups;
}

/**
 * The full pipeline: filter the wire entries by the active chip, build each survivor's view, then
 * group the survivors by month, with the reader's unlisted watches in their own date's month. The one function
 * {@code FurtherAhead} actually calls; the pieces above are exported separately because each is independently worth
 * a focused test.
 *
 * <p>An entry in {@code keepIds} (a watched one) shows under every filter, and so does every unlisted watch (strip-back
 * plan, SB3: there is no Watching group, so a watch must never vanish behind a chip).
 *
 * @param {Array}   entries      the wire's {@code ComingUpEntry[]}, or undefined before it arrives
 * @param {string}  todayStr     the reader's today, `YYYY-MM-DD`
 * @param {string}  filterId     the active chip's id, e.g. `'all'`
 * @param {?string} lastSeenDate the reader's stored `comingUpLastSeenDate`, or null/undefined
 * @param {?Array<string>} forecastDates the dates the reader holds a colour forecast for (null:
 *                               not known yet), handed to {@link buildEntryView} unchanged
 * @param {object} [options]
 * @param {?Set<string>} [options.keepIds] entry ids that show whatever the filter says
 * @param {Array<{key: string, date: string}>} [options.unlisted] watches the served feed no longer names
 * @returns {Array} month groups: {@code entries} (the filtered, view-built entries) and {@code items}, the same
 *          entries and the unlisted rows in date order ({@code {type: 'entry', view}} or
 *          {@code {type: 'unlisted', row}})
 */
export function buildChronology(entries, todayStr, filterId, lastSeenDate, forecastDates, options = {}) {
  const { keepIds = null, unlisted = [] } = options;
  const views = Array.isArray(entries)
    ? entries
      .filter((entry) => matchesFilter(entry, filterId) || (keepIds !== null && keepIds.has(entry.id)))
      .map((entry) => buildEntryView(entry, todayStr, lastSeenDate, forecastDates))
    : [];
  const groups = groupEntriesByMonth(views).map((group) => ({
    ...group,
    items: group.entries.map((view) => ({ type: 'entry', view, date: view.startDate })),
  }));
  for (const row of unlisted) {
    const key = row.date.slice(0, 7);
    let group = groups.find((each) => each.key === key);
    if (!group) {
      const { monthLabel, year } = groupEntriesByMonth([{ startDate: `${key}-01` }])[0];
      group = {
        key, monthLabel, year, entries: [], items: [],
      };
      groups.push(group);
    }
    // After every entry that starts on or before its date, so a row never jumps ahead of an entry it follows.
    let at = group.items.length;
    while (at > 0 && group.items[at - 1].date > row.date) at -= 1;
    group.items.splice(at, 0, { type: 'unlisted', row, date: row.date });
  }
  return groups.sort((a, b) => a.key.localeCompare(b.key));
}
