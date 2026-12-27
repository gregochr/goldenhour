import PropTypes from 'prop-types';
import { LANDING_TARGET } from '../../utils/settingsLanding.js';

const refShape = PropTypes.shape({ current: PropTypes.any });

/**
 * What the dialog holds while the drive times are calculated. Its status line is the one thing in it
 * that can hold focus, and it is where the reader lands.
 */
export function RefreshSpinner({ viewRef, statusRef }) {
  return (
    <div ref={viewRef} className="flex flex-col items-center gap-3 py-6">
      <div className="w-8 h-8 border-2 border-on border-t-transparent rounded-full animate-spin" />
      <p
        ref={statusRef}
        tabIndex={-1}
        className={`text-sm text-ink ${LANDING_TARGET}`}
        data-testid="settings-refresh-status"
      >
        Calculating drive times…
      </p>
      <p className="text-xs text-ink-3">Please wait — this takes a few seconds</p>
    </div>
  );
}

RefreshSpinner.propTypes = {
  viewRef: refShape.isRequired,
  statusRef: refShape.isRequired,
};

/** What the dialog holds once a recalculation succeeds: the count, and the way back. */
export function RefreshResult({
  viewRef, dismissRef, resultId, locationsUpdated = undefined, onDismiss,
}) {
  return (
    <div ref={viewRef} className="flex flex-col items-center gap-3 py-6">
      <span className="text-3xl">&#x2705;</span>
      <p id={resultId} className="text-sm text-ink">
        Done — {locationsUpdated} locations updated
      </p>
      {/* Where the reader lands, and it carries the count as its description — so landing on
          it says what happened, and one press goes back. */}
      <button
        ref={dismissRef}
        className="btn-secondary text-xs mt-2"
        onClick={onDismiss}
        aria-describedby={resultId}
        data-testid="settings-refresh-dismiss"
      >
        Back to settings
      </button>
    </div>
  );
}

RefreshResult.propTypes = {
  viewRef: refShape.isRequired,
  dismissRef: refShape.isRequired,
  resultId: PropTypes.string.isRequired,
  locationsUpdated: PropTypes.number,
  onDismiss: PropTypes.func.isRequired,
};
