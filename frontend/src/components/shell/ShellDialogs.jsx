import React from 'react';
import PropTypes from 'prop-types';
import ShellSpotList from './ShellSpotList.jsx';
import ShellFind from './ShellFind.jsx';
import ShellAreaSheet from './ShellAreaSheet.jsx';
import ShellLocationSheet from './ShellLocationSheet.jsx';

/** The four dialogs, in their stacking order. */
export default function ShellDialogs({ sheets, screen, rest, askModel, p }) {
  const { sheetCard, sheetCardShown, sheet, doors, askOpenerRef } = sheets;
  const { layers, isMobile, data, guideModal, view, derived, areaFind, openSubRegions } = screen;
  const { map } = rest;
  const { restore } = askModel;
  const {
    sheetScope, searchSeed, openSheetLayer, setSearchSeed, areaSheet, setAreaSheet, sheetSpot, sheetWindowKey,
  } = layers;
  const {
    reachLens, heatStripCards, regions, heatSpots, effectiveReachById, allowedLocationIds, scoresLoaded, homePlace,
    todayStr, isPro, scoresLocked, setOrigin, origin } = data;
  const {
    typesByName, detailScoreIndex, slotIndex, sheetLocation, sheetGlossIndex, sheetTideAlignmentIndex,
    sheetEclipseIndex, sheetPlanFrom,
  } = sheet;
  const { mapOpen, screenFocusNode } = view;
  const { mapFindWindows, pickFindRegion, pickFindWindow, pickFindLocation, pickFindArea, showAreaOnMap } = map;
  const { planScopeNames } = derived;
  const { areaSheetFallback, askSheetFallback } = restore;
  const { onOpenMapTab } = p;
  const { openMap } = doors;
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
  sheets: PropTypes.any,
  screen: PropTypes.any,
  rest: PropTypes.any,
  askModel: PropTypes.any,
  p: PropTypes.any,
};
