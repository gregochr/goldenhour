import { useId, useRef } from 'react';
import PropTypes from 'prop-types';
import { createPortal } from 'react-dom';
import { useMap } from 'react-leaflet';
import { FavouriteUpsell, useFavouriteUpsell } from '../shared/FavouriteToggle.jsx';
import { usePlaceBodyState } from '../../hooks/usePlaceBodyState.js';
import { useMapPoint } from '../../hooks/useMapPoint.js';
import { useSheetExpansion } from '../../hooks/useSheetExpansion.js';
import { useSheetPan } from '../../hooks/useSheetPan.js';
import MapPlaceBody, { placeCardPropTypes } from './MapPlaceBody.jsx';
import MapPlaceActions from './MapPlaceActions.jsx';
import MapPlaceHead from './MapPlaceHead.jsx';

/** "Zoom to it" floors the zoom rather than merely flying to the point (README §7 actions). */
const ZOOM_TO_FLOOR = 12.6;

/**
 * The sheet's body: the first view (the verdict and what qualifies it, and the hot topics), the foot (a past window's
 * rating block, "More about this place" and the go action, so Leave by is last) and, while expanded, everything else.
 * Unmounted while collapsed, never hidden.
 */
function SheetBody({
  parts, actions, expanded, onToggle, restRef, restId,
}) {
  return (
    <div className="wf-callout-body wf-psheet-body" data-testid="map-sheet-body">
      <div className="wf-psheet-first">
        {parts.lead}
        {parts.comfort}
        {parts.topics}
      </div>
      <div className="wf-psheet-foot">
        {parts.rating}
        <button
          type="button"
          className="wf-psheet-more"
          data-testid="map-sheet-more"
          aria-expanded={expanded}
          aria-controls={expanded ? restId : undefined}
          onClick={onToggle}
        >
          {expanded ? 'Less about this place' : 'More about this place'}
        </button>
        <MapPlaceActions {...actions} part="primary" />
      </div>
      {expanded && (
        <div className="wf-psheet-rest" id={restId} ref={restRef} data-testid="map-sheet-rest">
          {parts.skyBlock}
          {parts.sky}
          {parts.tide}
          {parts.strip}
          <MapPlaceActions {...actions} part="secondary" />
        </div>
      )}
    </div>
  );
}

SheetBody.propTypes = {
  parts: PropTypes.shape({
    lead: PropTypes.node,
    skyBlock: PropTypes.node,
    comfort: PropTypes.node,
    sky: PropTypes.node,
    rating: PropTypes.node,
    tide: PropTypes.node,
    topics: PropTypes.node,
    strip: PropTypes.node,
  }).isRequired,
  actions: PropTypes.object.isRequired,
  expanded: PropTypes.bool.isRequired,
  onToggle: PropTypes.func.isRequired,
  restRef: PropTypes.shape({ current: PropTypes.any }).isRequired,
  restId: PropTypes.string.isRequired,
};

