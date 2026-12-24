import { useRef } from 'react';
import useShellCloseEdges from './useShellCloseEdges.js';
import useMapDoors from './useMapDoors.js';
import useShellCloseRegistration from './useShellCloseRegistration.js';
import useLocationSheetIndexes from './useLocationSheetIndexes.js';
import useShellBackLayers from './useShellBackLayers.js';
import useLiftToApp from './useLiftToApp.js';
import { heatSpotKey } from '../utils/heatSpots.js';

export function useShellDoors({ p, brief, derived, screen, layers, menuBtnRef }) {
  useShellCloseEdges({
    settingsOpen: p.settingsOpen, operationsShown: screen.operationsShown, closeShellLayers: layers.closeShellLayers,
  });
  const doors = useMapDoors({
    hasMapPane: screen.hasMapPane, mapOpen: screen.mapOpen, mapOpenRef: screen.mapOpenRef,
    mapFromRef: screen.mapFromRef, mapFocusReturnRef: screen.mapFocusReturnRef, mapTitleRef: screen.mapTitleRef,
    setMapView: screen.setMapView, setMapRoute: screen.setMapRoute, setMapNote: screen.setMapNote,
    locations: p.locations, outlierKeys: derived.outlierKeys, ratingLens: brief.ratingLens,
    reachLens: brief.reachLens, onOpenMapTab: p.onOpenMapTab, closeShellLayers: layers.closeShellLayers,
    registerOpenMap: p.registerOpenMap,
  });
  useShellCloseRegistration({
    mapView: screen.mapView, mapFromRef: screen.mapFromRef, operationsShown: screen.operationsShown, menuBtnRef,
    screenHeadingNode: screen.screenHeadingNode, closeShellLayers: layers.closeShellLayers,
    registerCloseDialogs: p.registerCloseDialogs,
  });
  return doors;
}

const cardShownOf = (sheetCard, sheetScope) => (sheetCard == null ? null : {
  ...sheetCard,
  allSpots: (sheetCard.allSpots || []).filter((spot) => sheetScope?.spotKeys?.has(
    heatSpotKey({ id: spot.locationId, name: spot.locationName }),
  ) ?? true),
});

export function useShellSheets({ p, brief, layers, screen, doors, favouritesState }) {
  const areaFromFindRef = useRef(false);
  const areaOpenerRef = useRef(null);
  const sheetCard = layers.sheetKey == null ? null
    : brief.windowCards.find((c) => c.key === layers.sheetKey) || null;
  const sheetCardShown = cardShownOf(sheetCard, layers.sheetScope);
  const indexes = useLocationSheetIndexes({
    locations: p.locations, searchSeed: layers.searchSeed, areaSheet: layers.areaSheet, favouritesState,
    scoreRows: brief.scoreRows,
  });
  useShellBackLayers({
    sheetCard, openSheetLayer: layers.openSheetLayer, areaSheet: layers.areaSheet, setAreaSheet: layers.setAreaSheet,
    mapOpen: screen.mapOpen, mapRoute: screen.mapRoute, mapView: screen.mapView, closeMap: doors.closeMap,
    searchSeed: layers.searchSeed, setSearchSeed: layers.setSearchSeed,
  });
  useLiftToApp({
    evaluationScores: brief.evaluationScores, onEvaluationScoresChange: p.onEvaluationScoresChange,
    seasonalFeatures: brief.briefing?.seasonalFeatures, onSeasonalFeaturesChange: p.onSeasonalFeaturesChange,
  });
  const stackedOverLayer = sheetCard != null || layers.areaSheet != null;
  const modalOpenOverLayer = stackedOverLayer || layers.searchSeed != null;
  return {
    areaFromFindRef, areaOpenerRef, sheetCard, sheetCardShown, ...indexes, stackedOverLayer, modalOpenOverLayer,
  };
}
