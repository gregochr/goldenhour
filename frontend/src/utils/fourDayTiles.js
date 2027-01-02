import { laneDates, lastPlanDateStr, PLAN_OWNED_DAYS } from './comingUpHandoff.js';
import { shiftDateStr } from './mapDates.js';
import { topicStyle } from './topicPalette.js';
import { formatDate } from './intlFormat.js';

/**
 * The "Next four days" topic tiles' model — now the source of This week's day lanes, which
 * {@link buildGlanceLanes} re-buckets and {@code WindowGlanceLanes} draws through {@code WindowFirstHeatStrip}
 * (days-ahead-lanes-plan.md; it began as the stacked day-header pills of glance-topic-strip-plan.md). It began as
 * the Coming up tab's block of the same name (coming-up-glance-plan §3 T1), which that plan moved here, and
 * it replaced the hot-topics-by-day C1 lanes ({@code fourDayLanes.js}) before that.
 *
 * <p><b>Pure, client-side, and licensed as a filter/map member</b> (architecture-decisions
 * "Backend-heavy"): it only re-buckets {@code briefing.hotTopics} by date (through the shared
 * {@link laneDates}), copies the served {@code glance} fields onto a chip, and reads the served
 * almanac entries to name a jump target. It prints no fact the server did not state — the chip's
 * value, short value and badge are the served {@code HotTopic.glance} (B1), never derived here.
 *
 * <p><b>One chip per family per day.</b> A topic's group is its served {@code family} (snow, mist), or its
 * {@code type} when it has none. A plain chip is the first topic of that type in served order; its {@code glance} is
 * the first non-null one among that type's topics that day. A family chip is named by the served
 * {@code familyLabel}, says its members' served {@code glance.inFamily} parts joined " · " (the client composes
 * none of it), takes its icon and colour from the first member and its tap from one member. Every chip's
 * {@code events} list the SUNRISE/SUNSET windows its topics land on (chronological order), and the chips keep the
 * served list's order (§1.9: the order is the server's, never re-ranked here).
 *
 * <p><b>The jump rule (§2.3).</b> A chip jumps only to a RENDERED almanac entry whose OWN span covers
 * the chip's date. For a tide that span is the tide's own days (see {@link tideSpan}): an unmerged
 * entry's {@code startDate..endDate}, or a merged entry's {@code dayRanges}, because a merged entry's
 * own dates are the UNION of every topic it carries. For every other type it is
 * {@code startDate <= date <= endDate}. There is no "next run in the list" fallback: a run
 * whose entry is not rendered (filtered out, or not yet loaded) gets no jump, and aiming its chip
 * at next month's run would be a lie.
 *
 * <p><b>The Map door</b> belongs to weather chips only, and only for a date the reader holds a colour
 * forecast for. {@code forecastDates} is three-valued: null is "not known yet" and withholds nothing;
 * an array, even an empty one, is known (the shell passes {@code []} when it has no Map door).
 *
 * <p><b>The tap target is a window key</b>, never "the date + sunset": the first key
 * {@code topicWindowKeys} produced on that date that Plan actually renders ({@code openableKeys}). With
 * none, it is null and the caller falls back to plain {@code goToPlan()}.
 */

/**
 * HotTopic type → the almanac {@code ComingUpEntry.type} values that describe the same event.
 *
 * <p>The vocabularies differ (hot topics are {@code SPRING_TIDE}/{@code NLC}, the almanac
 * {@code spring-tide}/{@code nlc-season}), so this is an explicit map rather than a case
 * conversion. Types with no entry (aurora, dust, inversion …) have no almanac counterpart, so their
 * jump is always null.
 */
export const ALMANAC_TYPES_BY_TOPIC = {
  // Either tide type for either topic: the topic and the almanac can disagree on king vs spring.
  KING_TIDE: ['king-tide', 'spring-tide'],
  SPRING_TIDE: ['king-tide', 'spring-tide'],
  SUPERMOON: ['supermoon'],
  METEOR: ['meteor'],
  NLC: ['nlc-season'],
  EQUINOX: ['equinox'],
  ECLIPSE: ['eclipse'],
  LUNAR_ECLIPSE: ['lunar-eclipse'],
};

const SUNRISE = 'SUNRISE';
const SUNSET = 'SUNSET';
const NIGHT = 'NIGHT';
const TIDE_TOPICS = new Set(['KING_TIDE', 'SPRING_TIDE']);

