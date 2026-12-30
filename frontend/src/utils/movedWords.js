/**
 * The words of "How it's changed" (docs/engineering/forecast-moved-plan.md §4). Pure functions over the served history.
 * A window still to come is told in verdict words, and reports only a change of word, which is worked out here from the
 * served points (verdict-words-plan.md R8, R9; licensed in architecture-decisions.md "Backend-heavy"). A past window
 * keeps stars and the served move (R13). The reason is always the served one. Every day word is on the UK civil
 * calendar; the caller hands in {@code now} ({@code appNow()}).
 */
import { parseUtcInstant } from './conversions.js';
import { DAY_MS, dayWord, onDay, stampWords } from './dayWords.js';
import { shortDow } from './locationSheet.js';
import { ukDateStr } from './mapDates.js';
import { verdictWord } from './verdictWord.js';
import { isFar, movedFarSentence, movedSlightlyLine, movedSlightlySentence } from './moveSentences.js';
import {
  movedSinceSentence, slideLine, slideSentence, steadyWordSentence, wordUntilLine,
} from './verdictSentences.js';
import { VERDICT_WORDS } from './verdictWords.js';

/** The star a ruled-out forecast counts as where a sentence needs a size of move: the nearest Poor. Never shown. */
const RULED_OUT_AS_STARS = 2;

/**
 * The history's points as the sentences of a window still to come read them: a stand-down is not a gap, it is Poor.
 * Only {@code NOT_RATED} is one. The graph and the past-window stars keep the served points.
 */
function asPoor(points) {
  return points.map((p) => (p.state === 'STOOD_DOWN' ? { ...p, state: 'RATED', stars: RULED_OUT_AS_STARS } : p));
}

/** Whether the card's own rating is what the last point says: a star for a rated point, none for a gap. */
export function agreesWithCard(history, cardStars) {
  const last = history?.points?.at(-1);
  if (!last) return true;
  return last.state === 'RATED' ? cardStars === last.stars : cardStars == null;
}

/**
 * The last change of word over the rated points (R9): the star before the word the history ends on, the star it began
 * with, and when it changed. Null where every rating had the same word.
 *
 * @param {object[]} points the served history, oldest first
 * @returns {?{from: number, to: number, at: string}}
 */
export function wordMove(points) {
  const rated = points.filter((p) => p.state === 'RATED');
  const word = verdictWord(rated.at(-1)?.stars);
  const other = rated.findLastIndex((p) => verdictWord(p.stars) !== word);
  if (other < 0) return null;
  const [before, first] = [rated[other], rated[other + 1]];
  return { from: before.stars, to: first.stars, at: first.at };
}

/** The day word of a slide's date, which can be older than the change it led to: a weekday once it is a day old. */
function slideSince(at, now) {
  const instant = parseUtcInstant(at);
  return now.getTime() - instant.getTime() < DAY_MS ? dayWord(at, now).word : shortDow(ukDateStr(instant));
}

/**
 * The slide into the last change of word (R9), or null where there is none to name: the stars kept moving the word's
 * way, over rated points with no turn or gap, two stars or more in all. A single step that far is already a plain move.
 *
 * <p>It is dated from when the rating first left the starting word, not from the last change of word: "down from Worth
 * it since this afternoon" would say it was still Worth it until then.
 *
 * @returns {?{stars: number, at: string}} the star it began at, and when its word was first left
 */
function slideFrom(points, move) {
  if (isFar(move)) return null;
  const way = Math.sign(move.to - move.from);
  let start = points.length - 1;
  while (start > 0 && points[start - 1].state === 'RATED' && way * (points[start].stars - points[start - 1].stars) >= 0) {
    start -= 1;
  }
  const { stars } = points[start];
  if (!isFar({ from: stars, to: points.at(-1).stars })) return null;
  const word = verdictWord(stars);
  return { stars, at: points.slice(start).find((p) => verdictWord(p.stars) !== word).at };
}

/**
 * The first view's line, "Worth it until last night", "down from Worth it since last night" or "slipped slightly since
 * last night", or null where the window's name stays: only for a change of word under a day old, on a window that has
 * not passed, whose last point is a rating, and whose rating has not just come back after a gap.
 * A history that ends on a ruled-out forecast has no such line: the card's own sentence says why it is Poor.
 *
 * @param {?object} history the served answer
 * @param {{past: boolean, now: Date}} context
 * @returns {?string}
 */
