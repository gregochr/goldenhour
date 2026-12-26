import React from 'react';
import PropTypes from 'prop-types';
import HeatThumbLabels from './HeatThumbLabels.jsx';

/**
 * A card's canvas well: the heat canvas and the label overlay measured over it. It carries the frame's aspect (the same
 * number the painter is given) so the canvas has its final height before the coastline arrives and nothing below moves
 * when it paints (`.wf-hc-cv canvas` in index.css).
 */
export default function HeatCardWell({
  cardKey, aspect, canvasRef, geoFrame, placement, registerLabelNode,
}) {
  // The overlay's placement once measured. `measured` is false on the very first render after a paint — before the
  // layout effect has had a chance to run — which is exactly when the label candidates must render off-screen for
  // measurement rather than at a stale or absent position.
  const measured = Boolean(placement && placement.frame === geoFrame);
  return (
    <span data-testid="wf-heat-well" className="wf-hc-cv" style={{ '--wf-thumb-aspect': aspect }}>
      <canvas
        aria-hidden="true"
        data-testid="wf-heat-canvas"
        ref={canvasRef}
      />
      <HeatThumbLabels
        cardKey={cardKey}
        geoFrame={geoFrame}
        placement={placement}
        measured={measured}
        registerLabelNode={registerLabelNode}
      />
    </span>
  );
}

HeatCardWell.propTypes = {
  cardKey: PropTypes.string.isRequired,
  aspect: PropTypes.number,
  canvasRef: PropTypes.func.isRequired,
  geoFrame: PropTypes.object,
  placement: PropTypes.object,
  registerLabelNode: PropTypes.func.isRequired,
};
