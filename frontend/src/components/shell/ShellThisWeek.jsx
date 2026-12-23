import React from 'react';
import PropTypes from 'prop-types';
import { THIS_WEEK_ID, THIS_WEEK_HEADING_ID } from '../../utils/screenSections.js';
import ThisWeekBar from './ThisWeekBar.jsx';
import PlanSafetyNote from './PlanSafetyNote.jsx';
import { Suspense } from 'react';
import { WindowFirstHeatStrip } from './shellChunks.js';
import PaneStatus from './PaneStatus.jsx';

/** The "This week" section. */
export default function ShellThisWeek({
    setWeekNode, isMobile, age, weekBest, openWeekBest, furtherAheadJumpLabel, openFurtherAhead, watchingCount,
    comingUpBadge, safety, heatStripCards, heatPointSets, heatUnratedSets, heatStoodSets, heatGroundSets, picksFacts,
    heatSpots, reachById, effectiveReachById, briefing, comingUp, comingUpEntryIds, planWindowKeys, showOnMap,
    forecastDates, NO_FORECAST_DATES, setGraduatedIds, openQuietDays, toggleQuietDay, NO_MAP_DOOR, openWindowOnMap,
    openYourPlace, askHighlight, todayStr, light, homeCoords, picksLocked, stackedOverLayer, guideModal,
    setSearchSeed, loading, paneItems, pendingSlow,
  }) {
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
        <Suspense fallback={null}>
          <WindowFirstHeatStrip
            bestWindow={weekBest ? { date: weekBest.date, eventType: weekBest.eventType } : null}
            cards={heatStripCards}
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
            /* The served topics, for the matrix's scope filter (plan-matrix A8). Read straight off
               the briefing rather than through a derivation, because the join key is the topic's
               OWN `eventType` + `date` and any client re-shaping is a chance to lose the NIGHT
               bucketing. */
            hotTopics={briefing?.hotTopics}
            // The day header's topic pills (glance-topic-strip-plan.md): the same Map door, forecast dates and
            // window keys the Coming up block they replaced was handed, so a pill's routes are unchanged.
            comingUpEntries={comingUp.events?.entries}
            renderedEntryIds={comingUpEntryIds}
            openableKeys={planWindowKeys}
            forecastDates={showOnMap ? forecastDates : NO_FORECAST_DATES}
            onLaneEntryIds={setGraduatedIds}
            quietOpen={openQuietDays}
            onQuietToggle={toggleQuietDay}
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
            onSearchRegion={(regionName) => { if (stackedOverLayer || guideModal) return; setSearchSeed(regionName); }}
          />
        </Suspense>

        {/* ⚠️ Always mounted: `PaneStatus` renders its `role="status"` wrapper from the first render (a live region that
            mounts with its text does not announce). */}
        <PaneStatus loading={loading} empty={paneItems.length === 0} pendingSlow={pendingSlow} />
      </section>

      {/* FURTHER AHEAD (D5): Coming up's almanac, as the bottom section of the screen. It lists what This week does not
          already draw as a lane (`graduatedIds`, reported by the heat strip; runs stay listed), and the one-off NEW-badge bootstrap fires
          when its heading first reaches the viewport (D6). */}

    </>
  );
}

ShellThisWeek.propTypes = {
  setWeekNode: PropTypes.any,
  isMobile: PropTypes.any,
  age: PropTypes.any,
  weekBest: PropTypes.any,
  openWeekBest: PropTypes.any,
  furtherAheadJumpLabel: PropTypes.any,
  openFurtherAhead: PropTypes.any,
  watchingCount: PropTypes.any,
  comingUpBadge: PropTypes.any,
  safety: PropTypes.any,
  heatStripCards: PropTypes.any,
  heatPointSets: PropTypes.any,
  heatUnratedSets: PropTypes.any,
  heatStoodSets: PropTypes.any,
  heatGroundSets: PropTypes.any,
  picksFacts: PropTypes.any,
  heatSpots: PropTypes.any,
  reachById: PropTypes.any,
  effectiveReachById: PropTypes.any,
  briefing: PropTypes.any,
  comingUp: PropTypes.any,
  comingUpEntryIds: PropTypes.any,
  planWindowKeys: PropTypes.any,
  showOnMap: PropTypes.any,
  forecastDates: PropTypes.any,
  NO_FORECAST_DATES: PropTypes.any,
  setGraduatedIds: PropTypes.any,
  openQuietDays: PropTypes.any,
  toggleQuietDay: PropTypes.any,
  NO_MAP_DOOR: PropTypes.any,
  openWindowOnMap: PropTypes.any,
  openYourPlace: PropTypes.any,
  askHighlight: PropTypes.any,
  todayStr: PropTypes.any,
  light: PropTypes.any,
  homeCoords: PropTypes.any,
  picksLocked: PropTypes.any,
  stackedOverLayer: PropTypes.any,
  guideModal: PropTypes.any,
  setSearchSeed: PropTypes.any,
  loading: PropTypes.any,
  paneItems: PropTypes.any,
  pendingSlow: PropTypes.any,
};
