import PropTypes from 'prop-types';
import ChunkFailurePanel, { loadFailureText } from '../shared/ChunkFailurePanel.jsx';

/**
 * The one note for the map layers whose chunks did not arrive. The map stays as it is (tiles, lens, drilldown, list);
 * the note sits in the bottom-left chrome column, above the legend and the phone's peek sheet, and can be dismissed.
 *
 * @param {object} props
 * @param {string[]} props.labels what failed, as each reads mid-sentence
 * @param {function(): void} props.onDismiss hides the note until the next page load
 * @param {{current: ?HTMLElement}} props.mapPaneRef where focus goes as the note goes
 * @param {function(): void} [props.reload] defaults to reloading the page (overridable for tests: jsdom cannot stub
 *        {@code window.location.reload})
 */
export default function MapLayerNote({
  labels, onDismiss, mapPaneRef, reload = () => window.location.reload(),
}) {
  const handleDismiss = () => {
    mapPaneRef.current?.focus({ preventScroll: true });
    onDismiss();
  };
  return (
    <div className="max-w-60 bg-surface border border-line rounded-lg" data-testid="map-layer-note">
      <ChunkFailurePanel
        message={loadFailureText(labels.join(' and '))}
        onReload={reload}
        onClose={handleDismiss}
        closeLabel="Dismiss map loading message"
        closeSize="s"
        compact
      />
    </div>
  );
}

MapLayerNote.propTypes = {
  labels: PropTypes.arrayOf(PropTypes.string).isRequired,
  onDismiss: PropTypes.func.isRequired,
  mapPaneRef: PropTypes.shape({ current: PropTypes.any }).isRequired,
  reload: PropTypes.func,
};
