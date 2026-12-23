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

/** The secondary action: "Zoom to it" on a past window, "Show in This week" on a live one. */
function SecondaryAction({
  zoom, inPlan, onZoom, onOpenInPlan,
}) {
  return (
    <>
      {zoom && (
        <button
          type="button"
          className="wf-btn wf-btn--secondary"
          data-testid="map-callout-zoom"
          onClick={onZoom}
        >
          Zoom to it
        </button>
      )}
      {/* Withheld on a PAST window (outcome-rating-plan.md section 4 #14): the location sheet this opens is built from
          the briefing's windows, which never hold a past one. */}
      {inPlan && (
        <button
          type="button"
          className="wf-btn wf-btn--quiet wf-place-secondary"
          data-testid="map-callout-open-in-plan"
          aria-haspopup="dialog"
          onClick={(press) => onOpenInPlan(press.currentTarget)}
        >
          Show in This week
        </button>
      )}
    </>
  );
}

SecondaryAction.propTypes = {
  zoom: PropTypes.bool.isRequired,
  inPlan: PropTypes.bool.isRequired,
  onZoom: PropTypes.func.isRequired,
  onOpenInPlan: PropTypes.func.isRequired,
};

/**
 * Which actions a part of the row draws: the phone sheet splits it, the primary (the go link, or a past window's "Zoom to
 * it") standing in the first view and "Show in This week" in the full one.
 */
function actionsShown(past, part) {
  return {
    go: !past && part !== 'secondary',
    zoom: past && part !== 'secondary',
    inPlan: !past && part !== 'primary',
  };
}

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

/** The go link's facts when the part draws it, else null. */
function goIf(wanted, facts) {
  return wanted ? placeGo(facts) : null;
}

/**
 * The place card's actions, shared by the docked panel and the phone card (Fell F5g, `screen-spec.md` C4).
 *
 * <p>A LIVE window has one primary {@code go} action, "Leave by 06:13" with its drive and arrival under it, or
 * "Directions" when there is no leave-by to give (no measured drive, a night, a Lite reader). It is a link to a maps
 * page carrying only coordinates ({@link placeGo}), opening a new tab, and "Show in This week" stays under it as a
 * filled secondary. A PAST window has neither: its trip is not one to make, so "Zoom to it" stands alone (and a live
 * window has no "Zoom to it": the go action takes the map to the place).
 *
 * <p>On the panel the Lite viewline offer sits above the actions, in the reader's eye line rather than in the map's
 * corner ({@code viewlineUpsell}); the phone keeps it in its corner.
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
 * @param {function(HTMLElement): void} props.onOpenInPlan opens the place's four days; takes the pressed button
 * @param {?{show: boolean, onDismiss: function(): void, mapPaneRef: object}} [props.viewlineUpsell] the Lite offer
 * @param {'all'|'primary'|'secondary'} [props.part] which actions: the go link (or "Zoom to it") alone, "Show in
 *        This week" alone, or both (the panel)
 */
export default function MapPlaceActions({
  location, event = null, scoreIndex = null, driveMinutes = null, distanceMiles = null, driveTo = null, className, testId = undefined,
  onZoom, onOpenInPlan, viewlineUpsell = null, part = 'all',
}) {
  const shown = actionsShown(Boolean(event?.past), part);
  if (!shown.go && !shown.zoom && !shown.inPlan) return null;
  const go = goIf(shown.go, {
    location, event, scoreIndex, driveMinutes, driveTo, distanceMiles,
  });
  return (
    <div className={className} data-testid={testId}>
      <ViewlineOffer offer={viewlineUpsell} />
      {go && <GoLink go={go} />}
      <SecondaryAction
        zoom={shown.zoom}
        inPlan={shown.inPlan}
        onZoom={onZoom}
        onOpenInPlan={onOpenInPlan}
      />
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
  onOpenInPlan: PropTypes.func.isRequired,
  viewlineUpsell: PropTypes.shape({
    show: PropTypes.bool,
    onDismiss: PropTypes.func,
    mapPaneRef: PropTypes.shape({ current: PropTypes.any }),
  }),
  part: PropTypes.oneOf(['all', 'primary', 'secondary']),
};
