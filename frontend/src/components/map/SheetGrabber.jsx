import PropTypes from 'prop-types';

/**
 * The phone sheet's grabber: drag it, or press it, between the first view and the full one.
 *
 * @param {object} props
 * @param {object} props.sheet {@code useSheetExpansion}'s return: {@code expanded}, {@code toggle}, {@code grabberRef},
 *        {@code drag} and {@code swallowClick} (true when the click only ends a drag)
 * @param {string} props.name the place's name, for the button's accessible name
 */
export default function SheetGrabber({ sheet, name }) {
  const {
    expanded, toggle, grabberRef, drag, swallowClick,
  } = sheet;
  return (
    <button
      ref={grabberRef}
      type="button"
      className="wf-psheet-grab"
      data-testid="map-sheet-grabber"
      aria-expanded={expanded}
      aria-label={`Full details for ${name}`}
      {...drag}
      onClick={(e) => { if (!swallowClick(e)) toggle(); }}
    >
      <span aria-hidden="true" />
    </button>
  );
}

SheetGrabber.propTypes = {
  sheet: PropTypes.shape({
    expanded: PropTypes.bool.isRequired,
    toggle: PropTypes.func.isRequired,
    grabberRef: PropTypes.shape({ current: PropTypes.any }).isRequired,
    drag: PropTypes.object.isRequired,
    swallowClick: PropTypes.func.isRequired,
  }).isRequired,
  name: PropTypes.string.isRequired,
};
