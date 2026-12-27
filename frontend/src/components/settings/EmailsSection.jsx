import PropTypes from 'prop-types';

/**
 * The marketing-email checkbox. Every role, no Pro pill: consent is not a feature. The wording is the
 * registration checkbox's, so withdrawing reads as giving did.
 */
export default function EmailsSection({
  boxRef, checked, saving, saved, failed, errorId, onChange,
}) {
  return (
    <section data-testid="settings-marketing-section">
      <h3 className="text-xs font-semibold text-ink-3 mb-2">Emails</h3>
      <div className="flex flex-col gap-1">
        <label className="flex items-start gap-2 text-sm text-ink cursor-pointer">
          <input
            ref={boxRef}
            type="checkbox"
            checked={checked}
            onChange={onChange}
            disabled={saving}
            aria-describedby={failed ? errorId : undefined}
            className="mt-0.5 accent-on"
            data-testid="settings-marketing-checkbox"
          />
          <span>Send me occasional emails about new features and photography tips</span>
        </label>
        <p className="text-xs text-ink-3">We only send account emails otherwise.</p>
        <span
          className="tabular-nums text-xs text-ink-3"
          aria-live="polite"
          data-testid="settings-marketing-status"
        >
          {saving ? 'Saving…' : saved ? 'Saved' : ''}
        </span>
        {failed && (
          <p
            id={errorId}
            role="alert"
            className="text-xs text-danger"
            data-testid="settings-marketing-error"
          >
            Could not save the email preference. Try again.
          </p>
        )}
      </div>
    </section>
  );
}

EmailsSection.propTypes = {
  boxRef: PropTypes.shape({ current: PropTypes.any }).isRequired,
  checked: PropTypes.bool.isRequired,
  saving: PropTypes.bool.isRequired,
  saved: PropTypes.bool.isRequired,
  failed: PropTypes.bool.isRequired,
  errorId: PropTypes.string.isRequired,
  onChange: PropTypes.func.isRequired,
};
