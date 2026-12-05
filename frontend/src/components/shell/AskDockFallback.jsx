import React from 'react';
import PropTypes from 'prop-types';
import { ASK_DOCK_ID } from '../ask/askIds.js';

/**
 * The dock's stand-in while its chunk loads: the same `aside` box (same band width, same sticky
 * or stretch rule), empty, inert and hidden from assistive tech, so the page beside it does not jump
 * when the real dock replaces it.
 *
 * @param {object} props
 * @param {'desktop'|'wide'} props.band
 * @param {boolean} props.sticky
 */
export default function AskDockFallback({ band, sticky }) {
  return (
    <aside
      id={ASK_DOCK_ID}
      aria-hidden="true"
      inert
      data-testid="ask-dock-fallback"
      data-band={band}
      data-sticky={sticky ? '' : undefined}
      className="wf-ask-dock"
    />
  );
}

AskDockFallback.propTypes = {
  band: PropTypes.oneOf(['desktop', 'wide']).isRequired,
  sticky: PropTypes.bool.isRequired,
};
