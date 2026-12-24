import React from 'react';
import 'leaflet/dist/leaflet.css';
import { mapViewPropTypes } from './MapView.propTypes.js';
import { withMapDefaults } from '../utils/mapShape/withMapDefaults.js';
import { useMapBase } from '../hooks/mapShapeB/useMapBase.jsx';
import { useMapFrame } from '../hooks/mapShapeB/useMapFrame.jsx';
import { useMapData } from '../hooks/mapShapeB/useMapData.jsx';
import { useMapPanels } from '../hooks/mapShapeB/useMapPanels.jsx';
import { useMapOverlays } from '../hooks/mapShapeB/useMapOverlays.jsx';
import MapPane from './map/shape/MapPane.jsx';

/**
 * Map view showing all locations as a score field with label chips for a given date.
 * Selecting a location draws an orange (sunrise) or purple (sunset) azimuth line off the edge of the map.
 *
 * <p>The selection callout's five new props (map-tab-v2-plan.md §3 P9):
 *
 * - `scoreIndex`/`scoresKnown` — from `utils/locationSheet.buildScoreIndex` over the SAME
 *   `scoreRows` the screen reads (`WindowFirstBriefingContext`), so the card's reason prose and
 *   its "every window" strip can never disagree with it about what this location was rated.
 * - `slotIndex` — from `utils/locationSheet.buildSlotIndex` over the briefing's `days`; the callout
 *   reads only a slot's served `displayVerdict` from it, as the fallback behind `scoreIndex`'s for a
 *   slot the scores endpoint has no row for (unrated-verdict-plan.md U2, Codex #1140 round 2).
 * - `regionGlossIndex` — from `utils/mapCallout.buildRegionGlossIndex`, the reason prose's fallback
 *   when this location's own window carries no served summary.
 * - `reachById` — the per-user HOME reach map (`{driveMinutes, distanceMiles}`). Originally read
 *   ONLY for the callout's straight-line miles fact; since D1 (plan-to-map-doors-plan.md) it is
 *   ALSO the tab's home-path source for `driveMinutesFor`, the Regions jump list and
 *   `mapReachMeasured` — see `driveMinutesFor`'s own doc block for the full unification. Deliberately
 *   separate from `heat.driveOverrideById` (the AWAY origin's drive minutes, already plumbed): an
 *   away origin's map has no `distanceMiles` at all (`utils/planOrigin.js`'s own rule — those miles
 *   are measured from home, and printing them under an away drive would put two journeys on one
 *   line), so this prop is never consulted for MINUTES once `driveOverride` is set (it stays the
 *   miles source regardless, since `driveOverride` never carries miles either).
 * - `tideAlignmentIndex` — from `utils/locationSheet.buildTideAlignmentIndex` over the SAME
 *   `briefing.days` `regionGlossIndex`/`regionBestIndex` already read (bundle rev 2's tide-chip
 *   tweak): whether THIS window's water lands on the light for a location, read through
 *   {@link lookupForWindow} exactly like `scoreIndex` — never {@code tideAligned}, a different
 *   question (see that function's own doc).
 * - `eclipseIndex` — from `utils/locationSheet.buildEclipseIndex` (L4), over the SAME
 *   `briefing.days` (L7, `docs/engineering/lunar-eclipse-plan.md` §3 L7): the callout's per-location
 *   eclipse line, read through {@link lookupForWindow} exactly like `tideAlignmentIndex` above.
 *
 * `origin` (doors D1, plan-to-map-doors-plan.md §3) — `{id, name, baseName}` from
 * `WindowFirstBriefingContext`, or null at home; the pane passes the context's live value. Gates
 * home geography - see
 * `homeGeo` below.
 *
 * <h2>Ask PhotoCast's six props (`docs/engineering/ask-photocast-plan.md` §2.7, F3)</h2>
 * With none passed this component draws exactly what it drew before they existed.
 * <ul>
 *   <li>{@code askPicks} — the answer's picks as {@code {rank, locationId, name, date, eventType,
 *       shortWindow, rating, verdict, label}}, each already joined to the briefing (the card's own
 *       facts: the rating and verdict are the PICK'S window's, not the active one's). They become the
 *       numbered chips and pins, and dim everything else, while any is on the map.</li>
 *   <li>{@code askSelectedRank}, {@code onSelectAskPick} — the chosen card's rank, and the chip's way
 *       of choosing one.</li>
 *   <li>{@code askWindow} — {@code {date, eventType, nonce, callout, locationId}}: the window a chosen pick
 *       names, and — when {@code callout} is true (a pick chip on the phone) — the place whose callout
 *       to open once it is followed. Its own
 *       channel and its own effect, NOT {@code planHandoff}: that effect applies the Plan lens (rating
 *       floor, reach tier, scope) and mounts the breadcrumb for every source that is not
 *       {@code 'map'}, and is one slot a second writer would clobber. This one sets the window and
 *       nothing else (no lens, no scope, no camera, no breadcrumb).</li>
 *   <li>{@code askAnswerId} — the answer on screen, so the camera fits ONCE per answer.</li>
 *   <li>{@code onAskContext} — called with the facts a question asked from here carries (the region in
 *       scope, the window on the pill), whenever they change.</li>
 * </ul>
 *
 * <h2>…and the phone's three (F4, plan §2.7's phone paragraph and state table)</h2>
 * <ul>
 *   <li>{@code askOffered} — the peek sheet draws the Ask button (Ask is on, locked (a live door to the upsell), or
 *       unreachable and shown disabled; never while rewound). False draws the sheet exactly as it was before Ask.</li>
 *   <li>{@code askPhase} — {@code AskContext.phase}. Whether an answer is SETTLED decides whether the
 *       buttons or the minimised line are drawn (the resting height is 74 either way), and a map touch
 *       leaves an answer that is still being fetched alone.</li>
 *   <li>{@code panelShown} — the shell is showing this pane's tab. Going false closes the Ask section
 *       (the table's "tab switch away and back": closed with nothing settled, minimised with an answer),
 *       which `closeShellLayers` cannot do: the pane is mounted but hidden between visits and `openMapMenu` is
 *       this component's own state.</li>
 * </ul>
 *
 * <h2>…and the older-day fetch's five (outcome-rating-plan.md §2 #2, O3b; §4 #15 as amended)</h2>
 * <ul>
 *   <li>{@code canLoadOlder} / {@code olderDayDate} — the pane's verdict on whether one more stored
 *       past day can be fetched, and which (the day before the oldest it holds, never older than T-4,
 *       never under a rewind). This component only names the day ({@code Thu 13}) to the window
 *       control and the peek sheet.</li>
 *   <li>{@code emptyOlderDayDate} — the most recently loaded older day when it came back with no rows
 *       (the pane's {@code emptyOlderDay}); named to the menus as {@code Fri 16}, which say there is no
 *       stored forecast for it (added 2026-10-17).</li>
 *   <li>{@code olderDayLoading} — the date being fetched, or null. Puts the control in its loading
 *       state and, on its way back to null, lands the selection on the new day (below).</li>
 *   <li>{@code onLoadOlderDay} — {@code (date) => void}; the fetch itself lives in {@code useForecasts}.</li>
 * </ul>
 *
 * <h2>…and the counts and the badge (outcome-rating-plan.md §2 #6, O4b)</h2>
 * <ul>
 *   <li>{@code ratedCounts} — row id to the reader's rated-location count, built in the pane
 *       ({@code utils/outcomeRatingJoin.ratedCountByWindow}); forwarded untouched to the window
 *       control and the phone peek sheet. An id it lacks is unknown and prints nothing.</li>
 *   <li>{@code outcomeRatings} also feeds {@code spot.myRating} in {@code labelSpots}: the reader's
 *       own record for a place, set ONLY while the window on screen is past, which {@code MapLabels}
 *       draws as the corner badge. Per-user joins, not derivations.</li>
 * </ul>
 *
 * @param {object} props
 * @param {Array<{name: string, lat: number, lon: number, forecastsByDate: Map}>} props.locations
 * @param {string|null} props.date - The target date (YYYY-MM-DD) to display ratings for.
 */
function MapView(rawProps) {
  const props = withMapDefaults(rawProps);
  const {
    locations, date,
  } = props;

  const baseOut = useMapBase({ props });
  

  const frameOut = useMapFrame({ baseOut, props });
  

  const dataOut = useMapData({ baseOut, frameOut, props });
  

  const panelsOut = useMapPanels({ baseOut, dataOut, frameOut, props });
  

  const overlaysOut = useMapOverlays({ baseOut, dataOut, frameOut, panelsOut, props });
  

  if (!date || locations.length === 0) {
    return (
      <p className="text-ink-3 text-sm text-center py-8">
        No forecast data available.
      </p>
    );
  }

  return (
    <MapPane
      baseOut={baseOut}
      dataOut={dataOut}
      frameOut={frameOut}
      overlaysOut={overlaysOut}
      panelsOut={panelsOut}
      props={props}
    />
  );
}

MapView.propTypes = mapViewPropTypes;

export default React.memo(MapView);
