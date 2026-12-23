import PropTypes from 'prop-types';
import { subjectWordsOf } from '../../utils/locationTypes.js';
import FavouriteToggle from '../shared/FavouriteToggle.jsx';
import CloseButton from '../shared/CloseButton.jsx';
import { formatDriveDuration } from '../../utils/briefingDisplay.js';

/** The place's facts and, for a window still to come, the drive to it (omitted when unmeasured). */
function subLine(location, driveMinutes, past) {
  return [
    location.regionName,
    ...subjectWordsOf(location.locationType),
    Number.isFinite(location.bortleClass) ? `Dark sky ${location.bortleClass}` : null,
    !past && Number.isFinite(driveMinutes) ? formatDriveDuration(driveMinutes) : null,
  ].filter(Boolean).join(' · ');
}

/**
 * The place card's head, shared by the docked panel and the phone's sheet: the name over "region · subject", the
 * bookmark and the close. The panel's classes ({@code wf-place-*}) and the sheet's ({@code wf-callout-*}) keep their own
 * sizes; the markup is one. The sub-line is ellipsised on a narrow card, so the full text is also its title.
 *
 * @param {object} props
 * @param {object} props.location the selected place
 * @param {'panel'|'card'} props.variant which surface this is
 * @param {object} props.upsell {@code useFavouriteUpsell}'s state, shown by the parent below the head
 * @param {{current: ?HTMLElement}} props.closeRef the close button, the body's focus survivor
 * @param {?function(): void} [props.onClose] the close press; null draws no close button (the panel stacked over Ask)
 * @param {object} [props.dragHandlers] the sheet's drag on the head
 */
export default function MapPlaceHead({
  location, variant, upsell, closeRef, onClose = null, dragHandlers = undefined, driveMinutes = null, past = false,
}) {
  const panel = variant === 'panel';
  const sub = subLine(location, driveMinutes, past);
  const bookmark = (
    <FavouriteToggle
      kind="place"
      id={location.id ?? null}
      name={location.name}
      upsell={upsell}
      testId="map-callout-favourite"
      icon={panel}
    />
  );
  const close = onClose && (
    <CloseButton
      ref={closeRef}
      label={`Close ${location.name}`}
      target={panel ? 'default' : 'corner'}
      testId="map-callout-close"
      onClick={onClose}
    />
  );
  return (
    <div
      className={panel ? 'wf-place-head' : 'wf-callout-head wf-psheet-head'}
      data-testid="map-callout-head"
      {...dragHandlers}
    >
      <div className={panel ? 'wf-place-title' : 'wf-callout-title'}>
        <b>{location.name}</b>
        {(sub || !panel) && (
          <span className={panel ? 'wf-place-sub' : 'wf-callout-sub'} title={panel ? undefined : sub}>{sub}</span>
        )}
      </div>
      {/* Grouped at the right on both, so the bookmark never sits mid-row (on the sheet, under the grabber). */}
      <div className={panel ? 'wf-place-controls' : 'wf-psheet-controls'}>
        {bookmark}
        {close}
      </div>
    </div>
  );
}

MapPlaceHead.propTypes = {
  location: PropTypes.shape({
    id: PropTypes.oneOfType([PropTypes.number, PropTypes.string]),
    name: PropTypes.string.isRequired,
    regionName: PropTypes.string,
    locationType: PropTypes.oneOfType([PropTypes.string, PropTypes.arrayOf(PropTypes.string)]),
    bortleClass: PropTypes.number,
  }).isRequired,
  driveMinutes: PropTypes.number,
  past: PropTypes.bool,
  variant: PropTypes.oneOf(['panel', 'card']).isRequired,
  upsell: PropTypes.object.isRequired,
  closeRef: PropTypes.shape({ current: PropTypes.any }).isRequired,
  onClose: PropTypes.func,
  dragHandlers: PropTypes.object,
};
