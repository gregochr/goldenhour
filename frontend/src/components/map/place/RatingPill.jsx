import PropTypes from 'prop-types';
import { rampFor } from '../../../utils/scoreRamp.js';
import { useTheme } from '../../../hooks/useTheme.js';
import { verdictWord } from '../../../utils/verdictWord.js';
import { readableInkOn } from '../../../utils/windowFirstSpots.js';
import { VERDICT_WORDS } from '../../../utils/verdictWords.js';
import { ratingFace } from '../../../utils/ratingFace.js';
import { NIGHT_TYPE } from '../../../utils/askNights.js';

/** A past window's stars, on the theme's score ramp in a readable ink. */
function StarPill({ rating }) {
  const fill = rampFor(useTheme()).hex(rating);
  return (
    <span className="wf-callout-verdict-score" style={{ background: fill, color: readableInkOn(fill) }}>
      {`${rating}★`}
    </span>
  );
}

StarPill.propTypes = { rating: PropTypes.number.isRequired };

/**
 * The map's rating pill: the star on the score ramp in a readable ink, or in words the verdict in its mark's colour
 * ({@code index.css}, golden-labels-plan.md), the aurora's greens on an aurora night.
 *
 * <p>Its own module because Plan a shoot draws it too, without the rest of the place card's verdict.
 */
export default function RatingPill({ rating, words = false, eventType }) {
  if (words) {
    return (
      <span
        className="wf-callout-verdict-score"
        data-mark={ratingFace(rating, true, eventType).mark}
        data-night={eventType === NIGHT_TYPE.AURORA ? 'aurora' : undefined}
      >
        {verdictWord(rating)}
      </span>
    );
  }
  return <StarPill rating={rating} />;
}

RatingPill.propTypes = {
  rating: PropTypes.number.isRequired, words: PropTypes.bool, eventType: PropTypes.string,
};

/**
 * The "Poor" of a place the weather ruled out, in the pill a rated Poor wears (stood-down-is-poor-plan.md P4). It has
 * no rating, so nothing can count, sort or average it.
 */
export function RuledOutPill() {
  return (
    <span className="wf-callout-verdict-score" data-mark="poor">
      {VERDICT_WORDS.STAND_DOWN}
    </span>
  );
}
