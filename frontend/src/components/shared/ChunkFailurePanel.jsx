import PropTypes from 'prop-types';
import CloseButton from './CloseButton.jsx';

/** What a surface says when its chunk did not arrive. */
export const loadFailureText = (label) => `Couldn't load ${label}. Check your connection, then reload.`;

/** What it says when it did arrive and then broke: the connection is not the reader's problem. */
export const renderFailureText = (label) => `Something went wrong with ${label}. Reload to try again.`;

/**
 * The message and controls of a surface that failed: the sentence (a {@code role="alert"}, so a screen reader hears it
 * arrive), a Reload, and optionally the shared ✕.
 *
 * @param {object} props
 * @param {string} props.messageId DOM id of the sentence, for {@code aria-describedby}
 * @param {string} props.message the sentence
 * @param {function} props.onReload what Reload does
 * @param {function} [props.onClose] offers a ✕ that calls this
 * @param {string} [props.closeLabel] the ✕'s accessible name, "Close …" or "Dismiss …"
 * @param {'m'|'s'} [props.closeSize] `s` for a note
 * @param {boolean} [props.escape] whether Escape closes it too
 * @param {boolean} [props.compact] a small note over something that must stay visible
 */
export default function ChunkFailurePanel({
  messageId, message, onReload, onClose, closeLabel, closeSize = 'm', escape = false, compact = false,
}) {
  return (
    <div
      className={`relative flex flex-col items-center text-center ${compact ? 'gap-2 p-3 text-ctl' : 'gap-3 p-6'}`}
      data-testid="chunk-error"
    >
      {onClose && (
        // Placed by a wrapper: `.wf-close` sets its own `position`.
        <span className="absolute top-2 right-2">
          <CloseButton label={closeLabel} onClick={onClose} size={closeSize} escape={escape} testId="chunk-error-close" />
        </span>
      )}
      <p id={messageId} role="alert" className={onClose ? 'text-ink px-6 pt-2' : 'text-ink'}>{message}</p>
      <button type="button" onClick={onReload} data-testid="chunk-error-reload" className="btn-primary">
        Reload
      </button>
    </div>
  );
}

ChunkFailurePanel.propTypes = {
  messageId: PropTypes.string,
  message: PropTypes.string.isRequired,
  onReload: PropTypes.func.isRequired,
  onClose: PropTypes.func,
  closeLabel: PropTypes.string,
  closeSize: PropTypes.oneOf(['m', 's']),
  escape: PropTypes.bool,
  compact: PropTypes.bool,
};
