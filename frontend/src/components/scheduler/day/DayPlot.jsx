import PropTypes from 'prop-types';
import { formatClock } from '../../../utils/schedulerView.js';
import { TOP_PAD } from '../../../utils/schedulerDayPicture.js';
import DayArrows from './DayArrows.jsx';
import DayBackdrop from './DayBackdrop.jsx';
import { RepeatingRow, ScheduledRowMarks } from './DayRows.jsx';

/** The Now line and its time. */
function NowLine({ layout }) {
  const { xOf, plotBottom, clock } = layout;
  const x = xOf(clock.nowMs);
  return (
    <g data-testid="scheduler-day-now">
      <line x1={x} x2={x} y1={TOP_PAD - 6} y2={plotBottom} strokeWidth="1.5" className="stroke-tide" />
      <text x={x + 4} y={plotBottom - 2} className="fill-tide tabular-nums text-kicker">
        {`Now ${formatClock(new Date(clock.nowMs).toISOString())}`}
      </text>
    </g>
  );
}

NowLine.propTypes = { layout: PropTypes.object.isRequired };

/**
 * The plot, an {@code aria-hidden} SVG, painted in this order: the backdrop, then (clipped to the axis) the scheduled
 * rows, the repeating rows, the dependency arrows and the caller's overlay, then the Now line.
 *
 * @param {object} props
 * @param {object} props.day the served day
 * @param {object} props.layout from {@code pictureLayout}
 * @param {Array<object>} props.links the declared links between rows
 * @param {boolean} props.showArrows whether the arrows are drawn
 * @param {string|null} props.selectedKey the job whose panel is open
 * @param {string} props.uid a prefix for the ids inside the SVG, unique per picture
 * @param {(jobKey: string, opener: null) => void} props.onSelect opens a job's panel from a mark
 * @param {(id: string) => object} props.tipHandlers the hover handlers that show a mark's tooltip
 * @param {function} [props.renderOverlay] extra SVG above the marks
 */
export default function DayPlot({
  day, layout, links, showArrows, selectedKey, uid, onSelect, tipHandlers, renderOverlay = undefined,
}) {
  const {
    axis, xOf, width, height, rowHeight, rowCenters, plotBottom, clock, drawnRows, repeatingRows, marks, showNow,
  } = layout;
  const clipId = `${uid}-clip`;
  return (
    <svg width={width} height={height} className="block" aria-hidden="true" data-testid="scheduler-day-svg" focusable="false">
      <defs>
        <clipPath id={clipId}>
          <rect x="0" y={TOP_PAD - 14} width={width} height={plotBottom - TOP_PAD + 14} />
        </clipPath>
      </defs>
      <DayBackdrop day={day} layout={layout} />

      <g clipPath={`url(#${clipId})`} data-testid="scheduler-day-content">
        {marks.map((entry) => (
          <ScheduledRowMarks
            key={entry.row.jobKey}
            marks={entry}
            layout={layout}
            selected={selectedKey === entry.row.jobKey}
            onSelect={onSelect}
            tipHandlers={tipHandlers}
          />
        ))}
        {repeatingRows.map((row) => (
          <RepeatingRow
            key={row.jobKey}
            row={row}
            layout={layout}
            selected={selectedKey === row.jobKey}
            onSelect={onSelect}
            tipHandlers={tipHandlers}
          />
        ))}

        {showArrows && (
          <DayArrows
            links={links}
            rows={drawnRows}
            repeatingRows={repeatingRows}
            rowCenters={rowCenters}
            xOf={xOf}
            axis={axis}
            width={width}
            clock={clock}
            selectedKey={selectedKey}
            markerId={uid}
          />
        )}

        {renderOverlay?.({ xOf, width, height, rowHeight, rowCenters })}
      </g>

      {showNow && <NowLine layout={layout} />}
    </svg>
  );
}

DayPlot.propTypes = {
  day: PropTypes.object.isRequired,
  layout: PropTypes.object.isRequired,
  links: PropTypes.arrayOf(PropTypes.object).isRequired,
  showArrows: PropTypes.bool.isRequired,
  selectedKey: PropTypes.string,
  uid: PropTypes.string.isRequired,
  onSelect: PropTypes.func.isRequired,
  tipHandlers: PropTypes.func.isRequired,
  renderOverlay: PropTypes.func,
};
