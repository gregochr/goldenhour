import React from 'react';
import PropTypes from 'prop-types';
import YourPlacesRow from '../YourPlacesRow.jsx';
import { warmStackedChunks } from './shellChunks.js';
import ShellThisWeek from './ShellThisWeek.jsx';
import FurtherAhead from '../FurtherAhead.jsx';
import { FURTHER_AHEAD_ID, FURTHER_AHEAD_HEADING_ID } from '../../utils/screenSections.js';

/** Your places, This week and Further ahead. */
export default function ShellScreenBody({
    p, data, sheet, map, layers, lens, isMobile, age, feed, openFurtherAhead, derived, doors, NO_FORECAST_DATES,
    ahead, NO_MAP_DOOR, controls, stackedOverLayer, guideModal, pendingSlow, goToPlan,
  }) {
  const {
    placesHintDue, onDismissPlacesHint, onSettlePlacesHint, forecastDates, light, homeCoords, locations,
  } = p;
  const {
    heatSpots, heatStripCards, effectiveReachById, allowedLocationIds, heatPointSets, heatUnratedSets, heatStoodSets,
    heatGroundSets, reachById, briefing, todayStr, picksLocked, loading, paneItems, comingUpLastSeenDate,
  } = data;
  const { detailScoreIndex } = sheet;
  const { openYourPlace, weekBest, openWeekBest, openWindowOnMap } = map;
  const { openSheetLayer, setAreaSheet, setSearchSeed } = layers;
  const { setWeekNode } = lens;
  const {
    furtherAheadJumpLabel, watchingCount, comingUpBadge, comingUp, comingUpEntryIds, setGraduatedIds, graduatedIds,
    handleFurtherAheadSeen, markSeen,
  } = feed;
  const { safety, picksFacts, planWindowKeys } = derived;
  const { showOnMap } = doors;
  const { openQuietDays, toggleQuietDay, comingUpFocus, handleComingUpFocusHandled } = ahead;
  const { askHighlight } = controls;
  return (
    <>
        <YourPlacesRow
          hintDue={placesHintDue}
          onDismissHint={onDismissPlacesHint}
          onSettleHint={onSettlePlacesHint}
          spots={heatSpots}
          windows={heatStripCards}
          scoreIndex={detailScoreIndex}
          reachById={effectiveReachById}
          allowedLocationIds={allowedLocationIds}
          onOpenWindow={openYourPlace}
          onOpenPlace={(spot) => {
            warmStackedChunks();
            openSheetLayer({ spot });
          }}
          onOpenArea={(area) => {
            warmStackedChunks();
            setAreaSheet(area);
          }}
        />
      {/* THIS WEEK (one-screen-plan.md O2): the forecast, under a sticky heading that carries the "Further ahead ↓" jump
          and its NEW badge. Its own `<section>` so the heading sticks for exactly as long as the section is on screen and
          is then replaced by Further ahead's, which is a sibling section below. The jump's accessible name carries the
          badge's meaning (the badge span is `aria-hidden`), so the heading's own name stays "This week" (the week's best is a sibling button, never inside it). */}
      <ShellThisWeek
        setWeekNode={setWeekNode} isMobile={isMobile} age={age} weekBest={weekBest} openWeekBest={openWeekBest}
        furtherAheadJumpLabel={furtherAheadJumpLabel} openFurtherAhead={openFurtherAhead}
        watchingCount={watchingCount} comingUpBadge={comingUpBadge} safety={safety} heatStripCards={heatStripCards}
        heatPointSets={heatPointSets} heatUnratedSets={heatUnratedSets} heatStoodSets={heatStoodSets}
        heatGroundSets={heatGroundSets} picksFacts={picksFacts} heatSpots={heatSpots} reachById={reachById}
        effectiveReachById={effectiveReachById} briefing={briefing} comingUp={comingUp}
        comingUpEntryIds={comingUpEntryIds} planWindowKeys={planWindowKeys} showOnMap={showOnMap}
        forecastDates={forecastDates} NO_FORECAST_DATES={NO_FORECAST_DATES} setGraduatedIds={setGraduatedIds}
        openQuietDays={openQuietDays} toggleQuietDay={toggleQuietDay} NO_MAP_DOOR={NO_MAP_DOOR}
        openWindowOnMap={openWindowOnMap} openYourPlace={openYourPlace} askHighlight={askHighlight}
        todayStr={todayStr} light={light} homeCoords={homeCoords} picksLocked={picksLocked}
        stackedOverLayer={stackedOverLayer} guideModal={guideModal} setSearchSeed={setSearchSeed} loading={loading}
        paneItems={paneItems} pendingSlow={pendingSlow}
      />
      <FurtherAhead
        id={FURTHER_AHEAD_ID}
        headingId={FURTHER_AHEAD_HEADING_ID}
        graduatedIds={graduatedIds}
        onHeadingSeen={handleFurtherAheadSeen}
        status={comingUp.status}
        events={comingUp.events}
        todayStr={todayStr}
        onRetry={comingUp.retry}
        onGoToPlan={goToPlan}
        onShowOnMap={showOnMap ?? NO_MAP_DOOR}
        focusRequest={comingUpFocus}
        onFocusHandled={handleComingUpFocusHandled}
        comingUpLastSeenDate={comingUpLastSeenDate}
        forecastDates={showOnMap ? forecastDates : NO_FORECAST_DATES}
        onMarkSeen={markSeen}
        locations={locations}
      />

    </>
  );
}

ShellScreenBody.propTypes = {
  p: PropTypes.any,
  data: PropTypes.any,
  sheet: PropTypes.any,
  map: PropTypes.any,
  layers: PropTypes.any,
  lens: PropTypes.any,
  isMobile: PropTypes.any,
  age: PropTypes.any,
  feed: PropTypes.any,
  openFurtherAhead: PropTypes.any,
  derived: PropTypes.any,
  doors: PropTypes.any,
  NO_FORECAST_DATES: PropTypes.any,
  ahead: PropTypes.any,
  NO_MAP_DOOR: PropTypes.any,
  controls: PropTypes.any,
  stackedOverLayer: PropTypes.any,
  guideModal: PropTypes.any,
  pendingSlow: PropTypes.any,
  goToPlan: PropTypes.any,
};
