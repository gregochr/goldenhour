import PropTypes from 'prop-types';
import { repeatingLayout } from '../../../utils/schedulerDayOverlays.js';
import { tipIds } from '../../../utils/schedulerDayPicture.js';
import { FireMark, RepeatingMarks, WatchdogBand, WatchdogDeadline, WouldBeMark } from './DayMarks.jsx';

/** The gold tint behind the selected job's row. */
function SelectedTint({ jobKey, cy, width, rowHeight }) {
  return (
    <rect x={0} y={cy - rowHeight / 2} width={width} height={rowHeight} className="fill-skyeval-version/10" data-testid={`scheduler-selected-${jobKey}`} />
  );
}

SelectedTint.propTypes = {
  jobKey: PropTypes.string.isRequired,
  cy: PropTypes.number.isRequired,
  width: PropTypes.number.isRequired,
  rowHeight: PropTypes.number.isRequired,
};

/**
 * One scheduled job's row of the plot: the watchdog bands, the "Paused" words, the would-be and fire marks, then the
 * deadline lines over them.
 *
 * @param {object} props
 * @param {object} props.marks the row's marks, from {@code pictureLayout}
 * @param {object} props.layout from {@code pictureLayout}
 * @param {boolean} props.selected whether its panel is open
 * @param {(jobKey: string, opener: null) => void} props.onSelect opens a job's panel from a mark
 * @param {(id: string) => object} props.tipHandlers the hover handlers that show a mark's tooltip
 */
export function ScheduledRowMarks({ marks, layout, selected, onSelect, tipHandlers }) {
  const { row, cy, windows, wouldBe, fires } = marks;
  const { xOf, width, rowHeight } = layout;
  const dim = layout.dimmed(row.jobKey);
  return (
    <g
      className={dim ? 'opacity-25' : undefined}
      data-testid={`scheduler-day-row-${row.jobKey}`}
      data-dimmed={dim ? 'true' : 'false'}
    >
      {selected && <SelectedTint jobKey={row.jobKey} cy={cy} width={width} rowHeight={rowHeight} />}
      {windows.map((w, i) => (
        <WatchdogBand
          key={`band-${w.startMs}`}
          span={w}
          xOf={xOf}
          width={width}
          cy={cy}
          tip={tipHandlers(tipIds.watchdog(row.jobKey, i))}
        />
      ))}
      {fires.length === 0 && wouldBe.length === 0 && row.paused && (
        <text x={8} y={cy + 4} className="fill-ink-3 text-meta" data-testid={`scheduler-paused-${row.jobKey}`}>
          Paused
        </text>
      )}
      {wouldBe.map(({ fire, index, x, gapNextPx }) => (
        <WouldBeMark
          key={`${fire.at}-${index}`}
          row={row}
          fire={fire}
          index={index}
          x={x}
          cy={cy}
          plotWidth={width}
          gapNextPx={gapNextPx}
          onSelect={onSelect}
          tip={tipHandlers(tipIds.wouldBe(row.jobKey, index))}
        />
      ))}
      {fires.map(({ fire, index, x, widthPx, shape, gapPrevPx, gapNextPx }) => (
        <FireMark
          key={`${fire.at}-${index}`}
          row={row}
          fire={fire}
          index={index}
          x={x}
          cy={cy}
          widthPx={widthPx}
          shape={shape}
          gapPrevPx={gapPrevPx}
          gapNextPx={gapNextPx}
          plotWidth={width}
          onSelect={onSelect}
          tip={tipHandlers(tipIds.fire(row.jobKey, index))}
        />
      ))}
      {windows.map((w, i) => (
        <WatchdogDeadline
          key={`deadline-${w.startMs}`}
          span={w}
          xOf={xOf}
          width={width}
          cy={cy}
          tip={tipHandlers(tipIds.deadline(row.jobKey, i))}
        />
      ))}
    </g>
  );
}

ScheduledRowMarks.propTypes = {
  marks: PropTypes.object.isRequired,
  layout: PropTypes.object.isRequired,
  selected: PropTypes.bool.isRequired,
  onSelect: PropTypes.func.isRequired,
  tipHandlers: PropTypes.func.isRequired,
};

/**
 * One repeating job's row of the plot: its ticks or band, with its problems over them.
 *
 * @param {object} props
 * @param {object} props.row the repeating row
 * @param {object} props.layout from {@code pictureLayout}
 * @param {boolean} props.selected whether its panel is open
 * @param {(jobKey: string, opener: null) => void} props.onSelect opens a job's panel from a mark
 * @param {(id: string) => object} props.tipHandlers the hover handlers that show a mark's tooltip
 */
export function RepeatingRow({ row, layout, selected, onSelect, tipHandlers }) {
  const { axis, xOf, width, rowHeight, rowCenters, clock } = layout;
  const cy = rowCenters[row.jobKey];
  const dim = layout.dimmed(row.jobKey);
  return (
    <g className={dim ? 'opacity-25' : undefined} data-dimmed={dim ? 'true' : 'false'}>
      {selected && <SelectedTint jobKey={row.jobKey} cy={cy} width={width} rowHeight={rowHeight} />}
      <RepeatingMarks
        row={row}
        layout={repeatingLayout(row, axis, width)}
        xOf={xOf}
        width={width}
        cy={cy}
        nowMs={clock.nowMs}
        onSelect={onSelect}
        problemTips={row.problems.map((problem, i) => tipHandlers(tipIds.problem(row.jobKey, i)))}
      />
    </g>
  );
}

RepeatingRow.propTypes = {
  row: PropTypes.object.isRequired,
  layout: PropTypes.object.isRequired,
  selected: PropTypes.bool.isRequired,
  onSelect: PropTypes.func.isRequired,
  tipHandlers: PropTypes.func.isRequired,
};
