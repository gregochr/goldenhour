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
 * The quiet line while the forecast has moved: "4★ until last night · medium confidence" in place of the window's name.
 * The name's own words stay, unseen, to size the line, so the block is never taller than before the answer arrived; the
 * new words are drawn over them, and where they need another line the confidence is the part that goes.
 */
function MovedLine({
  when, kind, confidence, movedLine,
}) {
  return (
    <>
      <span className="wf-place-when-ghost" aria-hidden="true">
        <span className="wf-place-kind">{when}</span>
        {confidence && ` · ${confidence}`}
      </span>
      <span className="wf-place-when-moved" data-testid="map-callout-moved-line">
        <span className="sr-only">{`${when}, `}</span>
        <span className="wf-place-kind" data-kind={kind}>{movedLine}</span>
        {confidence && (
          <>
            {' '}
            <span className="wf-place-when-conf">{`· ${confidence}`}</span>
          </>
        )}
      </span>
    </>
  );
}

MovedLine.propTypes = {
  when: PropTypes.string.isRequired,
  kind: PropTypes.string.isRequired,
  confidence: PropTypes.string,
  movedLine: PropTypes.string.isRequired,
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
 * @param {?string} [props.movedLine] "4★ until last night", which takes the window's name's place while it is set
 */
export default function PlaceVerdict({
  verdict, event, slot, auroraLevel = null, movedLine = null,
}) {
  const { when, confidence } = verdictWhen(event, { rated: verdict.state === 'rating', slot });
  return (
    <div className="wf-place-verdict" data-testid="map-callout-verdict">
      <Score verdict={verdict} />
      <span className={movedLine ? 'wf-place-when wf-place-when--moved' : 'wf-place-when'} data-testid="map-callout-when">
        {movedLine ? (
          <MovedLine when={when} kind={kindClass(event)} confidence={confidence} movedLine={movedLine} />
        ) : (
          <>
            <span className="wf-place-kind" data-kind={kindClass(event)} data-aurora-level={auroraLevel ?? undefined}>
              {when}
            </span>
            {confidence && ` · ${confidence}`}
          </>
        )}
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
  movedLine: PropTypes.string,
};