/**
 * The dates a served topic covers FOR THE LANES. A NIGHT topic (aurora, NLC) covers its own dusk date(s) only
 * ({@code date}…{@code endDate}) — not the next morning its second window falls on — so a one-night aurora is a
 * one-column lane and an NLC dated on the last day does not "continue after". Every other topic covers the dates
 * its windows land on ({@link laneDates}).
 */
function laneCoveredDates(topic) {
  if (topic.eventType === NIGHT) {
    const dates = [];
    const last = topic.endDate ?? topic.date;
    for (let d = topic.date; d <= last; d = shiftDateStr(d, 1)) dates.push(d);
    return dates;
  }
  return [...new Set(laneDates(topic).map((item) => item.date))];
}

/**
 * The identity of the EVENT a served topic is one day of: the topic itself ({@code type} and {@code date}), or,
 * for a tide, its whole run — keyed on the served {@code tideRun.runStart} (the run's real first date, which may
 * lie before the served window) when it is a string, else (an old cached briefing, or Lite, whose {@code tideRun}
 * is null and so never reaches here) on the windowed count: the run's first date is {@code date - (dayNumber - 1)}.
 * Two separate MIST topics on adjacent days are two events; a four-day spring run is one.
 */
function eventIdOf(topic) {
  const run = topic.tideRun;
  if (TIDE_TOPICS.has(topic.type) && typeof run?.runStart === 'string') {
    return `TIDE:${run.runLabel ?? ''}:${run.runStart}`;
  }
  if (TIDE_TOPICS.has(topic.type) && run?.dayNumber >= 1 && run?.dayCount >= 1) {
    return `TIDE:${run.runLabel ?? ''}:${run.dayCount}:${shiftDateStr(topic.date, 1 - run.dayNumber)}`;
  }
  return `${topic.family ?? topic.type}:${topic.date}`;
}

const RELATIVE = ['today', 'tomorrow', 'in 2 days', 'in 3 days'];
const RELATIVE_SHORT = ['today', 'tmrw', '+2', '+3'];

/** `Fri` — short weekday, en-GB, noon UTC so no zone moves the date. */
function dow(dateStr) {
  return formatDate(new Date(`${dateStr}T12:00:00Z`), 'en-GB', { weekday: 'short', timeZone: 'UTC' });
}

/** `12` — day of the month. */
function dayNum(dateStr) {
  return formatDate(new Date(`${dateStr}T12:00:00Z`), 'en-GB', { day: 'numeric', timeZone: 'UTC' });
}

/** Whether an almanac entry is, or carries (in a coincidence line), one of these almanac types. */
export function holdsType(entry, wanted) {
  return wanted.includes(entry?.type)
    || (entry?.coincidence ?? []).some((line) => wanted.includes(line?.type));
}

/**
 * The tide's OWN first and last day inside an almanac entry — decided from the tide's own span, never
 * from a span that may belong to something else.
 *
 * <p>An unmerged tide entry ({@code coincidence} empty) is the tide's own span: its
 * {@code startDate..endDate}. A MERGED entry's {@code startDate}/{@code endDate} are the UNION of every
 * merged topic's span ({@code ComingUpAssembler.mergeEntries}) — a tide that ends on day 4 merged with
 * a supermoon that runs to day 7 has an {@code endDate} on day 7 — so those dates are NEVER read. The
 * tide's own days ride {@code dayRanges}, "carried onto a merged entry whichever topic hosts". A merged
 * entry with no {@code dayRanges} offers no evidence, so it has no span.
 *
 * @param {object} entry a served almanac entry that holds a tide
 * @returns {?{first: string, last: string}} the tide's days, or null when the entry offers no evidence
 */
export function tideSpan(entry) {
  if ((entry.coincidence ?? []).length === 0) {
    return entry.startDate && entry.endDate ? { first: entry.startDate, last: entry.endDate } : null;
  }
  const days = (entry.dayRanges ?? []).filter((d) => d?.shoulder !== true).map((d) => d?.date).filter(Boolean).sort();
  return days.length > 0 ? { first: days[0], last: days[days.length - 1] } : null;
}

