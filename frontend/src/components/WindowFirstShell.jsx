import React, { useRef } from 'react';
import OperationsScreen from './OperationsScreen.jsx';
import { useIsMobile } from '../hooks/useIsMobile.js';
import ShellAskBar, { ShellAskBarUpsell } from './shell/ShellAskBar.jsx';
import ShellAskDocks from './shell/ShellAskDocks.jsx';
import ShellAskSheet from './shell/ShellAskSheet.jsx';
import ShellAreaSheet from './shell/ShellAreaSheet.jsx';
import ShellFind from './shell/ShellFind.jsx';
import ShellSpotList from './shell/ShellSpotList.jsx';
import ShellLensBar from './shell/ShellLensBar.jsx';
import { SHELL_DEFAULTS } from '../utils/shellTables.js';
import withDefaults from '../utils/withDefaults.js';
import { useWindowFirstBriefing } from '../context/WindowFirstBriefingContext.jsx';
import { formatRelativeAge } from '../utils/relativeTime.js';
import usePendingSlow from '../hooks/usePendingSlow.js';
import useMapLoadRoute from '../hooks/useMapLoadRoute.js';
import useAskSlashKey from '../hooks/useAskSlashKey.js';
import useShellDerivations from '../hooks/useShellDerivations.js';
import { AskPlaceSlotContext } from '../context/AskPlaceSlotContext.jsx';
import useAreaFind from '../hooks/useAreaFind.js';
import useShellLayerState from '../hooks/useShellLayerState.js';
import useShellLens from '../hooks/useShellLens.js';
import useShellLensPlan from '../hooks/useShellLensPlan.js';
import { shellPropTypes } from './WindowFirstShell.propTypes.js';


/** The design's frame: 1080px. */
import { useShellAskHost, useShellScreen, useShellFurtherAhead } from '../hooks/useProtoBasics.js';
import { useShellDoors, useShellSheets } from '../hooks/useProtoSheets.js';
import useShellAsk from '../hooks/useProtoAsk.jsx';
import useShellMapActions from '../hooks/useProtoMapActions.js';
import useShellPopoverReleases from '../hooks/useProtoPopovers.js';
import ProtoMasthead from './shell/ProtoMasthead.jsx';
import ProtoScreenPane from './shell/ProtoScreenPane.jsx';
import ProtoMapView from './shell/ProtoMapView.jsx';

