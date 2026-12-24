import { useMemo } from 'react';
import { nightPreviewDates } from '../../utils/mapEvents.js';
import { useNightPreviewRuns, useNightScores } from '../useNightAnswers.js';

/** Prototype: lifted from MapView by the shape codemod. */
export function useMapNightRuns({ datesOut, nightOut, windowStateOut }) {
  const { astroAnswer, astroAvailableDates, auroraAvailableDates, auroraNight, storedAuroraAnswer } = nightOut;
  const { endedAstroNight, endedAuroraNight, horizonDates, mapTodayStr } = datesOut;
  const { eventType, nightDate } = windowStateOut;
  const boundedAstroAvailableDates = useMemo(() => nightPreviewDates('ASTRO', astroAvailableDates, {
    horizonDates, todayStr: mapTodayStr, currentNightDate: auroraNight, endedNightOnScreen: endedAstroNight,
  }), [astroAvailableDates, horizonDates, mapTodayStr, auroraNight, endedAstroNight]);
  const boundedAuroraAvailableDates = useMemo(() => nightPreviewDates('AURORA', auroraAvailableDates, {
    horizonDates, todayStr: mapTodayStr, currentNightDate: auroraNight, endedNightOnScreen: endedAuroraNight,
  }), [auroraAvailableDates, horizonDates, mapTodayStr, auroraNight, endedAuroraNight]);
  /**
   * The nights the preview actually asks about - the bounded list. ONE value, read by the preview
   * effects below AND by `pendingNightRowIds`, so "which nights is the preview responsible for" is
   * answered once.
   */
  const astroPreviewDates = boundedAstroAvailableDates;
  const auroraPreviewDates = boundedAuroraAvailableDates;

  // The window control's multi-night preview (date → that night's served rows), and the rows each night
  // reader draws from it and from its own answer: `hooks/useNightAnswers.js`.
  const { astroConditionsByDate, auroraResultsByDate } = useNightPreviewRuns({
    astroPreviewDates, auroraPreviewDates,
  });
  const { storedAuroraResults, astroScores } = useNightScores({
    eventType, nightDate, storedAuroraAnswer, astroAnswer, astroConditionsByDate, auroraResultsByDate,
  });

  return {
    astroConditionsByDate, astroPreviewDates, astroScores, auroraPreviewDates, auroraResultsByDate,
    storedAuroraResults,
  };
}