/** Whether an entry's own span covers {@code date}, for a chip of this topic type (§2.3). */
function entryCovers(entry, type, date) {
  if (TIDE_TOPICS.has(type)) {
    const span = tideSpan(entry);
    return span !== null && span.first <= date && date <= span.last;
  }
  return Boolean(entry.startDate) && entry.startDate <= date && date <= (entry.endDate ?? entry.startDate);
}

/**
 * The rendered list entry a chip scrolls to, or null.
 *
 * <p>Matches {@code entry.type} <b>or</b> any {@code coincidence[].type} (a merged card takes its
 * host's type, the rule {@code matchesFilter} already uses), restricted to entries the month list is
 * rendering under the active chip, and to those whose own span covers {@code date}. The earliest
 * start wins when several do.
 */
function jumpFor(type, date, entries, rendered) {
  const wanted = ALMANAC_TYPES_BY_TOPIC[type];
  if (!wanted || !Array.isArray(entries)) return null;
  const hits = entries
    .filter((entry) => entry?.id != null && rendered.has(entry.id) && holdsType(entry, wanted)
      && entryCovers(entry, type, date))
    .sort((a, b) => (a.startDate < b.startDate ? -1 : a.startDate > b.startDate ? 1 : 0));
  return hits.length > 0 ? { entryId: hits[0].id } : null;
}

/**
 * The records that speak for a type's chip on a date.
 *
 * <p>Lane identity: only the records whose topic really covers this date speak for the chip, so a NIGHT topic's
 * spill onto the next morning never lends its glance or routes to another night's topic merged beside it. An
 * event that BEGAN before this date (a night topic read on its next morning) has no covering record: it is
 * built from the records whose topic covers the PREVIOUS date, so the strip can still show it
 * ({@code buildGlanceLanes}).
 */
function recordsFor(date, allRecords) {
  const covering = allRecords.filter(({ topic }) => laneCoveredDates(topic).includes(date));
  if (covering.length > 0) return { records: covering, coversDay: true };
  const began = allRecords.filter(({ topic }) => laneCoveredDates(topic).includes(shiftDateStr(date, -1)));
  return { records: began.length > 0 ? began : allRecords, coversDay: false };
}

/** The first window key on these records that Plan renders, or null. */
function targetOf(records, openable) {
  for (const { item } of records) {
    if (item.key && openable.has(item.key)) return item.key;
  }
  return null;
}

/** The Map door of a weather chip, or null without a Map or a forecast for the date. */
function mapDoorOf(date, records, glanceRecord, ctx) {
  if (!ctx.hasMapDoor || !(ctx.forecastDates == null || ctx.forecastDates.includes(date))) return null;
  // The window of the topic that SUPPLIED the glance (its text names that light), else the first
  // record's, else the default for an unanchored topic.
  const eventType = glanceRecord?.item.window ?? records[0].item.window
    ?? (records[0].topic.eventType === NIGHT ? SUNSET : SUNRISE);
  return { date, eventType };
}

/** The distinct non-empty values, in the order given. */
function distinct(values) {
  return [...new Set(values.filter(Boolean))];
}

/**
 * The member a family chip's press goes to: the first whose window can still be opened, else the first. Type, event and
 * door all come from this one record, so this afternoon's "Snow" never opens this morning's sunrise.
 */
function tapRecordOf(records, openable) {
  return records.find(({ item }) => item.key && openable.has(item.key)) ?? records[0];
}

/** A plain chip's parts: its type's own name, its served {@code glance.value}, its routes from all its records. */
function typeParts(date, records, ctx, style, glanceRecord) {
  const glance = glanceRecord?.topic.glance ?? null;
  return {
    name: style.name,
    value: glance?.value ?? null,
    memberNames: [],
    tapType: records[0].topic.type,
    mapDoor: glance?.weather === true ? mapDoorOf(date, records, glanceRecord, ctx) : null,
    target: targetOf(records, ctx.openable),
  };
}

/** A family chip's parts: the served family line, the tap from one member, the members' names. */
function familyParts(date, records, ctx, style) {
  const tap = tapRecordOf(records, ctx.openable);
  const names = records.map(({ topic }) => topicStyle(topic.type, topic.label, ctx.palette).name);
  return {
    name: records[0].topic.familyLabel ?? style.name,
    value: distinct(records.map(({ topic }) => topic.glance?.inFamily)).join(' · ') || null,
    memberNames: distinct(names),
    tapType: tap.topic.type,
    mapDoor: tap.topic.glance?.weather === true ? mapDoorOf(date, [tap], tap, ctx) : null,
    target: targetOf([tap], ctx.openable),
  };
}

