import PropTypes from 'prop-types';
import { BUSY_BUTTON } from '../../utils/busyButton.js';
import { lookupShape } from './lookupPropTypes.js';

/** What a lookup found, with the button that saves it as home. */
export default function HomeLookupResult({
  result, saving, onSave, saveButtonRef,
}) {
  return (
    <div className="mt-2 flex items-center gap-3" data-testid="settings-lookup-result">
      <div>
        <p className="text-sm text-ink">
          <span className="inline-block w-2 h-2 rounded-full bg-ok mr-1.5" />
          {result.placeName}
        </p>
        <p className="text-xs text-ink-3">
          {result.latitude.toFixed(4)}, {result.longitude.toFixed(4)}
        </p>
      </div>
      <button
        ref={saveButtonRef}
        className={`btn-primary text-sm ml-auto ${BUSY_BUTTON}`}
        onClick={onSave}
        aria-disabled={saving || undefined}
        data-testid="settings-save-home-btn"
      >
        {saving ? 'Saving…' : 'Save'}
      </button>
    </div>
  );
}

HomeLookupResult.propTypes = {
  result: lookupShape.isRequired,
  saving: PropTypes.bool.isRequired,
  onSave: PropTypes.func.isRequired,
  saveButtonRef: PropTypes.object.isRequired,
};
