import PropTypes from 'prop-types';
import { placeGo } from '../../utils/mapPlaceGo.js';
import ViewlineUpsellChip from './ViewlineUpsellChip.jsx';

/** The go action: a link to an external maps page (a new tab), its label over its sub-line. */
function GoLink({ go }) {
  return (
    <a
      className="wf-btn wf-btn--go wf-place-go"
      data-testid="map-callout-go"
      href={go.href}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={[go.label, go.sub, 'opens maps in a new tab'].filter(Boolean).join(', ')}
    >
      <svg className="wf-place-go-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
        <path d="M12 2 4.5 21l7.5-4.2 7.5 4.2z" fill="currentColor" />
      </svg>
      <span className="wf-place-go-text">
        <span className="wf-place-go-label" data-testid="map-callout-go-label">{go.label}</span>
        {go.sub && (
          <span className="wf-place-go-sub" data-testid="map-callout-go-sub">{go.sub}</span>
        )}
      </span>
    </a>
  );
}

GoLink.propTypes = {
  go: PropTypes.shape({
    label: PropTypes.string.isRequired,
    sub: PropTypes.string,
    href: PropTypes.string.isRequired,
  }).isRequired,
};

/** "Zoom to it" on a past window. */
function ZoomAction({ onZoom }) {
  return (
    <button type="button" className="wf-btn wf-btn--secondary" data-testid="map-callout-zoom" onClick={onZoom}>
      Zoom to it
    </button>
  );
}

ZoomAction.propTypes = { onZoom: PropTypes.func.isRequired };

/** The Lite viewline offer above the panel's actions, when there is one to make. */
function ViewlineOffer({ offer }) {
  return offer?.show ? <ViewlineUpsellChip onDismiss={offer.onDismiss} mapPaneRef={offer.mapPaneRef} /> : null;
}

ViewlineOffer.propTypes = {
  offer: PropTypes.shape({
    show: PropTypes.bool,
    onDismiss: PropTypes.func,
    mapPaneRef: PropTypes.shape({ current: PropTypes.any }),
  }),
};

/**
 * The place card's one action, shared by the docked panel and the phone card (Fell F5g, `screen-spec.md` C4).
 *
 * <p>A LIVE window has the primary {@code go} action, "Leave by 06:13" with its drive and arrival under it, or
 * "Directions" when there is no leave-by to give (no measured drive, a night, a Lite reader). It is a link to a maps
 * page carrying only coordinates ({@link placeGo}), opening a new tab. A PAST window has no trip to make, so
 * "Zoom to it" stands in its place (and a live window has no "Zoom to it": the go action takes the map to the place).
 *
 * <p>On the panel the Lite viewline offer sits above the action ({@code viewlineUpsell}); the phone keeps it in its
 * corner.
 *
 * @param {object} props
 * @param {object} props.location the selected place
 * @param {?object} props.event the active EV row
 * @param {?object} props.scoreIndex the score index the leave-by's event instant is read from
 * @param {?number} props.driveMinutes the reader's measured drive, or null
 * @param {?number} [props.distanceMiles] the served miles, home origin only
 * @param {?string} props.driveTo the drive point's name when the minutes are measured to one
 * @param {string} props.className the row's layout class
 * @param {?string} [props.testId] the row's test id
 * @param {function(): void} props.onZoom flies the map to the place (the past window's one action)
 * @param {?{show: boolean, onDismiss: function(): void, mapPaneRef: object}} [props.viewlineUpsell] the Lite offer
 */
export default function MapPlaceActions({
  location, event = null, scoreIndex = null, driveMinutes = null, distanceMiles = null, driveTo = null, className,
  testId = undefined, onZoom, viewlineUpsell = null,
}) {
  const past = Boolean(event?.past);
  const go = past ? null : placeGo({
    location, event, scoreIndex, driveMinutes, driveTo, distanceMiles,
  });
  return (
    <div className={className} data-testid={testId}>
      <ViewlineOffer offer={viewlineUpsell} />
      {go && <GoLink go={go} />}
      {past && <ZoomAction onZoom={onZoom} />}
    </div>
  );
}

MapPlaceActions.propTypes = {
  location: PropTypes.shape({
    id: PropTypes.oneOfType([PropTypes.number, PropTypes.string]),
    name: PropTypes.string,
    lat: PropTypes.number.isRequired,
    lon: PropTypes.number.isRequired,
    drivePointLat: PropTypes.number,
    drivePointLon: PropTypes.number,
  }).isRequired,
  event: PropTypes.shape({ past: PropTypes.bool, kind: PropTypes.string }),
  scoreIndex: PropTypes.object,
  driveMinutes: PropTypes.number,
  distanceMiles: PropTypes.number,
  driveTo: PropTypes.string,
  className: PropTypes.string.isRequired,
  testId: PropTypes.string,
  onZoom: PropTypes.func.isRequired,
  viewlineUpsell: PropTypes.shape({
    show: PropTypes.bool,
    onDismiss: PropTypes.func,
    mapPaneRef: PropTypes.shape({ current: PropTypes.any }),
  }),
};
