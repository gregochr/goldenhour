import {
  useCallback, useEffect, useLayoutEffect, useRef, useState,
} from 'react';
import { createPortal } from 'react-dom';
import { useMap } from 'react-leaflet';
import { anchorCallout, CALLOUT_MARGIN, calloutBand } from '../../utils/mapCalloutPhone.js';
import { subjectWordsOf } from '../../utils/locationTypes.js';
import FavouriteToggle, { FavouriteUpsell, useFavouriteUpsell } from '../shared/FavouriteToggle.jsx';
import { PEEK_HEIGHT } from '../../utils/askPeek.js';
import { usePlaceBodyState } from '../../hooks/usePlaceBodyState.js';
import MapPlaceBody, { placeCardPropTypes } from './MapPlaceBody.jsx';
import CloseButton from '../shared/CloseButton.jsx';

/** The phone card's width (README section 7: "266px mobile"). The strip, when opened, is a 3-column grid, and 266px is
 * the point the bundle measured it staying legible at. The strip itself defaults collapsed on every viewport. The
 * docked panel (`MapPlacePanel`) has its own width; this card exists on the phone only. */
const CALLOUT_WIDTH_MOBILE = 266;

/** "Zoom to it" floors the zoom rather than merely flying to the point (README §7 actions). */
const ZOOM_TO_FLOOR = 12.6;

/** `map.panInside`'s own padding on open (the phone card only) — README §7: "enough to bring both the point and the
 * callout into view without recentring the whole map." */
const PAN_PADDING = [70, 150];

/**
 * The counts footer, named on its own because it is the one bar that opts OUT of
 * {@link calloutBand}'s ≥50%-frame-width test.
 *
 * <p>Measured on the running app at 375×633: it is 184px, <b>48.9%</b> of the frame — just under
 * the threshold — so the band ran straight through it and the callout painted over it on the phone,
 * collapsed and expanded alike. `calloutBand`'s own doc carries why the fix is an opt-out rather
 * than a lower threshold.
 */
const COUNTS_FOOTER_SELECTOR = '[data-testid="wf-map-counts-footer"]';

/**
 * The chrome bars {@link calloutBand} treats as a floor/ceiling — the app's own equivalents of the
 * bundle's {@code #gwin,#gnav,#lchip,#mapwrap .zoomg,#mapwrap .foot}: the window control (top-left),
 * the Heat/Pins+Filters cluster (top-right) and the counts footer (bottom-centre). The Legend chip
 * (P10) and Leaflet's own zoom+home corner join this list as they ship — the zoom+home corner
 * already does, via {@link LEAFLET_CORNER_SELECTOR} below, queried separately because it lives
 * INSIDE the Leaflet container rather than beside it (mirroring `MapLabels.jsx`'s identical split).
 *
 * <p>⚠️ The tide strip (`[data-testid="wf-tide-strip"]`, tide-window-plan.md T6/T7) joined this
 * list at T7 — needed because the phone query visually hides the counts footer outright while the
 * strip is on (`wf-tide-strip-on`), rather than merely lifting it, so `getBoundingClientRect` on
 * the hidden footer returned a zero-size rect {@link calloutBand} already skipped, and with
 * nothing else naming the strip's own floor the card was free to grow down over it. ⚠️ Since §6
 * Q8 (decided 2026-09-18) that hide is an `sr-only`-style clip rather than `display: none` — kept
 * in the accessibility tree on purpose, so its rect is a real, non-zero `1×1` rather than `0×0`.
 * `calloutBand`'s own zero-size skip reads `> 1` rather than `> 0` for exactly this reason: see
 * its doc for why a `1×1` box must count as "nothing" here too. No
 * {@code always} opt-out needed the way the footer got one: on the phone the strip spans
 * `left: 8px; right: 8px` (T7), comfortably over the 50%-of-frame-width test on any phone width
 * this app supports; on desktop/tablet, where it lives nested in `.wf-map-chrome-bl` at a fixed
 * `474px`, it will very rarely clear that same test against a wider frame — which is fine, since
 * nothing asked this band to treat the desktop strip as a floor and `.wf-map-chrome-bl` itself
 * still is not in this list either (an existing, separate omission this phase does not touch).
 */
