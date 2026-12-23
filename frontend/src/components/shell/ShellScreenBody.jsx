import React from 'react';
import PropTypes from 'prop-types';
import YourPlacesRow from '../YourPlacesRow.jsx';
import { warmStackedChunks } from './shellChunks.js';
import ShellThisWeek from './ShellThisWeek.jsx';
import FurtherAhead from '../FurtherAhead.jsx';
import { FURTHER_AHEAD_ID, FURTHER_AHEAD_HEADING_ID } from '../../utils/screenSections.js';

/** Your places, This week and Further ahead. */
export default function ShellScreenBody({
    placesHintDue, onDismissPlacesHint, onSettlePlacesHint, heatSpots, heatStripCards, detailScoreIndex,
    effectiveReachById, allowedLocationIds, openYourPlace, openSheetLayer, setAreaSheet, setWeekNode, isMobile, age,
    weekBest, openWeekBest, furtherAheadJumpLabel, openFurtherAhead, watchingCount, comingUpBadge, safety,
    heatPointSets, heatUnratedSets, heatStoodSets, heatGroundSets, picksFacts, reachById, briefing, comingUp,
    comingUpEntryIds, planWindowKeys, showOnMap, forecastDates, NO_FORECAST_DATES, setGraduatedIds, openQuietDays,
    toggleQuietDay, NO_MAP_DOOR, openWindowOnMap, askHighlight, todayStr, light, homeCoords, picksLocked,
    stackedOverLayer, guideModal, setSearchSeed, loading, paneItems, pendingSlow, graduatedIds,
    handleFurtherAheadSeen, goToPlan, comingUpFocus, handleComingUpFocusHandled, comingUpLastSeenDate, markSeen,
    locations,
  }) {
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
  placesHintDue: PropTypes.any,
  onDismissPlacesHint: PropTypes.any,
  onSettlePlacesHint: PropTypes.any,
  heatSpots: PropTypes.any,
  heatStripCards: PropTypes.any,
  detailScoreIndex: PropTypes.any,
  effectiveReachById: PropTypes.any,
  allowedLocationIds: PropTypes.any,
  openYourPlace: PropTypes.any,
  openSheetLayer: PropTypes.any,
  setAreaSheet: PropTypes.any,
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
  heatPointSets: PropTypes.any,
  heatUnratedSets: PropTypes.any,
  heatStoodSets: PropTypes.any,
  heatGroundSets: PropTypes.any,
  picksFacts: PropTypes.any,
  reachById: PropTypes.any,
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
  graduatedIds: PropTypes.any,
  handleFurtherAheadSeen: PropTypes.any,
  goToPlan: PropTypes.any,
  comingUpFocus: PropTypes.any,
  handleComingUpFocusHandled: PropTypes.any,
  comingUpLastSeenDate: PropTypes.any,
  markSeen: PropTypes.any,
  locations: PropTypes.any,
};