/**
 * Builds the chip for one group (a topic type, or a family) on one date.
 *
 * @param {string} date the tile's date
 * @param {Array<{topic: object, item: object, index: number}>} allRecords the group's topics landing on {@code date},
 *        each with the lane item (date, window, key) that put it there and its place in the served list, in served order
 */
function buildChip(date, allRecords, ctx) {
  const { records, coversDay } = recordsFor(date, allRecords);
  const first = records[0].topic;
  const style = topicStyle(first.type, first.label, ctx.palette);
  const glanceRecord = records.find((r) => r.topic?.glance) ?? null;
  const glance = glanceRecord?.topic.glance ?? null;

  const windows = new Set(records.map((r) => r.item.window).filter(Boolean));
  const events = [SUNRISE, SUNSET].filter((w) => windows.has(w));
  const parts = first.family
    ? familyParts(date, records, ctx, style)
    : typeParts(date, records, ctx, style, glanceRecord);
  const tide = TIDE_TOPICS.has(first.type);

  return {
    key: `${date}:${first.type}`,
    type: first.type,
    name: parts.name,
    colour: style.colour,
    value: parts.value,
    badge: glance?.badge ?? null,
    night: first.night === true,
    order: Math.min(...records.map((r) => r.index)),
    memberNames: parts.memberNames,
    tapType: parts.tapType,
    eventId: eventIdOf(first),
    topicDate: first.date,
    showerName: first.showerName ?? null,
    runStart: tide ? (first.tideRun?.runStart ?? null) : null,
    runEnd: tide ? (first.tideRun?.runEnd ?? null) : null,
    coversDay,
    events,
    jump: jumpFor(first.type, date, ctx.entries, ctx.rendered),
    mapDoor: parts.mapDoor,
    target: parts.target,
  };
}

/** The set itself, or a set of the list (empty when there is none). */
function asSet(value) {
  return value instanceof Set ? value : new Set(value ?? []);
}

/** date → group (family, else type) → [{topic, item, index}] over the Plan days, both levels in served order. */
function bucketByDate(hotTopics, dayDates, todayStr) {
  const lastPlan = lastPlanDateStr(todayStr);
  const byDate = new Map(dayDates.map((date) => [date, new Map()]));
  hotTopics.forEach((topic, index) => {
    if (!topic?.type || !topic.date) return;
    // Prefixed so a family can never share a key with a type of the same name.
    const group = topic.family ? `family:${topic.family}` : topic.type;
    for (const item of laneDates(topic)) {
      if (item.date < todayStr || item.date > lastPlan) continue;
      const groups = byDate.get(item.date);
      if (!groups.has(group)) groups.set(group, []);
      groups.get(group).push({ topic, item, index });
    }
  });
  return byDate;
}

/**
 * Builds the four day tiles.
 *
 * @param {object} args
 * @param {string} args.todayStr the reader's UK today, `YYYY-MM-DD` (from {@code appNow}, Rewind)
 * @param {?Array} args.hotTopics the live {@code briefing.hotTopics}; null/undefined before it arrives
 * @param {?Array} [args.entries] the served almanac entries ({@code feed.entries})
 * @param {Set<string>|Array<string>} [args.renderedEntryIds] ids of the entries the month list is
 *        rendering now (it is chip-filtered); a jump never targets anything else
 * @param {Set<string>|Array<string>} [args.openableKeys] the `date:TYPE` keys of Plan's window cards
 * @param {?Array<string>} [args.forecastDates] the dates the reader holds a colour forecast for; null
 *        is "not known" and withholds no Map door, an array (even empty) is known
 * @param {object} args.palette the theme's palette (`paletteFor(theme)`): the chips' colours
 * @param {boolean} [args.hasMapDoor] whether the caller can open the Map; false makes every
 *        {@code mapDoor} null so the spoken destination and the tap route cannot disagree
 * @returns {{days: Array<object>, topicCount: ?number}} the four tiles, each with its chips, and the
 *          number of distinct topic types across them — null while {@code hotTopics} has not arrived
 */
