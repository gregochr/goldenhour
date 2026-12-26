// From `heatGeometry`, NOT `heatField` — this is the whole reason that module exists. `heatField`
// statically imports `d3-geo`, and the pane is not behind the same `lazy()` boundary the layer is,
// so importing a bounding-box helper from there fetched a 24 KB projection chunk the moment the Map
// tab opened, before any field existed, for arithmetic that is four `Math.min` calls.
import { latLngBounds } from './heatGeometry.js';
import { confidenceScalar, daysOut, resolveConfidence } from './confidenceUtils.js';
import {
  buildHeatPointSets, buildHeatSpots, buildHeatWindowStates, forecastScoreRows,
} from './heatSpots.js';
import { pastWindowBest } from './mapEvents.js';
import { regionPickSummaries } from './pickGeography.js';
import { isShaped } from './pickScope.js';
import { beyondRegions } from './planningArea.js';
import { scopeSpots } from './planOrigin.js';
import { windowKey } from './windowKeys.js';

/**
 * The framing pad, in degrees of latitude — the bundle's own figure (`map-tab.js`), and the same
 * one the opening `fitBounds` and the area toggle both use so the two cannot drift apart.
 */
const FRAME_PAD_DEG = 0.12;

/** Stable empty window states: scores not (yet) loaded, so no served window has anything to say. */
const NO_WINDOW_STATES = new Map();

/**
 * The past-window heat when there is none (O3c). One shared value, so a pane with no past window
 * keeps the identity of everything built from it — `MapView` is `React.memo`, and a fresh empty
 * `Map` per call would rebuild the `heat` prop on every re-render of a pane that has nothing to add.
 */
const NO_PAST_HEAT = Object.freeze({ windows: [], pointSets: new Map(), windowStates: new Map() });

/**
 * The camera box of the places the served {@code allowedLocationIds} names, or null for an unshaped body or
 * when none of them is on the roster. A selection by the served list, never a client membership rule.
 *
 * @param {Array<{id: *, lat: number, lng: number}>} spots the roster's heat spots
 * @param {?Array<*>} allowedIds the briefing's served {@code allowedLocationIds}
 * @returns {?object} the {@code latLngBounds} box, or null
 */
function allowedBoundsOf(spots, allowedIds) {
  if (!isShaped(allowedIds)) return null;
  const allowed = new Set(allowedIds);
  const own = spots.filter((spot) => spot.id != null && allowed.has(spot.id));
  return own.length > 0 ? latLngBounds(own, FRAME_PAD_DEG) : null;
}

/**
 * Moves when the READER changes what the area is (their origin, saved home, recalculated drive times or sub-region
 * picks), never when data merely lands: the map's camera refits for the first and not always the second.
 */
function framingMarkOf(origin, homeSettingsVersion, driveTimesVersion, allowedIds) {
  return [origin?.id ?? 'home', homeSettingsVersion, driveTimesVersion, allowedIds?.join(',') ?? ''].join('|');
}

