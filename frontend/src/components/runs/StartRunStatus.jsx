import { useEffect, useRef } from 'react';
import PropTypes from 'prop-types';

/**
 * The Start a run panel's status line.
 *
 * <p>Two live regions, always mounted and empty until written to (one that appears already holding its text is
 * announced unreliably): errors interrupt, successes and the waiting line wait their turn. Empty, it takes no room; a
 * long answer wraps, and past a few lines scrolls, so that the footer never grows over the options.
 *
 * <p>A new line is brought into view, with the footer it sits in: beside a list the panel starts under the Operations
 * header, with its footer below the fold until the page is scrolled.
 *
 * @param {object} props
 * @param {{type: string, message: string}|null} [props.status] what to say, if anything
 */
export default function StartRunStatus({ status = null }) {
  const box = useRef(null);
  const message = status?.message;
  useEffect(() => {
    // Not in jsdom, which has no layout.
    if (message) box.current.parentElement.scrollIntoView?.({ block: 'nearest' });
  }, [message]);
  return (
    <div
      ref={box}
      className="max-h-24 overflow-y-auto break-words px-[18px] text-xs max-[639px]:px-4"
      data-testid="start-run-status"
    >
      <p role="alert" className="text-danger not-empty:pt-3" data-testid="start-run-status-error">
        {status?.type === 'error' ? status.message : ''}
      </p>
      <p
        role="status"
        className={`not-empty:pt-3 ${status?.type === 'waiting' ? 'text-ink-2' : 'text-ok'}`}
        data-testid="start-run-status-ok"
      >
        {status?.type === 'success' || status?.type === 'waiting' ? status.message : ''}
      </p>
    </div>
  );
}

StartRunStatus.propTypes = {
  status: PropTypes.shape({ type: PropTypes.string.isRequired, message: PropTypes.string.isRequired }),
};
