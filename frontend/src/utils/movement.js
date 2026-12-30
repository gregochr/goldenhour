/**
 * Run-to-run movement — how the This week change line states that a window's outlook has changed.
 *
 * <p>{@code BriefingRegion.meanRatingDelta} is published only where the same region carried a voting mean in both this
 * serve and the previous briefing build, so a null is "no basis", never "no change". The line prints which way it went
 * and no figure (verdict-words-plan.md, phase 4): a delta under {@code MIN_MOVE} is not a move.
 *
 * <p>A rising mean is better weather, so up is {@code --color-verdict-5} (the Worth it colour, also the Worth it word and
 * "also good") and down is {@code --color-ink-2}: a fall is information rather than a verdict. Both are small type, so
 * neither is a fill.
 */
import { MOVEMENT_WORDS } from './verdictWords.js';

/** Up and down: the tones the stylesheet keys its colours on. */
export const TONE_UP = 'up';
/** @see TONE_UP */
export const TONE_DOWN = 'down';

/** The smallest change, in stars at one decimal place, that is called a move: less is too slight to report (owner). */
export const MIN_MOVE = 0.5;

/**
 * The move for one delta, or null when there is nothing to state: no basis, or a change that, rounded to one decimal
 * place, is under {@link MIN_MOVE} in either direction.
 *
 * @param {?number} delta the served {@code meanRatingDelta}
 * @returns {?{tone: string, word: string}}
 */
export function movementChip(delta) {
  if (typeof delta !== 'number' || !Number.isFinite(delta)) return null;
  const rounded = Number(delta.toFixed(1));
  if (Math.abs(rounded) < MIN_MOVE) return null;
  return rounded > 0 ? { tone: TONE_UP, word: MOVEMENT_WORDS.UP } : { tone: TONE_DOWN, word: MOVEMENT_WORDS.DOWN };
}

/** How many movers the change line names. Two, as the design has it — a line, not a list. */
export const MAX_MOVERS = 2;

/**
 * The windows worth naming in the change line, biggest absolute move first.
 *
 * <p><b>A window that did not move is not a mover</b>: "Tonight sunset unchanged in Cumbria" is a sentence about
 * nothing. So the line ranks moves of at least {@link MIN_MOVE} only, and when none survives it draws nothing.
 *
 * <p>Ties break chronologically, because {@code cards} arrives in the payload's own order and the
 * sort below is stable. That is the strip's only ordering and the line must not introduce a second
 * one.
 *
 * @param {Array} cards the strip's thumbnail descriptors, chronological
 * @param {number} [limit] how many to return
 * @returns {Array<{key: string, label: string, regionName: string, chip: object}>} the movers
 */
export function topMovers(cards, limit = MAX_MOVERS) {
  return (cards || [])
    .map((card) => {
      const chip = movementChip(card?.movement?.delta);
      if (!chip) return null;
      return {
        key: card.key,
        label: card.label,
        regionName: card.movement.regionName,
        chip,
        magnitude: Math.abs(card.movement.delta),
      };
    })
    .filter(Boolean)
    .sort((a, b) => b.magnitude - a.magnitude)
    .slice(0, limit);
}
