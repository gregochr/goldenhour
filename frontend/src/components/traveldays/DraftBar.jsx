import { useLayoutEffect, useRef } from 'react';
import PropTypes from 'prop-types';
import { textButtonClass } from '../users/userFormClasses.js';
import { BUSY_BUTTON_SECONDARY } from '../../utils/busyButton.js';

/**
 * The bar under the grid for a draft made with the Add panel closed: its dates, Clear, and Add range once it has an end.
 *
 * @param {object} props
 * @param {{start: string, end: string|null}} props.span the ordered draft
 * @param {{dates: string, detail: string}} props.text the draft's words
 * @param {boolean} props.overlaps whether the draft touches an existing range
 * @param {boolean} props.saving whether Add range is in flight
 * @param {string} props.error the refusal to show
 * @param {() => void} props.onClear drops the draft
 * @param {() => void} props.onAdd posts the draft; it must itself ignore a press while one is out
 */
export default function DraftBar({ span, text, overlaps, saving, error, onClear, onAdd }) {
  const addRef = useRef(null);
  const clearRef = useRef(null);
  // An add that had no answer and had been made shows up when the list is read: Add range is disabled under the
  // reader's focus, which goes to Clear.
  useLayoutEffect(() => {
    if (overlaps && addRef.current && document.activeElement === addRef.current) {
      clearRef.current.focus({ preventScroll: true });
    }
  }, [overlaps]);
  return (
    <div
      className="mt-2 flex flex-wrap items-center gap-x-2.5 gap-y-1 rounded-md bg-chip px-2.5 py-2 text-row text-ink-2"
      data-testid="travel-draft-bar"
    >
      <span data-testid="travel-draft-text">
        {span.end == null && 'From '}
        <span className="font-medium text-ink">{text.dates}</span>
        {' · '}{text.detail}
      </span>
      {overlaps && (
        <span className="text-ink" data-testid="travel-draft-overlap">
          {'·'} overlaps an existing range
        </span>
      )}
      <span className="flex-1" />
      <button ref={clearRef} type="button" className={textButtonClass} onClick={onClear} data-testid="travel-draft-clear">
        Clear
      </button>
      {span.end != null && (
        <button
          ref={addRef}
          type="button"
          className={`btn-secondary max-[639px]:min-h-11 ${BUSY_BUTTON_SECONDARY}`}
          disabled={overlaps}
          aria-disabled={saving ? 'true' : undefined}
          onClick={onAdd}
          data-testid="travel-draft-add"
        >
          {saving ? 'Adding…' : 'Add range'}
        </button>
      )}
      {error && (
        <p className="basis-full text-xs text-danger" role="alert" data-testid="travel-draft-error">{error}</p>
      )}
    </div>
  );
}

DraftBar.propTypes = {
  span: PropTypes.shape({ start: PropTypes.string, end: PropTypes.string }).isRequired,
  text: PropTypes.shape({ dates: PropTypes.string, detail: PropTypes.string }).isRequired,
  overlaps: PropTypes.bool.isRequired,
  saving: PropTypes.bool.isRequired,
  error: PropTypes.string.isRequired,
  onClear: PropTypes.func.isRequired,
  onAdd: PropTypes.func.isRequired,
};
