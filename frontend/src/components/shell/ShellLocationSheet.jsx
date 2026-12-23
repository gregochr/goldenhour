import React, { Suspense } from 'react';
import PropTypes from 'prop-types';
import DialogFallback from '../shared/DialogFallback.jsx';
import { LocationFourDaySheet } from './shellChunks.js';
import { isOutsidePicks } from '../../utils/pickScope.js';

/**
 * The shell's four-day location sheet (`shell-app-split-plan.md` W12): the lazy dialog with its stand-in, and the ways
 * on from it (Edit sub-regions in the outside-picks block, then Plan from and Show on map in the footer), which close
 * this shell's layers before moving on. The shell owns its state and its mount condition, `sheetSpot`.
 */
export default function ShellLocationSheet({
  sheetSpot, searchSeed, guideModal, openSheetLayer, askSheetFallback, heatStripCards, detailScoreIndex, slotIndex,
  scoresLoaded, effectiveReachById, planScopeNames, origin, homePlace, todayStr, sheetLocation, sheetWindowKey,
  sheetGlossIndex, isPro, sheetTideAlignmentIndex, sheetEclipseIndex, scoresLocked, allowedLocationIds,
  openSubRegions, screenFocusNode, sheetPlanFrom, setAreaSheet, setOrigin, onOpenMapTab, openMap, askOpenerRef,
}) {
  return (
    <Suspense
      fallback={(
        <DialogFallback
          label={sheetSpot.name}
          data-testid="location-sheet-fallback"
          stacked={searchSeed != null || guideModal}
          onClose={() => openSheetLayer(null)}
          restoreFocus={askSheetFallback}
        />
      )}
    >
      <LocationFourDaySheet
        key={sheetSpot.id ?? sheetSpot.name}
        spot={sheetSpot}
        windows={heatStripCards}
        scoreIndex={detailScoreIndex}
        slotIndex={slotIndex}
        // A failed or in-flight ratings fetch is not evidence that nothing was rated, so the
        // sheet's "Not scored yet" is gated on the same flag the strip's unscored mark is.
        scoresKnown={scoresLoaded}
        // The map the PAGE plans from, so the sheet and the cards behind it describe one
        // journey. At home it is the per-user map unchanged; away it is the shared matrix.
        reachById={effectiveReachById}
        scopeRegionNames={planScopeNames}
        origin={origin}
        // "home" rather than nothing when the settings fetch has not named the place: the drive
        // figure needs an origin on it to be placeable, and "from home" is true either way.
        originLabel={origin ? origin.baseName : (homePlace || 'home')}
        todayStr={todayStr}
        // The roster record behind the open sheet, for its meta row (increment §2) and its
        // per-window tide sentence (§3).
        location={sheetLocation}
        // The window the map's callout was on — see `sheetWindowKey`. Null from every other
        // entry point, which keeps their seeding unchanged.
        focusWindowKey={sheetWindowKey}
        // The prose FALLBACK, so this sheet can never show less than the callout that routes
        // into it — the callout has had a region gloss behind its summary since P9.
        regionGlossIndex={sheetGlossIndex}
        // The tide-fit block, per solar row (T5).
        // The per-location tide match is Pro (tide-pro-gate-plan.md, Q2): a locked reader's sheet gets no index,
        // so no TideFitBlock and no next-fit line.
        tideAlignmentIndex={isPro ? sheetTideAlignmentIndex : null}
        // The eclipse spot line, per solar row (L7).
        eclipseIndex={sheetEclipseIndex}
        // The C2 forecast-detail block's tier gating (a boolean, never the role — plan §5c).
        isPro={isPro}
        // Scores and the written why are Pro: the sheet drops its "nothing written" line and draws the door.
        scoresLocked={scoresLocked}
        // Outside the reader's sub-regions (S5a-3): the served list leaves this place out. Its own state on the
        // sheet; the block's button closes this sheet before Settings opens.
        outsidePicks={isOutsidePicks(allowedLocationIds, sheetSpot.id ?? sheetLocation?.id ?? null)}
        onOpenSubRegions={openSubRegions
          ? () => { openSheetLayer(null); openSubRegions(screenFocusNode); }
          : null}
        // Where the close lands when the sheet was opened from Ask's sheet (F5); null for every
        // other opening, which keeps its restore exactly as it was.
        restoreFocusFallback={askSheetFallback}
        escapeEnabled={searchSeed == null && !guideModal}
        // The footer's origin action (M4.3, D-4). `planFrom` is null when the shell holds no
        // record for the place's region, which is the honest answer rather than a guessed
        // reason — `originAction`'s three are all statements ABOUT a record.
        planFrom={sheetPlanFrom}
        // ⚠️ Present only when the region may actually be an origin, and that presence is what
        // the sheet reads to decide between a control and a stated reason. Undefined is
        // deliberate rather than a no-op function: a button that does nothing is plan §3
        // rule 14's ban.
        onPlanFrom={sheetPlanFrom?.region
          ? () => {
            // An area sheet under this place sheet goes with it: the origin must not move under an open surface.
            setAreaSheet(null);
            setOrigin?.(sheetPlanFrom.region);
            // ⚠️ The focus move, and the reason is the one `applyConflictAction` already
            // records: this commit unmounts BOTH dialogs, so `useDialogFocus`'s restore finds
            // its captured trigger — a chip or a card that lived inside the deleted window popup — detached,
            // declines to focus it, and the reader is dropped at `<body>` while the page
            // re-frames underneath them. The card's inner button (`wf-heat-card-button`), because
            // the card is a `<div>` and an away window has no button: `querySelector` returns DOM
            // order — which, since the rails restructure, lands on the first card of the
            // SUNRISE row rather than the first day's own first window (matrix-axis plan D20).
            // Deferred a frame because the matrix is re-rendering on this very commit, and
            // optional-CALLED because jsdom implements no layout.
            requestAnimationFrame(() => {
              document.querySelector('[data-testid="wf-heat-card-button"]')?.focus?.();
            });
          }
          : undefined}
        onClose={() => openSheetLayer(null)}
        // Door 2 (doors D3, `plan-to-map-doors-plan.md` §3 D3 task 1). `openMapTab` (the
        // shell's `openMapDoor` wrapper) does its OWN close-then-move: `openSheetLayer(null)` (since G2a
        // it no longer calls `openWindow(null)`) before it reads the live lens and hands the door to `onOpenMapTab`, so
        // nothing here repeats that ordering — repeating it would just be two callers racing to
        // close the same two pieces of state. `region: null` because this door names a LOCATION,
        // never a region (the deleted pick dialog's two actions below take the same door since C4).
        //
        // ⚠️ WITHHELD, not just unwired, when there is no map door: `App` hands this shell
        // `undefined` for `onOpenMapTab` whenever there is nothing to map
        // (no `hasForecastData`; the shell's own default parameter is `null`, but no
        // production caller ever omits the prop, so `App`'s value is the one that reaches here),
        // and passing a function regardless would leave the sheet's `handoff && onShowOnMap`
        // gate rendering a button that calls nothing — the dead-control ban the sheet's own
        // footer comment names for `onPlanFrom`. `undefined`, never a no-op arrow, so
        // `LocationFourDaySheet` renders `location-sheet-nomap`'s sentence in its place.
        onShowOnMap={onOpenMapTab
          ? (date, targetType, name) => {
            // The view moves to another window, where the control that opened the sheet may not be drawn: no
            // return to it.
            askOpenerRef.current = null;
            openMap({ window: { date, eventType: targetType }, focus: { kind: 'location', name } });
          }
          : undefined}
      />
    </Suspense>
  );
}

