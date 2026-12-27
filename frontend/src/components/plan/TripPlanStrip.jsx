import PropTypes from 'prop-types';

/**
 * The plan's strip (plan-a-shoot-plan.md §4): one button, two lines and "›", at least 48px, never amber and not
 * dismissible before the event. On This week it sits above Your places; in the map view, under its header.
 *
 * @param {object} props
 * @param {string} props.line1
 * @param {string} props.line2
 * @param {function(React.MouseEvent): void} props.onOpen opens the page
 * @param {string} [props.testId]
 */
export default function TripPlanStrip({ line1, line2, onOpen, testId = 'trip-plan-strip' }) {
  return (
    <button type="button" className="wf-plan-strip" data-testid={testId} onClick={onOpen}>
      <span className="wf-plan-strip-text">
        <span className="wf-plan-strip-1">{line1}</span>
        {' '}
        <span className="wf-plan-strip-2">{line2}</span>
      </span>
      <span className="wf-plan-strip-go" aria-hidden="true">›</span>
    </button>
  );
}

TripPlanStrip.propTypes = {
  line1: PropTypes.string.isRequired,
  line2: PropTypes.string.isRequired,
  onOpen: PropTypes.func.isRequired,
  testId: PropTypes.string,
};
