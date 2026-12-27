import PropTypes from 'prop-types';

/**
 * The docked place panel's top bar (map-place-panel-plan.md K5): "Back to Ask" while the panel is over Ask, and
 * "Pick n of N" with its arrows when the place is one of the current answer's picks.
 *
 * @param {object} props
 * @param {boolean} props.stacked the panel is over Ask
 * @param {?{n: number, total: number, canPrev: boolean, canNext: boolean, onStep: function(number): void}} props.pickNav
 * @param {?Function} props.onBackToAsk
 * @param {{current: ?HTMLElement}} props.backRef the Back button, the panel's focus target when Ask held focus
 * @param {{current: ?HTMLElement}} props.closeRef the panel's focus survivor: stacked, that is Back
 */
export default function PlacePanelBar({
  stacked, pickNav, onBackToAsk, backRef, closeRef,
}) {
  return (
    <div className="wf-place-bar" data-testid="map-place-bar">
      {stacked && (
        <button
          ref={(node) => { backRef.current = node; closeRef.current = node; }}
          type="button"
          className="wf-place-back"
          data-testid="map-place-back"
          onClick={() => onBackToAsk?.()}
        >
          <span aria-hidden="true">‹</span>
          Back to Ask
        </button>
      )}
      {pickNav && (
        <div className="wf-place-pick" role="group" aria-label="Ask picks" data-testid="map-place-pick">
          {/* Announced as it steps: the arrows keep focus, so nothing else says the place has changed. */}
          <span className="wf-place-pick-n" data-testid="map-place-pick-n" aria-live="polite">
            {`Pick ${pickNav.n} of ${pickNav.total}`}
          </span>
          <button
            type="button"
            className="wf-place-step"
            data-testid="map-place-pick-prev"
            aria-label="Previous pick"
            aria-disabled={pickNav.canPrev ? undefined : 'true'}
            onClick={() => { if (pickNav.canPrev) pickNav.onStep(-1); }}
          >
            <span aria-hidden="true">‹</span>
          </button>
          <button
            type="button"
            className="wf-place-step"
            data-testid="map-place-pick-next"
            aria-label="Next pick"
            aria-disabled={pickNav.canNext ? undefined : 'true'}
            onClick={() => { if (pickNav.canNext) pickNav.onStep(1); }}
          >
            <span aria-hidden="true">›</span>
          </button>
        </div>
      )}
    </div>
  );
}

PlacePanelBar.propTypes = {
  stacked: PropTypes.bool.isRequired,
  pickNav: PropTypes.shape({
    n: PropTypes.number.isRequired,
    total: PropTypes.number.isRequired,
    canPrev: PropTypes.bool.isRequired,
    canNext: PropTypes.bool.isRequired,
    onStep: PropTypes.func.isRequired,
  }),
  onBackToAsk: PropTypes.func,
  backRef: PropTypes.shape({ current: PropTypes.any }).isRequired,
  closeRef: PropTypes.shape({ current: PropTypes.any }).isRequired,
};
