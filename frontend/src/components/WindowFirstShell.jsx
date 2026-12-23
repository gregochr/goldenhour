import React from 'react';
import OperationsScreen from './OperationsScreen.jsx';
import withDefaults from '../utils/withDefaults.js';
import { AskPlaceSlotContext } from '../context/AskPlaceSlotContext.jsx';
import { shellPropTypes } from './WindowFirstShell.propTypes.js';
import ShellMapLayer from './shell/ShellMapLayer.jsx';
import ShellAskSurfaces from './shell/ShellAskSurfaces.jsx';
import ShellDialogs from './shell/ShellDialogs.jsx';
import ShellColumn from './shell/ShellColumn.jsx';
import useShellScreenModel from '../hooks/useShellScreenModel.js';
import useShellDoorsModel from '../hooks/useShellDoorsModel.js';
import useShellAskModel from '../hooks/useShellAskModel.js';
import useShellRestModel from '../hooks/useShellRestModel.js';

/**
 * The Coming up pane's `onShowOnMap` when the shell was handed no Map door (no forecast to map). The
 * pane REQUIRES a function, so this fills the prop; it is never called, because the shell then hands
 * the pane `forecastDates={[]}` ("known empty"), which withholds every map door the pane would draw
 * (a card becomes a plain card, a chip is dimmed) - a control that opens nothing is banned.
 */
const NO_MAP_DOOR = () => {};
/** The camera a window door asks of the map: frame the reader's home and the window's best place together. */
const HOME_AND_PLACE = 'home-and-place';
/** "Known empty": the Coming up pane's way of withholding every map door. */
const NO_FORECAST_DATES = Object.freeze([]);

/** The design's frame: 1080px. */
const WRAP_MAX_WIDTH = '1080px';

/** The defaulted props, applied by {@code withDefaults}. */
const SHELL_DEFAULTS = {
  operationsOpen: false, onOpenOperations: null, onCloseOperations: null, healthDot: null, healthStatusLine: null,
  homeCoords: null, onScreenChange: null, locationSheetHandoff: null, mapHandoff: null, onOpenMapTab: null,
  settingsOpen: false, forecastDates: null, registerCloseDialogs: null, onFindOnMap: null, onFindOpenChange: null,
  registerOpenMap: null, loadMapRoute: null, onLoadMapRouteHandled: null, placesHintDue: false, onDismissPlacesHint:
  null, onSettlePlacesHint: null,
};

