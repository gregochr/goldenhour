import PropTypes from 'prop-types';
import SkySymbol from '../shared/SkySymbol.jsx';
import { SKY_LABEL } from '../../utils/skyCondition.js';
import { formatWind } from '../../utils/hourlyComfort.js';
import { formatEventTimeUk } from '../../utils/conversions.js';

/** The rain bar is full at this many millimetres (sky-symbols-plan.md, SK2). */
const RAIN_FULL_MM = 5;

/** A bar's fill as a whole percentage of its track, clamped to 0-100. */
function fillPct(value, full) {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(100, Math.round((value / full) * 100)));
}

/**
 * The place panel's (and the phone callout's) sky block for one solar window (docs/engineering/sky-symbols-plan.md,
 * SK2): a header line {@code [symbol] Clear at sunrise}, then time, temperature and wind, then four thin bars, LOW,
 * MID and HIGH cloud (%) and RAIN (mm, full at 5 mm), all read off the SERVED slot entry the index carries. Nothing is
 * derived here. It draws nothing without a slot sky (a night window has no briefing slot, and a slot with no weather
 * has a null sky), and never a 0 bar for a figure the slot did not carry.
 *
 * <p>{@code headerOnly} is for a wildlife hide on a comfort day, whose comfort block already prints the temperature
 * and wind: only the header line is drawn.
 *
 * <p>The LOW, MID and HIGH bars are captioned {@code Cloud overhead}: they are the slot's cloud over the place, while
 * the prose below them may describe the sky toward the sun (ux-findings-plan.md F2). The caption is drawn only with a
 * cloud bar.
 *
 * @param {object} props
 * @param {?object} props.slot the {@code buildSlotIndex} entry for this place and window
 * @param {?string} props.eventType {@code SUNRISE} or {@code SUNSET}
 * @param {boolean} [props.headerOnly] draw the header line alone
 */
export default function MapSkyBlock({ slot, eventType, headerOnly = false }) {
  const word = slot?.sky ? SKY_LABEL[slot.sky] : null;
  if (!word) return null;
  const event = eventType === 'SUNRISE' ? 'sunrise' : 'sunset';
  const time = formatEventTimeUk(slot.eventTime);
  const temperature = Number.isFinite(slot.temperatureCelsius) ? `${Math.round(slot.temperatureCelsius)}°C` : null;
  const wind = formatWind(slot.windSpeedMs, null);
  const facts = [time, temperature, wind].filter(Boolean);
  // A figure may arrive as a string (a decimal served as text); `Number(null)` is 0, so a missing one stays missing.
  const num = (v) => (v == null || v === '' ? null : Number(v));
  const bars = [
    { key: 'low', label: 'Low', value: num(slot.lowCloudPercent), full: 100, unit: '%' },
    { key: 'mid', label: 'Mid', value: num(slot.midCloudPercent), full: 100, unit: '%' },
    { key: 'high', label: 'High', value: num(slot.highCloudPercent), full: 100, unit: '%' },
    { key: 'rain', label: 'Rain', value: num(slot.precipitationMm), full: RAIN_FULL_MM, unit: ' mm' },
  ].filter((bar) => Number.isFinite(bar.value));
  const hasCloudBar = bars.some((bar) => bar.key !== 'rain');
  return (
    <div className="wf-sky-block" data-testid="map-sky-block">
      <div className="wf-sky-head">
        <SkySymbol sky={slot.sky} size={32} />
        <div className="wf-sky-head-text">
          <b data-testid="map-sky-head">{`${word} at ${event}`}</b>
          {!headerOnly && facts.length > 0 && (
            <span data-testid="map-sky-facts" className="wf-sky-facts">{facts.join(' · ')}</span>
          )}
        </div>
      </div>
      {!headerOnly && bars.length > 0 && (
        <div className="wf-sky-bars" data-testid="map-sky-bars">
          {hasCloudBar && (
            <span className="wf-sky-bars-caption" data-testid="map-sky-bars-caption">Cloud overhead</span>
          )}
          {bars.map((bar) => (
            <div key={bar.key} className="wf-sky-bar-row" data-testid="map-sky-bar-row" data-bar={bar.key}>
              <span className="wf-sky-bar-k">{bar.label}</span>
              <span className="wf-sky-bar sky-bg-track" aria-hidden="true">
                {/* A data-driven width as an inline style, the spread histogram's own mechanism (its bars' heights). */}
                <i
                  className={bar.key === 'rain' ? 'rain' : undefined}
                  data-testid="map-sky-bar-fill"
                  style={{ width: `${fillPct(bar.value, bar.full)}%` }}
                />
              </span>
              <span className="wf-sky-bar-v">{`${bar.value}${bar.unit}`}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

MapSkyBlock.propTypes = {
  slot: PropTypes.shape({
    sky: PropTypes.string,
    eventTime: PropTypes.string,
    lowCloudPercent: PropTypes.oneOfType([PropTypes.number, PropTypes.string]),
    midCloudPercent: PropTypes.oneOfType([PropTypes.number, PropTypes.string]),
    highCloudPercent: PropTypes.oneOfType([PropTypes.number, PropTypes.string]),
    precipitationMm: PropTypes.oneOfType([PropTypes.number, PropTypes.string]),
    temperatureCelsius: PropTypes.number,
    windSpeedMs: PropTypes.number,
  }),
  eventType: PropTypes.string,
  headerOnly: PropTypes.bool,
};