const TOPIC_STRIP_SELECTOR = '[data-testid="wf-topic-strip"]';

const BAND_BAR_SELECTOR = [
  '[data-testid="wf-map-chrome-tl"]',
  '[data-testid="wf-map-chrome-tr"]',
  COUNTS_FOOTER_SELECTOR,
  '[data-testid="wf-tide-strip"]',
  TOPIC_STRIP_SELECTOR,
].join(', ');

/** Leaflet's own bottom-right corner (zoom control + `CentreOnHomeControl`) — see `MapLabels.jsx`'s
 * identical constant/note for why this is queried separately from {@link BAND_BAR_SELECTOR}. */
const LEAFLET_CORNER_SELECTOR = '.leaflet-bottom.leaflet-right';

/**
 * The peek sheet's own resting height, in px — the fallback for {@code --psh} when
 * the CSS custom property cannot be read (a test harness with no real stylesheet, mainly). Matches
 * `index.css`'s own `--psh: 74px` default exactly (map-mobile-sheet-plan.md §5 D-7, §3 M2 task 8);
 * kept as a named constant rather than a bare literal so the one place this number is duplicated
 * says so. `MapView` writes the same figure inline (one resting height since C2), so on a real phone
 * this fallback is only what a stylesheet-less read gets.
 */
const PEEK_SHEET_COLLAPSED_HEIGHT = PEEK_HEIGHT.resting;

/** The card's "region · subject" line; it is ellipsised on a narrow card, so the full text is also its title. */
function calloutSubOf(location) {
  return [location.regionName, ...subjectWordsOf(location.locationType)].filter(Boolean).join(' · ');
}

/**
 * The Map tab's PHONE selection card (the docked panel is `MapPlacePanel`; map-place-panel-plan.md). The original callout (map-tab-v2-plan.md §3 P9,
 * `docs/design/map-tab-v2/README.md` §7 "Selection — on the map, not in a popup") — a ring on the
 * selected point and an anchored card, replacing the Leaflet popup and the mobile `BottomSheet` on
 * this tab.
 *
 * <h2>Anchoring is recomputed every paint, exactly like `MapLabels`</h2>
 *
 * <p>The same rAF-guarded throttle/settle pair as `MapLabels.jsx` and `MapHeatLayer.jsx`: `move zoom
 * viewreset resize` coalesce into one `requestAnimationFrame`, `moveend zoomend` settle immediately.
 * The card's own SIZE is re-measured (`cardRef`) whenever a fresh `frame` lands OR the "every
 * window" strip opens/closes — a size the browser has to lay out before {@link anchorCallout} can
 * place it, the same two-pass reasoning `MapLabels`/the since-deleted `WindowRowFieldMap` already use.
 *
 * <h2>Portalled to the chrome wrapper, not a Leaflet pane</h2>
 *
 * <p>Unlike `MapLabels`' main layer, the ring and the card are NOT glued into a Leaflet pane —
 * `map.getContainer().parentElement` (the same `position: relative` wrapper `MapLabels`' hover
 * tooltip already portals into) is a stable anchor whose own top-left corner IS
 * `map.latLngToContainerPoint`'s origin, since the Leaflet container fills that wrapper at
 * `100%/100%`. That sidesteps gluing the layer to the container origin on every render
 * (`L.DomUtil.setPosition`) for a component that only ever needs ONE point, not dozens. ⚠️ This
 * deliberately does NOT reproduce the bundle's `heat 410 / selection ring 415 / labels 420` ladder —
 * this app's REAL label pane sits at 650 (a Leaflet pane, `MapLabels.jsx`'s own documented
 * correction), and the ring/callout sit OUTSIDE that pane entirely, above the chrome (1100) rather
 * than below the labels. A ring is a thin outline plus a soft box-shadow halo, not an opaque tile —
 * sitting above a chip it selects reads as a highlight, not an occlusion.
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
 * @param {?number} [props.tideStripHeight] the tide strip's own real, measured height in px, or
 *        `null` when it is not on screen — `MapView.jsx`'s state, written from `MapTideStrip`'s own
 *        `onHeightChange` (the same `ResizeObserver` callback that already publishes `--tsh`). Read
 *        for NOTHING but a repaint trigger below: `paint()` re-measures the strip's real rect fresh
 *        off the DOM every time it runs (`BAND_BAR_SELECTOR` already includes it, T7), so this value
 *        is never used as a number here — only its IDENTITY changing is what matters, the same shape
 *        every other repaint-trigger prop in this list already takes (Codex P1 on the T7 PR: the
 *        strip toggling open/collapsed changed its real rect with nothing in this component's
 *        listeners to notice, so the callout's card kept the stale band until an unrelated pan/zoom)
 * @param {?number} [props.topicStripHeight] the four-day hot-topics strip's own measured height in px
 *        (hot-topics-by-day-plan §3 M2), or `null` when it is not on screen. The same shape and the
 *        same use as `tideStripHeight`: only its IDENTITY changing matters, as a repaint trigger,
 *        because `BAND_BAR_SELECTOR` includes the strip and `paint()` re-measures it off the DOM.
 * @param {?number} [props.bandKey] the phone peek sheet's RESTING height in px (74 in every state since C2 — the
 *        `--psh` `MapView` publishes on the pane), or null
 *        off the phone. Like {@code tideStripHeight} it is read for NOTHING but its identity changing: a
 *        repaint trigger. `paint()` reads `--psh` off the pane fresh every time it runs, but nothing in
 *        this component's listeners notices the sheet changing height under a card that is already
 *        placed (the stale-band defect the note below records for the tide strip) — and since Ask a card
 *        may stand over the minimised line, and the height under a placed card changed when an answer
 *        landed or was cleared (it no longer does since C2: 74 throughout, so this is now a safety net). The value is the sheet's REST height, never
 *        an open one: a card and an OPEN sheet still never coexist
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
 */

