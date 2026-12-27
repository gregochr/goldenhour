import React, { lazy, Suspense } from 'react';
import { loadMapChunk } from '../../utils/mapChunk.js';
import asChunkLoad from '../../utils/chunkLoad.js';
import ChunkErrorBoundary from '../shared/ChunkErrorBoundary.jsx';

// Code-split the heavy subtrees so they stay out of the initial bundle: the Leaflet map stack and
// the admin-only Manage view. They load on demand behind the Suspense boundaries. The map chunk is
// PRELOADED on idle after first paint (`preloadMapChunk` in `useMapDateDomain`) for a reader with forecast data, so the
// first open of the map view is instant; the pane itself mounts on that first open
// (`docs/engineering/one-screen-plan.md` D10).
const WindowFirstMapPane = lazy(loadMapChunk);
const ManageView = lazy(() => asChunkLoad(import('../ManageView.jsx')));

/** Lightweight fallback shown while a lazily-loaded view chunk is fetched. */
function ViewFallback() {
  return (
    <div className="flex justify-center py-16">
      <p className="text-ink-2 animate-pulse">Loading…</p>
    </div>
  );
}

/**
 * The map pane's element, for the shell's {@code mapPane} prop (shell-app-split-plan.md, step A9). A builder rather
 * than a component, so the shell still sees an element (or the {@code null} {@code AppMain} passes while there is nothing
 * to map): it decides on {@code mapPane != null}, and a component in that slot would never be null. Built on every
 * render it is called from, exactly as the inline element was; nothing here is memoised.
 *
 * @param {object} inputs the hook results the pane's props come from
 * @param {object} inputs.dateDomain what {@code useMapDateDomain} returned
 * @param {object} inputs.handoffs what {@code useMapHandoffs} returned
 * @param {object} inputs.forecasts what {@code useForecasts} returned
 * @param {object} inputs.reader what {@code useReaderSettings} returned
 * @param {Map<string, object>} inputs.briefingScores the briefing's evaluation scores, lifted from the Plan shell
 * @param {Array<object>} inputs.seasonalFeatures the seasonal features, lifted from the Plan shell
 * @param {function} inputs.onOpenSettings opens the settings dialog on the home field
 * @returns {React.ReactElement} the lazy map pane inside its Suspense and chunk error boundary
 */
export function buildMapPane({
  dateDomain, handoffs, forecasts, reader, briefingScores, seasonalFeatures, onOpenSettings,
}) {
  return (
    <ChunkErrorBoundary variant="block" label="the map" onlyChunkErrors>
      <Suspense fallback={<ViewFallback />}>
        <WindowFirstMapPane
          locations={dateDomain.visibleLocations}
          dates={dateDomain.allDates}
          selectedDate={dateDomain.effectiveDate}
          onSelectDate={dateDomain.selectDate}
          dateChoice={dateDomain.dateChoice}
          // Without this the pane's event type is whatever it derived at mount — and
          // because this pane is never unmounted, opening the map at dawn and returning
          // after sunset would still show the morning's event.
          autoEventType={dateDomain.autoSelection?.eventType ?? null}
          handoff={handoffs.mapTabHandoff}
          findPick={handoffs.mapFindPick}
          findOpen={handoffs.mapFindOpen}
          briefingScores={briefingScores}
          // The Map tab's older-day fetch (outcome-rating-plan.md §2 #2): `useForecasts` owns
          // the fetch and merges the day into `locations`, so `allDates` above widens by itself.
          onLoadOlderDay={forecasts.loadOlderDay}
          olderDayLoading={forecasts.olderDayLoading}
          loadedPastDays={forecasts.loadedPastDays}
          emptyPastDays={forecasts.emptyPastDays}
          seasonalFeatures={seasonalFeatures}
          homeCoords={reader.homeCoords}
          // Threaded to the Map pane (map-mobile-sheet-plan.md M4) — unread by any UI until M5, which is
          // why nothing in `App` calls `saveTideMode` itself.
          mapTideMode={reader.mapTideMode}
          saveTideMode={reader.saveTideMode}
          onOpenSettings={onOpenSettings}
        />
      </Suspense>
    </ChunkErrorBoundary>
  );
}

/**
 * The Operations pane's element, for the shell's {@code operationsPane} prop (step A9): the lazy admin view behind
 * the same fallback. Built only for an admin, by the caller's own gate; see {@link buildMapPane} for why this is a
 * builder.
 *
 * @param {object} inputs the hook results the pane's props come from
 * @param {{refresh: function}} inputs.forecasts what {@code useForecasts} returned (its {@code refresh} is what the
 *   view calls when a run completes)
 * @returns {React.ReactElement} the lazy Operations view inside its Suspense and chunk error boundary
 */
export function buildOperationsPane({ forecasts }) {
  return (
    <ChunkErrorBoundary variant="block" label="Operations" onlyChunkErrors>
      <Suspense fallback={<ViewFallback />}>
        <ManageView onComplete={forecasts.refresh} />
      </Suspense>
    </ChunkErrorBoundary>
  );
}
