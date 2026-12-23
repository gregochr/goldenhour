import PropTypes from 'prop-types';
import { outsideText } from '../../../utils/outsideText.js';
import { SubRegionActionButton, SubRegionStatusLine } from '../../subregions/SubRegionActions.jsx';
import { PlaceDoor } from '../../subregions/SubRegionDoors.jsx';

/**
 * Why a place outside the reader's sub-regions has no ratings, with the picker button and the Pro door. A wildlife hide
 * is never rated, so it keeps the status line, button and door and drops the sentence.
 *
 * @param {object} props
 * @param {{name: string, regionName: ?string, subRegionName: ?string}} props.location
 * @param {boolean} props.hide
 */
export default function PlaceOutside({ location, hide }) {
  return (
    <div className="wf-loc-outside" data-testid="map-callout-outside">
      {!hide && (
        <p className="wf-loc-outside-text" data-testid="map-callout-outside-text">
          {outsideText({
            subRegionName: location.subRegionName ?? null,
            place: location.name,
            regionName: location.regionName ?? null,
          })}
        </p>
      )}
      <SubRegionStatusLine className="wf-loc-outside-line" testId="map-callout-outside-status" />
      <div className="wf-loc-outside-actions">
        <SubRegionActionButton className="wf-btn wf-btn--secondary" testId="map-callout-subregion-action" />
        <PlaceDoor place={location.name} />
      </div>
    </div>
  );
}

PlaceOutside.propTypes = {
  location: PropTypes.shape({
    name: PropTypes.string.isRequired, regionName: PropTypes.string, subRegionName: PropTypes.string,
  }).isRequired,
  hide: PropTypes.bool.isRequired,
};
