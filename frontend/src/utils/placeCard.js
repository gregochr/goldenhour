/**
 * The map place card's view-model helpers (docs/engineering/one-place-card-plan.md §5). Pure functions over served
 * data: nothing here re-derives a rating or a verdict. The derivations they do make (the row of windows, the amber
 * "best here" dot, the tide's cost, the conditions line) are licensed in architecture-decisions.md "Backend-heavy".
 */
import { lookupForWindow, shortDow, unratedSlotWord } from './locationSheet.js';
import { oneLightWord } from './locationTypes.js';
import { isRuledOut, triageReasonOf } from './standDown.js';
import { formatTemperature, formatWind } from './hourlyComfort.js';
import { formatInstantUk, isTravelDate } from './conversions.js';
import { modelLabel } from './modelLabels.js';
import { SKY_LABEL, WET_SKIES } from './skyCondition.js';
import { AWAY_STATE_LABEL } from './windowFirstStrip.js';
import { NIGHT_RETRY_LINE } from './mapCallout.js';
import { CONFIDENCE_TIERS } from './confidenceUtils.js';
import { ratingFace, speaksWords } from './ratingFace.js';
import { scoreWord, tideWord, verdictWord } from './verdictWord.js';
import { tideCostSentence } from './verdictSentences.js';
import { SCORE_WORDS, VERDICT_WORDS } from './verdictWords.js';

/**
 * The skies the conditions box names: weather a reader dresses or decides by. The cloud ladder is left out, because
 * it reads against the rating above it (a high-cloud canvas scores well and is also "overcast").
 */
const HEADLINE_SKIES = new Set([...WET_SKIES, 'FOG', 'MIST']);

/** The event's display word: 'Sunrise'/'Sunset'/'High water'/'Astro'/'Aurora'. */
export function kindWord(event) {
  if (event.kind === 'solar') return event.eventType === 'SUNRISE' ? 'Sunrise' : 'Sunset';
  if (event.kind === 'hw') return 'High water';
  return event.eventType === 'ASTRO' ? 'Astro' : 'Aurora';
}

/** The kind's styling key, shared with the window control's chips. */
export function kindClass(event) {
  if (event.kind === 'solar') return event.eventType === 'SUNRISE' ? 'am' : 'pm';
  if (event.kind === 'hw') return 'hw';
  return event.eventType === 'AURORA' ? 'aurora' : 'night';
}

/** "Thu sunrise": how a window is named aloud (the step announcement and a cell's name). */
export function spokenWindow(row) {
  const word = kindWord(row).toLowerCase();
  return [shortDow(row.date), word].filter(Boolean).join(' ');
}

/** "Not scored yet" promises a score still to come; on a window that has passed none is. */
export function pastUnratedWord(word, past) {
  return past && word === 'Not scored yet' ? 'Not scored' : word;
}

/** Whether a solar window falls on a travel day (the forecast is not run on one). */
export function isAwayWindow(row, travelRanges) {
  return row?.kind === 'solar' && isTravelDate(row.date, travelRanges);
}

/** No answer yet: what the request is doing. */
function awaiting(retrying) {
  return retrying
    ? { state: 'retry', rating: null, word: NIGHT_RETRY_LINE }
    : { state: 'loading', rating: null, word: 'Loading…' };
}

/** A verdict with no rating: what kind it is, and the word it prints. */
const stateOf = (state, word) => ({ state, rating: null, word });

/** The word state, flagged where the weather ruled the place out. */
function wordState(word, ruledOut) {
  return ruledOut ? { ...stateOf('word', word), ruledOut } : stateOf('word', word);
}

/**
 * The one precedence the verdict line and every cell share, so a cell can never disagree with the headline:
 * high water, travel day, a rating, a wildlife hide, outside the reader's picks, the slot's served word, and only
 * then what the request is doing.
 *
 * @returns {{state: string, rating: ?number, word: ?string, ruledOut: (boolean|undefined)}}
 */
export function windowState({
  isHighWater = false, away = false, rating = null, comfort = false, outsidePicks = false, known = false,
  retrying = false, unratedWord = null, ruledOut,
}) {
  if (isHighWater) return stateOf('hw', 'Big seas');
  if (away) return stateOf('away', AWAY_STATE_LABEL);
  if (Number.isFinite(rating)) return { state: 'rating', rating: Math.round(rating), word: null };
  if (comfort) return stateOf('comfort', 'Comfort only');
  if (outsidePicks) return stateOf('outside', 'Outside your sub-regions');
  if (known) return wordState(unratedWord, ruledOut);
  return awaiting(retrying);
}

