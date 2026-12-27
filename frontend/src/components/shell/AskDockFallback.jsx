import React, { useLayoutEffect } from 'react';
import PropTypes from 'prop-types';
import { ASK_DOCK_ID } from '../ask/askIds.js';

/**
 * The dock's stand-in while its chunk loads: the same `aside` box (same band width, same sticky
 * or stretch rule), empty, inert and hidden from assistive tech, so the page beside it does not jump
 * when the real dock replaces it. It opens with the dock's own animation and tells its caller it was
 * drawn, so the dock that replaces it does not run that animation a second time.
 *
 * @param {object} props
 * @param {'desktop'|'wide'} props.band
 * @param {boolean} props.sticky
 * @param {function(): void} [props.onShown] the column is now held
 */
export default function AskDockFallback({ band, sticky, onShown = undefined }) {
  useLayoutEffect(() => { onShown?.(); }, [onShown]);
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
  onShown: PropTypes.func,
};
