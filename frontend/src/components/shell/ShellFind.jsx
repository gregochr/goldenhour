import React, { Suspense } from 'react';
import PropTypes from 'prop-types';
import ChunkErrorBoundary from '../shared/ChunkErrorBoundary.jsx';
import DialogFallback from '../shared/DialogFallback.jsx';
import { PlanSearch } from './shellChunks.js';

/**
 * The shell's Find (`shell-app-split-plan.md` W12): the lazy search box with its stand-in. The shell owns its state, its
 * picks and its mount condition, `searchSeed != null`.
 */
export default function ShellFind({
  searchSeed, setSearchSeed, guideModal, mapOpen, mapFindWindows, heatStripCards, regions, heatSpots, origin,
  effectiveReachById, detailScoreIndex, planScopeNames, areaFind, pickFindRegion, pickFindWindow, pickFindLocation,
  pickFindArea, placesPickable,
}) {
  // Outside the Suspense: a chunk that fails to load takes down this dialog only. Back is the shell's layer
  // (`useShellBackLayers`), so the boundary registers none.
  return (
    <ChunkErrorBoundary
      variant="overlay"
      label="Search"
      onClose={() => setSearchSeed(null)}
      backLayer={false}
      stacked={guideModal}
      onlyChunkErrors
    >
      <Suspense
        fallback={(
          // Escape must cancel Find, not reach the map view under it, while the chunk is on its way. Back is already
          // covered: the shell registers that layer from `searchSeed`.
          <DialogFallback
            label="Search days, regions, areas and places"
            data-testid="plan-search-fallback"
            stacked={guideModal}
            onClose={() => setSearchSeed(null)}
          />
        )}
      >
        <PlanSearch
          key={searchSeed}
          stacked={guideModal}
          initialQuery={searchSeed}
          context={mapOpen ? 'map' : 'screen'}
          windows={mapOpen ? mapFindWindows : heatStripCards}
          regions={regions}
          locations={heatSpots}
          originId={origin?.id ?? null}
          // The figure and sub-line columns (M3.4). Every one is a value some other surface on
          // this page already draws — the sheet's id-first ratings, the page's reach map and its
          // planning area — handed over rather than re-derived, so the box cannot state a
          // different answer from the thing it opens. (The window figure needs no prop at all:
          // `heatStripCards` already carries each window's own `bestReach`.)
          reachById={effectiveReachById}
          scoreIndex={detailScoreIndex}
          scopeRegionNames={planScopeNames}
          origin={origin ?? null}
          onClose={() => setSearchSeed(null)}
          // Per tab since F1: Plan and Coming up plan from the region (the region pick closes any
          // sheet layer in the same commit); the Map only pans and frames it — see `pickFindRegion`.
          onPickRegion={pickFindRegion}
          // A window pick selects it on the Map (`pickFindWindow`), which closes any sheet through `closeShellLayers`
          // first; a place pick opens the map on the place, for the same reason.
          onPickWindow={pickFindWindow}
          onPickLocation={placesPickable ? pickFindLocation : null}
          areas={areaFind.directory}
          areaOutlook={areaFind.outlook}
          onPickArea={pickFindArea}
        />
      </Suspense>
    </ChunkErrorBoundary>
  );
}

ShellFind.propTypes = {
  searchSeed: PropTypes.string.isRequired,
  setSearchSeed: PropTypes.func.isRequired,
  guideModal: PropTypes.bool,
  mapOpen: PropTypes.bool.isRequired,
  mapFindWindows: PropTypes.array.isRequired,
  heatStripCards: PropTypes.array.isRequired,
  regions: PropTypes.array,
  heatSpots: PropTypes.array.isRequired,
  origin: PropTypes.object,
  effectiveReachById: PropTypes.instanceOf(Map),
  detailScoreIndex: PropTypes.object,
  planScopeNames: PropTypes.arrayOf(PropTypes.string),
  areaFind: PropTypes.object.isRequired,
  pickFindRegion: PropTypes.func.isRequired,
  pickFindWindow: PropTypes.func.isRequired,
  pickFindLocation: PropTypes.func.isRequired,
  pickFindArea: PropTypes.func.isRequired,
  /** Whether a place pick has a map to open; without one, Find offers no place rows. */
  placesPickable: PropTypes.bool.isRequired,
};