/**
 * What a cell says for a state, printed and aloud.
 *
 * @param {object} state {@code windowState}'s answer
 * @param {boolean} [words] {@code speaksWords} of the cell's window; a rated cell then draws a mark, so has no text
 * @param {?string} [eventType] the cell's window's kind
 */
export function cellText({
  state, rating, word, ruledOut,
}, words = false, eventType) {
  if (state === 'rating') {
    const { text, spoken } = ratingFace(rating, words, eventType);
    return words ? { spoken } : { text, spoken };
  }
  if (state === 'comfort' || state === 'outside') return { text: '—', spoken: word.toLowerCase() };
  if (state === 'loading' || state === 'retry') return { text: '…', spoken: word.replace('…', '').toLowerCase() };
  // A ruled-out place says the verdict word, so it is spoken as a rated Poor is.
  return { text: word, spoken: ruledOut ? word : word.toLowerCase() };
}

/** This place's forecast row for a solar window, or undefined. */
function forecastRowOf(row, location) {
  const day = location.forecastsByDate?.get?.(row.date);
  return row.eventType === 'SUNRISE' ? day?.sunrise : day?.sunset;
}

/**
 * Whether the weather check ruled this place out for a solar window. A past window older than the scores endpoint
 * keeps has no score row, so its forecast row speaks, as the map's own label does ({@code buildPastHeat}).
 */
export function isRuledOutWindow(row, location, scoreEntry) {
  if (scoreEntry) return isRuledOut(scoreEntry);
  if (!row.past) return false;
  const forecast = forecastRowOf(row, location);
  return isRuledOut({
    displayVerdict: 'STAND_DOWN', rating: forecast?.rating ?? null, triageReason: forecast ? triageReasonOf(forecast) : null,
  });
}

/** The unrated word a solar window carries: its score row's served verdict, else its briefing slot's. */
export function unratedWordFor(row, scoreEntry, slotEntry) {
  return pastUnratedWord(unratedSlotWord(scoreEntry, slotEntry), row.past);
}

/**
 * The word a solar window with no rating carries, and whether the
 * weather ruled the place out, which the card draws as it draws a rated Poor. A place never forecast for this light
 * says so ({@code oneLightWord}) rather than promise a score.
 *
 * @returns {{unratedWord: string, ruledOut: boolean}}
 */
export function unratedFaceOf(row, location, scoreEntry, slotEntry) {
  if (isRuledOutWindow(row, location, scoreEntry)) return { unratedWord: VERDICT_WORDS.STAND_DOWN, ruledOut: true };
  const oneLight = oneLightWord(location, row.eventType);
  return { unratedWord: oneLight ?? unratedWordFor(row, scoreEntry, slotEntry), ruledOut: false };
}

/** This place's rating in a night window's served list, or null. */
export function nightStars(row, location, { astroConditionsByDate, auroraResultsByDate }) {
  const rows = row.kind === 'astro'
    ? astroConditionsByDate?.get(row.date)
    : auroraResultsByDate?.get(row.date);
  const entry = (Array.isArray(rows) ? rows : []).find((r) => r?.locationName === location.name);
  return Number.isFinite(entry?.stars) ? entry.stars : null;
}

/** A solar window's rating as the map's own accessor reads it, for a caller that hands none. */
function fallbackSolarRating(row, location, scoreEntry) {
  const forecast = forecastRowOf(row, location);
  const served = row.past ? null : scoreEntry?.rating;
  return served ?? forecast?.rating ?? null;
}

/**
 * Which rows of the window control this place's card shows (plan D7): every solar window, a night where this place
 * has a served rating (or its preview has not answered yet), and always the window on screen.
 */
export function placeRows({
  evRows, currentId, location, pendingNightRowIds, astroConditionsByDate, auroraResultsByDate,
}) {
  const nights = { astroConditionsByDate, auroraResultsByDate };
  return (Array.isArray(evRows) ? evRows : []).filter((row) => {
    if (row.id === currentId || row.kind === 'solar') return true;
    if (row.kind === 'hw') return false;
    return pendingNightRowIds.has(row.id) || nightStars(row, location, nights) != null;
  });
}

