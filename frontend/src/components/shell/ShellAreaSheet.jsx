import React, { Suspense } from 'react';
import PropTypes from 'prop-types';
import ChunkErrorBoundary from '../shared/ChunkErrorBoundary.jsx';
import DialogFallback from '../shared/DialogFallback.jsx';
import { AreaSheet } from './shellChunks.js';

/**
 * The shell's area sheet (`shell-app-split-plan.md` W12, F7): the lazy dialog with its stand-in, which of its doors onto
 * the map it offers, and where a place opened from a row returns focus. The shell owns its state and its mount condition,
 * `areaSheet`.
 */
export default function ShellAreaSheet({
  areaSheet, setAreaSheet, guideModal, areaSheetFallback, heatSpots, heatStripCards, detailScoreIndex,
  effectiveReachById, allowedLocationIds, hasMapDoor, canShowOnMap, areaFromFindRef, areaOpenerRef, findButton,
  openPlaceOnMap, showAreaOnMap,
}) {
  /** A spot row: the map on that place, focus back to Find or the chip the sheet came through. */
  const openSpot = (spot) => openPlaceOnMap(spot, areaFromFindRef.current ? findButton() : areaOpenerRef.current);
  // Outside the Suspense: a chunk that fails to load takes down this dialog only. Back is the shell's layer
  // (`useShellBackLayers`), so the boundary registers none.
  return (
    <ChunkErrorBoundary
      variant="overlay"
      label={areaSheet.name}
      onClose={() => setAreaSheet(null)}
      restoreFocus={areaSheetFallback}
      backLayer={false}
      stacked={guideModal}
      onlyChunkErrors
    >
      <Suspense
        fallback={(
          <DialogFallback
            label={areaSheet.name}
            data-testid="area-sheet-fallback"
            stacked={guideModal}
            onClose={() => setAreaSheet(null)}
            restoreFocus={areaSheetFallback}
          />
        )}
      >
        <AreaSheet
          key={areaSheet.id}
          area={areaSheet}
          spots={heatSpots}
          windows={heatStripCards}
          scoreIndex={detailScoreIndex}
          reachById={effectiveReachById}
          allowedLocationIds={allowedLocationIds}
          stacked={guideModal}
          restoreFocusFallback={areaSheetFallback}
          onClose={() => setAreaSheet(null)}
          onOpenSpot={hasMapDoor ? openSpot : null}
          onShowOnMap={canShowOnMap ? showAreaOnMap : null}
        />
      </Suspense>
    </ChunkErrorBoundary>
  );
}

ShellAreaSheet.propTypes = {
  areaSheet: PropTypes.object.isRequired,
  setAreaSheet: PropTypes.func.isRequired,
  guideModal: PropTypes.bool,
  areaSheetFallback: PropTypes.func.isRequired,
  heatSpots: PropTypes.array.isRequired,
  heatStripCards: PropTypes.array.isRequired,
  detailScoreIndex: PropTypes.object,
  effectiveReachById: PropTypes.instanceOf(Map),
  allowedLocationIds: PropTypes.array,
  hasMapDoor: PropTypes.bool.isRequired,
  canShowOnMap: PropTypes.bool.isRequired,
  areaFromFindRef: PropTypes.shape({ current: PropTypes.bool }).isRequired,
  areaOpenerRef: PropTypes.shape({ current: PropTypes.any }).isRequired,
  findButton: PropTypes.func.isRequired,
  openPlaceOnMap: PropTypes.func.isRequired,
  showAreaOnMap: PropTypes.func.isRequired,
};
