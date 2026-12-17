import PropTypes from 'prop-types';

/**
 * The phone's door lens line (one-screen-plan.md D12, the old lens note, kept for the phone alone since Fell F5f moved it
 * into the Filters panel on tablet and desktop): a named-spot set or a subject filter a Plan door applied narrows the
 * field, and a silent narrowing is the thing §4 #3 of the doors plan forbids, so it is stated here, live, with the one
 * control that lifts exactly what the door applied.
 *
 * @param {object} props
 * @param {string} props.text the narrowing in words ("Carrying ..." / "Showing N spots")
 * @param {function(): void} props.onClear lifts what the door applied (and hands focus to the view's title)
 * @returns {JSX.Element} the line
 */
export default function MapLensLine({ text, onClear }) {
  return (
    <div data-testid="map-lens-note" className="wf-map-lens-note tabular-nums">
      <span>{text}</span>
      <button type="button" data-testid="map-lens-note-clear" className="wf-map-lens-note-clear" onClick={onClear}>
        Clear
      </button>
    </div>
  );
}

MapLensLine.propTypes = {
  text: PropTypes.string.isRequired,
  onClear: PropTypes.func.isRequired,
};
