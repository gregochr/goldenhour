import React from 'react';
import PropTypes from 'prop-types';
import { GLANCE_MINUTES } from '../../utils/planningArea.js';

/** The planning-area threshold in whole hours, for the beyond line's own sentence. */
const GLANCE_HOURS = GLANCE_MINUTES / 60;

/**
 * The beyond line: named, never counted, and only where a drive was actually measured: `beyondRegions`
 * withholds an unmeasured region precisely so this line cannot claim a distance nobody computed.
 *
 * <p>The link is P7's, deferred from P2 for the reason this arm defers every such control: a
 * line naming places you cannot reach, with no route to them, is the "number with no route
 * to the thing it counts" defect CLAUDE.md already records against Close-to-home. It opens
 * search pre-filled with the FIRST beyond region — `beyondRegions` is sorted nearest-first,
 * so that is the one a reader is most likely to want, and the box is left editable rather
 * than the link being one-per-region: six links would make the tail longer than the matrix.
 * It is a link into search rather than a direct origin move because a beyond region may
 * have no base town, and a control that silently does nothing is worse than one that shows
 * you why.
 *
 * @param {object} props
 * @param {Array<string>} props.beyond the region names, nearest first; none draws nothing
 * @param {Function} [props.onSearchRegion] `(regionName)` opens search pre-filled with the first beyond region. Omit and
 *        the line renders without its link
 */
export default function HeatStripBeyond({ beyond, onSearchRegion }) {
  if (beyond.length === 0) return null;
  return (
    <p data-testid="wf-heat-beyond" className="wf-hstrip-beyond">
      {`Beyond ${GLANCE_HOURS}h from home: ${beyond.join(' · ')}`}
      {onSearchRegion && (
        <>
          {' '}
          <button
            type="button"
            data-testid="wf-heat-beyond-search"
            className="wf-hstrip-beyond-act"
            onClick={() => onSearchRegion(beyond[0])}
          >
            {`Plan from ${beyond[0]}`}
            <span aria-hidden="true"> ›</span>
          </button>
        </>
      )}
    </p>
  );
}

HeatStripBeyond.propTypes = {
  beyond: PropTypes.arrayOf(PropTypes.string).isRequired,
  onSearchRegion: PropTypes.func,
};
