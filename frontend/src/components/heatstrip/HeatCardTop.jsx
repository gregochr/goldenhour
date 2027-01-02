import React from 'react';
import PropTypes from 'prop-types';
import { WarningCardMarker } from '../WarningChip.jsx';
import HeatPickLegend from './HeatPickLegend.jsx';

/**
 * The card's top row: the sun word, the pick's words, the warning marker and Ask's rank circle.
 *
 * <p>The WORD, not an arrow — the design's own call, and it is right: a down arrow for sunset reads
 * as a falling forecast. The glyph it replaces was P2's.
 *
 * @param {object} props
 * @param {boolean} props.sunrise whether the window is a sunrise (else a sunset)
 * @param {?('best'|'also')} [props.pickKind] a pick to name in the row (never the week's best, whose words are a notch)
 * @param {boolean} [props.earlyPromise] "Early promise", read only where there is no pick
 * @param {Array} props.warnings the Met Office warnings matched to this card
 * @param {?number} props.askRank Ask PhotoCast's rank for this card, or null
 */
export default function HeatCardTop({
  sunrise = false, pickKind = null, earlyPromise = false, warnings, askRank = null,
}) {
  return (
    <span className="wf-hc-top" aria-hidden="true">
      <span data-testid="wf-heat-sun" className={`wf-hc-sun ${sunrise ? 'am' : 'pm'}`}>
        {sunrise ? 'Sunrise' : 'Sunset'}
      </span>
      {(pickKind || earlyPromise) && <HeatPickLegend pickKind={pickKind} />}
      <WarningCardMarker warnings={warnings} />
      {/* The pick's rank, in the top row beside the word (F5): the gold border alone is the open
          card's own look, so this circle is what says "Ask's pick" rather than "the open one". IN the
          row's flow and not hung over the card's edge like the week's best notch: measured in a browser, a
          circle overhanging the top-left corner sat on the sun word's own top edge (1px) and, one
          px more, would have met the rail's label above the first column. */}
      {askRank !== null && (
        <span className="wf-hc-ask" data-testid="wf-heat-ask-rank">{askRank}</span>
      )}
    </span>
  );
}

HeatCardTop.propTypes = {
  sunrise: PropTypes.bool,
  pickKind: PropTypes.string,
  earlyPromise: PropTypes.bool,
  warnings: PropTypes.arrayOf(PropTypes.object).isRequired,
  askRank: PropTypes.number,
};