/** One row's state as a cell shows it (not the window on screen, which restates the headline). */
function otherCellState(row, args) {
  const {
    location, scoreIndex, slotIndex, scoresKnown, travelRanges, outsidePicks, isHide, pendingNightRowIds, ratingFor,
  } = args;
  if (row.kind !== 'solar') {
    return windowState({
      rating: nightStars(row, location, args),
      outsidePicks,
      known: !pendingNightRowIds.has(row.id),
      unratedWord: pastUnratedWord('Not scored yet', row.past),
    });
  }
  const scoreEntry = lookupForWindow(scoreIndex, location.id, location.name, row.date, row.eventType);
  const slotEntry = lookupForWindow(slotIndex, location.id, location.name, row.date, row.eventType);
  const rating = ratingFor ? ratingFor(location, row) : fallbackSolarRating(row, location, scoreEntry);
  return windowState({
    away: isAwayWindow(row, travelRanges),
    rating,
    comfort: isHide,
    outsidePicks,
    known: scoresKnown || Boolean(row.past),
    ...unratedFaceOf(row, location, scoreEntry, slotEntry),
  });
}

/** The highest-rated upcoming solar window, the earliest on a tie, only when more than one is rated. */
export function bestCellId(cells) {
  const rated = cells.filter((c) => c.row.kind === 'solar' && !c.row.past && c.state === 'rating');
  if (rated.length < 2) return null;
  return rated.reduce((best, c) => (c.rating > best.rating ? c : best)).row.id;
}

/**
 * The window row's cells. `current` is the headline's own state, restated in the cell for the window on screen.
 *
 * @returns {Array<{row: object, state: string, rating: ?number, text: (string|undefined), spoken: string, current: boolean,
 *          best: boolean}>}
 */
export function buildPlaceCells(args) {
  const { event, current } = args;
  const cells = placeRows({ ...args, currentId: event.id }).map((row) => {
    const state = row.id === event.id ? current : otherCellState(row, args);
    return { row, current: row.id === event.id, ...state, ...cellText(state, speaksWords(row), row.eventType) };
  });
  const bestId = bestCellId(cells);
  return cells.map((c) => ({ ...c, best: c.row.id === bestId }));
}

/**
 * Whether the card has any Pro word to print under its verdict.
 *
 * @param {object} figures the two served 0 to 100 scores and the tide fact, each possibly null
 * @returns {boolean}
 */
export function hasProWords({ fiery, golden, tide }) {
  return [scoreWord(fiery, 'fiery'), scoreWord(golden, 'golden'), tideWord(tide?.good)].some(Boolean);
}

/**
 * Whether the card's two sky words seem to argue with its verdict (verdict-words-plan.md R7): a Poor place with a
 * Strong Red Sky or Golden Hour, or a Worth it place where both are Weak.
 *
 * @param {object} figures the printed rating and the two served 0 to 100 scores, each possibly null
 * @returns {boolean}
 */
export function scoresClash({ rating, fiery, golden }) {
  const verdict = verdictWord(rating);
  const words = [scoreWord(fiery, 'fiery'), scoreWord(golden, 'golden')];
  if (verdict === VERDICT_WORDS.STAND_DOWN) return words.includes(SCORE_WORDS.STRONG);
  return verdict === VERDICT_WORDS.WORTH_IT && words.every((word) => word === SCORE_WORDS.WEAK);
}

/**
 * The tide as the reason for the word, only when it provably changed it (verdict-words-plan.md R6): a coastal place that
 * is not a bluebell one (bluebells can move its stars too), the slot's own combined rating equal to the one printed (so
 * two payloads a generation apart print nothing), one star below the sky's, the tide served as missing, and the sky's
 * word not the place's. A lift can only turn 4★ into 5★, which changes no word, so it has no line.
 *
 * @returns {?string} "Maybe · Worth it sky, tide badly timed"
 */
export function tideReason({
  rating, fact, coastal, locationType = [],
}) {
  if (!coastal || locationType.includes('BLUEBELL') || !fact || !Number.isFinite(rating) || !Number.isFinite(fact.skyRating)) return null;
  const printed = Math.round(rating);
  if (fact.slotRating !== printed || fact.skyRating - printed !== 1 || fact.good !== false) return null;
  const word = verdictWord(printed);
  const skyWord = verdictWord(fact.skyRating);
  return word === skyWord ? null : tideCostSentence(word, skyWord);
}

