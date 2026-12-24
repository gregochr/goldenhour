import React, { Suspense } from 'react';
import ThisWeekBar from './ThisWeekBar.jsx';
import PlanSafetyNote from './PlanSafetyNote.jsx';
import PaneStatus from './PaneStatus.jsx';
import { WindowFirstHeatStrip } from './shellChunks.js';
import { THIS_WEEK_ID, THIS_WEEK_HEADING_ID } from '../../utils/screenSections.js';
import { NO_FORECAST_DATES, NO_MAP_DOOR } from '../../utils/protoConsts.js';

function ProtoStrip({ p, brief, derived, further, find, doors, ask, sheets, layers, host, age }) {
  const { weekBest, openWindowOnMap, openYourPlace } = find;
  const { showOnMap } = doors;
  const { comingUp, comingUpEntryIds, setGraduatedIds, openQuietDays, toggleQuietDay } = further;
  const {
    heatStripCards, heatPointSets, heatUnratedSets, heatStoodSets, heatGroundSets, heatSpots, reachById,
    effectiveReachById, briefing, todayStr, origin, picksLocked,
  } = brief;
  const { picksFacts, planWindowKeys } = derived;
  const { forecastDates, light, homeCoords } = p;
  const { askHighlight } = ask;
  const { stackedOverLayer } = sheets;
  const { setSearchSeed } = layers;
  const { guideModal } = host.guide;
  return (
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

  );
}

export default function ProtoThisWeek(all) {
  const { brief, derived, further, find, isMobile, age, pendingSlow, setWeekNode } = all;
  const { weekBest, openWeekBest } = find;
  const { furtherAheadJumpLabel, openFurtherAhead, watchingCount, comingUpBadge } = further;
  const { safety } = derived;
  const { loading, paneItems } = brief;
  return (
    <>
      {/* THIS WEEK (one-screen-plan.md O2): the forecast, under a sticky heading that carries the "Further ahead ↓" jump
          and its NEW badge. Its own `<section>` so the heading sticks for exactly as long as the section is on screen and
          is then replaced by Further ahead's, which is a sibling section below. The jump's accessible name carries the
          badge's meaning (the badge span is `aria-hidden`), so the heading's own name stays "This week" (the week's best is a sibling button, never inside it). */}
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
        <ProtoStrip {...all} />

        {/* ⚠️ Always mounted: `PaneStatus` renders its `role="status"` wrapper from the first render (a live region that
            mounts with its text does not announce). */}
        <PaneStatus loading={loading} empty={paneItems.length === 0} pendingSlow={pendingSlow} />
      </section>
    </>
  );
}
