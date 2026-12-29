import { useCallback, useEffect } from 'react';
import useRunDay from './useRunDay.js';
import { useAskMetrics, useRunsCost, useRunsTiming, useRunsWeatherCalls } from './useRunsServed.js';
import { writeRunsQuery } from '../utils/runsQuery.js';
import { isCycleType } from '../utils/runsDay.js';
import { DEFAULT_WEATHER_RANGE, WEATHER_RANGES } from '../utils/runsWeather.js';
import {
  COST_RANGES, DEFAULT_COST_RANGE, DEFAULT_TIMING_RANGE, TIMING_RANGES, TIMING_TYPES,
} from '../utils/runsTiming.js';

/**
 * The Day, Cost, Timing and Weather calls views' served data for the address's parameters, only the view on screen being fetched,
 * and the one refresh that reloads the live head and that view.
 *
 * @param {object} args
 * @param {{query: object, handleDateChange: Function}} args.address from {@code useRunsAddress}
 * @param {object} args.runsLive from {@code useRunsLive}
 * @param {() => boolean} args.isPaused a poll tick is skipped while it returns true
 * @returns {{day: object, cost: object, ask: object, timing: object, weather: object, costRange: (number|string),
 *   timingRange: number, weatherRange: number, timingType: string, timingMeasure: string, refreshAll: () => void}}
 */
export default function useRunsViews({ address, runsLive, isPaused }) {
  const { query, handleDateChange } = address;
  const day = useRunDay(query.date, {
    enabled: query.view === 'day', isPaused, onClamp: handleDateChange,
    runningCount: runsLive.meta?.runningCount,
  });
  // The Cost and Timing views' own parameters (DD-9): an unknown or missing one falls back to the view's default.
  const costRange = COST_RANGES.includes(query.range) ? query.range : DEFAULT_COST_RANGE;
  const timingRange = TIMING_RANGES.includes(query.range) ? query.range : DEFAULT_TIMING_RANGE;
  const timingType = TIMING_TYPES.includes(query.type) ? query.type : 'AFTERNOON';
  // Until answers ready is for the three cycles only; any other type measures the run itself.
  const timingMeasure = isCycleType(timingType) ? query.measure : 'cycle';
  const weatherRange = WEATHER_RANGES.includes(query.range) ? query.range : DEFAULT_WEATHER_RANGE;
  const effectiveRange = { cost: costRange, timing: timingRange, weather: weatherRange }[query.view];
  const cost = useRunsCost(costRange, { enabled: query.view === 'cost' });
  const ask = useAskMetrics({ enabled: query.view === 'cost' });
  const timing = useRunsTiming(timingType, timingRange, timingMeasure, { enabled: query.view === 'timing' });
  const weather = useRunsWeatherCalls(weatherRange, { enabled: query.view === 'weather' });
  // An address that names a range this view does not offer (a Cost link with range=14 opened on Timing) is rewritten to
  // the range actually shown, so a reload or a shared link says what is on screen.
  const queryView = query.view;
  const queryRange = query.range;
  useEffect(() => {
    if (effectiveRange != null && queryRange != null && queryRange !== effectiveRange) {
      writeRunsQuery({ range: effectiveRange });
    }
  }, [queryView, queryRange, effectiveRange]);
  // One refresh for the header, the progress panel and a start (F5): the live head and the view on screen.
  const refreshLive = runsLive.refresh;
  const refreshDay = day.refresh;
  const refreshCost = cost.refresh;
  const refreshTiming = timing.refresh;
  const refreshAsk = ask.refresh;
  const refreshWeather = weather.refresh;
  const refreshAll = useCallback(() => {
    refreshLive();
    if (query.view === 'day') refreshDay();
    else if (query.view === 'cost') {
      refreshCost();
      refreshAsk();
    } else if (query.view === 'weather') refreshWeather();
    else refreshTiming();
  }, [refreshLive, refreshDay, refreshCost, refreshAsk, refreshTiming, refreshWeather, query.view]);
  return {
    day, cost, ask, timing, weather, costRange, timingRange, weatherRange, timingType, timingMeasure, refreshAll,
  };
}
