import PropTypes from 'prop-types';
import Caret from '../shared/Caret.jsx';

/**
 * The `Filters` chip that opens the popover (desktop) or the sheet (phone), with its count badge.
 *
 * @param {object} props
 * @param {{current: ?Element}} props.chipRef the button, which the popover hands focus back to
 * @param {boolean} props.open whether the panel is showing
 * @param {function} props.onOpenChange called with the flipped `open` on a press
 * @param {number} props.activeCount the badge's number; no badge at zero
 */
export default function FiltersChip({
  chipRef, open, onOpenChange, activeCount,
}) {
  return (
    <button
      ref={chipRef}
      type="button"
      data-testid="wf-filters-chip"
      className={`wf-filters-chip${activeCount > 0 ? ' active' : ''}`}
      aria-haspopup="dialog"
      aria-expanded={open}
      aria-controls="wf-filters-panel"
      onClick={() => onOpenChange(!open)}
    >
      Filters
      {activeCount > 0 && (
        <>
          {' '}
          {/* The name is the content, "Filters N", which is what is drawn (WCAG 2.5.3). */}
          <span className="wf-filters-badge" data-testid="wf-filters-badge">{activeCount}</span>
        </>
      )}
      <Caret />
    </button>
  );
}

FiltersChip.propTypes = {
  chipRef: PropTypes.shape({ current: PropTypes.any }).isRequired,
  open: PropTypes.bool.isRequired,
  onOpenChange: PropTypes.func.isRequired,
  activeCount: PropTypes.number.isRequired,
};