export function buildFourDayTiles({
  todayStr, hotTopics, palette, entries = null, renderedEntryIds = null, openableKeys = null,
  forecastDates = null, hasMapDoor = true,
}) {
  if (!todayStr) return { days: [], topicCount: null };

  const dayDates = Array.from({ length: PLAN_OWNED_DAYS }, (_, i) => shiftDateStr(todayStr, i));
  const ctx = {
    palette,
    entries,
    hasMapDoor,
    forecastDates: Array.isArray(forecastDates) ? forecastDates : null,
    openable: asSet(openableKeys),
    rendered: asSet(renderedEntryIds),
  };

  const days = dayDates.map((date, i) => ({
    date,
    dow: dow(date),
    dayNum: dayNum(date),
    relative: RELATIVE[i],
    relativeShort: RELATIVE_SHORT[i],
    today: i === 0,
    chips: [],
  }));
  if (!Array.isArray(hotTopics)) return { days, topicCount: null };

  const byDate = bucketByDate(hotTopics, dayDates, todayStr);

  const seenTypes = new Set();
  for (const day of days) {
    day.chips = [...byDate.get(day.date).values()].map((records) => buildChip(day.date, records, ctx));
    for (const chip of day.chips) seenTypes.add(chip.type);
  }

  return { days, topicCount: seenTypes.size };
}

/** The order lanes claim rows in: runs across days, then the reader's watched dates, then single-day lanes. */
function rowClass(lane) {
  if (lane.endCol > lane.startCol) return 0;
  return lane.mine === true ? 1 : 2;
}

/**
 * First-fit rows, in {@link rowClass} order and then longest span first, so a watched date never pushes a run down and
 * leaves a hole under another day's label: sets each lane's {@code row} and sorts the list into DOM order (row, then
 * column), both in place.
 *
 * @param {Array<object>} lanes the lanes to place
 * @param {Array<Set<number>>} [occupied] the columns already taken on each row, top row first (the warnings')
 * @returns {Array<object>} the same list, sorted
 */
export function assignRows(lanes, occupied = []) {
  const rows = occupied.map((taken) => new Set(taken));
  const byPriority = [...lanes].sort((a, b) => rowClass(a) - rowClass(b)
    || (b.endCol - b.startCol) - (a.endCol - a.startCol)
    || a.startCol - b.startCol || (a.order ?? 0) - (b.order ?? 0));
  for (const lane of byPriority) {
    let row = rows.findIndex((taken) => {
      for (let c = lane.startCol; c <= lane.endCol; c += 1) if (taken.has(c)) return false;
      return true;
    });
    if (row < 0) { rows.push(new Set()); row = rows.length - 1; }
    for (let c = lane.startCol; c <= lane.endCol; c += 1) rows[row].add(c);
    lane.row = row + 1;
  }
  return lanes.sort((a, b) => a.row - b.row || a.startCol - b.startCol);
}

/**
 * The This week "days ahead" lanes (days-ahead-lanes-plan.md §2): the four days' chips re-bucketed into one lane
 * per RUN of an event. It re-buckets served chips and derives no fact — every printed string is a served
 * {@code glance} field, and the edges read only served topic dates (never the almanac, D14).
 *
 * <p><b>A run</b> is a maximal sequence of live matrix columns on consecutive calendar dates where each day holds
 * the same event ({@code eventId}: the same served topic, or the same tide run). A column that is absent from the
 * four days, or all-away, breaks a run.
 *
 * <p>⚠️ {@code startCol}/{@code endCol} are the matrix index + 1 — never a position in the live columns — because
 * the lanes grid has one track per matrix column, away ones included. Liveness only breaks runs.
 *
 * <p>{@code detail} is the PEAK day's served value when the run has a peak (else the first day's), with
 * {@code detailDate} the day it came from. The routes ({@code jump}, {@code mapDoor}, {@code target}) are each
 * the first chip's in the run that has one. Only PEAK is a tag ({@code peak} is its date). {@code startsBefore}
 * / {@code endsAfter} are decided per edge: for a tide whose first chip carries the served {@code runStart} /
 * {@code runEnd} (the run's real extent, tide-run-extent-plan.md) the edge is {@code runStart < firstDate} /
 * {@code runEnd > lastDate} (ISO string compare); otherwise it says a SERVED topic of the same event covers the
 * day before / after the run. The briefing serves topics clipped to today…the last plan date, so only the served
 * extent can show that a tide run began yesterday or runs past the last day; an old cached briefing and Lite
 * (no {@code tideRun}) fall back to the served-dates rule.
 *
 * <p><b>No rows yet, and served order.</b> The lanes come back in the served list's order (a family or run at its
 * first member's place), which is the order the cap reads; rows are assigned last, per block and after the cap
 * ({@code layoutBlocks}, {@link assignRows}), so Tab still follows the visual order (WCAG 2.4.3).
 *
 * @param {Array<object>} days the {@code days} of {@link buildFourDayTiles}
 * @param {Array<{date: string, live: boolean}>} columns the matrix's columns in order; {@code live} is false for
 *        an all-away column
 * @param {?Array<object>} hotTopics the served {@code briefing.hotTopics} (for the edge dates)
 * @returns {Array<object>} the lanes in served order, not yet placed on rows
 */
