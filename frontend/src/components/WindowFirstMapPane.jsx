import React, { useMemo, useRef } from 'react';
import PropTypes from 'prop-types';
import MapView from './MapView.jsx';
import { useWindowFirstBriefing } from '../context/WindowFirstBriefingContext.jsx';
import { useMapList } from '../context/MapListContext.jsx';
import { useBriefingIndexes } from '../hooks/useBriefingIndexes.js';
import { usePaneAsk } from '../hooks/usePaneAsk.js';
import { usePaneHeat } from '../hooks/usePaneHeat.js';
import { usePanePast } from '../hooks/usePanePast.js';
import { usePaneBox, usePaneInFront } from '../hooks/usePaneVisibility.js';
import withDefaults from '../utils/withDefaults.js';
// Last, so `leaflet.css` (imported by `MapView`) stays ahead of the map's own rules.
import '../map.css';

/** Stable empty list: no older days fetched. The `loadedPastDays` prop's default, so an absent prop keeps one identity. */
const NO_LOADED_DAYS = Object.freeze([]);

/**
 * What each prop takes when it is absent. {@code homeCoords} has none (see its PropTypes note), and neither have
 * {@code briefingScores} and {@code seasonalFeatures}: they reach `MapView` absent, whose own defaults fill each with
 * one steady value (`map/mapViewDefaults.js`).
 */
const PANE_DEFAULTS = Object.freeze({
  dateChoice: null,
  handoff: null,
  autoEventType: null,
  findPick: null,
  findOpen: false,
  mapTideMode: 'auto',
  saveTideMode: null,
  onOpenSettings: null,
  onLoadOlderDay: null,
  olderDayLoading: null,
  loadedPastDays: NO_LOADED_DAYS,
  emptyPastDays: NO_LOADED_DAYS,
});

