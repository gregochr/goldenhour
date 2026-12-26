import PropTypes from 'prop-types';
import GuideLink from '../guide/GuideLink.jsx';

/**
 * The section's heading row for a reader who picks: the title, the guide door, the button that opens the picker
 * and, on desktop while a read-only picker is open, Done.
 *
 * @param {object} props
 * @param {object} props.openerRef the opening button, so focus can be handed back to it
 * @param {boolean} props.showOpen draw the opening button
 * @param {string} props.buttonLabel its words
 * @param {() => void} props.onOpen
 * @param {boolean} props.showDone draw Done
 * @param {() => void} props.onClose
 */
export default function SubRegionHeader({ openerRef, showOpen, buttonLabel, onOpen, showDone, onClose }) {
  return (
    <div className="flex items-center justify-between gap-3 mb-2">
      <div className="flex items-center gap-2">
        <h3 id="sub-regions-heading" className="text-xs font-semibold text-ink-3 ">
          Your sub-regions
        </h3>
        <GuideLink section="subRegions" label="About sub-regions" />
      </div>
      {showOpen && (
        <button
          ref={openerRef}
          type="button"
          className="btn-secondary text-sm"
          onClick={onOpen}
          data-testid="sub-regions-open"
        >
          {buttonLabel}
        </button>
      )}
      {showDone && (
        <button type="button" className="btn-secondary text-sm" onClick={onClose} data-testid="sub-regions-close">
          Done
        </button>
      )}
    </div>
  );
}

SubRegionHeader.propTypes = {
  openerRef: PropTypes.shape({ current: PropTypes.any }).isRequired,
  showOpen: PropTypes.bool.isRequired,
  buttonLabel: PropTypes.string.isRequired,
  onOpen: PropTypes.func.isRequired,
  showDone: PropTypes.bool,
  onClose: PropTypes.func.isRequired,
};
