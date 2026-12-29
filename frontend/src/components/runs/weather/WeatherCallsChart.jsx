import PropTypes from 'prop-types';
import useMeasuredWidth from '../../../hooks/useMeasuredWidth.js';
import { dateAxis } from '../../../utils/costAxis.js';
import { niceScale } from '../../../utils/runsTiming.js';
import { WEATHER_GROUPS, dayNotes, formatCalls } from '../../../utils/runsWeather.js';
import { formatDay, formatDayMonth } from '../../../utils/travelDays.js';

// The drawing space. The viewBox is as wide as the card in pixels (measured), so the text stays real pixels.
const VIEW_W_FALLBACK = 800;
const HEIGHT = 240;
const LEFT = 46;
const RIGHT = 8;
const TOP = 18;
const BOTTOM = 24;
const MAX_BAR = 40;
const TICKS = 5;

/** One day's bar, stacked bottom to top, or nothing for a day with no count (a gap, never a zero). */
function DayBar({ day, x, width, y, title }) {
  if (day.total == null) return null;
  const made = WEATHER_GROUPS.filter((group) => day.groups?.[group.key] > 0);
  const segments = made.map((group, i) => {
    const below = made.slice(0, i).reduce((sum, earlier) => sum + day.groups[earlier.key], 0);
    const top = y(below + day.groups[group.key]);
    return { group, top, height: y(below) - top };
  });
  return (
    <g data-testid={`runs-weather-bar-${day.date}`}>
      <title>{title}</title>
      {segments.map(({ group, top, height }) => (
        <rect
          key={group.key}
          x={x}
          y={top}
          width={width}
          height={height}
          className={`${group.fill} stroke-surface`}
          strokeWidth="1"
          opacity={day.partial ? 0.5 : 1}
          data-group={group.key}
        />
      ))}
      {day.partial && (
        <rect
          x={x}
          y={y(day.total)}
          width={width}
          height={y(0) - y(day.total)}
          className="fill-none stroke-ink-3"
          strokeDasharray="3 2"
          data-testid={`runs-weather-partial-${day.date}`}
        />
      )}
    </g>
  );
}

DayBar.propTypes = {
  day: PropTypes.object.isRequired,
  x: PropTypes.number.isRequired,
  width: PropTypes.number.isRequired,
  y: PropTypes.func.isRequired,
  title: PropTypes.string.isRequired,
};

/** The mark over a day on which Open-Meteo refused a call: a downward triangle, so it does not rest on colour. */
function RefusalMark({ cx, cy, date }) {
  return (
    <path
      d={`M${cx - 4} ${cy - 8}h8l-4 7z`}
      className="fill-danger"
      data-testid={`runs-weather-refused-${date}`}
    />
  );
}

RefusalMark.propTypes = { cx: PropTypes.number.isRequired, cy: PropTypes.number.isRequired, date: PropTypes.string.isRequired };

/** The legend: the five groups in stack order, then what the faded bar, the triangle and the dashed line mean. */
function Legend({ dailyLimit }) {
  return (
    <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-meta text-ink-2" data-testid="runs-weather-legend">
      {WEATHER_GROUPS.map((group) => (
        <li key={group.key} className="flex items-center gap-1.5">
          <i className={`size-2 shrink-0 ${group.swatch}`} aria-hidden="true" />
          {group.label}
        </li>
      ))}
      <li className="flex items-center gap-1.5">
        <i className="size-2 shrink-0 border border-dashed border-ink-3" aria-hidden="true" />
        Part day (faded)
      </li>
      <li className="flex items-center gap-1.5">
        <svg width="8" height="7" aria-hidden="true"><path d="M0 0h8l-4 7z" className="fill-danger" /></svg>
        Limit reached
      </li>
      <li className="flex items-center gap-1.5">
        <svg width="14" height="2" aria-hidden="true"><line x1="0" y1="1" x2="14" y2="1" className="stroke-caution" strokeWidth="2" strokeDasharray="4 2" /></svg>
        Daily limit {formatCalls(dailyLimit)}
      </li>
    </ul>
  );
}

Legend.propTypes = { dailyLimit: PropTypes.number.isRequired };

