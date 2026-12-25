import PropTypes from 'prop-types';
import MapPlaceActions from './MapPlaceActions.jsx';

/**
 * The sheet's body: the first view (the verdict and what qualifies it, and the hot topics), the foot (a past window's
 * rating block, "More about this place" and the go action, so Leave by is last) and, while expanded, everything else.
 * Unmounted while collapsed, never hidden.
 */
export default function SheetBody({
  parts, actions, expanded, onToggle, restRef, restId,
}) {
  return (
    <div className="wf-callout-body wf-psheet-body" data-testid="map-sheet-body">
      <div className="wf-psheet-first">
        {parts.lead}
      </div>
      <div className="wf-psheet-foot">
        {parts.rating}
        <button
          type="button"
          className="wf-psheet-more"
          data-testid="map-sheet-more"
          aria-expanded={expanded}
          aria-controls={expanded ? restId : undefined}
          onClick={onToggle}
        >
          {expanded ? 'Less about this place' : 'More about this place'}
        </button>
        <MapPlaceActions {...actions} />
      </div>
      {expanded && (
        <div className="wf-psheet-rest" id={restId} ref={restRef} data-testid="map-sheet-rest">
          {parts.rest}
        </div>
      )}
    </div>
  );
}

SheetBody.propTypes = {
  parts: PropTypes.shape({ lead: PropTypes.node, rating: PropTypes.node, rest: PropTypes.node }).isRequired,
  actions: PropTypes.object.isRequired,
  expanded: PropTypes.bool.isRequired,
  onToggle: PropTypes.func.isRequired,
  restRef: PropTypes.shape({ current: PropTypes.any }).isRequired,
  restId: PropTypes.string.isRequired,
};
