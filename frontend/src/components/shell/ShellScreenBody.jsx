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
    placesHintDue, onDismissPlacesHint, onSettlePlacesHint, forecastDates, locations,
  } = p;
  const {
    heatSpots, heatStripCards, effectiveReachById, allowedLocationIds, todayStr, comingUpLastSeenDate,
  } = data;
  const {
    detailScoreIndex,
  } = sheet;
  const {
    openYourPlace,
  } = map;
  const {
    openSheetLayer, setAreaSheet,
  } = layers;
  const {
    comingUp, graduatedIds, handleFurtherAheadSeen, markSeen,
  } = feed;
  const {
    showOnMap,
  } = doors;
  const {
    comingUpFocus, handleComingUpFocusHandled,
  } = ahead;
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
        lens={lens} isMobile={isMobile} age={age} map={map} feed={feed} openFurtherAhead={openFurtherAhead}
        derived={derived} data={data} doors={doors} p={p} NO_FORECAST_DATES={NO_FORECAST_DATES} ahead={ahead}
        NO_MAP_DOOR={NO_MAP_DOOR} controls={controls} stackedOverLayer={stackedOverLayer} guideModal={guideModal}
        layers={layers} pendingSlow={pendingSlow}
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
