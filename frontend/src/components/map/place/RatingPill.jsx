import PropTypes from 'prop-types';
import { rampFor } from '../../../utils/scoreRamp.js';
import { useTheme } from '../../../hooks/useTheme.js';
import { verdictWord } from '../../../utils/verdictWord.js';
import { readableInkOn } from '../../../utils/windowFirstSpots.js';
import { STOOD_FIELD_SCORE } from '../../../utils/heatSpots.js';
import { VERDICT_WORDS } from '../../../utils/verdictWords.js';

/**
 * The map's rating pill: the star, or in words the verdict, on the ramp in a readable ink.
 *
 * <p>Its own module because Plan a shoot draws it too, without the rest of the place card's verdict.
 *
 * <p>The pill is text on a fill, not a mark, so it stays on the score ramp on every window, an aurora night included
 * (night-words-plan.md N2), though the marks beside it are green there.
 */
export default function RatingPill({ rating, words = false }) {
  const fill = rampFor(useTheme()).hex(rating);
  return (
    <span className="wf-callout-verdict-score" style={{ background: fill, color: readableInkOn(fill) }}>
      {words ? verdictWord(rating) : `${rating}★`}
    </span>
  );
}

RatingPill.propTypes = { rating: PropTypes.number.isRequired, words: PropTypes.bool };

/**
 * The "Poor" of a place the weather ruled out, in the pill a rated Poor wears (stood-down-is-poor-plan.md P4). It has
 * no rating: the ramp colour is the one its ground is painted with, so nothing can count, sort or average it.
 */
export function RuledOutPill() {
  const fill = rampFor(useTheme()).hex(STOOD_FIELD_SCORE);
  return (
    <span className="wf-callout-verdict-score" style={{ background: fill, color: readableInkOn(fill) }}>
      {VERDICT_WORDS.STAND_DOWN}
    </span>
  );
}