const WRAP_MAX_WIDTH = '1080px';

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
  const brief = useWindowFirstBriefing();
  const derived = useShellDerivations({
    allowedLocationIds: brief.allowedLocationIds, heatSpots: brief.heatSpots, briefing: brief.briefing,
    reachById: brief.reachById, origin: brief.origin, windowCards: brief.windowCards,
  });
  const pendingSlow = usePendingSlow(brief.loading);
  const layers = useShellLayerState();
  const areaFind = useAreaFind(layers.searchSeed != null || layers.areaSheet != null);
  const isMobile = useIsMobile();
  const menuBtnRef = useRef(null);
  const host = useShellAskHost(p.mapHandoff);
  const screen = useShellScreen(p);
  const further = useShellFurtherAhead(brief, layers.closeShellLayers);
  const shellRef = useRef(null);
  const { lensSentinelRef, lensStuck, weekNode, setWeekNode } = useShellLens();
  const doors = useShellDoors({ p, brief, derived, screen, layers, menuBtnRef });
  const sheets = useShellSheets({ p, brief, layers, screen, doors, favouritesState: further.favouritesState });
  const ask = useShellAsk({ p, brief, layers, screen, sheets, host, doors, shellRef, menuBtnRef });
  useMapLoadRoute({
    loadMapRoute: p.loadMapRoute, hasMapPane: screen.hasMapPane, loading: brief.loading,
    forecastDates: p.forecastDates, todayStr: brief.todayStr, planWindowKeys: derived.planWindowKeys,
    locations: p.locations, openMap: doors.openMap, onLoadMapRouteHandled: p.onLoadMapRouteHandled,
  });
  const find = useShellMapActions({ p, brief, layers, screen, sheets, host, doors, areaFind, shellRef });
  useAskSlashKey({
    askDockEntry: ask.askDockEntry, askKeyRefused: ask.askKeyRefused, shellRef, openAskDock: ask.openAskDock,
  });
  const { conflict, applyConflictAction, lensPast } = useShellLensPlan({
    windowCards: brief.windowCards, origin: brief.origin, reachLens: brief.reachLens, ratingLens: brief.ratingLens,
    reachMeasured: brief.reachMeasured, weekNode, isMobile, shellRef,
  });
  const lightShown = useShellPopoverReleases({ brief, light: p.light, layers, isMobile, lensPast });
  const dimmed = p.contentDisabled ? ' opacity-50 pointer-events-none' : '';
  const age = formatRelativeAge(brief.briefing?.generatedAt);
  const all = {
    p, brief, derived, layers, screen, sheets, host, doors, find, ask, further, isMobile, lightShown, menuBtnRef,
    age, dimmed, pendingSlow, setWeekNode,
  };
  const { dockedRow } = ask;
  return (
    <AskPlaceSlotContext.Provider value={ask.askPlaceSlot}>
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
      className={`wf-shell w-full${dockedRow ? ' wf-shell--docked' : ''}${ask.askEntry === 'bar' ? ' wf-ask-bar-on' : ''}`}
    >
      {/* THE SHELL COLUMN: the masthead and the screen's column, and nothing else. It exists so the Ask dock (this
          wrapper's next sibling in the shell root) can sit BESIDE both at once, so the masthead and the screen narrow
          together and the two columns never drift apart, which a dock inside either wrapper could not promise. Undocked it
          is a plain block, so nothing about the layout changes when Ask is off or closed. */}
      <div
        className="wf-shell-col"
        // While the map view is open the screen and the masthead behind it are INERT (one-screen-plan.md D1): the same
        // isolation an `aria-modal` would give, without the three things that need the view NOT to be a modal
        // (`MapScreen`'s doc). Never the dock column, the AskBar or the `<body>` portals.
        inert={screen.mapOpen}
        // Operations covers the whole screen (D9): the masthead and the screen are `hidden`, not just inert, so nothing
        // behind it is reachable by Tab or a screen reader. They stay mounted, so the screen keeps its scroll.
        hidden={screen.operationsShown}
        // Docked, the column is a flex item that takes what the dock leaves, up to the one width the
        // masthead and the panel inside it share. Undocked it is a block and the two wrappers cap
        // themselves, exactly as before.
        style={dockedRow ? { maxWidth: WRAP_MAX_WIDTH } : undefined}
        data-testid="window-first-shell-col"
      >
      {/* The masthead, wrapped at `WRAP_MAX_WIDTH`. The screen's column below shares that same width, so the two never
          drift apart; below `sm` (640px) `<main>`'s own padding is the only difference (`App.test.jsx` covers it). */}
      <div
        className="mx-auto w-full"
        style={{ maxWidth: WRAP_MAX_WIDTH }}
      >
      <ProtoMasthead {...all} />

      {/* ⚠️ THE RAIL FOOTER IS GONE: `PlanOriginChip` and the "Home not set" line are the tick line's origin button and its
          empty state, and "Edit reach" is the ⚙ it already opened. The forecast's AGE is the This week `?` panel's note
          ("Last forecast run 6h ago", strip-back-plan.md SB1), and the strip's movers line keeps its own age beside the
          movement it explains: never a bare second age on the page. */}

      </div>

      {/* The screen's column: the SAME `WRAP_MAX_WIDTH` and centring as the masthead (O-17, owner decision 2026-09-03:
          full-bleed read as broken because the masthead stopped at the content column while a panel carried on to the
          window edge). One width, so the masthead and the screen can never drift apart. The map is not in this column:
          it is the fixed view `MapScreen`, drawn after it. No height is computed anywhere in this chain. */}
      <div
        className="mx-auto w-full"
        style={{ maxWidth: WRAP_MAX_WIDTH }}
      >

      <ShellLensBar
        operationsShown={screen.operationsShown}
        reachLens={brief.reachLens}
        ratingLens={brief.ratingLens}
        sentinelRef={lensSentinelRef}
        stuck={lensStuck}
        past={lensPast}
        origin={brief.origin}
        conflict={conflict}
        onVerdictAction={applyConflictAction}
        popover={layers.lensPopover}
        onPopoverChange={layers.setLensPopover}
      />

      <ProtoScreenPane {...all} />

      </div>
      </div>

      {/* OPERATIONS (one-screen-plan.md D9): an admin-only full-screen view, open exactly while the page's address says
          `#manage...` (`App` reads it and hands {@code operationsOpen}). The column above is `hidden` while it stands, so
          nothing behind it is reachable. Mounted only while open: the pane reads the hash when it mounts, and releasing
          it stops its list polls. Never a Back layer: its own hashes already give Back, and registering a `#manage`
          panel with the dialog history is banned (`plan-tab.md`, 'Back'). */}
      {screen.operationsShown && (
        <OperationsScreen onClose={p.onCloseOperations}>{p.operationsPane}</OperationsScreen>
      )}

      {/* THE MAP VIEW (one-screen-plan.md D1, D10, D12). A labelled region, `position: fixed` over the inert screen,
          rendered INSIDE the shell root and never portalled (so `foreignDialogOpen` keeps seeing the dialogs outside
          the shell, and Ask, `/` and ⌘K keep working). The pane mounts on the FIRST open, visible from its first commit,
          and stays mounted behind the `hidden` attribute when closed. It sits above the Ask bar and below `Modal`; with
          the Ask dock or the docked guide open it ends at the dock column's edge, and the dock stays beside it. */}
      {p.mapPane != null && screen.mapMounted && (
        <ProtoMapView {...all} />
      )}

      <ShellAskDocks
        askDockShown={ask.askDockShown}
        guideDockShown={ask.guideDockShown}
        askSurface={host.askSurface}
        askDialogOpen={ask.askDialogOpen}
        mapOpen={screen.mapOpen}
        askDockInputRef={host.askDockInputRef}
        closeAskDock={ask.closeAskDock}
        screenFocusNode={screen.screenFocusNode}
        dockQuiet={ask.dockQuiet}
        askContent={ask.askContent}
      />

      {/* Ask PhotoCast. The phone's bar is `position: fixed` and sits BELOW every `Modal` (z-50) and the sheet's
          scrim. Drawn only where `askEntry` says (plan §2.6). Both conditions stay HERE: the bar and its upsell leave the
          page with the shell's other children, before anything above them changes (shell-app-split-plan.md §4). */}
      {ask.askEntry === 'bar' && (
        <ShellAskBar askDoor={ask.askDoor} askSheetShown={ask.askSheetShown} openAskSheet={ask.openAskSheet} />
      )}
      {ask.askUpsellOpen && ask.askEntryKind === 'bar' && <ShellAskBarUpsell askDoor={ask.askDoor} />}

      <ShellAskSheet
        askEntry={ask.askEntry}
        askSheetShown={ask.askSheetShown}
        askSheetLoaded={ask.askSheetLoaded}
        closeAskSheet={ask.closeAskSheet}
        askRestoreFallback={ask.askRestoreFallback}
        askContent={ask.askContent}
      />

      {/* The Map's spot list (glance-to-map-plan.md G1). Keyed on the window, so opening a different card's list mounts
          a fresh one rather than carrying the previous window's widening across. Both axes start from the Map's own
          tier and floor and are local from there on, so neither carries across: the sheet reads no storage at all. */}
      {sheets.sheetCard && (
        <ShellSpotList
          sheetCard={sheets.sheetCard} sheetCardShown={sheets.sheetCardShown} sheetScope={layers.sheetScope} isMobile={isMobile}
          reachLens={brief.reachLens} typesByName={sheets.typesByName} searchSeed={layers.searchSeed} guideModal={host.guide.guideModal}
          openSheetLayer={layers.openSheetLayer}
        />
      )}

      {/* Lazy, and mounted only while open — it is a dialog, so it is on no first-paint path.
          Keyed on the seed so opening it from the beyond line always mounts a fresh box with that
          region typed in, rather than reusing one that has already been edited. */}
      {layers.searchSeed != null && (
        <ShellFind
          searchSeed={layers.searchSeed} setSearchSeed={layers.setSearchSeed} guideModal={host.guide.guideModal} mapOpen={screen.mapOpen}
          placesPickable={screen.mapOpen || (Boolean(p.onOpenMapTab) && p.mapPane != null)}
          mapFindWindows={find.mapFindWindows} heatStripCards={brief.heatStripCards} regions={brief.regions} heatSpots={brief.heatSpots}
          origin={brief.origin} effectiveReachById={brief.effectiveReachById} detailScoreIndex={sheets.detailScoreIndex}
          planScopeNames={derived.planScopeNames} areaFind={areaFind} pickFindRegion={find.pickFindRegion}
          pickFindWindow={find.pickFindWindow} pickFindLocation={find.pickFindLocation} pickFindArea={find.pickFindArea}
        />
      )}

      {/* The area sheet (F2). A spot row closes it and opens the map on that place. Focus goes back to the Find
          button or the chip it came through. */}
      {layers.areaSheet && (
        <ShellAreaSheet
          areaSheet={layers.areaSheet} setAreaSheet={layers.setAreaSheet} guideModal={host.guide.guideModal}
          areaSheetFallback={ask.areaSheetFallback} heatSpots={brief.heatSpots} heatStripCards={brief.heatStripCards}
          detailScoreIndex={sheets.detailScoreIndex} effectiveReachById={brief.effectiveReachById}
          allowedLocationIds={brief.allowedLocationIds}
          onOpenSpot={p.onOpenMapTab && p.mapPane != null ? find.openAreaSpot : null}
          onShowOnMap={p.onOpenMapTab ? find.showAreaOnMap : null}
        />
      )}
    </div>
    </AskPlaceSlotContext.Provider>
  );
}

WindowFirstShell.propTypes = shellPropTypes;
