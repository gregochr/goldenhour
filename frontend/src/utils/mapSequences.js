/**
 * The map's two sequences, Sun and Night (night-nav-plan.md "Client model (B0)"). Pure: no clock, no React.
 *
 * <p>Sun rows are {@code mapEvents.buildMapEvents}'s solar and High-water rows. Night rows come from the served
 * nights ({@code GET /api/nights}), one row per night, carrying the layer on show as {@code kind} and
 * {@code eventType} (the only store of the layer on screen; {@code layerByDate} only remembers choices).
 *
 * <p>Imported only by lazy map code, so it costs the first paint nothing.
 */
import { EVENT_KIND, nightLabel } from './mapEvents.js';
import { resolveConfidence, daysOut } from './confidenceUtils.js';
import { readInterests } from './nightInterests.js';
import { compareText } from './compareText.js';

export const LAYER = Object.freeze({ DARK_SKY: 'ASTRO', AURORA: 'AURORA' });

const EVENT_LABEL = { AURORA: 'Aurora', METEOR: 'Meteors', NLC: 'Noctilucent cloud' };

/** Whether a row is a night row of either layer. */
function isNightRow(row) {
  return row?.kind === EVENT_KIND.ASTRO || row?.kind === EVENT_KIND.AURORA;
}

/** The rows of the Sun sequence: sunrises, sunsets and the daylight High-water row. */
export function sunRows(events) {
  return events.filter((row) => !isNightRow(row));
}

/**
 * The layer a night shows: aurora when the night has an aurora block and Dark sky was not chosen, else dark sky.
 *
 * @param {?object} night a served night
 * @param {?string} chosen 'ASTRO', 'AURORA' or nothing
 * @returns {'ASTRO'|'AURORA'}
 */
export function layerFor(night, chosen) {
  return night?.aurora && chosen !== LAYER.DARK_SKY ? LAYER.AURORA : LAYER.DARK_SKY;
}

/**
 * The served nights the reader's interests offer: every night for a dark-sky reader, only the nights with an event
 * for a reader of events alone, none for a reader of neither.
 */
export function interestedNights(nights, interests) {
  const { nightSkyEvents, darkSkyNights } = readInterests(interests);
  if (darkSkyNights) return nights;
  return nightSkyEvents ? nights.filter((night) => Boolean(night.nightEvent)) : [];
}

/** What a layer's served block says of a night: its verdict, its best place and whether it is scored. */
function blockFacts(block) {
  const rating = block?.best?.rating;
  const bestRating = Number.isFinite(rating) ? rating : null;
  return {
    bestRating,
    best: block?.best ?? null,
    verdict: block?.verdict ?? null,
    // The served flag alone: a scored night with no best place is still a scored night.
    scored: Boolean(block?.scored),
  };
}

/**
 * One night's row for the layer asked for (falling back to dark sky where the night has no aurora).
 *
 * @param {object} night a served night
 * @param {?string} layer the layer wanted
 * @param {object} env {@code todayStr}, {@code forecastDates} (a Set) and {@code formatTimeUk}
 * @returns {object}
 */
export function nightRow(night, layer, { todayStr, forecastDates, formatTimeUk }) {
  const eventType = layerFor(night, layer);
  const facts = blockFacts(eventType === LAYER.AURORA ? night.aurora : night.darkSky);
  const label = nightLabel(night.date, todayStr);
  const time = night.nightStart && typeof formatTimeUk === 'function' ? formatTimeUk(night.nightStart) : null;
  return {
    id: `night:${night.date}`,
    kind: eventType === LAYER.AURORA ? EVENT_KIND.AURORA : EVENT_KIND.ASTRO,
    eventType,
    date: night.date,
    label,
    dayLabel: label,
    nightStart: night.nightStart ?? null,
    nightEnd: night.nightEnd ?? null,
    time: time || '',
    confidence: resolveConfidence(null, daysOut(night.date, todayStr)),
    ...facts,
    nightEvent: night.nightEvent ?? null,
    night,
    badges: [],
    // The dark-sky roster is the bortle-enriched places only, so its "best" answers a narrower question.
    rosterNote: eventType === LAYER.DARK_SKY ? 'dark-sky locations only' : null,
    inForecastDomain: forecastDates.has(night.date),
  };
}

/**
 * One row per served night (all of them; filter with {@link interestedNights} first where the reader's interests
 * apply). {@code layerByDate} holds the layer to show for a date; absent means the night's own default.
 *
 * @param {object} args
 * @param {Array<object>} args.nights served nights, in date order
 * @param {Object<string, string>} [args.layerByDate]
 * @param {string} args.todayStr
 * @param {string[]} [args.forecastDates] the dates {@code App} accepts
 * @param {function} [args.formatTimeUk]
 * @returns {Array<object>}
 */
export function nightRows({
  nights, layerByDate = {}, todayStr, forecastDates = [], formatTimeUk = () => null,
}) {
  const env = { todayStr, forecastDates: new Set(forecastDates), formatTimeUk };
  return (nights ?? []).map((night) => nightRow(night, layerByDate[night.date], env));
}