/**
 * The Map view's PHONE selection surface (`docs/engineering/one-place-card-plan.md` section 4): a full-width sheet docked
 * above the peek bar ({@code bottom: var(--psh)}), with a first view (capped near 55% of the frame) and a full view (up
 * to the header band), in place of the 266px card anchored to the marker. The docked panel (`MapPlacePanel`) is every
 * other width.
 *
 * <p><b>Not a dialog.</b> A labelled {@code role="group"} with no backdrop and no Back entry; the × and Escape (the
 * pane's own handler) close it, and an open peek section and the sheet never coexist (`handlePeekPress`).
 *
 * <p><b>The marker stays visible.</b> `useSheetPan` measures the first view and pans the map so the selected place is
 * never under it, waiting for a door's fly and looking again after a door's fit.
 *
 * <p>The sheet is portalled to the map's chrome root (`map.getContainer().parentElement`), outside the Leaflet
 * container, so no gesture on it reaches the map. The ring is the shared `useMapPoint` projection.
 *
 * @param {object} props
 * @param {?{id: *, name: string, lat: number, lon: number, regionName: ?string,
 *   bortleClass: ?number, tideType: ?string[]}} props.location the selected location, or null
 * @param {?number} props.rating the location's rating for the ACTIVE event, or null
 * @param {?object} props.event the active EV row (`utils/mapEvents.js`'s shape)
 * @param {?number} [props.driveMinutes] measured drive time, or null when unmeasured
 * @param {?number} [props.distanceMiles] straight-line miles — HOME origin only; the caller passes
 *        null under an away origin (§1.12's `reachMeasured` discipline, `utils/planOrigin.js`)
 * @param {?string} [props.driveTo] the place's drive point name when the drive minutes are measured to one
 *        (reach-scoped-card-plan R1c): the Drive fact then reads "1h 20min to Glenridding" with no miles
 * @param {?{onTheLight: boolean, phrase: ?string, aligned: ?boolean, state: ?string,
 *   level: ?number, direction: ?string, height: ?string, shortfall: ?string,
 *   fitPhrase: ?string}} [props.tideOnLight] this window's tide facts for THIS location, from
 *        `utils/locationSheet.buildTideAlignmentIndex` via `lookupForWindow`. The object carries
 *        BOTH axes — `onTheLight`/`phrase` (bundle rev 2's original on-the-light question, which
 *        survives only as the offset clause inside `fitPhrase`) AND `aligned`/`state`/`level`/
 *        `direction`/`height`/`shortfall`/`fitPhrase` (the preference question). Since T5
 *        (`docs/engineering/tide-window-plan.md`) this component reads the LATTER, through
 *        `TideFitBlock`: the row is now keyed on `tideOnLight != null` (a served tide fact at all)
 *        rather than `onTheLight`, and is omitted entirely when `tideOnLight` is null or carries no
 *        `fitPhrase` — never a "no alignment" line, matching this component's own unmeasured-facts
 *        discipline. Reading `aligned` here answers the question it was built for (CLAUDE.md's
 *        two-tide-axes rule; see `buildTideAlignmentIndex`'s own doc for the full argument) — it
 *        would only be the forbidden conflation if used to answer the ON-THE-LIGHT question instead
 * @param {?object} [props.tideAlignmentIndex] the FULL index `tideOnLight` above is one entry of
 *        (`utils/locationSheet.buildTideAlignmentIndex`'s own result, not `lookupForWindow`'s
 *        single-window read) — needed only to scan FORWARD for this location's next fit
 *        (`utils/mapTideFit.js#nextAlignedRow`), since a single window's own fact cannot answer
 *        "when does it next align". Null renders the miss block's denial line rather than crashing
 * @param {?object} [props.eclipseSight] this window's served `BriefingSlot.EclipseSight` for THIS
 *        location, from `utils/locationSheet.buildEclipseIndex` via `lookupForWindow` (L4, L7,
 *        `docs/engineering/lunar-eclipse-plan.md`) — mounted as `EclipseSpotLine`, a sibling block
 *        right after `TideFitBlock`. Null renders no block at all, the same honest degrade
 *        `tideOnLight` gets
 * @param {?object} [props.scoreIndex] from `utils/locationSheet.buildScoreIndex` — the per-location
 *        per-window rating/summary join, reused rather than re-derived (plan §3 P9)
 * @param {?object} [props.slotIndex] from `utils/locationSheet.buildSlotIndex` — the BRIEFING
 *        slot's per-window facts, read here only for its served `displayVerdict`: the fallback
 *        behind `scoreIndex`'s own verdict for a slot the scores endpoint has no row for (a weather
 *        GO/MARGINAL slot with no Claude result — `UNRATED` on the briefing, absent from the
 *        scores; unrated-verdict-plan.md U2, Codex review of #1140, round 2). Null reads
 *        "Not scored yet" as before
 * @param {boolean} [props.scoresKnown] whether the `scoreIndex` response has actually landed — a
 *        failed or in-flight fetch is not evidence that nothing was rated (the same rule
 *        `LocationFourDaySheet`'s `scoresKnown` states). The strip's SOLAR cells read it — all but
 *        the one on screen; it says nothing about a night, so neither the headline nor a night
 *        cell does
 * @param {boolean} [props.ratingKnown] whether `rating`'s own source has actually answered for the
 *        active window — the SOLAR scores for a sunrise or sunset, that night's own request for an
 *        astro or aurora night (`MapView.jsx`'s `ratingKnown`). A null rating renders "Loading…"
 *        rather than the definitive-sounding "Not scored yet" while this is false, for the same
 *        reason as `scoresKnown`; the strip's cell for the window on screen restates the pair.
 *        Defaults false, the side that never claims more than it knows
 * @param {boolean} [props.ratingRetrying] whether that source's request has FAILED and is being
 *        asked again (`MapView.jsx`'s `ratingRetrying`, true only for an astro or aurora night). A
 *        null rating then renders {@code NIGHT_RETRY_LINE} ("Couldn’t load — trying again") in
 *        place of "Loading…", which between a long outage's retries claimed a load in progress when
 *        nothing was in flight. (It is announced by `MapView`'s status region, not by this card —
 *        see the note where the verdict row ends.) Read only while `ratingKnown` is false: an
 *        answer in hand outranks a failed refresh of it. Defaults false
 * @param {?object} [props.regionGlossIndex] from `utils/mapCallout.buildRegionGlossIndex` — the
 *        reason prose's fallback when this location's own window carries no summary
 * @param {Array<object>} [props.evRows] the full EV list, for the "every window" strip
 * @param {?Map<string, Array<{locationName: string, stars: ?number}>>} [props.astroConditionsByDate]
 *        date → that night's served astro rows (`MapView.jsx`'s own state, the SAME source
 *        `utils/mapEvents.bestOfNight` reads) — the strip's astro cells read this rather than
 *        claiming "unscored" for a figure that already exists one level up
 * @param {?Map<string, Array<{locationName: string, stars: ?number}>>} [props.auroraResultsByDate]
 *        date → that night's served aurora rows, the aurora twin of `astroConditionsByDate`
 * @param {Set<string>} [props.pendingNightRowIds] ids of the night EV rows whose served rows those
 *        two maps have not answered yet — in flight, or failed (`MapView.jsx`'s own set). A night
 *        cell for one reads "…" rather than "—"; see the strip's note
 * @param {?Array<object>} [props.hourlyRows] the selected location's served HOURLY comfort rows
 *        for the active window's DATE (`forecastsByDate.get(date).hourly` — latest run per hour, in
 *        time order). Read ONLY for a pure wildlife hide (`locationTypes.isWildlifeOnly`) on a
 *        SOLAR window, whose verdict slot says "Comfort only" (unless a real rating is served —
 *        a star always wins) and whose body is a short comfort summary of that date's daylight
 *        hours — a hide is never scored for sky colour, and "Not scored yet" for a place that never
 *        will be was not true. On TODAY only the hours from the start of the current hour onward
 *        are summarised ("Comfort for the rest of today"). On an astro or aurora NIGHT window the
 *        hide renders exactly what it did before this feature (its rating, or the unscored line)
 *        plus a one-line pointer to the daylight forecast, and these rows are not read. Ignored for
 *        every other location, whose card is untouched. Null or empty for a hide renders "No
 *        hourly forecast for this day yet."
 * @param {boolean} [props.dayMode] the card for a wildlife hide when the tab has NO map event at all
 *        (a forecast of hides alone — no sunrise or sunset row, so no window to name). `event` is
 *        then null, the verdict row, the every-event strip and the window-scoped blocks are not
 *        drawn, and the card speaks for ONE DAY chosen from the hide's own served rows
 *        (`hourlyComfort.comfortDayOf`: today while it has hours left, else the first later day
 *        with rows). Honoured only for a pure wildlife hide — a sky location with no event gets no
 *        card, as before — and never synthesises an event
 * @param {?Date} [props.now] the instant "today's remaining hours" is measured from; defaults to the
 *        wall clock read at render (the same clock `MapView`'s `ukDateStr()` reads). Injected by
 *        tests; the card re-reads it on any repaint, not on a timer
 * @param {?Function} [props.onSelectEv] `(row) => void` — switches the active window (the P6
 *        selection path, `MapView.jsx`'s `selectEvRow`)
 * @param {?Function} [props.onOpenSheet] `() => void` — the clamped prose's `Four days here ›`
 *        (increment §1). Opens this location's `LocationFourDaySheet` as the only dialog layer
 *        OVER the map, with this callout still mounted behind it, so dismissing the sheet returns
 *        the reader to the selection they opened it from. Called with no arguments: the CALLER
 *        reads the active window off its own state, because it already holds the one the map is on
 *        and a second copy passed from here could disagree with it
 * @param {?Function} [props.onOpenInPlan] `() => void` — the actions row's `Open in Plan`. The same
 *        sheet as `onOpenSheet`, plus the tab move its label promises. The two are deliberately
 *        NOT one control: the prose is a peek that keeps the map, the button names a destination
 * @param {?Function} [props.onClose] `() => void` — the ✕ button and the map-background click rule
 * @param {?string} [props.userRole] the reader's role, `'ADMIN' | 'PRO_USER' | 'LITE_USER'` — read only by
 *        the rating block (outcome-rating-plan.md §2 #5); null mounts none
 * @param {?object} [props.ratings] `hooks/useOutcomeRatings.js`'s return value, or null when the reader
 *        has none to offer (a rewind, the overlay, no hook mounted). The block mounts only on a past
 *        window (`event.past`), for a sky location, once `ratings.covers(event.date)` (that date's ratings have been read), and only when THIS place's
 *        own forecast row for the window has an event time that has passed by the afterglow rule
 *        (`placePassed`): never from `event.past` alone, which is decided on the roster's EARLIEST
 *        time, and never for a place with no row or no time — the server's per-place check would
 *        refuse the rating (§4 #4). There is no timer: the block appears at the next render after
 *        that instant, like the window going past
 * @param {?string} [props.auroraAlertLevel] the SERVED geomagnetic alert level for THIS place on the
 *        aurora night on screen (`QUIET | MINOR | MODERATE | STRONG` — the aurora result row's
 *        `alertLevel`, the same row the since-deleted `MarkerPopupContent` read it from; overlay convergence C2). Drawn
 *        as one "Alert level" line under the verdict on an aurora window only; null or any other
 *        window draws nothing. The callout showed the stars alone before
 * @param {?string} [props.highWaterLead] the daylight High-water row's lead copy ({@code bigSeasCopy().lead}),
 *        printed in the body on that row; the row has no score, so the verdict cell says "Big seas" and
 *        the every-window strip leaves the row out
 * @param {boolean} [props.travelDay] true when the window's date falls in one of the operator's travel
 *        ranges (overlay convergence C2): the overnight batch skips Claude forecasts on those days,
 *        so a solar window says why it has no rating rather than reading as a pipeline gap. Honoured
 *        on a SOLAR window only. The sheet's own away rows say the same in its vocabulary
 * @param {?function(number): void} [props.onSheetHeight] told the first view's measured height (0 when it goes): the
 *        map's door fits and Ask's camera take it as their bottom inset
 * @param {?function(): void} [props.onProgrammaticMove] called just before this sheet pans the map
 * @param {?{current: boolean}} [props.flyInFlightRef] true while a door's fly-to is moving the camera: the pan waits
 * @param {?{current: ?string}} [props.viewTakenRef] the place selected as the Ask camera took the view: not panned to
 */
