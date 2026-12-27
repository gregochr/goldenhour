/**
 * The words of "How it's moved" (docs/engineering/forecast-moved-plan.md §4). Pure functions over the served history:
 * the server decides the move and the reason, and nothing here re-derives either. Every day word is on the UK civil
 * calendar; the caller hands in {@code now} ({@code appNow()}).
 */
import { parseUtcInstant, formatInstantUk } from './conversions.js';
import { ukDateStr } from './mapDates.js';
import { shortDow } from './locationSheet.js';

const DAY_MS = 24 * 60 * 60 * 1000;

/** The UK clock hour (0 to 23) of an instant. */
function ukHour(instant) {
  return Number(formatInstantUk(instant, { hour: '2-digit', hourCycle: 'h23' }));
}

/** The UK calendar date one day before {@code dateStr}. */
function dayBefore(dateStr) {
  return new Date(Date.parse(`${dateStr}T12:00:00Z`) - DAY_MS).toISOString().slice(0, 10);
}

/** Today's word for a UK hour of 06:00 onward. */
function partOfToday(hour) {
  if (hour < 12) return 'this morning';
  return hour < 18 ? 'this afternoon' : 'this evening';
}

/**
 * The one set of day words: today 06:00 to 11:59 "this morning", 12:00 to 17:59 "this afternoon", from 18:00 "this
 * evening"; from 18:00 yesterday to 05:59 today "last night"; earlier yesterday "yesterday"; before that the short
 * weekday.
 *
 * @param {string} at the instant
 * @param {Date} now
 * @returns {{word: string, weekday: boolean}}
 */
export function dayWord(at, now) {
  const instant = parseUtcInstant(at);
  const day = ukDateStr(instant);
  const today = ukDateStr(now);
  const hour = ukHour(instant);
  if (day === today) return { word: hour < 6 ? 'last night' : partOfToday(hour), weekday: false };
  if (day === dayBefore(today)) return { word: hour >= 18 ? 'last night' : 'yesterday', weekday: false };
  return { word: shortDow(day), weekday: true };
}

/** A day word after "on": "on Sat", but "last night". */
function onDay(at, now) {
  const { word, weekday } = dayWord(at, now);
  return weekday ? `on ${word}` : word;
}

/** "02:00", and the day with it once the instant is a day or more old, when a bare time would not say which. */
function stampWords(at, now) {
  const time = formatInstantUk(at, { hour: '2-digit', minute: '2-digit', hour12: false });
  return now.getTime() - parseUtcInstant(at).getTime() < DAY_MS ? time : `${time} ${onDay(at, now)}`;
}

/** Whether the card's own rating is what the last point says: a star for a rated point, none for a gap. */
export function agreesWithCard(history, cardStars) {
  const last = history?.points?.at(-1);
  if (!last) return true;
  return last.state === 'RATED' ? cardStars === last.stars : cardStars == null;
}

/**
 * The first view's line, "4★ until last night", or null where the window's name stays: only for a move under a day old,
 * not across a gap, on a window that has not passed, whose last point is a rating.
 *
 * @param {?object} history the served answer
 * @param {{past: boolean, now: Date}} context
 * @returns {?string}
 */
export function firstViewLine(history, { past, now }) {
  const move = history?.move;
  if (!move || move.acrossGap || past || history.points.at(-1)?.state !== 'RATED') return null;
  if (now.getTime() - parseUtcInstant(move.at).getTime() >= DAY_MS) return null;
  return `${move.from}★ until ${dayWord(move.at, now).word}`;
}

/** The sentence for a last point that is a gap, and the star before it where there was one. */
function gapSentence(points, now) {
  const last = points.at(-1);
  const stamp = stampWords(last.at, now);
  let opening = `Stood down at ${stamp}: the weather looked poor.`;
  if (last.state === 'NOT_RATED') {
    opening = last.tooChangeable ? `Not rated at ${stamp}: the weather is too changeable.` : `Not rated at ${stamp}.`;
  }
  const before = points.findLast((p) => p.state === 'RATED');
  return before ? `${opening} ${before.stars}★ before that.` : opening;
}

/** The sentence for a rating that changed: how big it was, and how long ago. */
function moveSentence(move, now) {
  const { from, to, at } = move;
  if (Math.abs(to - from) >= 2) {
    return `${to > from ? 'Up' : 'Dropped'} from ${from}★ to ${to}★ ${onDay(at, now)}.`;
  }
  if (now.getTime() - parseUtcInstant(at).getTime() >= DAY_MS) {
    return `${to}★ since ${dayWord(at, now).word}, after ${from}★ before.`;
  }
  return `${to}★ now, ${from}★ before. A one-star change is common.`;
}

/** The sentence for a star that has not moved: steady since its first point, or the first one after a gap. */
function steadySentence(points, now) {
  const firstRated = points.findIndex((p) => p.state === 'RATED');
  const first = points[firstRated];
  if (firstRated === 0) return `Steady at ${first.stars}★ since ${dayWord(first.at, now).word}.`;
  const opening = `Rated ${first.stars}★ ${onDay(first.at, now)}`;
  return points[firstRated - 1].state === 'STOOD_DOWN'
    ? `${opening}, after standing down before.`
    : `${opening}. Not rated before that.`;
}

/**
 * The block's sentence, for a history with at least one point.
 *
 * @param {object} args
 * @param {{points: object[], move: ?object}} args.history the served answer
 * @param {'sunrise'|'sunset'} args.kind
 * @param {boolean} args.past the window has passed
 * @param {?number} [args.mine] the reader's own rating of a past window
 * @param {Date} args.now
 * @returns {string}
 */
export function movedSentence({
  history, kind, past, mine = null, now,
}) {
  const { points, move } = history;
  const last = points.at(-1);
  const gaveIt = past && mine != null ? ` You gave it ${mine}★.` : '';
  if (last.state !== 'RATED') return `${gapSentence(points, now)}${gaveIt}`;
  if (past) {
    const after = move ? `, after ${move.from}★ before` : '';
    return `It ended at ${last.stars}★${after}.${gaveIt}`;
  }
  if (points.length === 1) {
    return `First forecast for this ${kind}, made at ${stampWords(last.at, now)}. Nothing to compare yet.`;
  }
  return move ? moveSentence(move, now) : steadySentence(points, now);
}

/**
 * "Why: more low cloud expected on the horizon.", or null. The server computes the move and its reason over rated points
 * alone, so both can arrive under a gap: the line is drawn only when the last point is a rating, under a sentence that
 * describes that move.
 */
export function reasonLine(history) {
  const { points, move, reason } = history;
  if (!reason || !move || points.length < 2 || points.at(-1).state !== 'RATED') return null;
  return `Why: ${reason.replace(/\.$/, '')}.`;
}

/** One point as the graph's name says it. */
function pointWords(point, now) {
  const when = `${onDay(point.at, now)} at ${formatInstantUk(point.at, { hour: '2-digit', minute: '2-digit', hour12: false })}`;
  if (point.state === 'RATED') return `${point.stars}★ ${when}`;
  return `${point.state === 'NOT_RATED' ? 'not rated' : 'stood down'} ${when}`;
}

/** The graph's accessible name: every point in words, and the reader's own rating. */
export function graphName(history, { now, mine = null }) {
  const gave = mine != null ? ` You gave it ${mine}★.` : '';
  return `Rating at each forecast: ${history.points.map((p) => pointWords(p, now)).join(', ')}.${gave}`;
}
