import PropTypes from 'prop-types';
import { formatRelativeAge } from '../../utils/relativeTime.js';
import { LANDING_TARGET } from '../../utils/settingsLanding.js';
import { GuideWhy } from '../guide/GuideLink.jsx';

/**
 * The Drive times section: the Refresh button, when they were last calculated, and a failed
 * refresh's sentence. Pro; a Lite reader gets the greyed controls and the guide's door.
 */
export default function DriveTimesSection({
  drive, isPro, hasHome, calculatedAt, now,
}) {
  const {
    postcodeChanged, refreshError, refreshErrorId, refreshBtnRef, driveCalcRef, refreshErrorRef,
    handleRefresh,
  } = drive;

  // Verbose style ("Just now" / "5 min ago"); tiers live in the shared helper, which adds the
  // days tier this stamp needs — it only moved on a button press, so "744h ago" was reachable.
  const formatCalcTime = (iso) => (now == null ? null : formatRelativeAge(iso, { verbose: true, now }));

  return (
    <section>
      <h3 className="text-xs font-semibold text-ink-3 mb-2">Drive times</h3>
      <div className={!isPro ? 'opacity-45 pointer-events-none' : undefined}>
        <button
          ref={refreshBtnRef}
          className="btn-primary text-sm w-full"
          onClick={handleRefresh}
          disabled={!isPro || !hasHome || !postcodeChanged}
          // A failed refresh lands the reader back here; the error is what they need to hear.
          aria-describedby={refreshError ? refreshErrorId : undefined}
          data-testid="settings-refresh-drive-btn"
        >
          Refresh drive times
        </button>
        {!hasHome && (
          <p className="text-xs text-ink-3 mt-1">Set a home location first.</p>
        )}
        {isPro && calculatedAt && (
          <p
            ref={driveCalcRef}
            tabIndex={-1}
            className={`text-xs text-ink-3 mt-1 ${LANDING_TARGET}`}
            data-testid="settings-drive-calc-time"
          >
            Last calculated: {formatCalcTime(calculatedAt)}
          </p>
        )}
        {refreshError && (
          <p
            id={refreshErrorId}
            ref={refreshErrorRef}
            tabIndex={-1}
            className={`text-sm text-danger mt-1 ${LANDING_TARGET}`}
            data-testid="settings-refresh-error"
          >
            {refreshError}
          </p>
        )}
      </div>
      {/* Outside the greyed wrapper, which is pointer-events-none. */}
      {!isPro && <GuideWhy section="settingsDrive" testId="guide-why-drive" />}
    </section>
  );
}

DriveTimesSection.propTypes = {
  drive: PropTypes.shape({
    postcodeChanged: PropTypes.bool.isRequired,
    refreshError: PropTypes.string,
    refreshErrorId: PropTypes.string.isRequired,
    refreshBtnRef: PropTypes.object.isRequired,
    driveCalcRef: PropTypes.object.isRequired,
    refreshErrorRef: PropTypes.object.isRequired,
    handleRefresh: PropTypes.func.isRequired,
  }).isRequired,
  isPro: PropTypes.bool.isRequired,
  hasHome: PropTypes.bool.isRequired,
  calculatedAt: PropTypes.string,
  now: PropTypes.number,
};
