import PropTypes from 'prop-types';
import {
  tideBands, nightGeometry, sunLabelLeft,
  extremeLeft, dotPosition, dotLabelPosition, yForAt,
} from './mapTideStripModel.js';

/**
 * The stateless pieces `MapTideStrip.jsx` composes: the chart's overlays and SVG layers, and the two
 * Every piece takes
 * served values and draws them; none holds a hook or a ref, and none derives a tide fact.
 */

/** The HIGH / MID / LOW band labels ruled down the chart's left edge. */
export function TideBands({ tide }) {
  return (
    <div className="wf-tide-strip-bands" aria-hidden="true">
      {tideBands(tide).map(({ band, label, hit, top }) => (
        <span
          key={band}
          className="wf-tide-strip-band"
          data-hit={hit}
          style={{ top }}
        >
          {label}
        </span>
      ))}
    </div>
  );
}

TideBands.propTypes = {
  tide: PropTypes.object,
};

/** The two night rectangles, before sunrise and after sunset. */
export function TideNightShade({ tide, vbHeight }) {
  const { riseX, setX, afterSetWidth } = nightGeometry(tide);
  return (
    <>
      <rect
        x="0" y="0" width={riseX} height={vbHeight}
        style={{ fill: 'color-mix(in srgb, var(--color-shade) 32%, transparent)' }}
      />
      <rect
        x={setX} y="0"
        width={afterSetWidth} height={vbHeight}
        style={{ fill: 'color-mix(in srgb, var(--color-shade) 32%, transparent)' }}
      />
    </>
  );
}

TideNightShade.propTypes = {
  tide: PropTypes.object.isRequired,
  vbHeight: PropTypes.number.isRequired,
};

/** The sunrise and sunset verticals. */
export function TideSunLines({ tide, vbHeight }) {
  const { riseX, setX } = nightGeometry(tide);
  return (
    <>
      <line
        x1={riseX} x2={riseX}
        y1="0" y2={vbHeight} stroke="var(--color-sun)" strokeOpacity="0.5"
        vectorEffect="non-scaling-stroke"
      />
      <line
        x1={setX} x2={setX}
        y1="0" y2={vbHeight} stroke="var(--color-sun)" strokeOpacity="0.5"
        vectorEffect="non-scaling-stroke"
      />
    </>
  );
}

TideSunLines.propTypes = {
  tide: PropTypes.object.isRequired,
  vbHeight: PropTypes.number.isRequired,
};

/** The `aria-hidden` SVG: night shading, the area and line of the served curve, the dashed level rules, the sun verticals. */
export function TideSvg({
  tide, hasNight, path, areaPath, vbHeight,
}) {
  const yForLevel = (level) => yForAt(level, vbHeight);
  return (
    <svg
      viewBox={`0 0 1000 ${vbHeight}`} preserveAspectRatio="none" aria-hidden="true"
      data-testid="wf-tide-strip-svg"
    >
      {hasNight && <TideNightShade tide={tide} vbHeight={vbHeight} />}
      {areaPath && <path d={areaPath} style={{ fill: 'color-mix(in srgb, var(--color-tide) 17%, transparent)' }} />}
      {path && (
        <path
          d={path} fill="none" stroke="var(--color-tide)" strokeWidth="1.5"
          vectorEffect="non-scaling-stroke"
        />
      )}
      {[1, 0.5, 0].map((l) => (
        <line
          key={l} x1="0" x2="1000" y1={yForLevel(l)} y2={yForLevel(l)}
          style={{ stroke: 'color-mix(in srgb, var(--color-ink) 17%, transparent)' }} strokeWidth="1" strokeDasharray="4 3"
          vectorEffect="non-scaling-stroke"
        />
      ))}
      {hasNight && <TideSunLines tide={tide} vbHeight={vbHeight} />}
    </svg>
  );
}

TideSvg.propTypes = {
  tide: PropTypes.object.isRequired,
  hasNight: PropTypes.bool.isRequired,
  path: PropTypes.string.isRequired,
  areaPath: PropTypes.string.isRequired,
  vbHeight: PropTypes.number.isRequired,
};

/** The sunrise and sunset clock labels, drawn only when the night positions and the served time are all there. */
export function TideSunLabels({
  tide, hasNight, sunriseTime, sunsetTime,
}) {
  return (
    <>
      {hasNight && sunriseTime && (
        <i
          className="wf-tide-strip-sun-label"
          data-edge="left"
          style={{ left: sunLabelLeft(tide.sunrisePosition) }}
        >
          ↑ {sunriseTime}
        </i>
      )}
      {hasNight && sunsetTime && (
        <i
          className="wf-tide-strip-sun-label"
          data-edge="right"
          style={{ left: sunLabelLeft(tide.sunsetPosition) }}
        >
          ↓ {sunsetTime}
        </i>
      )}
    </>
  );
}

TideSunLabels.propTypes = {
  tide: PropTypes.object.isRequired,
  hasNight: PropTypes.bool.isRequired,
  sunriseTime: PropTypes.string,
  sunsetTime: PropTypes.string,
};

/** The served high/low water labels. */
export function TideExtremes({ extremes }) {
  return extremes.map((ex) => (
    <span
      key={`${ex.kind}-${ex.time}`}
      className="wf-tide-strip-extreme"
      style={{ left: extremeLeft(ex.position) }}
    >
      {ex.kind} <b>{ex.time}</b>
    </span>
  ));
}

TideExtremes.propTypes = {
  extremes: PropTypes.array.isRequired,
};

/** The light's dot on the curve and, when the tide carries one, its served height. */
export function TideLightDot({ tide }) {
  return (
    <>
      <span
        className="wf-tide-strip-dot"
        data-testid="wf-tide-strip-dot"
        style={dotPosition(tide)}
      />
      {tide.heightAtWindow && (
        <span
          className="wf-tide-strip-dot-label"
          style={dotLabelPosition(tide)}
        >
          {tide.heightAtWindow}
        </span>
      )}
    </>
  );
}

TideLightDot.propTypes = {
  tide: PropTypes.object.isRequired,
};
