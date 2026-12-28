/**
 * The words of "How it's changed" (docs/engineering/forecast-moved-plan.md §4). Pure functions over the served history.
 * A window still to come is told in verdict words, and reports only a change of word, which is worked out here from the
 * served points (verdict-words-plan.md R8, R9; licensed in architecture-decisions.md "Backend-heavy"). A past window
 * keeps stars and the served move (R13). The reason is always the served one. Every day word is on the UK civil
 * calendar; the caller hands in {@code now} ({@code appNow()}).
 */
import { parseUtcInstant, formatInstantUk } from './conversions.js';
import { ukDateStr } from './mapDates.js';
import { shortDow } from './locationSheet.js';
import { verdictWord } from './verdictWord.js';
import {
  movedFarSentence, movedSinceSentence, movedSlightlyLine, movedSlightlySentence, steadyWordSentence, wordUntilLine,
} from './verdictWords.js';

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
export function stampWords(at, now) {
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
 * The last change of word over the rated points (R9): the star before the word the history ends on, the star it began
 * with, and whether a gap lies between the two. Null where every rating had the same word.
 *
 * @param {object[]} points the served history, oldest first
 * @returns {?{from: number, to: number, at: string, acrossGap: boolean}}
 */
export function wordMove(points) {
  const rated = points.filter((p) => p.state === 'RATED');
  const word = verdictWord(rated.at(-1)?.stars);
  const other = rated.findLastIndex((p) => verdictWord(p.stars) !== word);
  if (other < 0) return null;
  const [before, first] = [rated[other], rated[other + 1]];
  return {
    from: before.stars, to: first.stars, at: first.at, acrossGap: points.indexOf(first) - points.indexOf(before) > 1,
  };
}

/**
 * A move of two stars or more may be worded plainly; one star is usually the rating wobbling (R8). Plan a shoot words
 * its own moves by the same rule.
 */
export function isFar({ from, to }) {
  return Math.abs(to - from) >= 2;
}

/**
 * The first view's line, "Worth it until last night" or "slipped slightly since last night", or null where the window's
 * name stays: only for a change of word under a day old, not across a gap, on a window that has not passed, whose last
 * point is a rating.
 *
 * @param {?object} history the served answer
 * @param {{past: boolean, now: Date}} context
 * @returns {?string}
 */
export function firstViewLine(history, { past, now }) {
  if (past || history?.points.at(-1)?.state !== 'RATED') return null;
  const move = wordMove(history.points);
  if (!move || move.acrossGap || now.getTime() - parseUtcInstant(move.at).getTime() >= DAY_MS) return null;
  const { word } = dayWord(move.at, now);
  return isFar(move) ? wordUntilLine(verdictWord(move.from), word) : movedSlightlyLine(move.to > move.from, word);
}

/** A past window's rating, as stars. */
function starsLabel(stars) {
  return `${stars}★`;
}

/** The sentence for a last point that is a gap, and the rating before it where there was one. */
function gapSentence(points, now, label) {
  const last = points.at(-1);
  const stamp = stampWords(last.at, now);
  let opening = `Stood down at ${stamp}: the weather looked poor.`;
  if (last.state === 'NOT_RATED') {
    opening = last.tooChangeable ? `Not rated at ${stamp}: the weather was too changeable.` : `Not rated at ${stamp}.`;
  }
  const before = points.findLast((p) => p.state === 'RATED');
  return before ? `${opening} ${label(before.stars)} before that.` : opening;
}

/**
 * Where the unbroken run of ratings the history ends on began, when a gap comes just before it and its word is the same
 * all through; null otherwise. No sentence may compare across such a gap.
 */
function returnAfterGap(points) {
  const last = points.at(-1);
  if (last.state !== 'RATED') return null;
  const start = points.findLastIndex((p) => p.state !== 'RATED') + 1;
  const word = verdictWord(last.stars);
  return start > 0 && points.slice(start).every((p) => verdictWord(p.stars) === word) ? start : null;
}

/** The sentence for a rating that came back after a gap: when it began, what the gap was, and the word before it. */
function returnSentence(points, start, now) {
  const first = points[start];
  const opening = `Rated ${verdictWord(first.stars)} ${onDay(first.at, now)}`;
  const sentence = points[start - 1].state === 'STOOD_DOWN'
    ? `${opening}, after being stood down.`
    : `${opening}, after a period without a rating.`;
  const before = points.slice(0, start).findLast((p) => p.state === 'RATED');
  return before ? `${sentence} Previously ${verdictWord(before.stars)}.` : sentence;
}

/** The sentence for a change of word: how big it was, and how long ago. */
function moveSentence(move, now) {
  const { from, to, at } = move;
  const [before, after] = [verdictWord(from), verdictWord(to)];
  if (isFar(move)) return movedFarSentence(to > from, before, after, onDay(at, now));
  const since = dayWord(at, now).word;
  if (now.getTime() - parseUtcInstant(at).getTime() >= DAY_MS) return movedSinceSentence(after, since, before);
  return movedSlightlySentence(after, to > from, since);
}

/** The sentence for a word that has never changed, with no gap just before its run: steady since its first point. */
function steadySentence(points, now) {
  const first = points.find((p) => p.state === 'RATED');
  return steadyWordSentence(verdictWord(first.stars), dayWord(first.at, now).word);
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
  if (last.state !== 'RATED') return `${gapSentence(points, now, past ? starsLabel : verdictWord)}${gaveIt}`;
  if (past) {
    const previously = move ? `, previously ${move.from}★` : '';
    return `The final forecast was ${last.stars}★${previously}.${gaveIt}`;
  }
  if (points.length === 1) {
    return `First forecast for this ${kind}, made at ${stampWords(last.at, now)}. Nothing to compare yet.`;
  }
  const returned = returnAfterGap(points);
  if (returned != null) return returnSentence(points, returned, now);
  const changed = wordMove(points);
  return changed ? moveSentence(changed, now) : steadySentence(points, now);
}

/**
 * "What changed: more low cloud expected on the horizon.", or null. The server computes the move and its reason over
 * rated points alone, so both can arrive under a sentence that describes no move: a last point that is a gap, or (on a
 * live window) a rating that has only come back after one. On a live window the reason is also about the last change of
 * star, so it is drawn only where that is the change of word the sentence tells.
 */
export function reasonLine(history, { past = false } = {}) {
  const { points, move, reason } = history;
  if (!reason || !move || points.length < 2 || points.at(-1).state !== 'RATED') return null;
  if (!past && (returnAfterGap(points) != null || wordMove(points)?.at !== move.at)) return null;
  return `What changed: ${reason.replace(/\.$/, '')}.`;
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
