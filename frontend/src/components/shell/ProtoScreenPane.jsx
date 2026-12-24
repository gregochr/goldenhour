import React from 'react';
import YourPlacesRow from '../YourPlacesRow.jsx';
import FurtherAhead from '../FurtherAhead.jsx';
import ProtoThisWeek from './ProtoThisWeek.jsx';
import { warmStackedChunks } from './shellChunks.js';
import { FURTHER_AHEAD_ID, FURTHER_AHEAD_HEADING_ID } from '../../utils/screenSections.js';
import { NO_FORECAST_DATES, NO_MAP_DOOR } from '../../utils/protoConsts.js';

function ProtoPlaces({ p, brief, find, sheets, layers }) {
  const { placesHintDue, onDismissPlacesHint, onSettlePlacesHint, onOpenMapTab, mapPane } = p;
  const { heatSpots, heatStripCards, effectiveReachById, allowedLocationIds } = brief;
  const { openYourPlace, openPlaceOnMap } = find;
  const { detailScoreIndex, areaOpenerRef } = sheets;
  const { setAreaSheet } = layers;
  return (
    <>
        {/* Your places (F4, D15): the reader's own bookmarked places and areas as ONE line of text ABOVE This week, a
            sibling of the section and not inside it (so it is not under the heading's aria-labelledby): it is independent
            of the plan, and under the heading it read as tied to the days (screen-spec.md D15, 2026-12-19). Or the
            one-time hint that teaches bookmarking (a Lite reader's carries the Pro pill). Renders nothing for anyone else. */}
        <YourPlacesRow
          hintDue={placesHintDue}
          onDismissHint={onDismissPlacesHint}
          onSettleHint={onSettlePlacesHint}
          spots={heatSpots}
          windows={heatStripCards}
          scoreIndex={detailScoreIndex}
          reachById={effectiveReachById}
          allowedLocationIds={allowedLocationIds}
          onOpenWindow={onOpenMapTab && mapPane != null ? openYourPlace : null}
          onOpenPlace={onOpenMapTab && mapPane != null ? openPlaceOnMap : null}
          onOpenArea={(area, opener) => {
            warmStackedChunks();
            areaOpenerRef.current = opener;
            setAreaSheet(area);
          }}
        />
    </>
  );
}

function ProtoAhead({ p, brief, further, doors }) {
  const { graduatedIds, handleFurtherAheadSeen, comingUp, goToPlan, comingUpFocus,
    handleComingUpFocusHandled, markSeen } = further;
  const { todayStr, comingUpLastSeenDate } = brief;
  const { forecastDates, locations } = p;
  const { showOnMap } = doors;
  return (
    <>
      {/* FURTHER AHEAD (D5): Coming up's almanac, as the bottom section of the screen. It lists what This week does not
          already draw as a lane (`graduatedIds`, reported by the heat strip; runs stay listed), and the one-off NEW-badge bootstrap fires
          when its heading first reaches the viewport (D6). */}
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

export default function ProtoScreenPane(all) {
  return (
    <div data-testid="window-first-pane" className={`wf-body flex flex-col${all.dimmed}`}>
      <ProtoPlaces {...all} />
      <ProtoThisWeek {...all} />
      <ProtoAhead {...all} />
    </div>
  );
}
