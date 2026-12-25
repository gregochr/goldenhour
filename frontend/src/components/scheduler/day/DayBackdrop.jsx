import PropTypes from 'prop-types';
import { formatClock } from '../../../utils/schedulerView.js';
import { instantMs, nightBands, onAxis } from '../../../utils/schedulerDay.js';
import { TOP_PAD } from '../../../utils/schedulerDayPicture.js';

/** How a gridline's label sits: the first starts at its line, the last ends at it, the rest are centred. */
function gridAnchor(i, count) {
  if (i === 0) return 'start';
  return i === count - 1 ? 'end' : 'middle';
}

/** The dashed line and label of a sun event, when it happens and is on the axis. */
function SunLine({ kind, label, at, layout, lineClass, textClass }) {
  const ms = instantMs(at);
  if (ms == null || !onAxis(ms, layout.axis)) return null;
  const x = layout.xOf(ms);
  return (
    <g data-testid={`scheduler-day-${kind}`}>
      <line x1={x} x2={x} y1={TOP_PAD - 14} y2={layout.plotBottom} strokeDasharray="2 3" className={lineClass} />
      <text x={x} y={TOP_PAD - 18} textAnchor="middle" className={textClass}>
        {`${label} ${formatClock(at)}`}
      </text>
    </g>
  );
}

SunLine.propTypes = {
  kind: PropTypes.string.isRequired,
  label: PropTypes.string.isRequired,
  at: PropTypes.string,
  layout: PropTypes.object.isRequired,
  lineClass: PropTypes.string.isRequired,
  textClass: PropTypes.string.isRequired,
};

/**
 * What lies under the marks: the night shading, the gridlines with their hours, the Sunrise and Sunset lines and, when
 * there are repeating jobs, the rule above them.
 *
 * @param {object} props
 * @param {object} props.day the served day
 * @param {object} props.layout from {@code pictureLayout}
 */
export default function DayBackdrop({ day, layout }) {
  const { axis, grid, xOf, width, height, plotBottom, repeatingTop, repeatingRows } = layout;
  return (
    <g>
      {nightBands(axis, day.sunrise, day.sunset).map((band) => (
        <rect
          key={band.startMs}
          x={xOf(band.startMs)}
          y={TOP_PAD - 6}
          width={xOf(band.endMs) - xOf(band.startMs)}
          height={plotBottom - TOP_PAD + 6}
          className="fill-shade/30"
          data-testid="scheduler-day-night"
        />
      ))}
      {grid.map((line, i) => (
        <g key={line.label}>
          <line x1={xOf(line.ms)} x2={xOf(line.ms)} y1={TOP_PAD - 6} y2={plotBottom} className="stroke-ink/10" />
          <text
            x={xOf(line.ms)}
            y={height - 6}
            textAnchor={gridAnchor(i, grid.length)}
            className="fill-ink-3 tabular-nums text-kicker"
            data-testid={`scheduler-day-grid-${line.label}`}
          >
            {line.label}
          </text>
        </g>
      ))}
      <SunLine
        kind="sunrise" label="Sunrise" at={day.sunrise} layout={layout}
        lineClass="stroke-skyeval-version/60" textClass="fill-skyeval-version tabular-nums text-kicker"
      />
      <SunLine
        kind="sunset" label="Sunset" at={day.sunset} layout={layout}
        lineClass="stroke-sun/60" textClass="fill-sun tabular-nums text-kicker"
      />
      {repeatingRows.length > 0 && (
        <line
          x1={0}
          x2={width}
          y1={repeatingTop - 2}
          y2={repeatingTop - 2}
          className="stroke-line"
          data-testid="scheduler-day-repeating-rule"
        />
      )}
    </g>
  );
}

DayBackdrop.propTypes = {
  day: PropTypes.object.isRequired,
  layout: PropTypes.object.isRequired,
};