/**
 * The window-first arm's Map tab: the full map, in the shell's slotted panel.
 *
 * <h2>The tab is the cheap half; the pane is the work</h2>
 *
 * <p>P15a's slot mechanism already grows a Map tab the moment {@code App} hands the shell a
 * {@code mapPane}, and nothing about the tab bar changes here. What this component exists to settle
 * is the three things a slotted map needs that a slotted {@code ManageView} did not: its own date
 * horizon, a way to hear that its container moved, and — the one review had to find — a rule about
 * which handoffs a pane that is <em>not on screen</em> is allowed to act on.
 *
 * <h2>The horizon question now lives inside {@code MapView}'s window control</h2>
 *
 * <p>Before map-tab-v2-plan.md §3 P6, this pane mounted its own {@code DateStrip} beside
 * {@code MapView} because the two had different domains: the rail's is up to eight briefing events (today to T+3),
 * while the map's is every date with a sunrise or sunset row ({@code colourForecastDates}). P6 folded that browsing job
 * into {@code MapView}'s single window control (`utils/mapEvents.js`'s D-13 rows), so this pane's
 * only remaining job on that front is handing down the full domain as {@code forecastDates} — the
 * same list {@code DateStrip} used to receive as {@code dates}.
 *
 * <p>The selection itself is still <b>not</b> owned here. It is {@code App}'s existing
 * {@code selectedDate} — the single source of truth for which day the map is showing, shared with
 * the standalone Map tab so the two can never disagree about it. {@code MapView} forwards a picked
 * window's date back through {@code onSelectDate} only when {@code App} will take it — the date is
 * in {@code forecastDates} and its window or night is not over ({@code mapEvents.isForwardableRow});
 * any other night row selects locally instead (plan §3 P6's EV-ownership paragraph).
 *
 * <h2>Leaflet has to be told the panel came back</h2>
 *
 * <p>The shell hides a deselected panel with {@code display: none} rather than unmounting it — that
 * is deliberate (P15a), because unmounting would refire the pane's fetches on every visit. But
 * Leaflet caches its container's size and recomputes only on {@code invalidateSize}, so a viewport
 * change while the reader is on another tab leaves it holding a size the container no longer has,
 * and the map paints grey on return. <b>A phone rotating is the ordinary case</b>, not a corner one.
 *
 * <p>A {@code ResizeObserver} rather than a reveal callback from the shell: the shell would have to
 * learn that one of its panes cares about being shown, and it would still miss a resize that happens
 * while the panel is visible. Observing the box answers both — and the reveal comes free, because
 * the panel's box goes from zero to real and that transition is an observation like any other.
 *
 * <p>The <b>hide</b> is the one that has to be ignored. It reports 0×0, and {@code invalidateSize}
 * against a 0×0 container makes Leaflet cache that size and prune its tiles, so the map the reader
 * comes back to is blank until the next poll corrects it. Skipping the zero box leaves Leaflet's
 * state untouched while it is away, which is what makes the return instant rather than merely
 * eventually right.
 *
 * <h2>A hidden pane must not act on a handoff nobody sent it</h2>
 *
 * <p>⚠️ The sharpest thing here, found by review and reproduced at 390px. Because the shell keeps
 * this pane mounted, its {@code MapView} is alive for the rest of the session after one visit - so
 * a handoff that changes while the pane is hidden would be answered by a map that is not on screen.
 * On a phone {@code MapView} used to answer a location handoff with a {@code BottomSheet}, a
 * {@code createPortal(…, document.body)} at {@code z-index: 10000} that {@code display: none} on the
 * panel cannot suppress. Hence {@code handoff} here is set only when the reader explicitly asks to
 * be taken to this tab (a door), never by state that changes while the tab is hidden. The general
 * rule, worth carrying to the next slotted pane: <b>a pane that is never unmounted must not be wired
 * to state that changes while it is hidden</b>, unless acting on it while hidden is genuinely what
 * you want.
 *
 * @param {object}   props
 * @param {Array}    props.locations       the enabled locations the map draws
 * @param {string[]} props.dates           every date with a sunrise or sunset forecast (`colourForecastDates` — NOT hourly-only dates)
 * @param {string}   props.selectedDate    the date the map is showing
 * @param {number}   [props.dateChoice]    how many times something has chosen that date (the clock moving it is not)
 * @param {Function} props.onSelectDate    hands a new date back to {@code App}
 * @param {object}   [props.handoff]       a handoff the reader ASKED to land on (a door), which this
 *                                         pane must not act on while it is hidden
 * @param {?object}  [props.findPick]      a place or region the reader picked in Find on this tab
 *                                         ({@code {kind: 'location'|'region'|'area', id?, ids?, name, nonce}}), which
 *                                         {@code MapView} applies once per nonce while the pane is shown
 * @param {boolean}  [props.findOpen]      whether Find is open, so the map closes its menus
 * @param {string}   [props.autoEventType] the auto-selected event type
 * @param {Map}      [props.briefingScores]
 * @param {Array}    [props.seasonalFeatures]
 * @param {object}   [props.homeCoords]    the home; null with no postcode, `undefined` while not
 *                                         known — no default, see its PropTypes note
 * @param {'auto'|'always'|'off'} [props.mapTideMode] the caller's persisted Map tab tide mode
 *                                         (map-mobile-sheet-plan.md M4) — forwarded to `MapView`.
 *                                         Unread by
 *                                         any UI until M5; wired and tested here only.
 * @param {Function} [props.saveTideMode] `App.jsx`'s `useReaderSettings().saveTideMode` — the
 *                                         serialised save action, forwarded straight through
 *                                         alongside `mapTideMode`. Also unread until M5.
 * @param {Function} [props.onOpenSettings]
 */
