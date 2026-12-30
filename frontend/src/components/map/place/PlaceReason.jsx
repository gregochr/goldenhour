import PropTypes from 'prop-types';
import { regionKicker } from '../../../utils/regionKicker.js';

/** Borrowed prose names its owner: a region's gloss printed bare on a place's card reads as a read of this place. */
function Kicker({ region }) {
  if (!region) return null;
  return (
    <span className="wf-callout-reason-region" data-testid="map-callout-reason-region">{regionKicker(region)}</span>
  );
}

Kicker.propTypes = { region: PropTypes.string };

/**
 * The written why, as plain text: under "Why it's the best bet" when the served pick names this place, else a
 * paragraph. The two are never printed together.
 *
 * @param {object} props
 * @param {?string} props.ownReason this location's served summary
 * @param {?string} props.regionReason the region's gloss, when there is no summary
 * @param {?string} props.region the region whose gloss it is
 * @param {?object} props.pick the served pick when it names this place, else null
 */
export default function PlaceReason({
  ownReason, regionReason, region, pick,
}) {
  const reason = ownReason ?? regionReason;
  if (!reason) return null;
  if (!pick) {
    return (
      <p className="wf-callout-reason" data-testid="map-callout-reason" data-cut-prose>
        <Kicker region={region} />
        {reason}
      </p>
    );
  }
  return (
    <section
      className="wf-callout-bestbet"
      data-testid="map-callout-bestbet"
      data-cut-prose
      aria-labelledby="wf-callout-bestbet-head"
    >
      <h3 id="wf-callout-bestbet-head" className="wf-callout-bestbet-head" data-testid="map-callout-bestbet-head">
        {pick.kind === 'also' ? 'Why it’s also good' : 'Why it’s the best bet'}
      </h3>
      {regionReason && (
        <p className="wf-callout-bestbet-gloss" data-testid="map-callout-bestbet-gloss">
          <Kicker region={region} />
          {regionReason}
        </p>
      )}
      {ownReason && <p className="wf-callout-bestbet-why" data-testid="map-callout-bestbet-why">{ownReason}</p>}
    </section>
  );
}

PlaceReason.propTypes = {
  ownReason: PropTypes.string,
  regionReason: PropTypes.string,
  region: PropTypes.string,
  pick: PropTypes.shape({ kind: PropTypes.string }),
};
