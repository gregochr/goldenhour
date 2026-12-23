import { Fragment } from 'react';
import PropTypes from 'prop-types';
import HourlyComfortTable from '../../HourlyComfortTable.jsx';
import {
  comfortDayOf, comfortLines, comfortSummary, hourlyDaysOf, rowsFromNow,
} from '../../../utils/hourlyComfort.js';
import { formatDateLabel } from '../../../utils/conversions.js';
import { ukDateStr } from '../../../utils/mapDates.js';

/** Day mode has no window, so it takes its date and rows from the hide's own served rows. */
function comfortSource({ isDay, location, event, hourlyRows, now }) {
  if (!isDay) return { date: event?.date, rows: hourlyRows };
  const picked = comfortDayOf(location.forecastsByDate, now);
  return { date: picked.date, rows: picked.rows };
}

/** The sentence that stands for a day with no lines. */
function emptyLine({ date, isToday, hadRows }) {
  if (isToday && hadRows) return 'Today’s daylight hours have passed.';
  return date == null ? 'No hourly forecast yet.' : 'No hourly forecast for this day yet.';
}

/** The caption over the summary: today's is about the rest of the day. */
function captionFor({ date, isToday, now }) {
  if (isToday) return 'Comfort for the rest of today';
  return date == null ? 'Comfort forecast' : `Comfort forecast · ${formatDateLabel(date, now, true)}`;
}

/**
 * A wildlife hide's comfort summary for a solar window (or day mode): what it is, then its range lines for that day.
 *
 * @param {object} props
 * @param {object} props.location
 * @param {boolean} props.isDay
 * @param {?object} props.event
 * @param {?object[]} props.hourlyRows
 * @param {Date} props.now the instant "the rest of today" is measured from
 * @param {boolean} props.unrated no rating is served, so the "never scored" note is true
 */
export function ComfortSummary({
  location, isDay, event = null, hourlyRows = null, now, unrated,
}) {
  const { date, rows } = comfortSource({ isDay, location, event, hourlyRows, now });
  const isToday = date != null && date === ukDateStr(now);
  const lines = comfortLines(comfortSummary(isToday ? rowsFromNow(rows, now) : rows), { rest: isToday });
  const hadRows = Array.isArray(rows) && rows.length > 0;
  return (
    <>
      {unrated && (
        <p className="wf-callout-hide" data-testid="map-callout-hide-note">
          Wildlife hide: never scored for sky colour.
        </p>
      )}
      <div className="wf-callout-comfort" data-testid="map-callout-comfort">
        <span className="wf-callout-comfort-k" data-testid="map-callout-comfort-caption">
          {captionFor({ date, isToday, now })}
        </span>
        {lines.length > 0 ? lines.map((line) => (
          <Fragment key={line}>
            <span className="wf-callout-comfort-line" data-testid="map-callout-comfort-line">{line}</span>
          </Fragment>
        )) : (
          <span className="wf-callout-comfort-line" data-testid="map-callout-comfort-none">
            {emptyLine({ date, isToday, hadRows })}
          </span>
        )}
      </div>
    </>
  );
}

ComfortSummary.propTypes = {
  location: PropTypes.shape({ forecastsByDate: PropTypes.instanceOf(Map) }).isRequired,
  isDay: PropTypes.bool.isRequired,
  event: PropTypes.shape({ date: PropTypes.string }),
  hourlyRows: PropTypes.arrayOf(PropTypes.object),
  now: PropTypes.instanceOf(Date).isRequired,
  unrated: PropTypes.bool.isRequired,
};

/**
 * Every served day of a hide's hourly comfort forecast, the window's day first. On a night the daylight forecast is
 * said to cover daylight hours, with the tables under that sentence.
 *
 * @param {object} props
 * @param {object} props.location
 * @param {?string} [props.date] the day to lead with
 * @param {boolean} [props.night]
 * @param {Date} props.now
 */
export function ComfortDays({
  location, date = null, night = false, now,
}) {
  const todayStr = ukDateStr(now);
  const days = hourlyDaysOf(location.forecastsByDate, { fromDate: todayStr });
  const ordered = [...days.filter((d) => d.date === date), ...days.filter((d) => d.date !== date)];
  return (
    <>
      {night && (
        <p className="wf-callout-comfort-night" data-testid="map-callout-comfort-night">
          Comfort forecast covers daylight hours.
        </p>
      )}
      {ordered.length > 0 && (
        <div className="wf-hourly-days" data-testid="map-callout-hourly">
          {ordered.map((day) => (
            <div key={day.date}>
              <h3 className="wf-loc-hourly-day">{day.label}</h3>
              <HourlyComfortTable
                rows={day.rows}
                label={`${location.name}, ${day.label}, hourly comfort forecast`}
                headersVisible
                testId="map-callout-hourly-table"
              />
            </div>
          ))}
        </div>
      )}
    </>
  );
}

ComfortDays.propTypes = {
  location: PropTypes.shape({ name: PropTypes.string, forecastsByDate: PropTypes.instanceOf(Map) }).isRequired,
  date: PropTypes.string,
  night: PropTypes.bool,
  now: PropTypes.instanceOf(Date).isRequired,
};
