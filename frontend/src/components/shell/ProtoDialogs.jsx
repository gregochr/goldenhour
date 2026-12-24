import React from 'react';
import ShellSpotList from './ShellSpotList.jsx';
import ShellFind from './ShellFind.jsx';
import ShellAreaSheet from './ShellAreaSheet.jsx';
import ShellLensBar from './ShellLensBar.jsx';
import ShellAskDocks from './ShellAskDocks.jsx';
import ShellAskSheet from './ShellAskSheet.jsx';

export function ProtoSpotList({ brief, layers, sheets, host, isMobile, }) {
  return (
        <ShellSpotList
          sheetCard={sheets.sheetCard} sheetCardShown={sheets.sheetCardShown} sheetScope={layers.sheetScope} isMobile={isMobile}
          reachLens={brief.reachLens} typesByName={sheets.typesByName} searchSeed={layers.searchSeed} guideModal={host.guide.guideModal}
          openSheetLayer={layers.openSheetLayer}
        />
  );
}

export function ProtoFind({ p, brief, derived, layers, screen, sheets, host, find, areaFind }) {
  return (
        <ShellFind
          searchSeed={layers.searchSeed} setSearchSeed={layers.setSearchSeed} guideModal={host.guide.guideModal} mapOpen={screen.mapOpen}
          placesPickable={screen.mapOpen || (Boolean(p.onOpenMapTab) && p.mapPane != null)}
          mapFindWindows={find.mapFindWindows} heatStripCards={brief.heatStripCards} regions={brief.regions} heatSpots={brief.heatSpots}
          origin={brief.origin} effectiveReachById={brief.effectiveReachById} detailScoreIndex={sheets.detailScoreIndex}
          planScopeNames={derived.planScopeNames} areaFind={areaFind} pickFindRegion={find.pickFindRegion}
          pickFindWindow={find.pickFindWindow} pickFindLocation={find.pickFindLocation} pickFindArea={find.pickFindArea}
        />
  );
}

export function ProtoAreaSheet({ p, brief, layers, sheets, host, find, ask, }) {
  return (
        <ShellAreaSheet
          areaSheet={layers.areaSheet} setAreaSheet={layers.setAreaSheet} guideModal={host.guide.guideModal}
          areaSheetFallback={ask.areaSheetFallback} heatSpots={brief.heatSpots} heatStripCards={brief.heatStripCards}
          detailScoreIndex={sheets.detailScoreIndex} effectiveReachById={brief.effectiveReachById}
          allowedLocationIds={brief.allowedLocationIds}
          onOpenSpot={p.onOpenMapTab && p.mapPane != null ? find.openAreaSpot : null}
          onShowOnMap={p.onOpenMapTab ? find.showAreaOnMap : null}
        />
  );
}

export function ProtoLensBar({ brief, layers, screen, lens, lensPast, conflict, applyConflictAction, }) {
  const { lensSentinelRef, lensStuck } = lens;
  return (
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
  );
}

export function ProtoDocks({ screen, host, ask, }) {
  return (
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
  );
}

export function ProtoAskSheet({ ask, }) {
  return (
      <ShellAskSheet
        askEntry={ask.askEntry}
        askSheetShown={ask.askSheetShown}
        askSheetLoaded={ask.askSheetLoaded}
        closeAskSheet={ask.closeAskSheet}
        askRestoreFallback={ask.askRestoreFallback}
        askContent={ask.askContent}
      />
  );
}
