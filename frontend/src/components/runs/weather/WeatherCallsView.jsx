import PropTypes from 'prop-types';
import Segmented from '../../data/Segmented.jsx';
import { ViewError, ViewSkeleton, ViewStaleNote } from '../RunsViewState.jsx';
import StatStrip from '../StatStrip.jsx';
import WeatherCallsChart from './WeatherCallsChart.jsx';
import { DailyFigures, JobTable } from './WeatherCallsTables.jsx';
import { WEATHER_RANGES, formatCalls } from '../../../utils/runsWeather.js';
import { formatClockUk } from '../../../utils/runsView.js';
import { formatDay } from '../../../utils/travelDays.js';

const RANGES = WEATHER_RANGES.map((days) => ({ value: String(days), label: `${days} days` }));

/** The five cells: Used today, Expected by midnight, Busiest day, Typical day and Limit reached (all served). */
function weatherCells(data) {
  const {
    usedToday, expectedByMidnight, busiestDay, typicalDay, limitReachedAt, dailyLimit,
  } = data;
  const limit = formatCalls(dailyLimit);
  const overExpected = expectedByMidnight != null && expectedByMidnight > dailyLimit;
  let expectedSub = 'Needs 3 full days of history';
  if (expectedByMidnight != null) expectedSub = overExpected ? `above the limit of ${limit}` : 'used so far, plus the usual rest';
  return [
    {
      testId: 'runs-weather-used', label: 'Used today', value: formatCalls(usedToday),
      sub: `of ${limit} a day`,
    },
    {
      testId: 'runs-weather-expected', label: 'Expected by midnight', value: formatCalls(expectedByMidnight),
      sub: expectedSub, valueClass: overExpected ? 'text-caution' : 'text-ink',
    },
    {
      testId: 'runs-weather-busiest', label: 'Busiest day', value: formatCalls(busiestDay?.weightedCalls),
      sub: busiestDay ? formatDay(busiestDay.date) : 'no full day yet',
    },
    {
      testId: 'runs-weather-typical', label: 'Typical day', value: formatCalls(typicalDay),
      sub: typicalDay == null ? 'no full day yet' : 'median of full days',
    },
    {
      testId: 'runs-weather-reached', label: 'Limit reached',
      value: limitReachedAt ? formatClockUk(limitReachedAt) : 'Not reached',
      sub: limitReachedAt ? 'first refused call today, UK time' : 'no call refused today',
      valueClass: limitReachedAt ? 'text-danger' : 'text-ink',
    },
  ];
}

/** The answer on screen: the strip, today's note, the chart card and the job table. */
function WeatherBody({ data }) {
  const overNoRefusal = data.usedToday > data.dailyLimit && !data.limitReachedAt;
  const counted = data.daily.some((day) => day.total != null);
  return (
    <>
      <StatStrip cells={weatherCells(data)} testId="runs-weather-stats" />
      {overNoRefusal && (
        <p className="text-row text-caution" data-testid="runs-weather-over" role="status">
          Our count for today is above {formatCalls(data.dailyLimit)}, but Open-Meteo has not refused a call.
        </p>
      )}
      {counted ? (
        <>
          <section className="rounded-xl border border-line bg-surface p-4 phone:px-3" data-testid="runs-weather-chart-card">
            <h3 className="text-ctl font-semibold text-ink">Calls a day</h3>
            <WeatherCallsChart daily={data.daily} dailyLimit={data.dailyLimit} />
            <DailyFigures daily={data.daily} dailyLimit={data.dailyLimit} />
          </section>
          <JobTable jobs={data.jobs} days={data.days} />
        </>
      ) : (
        <p className="rounded-xl border border-line bg-surface p-4 text-row text-ink-2" data-testid="runs-weather-empty">
          No calls have been counted in the last {data.days} days. They appear here once a job has made one.
        </p>
      )}
      <p className="text-meta text-ink-2" data-testid="runs-weather-estimate">
        Our estimate. The day resets at midnight GMT (1am in British Summer Time). Days are GMT days, and the typical and
        busiest figures use full days only.
      </p>
    </>
  );
}

WeatherBody.propTypes = {
  data: PropTypes.shape({
    days: PropTypes.number.isRequired,
    dailyLimit: PropTypes.number.isRequired,
    usedToday: PropTypes.number.isRequired,
    limitReachedAt: PropTypes.string,
    daily: PropTypes.array.isRequired,
    jobs: PropTypes.array.isRequired,
  }).isRequired,
};

/**
 * Operations → Runs → Weather calls (open-meteo-savings-plan U2): how much of Open-Meteo's free daily allowance is
 * used, by day and by job. The server serves every figure; this view words and draws them. States: loading, error
 * with Retry (a failed refresh over an answer on screen keeps it and says so), nothing counted yet, too little history
 * for an expected figure, days with no count, part days, and above the limit with and without a refused call. Fetched
 * on a change of range and on Refresh, never on a timer.
 *
 * @param {object} props
 * @param {{data: object|null, loading: boolean, error: string|null, refresh: () => void}} props.weather the served data
 * @param {number} props.range 14, 30 or 60
 * @param {(days: number) => void} props.onRangeChange picks a range
 */
export default function WeatherCallsView({ weather, range, onRangeChange }) {
  const { data } = weather;
  let body;
  if (weather.error && !data) {
    body = <ViewError message={weather.error} onRetry={weather.refresh} testId="runs-weather-error" />;
  } else if (weather.loading || !data) {
    body = <ViewSkeleton testId="runs-weather-loading" />;
  } else {
    body = (
      <>
        {weather.error && <ViewStaleNote message={weather.error} onRetry={weather.refresh} testId="runs-weather-stale" />}
        <WeatherBody data={data} />
      </>
    );
  }
  return (
    <div className="flex flex-col gap-4" data-testid="runs-weather-view">
      <Segmented label="Range" options={RANGES} value={String(range)} onChange={(value) => onRangeChange(Number(value))} testId="runs-weather-range" />
      {body}
    </div>
  );
}

WeatherCallsView.propTypes = {
  weather: PropTypes.shape({
    data: PropTypes.object,
    loading: PropTypes.bool.isRequired,
    error: PropTypes.string,
    refresh: PropTypes.func.isRequired,
  }).isRequired,
  range: PropTypes.number.isRequired,
  onRangeChange: PropTypes.func.isRequired,
};
