import { buildFiltersPopoverProps, buildRegionsJumpProps, buildWindowControlProps } from '../mapBarProps.js';
import { buildMapKeys } from '../mapShape/buildMapKeys.jsx';
import { buildLegendCountsProps } from '../mapScopeCounts.js';

/** Prototype: lifted from MapView by the shape codemod. */
export function buildMapBelowBar({ baseOut, belowOut, dataOut, frameOut, overlaysOut, panelsOut, props }) {
  const {
    activeEvIndex, activeMapEvent, auroraDoor, betterNext, evVerdicts, hasStandDown, hasUnrated, isAstroMode,
    isAuroraMode, mapEvents, picksSegment, scopedOwnCount, scopedRatedCount, shaped, thinCounts, warningsOut,
  } = dataOut;
  const {
    activeTypeFilters, bumpHeatFit, darkSkyFilter, doorStateOut, driveTier, driveTierMeasured, heatArea,
    isMobile, jumpFitOverride, minStars, picksView, placeOpenerRef, role, selectedLocationName,
    setDriveTimeFilter, setHeatArea, setJumpFitOverride, setPicksView, setSelectedLocationName, showStandDown,
    showUnrated,
  } = baseOut;
  const {
    applyAreaLens, arrivalOut, emptyOlderDayLabel, findAreaShown, lensOut, olderDayLabel, olderDayLoadingLabel,
    selectEvRow, selectionOut, startOlderLoad, stepControlRef,
  } = panelsOut;
  const {
    auroraAlertLevel, auroraAlertNight, dialogsOut, handleMinStarsClick, jumpToRegion, mapPaneRef, mapTodayStr,
    menusOut, openMapMenu, resetToMyArea, setOpenMapMenu, toggleDarkSky, toggleShowStandDown, toggleShowUnrated,
    toggleTypeFilter, winPillRef,
  } = frameOut;
  const {
    bestBetShown, clearAllMapFilters, clearRegionJump, closersOut, countsSecondLine, doorLens,
    filterActiveCountWithDoor, handlePeekPress, jumpResetLabel, jumpRows, noPicks, openDrilldown, panelRegionRow,
    scopeOwnCount, sheetSection, standFooterCount,
  } = belowOut;
  const { bigSeasChips, marksOut, topicsOut, upsellOut } = overlaysOut;
  const { canLoadOlder, driveLocked, heat, ratedCounts, seasonalFeatures } = props;
  const regionsJumpProps = buildRegionsJumpProps({
    openMapMenu, setOpenMapMenu, jumpRows, jumpToRegion, applyAreaLens, findAreaShown, jumpFitOverride, jumpResetLabel,
    clearRegionJump,
  });
  const filtersPopoverProps = buildFiltersPopoverProps({
    openMapMenu, setOpenMapMenu, minStars, handleMinStarsClick, activeTypeFilters, toggleTypeFilter, seasonalFeatures,
    role, driveLocked, driveTier, driveTierMeasured, setDriveTimeFilter, darkSkyFilter, toggleDarkSky, heat, heatArea,
    resetToMyArea, setJumpFitOverride, setPicksView, setHeatArea, bumpHeatFit, picksSegment, picksView,
    isAuroraMode, isAstroMode, showStandDown, toggleShowStandDown, hasStandDown, showUnrated, toggleShowUnrated,
    hasUnrated, filterActiveCountWithDoor, isMobile, doorLens, scopedOwnCount, scopeOwnCount, clearAllMapFilters,
  });
  const windowControlProps = buildWindowControlProps({
    shaped, auroraAlertNight, auroraAlertLevel, mapEvents, activeEvIndex, selectEvRow, openMapMenu, setOpenMapMenu,
    evVerdicts, heatArea, heat, activeMapEvent, openDrilldown, winPillRef, stepControlRef, startOlderLoad,
    ratedCounts, mapTodayStr, thinCounts, betterNext, isMobile, auroraDoor, handlePeekPress, sheetSection,
  });

  // The four older-day values (one object, shared with the peek sheet's Windows section in a later phase).
  const olderDay = {
    canLoad: canLoadOlder,
    label: olderDayLabel,
    emptyLabel: emptyOlderDayLabel,
    loadingLabel: olderDayLoadingLabel,
  };

  const mapKeysOut = buildMapKeys({
    arrivalOut, bestBetShown, closersOut, dialogsOut, doorStateOut, lensOut, mapPaneRef, marksOut, menusOut,
    panelRegionRow, placeOpenerRef, selectedLocationName, selectionOut, setSelectedLocationName, topicsOut,
    upsellOut, warningsOut,
  });
  const {
  closeInnerLayer, handleMapPaneKeyDown,
} = mapKeysOut;
  const legendCountsProps = buildLegendCountsProps({
    activeMapEvent, bigSeasChips, filterActiveCountWithDoor, noPicks, scopedOwnCount, scopeOwnCount, scopedRatedCount,
    standFooterCount, countsSecondLine,
  });

  return {
    closeInnerLayer, filtersPopoverProps, handleMapPaneKeyDown, legendCountsProps, olderDay, regionsJumpProps,
    windowControlProps,
  };
}