export function firstViewLine(history, { past, now }) {
  if (past || history?.points.at(-1)?.state !== 'RATED') return null;
  const points = asPoor(history.points);
  if (returnAfterGap(points) != null) return null;
  const move = wordMove(points);
  if (!move || now.getTime() - parseUtcInstant(move.at).getTime() >= DAY_MS) return null;
  const { word } = dayWord(move.at, now);
  if (isFar(move)) return wordUntilLine(verdictWord(move.from), word);
  const up = move.to > move.from;
  const slid = slideFrom(points, move);
  if (slid == null) return movedSlightlyLine(up, word);
  return slideLine(up, verdictWord(slid.stars), slideSince(slid.at, now));
}

/** A past window's rating, as stars. */
function starsLabel(stars) {
  return `${stars}★`;
}

/** The sentence for a last point that is a gap, and the rating before it where there was one. */
function gapSentence(points, now, label) {
  const last = points.at(-1);
  const stamp = stampWords(last.at, now);
  const opening = last.tooChangeable ? `Not rated at ${stamp}: the weather was too changeable.` : `Not rated at ${stamp}.`;
  const before = points.findLast((p) => p.state === 'RATED');
  return before ? `${opening} ${label(before.stars)} before that.` : opening;
}

/** Whether a served point reads Poor: ruled out by the weather, or rated so. */
function readsPoor(point) {
  return point.state === 'STOOD_DOWN' || (point.state === 'RATED' && verdictWord(point.stars) === VERDICT_WORDS.STAND_DOWN);
}

/**
 * The sentence for a last point the weather ruled out: since the unbroken run of Poor began, rated or ruled out, and
 * the word before it where there was another.
 */
function ruledOutSentence(points, now) {
  const start = points.findLastIndex((p) => !readsPoor(p)) + 1;
  const sentence = `${VERDICT_WORDS.STAND_DOWN} since ${stampWords(points[start].at, now)}: ruled out by the weather.`;
  const before = points.slice(0, start).findLast((p) => p.state === 'RATED');
  return before && verdictWord(before.stars) !== VERDICT_WORDS.STAND_DOWN
    ? `${sentence} Previously ${verdictWord(before.stars)}.` : sentence;
}

/** A past window's last forecast that was not a rating: ruled out, or a gap, and the stars before it. */
function pastGapSentence(points, now) {
  const last = points.at(-1);
  if (last.state !== 'STOOD_DOWN') return gapSentence(points, now, starsLabel);
  const before = points.findLast((p) => p.state === 'RATED');
  const sentence = `Ruled out by the weather at ${stampWords(last.at, now)}.`;
  return before ? `${sentence} ${starsLabel(before.stars)} before that.` : sentence;
}

/** The sentence for a window still to come whose history does not end on a rating. */
function liveGapSentence(points, now) {
  return points.at(-1).state === 'STOOD_DOWN'
    ? ruledOutSentence(points, now) : gapSentence(asPoor(points), now, verdictWord);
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
  const sentence = `Rated ${verdictWord(first.stars)} ${onDay(first.at, now)}, after a period without a rating.`;
  const before = points.slice(0, start).findLast((p) => p.state === 'RATED');
  return before ? `${sentence} Previously ${verdictWord(before.stars)}.` : sentence;
}

/** The sentence for a change of word: how big it was, and how long ago. */
function moveSentence(points, move, now) {
  const { from, to, at } = move;
  const [before, after] = [verdictWord(from), verdictWord(to)];
  if (isFar(move)) return movedFarSentence(to > from, before, after, onDay(at, now));
  const slid = slideFrom(points, move);
  if (slid != null) return slideSentence(after, to > from, verdictWord(slid.stars), slideSince(slid.at, now));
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
  const { move } = history;
  const last = history.points.at(-1);
  const gaveIt = past && mine != null ? ` You gave it ${mine}★.` : '';
  if (last.state !== 'RATED') {
    return past ? `${pastGapSentence(history.points, now)}${gaveIt}` : liveGapSentence(history.points, now);
  }
  const points = past ? history.points : asPoor(history.points);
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
  return changed ? moveSentence(points, changed, now) : steadySentence(points, now);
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
  if (!past && (returnAfterGap(asPoor(points)) != null || wordMove(asPoor(points))?.at !== move.at)) return null;
  return `What changed: ${reason.replace(/\.$/, '')}.`;
}
