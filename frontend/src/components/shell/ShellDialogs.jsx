import React from 'react';
import PropTypes from 'prop-types';
import ShellSpotList from './ShellSpotList.jsx';
import ShellFind from './ShellFind.jsx';
import ShellAreaSheet from './ShellAreaSheet.jsx';
import ShellLocationSheet from './ShellLocationSheet.jsx';

/** The four dialogs, in their stacking order. */
export default function ShellDialogs({
    sheetCard, sheetCardShown, sheetScope, isMobile, reachLens, typesByName, searchSeed, guideModal, openSheetLayer,
    setSearchSeed, mapOpen, mapFindWindows, heatStripCards, regions, heatSpots, effectiveReachById, detailScoreIndex,
    planScopeNames, areaFind, pickFindRegion, pickFindWindow, pickFindLocation, pickFindArea, areaSheet,
    setAreaSheet, sheetSpot, areaSheetFallback, allowedLocationIds, onOpenMapTab, showAreaOnMap, askSheetFallback,
    slotIndex, scoresLoaded, homePlace, todayStr, sheetLocation, sheetWindowKey, sheetGlossIndex, isPro,
    sheetTideAlignmentIndex, sheetEclipseIndex, scoresLocked, openSubRegions, screenFocusNode, sheetPlanFrom,
    setOrigin, openMap, askOpenerRef,
  }) {
  return (
    <>
      {sheetCard && (
        <ShellSpotList
          sheetCard={sheetCard} sheetCardShown={sheetCardShown} sheetScope={sheetScope} isMobile={isMobile}
          reachLens={reachLens} typesByName={typesByName} searchSeed={searchSeed} guideModal={guideModal}
          openSheetLayer={openSheetLayer}
        />
      )}

      {/* Lazy, and mounted only while open — it is a dialog, so it is on no first-paint path.
          Keyed on the seed so opening it from the beyond line always mounts a fresh box with that
          region typed in, rather than reusing one that has already been edited. */}
      {searchSeed != null && (
        <ShellFind
          searchSeed={searchSeed} setSearchSeed={setSearchSeed} guideModal={guideModal} mapOpen={mapOpen}
          mapFindWindows={mapFindWindows} heatStripCards={heatStripCards} regions={regions} heatSpots={heatSpots}
          origin={origin} effectiveReachById={effectiveReachById} detailScoreIndex={detailScoreIndex}
          planScopeNames={planScopeNames} areaFind={areaFind} pickFindRegion={pickFindRegion}
          pickFindWindow={pickFindWindow} pickFindLocation={pickFindLocation} pickFindArea={pickFindArea}
        />
      )}

      {/* The area sheet (F2): under the place sheet when a row of it is opened (two deep, Find having closed on the
          pick), so it is inert and withholds Escape while that sheet stands. Focus goes back to the Find button, the
          door the reader came through. */}
      {areaSheet && (
        <ShellAreaSheet
          areaSheet={areaSheet} setAreaSheet={setAreaSheet} sheetSpot={sheetSpot} guideModal={guideModal}
          areaSheetFallback={areaSheetFallback} heatSpots={heatSpots} heatStripCards={heatStripCards}
          detailScoreIndex={detailScoreIndex} effectiveReachById={effectiveReachById}
          allowedLocationIds={allowedLocationIds} openSheetLayer={openSheetLayer}
          onShowOnMap={onOpenMapTab ? showAreaOnMap : null}
        />
      )}

      {/* Lazy and mounted only while open, exactly as search is. Keyed on the spot's identity so
          picking a second place from search mounts a fresh sheet — the expanded-row seed is chosen
          once per mount, and reusing the instance would carry one location's open rows onto
          another's. */}
      {sheetSpot && (
        <ShellLocationSheet
          sheetSpot={sheetSpot} searchSeed={searchSeed} guideModal={guideModal} openSheetLayer={openSheetLayer}
          askSheetFallback={askSheetFallback} heatStripCards={heatStripCards} detailScoreIndex={detailScoreIndex}
          slotIndex={slotIndex} scoresLoaded={scoresLoaded} effectiveReachById={effectiveReachById}
          planScopeNames={planScopeNames} origin={origin} homePlace={homePlace} todayStr={todayStr}
          sheetLocation={sheetLocation} sheetWindowKey={sheetWindowKey} sheetGlossIndex={sheetGlossIndex}
          isPro={isPro} sheetTideAlignmentIndex={sheetTideAlignmentIndex} sheetEclipseIndex={sheetEclipseIndex}
          scoresLocked={scoresLocked} allowedLocationIds={allowedLocationIds} openSubRegions={openSubRegions}
          screenFocusNode={screenFocusNode} sheetPlanFrom={sheetPlanFrom} setAreaSheet={setAreaSheet}
          setOrigin={setOrigin} onOpenMapTab={onOpenMapTab} openMap={openMap} askOpenerRef={askOpenerRef}
        />
      )}

    </>
  );
}

ShellDialogs.propTypes = {
  sheetCard: PropTypes.any,
  sheetCardShown: PropTypes.any,
  sheetScope: PropTypes.any,
  isMobile: PropTypes.any,
  reachLens: PropTypes.any,
  typesByName: PropTypes.any,
  searchSeed: PropTypes.any,
  guideModal: PropTypes.any,
  openSheetLayer: PropTypes.any,
  setSearchSeed: PropTypes.any,
  mapOpen: PropTypes.any,
  mapFindWindows: PropTypes.any,
  heatStripCards: PropTypes.any,
  regions: PropTypes.any,
  heatSpots: PropTypes.any,
  effectiveReachById: PropTypes.any,
  detailScoreIndex: PropTypes.any,
  planScopeNames: PropTypes.any,
  areaFind: PropTypes.any,
  pickFindRegion: PropTypes.any,
  pickFindWindow: PropTypes.any,
  pickFindLocation: PropTypes.any,
  pickFindArea: PropTypes.any,
  areaSheet: PropTypes.any,
  setAreaSheet: PropTypes.any,
  sheetSpot: PropTypes.any,
  areaSheetFallback: PropTypes.any,
  allowedLocationIds: PropTypes.any,
  onOpenMapTab: PropTypes.any,
  showAreaOnMap: PropTypes.any,
  askSheetFallback: PropTypes.any,
  slotIndex: PropTypes.any,
  scoresLoaded: PropTypes.any,
  homePlace: PropTypes.any,
  todayStr: PropTypes.any,
  sheetLocation: PropTypes.any,
  sheetWindowKey: PropTypes.any,
  sheetGlossIndex: PropTypes.any,
  isPro: PropTypes.any,
  sheetTideAlignmentIndex: PropTypes.any,
  sheetEclipseIndex: PropTypes.any,
  scoresLocked: PropTypes.any,
  openSubRegions: PropTypes.any,
  screenFocusNode: PropTypes.any,
  sheetPlanFrom: PropTypes.any,
  setOrigin: PropTypes.any,
  openMap: PropTypes.any,
  askOpenerRef: PropTypes.any,
};
