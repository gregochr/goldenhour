import React, { Suspense, useLayoutEffect } from 'react';
import PropTypes from 'prop-types';
import ThisWeekBar from './ThisWeekBar.jsx';
import PlanSafetyNote from './PlanSafetyNote.jsx';
import PaneStatus from './PaneStatus.jsx';
import { WindowFirstHeatStrip } from './shellChunks.js';
import ChunkErrorBoundary from '../shared/ChunkErrorBoundary.jsx';
import { THIS_WEEK_HEADING_ID, THIS_WEEK_ID } from '../../utils/screenSections.js';
import { NO_FORECAST_DATES, NO_MAP_DOOR } from '../../utils/shellTables.js';
import { formatRelativeAge } from '../../utils/relativeTime.js';

/**
 * Rendered after the strip, inside its {@code Suspense}: a layout effect that runs only once the strip has committed,
 * before the paint, so what waited for it (Further ahead, the reserve) changes in the same frame.
 */
function StripDrawn({ ready, onDrawn }) {
  useLayoutEffect(() => {
    if (ready) onDrawn();
  }, [ready, onDrawn]);
  return null;
}

StripDrawn.propTypes = {
  ready: PropTypes.bool.isRequired,
  onDrawn: PropTypes.func.isRequired,
};

/**
 * The strip behind its {@code Suspense} and chunk boundary. A strip whose chunk fails will never draw, so what waits for
 * it is released ({@code onFailed}).
 */
function StripBoundary({ onDrawn, children }) {
  return (
    <ChunkErrorBoundary variant="block" label="this week's forecast" onFailed={onDrawn} onlyChunkErrors>
      <Suspense fallback={null}>{children}</Suspense>
    </ChunkErrorBoundary>
  );
}

StripBoundary.propTypes = {
  onDrawn: PropTypes.func.isRequired,
  children: PropTypes.node.isRequired,
};

/** What the strip is handed while its first drawing is held: it draws nothing, and its chunk still loads. */
const NO_CARDS = Object.freeze([]);

/**
 * This week, the screen's first section (`shell-app-split-plan.md` F7): its bar, the safety note, the heat strip with
 * the doors its cards open, and the pane's status. The shell owns every value and door it is handed.
 */
export default function ShellThisWeek({
  setWeekNode, isMobile, generatedAt, weekBest, openWeekBest, furtherAheadJumpLabel, openFurtherAhead, watchingCount,
  comingUpBadge, safety, heatStripCards, heatPointSets, heatUnratedSets, heatStoodSets, heatGroundSets, picksFacts,
  heatSpots, reachById, effectiveReachById, hotTopics, comingUpEntries, comingUpEntryIds, planWindowKeys, showOnMap,
  forecastDates, setGraduatedIds, openQuietDays, toggleQuietDay, laneBlocks, openWindowOnMap, openYourPlace, askHighlight,
  todayStr, light, origin, homeCoords, picksLocked, searchHeld, setSearchSeed, loading, empty,
  holding = false, phase, onStripDrawn,
}) {
  // The shared tiers, not a local copy: `generatedAt` is a zone-less UTC instant, and the one
  // formatter that already knows that is the one that appends the Z. Hand-rolling it here read an
  // hour young in BST — parsing bare takes the string as local, so a 34-minute-old forecast said
  // "1h ago". Caught by looking at the running app, not by a test.
  const age = formatRelativeAge(generatedAt);
  const drawn = phase === 'drawn';
  return (
    <>
    <section
      id={THIS_WEEK_ID}
      ref={setWeekNode}
      aria-labelledby={THIS_WEEK_HEADING_ID}
      className="wf-sec wf-this-week"
      data-testid="this-week"
    >
      <ThisWeekBar
        isMobile={isMobile}
        age={age}
        weekBest={weekBest}
        openWeekBest={openWeekBest}
        furtherAheadJumpLabel={furtherAheadJumpLabel}
        openFurtherAhead={openFurtherAhead}
        watchingCount={watchingCount}
        comingUpBadge={comingUpBadge}
      />

      {/* The hazard notice, page-level for the reason the memo records: the card list that used
          to guarantee it is on screen whenever a topic is has been deleted. */}
      <PlanSafetyNote safety={safety} />

      {/* THE PLAN. Six pictures in a day × event grid, each one the control that opens its own
          window's popup — the strip stopped being an index into a list at M1 and the list itself
          goes at M2. Inside the greyed region, because it is forecast content. */}
      <StripBoundary onDrawn={onStripDrawn}>
        <WindowFirstHeatStrip
          bestWindow={weekBest ? { date: weekBest.date, eventType: weekBest.eventType } : null}
          cards={holding ? NO_CARDS : heatStripCards}
          pointSets={heatPointSets}
          unratedSets={heatUnratedSets}
          stoodSets={heatStoodSets}
          // Outside the reader's sub-regions (S5b-1): a body shaped by their picks hands the strip each window's
          // two grounds and the facts for its key and note. Both are null/empty for every other reader.
          groundSets={heatGroundSets}
          picks={picksFacts}
          spots={heatSpots}
          reachById={reachById}
          fieldReachById={effectiveReachById}
          /* The served topics, for the matrix's scope filter (plan-matrix A8). Passed on as served, because
             the join key is the topic's OWN `eventType` + `date` and any client re-shaping is a chance to lose
             the NIGHT bucketing. */
          hotTopics={hotTopics}
          // The day header's topic pills (glance-topic-strip-plan.md): the same Map door, forecast dates and
          // window keys the Coming up block they replaced was handed, so a pill's routes are unchanged.
          comingUpEntries={comingUpEntries}
          renderedEntryIds={comingUpEntryIds}
          openableKeys={planWindowKeys}
          forecastDates={showOnMap ? forecastDates : NO_FORECAST_DATES}
          onLaneEntryIds={setGraduatedIds}
          quietOpen={openQuietDays}
          onQuietToggle={toggleQuietDay}
          lanesOpen={laneBlocks.open} onLanesToggle={laneBlocks.toggle}
          onShowOnMap={showOnMap ?? NO_MAP_DOOR}
          onOpenLaneOnMap={openWindowOnMap}
          onOpenWatched={openYourPlace}
          highlightKeys={askHighlight}
          todayStr={todayStr}
          runAge={age}
          light={light}
          onOpenWindow={openWindowOnMap}
          origin={origin ?? null}
          homeCoords={homeCoords}
          picksLocked={picksLocked}
          onSearchRegion={(regionName) => { if (searchHeld) return; setSearchSeed(regionName); }}
        />
        <StripDrawn ready={!holding && heatStripCards.length > 0 && heatSpots.length > 0} onDrawn={onStripDrawn} />
      </StripBoundary>

      {/* ⚠️ Always mounted: `PaneStatus` renders its `role="status"` wrapper from the first render (a live region that
          mounts with its text does not announce). */}
      <PaneStatus loading={loading || !drawn} empty={empty || !drawn} pendingSlow={phase === 'slow'} />
    </section>
    {/* While This week is still to be drawn, this holds the space below it so the footer stays under the fold and
        nothing moves when the cards arrive. It goes in the same commit as the strip appears. */}
    {!drawn && <div className="wf-draw-reserve" aria-hidden="true" data-testid="draw-reserve" />}
    </>
  );
}

