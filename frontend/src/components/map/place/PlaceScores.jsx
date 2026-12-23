import PropTypes from 'prop-types';
import ScoreBar from '../../ScoreBar.jsx';
import ProUpsellDoor, {
  SCORES_UPSELL_BODY, SCORES_UPSELL_HEADING, SCORES_UPSELL_LABEL,
} from '../../shared/ProUpsell.jsx';

/**
 * The Pro block of the card: Red Sky and Golden Hour, and on the coast the Tide match with its served fit phrase. A
 * Lite reader gets one Pro door in their place, never a blur.
 *
 * @param {object} props
 * @param {?number} [props.fiery]
 * @param {?number} [props.golden]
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
  const match = tide?.tideMatch ?? null;
  if (fiery == null && golden == null && match == null) return null;
  return (
    <div className="wf-place-scores" data-testid="map-callout-scores">
      {fiery != null && <ScoreBar label="Red Sky" score={fiery} metric="fiery" testId="map-callout-fiery" />}
      {golden != null && <ScoreBar label="Golden Hour" score={golden} metric="golden" testId="map-callout-golden" />}
      {match != null && (
        <>
          <ScoreBar label="Tide match" score={match} metric="tide" testId="map-callout-tide-match" />
          {tide.fitPhrase && (
            <p className="wf-place-fit" data-testid="map-callout-tide-fit">{tide.fitPhrase}</p>
          )}
        </>
      )}
    </div>
  );
}

PlaceScores.propTypes = {
  fiery: PropTypes.number,
  golden: PropTypes.number,
  tide: PropTypes.shape({ tideMatch: PropTypes.number, fitPhrase: PropTypes.string }),
  locked: PropTypes.bool,
};