/** "medium confidence", or null when the slot serves no known tier. */
export function confidenceWords(slot) {
  const tier = typeof slot?.confidence === 'string' ? slot.confidence.toLowerCase() : null;
  return CONFIDENCE_TIERS.includes(tier) ? `${tier} confidence` : null;
}

/** The quiet line after the verdict word: "sunrise Thu 08:30 · medium confidence". */
export function verdictWhen(event, { rated, slot }) {
  // High water names its day only: its lead line under the verdict states the tide times.
  const time = event.kind === 'hw' ? null : event.time;
  const when = [kindWord(event).toLowerCase(), shortDow(event.date), time].filter(Boolean).join(' ');
  const confidence = rated && event.kind === 'solar' && !event.past ? confidenceWords(slot) : null;
  return { when, confidence };
}

/** The sky word of the conditions box, only for rain, snow, thunder, fog or mist; null otherwise. */
export function skyHeadline(sky) {
  return HEADLINE_SKIES.has(sky) ? SKY_LABEL[sky] : null;
}

/** The rain words: millimetres when some fell, else a chance, else "no rain" when the slot said so. */
function rainWords(slot) {
  const mm = slot.precipitationMm == null ? null : Number(slot.precipitationMm);
  const chance = slot.precipitationProbabilityPercent;
  if (Number.isFinite(mm) && mm > 0) return `${mm} mm`;
  if (Number.isFinite(chance) && chance > 0) return `${chance}% rain chance`;
  return mm === 0 || chance === 0 ? 'no rain' : null;
}

/** The one conditions line, "12°C feels 9°C · 14 mph SW · no rain", from the slot alone. */
export function conditionsLine(slot) {
  if (!slot) return null;
  const temperature = formatTemperature(slot.temperatureCelsius);
  const feels = formatTemperature(slot.apparentTemperatureCelsius);
  const temp = temperature && [temperature, feels ? `feels ${feels}` : null].filter(Boolean).join(' ');
  const wind = formatWind(slot.windSpeedMs, slot.windDirectionDegrees);
  const parts = [temp, wind, rainWords(slot)].filter(Boolean);
  return parts.length > 0 ? parts.join(' · ') : null;
}

/** "Forecast 22 Dec 05:04", with the model when the score row names one. Null with no evaluation time. */
export function forecastStamp(scoreEntry) {
  const at = scoreEntry?.evaluatedAt;
  if (!at) return null;
  const day = formatInstantUk(at, { day: 'numeric', month: 'short' });
  const time = formatInstantUk(at, { hour: '2-digit', minute: '2-digit', hour12: false });
  if (!day || !time) return null;
  const model = scoreEntry.evaluationModel && scoreEntry.evaluationModel !== 'WILDLIFE'
    ? modelLabel(scoreEntry.evaluationModel) : null;
  return `Forecast ${day} ${time}${model ? ` by ${model}` : ''}`;
}

/**
 * The window's topics and the selected marks as one list, so nothing is named twice and no detail is lost. A mark
 * whose type a badge already names adds its detail to that entry. A family mark (Snow, Mist) is matched by the types of
 * its {@code kinds}, never by the family key (which for mist is also a type): each named kind gives its detail to its
 * badge's entry, and the mark keeps only the unnamed kinds, or goes when none are left.
 *
 * @returns {{entries: Array<{type: ?string, label: string, detail: ?string}>, extraMarks: object[]}}
 */
export function mergeTopics(badges, marks) {
  const typeOf = (item) => String(item.type || '').toUpperCase();
  // What a badge can match: a family mark's kinds, any other mark itself.
  const byType = new Map((marks ?? []).flatMap((m) => m.kinds ?? [m]).map((m) => [typeOf(m), m]));
  const seen = new Set();
  const entries = badges.map((badge) => {
    const type = typeOf(badge);
    seen.add(type);
    return { type: badge.type ?? null, label: badge.label, detail: byType.get(type)?.detail ?? null };
  });
  const extraMarks = (marks ?? []).flatMap((mark) => {
    if (!mark.kinds) return seen.has(typeOf(mark)) ? [] : [mark];
    const kinds = mark.kinds.filter((kind) => !seen.has(typeOf(kind)));
    return kinds.length > 0 ? [{ ...mark, kinds }] : [];
  });
  return { entries, extraMarks };
}
