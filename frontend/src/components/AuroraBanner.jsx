import React, { useMemo, useState } from 'react';
import PropTypes from 'prop-types';
import { useWindowFirstBriefing } from '../context/WindowFirstBriefingContext.jsx';
import { useAuroraBannerFocusRefs, useAuroraBannerFocusRestore } from '../hooks/useAuroraBannerFocus.js';
import { useAuroraScores } from '../hooks/useAuroraScores.js';
import { useAuroraStatus } from '../hooks/useAuroraStatus.js';
import { useAuroraViewline } from '../hooks/useAuroraViewline.js';
import { useIsMobile } from '../hooks/useIsMobile.js';
import { areaField } from '../utils/auroraBannerScores.js';
import { auroraNightLive } from '../utils/auroraTab.js';
import {
  SEVERITY, alertKeyFor, deriveModel, doorKind, formatDetectedAt, isBannerRendering,
  isExpanded, isViewlineEnabled, mapLens, rootVars, viewlineSummaryFor,
} from '../utils/auroraBannerModel.js';
import AuroraCard from './AuroraBannerCard.jsx';
import AuroraStrip from './AuroraBannerStrip.jsx';

// Re-exported so every importer of the banner's presentation helpers keeps its path.
export { SEVERITY, formatDetectedAt, rootVars };

/**
 * Aurora alert banner displayed when NOAA SWPC reports a moderate or strong alert.
 *
 * Behaviour:
 * - Not rendered for free-tier users (403 from the API → status is null)
 * - Not rendered for QUIET or MINOR status, nor for a MODERATE alert under full overcast
 * - Severity rides the aurora ramp, chosen from `status.level` (never the API's `hexColour`)
 * - At 640px and up the 56px strip by default, with a toggle that expands it to a card (STRONG opens
 *   expanded); a reader's toggle is an override keyed on the alert's identity, cleared when the
 *   identity changes or the banner stops rendering; not persisted
 * - The expanded card: a thumbnail slot (Kp on a nine-step meter while no per-location scores
 *   exist for the planning area, tonight's aurora field once they do), the level pill, when-line,
 *   description, best/sites-clear line and a call to action
 * - Below 640px the strip only, with no toggle
 * - Needs the briefing provider for the planning area and the HOME drive (App mounts it above the
 *   banner block); without one the field falls back to every rated site
 * - The expanded card's field carries the southern viewline (live first, forecast else) once it is drawn
 * - A STRONG alert breathes gently while it is live and Bz is southward (< −1 nT)
 * - Dismissible per session; re-appears if the level escalates
 *
 * @param {object} props
 * @param {function} [props.onViewOnMap] - Called, with the Plan's live lens
 *   (`{minRating, limitMinutes}`), when the banner is activated for a live/forecast alert; the parent
 *   opens the Map tab on the aurora night. When omitted the banner has no door and no call to action.
 * @param {function} [props.onOpenSimulated] - Called when a SIMULATED alert's banner is activated (the
 *   admin's Operations tab). When omitted a simulated banner is a statement, not a button.
 */
