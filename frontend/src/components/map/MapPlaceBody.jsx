import { Fragment, useRef } from 'react';
import PropTypes from 'prop-types';
import {
  calloutFacts, filterCalloutTopics, isCoastalTidalLocation, NIGHT_RETRY_LINE, regionGlossFor,
} from '../../utils/mapCallout.js';
import { auroraChipLevel } from '../../utils/auroraChipLevel.js';
import { verdictWord } from '../../utils/verdictWord.js';
import { rampFor, rgb } from '../../utils/scoreRamp.js';
import { useTheme } from '../../hooks/useTheme.js';
import {
  eventInstantOf, lookupForWindow, slotVerdictOf, unratedSlotWord,
} from '../../utils/locationSheet.js';
import {
  comfortDayOf, comfortLines, comfortSummary, rowsFromNow,
} from '../../utils/hourlyComfort.js';
import { formatDateLabel } from '../../utils/conversions.js';
import { ukDateStr } from '../../utils/mapDates.js';
import { appNow } from '../../utils/rewind.js';
import OutcomeRatingBlock from './OutcomeRatingBlock.jsx';
import { nextAlignedRow } from '../../utils/mapTideFit.js';
import TideFitBlock from './TideFitBlock.jsx';
import EclipseSpotLine from './EclipseSpotLine.jsx';
import { readableInkOn } from '../../utils/windowFirstSpots.js';
import { useRowFocusRescue } from '../../hooks/useRowFocusRescue.js';
import WarningStrip from '../WarningStrip.jsx';
import Chevron from '../shared/Chevron.jsx';
import MapSkyBlock from './MapSkyBlock.jsx';
import { regionKicker } from '../../utils/regionKicker.js';
import MapPlaceTopics from './MapPlaceTopics.jsx';

/** `pendingNightRowIds`' default — one shared empty set rather than a fresh one per render. */
const NO_PENDING_ROWS = new Set();

/** The served geomagnetic alert levels, as the words the callout prints. */
const ALERT_LEVEL_WORDS = {
  QUIET: 'Quiet', MINOR: 'Minor', MODERATE: 'Moderate', STRONG: 'Strong',
};

/**
 * "Not scored yet" promises a score still to come; on a window that has PASSED none is, so it reads
 * "Not scored" (outcome-rating-plan.md §3 O4a). Every other unrated word is already a statement of
 * fact ("Not rated", "Stood down") and is left alone.
 */
function pastUnratedWord(word, past) {
  return past && word === 'Not scored yet' ? 'Not scored' : word;
}

/** am / pm / night / aurora — reuses `WindowControl.jsx`'s own kind-chip class rather than minting a second
 * chip vocabulary (that file's own comment on `.wf-hc-sun`). */
function kindClass(event) {
  if (event.kind === 'solar') return event.eventType === 'SUNRISE' ? 'am' : 'pm';
  // The daylight High-water row (hot-topics-by-day M3) is its own kind, in the tide light.
  if (event.kind === 'hw') return 'hw';
  return event.eventType === 'AURORA' ? 'aurora' : 'night';
}

/** The event's own display word — 'Sunrise'/'Sunset'/'Astro'/'Aurora' — the SAME word the design
 * bundle's {@code evLabel}/strip cell both read (`map-tab-v2.js`'s {@code EV.push({..., name: ...})}
 * call sites), used verbatim for the main verdict chip (which has room for it). */
function kindWord(event) {
  if (event.kind === 'solar') return event.eventType === 'SUNRISE' ? 'Sunrise' : 'Sunset';
  if (event.kind === 'hw') return 'High water';
  return event.eventType === 'ASTRO' ? 'Astro' : 'Aurora';
}

/**
 * The window's day as the panel's quiet verdict line says it: the one-word days ("Today", "Tonight", "Tomorrow") in
 * lower case, so "sunrise tomorrow" reads as a phrase; a dated label ("Sat 3 Oct") is left as written.
 */
function dayWord(label) {
  return typeof label === 'string' && !/\s/.test(label) ? label.toLowerCase() : label;
}

/**
 * The every-window strip's own kind badge — deliberately NOT {@code kindWord(...).slice(0, 3)}.
 * That collapsed BOTH Sunrise and Sunset to "SUN" (the design bundle's own recorded ambiguity,
 * `map-tab-v2.js`'s {@code x.name.slice(0,3)} — the two share their first three letters, and only
 * the chip's am/pm colour told them apart, invisible to anyone not distinguishing by hue). A
 * strip cell's own title attribute already carries the full label for a hover/screen-reader
 * reading; this text is the at-a-glance one, so it has to stand alone.
 */
function kindShort(event) {
  if (event.kind === 'solar') return event.eventType === 'SUNRISE' ? 'RISE' : 'SET';
  if (event.kind === 'hw') return 'HW';
  return event.eventType === 'ASTRO' ? 'AST' : 'AUR';
}

/**
 * The place card's CONTENT, shared by the phone's `MapCallout` sheet and the docked `MapPlacePanel`
 * (docs/engineering/map-place-panel-plan.md section 2.1). It renders everything between the header and the
 * actions: the verdict, warnings, notes, the reason, the facts, the rating block, the tide block, the topics and the
 * every-event strip. It positions nothing and keeps no layout state of its own: that lives in
 * `usePlaceBodyState`, called by the parent (the phone card places itself from it) and passed in as `state`.
 *
 * <p>`variant` is `'panel'` (the docked panel) or `'card'` (the phone sheet). Only the panel takes the K3 verdict
 * line, the K4 leave-by wording and the topics line (section 6 #1); the card is unchanged. The reason's clamp and
 * typeface are the stylesheet's, scoped to the parent's root, not decided here. Every prop other than `variant`,
 * `state`, `isDay` and `closeRef` is the callout's own; see `MapCallout`'s documentation for each.
 *
 * @param {object} props
 * @param {'panel'|'card'} props.variant which surface this is
 * @param {object} props.state `usePlaceBodyState`'s return value
 * @param {boolean} props.isDay the wildlife hide's no-event "day mode" card
 * @param {{current: ?HTMLElement}} props.closeRef the parent's close button, the tide jump's focus survivor
 * @param {?function(object): React.ReactNode} [props.arrange] lays out the named blocks `{lead, skyBlock, comfort, sky,
 *        rating, tide, topics, strip}`; absent, they are drawn in that order
 */
