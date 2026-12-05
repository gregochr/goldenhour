import React from 'react';
import PropTypes from 'prop-types';
import SkySymbol from '../shared/SkySymbol.jsx';
import { SKY_LABEL } from '../../utils/skyCondition.js';

/** A sky word of at least this many characters ("High cloud", "Partly cloudy") is the one whose share the narrowest cards drop (index.css). */
const LONG_SKY_WORD = 10;

/**
 * The sky row (sky-symbols-plan.md, SK2): the card's most common sky and its share, under the
 * verdict. Always drawn on a live card (empty and aria-hidden when no place has a sky) so
 * neighbours keep one baseline, as the topics row is. The caller draws none for an away window,
 * which has no pool.
 *
 * @param {object} props
 * @param {?{sky: string, short: string}} props.sky the card's common sky and its short share, or null
 */
export default function HeatSkyRow({ sky }) {
  return (
    <span
      data-testid="wf-heat-sky"
      className="wf-hc-sky"
      data-long={sky && SKY_LABEL[sky.sky].length >= LONG_SKY_WORD ? 'true' : undefined}
      aria-hidden="true"
    >
      {sky && (
        <>
          <SkySymbol sky={sky.sky} size={16} />
          <span data-testid="wf-heat-sky-word" className="wf-hc-sky-word">{SKY_LABEL[sky.sky]}</span>
          <span className="wf-hc-sky-sep">·</span>
          <span data-testid="wf-heat-sky-share" className="wf-hc-sky-share">{sky.short}</span>
        </>
      )}
    </span>
  );
}

HeatSkyRow.propTypes = {
  sky: PropTypes.shape({ sky: PropTypes.string, short: PropTypes.string }),
};