ShellLocationSheet.propTypes = {
  sheetSpot: PropTypes.object.isRequired,
  searchSeed: PropTypes.string,
  guideModal: PropTypes.bool,
  openSheetLayer: PropTypes.func.isRequired,
  askSheetFallback: PropTypes.func.isRequired,
  heatStripCards: PropTypes.array.isRequired,
  detailScoreIndex: PropTypes.object,
  slotIndex: PropTypes.object,
  scoresLoaded: PropTypes.bool,
  effectiveReachById: PropTypes.instanceOf(Map),
  planScopeNames: PropTypes.arrayOf(PropTypes.string),
  origin: PropTypes.object,
  homePlace: PropTypes.string,
  todayStr: PropTypes.string.isRequired,
  sheetLocation: PropTypes.object,
  sheetWindowKey: PropTypes.string,
  sheetGlossIndex: PropTypes.object,
  isPro: PropTypes.bool,
  sheetTideAlignmentIndex: PropTypes.object,
  sheetEclipseIndex: PropTypes.object,
  scoresLocked: PropTypes.bool,
  allowedLocationIds: PropTypes.array,
  openSubRegions: PropTypes.func,
  screenFocusNode: PropTypes.func.isRequired,
  sheetPlanFrom: PropTypes.object,
  setAreaSheet: PropTypes.func.isRequired,
  setOrigin: PropTypes.func,
  onOpenMapTab: PropTypes.func,
  openMap: PropTypes.func.isRequired,
  askOpenerRef: PropTypes.shape({ current: PropTypes.any }).isRequired,
};
