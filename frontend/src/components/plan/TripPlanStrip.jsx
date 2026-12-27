import PropTypes from 'prop-types';

/** The two lines and "›": the one thing a press on the strip does. */
function Words({ line1, line2 }) {
  return (
    <>
      <span className="wf-plan-strip-text">
        <span className="wf-plan-strip-1">{line1}</span>
        {' '}
        <span className="wf-plan-strip-2">{line2}</span>
      </span>
      <span className="wf-plan-strip-go" aria-hidden="true">›</span>
    </>
  );
}

Words.propTypes = { line1: PropTypes.string.isRequired, line2: PropTypes.string.isRequired };

/**
 * The plan's strip (plan-a-shoot-plan.md §4): one button, two lines and "›", at least 48px, never amber and not
 * dismissible before the event. On This week it sits above Your places; in the map view, under its header. After the
 * event it asks "How was it?" and carries a second button, "Not now", beside the first.
 *
 * @param {object} props
 * @param {string} props.line1
 * @param {string} props.line2
 * @param {function(React.MouseEvent): void} props.onOpen opens the page, or after the event the place
 * @param {?function(): void} [props.onNotNow] draws "Not now"
 * @param {string} [props.testId]
 */
export default function TripPlanStrip({
  line1, line2, onOpen, onNotNow = null, testId = 'trip-plan-strip',
}) {
  if (!onNotNow) {
    return (
      <button type="button" className="wf-plan-strip" data-testid={testId} onClick={onOpen}>
        <Words line1={line1} line2={line2} />
      </button>
    );
  }
  return (
    <div className="wf-plan-strip wf-plan-strip--ask">
      <button type="button" className="wf-plan-strip-main" data-testid={testId} onClick={onOpen}>
        <Words line1={line1} line2={line2} />
      </button>
      <button
        type="button"
        className="wf-btn wf-btn--quiet wf-plan-notnow"
        data-testid={testId === 'trip-plan-strip' ? 'trip-plan-not-now' : 'map-trip-plan-not-now'}
        onClick={onNotNow}
      >
        Not now
      </button>
    </div>
  );
}

TripPlanStrip.propTypes = {
  line1: PropTypes.string.isRequired,
  line2: PropTypes.string.isRequired,
  onOpen: PropTypes.func.isRequired,
  onNotNow: PropTypes.func,
  testId: PropTypes.string,
};
