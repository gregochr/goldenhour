import PropTypes from 'prop-types';

/**
 * The door lens note, moved verbatim out of {@code MapView} (code-quality-plan.md §4.1, Phase 2f-7b). The clear
 * handler stays in {@code MapView} (it resets the filters and keeps the focus fallback over {@code mapScreen} and
 * {@code mapPaneRef}) and arrives as {@code onClear}. The integrated behaviour is pinned by the {@code MapView*}
 * suites that read {@code map-lens-note}.
 *
 * <p>The lens note (one-screen-plan.md D12, which retired the door's landing strip with its `← Plan` return): a
 * named-spot set or a subject filter a door applied narrows the field, and a silent narrowing is the thing
 * §4 #3 of the doors plan forbids, so it is stated here, live (recomputed from the state in force), with the
 * one control that lifts exactly what the door applied. Door-sourced only.
 *
 * @param {object} props
 * @param {*} props.planDoor the door that opened the map, or null
 * @param {string[]} props.lensClauses the door's lens clauses
 * @param {string[]} props.carryClauses the clauses the map carries from the door
 * @param {function(): void} props.onClear lifts what the door applied
 * @returns {JSX.Element|null} the note, or nothing
 */
export default function MapLensNote({
  planDoor, lensClauses, carryClauses, onClear,
}) {
  if (!planDoor || (lensClauses.length === 0 && carryClauses.length === 0)) return null;
  return (
    <div data-testid="map-lens-note" className="wf-map-lens-note tabular-nums">
      <span>
        {carryClauses.length > 0
          ? `Carrying ${[...carryClauses, ...lensClauses].join(' · ')}`
          : lensClauses.join(' · ').replace(/^./, (first) => first.toUpperCase())}
      </span>
      <button
        type="button"
        data-testid="map-lens-note-clear"
        className="wf-map-lens-note-clear"
        onClick={onClear}
      >
        Clear
      </button>
    </div>
  );
}

MapLensNote.propTypes = {
  planDoor: PropTypes.oneOfType([PropTypes.object, PropTypes.string, PropTypes.bool]),
  lensClauses: PropTypes.arrayOf(PropTypes.string).isRequired,
  carryClauses: PropTypes.arrayOf(PropTypes.string).isRequired,
  onClear: PropTypes.func.isRequired,
};