export default function MapPlaceBody({
  variant, state, isDay, closeRef, arrange = null,
  location, rating = null, event = null, driveMinutes = null, distanceMiles = null, driveTo = null,
  tideOnLight = null, tideAlignmentIndex = null, eclipseSight = null,
  scoreIndex = null, slotIndex = null, scoresKnown = false, ratingKnown = false, ratingRetrying = false,
  regionGlossIndex = null, evRows = [],
  astroConditionsByDate = null, auroraResultsByDate = null, pendingNightRowIds = NO_PENDING_ROWS,
  hourlyRows = null, now = null,
  onSelectEv = null, onOpenSheet = null,
  userRole = null, ratings = null, auroraAlertLevel = null, travelDay = false, highWaterLead = null,
  outsidePicks = false, chipAlertNight = null, chipAlertLevel = null, pick = null, topicMarks = null,
}) {
  const {
    stripOpen, setStripOpen, changing, setChanging, adminOpen, setAdminOpen, showRating, ratingKey, myRating,
    ratingSaving, ratingFailed, tagSaving, tagFailed, isAdmin, slotRatings, windowWarnings, blockKey, isHide,
  } = state;
  const isPanel = variant === 'panel';
  // The theme's ramp (F4a): a theme change re-renders the body and re-colours the badge, the tint and the strip swatches.
  const ramp = rampFor(useTheme());

  // A strip cell can leave the open strip with nobody pressing anything: the EV list is rebuilt against the clock,
  // so last night's cells go at dawn (D-14) and yesterday's filler solar cells at UK midnight. The toggle stays
  // mounted while the strip is open, so it takes the focus a vanished cell leaves behind.
  const stripToggleRef = useRef(null);
  const stripFocus = useRowFocusRescue({
    active: stripOpen && !isDay,
    rowIds: (Array.isArray(evRows) ? evRows : []).map((row) => row.id),
    fallbackRef: stripToggleRef,
  });

  const ratingRounded = Number.isFinite(rating) ? Math.round(rating) : null;
  // "Any fill that carries a label samples at whole stars" (README, the labelled-fill rule) —
  // `verdictWord`/the ramp swatch both sample the ROUNDED rating, never the raw one.
  const rampColour = ratingRounded != null ? ramp.rgb(ratingRounded) : null;
  // The badge's OWN fill+ink pair — NOT a hardcoded dark ink (map-tab-v2-plan.md §3 P9 review): the
  // ramp's stops run from dark slate to bright peach, so a fixed ink fails AA on one end or the
  // other (a fixed dark ink on a 1★ "Poor" slate fill). `ramp.hex`/
  // `readableInkOn` are the SAME pair `windowFirstSpots.spotBadgeStyle` already measures against —
  // one ink implementation, not a second guess at it.
  const rampFillHex = ratingRounded != null ? ramp.hex(ratingRounded) : null;
  const rampInk = rampFillHex != null ? readableInkOn(rampFillHex) : null;
  // The badge's number and its word must agree, so both read the ROUNDED value — a fractional
  // rating never reaches this catalogue in practice (`utils/verdictWord.js`'s own note), but
  // rounding before classifying is what keeps "4★ Maybe" from ever being printable if one ever did.
  const word = verdictWord(ratingRounded);
  // The aurora alert level as the one word the line prints ('STRONG' → 'Strong'); an unknown value is
  // not guessed at, it is not drawn.
  const alertWord = ALERT_LEVEL_WORDS[auroraAlertLevel] ?? null;
  // The kind chip beside this already reads SUNRISE/SUNSET — `dayLabel`, never `event.label`
  // (kind-chip dedup). Falls back to `label` for a caller that predates the field (e.g. a fixture
  // built before `utils/mapEvents.js` started emitting it).
  const eventDayLabel = event?.dayLabel ?? event?.label;

  const scoreEntry = event?.kind === 'solar'
    ? lookupForWindow(scoreIndex, location.id, location.name, event.date, event.eventType)
    : null;
  // The BRIEFING slot for the same window, solar only (a night row has no briefing slot) — read for
  // its served `displayVerdict` alone, the fallback behind `scoreEntry`'s own (see the verdict slot
  // below and {@link slotVerdictOf} for the precedence).
  const slotEntry = event?.kind === 'solar'
    ? lookupForWindow(slotIndex, location.id, location.name, event.date, event.eventType)
    : null;
  // Reason prose: this location's own served summary first, a region gloss second — plan §3 P9's
  // own wording ("fallback: region gloss"). Neither exists for a night row (no served summary, and
  // the gloss index is built from solar `eventSummaries` alone), which is the honest degrade: this
  // phase does not invent a narrative for astro/aurora (plan §4.6).
  const ownReason = scoreEntry?.summary ?? null;
  const regionReason = ownReason != null || event?.kind !== 'solar'
    ? null
    : regionGlossFor(regionGlossIndex, event.date, event.eventType, location.regionName);
  const reason = ownReason ?? regionReason;
  // Whose prose the reason is. A region's gloss printed bare on a location's card reads as a read
  // of THIS place; the location sheet this button opens labels it the same way.
  const reasonRegion = regionReason != null ? (location.regionName ?? null) : null;

  const eventTimeIso = eventInstantOf(scoreEntry, event?.eventType);
  // Drive and Leave by are the go button's now (`MapPlaceActions`): its label and sub-line carry them, so the facts row
  // keeps only what the button does not say.
  const facts = calloutFacts({
    driveMinutes,
    distanceMiles,
    driveTo,
    eventTimeIso,
    bortleClass: location.bortleClass ?? null,
    past: Boolean(event?.past),
    eventType: event?.kind === 'solar' ? event?.eventType : null,
  }).filter((fact) => fact.key !== 'drive' && fact.key !== 'leave');

  // "Why it's the best bet" (Fell F5g): the served pick names THIS place, so its one "why" sits under that heading
  // instead of in the generic reason button: the place's own write-up, else the region gloss with its region kicker (the
  // same `reason` the button would print; `buildScoreIndex` already nulls a blank summary). The two are never printed
  // together: a region's read can contradict the place's own. A region-only pick, a Lite reader's null pick and any
  // other place get none, and nothing here picks or re-picks.
  const isPickPlace = pick != null && (pick.locationId != null
    ? String(pick.locationId) === String(location.id)
    : pick.locationName != null && pick.locationName === location.name);
  const showBestBet = !isHide && isPickPlace && Boolean(reason);

  const coastalTidal = isCoastalTidalLocation(location);
  const topics = filterCalloutTopics(event?.badges, coastalTidal);

  // The tide-fit block's jump (T5, tide-window-plan.md §1 #11) — the first LATER solar row where
  // THIS location is served aligned, to ANY of its wants (no `want` argument: "the callout's
  // per-location jump passes no want, the any-want reading"). Read only on a served MISS — a match
  // never needs it, and a null `tideOnLight` never reaches `TideFitBlock` at all (below).
  // `evRows.findIndex` rather than a caller-supplied index: this component already receives
  // `evRows` and `event` and is the one place that knows where "now" sits in that list.
  const evIndex = Array.isArray(evRows) ? evRows.findIndex((row) => row.id === event?.id) : -1;
  const nextFitRow = tideOnLight && tideOnLight.aligned === false
    ? nextAlignedRow(evRows, tideAlignmentIndex, { id: location.id ?? null, name: location.name }, evIndex)
    : -1;

  // The every-window strip's score: `scoreIndex` for a solar row, this location's own row out of
  // the served night results for an astro/aurora one — the SAME `astroConditionsByDate`/
  // `auroraResultsByDate` maps `utils/mapEvents.bestOfNight` already reads to build the EV row's
  // OWN roster-best figure (map-tab-v2-plan.md §3 P9 review — a prior cut called every night cell
  // "honestly unscored" when the served figure was sitting in memory one level up the whole time).
  // A cell is genuinely unscored only when THIS location has no row in that night's served list —
  // never rated, or (aurora) too far south, or (astro) not a dark-sky location.
  //
  // ⚠️ And only once that list has actually ANSWERED — `rowKnown`, asked of the cell's own source.
  // A solar cell asks `scoresKnown`, the solar fetch's flag. A night cell asks whether the preview
  // has answered for that night (`pendingNightRowIds`), and never the solar flag: that is the SOLAR
  // fetch's signal and says nothing about astro or aurora. The cell used to read it anyway, under a
  // note claiming the imprecision could only err towards "…" — "never the other, unsafe direction
  // (claiming 'unscored' while a fetch is still in flight)". It could, and did: with the solar
  // scores landed and a night's preview still in flight, the cell printed "—". A preview request
  // that FAILED with nothing earlier to keep stays pending too, since a failure is not evidence that
  // nothing was rated.
  //
  // ⚠️ The cell for the window ON SCREEN restates the headline instead — its `rating` and
  // `ratingKnown` — whatever kind it is. The headline reads that window's own request, the other
  // cells read the preview, and one card must not print two answers for one place and one window:
  // "Loading…" above "—" while the preview had answered without this place, "4★" above "—" for a
  // night the preview never asks about but the map had fetched for itself (a past night kept local,
  // or the aurora auto-jump's small-hours night, which is dated yesterday), or an admin re-run's
  // "Not scored yet" above a stale preview's star. Three review lenses found it independently.
  // Its "…" restates both of the headline's still-to-come lines, "Loading…" and "Couldn’t load —
  // trying again" alike: a cell has room for a mark, not the words, and either way no answer has
  // come and one is still being asked for. (The failure is announced by `MapView`'s status region,
  // rather than left to this cell.)
  //
  // ⚠️ What is left, for every OTHER cell: a night the preview never asks about — one beyond the
  // solar horizon `MapView.jsx`'s `astroPreviewDates`/`auroraPreviewDates` are bounded to — is never
  // pending, so its cell reads "—" whatever it holds. It used to read "…" until the solar scores
  // landed; now it is "—" outright. That claims more than anything here knows, but nothing is
  // loading for that night, so "…" would be the false one. (Until D-14 this also took in every past
  // night and, after midnight, the night still in progress. Past nights are no longer rows, and the
  // night in progress — and an ended night still on screen — are in the preview since D-14:
  // `mapEvents.nightPreviewDates`.)
  // The daylight High-water row is left out: it is not scored, so a place has no figure for it, and the
  // night branch below would read it as an aurora night.
  const stripRows = (Array.isArray(evRows) ? evRows : []).filter((row) => row.kind !== 'hw').map((row) => {
    if (row.id === event?.id) return { row, rowRating: rating, rowKnown: ratingKnown };
    if (row.kind === 'solar') {
      const entry = lookupForWindow(scoreIndex, location.id, location.name, row.date, row.eventType);
      return { row, rowRating: entry?.rating ?? null, rowKnown: scoresKnown };
    }
    const nightRows = row.kind === 'astro'
      ? astroConditionsByDate?.get(row.date)
      : auroraResultsByDate?.get(row.date);
    const entry = (Array.isArray(nightRows) ? nightRows : [])
      .find((r) => r?.locationName === location.name);
    return {
      row,
      rowRating: Number.isFinite(entry?.stars) ? entry.stars : null,
      rowKnown: !pendingNightRowIds.has(row.id),
    };
  });


  // A pure wildlife hide has no sky verdict by design, so the card says what is true of it instead:
  // it is never scored for sky colour, and what it carries is an hourly comfort forecast. The
  // summary is filter/min/max over the served rows (`utils/hourlyComfort.js`) — no rule about what
  // counts as comfortable. Every other location leaves this null and renders exactly as before.
  //
  // ⚠️ SOLAR windows only. The rows are a daylight forecast: on an astro or aurora night they would
  // headline daylight figures "for this day" (and, at 02:00 on a night dated yesterday, a finished
  // day). A hide on a night window renders what it always did — its rating if one is served, the
  // unscored line otherwise — plus a pointer to the daylight forecast.
  const comfortDay = isHide && (event?.kind === 'solar' || isDay);
  const isHighWater = event?.kind === 'hw';
  // Neither a solar window nor a night: the High-water row says nothing about a hide's comfort hours.
  const comfortNight = isHide && !comfortDay && !isHighWater;
  // A rating that IS served is never covered by "never scored": the star wins the verdict slot (below)
  // and the note is withheld. A hide with a solar rating should not exist; this keeps the card honest
  // if one does.
  const showHideNote = comfortDay && ratingRounded == null;
  // The one clock read: the caller's `now`, else the wall clock. TODAY is the UK civil date, the
  // calendar every window date is keyed to; the util it feeds (`rowsFromNow`) reads no clock itself.
  const nowDate = now ?? appNow();
  //
  // Day mode has no window to take a date or rows from, so it picks both from the hide's own served
  // rows (`comfortDayOf`); with a window, they are the window's.
  const picked = isDay ? comfortDayOf(location.forecastsByDate, nowDate) : null;
  const comfortDate = isDay ? picked.date : event?.date;
  const comfortRows = isDay ? picked.rows : hourlyRows;
  const isToday = comfortDay && comfortDate != null && comfortDate === ukDateStr(nowDate);
  const dayRows = isToday ? rowsFromNow(comfortRows, nowDate) : comfortRows;
  const comfort = comfortDay ? comfortLines(comfortSummary(dayRows), { rest: isToday }) : [];
  const hadRows = Array.isArray(comfortRows) && comfortRows.length > 0;
  let comfortCaption = 'Comfort forecast';
  if (isToday) comfortCaption = 'Comfort for the rest of today';
  else if (comfortDate != null) {
    comfortCaption = `Comfort forecast · ${formatDateLabel(comfortDate, nowDate, true)}`;
  }
  let comfortNone = 'No hourly forecast for this day yet.';
  if (isToday && hadRows) comfortNone = 'Today’s daylight hours have passed.';
  else if (comfortDate == null) comfortNone = 'No hourly forecast yet.';

  const scoreNode = (isHighWater ? (
    // The daylight High-water row carries no light score, so nothing here may say "Not scored
    // yet" or borrow a sunset's stars: the neutral word, as on the window pill.
    <span className="wf-callout-verdict-score wf-callout-verdict-comfort" data-testid="map-callout-hw-word">
      Big seas
    </span>
  ) : ratingRounded != null ? (
    <span
      className="wf-callout-verdict-score"
      data-testid="map-callout-score"
      style={{ background: rampFillHex, color: rampInk }}
    >
      {`${ratingRounded}★ ${word}`}
    </span>
  ) : comfortDay ? (
    // A hide never has a sky rating to wait for, so none of the three lines below is true
    // of it: it is not "loading" and it is not "not scored yet" — nothing is coming. Its own
    // class, NOT `.unscored`: that one is the muted line sky locations share, and this is a
    // permanent label that has to clear 4.5:1.
    <span className="wf-callout-verdict-score wf-callout-verdict-comfort" data-testid="map-callout-score">
      Comfort only
    </span>
  ) : (
    // An unrated slot's word ("Not rated" / "Stood down" / "Not scored yet") only on the word of
    // the rating's own source. Until it has answered, what it is doing: loading, or trying
    // again after a failure (`ratingRetrying`) — the answer outranks the failure, so a night
    // still holding one keeps it through a failed refresh.
    //
    // ⚠️ Which word is the SLOT's own served `displayVerdict` (unrated-verdict-plan.md U2,
    // Codex review of #1140), read off `scoreEntry` — the same `scoreIndex` row that already
    // supplies this card's prose — and, where the scores endpoint has NO row for the slot,
    // off the briefing slot (`slotEntry`): a weather GO/MARGINAL slot with no Claude result
    // is dropped by `EvaluationViewService.buildViews` (`Source.NONE`) yet is served
    // `UNRATED` by the briefing, so without that fallback "Not rated" was unreachable here
    // (Codex round 2). The score row wins when both exist: it is the retraction-aware, more
    // recent read ({@link slotVerdictOf}). Both are solar-only by construction (null for a
    // night, whose rating comes from its own payload and carries no verdict word), so the
    // fallback is the old "Not scored yet" in exactly the cases the old line was written for.
    // The GATE
    // stays `ratingKnown`, never `scoresKnown`: the verdict may only speak once the
    // rating's own source has, or this slot could say "Not rated" over a rating still
    // arriving.
    <span className="wf-callout-verdict-score unscored" data-testid="map-callout-score">
      {/* A place outside the reader's sub-regions is its own state (S5a-3): never "Not rated". */}
      {outsidePicks
        ? 'Outside your sub-regions'
        : ratingKnown
        ? pastUnratedWord(unratedSlotWord(slotVerdictOf(scoreEntry, slotEntry)), event?.past)
        : ratingRetrying ? NIGHT_RETRY_LINE : 'Loading…'}
    </span>
  ));

  // The content as named blocks: the panel draws them in this order, the phone sheet (`arrange`) splits them between
  // its first view (lead, topics), its foot (rating) and its full view (sky, tide, strip).
  const lead = (
    <>
        {/* No verdict row in day mode: there is no window whose verdict it could state. */}
        {!isDay && !isPanel && (
        <div
          className="wf-callout-verdict"
          data-testid="map-callout-verdict"
          style={rampColour ? {
            borderColor: rgb(rampColour, 0.5),
            background: rgb(rampColour, 0.1),
          } : undefined}
        >
          <span
            className={`wf-hc-sun ${kindClass(event)}`}
            data-aurora-level={auroraChipLevel(event, chipAlertNight, chipAlertLevel) ?? undefined}
          >
            {kindWord(event)}
          </span>
          <span className="wf-callout-verdict-label">
            {event.time ? `${eventDayLabel} · ${event.time}` : eventDayLabel}
          </span>
          {scoreNode}
        </div>
        )}
        {/* The panel's verdict line (map-place-panel-plan.md K3, section 6 #5): the rating badge, or the state that
            replaces it, then a quiet mono word saying which window it is ("sunrise tomorrow"). The ramp box and the
            event time are gone (the app bar names the window); an aurora window keeps its level colour. */}
        {!isDay && isPanel && (
        <div className="wf-place-verdict" data-testid="map-callout-verdict">
          {scoreNode}
          <span className="wf-place-when" data-testid="map-callout-when">
            <span
              className="wf-place-kind"
              data-kind={kindClass(event)}
              data-aurora-level={auroraChipLevel(event, chipAlertNight, chipAlertLevel) ?? undefined}
            >
              {kindWord(event).toLowerCase()}
            </span>
            {' '}
            {dayWord(eventDayLabel)}
          </span>
        </div>
        )}
        {/* Met Office weather warnings for this window, on their own line UNDER the verdict row and apart from
            the rating badge (a warning never changes a rating, and the two must not read as one claim). Solar
            windows only; prints nothing while the feature is off. */}
        {event?.kind === 'solar' && !event.past && (
          <WarningStrip warnings={windowWarnings} testId="map-callout-warnings" />
        )}
        {/* The selected hot topics marking this place, one line each (map-topics-back-plan.md T2). */}
        <MapPlaceTopics marks={topicMarks ?? undefined} />
        {/* Overlay convergence C2 — the aurora alert level, the one word the popup's aurora block
            carried that the callout's stars did not. Its own line UNDER the verdict row rather than
            another chip IN it: that row already holds the kind word, the window label and the
            rating badge, and a fourth item would wrap or push the badge off a phone's card.
            `'aur'` matches this file's existing literal kind tests (`'solar'`, `'astro'`); the value
            is pinned against `mapEvents.EVENT_KIND.AURORA` by a test. */}
        {!isDay && isHighWater && highWaterLead && (
          <p className="wf-callout-note" data-testid="map-callout-hw-lead">{highWaterLead}</p>
        )}
        {!isDay && event?.kind === 'aur' && alertWord && (
          <p className="wf-callout-note" data-testid="map-callout-aurora-level">
            {`Alert level: ${alertWord}`}
          </p>
        )}
        {/* C2 — why a solar window has no rating on a travel day (the popup's notice, in this
            card's vocabulary). Solar only: a night window is not skipped by the travel rule. */}
        {!isDay && event?.kind === 'solar' && travelDay && (
          <p className="wf-callout-note" data-testid="map-callout-travel-day">
            <span aria-hidden="true">✈️ </span>
            Forecast not run — you&apos;re away (travel day).
          </p>
        )}
    </>
  );
  // Three parts, in the panel's order: the sheet puts a hide's comfort summary in its first view and the rest in full.
  const skyBlock = (
    <>
        {/* The sky block (sky-symbols-plan.md, SK2): solar windows only, read off the served slot entry. A night
            window has no slot, so nothing shows; a hide's comfort day keeps its own temperature and wind, so it
            gets the header line alone. */}
        {!isDay && event?.kind === 'solar' && !travelDay && (
          <MapSkyBlock slot={slotEntry} eventType={event.eventType} headerOnly={comfortDay} />
        )}
    </>
  );
  const comfortSummaryBlock = (
    <>
        {/* A wildlife hide's body on a SOLAR window: what it is, then its comfort forecast for this
            window's day, as the route into the four-day sheet (which holds the full hourly table) —
            the same press-to-peek shape the reason prose below has, and the same self-focus for the
            same reason (see the reason button's note). Stands in for the reason: the region's SKY
            gloss this card would otherwise borrow is a read of colour, which a hide is never scored
            for. The route reads "Hour by hour ›", not "Four days here ›": a hide's sheet is a list of
            hourly tables, up to six days of them, not four windows. */}
        {comfortDay && (
          <>
            {showHideNote && (
              <p className="wf-callout-hide" data-testid="map-callout-hide-note">
                Wildlife hide: never scored for sky colour.
              </p>
            )}
            <button
              type="button"
              className="wf-callout-comfort"
              data-testid="map-callout-comfort"
              aria-haspopup="dialog"
              onClick={(pressEvent) => { pressEvent.currentTarget.focus(); onOpenSheet?.(pressEvent.currentTarget); }}
            >
              <span className="wf-callout-comfort-k" data-testid="map-callout-comfort-caption">{comfortCaption}</span>
              {/* The explicit `{' '}` text nodes keep a space between the blocks in the button's
                  accessible NAME: the spans are `display: block`, which a browser spaces on its own,
                  but jsdom's name computation trims a span's own trailing space and glues the lines
                  ("…15 Jun2 to 7°C"), the quirk the reason button's own note records. */}
              {' '}
              {comfort.length > 0 ? comfort.map((line) => (
                <Fragment key={line}>
                  <span className="wf-callout-comfort-line" data-testid="map-callout-comfort-line">{line}</span>
                  {' '}
                </Fragment>
              )) : (
                <span className="wf-callout-comfort-line" data-testid="map-callout-comfort-none">
                  {comfortNone}
                </span>
              )}
              <span className="wf-callout-reason-more" aria-hidden="true">Hour by hour ›</span>
              {' '}
              <span className="sr-only">{`${location.name} — hourly comfort forecast`}</span>
            </button>
          </>
        )}
    </>
  );
  const sky = (
    <>
        {/* ⚠️ No status region here, deliberately: the failure line is announced by `MapView`'s
            own (`statusLine`). A region inside this card would be mounted by the selection, so a
            night that failed before a place was picked arrived in it already announced-to-nobody —
            live regions announce changes, not what they are mounted with (Codex, #848). */}

        {/* Increment §1 — the clamped prose IS the route, not a dead end.
            ⚠️ THE CLAMP LIVES ON THE INNER SPAN, never on the button. `-webkit-line-clamp` requires
            `display: -webkit-box`, so putting it on the button would (a) be silently killed by any
            later `display: block` rule in this stylesheet — which is how the clamp died once during
            the design — and (b) clamp the `Four days here ›` caption away along with the prose. The
            button stays `display: block` and unclamped; only `.wf-callout-reason-text` is a box.
            The `⋯` the clamp leaves is now a promise the caption keeps. */}
        {/* The same hide on an astro or aurora NIGHT: the verdict above is what it always was; this
            one line says where the daylight forecast is, through the same route. */}
        {comfortNight && (
          <button
            type="button"
            className="wf-callout-comfort"
            data-testid="map-callout-comfort-night"
            aria-haspopup="dialog"
            onClick={(pressEvent) => { pressEvent.currentTarget.focus(); onOpenSheet?.(pressEvent.currentTarget); }}
          >
            <span className="wf-callout-comfort-line">Comfort forecast covers daylight hours.</span>
            <span className="wf-callout-reason-more" aria-hidden="true">Hour by hour ›</span>
            {' '}
            <span className="sr-only">{`${location.name} — hourly comfort forecast`}</span>
          </button>
        )}
        {showBestBet && (
          <section
            className="wf-callout-bestbet"
            data-testid="map-callout-bestbet"
            aria-labelledby="wf-callout-bestbet-head"
          >
            <h3 id="wf-callout-bestbet-head" className="wf-callout-bestbet-head" data-testid="map-callout-bestbet-head">
              {pick.kind === 'also' ? 'Why it’s also good' : 'Why it’s the best bet'}
            </h3>
            {regionReason && (
              <p className="wf-callout-bestbet-gloss" data-testid="map-callout-bestbet-gloss">
                {reasonRegion && (
                  <span className="wf-callout-reason-region">{regionKicker(reasonRegion)}</span>
                )}
                {regionReason}
              </p>
            )}
            {ownReason && (
              <p className="wf-callout-bestbet-why" data-testid="map-callout-bestbet-why">{ownReason}</p>
            )}
          </section>
        )}
        {/* The route to the four-day sheet when the reason button is not drawn: under the best-bet write-up, and for a
            place outside the reader's sub-regions with no prose of any kind (S5a-3), so it does not send the reader to
            Glance. */}
        {!isHide && !event?.past && (showBestBet || (!reason && outsidePicks)) && (
          <button
            type="button"
            className="wf-callout-reason"
            data-testid="map-callout-four-days"
            aria-haspopup="dialog"
            onClick={(pressEvent) => { pressEvent.currentTarget.focus(); onOpenSheet?.(pressEvent.currentTarget); }}
          >
            <span className="wf-callout-reason-more" aria-hidden="true">Four days here ›</span>
            {' '}
            <span className="sr-only">{`${location.name} — four days here`}</span>
          </button>
        )}
        {!isHide && reason && !showBestBet && (
          <button
            type="button"
            className="wf-callout-reason"
            data-testid="map-callout-reason"
            // The convention every other dialog-opener on this tab follows (`FiltersPopover`,
            // `RegionsJump`, `MapLegendPanel`, `WindowFirstHeatStrip` — the last carries the comment
            // "`aria-haspopup="dialog"` is the pattern for a control that opens one").
            aria-haspopup="dialog"
            // ⚠️ FOCUSES ITSELF FIRST, and that is the return leg rather than belt-and-braces.
            // `useDialogFocus` records `document.activeElement` when the sheet mounts and puts focus
            // back there when it closes — which is the whole of what makes this a peek the reader
            // can back out of. But **macOS and iOS Safari do not focus a `<button>` on click**
            // unless Full Keyboard Access is on (the same engine fact `Modal`'s own `onPointerDown`
            // note records), so without this the capture reads `<body>` and the reader is returned
            // to the top of the document instead of to the place they were reading about.
            onClick={(pressEvent) => { pressEvent.currentTarget.focus(); onOpenSheet?.(pressEvent.currentTarget); }}
          >
            <span className="wf-callout-reason-text">
              {reasonRegion && (
                <span data-testid="map-callout-reason-region" className="wf-callout-reason-region">
                  {regionKicker(reasonRegion)}
                </span>
              )}
              {reason}
            </span>
            <span className="wf-callout-reason-more" aria-hidden="true">Four days here ›</span>
            {/* The caption is decorative to a screen reader — "Four days here ›" read after a
                90-word narrative names nothing — so the sr-only span is what states the destination.
                ⚠️ The prose is deliberately NOT hidden with it: it is the callout's only reading of
                this window, and `aria-hidden` (or an `aria-label`, which REPLACES content outright)
                would take it from a screen reader entirely to shorten a name. The consequence is
                that the name is the whole summary and then the place — it does NOT open with the
                place, whatever an earlier draft of this comment claimed, and a speech-input user
                still has the visible "Four days here" inside it (2.5.3). When the prose is a
                borrowed region gloss the name opens with the kicker ("North East overall · …"), which
                is the point: the owner of the prose is announced before the prose. The kicker is
                NOT CSS-uppercased for exactly this reason — a transformed "OVERALL" or a short region
                name can be spelt out as an initialism, and this is the first kicker in the app
                that sits inside a control's name.

                ⚠️ The `{' '}` is defensive, not load-bearing in a browser. "…underneath it.Bamburgh"
                is jsdom's reading: it computes no layout — it does not blockify an absolutely
                positioned element, with or without a stylesheet — so the sr-only span is plain
                `display: inline` to it and the two runs join across the `aria-hidden` caption. In a
                browser `.sr-only` is `position: absolute`, which blockifies it, and every engine
                spaces it from the prose on its own (measured 2026-09-11 by Playwright's
                accessible-name algorithm over Chromium's, WebKit's and Firefox's layout; Chromium's
                native accessibility tree agreed on 2026-09-14). Keep it as a bare text
                node anyway — it states the boundary in the DOM and jsdom's reading needs it; JSX
                drops a whitespace-only line between two tags, so it has to be an explicit
                expression. (A flex `gap` would not reach the name; a `::before` WOULD — generated
                content is in the accessible name, a bare-space `content` included. This comment
                used to say neither could. See `WindowGlanceLanes`'s class doc.) */}
            {' '}
            <span className="sr-only">{`${location.name} — four days here`}</span>
          </button>
        )}
        {facts.length > 0 && (
          <div className="wf-callout-facts" data-testid="map-callout-facts">
            {facts.map((fact) => (
              <span key={fact.key}>
                <i>{fact.label}</i>
                {fact.value}
              </span>
            ))}
          </div>
        )}

    </>
  );
  const ratingBlock = (
    <>
        {/* "How was it?" (outcome-rating-plan.md §2 #5) — after the facts row (which a past window has
            already shortened) and ahead of the tide-fit block, so it sits between the why text and
            the actions as the design asks without being the last thing before them (§4 #12). Keyed on
            the selection so a new place or window starts a fresh block. */}
        {showRating && (
          <OutcomeRatingBlock
            key={blockKey}
            event={event}
            mine={myRating}
            userRole={userRole}
            saving={ratingSaving}
            saveError={ratingFailed}
            tagSaving={tagSaving}
            tagSaveError={tagFailed}
            onTag={async (tag) => {
              const ok = await ratings.rateTag(location.id, event.date, event.eventType, tag);
              if (ok && isAdmin) slotRatings.refetch(ratingKey);
              return ok;
            }}
            changing={changing}
            onChangingChange={setChanging}
            onRate={async (value) => {
              const ok = await ratings.rate(location.id, event.date, event.eventType, value);
              // The admin's own save landed: the list they may have open (or opened before) is stale.
              // The hook acts only when that slot is the one it holds a fetch for.
              if (ok && isAdmin) slotRatings.refetch(ratingKey);
              return ok;
            }}
            onClearError={() => ratings.clearSaveError(ratingKey)}
            admin={isAdmin ? {
              open: adminOpen,
              onToggle: () => setAdminOpen((o) => !o),
              loading: slotRatings.loading,
              failed: slotRatings.failed,
              rows: slotRatings.rows,
              eventTime: slotRatings.eventTime,
              forecastRunAt: slotRatings.forecastRunAt,
            } : null}
          />
        )}

    </>
  );
  const tide = (
    <>
        {/* The tide-fit block (T5, design spec §4) — keyed on a served tide fact EXISTING at all
            (`tideOnLight != null`), never on `onTheLight` (bundle rev 2's different, on-the-light
            question, which survives only inside `fitPhrase`'s offset clause — §1 #6). `TideFitBlock`
            itself carries the omitted-when-nothing-to-say discipline this row used to state inline. */}
        <TideFitBlock
          fact={tideOnLight}
          want={location.tideType}
          nextFitRow={nextFitRow}
          combinedRating={ratingRounded}
          // ⚠️ Focuses this card's own survivor (`closeRef`, above) BEFORE handing off — the jump
          // button itself is about to unmount once the window switch lands, so without this the
          // press strands focus at `<body>` (adversarial review, accessibility lens). Mirrors the
          // reason button's own self-focus above, adapted: that button survives its own press and
          // focuses ITSELF as a return address; this one does not survive, so it hands focus to
          // one that does.
          onSelectEv={(row) => { closeRef.current?.focus(); onSelectEv?.(row); }}
        />

        {/* The eclipse spot line (L7) — a sibling block right after the tide-fit block, the same
            "one look, two hosts" component the location sheet mounts. Renders nothing without a
            served sight for this location's own window. */}
        <EclipseSpotLine sight={eclipseSight} />

    </>
  );
  const topicLine = (
    <>
        {topics.length > 0 && !isPanel && (
          <div className="wf-callout-topics" data-testid="map-callout-topics">
            {topics.map((topic) => (
              <span key={`${topic.type}:${topic.label}`} title={topic.label}>{topic.label}</span>
            ))}
          </div>
        )}
        {/* The panel's topics are one line of text, not pills: they are not pressable and must not look it (K4). */}
        {topics.length > 0 && isPanel && (
          <p className="wf-callout-topics-line" data-testid="map-callout-topics">
            {`Topics here: ${topics.map((topic) => topic.label).join(' · ')}`}
          </p>
        )}

    </>
  );
  const strip = (
    <>
        {/* No every-event strip in day mode: there are no events. */}
        {!isDay && (
          <>
        <button
          ref={stripToggleRef}
          type="button"
          className="wf-callout-strip-toggle"
          data-testid="map-callout-strip-toggle"
          aria-expanded={stripOpen}
          aria-controls="map-callout-strip"
          onClick={() => setStripOpen((v) => !v)}
        >
          Every event here
          <Chevron open={stripOpen} />
        </button>
        {stripOpen && (
          <div
            id="map-callout-strip"
            className="wf-callout-strip"
            data-testid="map-callout-strip"
            onFocus={stripFocus.onFocus}
            onBlur={stripFocus.onBlur}
            onPointerDown={stripFocus.onPointerDown}
          >
            {stripRows.map(({ row, rowRating, rowKnown }) => {
              const rowRatingRounded = Number.isFinite(rowRating) ? Math.round(rowRating) : null;
              return (
                <button
                  key={row.id}
                  type="button"
                  className={`wf-callout-strip-cell${row.id === event.id ? ' on' : ''}`}
                  data-testid="map-callout-strip-cell"
                  // The row's own id — the window control's rows carry the same attribute — so a
                  // test can name the night it means rather than count cells or match a day word,
                  // and so `useRowFocusRescue` can tell which cell held focus.
                  data-ev-id={row.id}
                  // The title carries NO kind chip, so it keeps `label`'s full form — only the
                  // visible text beside the kind-short badge below switches to `dayLabel`.
                  title={row.time ? `${row.label} · ${row.time}` : row.label}
                  onClick={() => onSelectEv?.(row)}
                >
                  <span
                    className={`wf-hc-sun ${kindClass(row)}`}
                    data-aurora-level={auroraChipLevel(row, chipAlertNight, chipAlertLevel) ?? undefined}
                  >
                    {kindShort(row)}
                  </span>
                  <span className="wf-callout-strip-date">{row.dayLabel ?? row.label}</span>
                  {rowRatingRounded != null ? (
                    <span className="wf-callout-strip-score">
                      <i style={{ background: rgb(ramp.rgb(rowRatingRounded)) }} />
                      {`${rowRatingRounded}★`}
                    </span>
                  ) : (
                    // "—" or "…" by `rowKnown` — see `stripRows` above for which source each cell
                    // asks, and for the cells whose "—" still claims more than anything here knows.
                    <span className="wf-callout-strip-score unscored">{rowKnown ? '—' : '…'}</span>
                  )}
                </button>
              );
            })}
          </div>
        )}
          </>
        )}
    </>
  );

  const parts = {
    lead, skyBlock, comfort: comfortSummaryBlock, sky, rating: ratingBlock, tide, topics: topicLine, strip,
  };
  return arrange ? arrange(parts) : (
    <>
      {parts.lead}
      {parts.skyBlock}
      {parts.comfort}
      {parts.sky}
      {parts.rating}
      {parts.tide}
      {parts.topics}
      {parts.strip}
    </>
  );
}