export default function WindowFirstMapPane(props) {
  const {
    locations, dates, selectedDate, dateChoice, onSelectDate, handoff, autoEventType, findPick, findOpen,
    briefingScores, seasonalFeatures, homeCoords, mapTideMode, saveTideMode, onOpenSettings, onLoadOlderDay,
    olderDayLoading, loadedPastDays, emptyPastDays, interests,
  } = withDefaults(props, PANE_DEFAULTS);
  const wrapRef = useRef(null);
  const inFront = usePaneInFront(wrapRef);
  const plan = useWindowFirstBriefing();
  const {
    reachById, todayStr, origin, scoreRows, scoresLoaded, briefing, regions, tideLocked, driveLocked,
    reachLens = null, reachVerdicts = null, reachMeasured, windowCards = null, baseLight = null,
  } = plan;
  const { days, bigSeas, hotTopics } = briefing ?? {};
  /**
   * The Plan's window cards by {@code windowKey}, for the Map's "Best bet · why" and List (glance-to-map-plan.md G1):
   * the SAME live cards the Plan tab draws, so the Map can never describe a window differently. Null with no cards.
   * The Map's reason for the best place is the PLACE's own why under the region gloss (Fell F5g, an owner decision),
   * not the card's headline; the card here supplies only the served pick (which place, which region).
   */
  const windowCardsByKey = useMemo(
    () => (Array.isArray(windowCards) && windowCards.length > 0
      ? new Map(windowCards.map((card) => [card.key, card])) : null),
    [windowCards],
  );
  /** The shell's List door ({@code MapListContext}); null with no shell, which draws no List control. */
  const mapList = useMapList();
  const {
    askPicks, askSelectedRank, onSelectAskPick, askWindow, askAnswerId, onAskContext, askOffered, askPhase,
  } = usePaneAsk(regions);
  /**
   * A STRUCTURED handoff (doors D2, `plan-to-map-doors-plan.md` §3 D2 task 2) - it arrives as
   * `App.jsx`'s `mapTabHandoff` and names its `source`. Forwarded to `MapView` as ONE `planHandoff`
   * prop. (Until overlay convergence C5 the same channel also carried the overlay hatch's source-less
   * payload on five per-field `handoff*` props; both are gone, so a payload with no `source` is
   * simply not a handoff and is dropped.)
   *
   * <p>⚠️ <b>TWO sources ride it, and the prop's name only covers one of them.</b> `'plan'` is a
   * door (the reader is arriving from the Plan tab, carrying its lens); `'map'` is a door pressed
   * while the map is already on screen (the aurora banner), which moves the window and
   * the selection and nothing else. `MapView` branches on `source` for the lens/scope/camera block
   * and for the landing strip. They share this channel because the effect behind it treats the handed-over event as an
   * EXPLICIT selection (`setUserHasOverriddenEvent(true)`), so `autoEventType` cannot replace the
   * window a tick later.
   */
  const isStructuredHandoff = handoff?.source === 'plan' || handoff?.source === 'map';
  const planHandoff = isStructuredHandoff ? handoff : null;

  const {
    scoreIndex, slotIndex, regionGlossIndex, regionBestIndex, regionVerdictIndex, reachScope, shapedLeadIndex,
    tideAlignmentIndex, eclipseIndex, tideByWindow,
  } = useBriefingIndexes({
    scoreRows, days, driveLocked, reachLens, reachVerdicts,
  });
  const {
    pastSolarWindows, rewound, outcomeRatings, ratedCounts, canLoadOlder, nextOlderDate, emptyOlderDayDate,
  } = usePanePast({
    locations, dates, todayStr, loadedPastDays, emptyPastDays, onLoadOlderDay,
  });
  const heat = usePaneHeat(plan, { locations, pastSolarWindows, tideByWindow });
  // Read last, as the observer it sets up is the last of the pane's effects.
  const { resizeNonce, panelShown } = usePaneBox(wrapRef);
  /**
   * Whether the reader can see this pane: its panel shown ({@code usePaneBox}), the page in front and no
   * dialog over it ({@code usePaneInFront}). `MapView` gates its status region on: the region has to be empty
   * whenever the reader cannot perceive it, and fill — a change, which is what a live region
   * announces — when they can. Each layer that can hide it was a review finding on #848 or its
   * follow-up:
   * <ul>
   *   <li><b>The shell's panel</b> (Codex). Kept mounted under a `hidden` panel, the map went on
   *       retrying a failed night; a failure while the reader was on another app tab filled the
   *       region outside the accessibility tree, and coming back, which only removes `hidden`,
   *       announced nothing. The observer reports the reveal only once the panel is laid out, so the
   *       region is back in the tree before it fills.</li>
   *   <li><b>The document</b> (Codex, post-merge). With the whole browser tab in the background the
   *       panel keeps its box, and the region filled while the screen reader was presenting another
   *       tab — still in the page's tree, but unheard — to be found already full on the return.</li>
   *   <li><b>The window's focus</b> (review R2). A visible window with another app raised over it —
   *       side by side, a second monitor — keeps `visibilityState` at `'visible'`, but the screen
   *       reader is presenting the other app; and the return fires `focus`, not
   *       `visibilitychange`. The cost, accepted: a trip to the browser's own chrome (the address
   *       bar) blurs the window too, so a failure still on screen is announced again on the way
   *       back.</li>
   *   <li><b>A foreign dialog over the pane</b> ({@code usePaneInFront} — the sheet peek
   *       or settings). Neither closes this tab nor leaves the pane `inert` behind it, so without
   *       this term a failure filled the region while the reader was looking at the dialog instead,
   *       to be found already full — or never found at all, in an engine that prunes the pane from
   *       the tree while the dialog stands — once it closes.</li>
   * </ul>
   */
  const paneVisible = panelShown && inFront;

  return (
    // `flex-1 min-h-0` (map-tab-v2-plan.md §3 P7's full-frame owner #4): this wrapper sits inside
    // the shell's `.wf-body.wf-body--map` panel, which `App.jsx`'s flex-column recast
    // (`isMapTabActive`) gives real, laid-out height rather than a computed one — without these
    // two classes this wrapper would take only its content's natural height and leave that space
    // empty below `MapView`'s own `flex:1` map container.
    <div ref={wrapRef} data-testid="window-first-map-pane" className="flex flex-col flex-1 min-h-0 gap-2.5">
      <MapView
        // The window control's own handler now — no separate strip to keep in step with it (P6
        // deleted `DateStrip`; see that component's former mount here for the pre-P6 shape).
        onSelectDate={onSelectDate}
        locations={locations}
        // The served nights (one fetch, shared with This week) and the reader's night interests.
        nights={plan.nights}
        interests={interests}
        date={selectedDate}
        dateChoice={dateChoice}
        // The map's own full browsable domain (map-tab-v2-plan.md §3 P6, decision D-13) — every
        // date `GET /api/forecast` returned, not just the briefing's ~3-day render. `utils/
        // mapEvents.js` uses this both to add unscored solar rows beyond the briefing horizon and
        // to decide whether a picked EV row's date may be forwarded via `onSelectDate` at all.
        forecastDates={dates}
        // The past windows the forecast list holds rows for (outcome-rating-plan.md §2 #2) — what
        // lets the window control step back onto a window the briefing has already withdrawn.
        pastSolarWindows={pastSolarWindows}
        // The older-day fetch (outcome-rating-plan.md §2 #2, O3b): the next day to ask for, and the
        // loader `App` owns (`useForecasts.loadOlderDay`).
        canLoadOlder={canLoadOlder}
        olderDayDate={nextOlderDate}
        emptyOlderDayDate={emptyOlderDayDate}
        olderDayLoading={olderDayLoading}
        onLoadOlderDay={onLoadOlderDay}
        autoEventType={autoEventType}
        // A structured handoff - the ONE prop a handoff reaches `MapView` through (overlay
        // convergence C5 deleted the legacy per-field `handoff*` props with the overlay's hatch).
        planHandoff={planHandoff}
        // Find's place or region pick, and whether Find is open (find-and-favourites-plan.md F1). Its own
        // channel, never `planHandoff`: a Find pick carries no window and no lens, so it leaves the reader's own.
        findPick={findPick}
        findOpen={findOpen}
        briefingScores={briefingScores}
        seasonalFeatures={seasonalFeatures}
        homeCoords={homeCoords}
        // The origin in force (D1, plan-to-map-doors-plan.md §3) — the context's live value, so
        // this mount can never disagree with the Plan cards about where the reader is planning
        // from. Gates the tab's home geography (HOME marker, reach rings, ring labels, the legend's
        // rings toggle) onto home-only inside `MapView`.
        origin={origin}
        // Unread by any UI until M5 (map-mobile-sheet-plan.md) — wired and tested in this phase so
        // M5 needs no new plumbing of its own.
        mapTideMode={mapTideMode}
        saveTideMode={saveTideMode}
        onOpenSettings={onOpenSettings}
        resizeNonce={resizeNonce}
        paneVisible={paneVisible}
        heat={heat}
        scoreIndex={scoreIndex}
        slotIndex={slotIndex}
        scoresKnown={scoresLoaded}
        regionGlossIndex={regionGlossIndex}
        regionBestIndex={regionBestIndex}
        regionVerdictIndex={regionVerdictIndex}
        shapedLeadIndex={shapedLeadIndex}
        tideAlignmentIndex={tideAlignmentIndex}
        // The served big-seas days (big-seas plan F1) — `undefined` when none qualifies, so
        // `MapView`'s stable empty default applies.
        bigSeas={bigSeas}
        // The served hot topics (hot-topics-by-day-plan M1) - the chips' and rings' source, joined to
        // windows by the SAME index Plan and Coming up read.
        hotTopics={hotTopics}
        eclipseIndex={eclipseIndex}
        reachById={reachById}
        askPicks={askPicks}
        askSelectedRank={askSelectedRank}
        onSelectAskPick={onSelectAskPick}
        askWindow={askWindow}
        askAnswerId={askAnswerId}
        onAskContext={onAskContext}
        askOffered={askOffered}
        tideLocked={tideLocked}
        driveLocked={driveLocked}
        reachLens={reachLens}
        reachMeasured={reachMeasured}
        reachScope={reachScope}
        askPhase={askPhase}
        panelShown={panelShown}
        outcomeRatings={rewound ? null : outcomeRatings}
        ratedCounts={ratedCounts}
        windowCardsByKey={windowCardsByKey}
        baseLight={baseLight}
        onOpenList={mapList?.openList ?? null}
      />
    </div>
  );
}

