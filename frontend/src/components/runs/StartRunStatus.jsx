import PropTypes from 'prop-types';

/**
 * The Start a run panel's status line.
 *
 * <p>Two live regions, always mounted and empty until written to (one that appears already holding its text is
 * announced unreliably): errors interrupt, successes wait their turn.
 *
 * @param {object} props
 * @param {{type: string, message: string}|null} [props.status] what to say, if anything
 */
export default function StartRunStatus({ status = null }) {
  return (
    <div className="px-[18px] pb-4 text-xs max-[639px]:px-4" data-testid="start-run-status">
      <p role="alert" className="text-danger" data-testid="start-run-status-error">
        {status?.type === 'error' ? status.message : ''}
      </p>
      <p role="status" className="text-ok" data-testid="start-run-status-ok">
        {status?.type === 'success' ? status.message : ''}
      </p>
    </div>
  );
}

StartRunStatus.propTypes = {
  status: PropTypes.shape({ type: PropTypes.string.isRequired, message: PropTypes.string.isRequired }),
};
