import React, { Suspense } from 'react';
import PropTypes from 'prop-types';
import DialogFallback from '../shared/DialogFallback.jsx';
import { AreaSheet } from './shellChunks.js';

/**
 * The shell's area sheet (`shell-app-split-plan.md` W12): the lazy dialog with its stand-in. The shell owns its state
 * and its mount condition, `areaSheet`.
 */
export default function ShellAreaSheet({
  areaSheet, setAreaSheet, guideModal, areaSheetFallback, heatSpots, heatStripCards, detailScoreIndex,
  effectiveReachById, allowedLocationIds, onOpenSpot, onShowOnMap,
}) {
  return (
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
        onOpenSpot={onOpenSpot}
        onShowOnMap={onShowOnMap}
      />
    </Suspense>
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
  onOpenSpot: PropTypes.func,
  onShowOnMap: PropTypes.func,
};
