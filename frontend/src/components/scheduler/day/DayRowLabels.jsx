import PropTypes from 'prop-types';
import { rowAriaLabel } from '../../../utils/schedulerDay.js';
import { repeatingAriaLabel } from '../../../utils/schedulerDayOverlays.js';
import { tipIds } from '../../../utils/schedulerDayPicture.js';
import { DAY_TOOLTIP_ID } from './DayTooltip.jsx';

/**
 * A row's name, the label that opens the job's panel (a button for the keyboard, Enter or Space). Hover and keyboard
 * focus show the row's tooltip (the focused label names it with {@code aria-describedby}); a selected row is tinted and
 * an unrelated one dims while a job is selected.
 */
function RowLabel({ row, label, heightClass, onSelect, selected, dimmed, described, tip }) {
  const onKeyDown = (event) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      onSelect(row.jobKey, event.currentTarget);
    }
  };
  return (
    <div
      role="button"
      tabIndex={0}
      aria-label={label}
      aria-describedby={described ? DAY_TOOLTIP_ID : undefined}
      onClick={(event) => onSelect(row.jobKey, event.currentTarget)}
      onKeyDown={onKeyDown}
      {...tip}
      className={`flex ${heightClass} cursor-pointer items-center gap-1 truncate pr-2 text-ctl text-ink hover:text-on-hover focus-visible:outline-2 focus-visible:outline-focus ${
        selected ? 'bg-skyeval-version/10' : ''
      } ${dimmed ? 'opacity-25' : ''}`}
      data-testid={`scheduler-row-${row.jobKey}`}
      data-dimmed={dimmed ? 'true' : 'false'}
      data-selected={selected ? 'true' : 'false'}
    >
      <span className="truncate">{row.name}</span>
      {row.usesClaude && (
        <span className="shrink-0 text-skyeval-version" aria-hidden="true" data-testid={`scheduler-pound-${row.jobKey}`}>
          {'£'}
        </span>
      )}
    </div>
  );
}

RowLabel.propTypes = {
  row: PropTypes.object.isRequired,
  label: PropTypes.string.isRequired,
  heightClass: PropTypes.string.isRequired,
  onSelect: PropTypes.func.isRequired,
  selected: PropTypes.bool.isRequired,
  dimmed: PropTypes.bool.isRequired,
  described: PropTypes.bool.isRequired,
  tip: PropTypes.object.isRequired,
};

/**
 * The label column beside the plot: one button per scheduled row, then, under a "Repeating through the day" divider, one
 * per repeating job.
 *
 * @param {object} props
 * @param {Array<object>} props.rows the scheduled rows drawn
 * @param {Array<object>} props.repeatingRows the repeating rows
 * @param {boolean} props.isMobile a phone: 44px rows, and the column sticks to the left of the scroller
 * @param {string|null} props.selectedKey the job whose panel is open
 * @param {(jobKey: string) => boolean} props.dimmed whether a row is unrelated to the selected job
 * @param {string|null} props.openTipId the open tooltip's id
 * @param {(jobKey: string, opener: HTMLElement) => void} props.onSelect opens a job's panel
 * @param {(id: string) => object} props.tipHandlers the focus and hover handlers that show a label's tooltip
 */
export default function DayRowLabels({
  rows, repeatingRows, isMobile, selectedKey, dimmed, openTipId, onSelect, tipHandlers,
}) {
  const labelFor = (row, label) => (
    <RowLabel
      key={row.jobKey}
      row={row}
      label={label}
      heightClass={isMobile ? 'h-11' : 'h-6'}
      onSelect={onSelect}
      selected={selectedKey === row.jobKey}
      dimmed={dimmed(row.jobKey)}
      described={openTipId === tipIds.row(row.jobKey)}
      tip={tipHandlers(tipIds.row(row.jobKey))}
    />
  );
  return (
    <div
      className={`shrink-0 pt-9 ${isMobile ? 'sticky left-0 z-10 w-[148px] bg-surface' : 'w-[200px]'}`}
      data-testid="scheduler-day-labels"
    >
      {rows.map((row) => labelFor(row, rowAriaLabel(row)))}
      {repeatingRows.length > 0 && (
        <div
          className="flex h-6 items-end pb-1 tabular-nums text-kicker text-ink-3"
          data-testid="scheduler-day-repeating-divider"
        >
          Repeating through the day
        </div>
      )}
      {repeatingRows.map((row) => labelFor(row, repeatingAriaLabel(row)))}
    </div>
  );
}

DayRowLabels.propTypes = {
  rows: PropTypes.arrayOf(PropTypes.object).isRequired,
  repeatingRows: PropTypes.arrayOf(PropTypes.object).isRequired,
  isMobile: PropTypes.bool.isRequired,
  selectedKey: PropTypes.string,
  dimmed: PropTypes.func.isRequired,
  openTipId: PropTypes.string,
  onSelect: PropTypes.func.isRequired,
  tipHandlers: PropTypes.func.isRequired,
};