/**
 * The one screen's shell — the masthead and the frame the screen sits in.
 *
 * <h2>It renders its own masthead because it is the app's only header</h2>
 *
 * <p>{@code App} renders no {@code <header>} of its own — this shell is it — so the wordmark, the
 * settings cog and Sign out all live here or they are simply gone. The two buttons take the same
 * handlers, lifted rather than duplicated — this component owns no auth or modal state of its own.
 *
 * <p><b>Not the design's masthead brand, deliberately.</b> The mock draws a conic-gradient disc and
 * a 20px sans wordmark. This app's identity is {@code BrandLockup} (`shell/ShellMasthead.jsx`) — a film-perforation spine and a
 * serif wordmark — and that component's own Javadoc records why the previous {@code logo.png} went:
 * it "belonged to no part of the Kodachrome Field Guide system the rest of the app uses". Drawing
 * the disc would reintroduce exactly that, as the only mark of its kind in the product. The
 * {@code compact} variant exists for this masthead's height budget. Recorded in plan §7.
 *
 * <h2>The status pill, and why it is a slot rather than a component</h2>
 *
 * <p>The design shows {@code ● UP v2.17.7} unconditionally, and this arm shipped without it: build
 * version and service health are not a pilot user's business (plan §7). That reasoning was right
 * about the <em>pilot user</em> and wrong about the admin, who had the control in the app's old
 * header and would otherwise have lost it entirely — the first thing anyone running the app would
 * notice is being unable to see whether the backend is up.
 *
 * <p>So it returns as {@code healthPill}, a NODE the caller supplies, on the same idiom as
 * {@code operationsPane}: {@code AppMain} holds {@code isAdmin} and withholds the node, so a pilot user
 * still sees no pill and no role and no isAdmin crosses this boundary; derived booleans such as reachLocked and isPro are allowed (plan §5c). The unconditional
 * pill the design draws is still not what ships — the design has no roles in it.
 *
 * <h2>One screen, no tabs (`docs/engineering/one-screen-plan.md`)</h2>
 *
 * <p>The screen is the masthead and one scrolling column: This week, then Further ahead. The map is a VIEW over it
 * ({@code openMap}, drawn by {@code MapScreen}) and Operations is an admin-only full-screen view ({@code operationsOpen},
 * driven by the page's {@code #manage} address, drawn here around the node {@code App} hands over). There is no tab
 * list, no roving tab index and no opening-tab preference: every device opens on This week.
 *
 * <h2>The day rail is GONE, and its replacement is a Plan-pane element</h2>
 *
 * <p>Through P14 four day tiles sat above the tab bar, and this file argued at length that they
 * belonged there: the rail was "the whole screen's date context rather than one pane's content",
 * since Coming up and Map ask questions about the same days. That decision is <b>reversed</b> at
 * P2 of the heat-field plan, on the owner's confirmation (2026-08-18), and the reversal is
 * recorded rather than silently overwritten — see §1.1 of {@code heat-field-plan.md} for the
 * job-by-job relocation table and the two rejected alternatives.
 *
 * <p>The reason it is acceptable NOW and was not before: each tab has since grown its own date
 * context. The Map pane's window control ({@code components/map/WindowControl.jsx}, fed by
 * {@code utils/mapEvents.js}'s D-13 rows — map-tab-v2-plan.md §3 P6, which retired the pane's
 * earlier {@code DateStrip} mount) browses the full forecast horizon, and every Coming-up row
 * carries its dates. What replaces the rail is {@link WindowFirstHeatStrip},
 * six window thumbnails under the lens bar — the rail's job done at the window list's own grain,
 * with space shown inside each window instead of named beside it. Stacking both would be two
 * summaries of one forecast at two grains, costing roughly two screens of chrome before the first
 * window row.
 *
 * <p>The strip takes the {@code contentDisabled} greying because it is forecast data and data from
 * a DOWN backend is exactly what that treatment exists to mark — it is inside the pane, which
 * already carries it. The tab bar does not: it is navigation, and so is the masthead.
 *
 * <h2>The rail footer is gone, and the masthead's light is where three of its four jobs went</h2>
 *
 * <p>It outlived the rail it was named for and did not outlive M3. The masthead's light
 * ({@code MastheadToday}, mounted by `shell/ShellMastLight.jsx`) is now the statement of where the plan is computed from at an away origin ("Today at
 * Keswick"), undone from the ☰ menu, so the "Home not set" line became its empty state — the same
 * three-way rule, unchanged: {@code Home · <place>} when one is known, the prompt when the settings
 * response says there is none, and <b>nothing at all</b> while that is still unknown, because
 * telling a user who has a home that they have not set one, on the strength of a dropped request,
 * is worse than silence. "Edit reach" opened the same modal the ⚙ two rows up opens, so only the
 * duplicate control went.
 *
 * <p>The age is the one that changed more than its address, and the deletion note beside the
 * masthead below records the trade in full. In short: {@code generatedAt} is still formatted on the
 * client (§2.8 — a server-rendered relative string would mutate the ETagged body on every request)
 * through the shared {@code formatRelativeAge}, which already knows the instant is UTC; the design's
 * {@code by Sonnet} and its "· reach set per day" stay dropped for the reasons §7 and §2.7 give.
 *
 * <h2>The lens bar sits between the tab rule and the pane, and is never dimmed</h2>
 *
 * <p>Where the design puts it, and outside the {@code contentDisabled} treatment on purpose. The
 * lens is a pure client-side filter over data already in memory, so it keeps working when the
 * backend does not — and {@code pointer-events: none} on a sticky bar would make a live control
 * look broken to say nothing true. The tab bar and the masthead are excluded for the same reason.
 *
 * @param {object}   props
 * @param {function} props.onOpenSettings opens the shared settings modal.
 * <h2>The pane is the matrix and one dialog (M2)</h2>
 *
 * <p>The six-row card list is gone. What the strip used to index — a row per window, opened in
 * place, with the reader's position in the page shifting under them — is now the matrix's own six
 * cells, and (since G2b) a window opens on the Map rather than in a dialog here.
 *
 * <p>{@code buildPaneItems} survives the deletion and is still read — it is the empty-state line's
 * denominator, and the derivation that keeps away days accounted for. What went is the
 * <em>rendering</em> of it, and (at M5, with the promoted strip) its away payload: the block's
 * label, note and window count had no reader left once nothing rendered a row for it.
 *
 * @param {function} props.onSignOut ends the session — the masthead's route to it while the Plan
 *        is healthy; {@code PlanErrorBoundary} offers its own separate Sign-out if it is not.
 * @param {Array} [props.locations] enabled locations. The shell needs the name→type join for the spot sheet's
 *        type control and the id/name lookup for the sheet's spot.
 *        Not fetched by this arm's provider: {@code App} already holds them, and a second request
 *        for a list the page has would be waste.
 * @param {?Function} [props.onFindOnMap] hands the Map a Find pick that is not a window:
 *        {@code {kind: 'location', id, name}} (fly and open the callout) or {@code {kind: 'region', name}}
 *        (pan and frame, never the origin). {@code App} nonces it and forwards it to the Map pane. Absent
 *        means no Map pane: Find then offers the Map no pick.
 * @param {?Function} [props.onFindOpenChange] told {@code true} while Find is open and {@code false} when it
 *        closes, so the Map pane can close its own menus (they are not dialogs, and Find is a modal over them)
 * @param {?Array<string>} [props.forecastDates] the dates (`YYYY-MM-DD`) the reader holds a colour
 *        forecast for — {@code App}'s {@code allDates}. Forwarded untouched to the Coming up tab,
 *        which withholds a map door whose date is not in it. Three-valued: null (the default) is
 *        "not known yet" and withholds nothing; an array, even empty, is known.
 * @param {boolean}  [props.contentDisabled] greys the pane when the backend is DOWN.
 *
 *        <p><b>The pane, never the chrome.</b> The masthead is inside the shell, so gating the
 *        whole subtree would take the cog and Sign out with it — leaving a user staring at a
 *        greyed page with no route anywhere, at exactly the moment they most need one.
 * @param {object|null} [props.light] today's light at the reader's home, for the masthead's sunrise and
 *        sunset (the AWAY light comes from the briefing provider) and the heat strip's gone note. Resolved by {@code App}, not here, so the shell stays a render layer and every test
 *        can put the band in any of its three states. {@code undefined} is "not yet answered" and
 *        {@code null} is "answered, no home saved" — see {@code MastheadToday}.
 * @param {function} [props.onSetPostcode] opens settings on the home-postcode field, for the
 *        band's nudge. Defaults to {@code onOpenSettings}, so the nudge can never be a dead end.
 *        Called with the focus resolver {@code MastheadToday} hands over, passed through untouched.
 * @param {?object} [props.homeCoords] {@code {lat, lon}}, or null with no postcode saved — reused
 *        by the heat strip's home marker and (at G3) the deleted window popup field's reach rings. `App` hands
 *        `undefined` while the home is not known, and the default folds that into null here, which
 *        is safe only because every Plan surface draws a home and none prompts for one — the map's
 *        ⌂ does, which is why `WindowFirstMapPane` and `MapView` take the prop bare.
 */