export default function AuroraBanner({ onViewOnMap = null, onOpenSimulated = null }) {
  const { status } = useAuroraStatus();
  const isMobile = useIsMobile();
  const [dismissedLevel, setDismissedLevel] = useState(null);
  // Whether the thumbnail has the viewline on its canvas, as the thumbnail itself reports it. The
  // request's own gate cannot know: a chunk still loading, a failed chunk, a declined draw or a
  // line the projection cannot place all leave the slot without a line while the data is in hand.
  const [lineDrawn, setLineDrawn] = useState(false);
  // A reader's expand/collapse choice, `{ key, expanded }`: an override of the level's default that
  // holds only while `key` (the alert's identity) matches the current alert.
  const [override, setOverride] = useState(null);
  const focusRefs = useAuroraBannerFocusRefs();
  const { focusPendingRef, toggleRef, dismissRef, hold } = focusRefs;

  // Tonight's per-location ratings, restricted to the reader's planning area (plan §4 D8). The hooks
  // run before the early returns below: nothing is asked for a status that is null, not alert-worthy
  // or simulated (the hook gates itself), and `useWindowFirstBriefing` answers empty outside the
  // briefing provider — then every rated site counts and frames itself, the degrade path.
  // A banner dismissed at this level draws nothing, so it asks for nothing either (null is "no alert"
  // to the hook); an escalation changes the level and asks again.
  const dismissed = Boolean(status) && dismissedLevel === status.level;
  const scores = useAuroraScores(dismissed ? null : status);
  const { heatSpots, reachById, origin, reachLens, ratingLens } = useWindowFirstBriefing();
  const field = useMemo(
    () => (status?.simulated === true ? null : areaField(scores.spots, heatSpots, reachById, origin)),
    [status?.simulated, scores.spots, heatSpots, reachById, origin],
  );

  // The southern viewline is drawn on the field and nowhere else, so it is asked for only when that
  // field is actually on screen: a real alert (not simulated), not dismissed, the wide layout (the
  // strip has no thumbnail), the planning area's rated field present, and the banner not suppressed
  // by the overcast gate below. No request while the slot shows the Kp meter or a test tube. Both
  // sources, the hook's default: the live OVATION contour, else NOAA's forecast line — the Map tab's
  // own precedence. Enabled by the owner, 2026-10-12 (plan §4 D4); there is no flag.
  // A collapsed banner is the strip, which has no thumbnail either, so it asks for no line.
  const rendering = isBannerRendering(status, dismissed);
  const alertKey = alertKeyFor(status, rendering);
  // Cleared in render, so a stale choice is never used for even one frame: any change of identity
  // (an escalation or a de-escalation) or the banner not rendering drops it.
  if (override && override.key !== alertKey) setOverride(null);
  const expanded = isExpanded({ isMobile, rendering, override, alertKey, status });
  const viewlineEnabled = isViewlineEnabled({ status, dismissed, isMobile, field, expanded });
  useAuroraBannerFocusRestore(focusRefs, expanded, rendering);
  const { viewline } = useAuroraViewline(viewlineEnabled);

  // Nothing to draw: not eligible (free-tier, 403) or not yet loaded, not alert-worthy, dismissed at
  // this exact level (re-shown only on escalation), or hidden by the clear-skies gate (see
  // hiddenByOvercast). `rendering` is exactly the conjunction of those four.
  if (!rendering) return null;

  const m = deriveModel(status, field);

  function handleDismiss(e) {
    e.stopPropagation();
    setDismissedLevel(status.level);
  }

  // The banner's door, or null when it has none (overlay convergence C4). A REAL alert hands the Plan's
  // live lens (rating floor, reach tier) to `onViewOnMap`, which opens the Map tab on the aurora night;
  // a SIMULATED alert has no map (no scores, no stored run - `utils/auroraTab.js`), so its door is the
  // admin's Operations tab (`onOpenSimulated`, withheld from everyone else). With no handler the banner
  // is a statement: no press, no tab stop, no call to action - never the dead hash write it once made.
  //
  // A real alert's door also needs the Map tab to HAVE a night row for it (overlay convergence C4
  // review): either the live night the Map tab's own offer tests (`auroraNightLive` - active, real,
  // its night not over) or a rated run to select (`scores.ready`, the stored run for the night in
  // progress or the live field). A stale or inactive status with a forecast on screen has neither, and
  // the press would leave the map on a solar window.
  const nightRowAvailable = auroraNightLive(status) || scores.ready;
  const door = doorKind({ simulated: m.simulated, onOpenSimulated, onViewOnMap, nightRowAvailable });
  let handleActivate = null;
  if (door === 'simulated') {
    handleActivate = () => onOpenSimulated();
  } else if (door === 'map') {
    handleActivate = () => onViewOnMap(mapLens(ratingLens, reachLens));
  }

  // The line is spoken exactly when it is drawn: the thumbnail says a line is on its canvas
  // (`lineDrawn`), the request's own gate still holds (never a test tube, the strip or a dismissed
  // card), the line is active, and there is a sentence to speak. Never the data predicate alone.
  const viewlineSummary = viewlineSummaryFor(lineDrawn, viewlineEnabled, viewline);

  // Safari does not focus a button on a mouse click, so focus follows the toggle only if it had it.
  function handleToggle(e) {
    e.stopPropagation();
    if (document.activeElement === e.currentTarget) focusPendingRef.current = true;
    setOverride({ key: alertKey, expanded: !expanded });
  }

  // The strip has no thumbnail, so only the card is handed the field.
  if (isMobile) return <AuroraStrip m={m} onActivate={handleActivate} onDismiss={handleDismiss} />;
  return expanded
    ? (
      <AuroraCard
        m={m}
        field={field}
        viewline={viewline}
        viewlineSummary={viewlineSummary}
        onViewlineDrawn={setLineDrawn}
        onActivate={handleActivate}
        onDismiss={handleDismiss}
        onToggle={handleToggle}
        toggleRef={toggleRef}
        dismissRef={dismissRef}
        hold={hold}
      />
    )
    : (
      <AuroraStrip
        m={m}
        onActivate={handleActivate}
        onDismiss={handleDismiss}
        onToggle={handleToggle}
        toggleRef={toggleRef}
        dismissRef={dismissRef}
        hold={hold}
      />
    );
}

AuroraBanner.propTypes = {
  onViewOnMap: PropTypes.func,
  onOpenSimulated: PropTypes.func,
};