WindowFirstMapPane.propTypes = {
  locations: PropTypes.array,
  dates: PropTypes.arrayOf(PropTypes.string).isRequired,
  selectedDate: PropTypes.string,
  dateChoice: PropTypes.number,
  interests: PropTypes.shape({ nightSkyEvents: PropTypes.bool, darkSkyNights: PropTypes.bool }),
  onSelectDate: PropTypes.func.isRequired,
  findPick: PropTypes.shape({
    kind: PropTypes.oneOf(['location', 'region', 'area']).isRequired,
    id: PropTypes.oneOfType([PropTypes.number, PropTypes.string]),
    ids: PropTypes.arrayOf(PropTypes.number),
    name: PropTypes.string.isRequired,
    nonce: PropTypes.number.isRequired,
  }),
  findOpen: PropTypes.bool,
  handoff: PropTypes.shape({
    // 'plan' for a door handoff (D2), 'map' for the sheet footer pressed over the map.
    source: PropTypes.string,
    eventType: PropTypes.string,
    filterAction: PropTypes.string,
    darkSky: PropTypes.bool,
    locationName: PropTypes.string,
    region: PropTypes.string,
    minRating: PropTypes.number,
    limitMinutes: PropTypes.number,
    date: PropTypes.string,
    // Overlay convergence C1 - the structured door's extra fields; see `MapView`'s `planHandoff`.
    night: PropTypes.shape({ kind: PropTypes.oneOf(['aurora', 'astro']), date: PropTypes.string }),
    focusNames: PropTypes.arrayOf(PropTypes.string),
    focusPoints: PropTypes.arrayOf(PropTypes.arrayOf(PropTypes.number)),
    // A warning's places picked out on arrival (the warning lens); see `MapView`'s `planHandoff`.
    warnFilter: PropTypes.shape({
      warningId: PropTypes.string.isRequired,
      regionId: PropTypes.oneOfType([PropTypes.string, PropTypes.number]),
    }),
    title: PropTypes.string,
    caption: PropTypes.string,
    nonce: PropTypes.number,
  }),
  autoEventType: PropTypes.string,
  briefingScores: PropTypes.instanceOf(Map),
  seasonalFeatures: PropTypes.array,
  /**
   * The home: an object, `null` when no postcode is saved, or `undefined` while that is not known
   * (not answered yet, or the read failed). Deliberately no default — a `= null` would turn
   * "unknown" into "no postcode", and the ⌂ control answers that with a prompt to set one.
   */
  homeCoords: PropTypes.object,
  /**
   * The caller's persisted Map tab tide mode (map-mobile-sheet-plan.md M4) — forwarded to
   * `MapView`. Unread by any UI until M5.
   */
  mapTideMode: PropTypes.oneOf(['auto', 'always', 'off']),
  /** The serialised save action for `mapTideMode` — forwarded straight through. Unread until M5. */
  saveTideMode: PropTypes.func,
  onOpenSettings: PropTypes.func,
  /** {@code (date) => void}: fetches one older stored day (`useForecasts.loadOlderDay`). Null offers none. */
  onLoadOlderDay: PropTypes.func,
  /** The older day being fetched now, YYYY-MM-DD, or null. */
  olderDayLoading: PropTypes.string,
  /** The older days already fetched, empty ones included — they still count toward the T-4 floor. */
  loadedPastDays: PropTypes.arrayOf(PropTypes.string),
  /** The subset of {@code loadedPastDays} that came back with no rows (`useForecasts.emptyPastDays`). */
  emptyPastDays: PropTypes.arrayOf(PropTypes.string),
};