/** The same night under another layer, keeping what the row's builder was told. */
export function rowWithLayer(row, layer, env) {
  return nightRow(row.night, layer, {
    todayStr: env.todayStr, forecastDates: new Set(env.forecastDates), formatTimeUk: env.formatTimeUk,
  });
}

/**
 * The two sequences as one chronological list: each date's sun rows, then its night. Both lists arrive in date order.
 *
 * @param {Array<object>} sun
 * @param {Array<object>} nights
 * @returns {Array<object>}
 */
export function mergeSequences(sun, nights) {
  if (nights.length === 0) return sun;
  const dates = [...new Set([...sun.map((r) => r.date), ...nights.map((r) => r.date)])].sort(compareText);
  return dates.flatMap((date) => [
    ...sun.filter((r) => r.date === date),
    ...nights.filter((r) => r.date === date),
  ]);
}

/**
 * The row the Sun / Night switch lands on, keeping the date on screen.
 *
 * <p>To Night: that date's night, else the first offered night after it, else the last. To Sun: the sun window left
 * behind if the date has not moved, else that date's sunset, else its first sun row, else the first sun row from
 * that date on, else the last.
 *
 * @param {object} args
 * @param {'sun'|'night'} args.mode the mode being entered
 * @param {?string} args.date the date on screen (a night row's own date, never App's)
 * @param {?object} args.lastSunRow the sun row last on screen
 * @param {Array<object>} args.sun the sun rows
 * @param {Array<object>} args.nights the night rows on offer
 * @returns {?object}
 */
export function switchTarget({
  mode, date, lastSunRow, sun, nights,
}) {
  if (mode === 'night') {
    return nights.find((r) => r.date >= date) ?? nights[nights.length - 1] ?? null;
  }
  if (lastSunRow && lastSunRow.date === date) {
    const held = sun.find((r) => r.id === lastSunRow.id);
    if (held) return held;
  }
  const onDate = sun.filter((r) => r.date === date);
  return onDate.find((r) => r.eventType === 'SUNSET') ?? onDate[0]
    ?? sun.find((r) => r.date > date) ?? sun[sun.length - 1] ?? null;
}

/** A night's title as it is spoken in a sentence: "tonight", "tomorrow night", "on Sunday night". */
function spokenNight(label) {
  return label === 'Tonight' || label === 'Tomorrow night' ? label.toLowerCase() : `on ${label}`;
}

/**
 * The Night segment's words for the night of the date on screen (B2 finishes the control).
 *
 * @param {Array<object>} nights served nights
 * @param {?string} date
 * @param {string} todayStr
 * @returns {{label: string, name: string, kind: ?string}}
 */
export function nightSegment(nights, date, todayStr) {
  const night = (nights ?? []).find((n) => n.date === date);
  const kind = night?.nightEvent?.kind ?? null;
  const word = kind ? EVENT_LABEL[kind] : null;
  if (!word) return { label: 'Night', name: 'Night', kind: null };
  const when = spokenNight(nightLabel(date, todayStr));
  return { label: `Night · ${word}`, name: `Night, ${word.toLowerCase()} forecast ${when}`, kind };
}

/** What of a layer's block moves the rows a night fetch returns: not the best, verdict or tiers, which are the reader's. */
function runFacts(block) {
  return block ? [block.scored, block.cloudAssumed ?? null, [...(block.order ?? [])].sort((a, b) => a - b)] : null;
}

/**
 * A night's revision: moves when its scored places or the {@code stamp} (the briefing's build, plus the runs
 * `hooks/useNights.js` has seen) does, never when only the reader's own origin or drive tiers do.
 */
export function nightRevision(night, stamp = '') {
  return JSON.stringify([stamp, night.date, runFacts(night.darkSky), runFacts(night.aurora)]);
}

/** The dates the dark-sky (or aurora) reads can ask about: the served nights that have scores for that layer. */
export function scoredNightDates(nights, layer) {
  return (nights ?? [])
    .filter((n) => (layer === LAYER.AURORA ? n.aurora : n.darkSky)?.scored)
    .map((n) => n.date);
}

/** What the served nights say about the night in progress, for {@code mapDates.resolveRunningNight}. */
export function servedRunningNight(nightsData) {
  const first = nightsData?.nights?.[0];
  return {
    currentNightDate: first?.date ?? null,
    currentNightEndsAt: nightsData?.currentNightEndsAt ?? null,
  };
}

/** Whether an event type is one of the two night layers. */
export function isNightType(eventType) {
  return eventType === LAYER.DARK_SKY || eventType === LAYER.AURORA;
}

/**
 * The row a door, Ask or a warning names. A night is matched by date alone, whatever layer was asked for, and takes
 * that layer (falling back to dark sky where the night has no aurora); anything else is matched by event and date.
 *
 * @param {Array<object>} rows all rows ({@code allRows})
 * @param {string} eventType
 * @param {string} date
 * @param {object} env {@code todayStr}, {@code forecastDates} and {@code formatTimeUk}
 * @returns {?object}
 */
export function findWindowRow(rows, eventType, date, env) {
  if (!isNightType(eventType)) return rows.find((r) => r.eventType === eventType && r.date === date) ?? null;
  const row = rows.find((r) => r.date === date && isNightRow(r));
  return row ? rowWithLayer(row, eventType, env) : null;
}
