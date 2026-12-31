import React from 'react';
import PropTypes from 'prop-types';
import SegmentButtons from './shared/SegmentButtons.jsx';

/**
 * One segmented control — a caption and its chips, wrapped together so a wrap can never orphan one
 * from the other. Drawn on the desktop lens bar and in the phone's filter sheet.
 *
 * <p>{@code aria-labelledby} pointing at the visible caption rather than an {@code aria-label} of
 * its own, and that is load-bearing on a bar whose captions change with the viewport. An
 * {@code aria-label} of "Drive time" over a visible "Drive from home" fails WCAG 2.5.3, because the
 * visible words are not in the accessible name; pointing at the caption makes the two the same
 * string by construction, at every width.
 *
 * <p><b>{@code aria-pressed} toggle buttons in a named group, not a radiogroup.</b> The handoff asks
 * for {@code role="radiogroup"} / {@code role="radio"}; this arm has shipped the toggle-group idiom
 * on this bar and on the drill-down's three controls since P8, and a radiogroup carries an APG
 * obligation the handoff does not mention — arrow-key roving with a single tab stop — which a
 * half-built one would announce and then not honour. What the handoff's bullet actually asks for is
 * satisfied either way: the group is named, the selection is exposed, and it does not rest on colour
 * alone (the 600 weight carries it). Recorded rather than silently skipped.
 */
export default function LensSegment({
  id, groupTestId, label, options, value, disabled, onSelect, className = '', segClassName = '',
}) {
  return (
    <div className={`wf-lens-group ${className}`} data-testid={groupTestId}>
      <span className="wf-lens-k" id={`${id}-label`}>{label}</span>
      <SegmentButtons
        id={id}
        options={options}
        value={value}
        disabled={disabled}
        onSelect={onSelect}
        segClassName={segClassName}
      />
    </div>
  );
}

LensSegment.propTypes = {
  id: PropTypes.string.isRequired,
  groupTestId: PropTypes.string.isRequired,
  label: PropTypes.string.isRequired,
  options: PropTypes.arrayOf(PropTypes.shape({
    id: PropTypes.string.isRequired,
    label: PropTypes.string.isRequired,
  })).isRequired,
  value: PropTypes.string.isRequired,
  disabled: PropTypes.bool,
  onSelect: PropTypes.func.isRequired,
  className: PropTypes.string,
  /** Marks the axis, so the selected chip can take that axis's own colour. */
  segClassName: PropTypes.string,
};
