import PropTypes from 'prop-types';
import { rampFor } from '../../../utils/scoreRamp.js';
import { useTheme } from '../../../hooks/useTheme.js';
import { verdictWord } from '../../../utils/verdictWord.js';
import { readableInkOn } from '../../../utils/windowFirstSpots.js';
import { kindClass, verdictWhen } from '../../../utils/placeCard.js';

/** The rating pill and its word, or the state that stands in for them. */
function Score({ verdict }) {
  const ramp = rampFor(useTheme());
  const { state, rating, word } = verdict;
  if (state === 'hw') {
    return (
      <span className="wf-callout-verdict-score wf-callout-verdict-comfort" data-testid="map-callout-hw-word">{word}</span>
    );
  }
  if (state === 'rating') {
    const fill = ramp.hex(rating);
    return (
      <span className="wf-place-score" data-testid="map-callout-score">
        <span className="wf-callout-verdict-score" style={{ background: fill, color: readableInkOn(fill) }}>
          {`${rating}★`}
        </span>
        {' '}
        <b className="wf-place-score-word">{verdictWord(rating)}</b>
      </span>
    );
  }
  // A wildlife hide's is a permanent label, not the muted line a place still waiting for a score shares.
  const quiet = state === 'comfort' ? 'wf-callout-verdict-comfort' : 'unscored';
  return <span className={`wf-callout-verdict-score ${quiet}`} data-testid="map-callout-score">{word}</span>;
}

Score.propTypes = {
  verdict: PropTypes.shape({
    state: PropTypes.string.isRequired, rating: PropTypes.number, word: PropTypes.string,
  }).isRequired,
};

/**
 * The verdict line of the place card: the rating (or the state that replaces it), then a quiet line naming the window
 * and, for a rated upcoming solar window, how much the forecast is trusted. An aurora window keeps its level colour.
 *
 * @param {object} props
 * @param {{state: string, rating: ?number, word: ?string}} props.verdict {@code windowState}'s answer
 * @param {object} props.event the window on screen
 * @param {?object} props.slot the briefing slot, for its confidence
 * @param {?string} [props.auroraLevel] the alert level that colours an aurora window's word
 */
export default function PlaceVerdict({
  verdict, event, slot, auroraLevel = null,
}) {
  const { when, confidence } = verdictWhen(event, { rated: verdict.state === 'rating', slot });
  return (
    <div className="wf-place-verdict" data-testid="map-callout-verdict">
      <Score verdict={verdict} />
      <span className="wf-place-when" data-testid="map-callout-when">
        <span className="wf-place-kind" data-kind={kindClass(event)} data-aurora-level={auroraLevel ?? undefined}>
          {when}
        </span>
        {confidence && ` · ${confidence}`}
      </span>
    </div>
  );
}

PlaceVerdict.propTypes = {
  verdict: PropTypes.object.isRequired,
  event: PropTypes.shape({
    kind: PropTypes.string, eventType: PropTypes.string, date: PropTypes.string, time: PropTypes.string,
  }).isRequired,
  slot: PropTypes.object,
  auroraLevel: PropTypes.string,
};
