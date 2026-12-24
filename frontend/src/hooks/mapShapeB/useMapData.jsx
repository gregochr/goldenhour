import { useMapNightRuns } from '../mapShape/useMapNightRuns.jsx';
import { useMapField } from '../mapShape/useMapField.jsx';
import { useAuroraJump } from '../mapShape/useAuroraJump.jsx';
import { useMapRatings } from '../mapShape/useMapRatings.jsx';
import { useMapNightRows } from '../mapShape/useMapNightRows.jsx';
import { useMapClock } from '../mapShape/useMapClock.jsx';
import { useMapWindowEvents } from '../mapShape/useMapWindowEvents.jsx';
import { useWarningState } from '../mapShape/useWarningState.jsx';

/** Prototype: lifted from MapView by the shape codemod. */
export function useMapData({ baseOut, frameOut, props }) {
  const { clockStateOut, datesOut, menusOut, nightOut } = frameOut;
  const {
    isMobile, mapTideIndex, ramp, reachOut, role, scopeOut, selectedLocationName, theme, windowStateOut, zoom,
  } = baseOut;
  const nightRunsOut = useMapNightRuns({ datesOut, nightOut, windowStateOut });
  const { astroConditionsByDate } = nightRunsOut;

  const fieldOut = useMapField({
    datesOut, nightOut, nightRunsOut, props, ramp, reachOut, scopeOut, theme, windowStateOut, zoom,
  });
  const {
    activeStates, heatOffered, isAstroMode, isAuroraMode, mapSurfaceTheme, openingBounds, picksSegment, shaped,
    standGround, windowUnscored,
  } = fieldOut;

  useAuroraJump({ fieldOut, nightOut, props, windowStateOut });

  const ratingsOut = useMapRatings({
    datesOut, fieldOut, mapTideIndex, nightOut, nightRunsOut, props, reachOut, scopeOut, selectedLocationName,
    windowStateOut,
  });
  const {
    fillerHasRatings, hasStandDown, hasUnrated, ratingRetrying, regionsInScope, scopedOwnCount,
    scopedRatedCount, selectedLoc, typeFiltered, verdictScopePool,
  } = ratingsOut;

  const nightRowsOut = useMapNightRows({ nightOut, nightRunsOut, props, ratingsOut, reachOut, role, scopeOut });
  const { auroraNightRows } = nightRowsOut;

  useMapClock({ clockStateOut, props });

  const eventsOut = useMapWindowEvents({
    clockStateOut, datesOut, fieldOut, isMobile, nightOut, nightRowsOut, nightRunsOut, props, ratingsOut, role,
    windowStateOut, zoom,
  });
  const {
    activeEvIndex, activeMapEvent, auroraDoor, betterNext, evVerdicts, mapEvents, regionPicks, thinCounts,
  } = eventsOut;

  const warningsOut = useWarningState({ eventsOut, fieldOut, menusOut, props, ratingsOut });
  const { warnApplies, warnCoverage, warnCovered } = warningsOut;

  return {
    activeEvIndex, activeMapEvent, activeStates, astroConditionsByDate, auroraDoor, auroraNightRows, betterNext,
    evVerdicts, eventsOut, fieldOut, fillerHasRatings, hasStandDown, hasUnrated, heatOffered, isAstroMode,
    isAuroraMode, mapEvents, mapSurfaceTheme, nightRowsOut, nightRunsOut, openingBounds, picksSegment,
    ratingRetrying, ratingsOut, regionPicks, regionsInScope, scopedOwnCount, scopedRatedCount, selectedLoc,
    shaped, standGround, thinCounts, typeFiltered, verdictScopePool, warnApplies, warnCoverage, warnCovered,
    warningsOut, windowUnscored,
  };
}