/** The place states per served window, or none until the scores have SUCCESSFULLY loaded. */
export function buildServedWindowStates(scoresLoaded, heatSpots, upcomingEvents) {
  return scoresLoaded ? buildHeatWindowStates(heatSpots, upcomingEvents) : NO_WINDOW_STATES;
}

  /**
   * The heat field for the PAST windows (outcome-rating-plan.md §2 #3, O3c) — built HERE, in the
   * pane, and never in the briefing context. {@code WindowFirstBriefingContext} joins its heat spots
   * over the SAME {@code upcomingEvents} that build the Plan's cards, rows and region series, so
   * extending that list would put past windows into the Plan matrix, which the spec forbids.
   *
   * <p>Three things come out: a past-only spot catalogue (the roster joined over the past windows
   * alone), its keyed point sets, and one {@code heat.windows} entry per window. ⚠️ The score rows
   * are drawn from {@code forecastsByDate} ONLY ({@link forecastScoreRows}), never from
   * {@code scoreRows}: the scores endpoint serves the latest result for a slot, which for a passed
   * slot may postdate the event, while the forecast rows for a passed slot are served as of it (once
   * the as-of-event resolver, plan §2 #4, lands) — the chips and the callout already read them alone
   * on a past window, and the field must agree.
   *
   * <p>A window the briefing still SERVES (a strip card with the same key) is left to the briefing's
   * own entry and point set: a served and a past entry for one key would let the field read the
   * wrong ratings. Every entry carries {@code past: true}, which {@code buildMapEvents},
   * {@code solarRowPredicate} and {@code useMapDates}' {@code activeWindowPast} all read as "NOT served"
   * — without it each past window would turn into an unlabelled served row. The entries are built for
   * every unserved window with rows, today's not-yet-elapsed one included (that is a D-13 filler
   * until it elapses): the elapsed test needs the app clock, which a data-keyed memo cannot follow,
   * so {@code MapView}'s {@code heatWindow} withholds a {@code past} entry unless its own per-render
   * {@code activeWindowPast} agrees. So {@code heat.windows.filter((w) => w.past)} does NOT mean
   * "windows that are over": for today it can name one that has not yet elapsed. A reader that needs
   * that must ask {@code isPastSolarWindow} (or the EV row's {@code past}), never this list. These
   * entries also carry only the fields the field and the colour key read (no label, time, badges,
   * tide or {@code confidenceTier}); the past EV row ({@code mapEvents.pastSolarRow}) carries the rest.
   *
   * <p>The kernel's haze reads the inferred confidence cap ({@code medium}): a past window carries no
   * served confidence (plan §4 #5). {@code bestRating} is {@link pastWindowBest}, a client max over
   * the PAINTED points — the new named member of the licensed Map-tab class.
   */
export function buildPastHeat({
  heatStripCards, pastSolarWindows, locations, todayStr, allowedLocationIds,
}) {
  const served = new Set(heatStripCards.map((card) => card.key));
  const events = pastSolarWindows
    .filter((w) => !served.has(windowKey(w.date, w.targetType)))
    .map(({ date, targetType }) => ({ date, targetType }));
  if (events.length === 0) return NO_PAST_HEAT;
  const spots = buildHeatSpots(
    locations, forecastScoreRows(locations, events), events,
    isShaped(allowedLocationIds) ? new Set(allowedLocationIds) : null,
  );
  return {
    windows: events.map(({ date, targetType }, index) => {
      const confidenceTier = resolveConfidence({ confidence: null }, daysOut(date, todayStr));
      return {
        key: windowKey(date, targetType),
        date,
        targetType,
        past: true,
        bestRating: pastWindowBest(spots, index),
        confidence: null,
        conf: confidenceScalar(confidenceTier),
      };
    }),
    pointSets: buildHeatPointSets(spots, events),
    windowStates: buildHeatWindowStates(spots, events),
  };
}

/** The picks a shaped briefing body names, and what the map frames and counts from them. */
function picksOf(heatSpots, allowedLocationIds) {
  const shaped = isShaped(allowedLocationIds);
  return {
    // The briefing body was shaped by the reader's sub-region picks (S5a): `Array.isArray` of the
    // served `allowedLocationIds`, an empty array included. Never the role.
    shaped,
    // How many places the picks cover, as the server counted them (the legend's {n}); null unshaped.
    allowedCount: shaped ? allowedLocationIds.length : null,
    // The served list itself, for the callout's one question "is this place outside the picks" (the sheet asks it
    // of the same list through `isOutsidePicks`); null unshaped.
    allowedIds: shaped ? allowedLocationIds : null,
    // The picks across each region (S5a-2): sub-regions held, places outside, and the sub-regions a region
    // has, counted over the served ids and each place's served sub-region. Null for an unshaped body.
    regionPicks: regionPickSummaries(heatSpots, allowedLocationIds),
    // The box of the places the picks cover, for the scope segment's "Your sub-regions" (camera only). Null
    // when none of them can be framed; read by `MapView` for a shaped body only.
    allowedBounds: allowedBoundsOf(heatSpots, allowedLocationIds),
  };
}

