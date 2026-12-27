import PropTypes from 'prop-types';
import { CHART, versionHits } from '../../utils/skyEvalChart.js';

const LINE_STROKE = 'color-mix(in srgb, var(--color-close-to-home-light) 35%, transparent)';
const ACTIVE_STROKE = 'var(--color-skyeval-version)';
/** The pointer target starts above the viewBox, so its focus outline encloses both label rows. */
const HIT_TOP = -10;

/**
 * The pale blue dashed version lines, their labels and their pointer targets. Drawn behind the series, so a point keeps
 * its own tooltip. One roving tab stop over the targets: Left, Right, Home and End move between them.
 */
export default function AccuracyVersions({ markers, active, slotProps, onHover, onSelect }) {
  const plotBottom = CHART.height - CHART.bottom;
  const hits = versionHits(markers);
  return markers.map((mk, i) => {
    const roving = slotProps(i);
    const on = mk.sha === active;
    return (
      <g key={mk.sha} data-testid="sky-eval-version-line" data-active={on}>
        <line
          x1={mk.x} y1={CHART.top - 14} x2={mk.x} y2={plotBottom}
          style={{ stroke: on ? ACTIVE_STROKE : LINE_STROKE }} strokeDasharray="2 3" strokeWidth={on ? 2 : 1}
        />
        {mk.labelX != null && (
          <text x={mk.labelX} y={mk.labelY} textAnchor="middle" pointerEvents="none" className="fill-skyeval-version tabular-nums text-kicker">
            {mk.label}
          </text>
        )}
        <rect
          x={hits[i].x}
          y={HIT_TOP}
          width={hits[i].width}
          height={plotBottom - HIT_TOP}
          className="cursor-pointer fill-transparent focus-visible:stroke-focus"
          role="button"
          aria-label={mk.ariaLabel}
          data-slot={roving['data-slot']}
          tabIndex={roving.tabIndex}
          onClick={() => onSelect(mk.sha)}
          onKeyDown={(event) => {
            roving.onKeyDown(event);
            // An arrow the roving stop took must not also step something on the page.
            if (event.defaultPrevented) event.stopPropagation();
            if (event.key === 'Enter' || event.key === ' ') {
              event.preventDefault();
              onSelect(mk.sha);
            }
          }}
          onFocus={() => {
            roving.onFocus();
            onSelect(mk.sha);
          }}
          onMouseEnter={() => onHover(mk.sha)}
          onMouseLeave={() => onHover(null)}
          data-testid={`sky-eval-version-hit-${mk.shortSha}`}
        />
      </g>
    );
  });
}

AccuracyVersions.propTypes = {
  markers: PropTypes.array.isRequired,
  active: PropTypes.string,
  slotProps: PropTypes.func.isRequired,
  onHover: PropTypes.func.isRequired,
  onSelect: PropTypes.func.isRequired,
};
