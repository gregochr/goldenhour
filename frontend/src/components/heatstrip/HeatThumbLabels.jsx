import React from 'react';
import PropTypes from 'prop-types';
import { areaLabel } from '../../utils/heatAreaLabel.js';

/** The off-screen box an unmeasured candidate renders in, so it can be measured before it is placed. */
function labelStyle(box) {
  return box
    ? { left: `${box.x}px`, top: `${box.y}px` }
    : { left: '-9999px', top: '0px', visibility: 'hidden' };
}

/**
 * The HOME marker, when the card's frame has one.
 *
 * <p>Undefined box while unmeasured (render off-screen to be measured); null once measured and
 * dropped (render nothing); a box once measured and placed.
 */
function HomeLabel({
  cardKey, placement, measured, registerLabelNode,
}) {
  const box = measured ? placement.home : undefined;
  if (measured && !box) return null;
  return (
    <span
      ref={(node) => registerLabelNode(`${cardKey}::home`, node)}
      className="wf-hm"
      data-testid="wf-heat-home"
      style={labelStyle(box)}
    >
      <i className="wf-hm-mk" aria-hidden="true" />
      <b className="wf-hm-lb">HOME</b>
    </span>
  );
}

HomeLabel.propTypes = {
  cardKey: PropTypes.string.isRequired,
  placement: PropTypes.shape({ home: PropTypes.shape({ x: PropTypes.number, y: PropTypes.number }) }),
  measured: PropTypes.bool.isRequired,
  registerLabelNode: PropTypes.func.isRequired,
};

/**
 * The thumbnail's label overlay: the HOME marker and the region names, each placed by the label
 * placement pass once measured.
 *
 * <p>Decorative duplication of what the card already states accessibly — the deleted popup's own
 * `.wf-mlab` is the precedent (plan §2.2) — so the whole layer is `aria-hidden`. No `!geoFailed`
 * gate of its own: the check above (the card) already unmounts the whole well on that path, and this
 * is the SECOND, independent absence mechanism — `drawGeo` returning null clears `geoFrame` for this
 * card while the well stays mounted.
 *
 * @param {object} props
 * @param {string} props.cardKey the window key the label nodes are registered under
 * @param {?object} props.geoFrame the card's frame geometry (home, regions, hot, tiny), or null
 * @param {?object} props.placement the placement pass's result for this card (home, regions)
 * @param {boolean} props.measured whether the placement belongs to the current frame
 * @param {Function} props.registerLabelNode the ref callback sink, `(id, node) => void`
 */
export default function HeatThumbLabels({
  cardKey, geoFrame, placement, measured, registerLabelNode,
}) {
  return (
    <span className="wf-tlab" aria-hidden="true" data-testid="wf-heat-labels">
      {geoFrame?.home && (
        <HomeLabel
          cardKey={cardKey}
          placement={placement}
          measured={measured}
          registerLabelNode={registerLabelNode}
        />
      )}
      {(geoFrame?.regions || []).map((region) => {
        const box = measured ? placement.regions.get(region.name) : undefined;
        if (measured && !box) return null;
        return (
          <span
            key={region.name}
            ref={(node) => registerLabelNode(`${cardKey}::region::${region.name}`, node)}
            className="wf-tlab-rg"
            data-testid="wf-heat-area"
            data-region={region.name}
            data-hot={region.name === geoFrame.hot ? 'true' : undefined}
            style={labelStyle(box)}
          >
            {areaLabel(region.name, geoFrame.tiny)}
          </span>
        );
      })}
    </span>
  );
}

HeatThumbLabels.propTypes = {
  cardKey: PropTypes.string.isRequired,
  geoFrame: PropTypes.shape({
    home: PropTypes.oneOfType([PropTypes.bool, PropTypes.object]),
    regions: PropTypes.arrayOf(PropTypes.shape({ name: PropTypes.string })),
    hot: PropTypes.string,
    tiny: PropTypes.bool,
  }),
  placement: PropTypes.shape({
    home: PropTypes.shape({ x: PropTypes.number, y: PropTypes.number }),
    regions: PropTypes.instanceOf(Map),
  }),
  measured: PropTypes.bool.isRequired,
  registerLabelNode: PropTypes.func.isRequired,
};