/**
 * One served window as the Map reads it: the strip card's own fields, its confidence resolved once.
 *
 * @param {object} card one of the briefing's heat-strip cards
 * @param {string} todayStr the UK civil today
 * @returns {object}
 */
function servedWindow(card, todayStr) {
  // One resolution, two readers: the kernel's haze (`conf`, a scalar) and the window
  // control's EV rows (`confidenceTier`, the tier string `utils/mapEvents.js` carries
  // straight through via `resolveConfidence`'s own fail-soft precedence — see that
  // module's `solarRow`). A second call here would risk the two silently drifting if
  // either read a different confidence shape in future.
  // The card's own confidence: while the Plan wears a scoped headline (reach-scoped-card-plan R2) that is the
  // drive tier's, and the Map follows the same tier (R3), so the haze and the pill describe the same places.
  const confidenceTier = resolveConfidence(
    { confidence: card.confidence },
    daysOut(card.date, todayStr),
  );
  return {
    key: card.key,
    date: card.date,
    targetType: card.targetType,
    label: card.label,
    time: card.time,
    // The payload's own "is anything here rated", carried so the toolbar's unscored note
    // asks the same question the Plan tab's thumbnail does — off the same field, from the
    // same descriptor. Never the point set: `WindowFirstHeatStrip` records what that cost.
    bestRating: card.bestRating,
    // The haze and the card's own badge decay by one number (plan D3). Resolved through
    // the fail-soft path rather than read raw, so a legacy cached payload with no tier
    // degrades to the horizon's inferred one instead of painting at full confidence.
    conf: confidenceScalar(confidenceTier),
    // map-tab-v2-plan.md §3 P6 — the window control's EV rows read this directly rather
    // than re-resolving it a second time from a raw `card.confidence` they would otherwise
    // have to be handed instead.
    confidenceTier,
    // The payload's own topic badges for this window, unfiltered — the window control's
    // dropdown draws its topic icons straight from these, the same list the matrix draws
    // its own badge row from (`WindowFirstHeatStrip`).
    badges: card.badges,
    // Whether this window is a TRAVEL day (map-landing-plan.md §3 L4). `buildHeatStripCards`
    // publishes every window the strip must show, away days included, and without this the
    // "next two windows" heading read "Tomorrow — sunrise or sunset?" over two days the reader
    // is not there for, while the Plan matrix drew the same two cards as Away.
    away: card.away,
    // ── map-landing-plan.md §3 L1: the served pick ───────────────────────────────────
    // The forecast's own Best bet / Also good for this window: `'best'`, `'also'`, or null.
    // Server-owned — the design bundle's client rank formula is deliberately not built
    // (map-landing-plan.md §4 #2) — and already withheld by `buildWindowCards` when the pick
    // names a region an away origin has scoped away.
    //
    // ⚠️ `pickKind`, not `pick`. This mapper folds `heatStripCards`, and
    // `windowFirstStrip.buildHeatStripCards` deliberately narrows the served `Pick` record to
    // its kind alone. Reading `card.pick` here compiles, lints, passes a suite and is
    // `undefined` on every window forever — the first cut of this phase did exactly that, and
    // an adversarial review caught it. The kind is all the medallion needs: L2's chip reads
    // BEST BET / ALSO GOOD.
    //
    // ⚠️ An earlier revision of this comment added "and L4's line takes its region from the
    // window's own verdict". That was false about the shipped card — the quiet line names no
    // region at all (map-landing-plan.md §4 #17) — and worse as advice: the pick is
    // ROSTER-WIDE and the window's verdict is narrowed to the reader's scope segment, so
    // building it that way would print "Best bet · Northumberland" for a pick that is in
    // Cornwall. If the line ever names a region it must be `win.pick.regionName`, the pick's
    // own, which `buildHeatStripCards` currently drops.
    // The card's pick, which follows the active drive tier while the Plan wears a scoped headline (R3).
    pickKind: card.pickKind,
    // The region the pick NAMES (map-landing-plan.md §3 L6). The pill and the window panel
    // need only the kind — their subject is the window — but the region panel's header is
    // about one region, and a medallion there has to know whether it is that one.
    pickRegion: card.pickRegion,
    // The served `BriefingWindowTide`, folded straight off the card (tide-window-plan.md T6)
    // — `mapEvents.js#solarRow` reads THIS field as `served.tide` and forwards it verbatim
    // onto the EV row `MapView`'s tide strip consumes. Without this the chain from
    // `GET /api/briefing`'s real `window.tide` to the map breaks silently: every earlier link
    // (`buildWindowCards`, `buildHeatStripCards`) already carries it, so a missing copy HERE
    // is invisible to any test that stubs `heat.windows` directly rather than building it
    // through the real fold — exactly how this gap first shipped and was only caught in
    // browser verification against a live payload.
    tide: card.tide ?? null,
    // ⚠️ **The verdict is NOT forwarded, and that is the phase's central decision.**
    // `card.verdict` is the Plan tab's answer: the whole roster's top region (or the origin's
    // region when planning from one). The MAP's verdict has to move with the map's own scope
    // segment — "My area" versus "Everywhere" — because the design's first rule is that scope
    // moves the verdict and reader filters do not. Forwarding the card's word as well would
    // put two answers for one window on one pill, disagreeing by default (`heatArea` starts
    // true), and three later phases would each pick one. So there is exactly one verdict
    // channel on this tab: `utils/mapVerdict.js`, read in `MapView` off the scope pool. Under a
    // finite drive tier it reads one more SERVED input, the tier's per-region verdicts
    // (the pane's `reachScope`, reach-scoped-card-plan R3); still one channel, still a selection
    // among served words, never a second answer shipped beside it.
    // Agreement with the Plan tab is proven by test at whole-catalogue scope
    // (map-landing-plan.md check 8) and at every tier, both origins, not by shipping the same
    // value twice.
  };
}