export default function WindowFirstShell(props) {
  const p = withDefaults(props, SHELL_DEFAULTS);
  const {
    contentDisabled, onEvaluationScoresChange, onSeasonalFeaturesChange, locations, mapPane, operationsPane,
    operationsOpen, onCloseOperations, onScreenChange, locationSheetHandoff, mapHandoff, onOpenMapTab, forecastDates,
    registerOpenMap, loadMapRoute, onLoadMapRouteHandled,
  } = p;
  const {
    layers, data, operationsShown, hasMapPane, mapOpen, mapOpenRef, mapFromRef, mapFocusReturnRef, mapTitleRef,
    setMapView, setMapRoute, setMapNote, outlierKeys, ratingLens, reachLens, closeShellLayers, view, setSheetSpot,
    setSheetWindowKey, screenHeadingNode, sheetSpot, briefing, searchSeed, areaSheet, favouritesState, scoreRows,
    regions, evaluationScores, guideModal, ask, askSurface, shellRef, guide, askUpsellRootRef, askTriggerRef,
    askDockInputRef, loading, todayStr, planWindowKeys, overtake, areaFind, windowCards, reachMeasured, weekNode,
    isMobile, askUpsellId, lensSentinelRef, lensStuck, lensPopover, setLensPopover, lens, feed, openFurtherAhead,
    derived, ahead, pendingSlow, goToPlan, mapMounted, overtakenNonce, overtakenAnswerId, openSubRegions,
  } = useShellScreenModel({ mapHandoff, mapPane, operationsOpen, operationsPane, onScreenChange });
  const {
    sheetCard, doors, askSheetReturnRef, sheetFromFindRef, sheetTabReturnRef, areaFromFindRef, askOpenerRef, openMap,
    sheet, sheetCardShown,
  } = useShellDoorsModel({
    layers, data, p, operationsShown, hasMapPane, mapOpen, mapOpenRef, mapFromRef, mapFocusReturnRef, mapTitleRef,
    setMapView, setMapRoute, setMapNote, locations, outlierKeys, ratingLens, reachLens, onOpenMapTab,
    closeShellLayers, registerOpenMap, view, locationSheetHandoff, setSheetSpot, setSheetWindowKey,
    screenHeadingNode, sheetSpot, briefing, searchSeed, areaSheet, favouritesState, scoreRows, regions,
    evaluationScores, onEvaluationScoresChange, onSeasonalFeaturesChange,
  });
  const {
    askSheetShown, stackedOverLayer, askDockEntry, askKeyRefused, openAskDock, entry, restore, askPickActions,
    controls, askPlaceSlot, dockedRow, askEntry, mapListDoor,
  } = useShellAskModel({
    sheetCard, sheetSpot, areaSheet, searchSeed, guideModal, ask, askSurface, operationsShown, view, layers,
    shellRef, guide, p, askUpsellRootRef, askTriggerRef, data, doors, askSheetReturnRef, sheetFromFindRef,
    sheetTabReturnRef, areaFromFindRef, askOpenerRef, askDockInputRef,
  });
  const { map, askUi, lightShown, lensPast, conflict, applyConflictAction, dimmed, age } = useShellRestModel({
    askSheetShown, shellRef, contentDisabled, briefing, loadMapRoute, hasMapPane, loading, forecastDates, todayStr,
    planWindowKeys, locations, openMap, onLoadMapRouteHandled, doors, HOME_AND_PLACE, operationsShown, layers,
    stackedOverLayer, guideModal, view, p, data, overtake, sheetFromFindRef, areaFromFindRef, areaFind, askDockEntry,
    askKeyRefused, openAskDock, windowCards, reachLens, ratingLens, reachMeasured, weekNode, isMobile, entry,
    askUpsellId, askUpsellRootRef, askTriggerRef, restore, askPickActions, controls, askSurface,
  });

  return (
    <AskPlaceSlotContext.Provider value={askPlaceSlot}>
    <div
      ref={shellRef}
      data-testid="window-first-shell"
      // `wf-shell` hosts `--wf-gutter`/`--wf-lens-reserve`/`--wf-lens-h` — the arm's shared horizontal inset and the
      // sticky-chrome measurements `useLensReserve` publishes. It carries NO width constraint of its own: the masthead
      // stays wrapped at `WRAP_MAX_WIDTH` below. Plain block flow: the map does not recast the page as a
      // viewport-height flex column (one-screen-plan.md D11 deleted that layout switch);
      // it is a fixed view over this screen (`MapScreen`, below), so the screen never re-lays-out under it.
      //
      // ⚠️ With the Ask dock open (F2) the root is a ROW — `[column][dock]`, centred as a pair — and
      // `wf-shell--docked` says so in the stylesheet. The map view is `position: fixed` and so takes no part in it.
      className={`wf-shell w-full${dockedRow ? ' wf-shell--docked' : ''}${askEntry === 'bar' ? ' wf-ask-bar-on' : ''}`}
    >
      {/* THE SHELL COLUMN: the masthead and the screen's column, and nothing else. It exists so the Ask dock (this
          wrapper's next sibling in the shell root) can sit BESIDE both at once, so the masthead and the screen narrow
          together and the two columns never drift apart, which a dock inside either wrapper could not promise. Undocked it
          is a plain block, so nothing about the layout changes when Ask is off or closed. */}
      <ShellColumn
        mapOpen={mapOpen} operationsShown={operationsShown} dockedRow={dockedRow} WRAP_MAX_WIDTH={WRAP_MAX_WIDTH}
        isMobile={isMobile} map={map} layers={layers} stackedOverLayer={stackedOverLayer} p={p} view={view}
        askUi={askUi} data={data} lightShown={lightShown} entry={entry} guide={guide} reachLens={reachLens}
        ratingLens={ratingLens} lensSentinelRef={lensSentinelRef} lensStuck={lensStuck} lensPast={lensPast}
        conflict={conflict} applyConflictAction={applyConflictAction} lensPopover={lensPopover}
        setLensPopover={setLensPopover} dimmed={dimmed} sheet={sheet} lens={lens} age={age} feed={feed}
        openFurtherAhead={openFurtherAhead} derived={derived} doors={doors} NO_FORECAST_DATES={NO_FORECAST_DATES}
        ahead={ahead} NO_MAP_DOOR={NO_MAP_DOOR} controls={controls} guideModal={guideModal}
        pendingSlow={pendingSlow} goToPlan={goToPlan}
      />
      {operationsShown && (
        <OperationsScreen onClose={onCloseOperations}>{operationsPane}</OperationsScreen>
      )}

      {/* THE MAP VIEW (one-screen-plan.md D1, D10, D12). A labelled region, `position: fixed` over the inert screen,
          rendered INSIDE the shell root and never portalled (so `foreignDialogOpen` keeps seeing the dialogs outside
          the shell, and Ask, `/` and ⌘K keep working). The pane mounts on the FIRST open, visible from its first commit,
          and stays mounted behind the `hidden` attribute when closed. It sits above the Ask bar and below `Modal`; with
          the Ask dock or the docked guide open it ends at the dock column's edge, and the dock stays beside it. */}
      {mapPane != null && mapMounted && (
      <ShellMapLayer
        overtakenNonce={overtakenNonce} overtakenAnswerId={overtakenAnswerId} overtake={overtake} view={view}
        doors={doors} stackedOverLayer={stackedOverLayer} layers={layers} guideModal={guideModal} entry={entry}
        isMobile={isMobile} map={map} data={data} askUi={askUi} mapListDoor={mapListDoor} p={p}
      />
      )}
      <ShellAskSurfaces
        entry={entry} askSurface={askSurface} view={view} askDockInputRef={askDockInputRef} controls={controls}
        askUi={askUi} restore={restore}
      />
      <ShellDialogs
        sheetCard={sheetCard} sheetCardShown={sheetCardShown} layers={layers} isMobile={isMobile} data={data}
        sheet={sheet} guideModal={guideModal} view={view} map={map} derived={derived} areaFind={areaFind}
        restore={restore} p={p} openSubRegions={openSubRegions} doors={doors} askOpenerRef={askOpenerRef}
      />
    </div>
    </AskPlaceSlotContext.Provider>
  );
}

WindowFirstShell.propTypes = shellPropTypes;