/**
 * The prop types every place-card parent shares: the phone card and the docked panel take the same props, and
 * `MapPlaceBody` reads the content ones.
 */
export const placeCardPropTypes = {
  /** The selected hot topics marking the place ({@code topicMarksFor}'s entry): the callout's topic line. */
  topicMarks: PropTypes.arrayOf(PropTypes.shape({ type: PropTypes.string.isRequired, name: PropTypes.string })),
  /** The night the aurora alert describes, and its level: that night's aurora chips follow the level
   * (not `auroraAlertLevel`, which is the per-place served level). */
  chipAlertNight: PropTypes.string,
  chipAlertLevel: PropTypes.string,
  location: PropTypes.shape({
    id: PropTypes.oneOfType([PropTypes.number, PropTypes.string]),
    name: PropTypes.string.isRequired,
    lat: PropTypes.number.isRequired,
    lon: PropTypes.number.isRequired,
    regionName: PropTypes.string,
    bortleClass: PropTypes.number,
    tideType: PropTypes.arrayOf(PropTypes.string),
    locationType: PropTypes.oneOfType([PropTypes.string, PropTypes.arrayOf(PropTypes.string)]),
    /** The record's per-date forecasts — read only in day mode, to pick a hide's day. */
    forecastsByDate: PropTypes.instanceOf(Map),
    /** The drive point's own coordinates, when the place has one: the go button's destination under a measured drive. */
    drivePointLat: PropTypes.number,
    drivePointLon: PropTypes.number,
  }),
  rating: PropTypes.number,
  event: PropTypes.shape({
    id: PropTypes.string,
    kind: PropTypes.string,
    eventType: PropTypes.string,
    date: PropTypes.string,
    label: PropTypes.string,
    /** Day-only form of `label` with the trailing SUNRISE/SUNSET word stripped — see
     * `eventDayLabel`. Optional: falls back to `label` for a caller that predates the field. */
    dayLabel: PropTypes.string,
    time: PropTypes.string,
    badges: PropTypes.array,
    /** A window that has gone (outcome-rating-plan.md §2 #2): hides Drive / Leave by and "Open in Plan". */
    past: PropTypes.bool,
  }),
  driveMinutes: PropTypes.number,
  distanceMiles: PropTypes.number,
  driveTo: PropTypes.string,
  tideOnLight: PropTypes.shape({
    onTheLight: PropTypes.bool,
    phrase: PropTypes.string,
    aligned: PropTypes.bool,
    state: PropTypes.string,
    fitPhrase: PropTypes.string,
    shortfall: PropTypes.string,
  }),
  /** The full index `tideOnLight` is one entry of — see the JSDoc above. */
  tideAlignmentIndex: PropTypes.object,
  /** This window's served `EclipseSight` for this location — see the JSDoc above. */
  eclipseSight: PropTypes.shape({
    moonAltAtMax: PropTypes.number,
    moonAzCardinal: PropTypes.string,
    moonset: PropTypes.string,
    moonrise: PropTypes.string,
    setsInShadow: PropTypes.bool,
    risesInShadow: PropTypes.bool,
  }),
  scoreIndex: PropTypes.object,
  slotIndex: PropTypes.object,
  scoresKnown: PropTypes.bool,
  ratingKnown: PropTypes.bool,
  ratingRetrying: PropTypes.bool,
  /**
   * The place lies outside the reader's sub-regions (the server's served list; sub-regions-plan S5a-3): the
   * unrated verdict slot says so instead of "Not rated" or "Not scored yet". False for everyone else.
   */
  outsidePicks: PropTypes.bool,
  /**
   * The selected window card's served pick ({@code card.pick}; null for a Lite reader, an away origin that scoped it
   * out, a night or a past window). When it names THIS place the body carries "Why it's the best bet".
   */
  pick: PropTypes.shape({
    kind: PropTypes.oneOf(['best', 'also']),
    locationId: PropTypes.oneOfType([PropTypes.number, PropTypes.string]),
    locationName: PropTypes.string,
  }),
  regionGlossIndex: PropTypes.object,
  evRows: PropTypes.array,
  astroConditionsByDate: PropTypes.instanceOf(Map),
  auroraResultsByDate: PropTypes.instanceOf(Map),
  pendingNightRowIds: PropTypes.instanceOf(Set),
  /** A hide's served hourly comfort rows for the active window's date — see the JSDoc above. */
  hourlyRows: PropTypes.arrayOf(PropTypes.object),
  /** A wildlife hide's card when the tab has no map event at all — see the JSDoc above. */
  dayMode: PropTypes.bool,
  /** The instant "the rest of today" is measured from — tests inject it; see the JSDoc above. */
  now: PropTypes.instanceOf(Date),
  onSelectEv: PropTypes.func,
  onOpenSheet: PropTypes.func,
  onOpenInPlan: PropTypes.func,
  onClose: PropTypes.func,
  /** The reader's role — read only by the rating block; see the JSDoc above. */
  userRole: PropTypes.string,
  /** The served alert level for this place on the aurora night on screen — see the JSDoc above. */
  auroraAlertLevel: PropTypes.string,
  /** True on a travel day — see the JSDoc above. */
  travelDay: PropTypes.bool,
  /** The High-water row's lead copy (`bigSeasCopy().lead`); drawn on that row only, null elsewhere. */
  highWaterLead: PropTypes.string,
  /** `useOutcomeRatings`'s return value, or null — see the JSDoc above. */
  ratings: PropTypes.shape({
    loaded: PropTypes.bool,
    covers: PropTypes.func,
    mine: PropTypes.instanceOf(Map),
    saving: PropTypes.instanceOf(Set),
    saveError: PropTypes.instanceOf(Set),
    rate: PropTypes.func,
    clearSaveError: PropTypes.func,
  }),
};

MapPlaceBody.propTypes = {
  ...placeCardPropTypes,
  variant: PropTypes.oneOf(['panel', 'card']).isRequired,
  state: PropTypes.object.isRequired,
  isDay: PropTypes.bool,
  closeRef: PropTypes.shape({ current: PropTypes.any }),
  /** Given the named blocks, draws them (the phone sheet); absent, they are drawn in the panel's order. */
  arrange: PropTypes.func,
};
