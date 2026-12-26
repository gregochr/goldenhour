import PropTypes from 'prop-types';

/**
 * The segmented group of {@code .wf-seg} toggle buttons, shared by the lens bar and the drill-down's controls so a chip
 * reads the same wherever it sits. Each caller draws its own wrapper and the visible caption with the id
 * {@code `${id}-label`}, which names the group.
 *
 * <p>{@code aria-pressed} rather than a radiogroup: these are toggle buttons in a labelled group, not form inputs.
 */
export default function SegmentButtons({ id, options, value, disabled, onSelect, segClassName = '' }) {
  return (
    <div
      className={`wf-seg${segClassName ? ` ${segClassName}` : ''}`}
      role="group"
      aria-labelledby={`${id}-label`}
      data-testid={id}
    >
      {options.map((option) => (
        <button
          key={option.id}
          type="button"
          data-testid={`${id}-option`}
          data-option={option.id}
          aria-pressed={option.id === value}
          disabled={disabled}
          onClick={() => onSelect(option.id)}
          className={`wf-seg-btn${option.id === value ? ' on' : ''}`}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

SegmentButtons.propTypes = {
  id: PropTypes.string.isRequired,
  options: PropTypes.arrayOf(PropTypes.shape({
    id: PropTypes.string.isRequired,
    label: PropTypes.string.isRequired,
  })).isRequired,
  value: PropTypes.string.isRequired,
  disabled: PropTypes.bool,
  onSelect: PropTypes.func.isRequired,
  /** Marks the axis, so the selected chip can take that axis's own colour. */
  segClassName: PropTypes.string,
};