ShellThisWeek.propTypes = {
  setWeekNode: PropTypes.func.isRequired,
  isMobile: PropTypes.bool.isRequired,
  generatedAt: PropTypes.string,
  weekBest: PropTypes.shape({
    date: PropTypes.string,
    eventType: PropTypes.string,
    name: PropTypes.string,
    place: PropTypes.string,
    rating: PropTypes.number,
    region: PropTypes.string,
    word: PropTypes.string,
  }),
  openWeekBest: PropTypes.func.isRequired,
  furtherAheadJumpLabel: PropTypes.string,
  openFurtherAhead: PropTypes.func.isRequired,
  watchingCount: PropTypes.number.isRequired,
  comingUpBadge: PropTypes.object,
  safety: PropTypes.object,
  heatStripCards: PropTypes.array.isRequired,
  heatPointSets: PropTypes.instanceOf(Map),
  heatUnratedSets: PropTypes.instanceOf(Map),
  heatStoodSets: PropTypes.instanceOf(Map),
  heatGroundSets: PropTypes.instanceOf(Map),
  picksFacts: PropTypes.object,
  heatSpots: PropTypes.array.isRequired,
  reachById: PropTypes.instanceOf(Map),
  effectiveReachById: PropTypes.instanceOf(Map),
  hotTopics: PropTypes.array,
  comingUpEntries: PropTypes.array,
  comingUpEntryIds: PropTypes.oneOfType([PropTypes.instanceOf(Set), PropTypes.arrayOf(PropTypes.string)]),
  planWindowKeys: PropTypes.instanceOf(Set),
  showOnMap: PropTypes.func,
  forecastDates: PropTypes.arrayOf(PropTypes.string),
  setGraduatedIds: PropTypes.func.isRequired,
  openQuietDays: PropTypes.instanceOf(Set),
  toggleQuietDay: PropTypes.func.isRequired,
  /** The `date:block` lane blocks opened past their cap, and the toggle. */
  laneBlocks: PropTypes.shape({ open: PropTypes.instanceOf(Set), toggle: PropTypes.func }).isRequired,
  openWindowOnMap: PropTypes.func.isRequired,
  openYourPlace: PropTypes.func.isRequired,
  askHighlight: PropTypes.instanceOf(Map),
  todayStr: PropTypes.string,
  light: PropTypes.object,
  origin: PropTypes.object,
  homeCoords: PropTypes.object,
  picksLocked: PropTypes.bool,
  searchHeld: PropTypes.bool.isRequired,
  setSearchSeed: PropTypes.func.isRequired,
  loading: PropTypes.bool,
  empty: PropTypes.bool.isRequired,
  /** The first drawing is being held back (`useFirstDrawHold`, run for the shell by `useShellFurtherAhead`): no cards. */
  holding: PropTypes.bool,
  /** `useThisWeekDrawn`: until 'drawn' the pane says it is loading and the reserve holds the space below. */
  phase: PropTypes.oneOf(['waiting', 'slow', 'drawn']).isRequired,
  onStripDrawn: PropTypes.func.isRequired,
};
