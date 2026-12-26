/** Arrange helpers and payloads the `WindowFirstBriefingProvider` suites share; the mocks are `briefingProviderMocks.js`. */
import React, { useEffect } from 'react';
import { act, render } from '@testing-library/react';
import { WindowFirstBriefingProvider, useWindowFirstBriefing } from '../context/WindowFirstBriefingContext.jsx';
import { getDailyBriefing } from '../api/briefingApi.js';
import { fetchTravelDayRanges } from '../api/travelDayApi.js';
import { getAllEvaluationScores } from '../api/briefingEvaluationApi.js';
import { getReach, getSettings } from '../api/settingsApi.js';
import { fetchRegions, fetchRegionDriveTimes } from '../api/regionApi.js';

/**
 * Resets every read the provider makes and gives each an empty answer. The briefing is only reset: a test says what it
 * answers.
 */
export function resetProviderApi() {
  getDailyBriefing.mockReset();
  fetchTravelDayRanges.mockReset().mockResolvedValue([]);
  getAllEvaluationScores.mockReset().mockResolvedValue([]);
  getReach.mockReset().mockResolvedValue([]);
  getSettings.mockReset().mockResolvedValue({ homePostcode: null, homePlaceName: null });
  fetchRegions.mockReset().mockResolvedValue([]);
  fetchRegionDriveTimes.mockReset().mockResolvedValue({});
}

/** The latest context value {@link LatestProbe} saw; written in an effect, never during render. */
export const latest = { current: null };

/** A consumer that keeps the latest context value on {@link latest}. */
export function LatestProbe() {
  const ctx = useWindowFirstBriefing();
  useEffect(() => { latest.current = ctx; });
  return null;
}

/** The provider over {@link LatestProbe}. */
export const latestTree = () => <WindowFirstBriefingProvider><LatestProbe /></WindowFirstBriefingProvider>;

/** Renders {@link latestTree}. */
export const renderProvider = () => render(latestTree());

/** Settles a hand-held request inside an AWAITED `act`, so its continuation has committed before the test resumes. */
export async function land(settle) {
  await act(async () => { settle(); });
}

/** Two places on the North East coast. */
export const COAST_LOCATIONS = [
  {
    id: 7, name: 'Bamburgh', lat: 55.6, lon: -1.7, regionName: 'North East', locationType: ['LANDSCAPE'],
  },
  {
    id: 8, name: 'Craster', lat: 55.47, lon: -1.59, regionName: 'North East', locationType: ['LANDSCAPE'],
  },
];

/** A body with one scored North East sunset on `date`, plus whatever `extra` adds. */
export function northEastBody(date, extra = {}) {
  return {
    generatedAt: `${date}T08:00:00`,
    days: [{
      date,
      eventSummaries: [{
        targetType: 'SUNSET',
        regions: [{
          regionName: 'North East',
          displayVerdict: 'WORTH_IT',
          verdict: 'GO',
          scoredLocationCount: 1,
          slots: [{ locationId: 7, locationName: 'Bamburgh', solarEventTime: `${date}T20:11:00`, claudeRating: 4 }],
        }],
        unregioned: [],
        window: { verdict: 'WORTH_IT', badges: [], eventTime: `${date}T20:11:00` },
      }],
    }],
    renderedEvents: [{ date, targetType: 'SUNSET' }],
    ...extra,
  };
}
