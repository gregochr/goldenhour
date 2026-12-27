import React from 'react';
import PropTypes from 'prop-types';
import { rangeBarHeight } from '../utils/comingUpFeed.js';
import {
  chipHasRange,
  chipPercentile,
  rangeTier,
  rangeTooltip,
} from './windowComingUpEntryModel.js';

/**
 * One ranged column: the `top N%` label row (only with percentiles), a track holding the bar, the chip, and the metres
 * under it. The aria-hidden spans are label, track and metres only, never the column, which holds the button.
 */
export function RangeColumn({
  chip, scale, average, labelled, children,
}) {
  const hasRange = chipHasRange(chip);
  const pct = chipPercentile(chip, scale);
  return (
    <div
      className="wf-cu-day-col"
      data-testid="coming-up-day-col"
      data-tier={hasRange ? rangeTier(chip, pct) : undefined}
      data-shoulder={chip.shoulder ? 'true' : undefined}
      data-live={chip.live ? 'true' : 'false'}
      title={hasRange ? rangeTooltip(chip, average) : undefined}
    >
      {labelled && (
        <span className="wf-cu-day-range-label" aria-hidden="true">
          {hasRange && pct !== null && <span className="wf-cu-day-range-pill">{`top ${pct}%`}</span>}
        </span>
      )}
      <span className="wf-cu-day-range-track" aria-hidden="true">
        {hasRange && (
          <span
            className="wf-cu-day-range-bar"
            data-testid="coming-up-range-bar"
            style={{ '--wf-cu-bar-h': `${rangeBarHeight(chip.rangeMetres, scale)}px` }}
          />
        )}
      </span>
      {children}
      <span className="wf-cu-day-range-metres" aria-hidden="true">
        {hasRange ? `${chip.rangeMetres.toFixed(1)}\u00A0m` : ''}
      </span>
    </div>
  );
}

RangeColumn.propTypes = {
  chip: PropTypes.object.isRequired,
  scale: PropTypes.object.isRequired,
  average: PropTypes.number,
  labelled: PropTypes.bool.isRequired,
  children: PropTypes.node.isRequired,
};

/** The axis before the columns (640px and up): AVG at the dashed line, `range` at the metres row. */
export function RangeAxis({ averaged }) {
  return (
    <span className="wf-cu-days-axis" aria-hidden="true" data-testid="coming-up-range-axis">
      {averaged && <span className="wf-cu-days-axis-avg">avg</span>}
      <span className="wf-cu-days-axis-range">range</span>
    </span>
  );
}

RangeAxis.propTypes = { averaged: PropTypes.bool.isRequired };
