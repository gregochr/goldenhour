import React from 'react';
import PropTypes from 'prop-types';
import { useWarnings } from '../context/WarningsContext.jsx';
import WarningChip, { WarningFooter } from './WarningChip.jsx';
import { WarningAdviceLink, WarningDetail } from './WindowWarningsBody.jsx';
import { levelWord } from '../utils/warnings.js';
import { warningOverlapsHorizon } from '../utils/warningLens.js';

/**
 * The body of a Met Office warning card in "Coming up" (weather-warnings-plan.md W3b).
 *
 * <p>Always drawn, open or closed: the shared chip (official level colour, the level word always printed, "Updated"
 * for the served flag), "Raised from X" while the 24 h flag holds, and the attribution with the Met Office link the
 * licence requires wherever a warning shows. Open, it adds the warning in full through the same {@code WarningDetail}
 * the warning detail view elsewhere uses (headline, update text, every what-to-expect line, what should I do, further details, validity
 * in UK time, the matrix), the style guide's advice link and a door to the plan when the warning touches the scored
 * days. A warning that starts after the scored days only shows here, so the full text must be reachable here.
 *
 * <p>Everything is drawn from the polled warning that {@code reconcileFeed} attached, never from the feed's own copy.
 * No stars, verdict colours or ramp: a warning is not a rating. The stale line prints once at the top of the pane.
 *
 * @param {object} props
 * @param {object} props.entry the entry view; {@code warning} is the polled warning, {@code action} the served door
 * @param {boolean} props.open whether the row is open
 * @param {string} [props.panelId] the id of the element holding the full text, which the row's button controls
 * @param {Array<object>} [props.locations] the client roster, which names the places in the Includes line
 * @param {?function(object, (string|number|null)): void} [props.onShowWarningOnMap] opens the Map with this warning's
 *        places picked out (given the warning and a served region id or null); absent: no door
 * @param {string} [props.todayStr] the pane's own UK today, which the map's horizon (today to T+3) counts from
 * @param {function} props.onGoToPlan switches to the Plan tab; takes the door's date
 */
export default function WindowComingUpWarning({
  entry, open, onGoToPlan, panelId = undefined, locations = undefined, onShowWarningOnMap = undefined,
  todayStr = undefined,
}) {
  const served = useWarnings();
  const { warning, action } = entry;
  if (!warning) return null;
  const raisedFrom = typeof warning.upgradedFrom === 'string' ? levelWord(warning.upgradedFrom) : null;
  const planDoor = action?.kind === 'plan' && action.date;
  // The places inside it, on the Map: only while the warning reaches the Map's windows (today to T+3, UK dates), and
  // through the map door, so its marks are › (it goes to another view). Never a door onto nothing.
  const placesDoor = onShowWarningOnMap && warningOverlapsHorizon(warning, todayStr)
    ? { view: true, onShow: (regionId) => onShowWarningOnMap(warning, regionId) }
    : undefined;
  return (
    <div className="flex flex-col gap-1.5" data-testid="coming-up-warning">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <WarningChip warning={warning} href={served.metOfficeUrl} />
        {raisedFrom && (
          <span data-testid="coming-up-warning-raised" className="tabular-nums text-meta text-plex-text-secondary">
            {`Raised from ${raisedFrom}`}
          </span>
        )}
      </div>
      {/* The panel the row's button controls: the full text, only while the row is open. */}
      <div id={panelId} hidden={!open} className="flex flex-col gap-1.5" data-testid="coming-up-warning-panel">
        {open && <WarningDetail warning={warning} locations={locations} showChip={false} placesDoor={placesDoor} />}
        {open && <WarningAdviceLink />}
        {open && planDoor && (
          <button
            type="button"
            className="wf-cu-action self-start"
            data-testid="coming-up-warning-plan-door"
            onClick={() => onGoToPlan(action.date)}
          >
            {action.label}
          </button>
        )}
      </div>
      <WarningFooter
        showAttribution
        stale={false}
        lastCheckedAt={served.lastCheckedAt}
        attribution={served.attribution}
        href={served.metOfficeUrl}
      />
    </div>
  );
}

WindowComingUpWarning.propTypes = {
  entry: PropTypes.shape({
    warning: PropTypes.object,
    action: PropTypes.shape({
      kind: PropTypes.string,
      label: PropTypes.string,
      date: PropTypes.string,
    }),
  }).isRequired,
  open: PropTypes.bool.isRequired,
  panelId: PropTypes.string,
  onGoToPlan: PropTypes.func.isRequired,
  locations: PropTypes.arrayOf(PropTypes.object),
  onShowWarningOnMap: PropTypes.func,
  todayStr: PropTypes.string,
};
