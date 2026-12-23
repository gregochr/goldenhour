import React, { Suspense } from 'react';
import PropTypes from 'prop-types';
import DialogFallback from '../shared/DialogFallback.jsx';
import { PlanSearch } from './shellChunks.js';

/**
 * The shell's Find (`shell-app-split-plan.md` W12): the lazy search box with its stand-in. The shell owns its state, its
 * picks and its mount condition, `searchSeed != null`.
 */
export default function ShellFind({
  searchSeed, setSearchSeed, guideModal, mapOpen, mapFindWindows, heatStripCards, regions, heatSpots, origin,
  effectiveReachById, detailScoreIndex, planScopeNames, areaFind, pickFindRegion, pickFindWindow, pickFindLocation,
  pickFindArea,
}) {
  return (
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
        // ⚠️ CLOSES ANY SHEET LAYER IN THE SAME COMMIT, and that is the P8 invariant rather than
        // tidiness. (Not an ordering: React batches both setters out of one handler, so the
        // unmount and the origin change land together and there is no frame in which a sheet
        // is rendered against the new origin — a stronger guarantee than "close, then move".)
        // Moving the origin with a sheet up would swap `effectiveReachById` underneath it: the drive, the
        // base named beside it, the outside badge and every leave-by would re-derive while the reader looks at
        // them. P8 refused to build exactly that, and M4.3's `Plan from <region>` footer is specified as
        // close-then-move for the same reason — two contradictory semantics for one action on
        // one screen is what this avoids.
        // ⚠️ `openSheetLayer(null)` as well — the SAME rule, applied at every route that moves
        // the origin rather than only at the reachable ones. Moving it with a location sheet up
        // is the exact thing M4.3's close-then-move footer goes to trouble to prevent: the
        // drive, the base named beside it, the outside badge and every departure would all
        // change under the reader.
        // ⚠️ It is NOT here because search can sit over that sheet — it cannot. The third layer is refused
        // outright: all three routes into search guard on `stackedOverLayer`, which counts `sheetSpot`, so the
        // supported stack is two deep — an area sheet under a place sheet, or search alone (plan-matrix §4 A22).
        // So this arm cannot fire with a sheet up today. It stays because the invariant is
        // stated once per route — the ☰ menu's `onGoHome` (in the shell) and the sheet's own footer state it too —
        // and a route added later inherits it instead of rediscovering why this one was
        // exempt. One rule, every route.
        // Per tab since F1: Plan and Coming up plan from the region (the line above is why any sheet
        // closes in the same commit); the Map only pans and frames it — see `pickFindRegion`.
        onPickRegion={pickFindRegion}
        // ⚠️ The same belt here, and for the reason above rather than a new one: nothing can be over search
        // when a pick fires, because a sheet layer is what refuses search. A pick on a window selects it on the
        // Map (`pickFindWindow`), which closes any sheet through `closeShellLayers` first.
        onPickWindow={pickFindWindow}
        // P8: a location result opens that place's own six-window timeline rather than jumping
        // straight to the map. The map is not lost — the sheet's footer carries it and names
        // the window it opens.
        //
        // Closes any sheet first, for the same reason `onPickRegion` above does: arriving from search is a
        // different gesture from reading a sheet, and it is the one the shell's own "closes FIRST" rule already
        // governs everywhere else.
        onPickLocation={pickFindLocation}
        areas={areaFind.directory}
        areaOutlook={areaFind.outlook}
        onPickArea={pickFindArea}
      />
    </Suspense>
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
};
