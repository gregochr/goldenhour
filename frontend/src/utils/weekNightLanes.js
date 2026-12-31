/**
 * The night cards of This week (night-nav-plan.md "This week cards"): the Aurora and Meteors lanes open the Map's Night
 * on their own date and name the night's best place, and a reader of dark-sky nights gets a "Dark sky" card on a night
 * whose best place is Worth it. It reads the served nights ({@code GET /api/nights}) and prints what they say; the only
 * choice made here is which drive tier's block to read, which is the one the header reads.
 */
import { ratingFace } from './ratingFace.js';
import { topicStyle } from './topicPalette.js';
import { VERDICT_WORDS } from './verdictWords.js';

/** The layer each night topic opens. */
const LAYER_OF = Object.freeze({ AURORA: 'AURORA', METEOR: 'ASTRO' });

/** The lowest rating that is Worth it: the floor of a dark-sky card. */
const WORTH_IT_RATING = 4;

/** The dark-sky card's type: a client lane, never a served hot topic. */
const DARK_SKY = 'DARK_SKY';

const NOT_SCORED = 'Not scored yet';

/** The active tier's part of a layer's block, else the top level (Any, unmeasured, Lite). */
function tierView(block, tierMinutes) {
  return (tierMinutes != null && block?.byTier?.[String(tierMinutes)]) || block;
}

/** "Best: Copt Hill, Worth it", or null where the block names no place. The verdict words never break across lines. */
function bestLine(best, layer) {
  if (!best?.name) return null;
  const words = ratingFace(best.rating, true, layer).text.replaceAll(' ', '\u00a0');
  return `Best: ${best.name}, ${words}`;
}

/** The second line of a topic card: the best place; "Not scored yet" for meteors only; else nothing. */
function noteFor(type, night, tierMinutes) {
  if (!night) return null;
  const layer = LAYER_OF[type];
  const block = layer === 'AURORA' ? night.aurora : night.darkSky;
  if (!block?.scored) return type === 'METEOR' ? NOT_SCORED : null;
  return bestLine(tierView(block, tierMinutes)?.best, layer);
}

/** A Meteors lane is titled for its shower; any night lane says where it opens. */
function nightTopicLane(lane, { byDate, tierMinutes, hasDoor }) {
  return {
    ...lane,
    name: lane.showerName ?? lane.name,
    note: noteFor(lane.type, byDate.get(lane.topicDate), tierMinutes),
    nightDoor: hasDoor ? { date: lane.topicDate, layer: LAYER_OF[lane.type] } : null,
  };
}

/** The "Dark sky · Worth it" card of one night, or null where the night's best in the tier is not rated that high. */
function darkSkyLane(column, index, night, { tierMinutes, palette, hasDoor }) {
  const block = night?.darkSky;
  if (!block?.scored) return null;
  const best = tierView(block, tierMinutes)?.best;
  if (!(best?.rating >= WORTH_IT_RATING)) return null;
  const style = topicStyle(DARK_SKY, null, palette);
  return {
    key: `${DARK_SKY}:${column.date}`,
    type: DARK_SKY,
    tapType: DARK_SKY,
    memberNames: [],
    night: true,
    name: style.name,
    colour: style.colour,
    startCol: index + 1,
    endCol: index + 1,
    detail: VERDICT_WORDS.WORTH_IT,
    note: bestLine(best, 'ASTRO'),
    detailDate: column.date,
    peak: null,
    startsBefore: false,
    endsAfter: false,
    dates: [column.date],
    topicDate: column.date,
    jump: null,
    mapDoor: null,
    target: null,
    nightDoor: hasDoor ? { date: column.date, layer: 'ASTRO' } : null,
    order: Number.MAX_SAFE_INTEGER,
    row: 0,
  };
}

/**
 * The lanes with the night cards' doors and second lines, and the dark-sky cards after them (last in served order, so
 * the block's cap counts them like any other).
 *
 * @param {Array<object>} lanes the decorated topic lanes
 * @param {object} args
 * @param {?Array<object>} args.nights the served nights, or null while loading or after a failure with nothing held
 * @param {?{darkSkyNights: ?boolean}} args.interests the reader's night interests
 * @param {?number} args.tierMinutes the active drive tier's minutes, or null for Any or unmeasured
 * @param {Array<{date: string, live: boolean}>} args.columns the matrix's columns
 * @param {object} args.palette the theme's palette
 * @param {string} args.todayStr the UK civil today
 * @param {boolean} args.hasDoor whether there is a Map to open
 * @returns {Array<object>}
 */
export function withNightCards(lanes, {
  nights, interests, tierMinutes, columns, palette, todayStr, hasDoor,
}) {
  const byDate = new Map((nights ?? []).map((night) => [night.date, night]));
  const env = {
    byDate, tierMinutes, palette, hasDoor,
  };
  const cards = [];
  if (interests?.darkSkyNights) {
    columns.forEach((column, index) => {
      if (!column.live || column.date < todayStr) return;
      const card = darkSkyLane(column, index, byDate.get(column.date), env);
      if (card) cards.push(card);
    });
  }
  // The same array when nothing is a night card, so a memo downstream does not move.
  if (cards.length === 0 && !lanes.some((lane) => LAYER_OF[lane.type])) return lanes;
  return [...lanes.map((lane) => (LAYER_OF[lane.type] ? nightTopicLane(lane, env) : lane)), ...cards];
}