/**
 * Calls a day: one stacked bar per UTC day in five groups, with a dashed line at the daily limit. Bars are not
 * clickable (the Day view uses UK days). The same figures are in the table below the chart, which is its text
 * equivalent; each bar also carries a hover title.
 *
 * @param {object} props
 * @param {Array<object>} props.daily the served days, oldest first, today last
 * @param {number} props.dailyLimit the served daily allowance
 */
export default function WeatherCallsChart({ daily, dailyLimit }) {
  const [widthRef, measured] = useMeasuredWidth();
  const viewW = measured > 0 ? measured : VIEW_W_FALLBACK;
  const plotW = viewW - LEFT - RIGHT;
  const plotH = HEIGHT - TOP - BOTTOM;
  const peak = Math.max(dailyLimit, ...daily.map((day) => day.total ?? 0));
  const scale = niceScale(peak, TICKS);
  const n = daily.length;
  const slot = plotW / Math.max(1, n);
  const barW = Math.min(MAX_BAR, Math.max(1, slot - Math.max(1, slot * 0.2)));
  const y = (value) => TOP + plotH - (value / scale.max) * plotH;
  const dates = daily.map((day) => formatDayMonth(day.date, new Date()));
  const { everyNth, tucked } = dateAxis(dates, { n, slot, right: RIGHT });
  const title = (day, i) => [
    `${formatDay(day.date)}: ${formatCalls(day.total)} calls`,
    ...dayNotes(day, { isToday: i === n - 1, dailyLimit }),
  ].join(', ');

  return (
    <>
      <div ref={widthRef} className="mt-3" data-testid="runs-weather-chart">
        <svg
          viewBox={`0 0 ${viewW} ${HEIGHT}`}
          className="h-auto w-full"
          role="img"
          aria-label={`Weather calls a day over the last ${n} days, with a line at the daily limit of ${formatCalls(dailyLimit)}. The figures are under Daily figures below.`}
          data-testid="runs-weather-svg"
        >
          {Array.from({ length: TICKS + 1 }, (_, i) => scale.step * i).map((value) => (
            <g key={value}>
              <line x1={LEFT} x2={LEFT + plotW} y1={y(value)} y2={y(value)} className="stroke-line" strokeWidth="1" />
              <text x={LEFT - 6} y={y(value) + 3} fontSize="10" textAnchor="end" className="fill-ink-3 tabular-nums">{formatCalls(value)}</text>
            </g>
          ))}
          {daily.map((day, i) => (
            <DayBar key={day.date} day={day} x={LEFT + i * slot + (slot - barW) / 2} width={barW} y={y} title={title(day, i)} />
          ))}
          <line
            x1={LEFT}
            x2={LEFT + plotW}
            y1={y(dailyLimit)}
            y2={y(dailyLimit)}
            className="stroke-caution"
            strokeWidth="1.5"
            strokeDasharray="6 4"
            data-testid="runs-weather-limit-line"
          />
          <text x={LEFT + 4} y={y(dailyLimit) - 4} fontSize="10" className="fill-ink-2">Limit {formatCalls(dailyLimit)}</text>
          {daily.map((day, i) => (day.limitReachedAt ? (
            <RefusalMark key={day.date} date={day.date} cx={LEFT + i * slot + slot / 2} cy={y(day.total ?? 0)} />
          ) : null))}
          {daily.map((day, i) => ((n - 1 - i) % everyNth === 0 ? (
            <text
              key={day.date}
              x={tucked && i === n - 1 ? LEFT + plotW : LEFT + i * slot + slot / 2}
              y={HEIGHT - 6}
              fontSize="10"
              textAnchor={tucked && i === n - 1 ? 'end' : 'middle'}
              className="fill-ink-3 tabular-nums"
            >
              {dates[i]}
            </text>
          ) : null))}
        </svg>
      </div>
      <Legend dailyLimit={dailyLimit} />
    </>
  );
}

WeatherCallsChart.propTypes = {
  daily: PropTypes.arrayOf(PropTypes.shape({
    date: PropTypes.string.isRequired,
    total: PropTypes.number,
    partial: PropTypes.bool.isRequired,
    groups: PropTypes.object,
    limitReachedAt: PropTypes.string,
  })).isRequired,
  dailyLimit: PropTypes.number.isRequired,
};
