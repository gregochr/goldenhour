import { Fragment } from 'react';
import PropTypes from 'prop-types';
import { scoreWord, tideWord } from '../../../utils/verdictWord.js';
import ProUpsellDoor, {
  SCORES_UPSELL_BODY, SCORES_UPSELL_HEADING, SCORES_UPSELL_LABEL,
} from '../../shared/ProUpsell.jsx';

/** A measurement's name and its word, kept together on one line. */
function Word({ label, word, testId }) {
  return (
    <span className="wf-place-word" data-testid={testId}>
      {`${label} `}
      <b>{word}</b>
    </span>
  );
}

Word.propTypes = {
  label: PropTypes.string.isRequired,
  word: PropTypes.string.isRequired,
  testId: PropTypes.string.isRequired,
};

/**
 * The Pro block of the card, in words: Red Sky and Golden Hour, and on the coast the tide with its served fit phrase.
 * A Lite reader gets one Pro door in their place, never a blur.
 *
 * @param {object} props
 * @param {?number} [props.fiery] the served Red Sky score, 0 to 100
 * @param {?number} [props.golden] the served Golden Hour score, 0 to 100
 * @param {?object} [props.tide] the tide-alignment fact, or null
 * @param {boolean} [props.locked] offer the Lite door instead
 */
export default function PlaceScores({
  fiery = null, golden = null, tide = null, locked = false,
}) {
  if (locked) {
    return (
      <div className="wf-place-scores" data-testid="map-callout-scores-door">
        <ProUpsellDoor
          label={SCORES_UPSELL_LABEL}
          heading={SCORES_UPSELL_HEADING}
          body={SCORES_UPSELL_BODY}
          testIdPrefix="wf-scores-upsell"
          guide={{ section: 'fiery' }}
        />
      </div>
    );
  }
  const sky = [
    { label: 'Red Sky', word: scoreWord(fiery, 'fiery'), testId: 'map-callout-fiery' },
    { label: 'Golden Hour', word: scoreWord(golden, 'golden'), testId: 'map-callout-golden' },
  ].filter(({ word }) => word);
  const water = tideWord(tide?.good);
  if (sky.length === 0 && !water) return null;
  return (
    <div className="wf-place-scores" data-testid="map-callout-scores">
      {sky.length > 0 && (
        <p className="wf-place-words">
          {sky.map((row, i) => (
            <Fragment key={row.label}>
              {i > 0 && ' · '}
              <Word {...row} />
            </Fragment>
          ))}
        </p>
      )}
      {water && (
        <p className="wf-place-words">
          <Word label="Tide" word={water} testId="map-callout-tide" />
          {tide.fitPhrase && (
            <>
              {' · '}
              <span data-testid="map-callout-tide-fit">{tide.fitPhrase}</span>
            </>
          )}
        </p>
      )}
    </div>
  );
}

PlaceScores.propTypes = {
  fiery: PropTypes.number,
  golden: PropTypes.number,
  tide: PropTypes.shape({ good: PropTypes.bool, fitPhrase: PropTypes.string }),
  locked: PropTypes.bool,
};