export default function MapCallout(props) {
  const {
    location, event = null, dayMode = false, userRole = null, ratings = null, slotIndex = null, scoreIndex = null,
    onOpenInPlan = null, onClose = null, driveMinutes = null, distanceMiles = null, driveTo = null,
    onSheetHeight = null, onProgrammaticMove = null, flyInFlightRef = null, viewTakenRef = null,
  } = props;
  const map = useMap();
  const favouriteUpsell = useFavouriteUpsell();
  const state = usePlaceBodyState({
    location, event, userRole, ratings, slotIndex, scoreIndex,
  });
  const { locKey, isHide } = state;
  /**
   * The close button, the tide jump's focus survivor: the jump unmounts itself once its window lands, and without a
   * survivor focus falls to `<body>`. Rendered on every tier, every gate state, every window.
   */
  const closeRef = useRef(null);
  const sheetRef = useRef(null);
  const restId = useId();
  const {
    expanded, toggle, grabberRef, restRef, drag, swallowClick,
  } = useSheetExpansion(locKey);
  const point = useMapPoint(map, location?.lat ?? null, location?.lon ?? null);
  useSheetPan(map, {
    location,
    locKey,
    sheetRef,
    expanded,
    onHeight: onSheetHeight,
    onProgrammaticMove,
    flyInFlightRef,
    viewTakenRef,
  });

  const chromeRoot = map?.getContainer?.()?.parentElement ?? null;
  // A wildlife hide with no event at all is the ONE card that may exist without one (`dayMode`).
  const isDay = !event && dayMode && isHide;
  if (!location || (!event && !isDay) || !chromeRoot) return null;

  const bodyProps = {
    ...props, variant: 'card', state, isDay, closeRef,
  };
  const actions = {
    className: 'wf-callout-actions',
    location,
    event,
    scoreIndex,
    driveMinutes,
    distanceMiles,
    driveTo,
    onZoom: () => map?.flyTo?.([location.lat, location.lon], Math.max(map.getZoom?.() ?? 0, ZOOM_TO_FLOOR)),
    onOpenInPlan: () => onOpenInPlan?.(),
  };

  return createPortal(
    <>
      <span
        className="wf-selmk"
        aria-hidden="true"
        data-testid="map-selection-ring"
        style={point ? { left: `${point.x}px`, top: `${point.y}px` } : { display: 'none' }}
      />
      <div
        ref={sheetRef}
        className="wf-psheet"
        role="group"
        aria-label={`${location.name}, selected`}
        data-testid="map-callout"
        data-variant="card"
        data-view={expanded ? 'full' : 'first'}
      >
        <button
          ref={grabberRef}
          type="button"
          className="wf-psheet-grab"
          data-testid="map-sheet-grabber"
          aria-expanded={expanded}
          aria-label={`Full details for ${location.name}`}
          {...drag}
          onClick={(e) => { if (!swallowClick(e)) toggle(); }}
        >
          <span aria-hidden="true" />
        </button>
        <MapPlaceHead
          location={location}
          variant="card"
          upsell={favouriteUpsell}
          closeRef={closeRef}
          onClose={() => onClose?.()}
          dragHandlers={drag}
        />
        <FavouriteUpsell upsell={favouriteUpsell} />
        <MapPlaceBody
          {...bodyProps}
          arrange={(parts) => (
            <SheetBody
              parts={parts}
              actions={actions}
              expanded={expanded}
              onToggle={toggle}
              restRef={restRef}
              restId={restId}
            />
          )}
        />
      </div>
    </>,
    chromeRoot,
  );
}

MapCallout.propTypes = {
  ...placeCardPropTypes,
  onSheetHeight: PropTypes.func,
  onProgrammaticMove: PropTypes.func,
  flyInFlightRef: PropTypes.shape({ current: PropTypes.bool }),
  viewTakenRef: PropTypes.shape({ current: PropTypes.string }),
};