export default function MapCallout(props) {
  const {
    location, event = null, rating = null, ratingKnown = false, ratingRetrying = false, dayMode = false,
    userRole = null, ratings = null, slotIndex = null, scoreIndex = null, travelDay = false,
    auroraAlertLevel = null, hourlyRows = null, tideAlignmentIndex = null, tideStripHeight = null,
    topicStripHeight = null, bandKey = null, chromeKey = null, onOpenInPlan = null, onClose = null,
  } = props;
  const map = useMap();
  const favouriteUpsell = useFavouriteUpsell();
  // The state the card's repaint depends on lives in a hook shared with the docked panel (section 6 #2).
  const state = usePlaceBodyState({
    location, event, userRole, ratings, slotIndex, scoreIndex,
  });
  const {
    stripOpen, changing, adminOpen, ratingLayout, adminLayout, warningLayout, locKey, isHide,
  } = state;

  /** The candidate anchor point + band for the CURRENT paint — no DOM measurement yet. */
  const [frame, setFrame] = useState(null);
  /** `{frame, box}` once the measure-then-place pass has run for THIS frame. */
  const [placement, setPlacement] = useState(null);
  const cardRef = useRef(null);
  const paintRef = useRef(null);
  const rafRef = useRef(0);
  /**
   * The tide-fit block's "next fit" jump's own focus rescue (T5, adversarial review). The jump
   * resolves to a window where THIS location is served aligned (`nextAlignedRow`'s own contract) —
   * a match — so activating it makes `TideFitBlock` stop rendering the jump/denial line on the very
   * next commit (a match never shows it): the button the reader just pressed unmounts from under
   * them. `MapCallout` itself is never remounted by a window change (no `key` here), so without a
   * rescue React drops focus to `<body>` — the exact bug class `MapView.jsx`'s own orphaned-focus
   * note describes for the drilldown ✕ and the four-day-sheet handoff, "these cannot [survive], and
   * need a survivor instead." The close button is this card's own survivor: rendered on every tier,
   * every gate state, every window.
   */
  const closeRef = useRef(null);



  const paint = useCallback(() => {
    if (!location || typeof map?.getSize !== 'function') return;
    const container = map.getContainer?.();
    // Same guard `MapHeatLayer`/`MapLabels` use: a hidden shell panel still reports a cached
    // Leaflet size, so this is the only reliable "am I actually on screen" check.
    if (container && !container.offsetWidth) return;
    const size = map.getSize();
    if (!(size.x > 20) || !(size.y > 20)) return;
    const point = map.latLngToContainerPoint([location.lat, location.lon]);
    const containerRect = container.getBoundingClientRect();
    const parent = container.parentElement;
    const barEls = [
      ...(parent ? parent.querySelectorAll(BAND_BAR_SELECTOR) : []),
      ...container.querySelectorAll(LEAFLET_CORNER_SELECTOR),
    ];
    const bars = barEls.map((el) => {
      const r = el.getBoundingClientRect();
      return {
        top: r.top - containerRect.top,
        bottom: r.bottom - containerRect.top,
        left: r.left - containerRect.left,
        right: r.right - containerRect.left,
        width: r.width,
        height: r.height,
        // The one opt-out — see `COUNTS_FOOTER_SELECTOR`. `matches` rather than a index/order test,
        // because `barEls` is built from two separate queries whose own order is not a contract.
        always: typeof el.matches === 'function' && el.matches(COUNTS_FOOTER_SELECTOR),
        // The four-day strip is narrow on a wide frame: it floors the band only under the card's span.
        overlapOnly: typeof el.matches === 'function' && el.matches(TOPIC_STRIP_SELECTOR),
      };
    });
    // ⚠️ **The peek sheet is a FIXED obstacle on the phone, never a measured one**
    // (map-mobile-sheet-plan.md §5 D-7, §3 M2 task 8): the callout and an OPEN (356/470px) sheet
    // never coexist on this tab in either order, so the band only ever has to clear the sheet's
    // RESTING height — reading `--psh` off the pane rather than measuring `.wf-map-peek`'s own
    // DOM rect keeps this floor from ever momentarily reading the OPEN figure mid-transition, the
    // one thing "never a measured height" is there to rule out. ⚠️ Since Ask (F4) the resting height
    // was state-driven (74 / 126 / 112; one figure, 74, since C2) and D-7 is broken in exactly ONE
    // state, on purpose: a card may stand over the MINIMISED line — the same 74px, `--psh`
    // live, repainted on `bandKey` — so it still never meets a sheet that moves under it. A synthetic bar, not a DOM
    // element — `always: true` (full-width by construction) and spanning the frame's own bottom
    // edge, exactly the shape `calloutBand`'s floor branch already expects.
    const pane = container.closest('.wf-map-tab');
    const psh = pane
      ? parseFloat(getComputedStyle(pane).getPropertyValue('--psh')) || PEEK_SHEET_COLLAPSED_HEIGHT
      : PEEK_SHEET_COLLAPSED_HEIGHT;
    bars.push({
      top: size.y - psh, bottom: size.y, width: size.x, height: psh, always: true,
    });
    // The card's horizontal span, which `anchorCallout` will clamp to the same margin: it does not depend
    // on the band, so it can be known first and lets a narrow bar floor the band only where it is met.
    const spanWidth = CALLOUT_WIDTH_MOBILE;
    const spanLeft = Math.min(
      Math.max(point.x - spanWidth / 2, CALLOUT_MARGIN),
      Math.max(CALLOUT_MARGIN, size.x - spanWidth - CALLOUT_MARGIN),
    );
    const band = calloutBand({
      frameWidth: size.x, frameHeight: size.y, bars, cardSpan: { left: spanLeft, right: spanLeft + spanWidth },
    });
    setFrame({
      point, frameWidth: size.x, frameHeight: size.y, band,
    });
  }, [map, location]);

  useEffect(() => { paintRef.current = paint; }, [paint]);
  const repaintNow = useCallback(() => {
    if (rafRef.current) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = 0;
    }
    paintRef.current?.();
  }, []);
  const repaint = useCallback(() => {
    if (rafRef.current) return;
    rafRef.current = requestAnimationFrame(() => {
      rafRef.current = 0;
      paintRef.current?.();
    });
  }, []);

  useEffect(() => {
    if (typeof map?.on !== 'function') return undefined;
    map.on('move zoom viewreset resize', repaint);
    map.on('moveend zoomend', repaintNow);
    return () => {
      map.off('move zoom viewreset resize', repaint);
      map.off('moveend zoomend', repaintNow);
    };
  }, [map, repaint, repaintNow]);

  useEffect(() => () => {
    if (rafRef.current) cancelAnimationFrame(rafRef.current);
  }, []);



  // Repaint on anything that is not a map event but can change the anchor point or the card's own
  // size: a new selection, a different active window (content/height changes), or the strip's own
  // disclosure toggling. `paint`'s identity already moves with `location`; `stripOpen` and
  // `event?.id` are listed explicitly since the card they measure is the ONLY thing that changes.
  //
  // ⚠️ `event?.id` was MISSING here until a review on the tide-chip PR caught it as a P1: this
  // comment already named "a different active window (content/height changes)" as a repaint
  // trigger, but nothing in the dependency list actually was one, so switching the active window
  // with the card open kept the anchor box sized for whichever window was active when the card
  // last measured — worst on the phone, where the card can end up with its bottom under the map's
  // own bottom controls until an unrelated pan/zoom forces a re-measure. The tide row
  // (`tideOnLight?.onTheLight`/`.phrase`) is the newest content that mounts/unmounts per window,
  // but it was not the only one already living here: `reason` (served summary, per-window,
  // falling back to a region gloss or to nothing) and `topics` (`event.badges`, a different set
  // per window) can ALSO appear or disappear switching windows, and `calloutFacts`'s "Leave by"
  // fact depends on `eventInstantOf(scoreEntry, …)`, which is null for every night window and for
  // an unscored solar one — so the facts row is not reliably the same height across windows
  // either. Keying on the event's own identity, rather than a narrower boolean naming just the
  // tide row, catches all four at once and needs no second dependency the next time a
  // window-scoped block is added to this card.
  //
  // ⚠️ And the headline's own inputs — `rating`, `ratingKnown`, `ratingRetrying` — because the
  // verdict row can change in place with no new window at all: a night's answer landing, or its
  // request failing, rewrites it while the card stays open. The row wraps (`.wf-callout-verdict` is
  // `flex-wrap: wrap`), and "Couldn’t load — trying again" (≈207px) can never share a line with the
  // kind chip in a 240px row, so it always adds one, ≈24px — more than `CALLOUT_GAP` — leaving a
  // card placed above the point grown down over it, or one clamped to the band's floor grown into
  // the chrome below, until an unrelated pan/zoom re-measured. "Loading…" → "Not scored yet" could
  // already do the same (review, B1/C5).
  //
  // ⚠️ And `tideAlignmentIndex` (T5), for the identical reason one level down: the fit BLOCK's
  // jump-vs-denial line depends on it (via `nextFitRow`, below), and the index is memoised on the
  // SAME `briefing.days` — so a briefing landing after a cold-load marker tap can flip a denial
  // into a jump (or add the whole block where there was none) while `event?.id` stays put. Without
  // this the card would carry the old height until an unrelated pan/zoom forced a re-measure — the
  // evaluation-gate P1 in a different field.
  //
  // ⚠️ And `tideStripHeight` (T7 follow-up, Codex P1 on the T7 PR) — a DIFFERENT class of gap
  // from every entry above: those all name something that changes THIS CARD's own content or
  // height; the tide strip is a SEPARATE, sibling element that `BAND_BAR_SELECTOR` reads as one
  // of `paint()`'s floor/ceiling bars (T7). Nothing above notices the strip toggling open ⇄
  // collapsed — `paint`'s identity is keyed on `[map, location]`, neither of which moves — so a
  // reader who selects a location while the strip is collapsed and then opens it kept the
  // COLLAPSED band boundary while the strip's real rect grew ~100px upward underneath the card,
  // until an unrelated pan/zoom forced a re-measure. `tideStripHeight` carries no number this
  // component ever reads — `paint()` re-measures the strip's own live rect off the DOM the same
  // way it does every other bar — it exists purely so its IDENTITY changing (open→collapsed,
  // collapsed→open, or the strip appearing/disappearing entirely) is a repaint trigger, the same
  // shape every dependency above already takes.
  //
  // ⚠️ And `event?.past` (outcome-rating-plan.md §2 #2) — a window goes past with its row id
  // unchanged (`solar:DATE:TYPE` is a filler's id until the clock elapses it, a past row's after),
  // and a past window hides the Drive / Leave by facts, so the card changes height with no other
  // dependency here moving.
  //
  // ⚠️ And the rating block's layout (outcome-rating-plan.md §2 #5, §3 O4a): `ratingLayout` (it mounts
  // on a past window once the reader's ratings and this place's own time allow, and switches between
  // the 44px grid, the 40px "You rated" row and a grid with a failed-save line), plus the two states
  // this component owns for it, `changing` and `adminOpen` — a child's own state cannot be named here,
  // which is why they live in this component.
  //
  // ⚠️ And `adminLayout` (O5a): the Admin's "All ratings" box is a 36px header that grows into a list
  // when opened, and the rows arrive from a fetch that lands after the open — so the box's open flag,
  // its loading and failed states and its row count all change the card's height with nothing else
  // here moving. They are folded into one string because the rows and `loading` live in a hook this
  // component calls, not in the block, where the card could not see them.
  //
  // ⚠️ And `travelDay` / `auroraAlertLevel` (overlay convergence C2): each adds or removes a whole
  // line under the verdict row, and both arrive from fetches that can land with the card already
  // open — `fetchTravelDayRanges` resolves after the map mounts, the live aurora scoring after the
  // alert's night is on screen — with `event?.id` and everything else here unmoved. Without them the
  // card kept its old height until an unrelated pan/zoom re-measured, and on a phone the grown card
  // could overlap the peek sheet.
  //
  // ⚠️ And `hourlyRows` — a wildlife hide's comfort summary is 2–5 lines of text whose number and
  // height depend on which readings are served for the window's date, and the forecast refresh that
  // lands them can arrive with the card already open. Stable between ordinary renders (the caller
  // reads the per-date array straight off `forecastsByDate`, and passes null rather than a fresh
  // `[]`), but NOT across polls: `useForecasts` rebuilds `forecastsByDate` on every refresh, so a
  // poll hands a new array with the same contents and this fires once — one extra measure, no loop.
  useEffect(() => { repaintNow(); }, [
    paint, stripOpen, event?.id, event?.past, rating, ratingKnown, ratingRetrying,
    tideAlignmentIndex, tideStripHeight, topicStripHeight, bandKey, chromeKey, hourlyRows, ratingLayout, changing, adminOpen,
    adminLayout, travelDay, auroraAlertLevel, warningLayout, repaintNow,
  ]);



  // "On open": bring the point into view — ONCE per new selection, never on every paint (README §7
  // reserves `panInside` for the open action; the anchoring above is what tracks it afterwards).
  // Keyed on the location's own identity, mirroring `heatSpotKey`'s id-first/name-fallback rule.
  const pannedForRef = useRef(null);
  useEffect(() => {
    if (!location) {
      pannedForRef.current = null;
      return;
    }
    if (pannedForRef.current === locKey || typeof map?.panInside !== 'function') return;
    pannedForRef.current = locKey;
    map.panInside([location.lat, location.lon], { padding: PAN_PADDING });
  }, [location, locKey, map]);



  // Measure-then-place (see the class doc's two-pass note) — keyed on the `frame` OBJECT's identity,
  // `MapLabels`'/the since-deleted `WindowRowFieldMap`'s own guard: a repaint that produced an identical-looking frame
  // still gets a fresh object, so this always re-measures after a real paint.
  useLayoutEffect(() => {
    if (!frame || placement?.frame === frame) return;
    const node = cardRef.current;
    const w = node?.offsetWidth ?? 0;
    const h = node?.offsetHeight ?? 0;
    if (!(w > 0) || !(h > 0)) return;
    const box = anchorCallout({
      point: frame.point, cardWidth: w, cardHeight: h, frameWidth: frame.frameWidth, band: frame.band,
    });
    // A MEASUREMENT write, the same escape hatch `MapLabels`/the since-deleted `WindowRowFieldMap` document at their
    // identical call: the card's box depends on its own rendered text, which cannot be known before
    // the browser lays it out. A `useLayoutEffect` write rather than `useEffect`, which is what
    // keeps this off `react-hooks/set-state-in-effect`'s rule entirely.
    setPlacement({ frame, box });
    // `placement` is read only as this effect's own guard; listing it would re-run it on the write
    // it just made. `frame` is the identity that decides whether there is new work.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [frame]);

  const chromeRoot = map?.getContainer?.()?.parentElement ?? null;

  // A wildlife hide with no event at all is the ONE card that may exist without one (`dayMode`).
  const isDay = !event && dayMode && isHide;
  if (!location || (!event && !isDay) || !chromeRoot) return null;

  const isMeasured = placement?.frame === frame;
  const box = isMeasured ? placement.box : null;
  const point = frame?.point ?? null;
  const bodyProps = {
    ...props, variant: 'card', state, isDay, closeRef,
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
        ref={cardRef}
        className="wf-callout"
        role="group"
        aria-label={`${location.name}, selected`}
        data-testid="map-callout"
        data-variant="card"
        style={{
          width: `${CALLOUT_WIDTH_MOBILE}px`,
          // Increment §1's second implementation note: the card takes its ceiling from the SAME
          // chrome-clear band that positions it, so no length of narrative can push it over a
          // control. `.wf-callout` scrolls its own overflow (index.css), so a card that does hit the ceiling stays
          // readable rather than clipping.
          //
          // ⚠️ Applied from `frame`, not from `placement`: the ceiling has to be in force during the
          // MEASURE pass, or `anchorCallout` is handed a height the card will never actually take
          // and places it against a phantom. The measure pass renders off-screen with the same
          // style object, so the two agree by construction.
          ...(frame ? { maxHeight: `${Math.max(frame.band.bot - frame.band.top, 0)}px` } : null),
          ...(box
            ? { left: `${box.left}px`, top: `${box.top}px` }
            : { left: '-9999px', top: '0px', visibility: 'hidden' }),
        }}
      >
        {/* ⚠️ ALWAYS rendered, even when it holds one line. It is what absorbs the card's
            `max-height`; a conditionally-rendered scroller (the strip, in the first cut) leaves the
            collapsed card with nothing able to shrink, so the content paints past the plate while
            `offsetHeight` reports the clamped height `anchorCallout` places by. index.css carries
            the full account. */}
        <div className="wf-callout-body">
          <div className="wf-callout-head">
            <div className="wf-callout-title">
              <b>{location.name}</b>
              <span className="wf-callout-sub" title={calloutSubOf(location)}>
                {calloutSubOf(location)}
              </span>
            </div>
            <FavouriteToggle
              kind="place"
              id={location.id ?? null}
              name={location.name}
              upsell={favouriteUpsell}
              testId="map-callout-favourite"
            />
            <CloseButton
              ref={closeRef}
              label={`Close ${location.name}`}
              target="corner"
              testId="map-callout-close"
              onClick={() => onClose?.()}
            />
          </div>
          <FavouriteUpsell upsell={favouriteUpsell} />
          <MapPlaceBody {...bodyProps} />
        </div>

        <div className="wf-callout-actions">
          <button
            type="button"
            className="wf-btn wf-btn--secondary"
            data-testid="map-callout-zoom"
            onClick={() => map?.flyTo?.([location.lat, location.lon], Math.max(map.getZoom?.() ?? 0, ZOOM_TO_FLOOR))}
          >
            Zoom to it
          </button>
          {/* Withheld on a PAST window (outcome-rating-plan.md §4 #14): the location sheet this opens
              is built from the briefing's windows, which never hold a past one, so the press would
              open the place's upcoming windows under a card about one that has gone. "Zoom to it"
              stays. */}
          {!event?.past && (
            <button
              type="button"
              className="wf-btn wf-btn--secondary"
              data-testid="map-callout-open-in-plan"
              aria-haspopup="dialog"
              onClick={() => onOpenInPlan?.()}
            >
              {/* Words short enough for every width: the card is 266px and the button half of it. */}
              Show in This week
            </button>
          )}
        </div>
      </div>
    </>,
    chromeRoot,
  );
}

MapCallout.propTypes = placeCardPropTypes;