/** The served entries, with the past ones added when there are any, else the served Map itself. */
function withPast(served, past) {
  return past.size === 0 ? served : new Map([...served, ...past]);
}

/**
 * The heat field's opt-in: everything `MapView` needs to draw and frame it.
 *
 * <p><b>Why the pane and not `MapView`.</b> Everything below either reads the window-first
 * provider or imports the kernel, and `MapView` is shared with the standalone Map tab — a static
 * `heatField.js` import there would put `d3-geo` on the network for a tab that has no use for it.
 * The pane already sits behind a `lazy()` boundary, so the weight lands where the feature does.
 *
 * <p><b>The third framing site, and deliberately the cheapest one.</b> P3 recorded that
 * `areaSpots → bbox → thumbAspect` is derived in two components and that P7 wants it lifted onto
 * the shell's `field` prop. This host needs the area SPOT SET and a lat/lng box; it needs no
 * projection and no aspect, because Leaflet owns both. So the lift P7 has to make is still the
 * same two components' worth of work — this one consumes `areaSpots` and stops.
 *
 * @param {object} inputs the served briefing values and what the pane built from them
 * @returns {object} the `heat` prop
 */
export function buildPaneHeat({
  heatSpots, heatPointSets, servedWindowStates, heatStripCards, pastHeat, tideByWindow, reachById, homePlace,
  todayStr, origin, effectiveReachById, allowedLocationIds, homeSettingsVersion, driveTimesVersion,
}) {
  // Scope, not area: the planning area at home and the origin's own region when away, so the
  // Map tab opens on the same frame the Plan tab's thumbnails have just re-drawn to. Both read
  // the one module for exactly that reason.
  const framed = scopeSpots(heatSpots, reachById, origin);
  // `homePlace` is what `planningArea` needs to have measured anything at all: with no postcode
  // saved, `reachById` is empty, every region is unmeasured-and-therefore-in, and `framed` is the
  // whole catalogue. The segment is then two identical states, which D6 says must not be drawn.
  // An away origin always narrows, so the segment is drawn whether or not a postcode is saved —
  // and its "My area" half then means "where you are planning from", which is what the origin
  // chip beside it says.
  const hasHome = (Boolean(homePlace) || Boolean(origin))
    && framed.length > 0 && framed.length < heatSpots.length;
  return {
    enabled: heatSpots.length > 0,
    hasHome,
    framingMark: framingMarkOf(origin, homeSettingsVersion, driveTimesVersion, allowedLocationIds),
    ...picksOf(heatSpots, allowedLocationIds),
    spots: heatSpots,
    areaSpots: framed,
    // The briefing's own point sets, plus the PAST windows' (`pastHeat`, built above and never in
    // the context). With no past window the provider's Map is handed through untouched, so its
    // identity is the provider's and a test can pin that the pane added nothing.
    // Each window's place states and unrated points (thin-sample plan F4): the "not rated yet" hatch
    // and the pill's rated count read them. Same keys as `pointsByKey`, same two sources.
    windowStates: withPast(servedWindowStates, pastHeat.windowStates),
    pointsByKey: withPast(heatPointSets, pastHeat.pointSets),
    // The briefing's served tide for EVERY window it carries, rendered or not — lent to the
    // Map tab's D-13 filler rows (`mapEvents.solarRow`), which would otherwise lose the strip.
    tideByWindow,
    // Every rendered window, away days included, so the selector's windows are the strip's windows — one
    // shape of the week. An away window simply has no points and paints nothing, which is the
    // same answer the Plan tab's thumbnail gives it.
    //
    // Then the PAST windows, each flagged `past: true` (`pastHeat`'s doc says why that flag is
    // load-bearing): appended after the served windows, never interleaved, so the leading served windows stay
    // the strip's own.
    windows: [...heatStripCards.map((card) => servedWindow(card, todayStr)), ...pastHeat.windows],
    areaBounds: framed.length > 0 ? latLngBounds(framed, FRAME_PAD_DEG) : null,
    catalogueBounds: heatSpots.length > 0 ? latLngBounds(heatSpots, FRAME_PAD_DEG) : null,
    // ⚠️ Only while away. `MapView` fetches the per-user drive times itself and the standalone
    // Map tab depends on that; handing it a map at home would be a second source of the same
    // numbers. Away it is an overwrite, so this tab's pin popups and its drive-time filter
    // measure from the same base the Plan tab's cards do — §4.8's "drive figures switch" is not
    // scoped to one tab.
    driveOverrideById: origin ? effectiveReachById : undefined,
    // "My area" is false under an away origin: the frame is the region being planned from.
    areaLabel: origin ? `Around ${origin.baseName}` : undefined,
    /**
     * The counts footer's "Beyond {@code N}h: …" second line (map-tab-v2-plan.md §3 P7,
     * README §9) — `planningArea.beyondRegions`, the SAME test `scopeSpots`/`areaRegions` used
     * to build `framed` above, so the footer can never name a region the scope itself already
     * disagrees about. Home-only: an away origin's scope is a single named region
     * (`scopeRegions` returns `[origin.name]` for it), and "beyond your area" has no meaning
     * once the area IS one place — the same reasoning that keeps `regionDriveMinutes` on the
     * per-user `reachById` rather than the away `effectiveReachById` here.
     */
    beyondRegionNames: origin ? [] : beyondRegions(heatSpots, reachById),
  };
}