export function buildGlanceLanes(days, columns, hotTopics) {
  const chipsByDate = new Map(days.map((day) => [day.date, day.chips]));
  const servedDates = new Map();
  for (const topic of Array.isArray(hotTopics) ? hotTopics : []) {
    if (!topic?.type || !topic.date) continue;
    const id = eventIdOf(topic);
    if (!servedDates.has(id)) servedDates.set(id, new Set());
    for (const date of laneCoveredDates(topic)) servedDates.get(id).add(date);
  }

  const runs = [];
  const liveDates = new Set(columns.filter((column) => column.live).map((column) => column.date));
  let open = new Map();
  columns.forEach((column, index) => {
    const next = new Map();
    // A chip that does not cover its day (a night topic on its next morning) is kept ONLY when the previous date is
    // not a live column: the event began before what is shown, and tonight is still a live opportunity.
    const beganOffScreen = !liveDates.has(shiftDateStr(column.date, -1));
    const chips = column.live
      ? (chipsByDate.get(column.date) ?? []).filter((chip) => chip.coversDay || beganOffScreen)
      : [];
    for (const chip of chips) {
      const item = { chip, date: column.date };
      const run = open.get(chip.eventId);
      if (run && run.items[run.items.length - 1].date === shiftDateStr(column.date, -1)) {
        run.items.push(item);
        run.endCol = index + 1;
        next.set(chip.eventId, run);
      } else {
        const created = {
          id: chip.eventId, items: [item], startCol: index + 1, endCol: index + 1,
        };
        runs.push(created);
        next.set(chip.eventId, created);
      }
    }
    open = next;
  });

  const lanes = runs.map((run) => {
    const { items } = run;
    const first = items[0];
    const peakItem = items.find((item) => item.chip.badge === 'PEAK') ?? null;
    const source = peakItem?.chip.value ? peakItem : first;
    const firstWith = (field) => items.find((item) => item.chip[field])?.chip[field] ?? null;
    const dates = items.map((item) => item.date);
    const served = servedDates.get(run.id);
    return {
      key: `${run.id}@${first.date}`,
      type: first.chip.type,
      tapType: first.chip.tapType,
      // The night a night card opens, and the shower that titles a Meteors one.
      topicDate: first.chip.topicDate,
      showerName: first.chip.showerName,
      memberNames: first.chip.memberNames,
      // The night's block only when the topic is the night's AND it covers that day: an aurora that began last night
      // (or before an away day) and lives on only as this morning's tail is not "Tonight".
      night: items.some(({ chip }) => chip.night && chip.coversDay),
      name: first.chip.name,
      colour: first.chip.colour,
      startCol: run.startCol,
      endCol: run.endCol,
      detail: source.chip.value ?? null,
      detailDate: source.chip.value ? source.date : null,
      peak: peakItem ? peakItem.date : null,
      startsBefore: typeof first.chip.runStart === 'string'
        ? first.chip.runStart < first.date
        : served?.has(shiftDateStr(first.date, -1)) === true,
      endsAfter: typeof first.chip.runEnd === 'string'
        ? first.chip.runEnd > dates[dates.length - 1]
        : served?.has(shiftDateStr(dates[dates.length - 1], 1)) === true,
      dates,
      jump: firstWith('jump'),
      mapDoor: firstWith('mapDoor'),
      target: firstWith('target'),
      order: Math.min(...items.map(({ chip }) => chip.order)),
      row: 0,
    };
  });

  return lanes.sort((a, b) => a.order - b.order || a.startCol - b.startCol);
}
