import PropTypes from 'prop-types';

/**
 * The one line a Runs panel shows before its subject has arrived: "Loading...", that it no longer exists, or why it
 * could not load. An error is drawn in the danger colour only once loading has finished.
 *
 * @param {object} props
 * @param {string} props.testId the line's test id
 * @param {boolean} props.loading true until the subject arrives
 * @param {string|null} [props.error] why it could not load
 * @param {boolean} props.notFound true when the server has no such subject
 * @param {string} props.goneText what to say when it has none
 */
export default function PanelStateText({
  testId, loading, error = null, notFound, goneText,
}) {
  const message = notFound ? goneText : error || 'Loading...';
  return (
    <p
      className={`px-[18px] py-4 text-sm ${error && !loading ? 'text-danger' : 'text-ink-3'}`}
      data-testid={testId}
    >
      {message}
    </p>
  );
}

PanelStateText.propTypes = {
  testId: PropTypes.string.isRequired,
  loading: PropTypes.bool.isRequired,
  error: PropTypes.string,
  notFound: PropTypes.bool.isRequired,
  goneText: PropTypes.string.isRequired,
};
