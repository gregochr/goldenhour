import React from 'react';
import PropTypes from 'prop-types';
import { shortVerdictLabel } from '../../utils/windowFirstCards.js';
import { verdictWordTone } from '../../utils/heatCardView.js';

/**
 * The verdict row: the served verdict word, the region mean behind it, and the reason note a window
 * nothing was scored in prints in the mean's slot.
 *
 * <p>⚠️ ONE LINE, for every verdict, and no hook on the row for it to be otherwise. The value
 * column is 83–89px at 320, 640 and a docked 1024 (measured), "Too few rated 3.6★" is 113.8px, so
 * the UNRATED word prints its SHORT form here ("Too few 3.6★" = 74.2px) and the row never wraps — a
 * wrapped row would push this card's Spread and Best rows down against its neighbours'. The grid is
 * `aria-hidden`; the full word is in the card's spoken sentence (unrated-verdict-plan.md U2,
 * review F2).
 *
 * <p>H1: the served region mean is a SIBLING of the verdict word (not nested in it, so the word's
 * text content stays exactly the word). One decimal always, so "3.5★" cannot be mistaken for the
 * integer best-spot "4★" chip. Absent when null — no dash. The same figure is voiced in the card's
 * sentence.
 *
 * @param {object} props
 * @param {?string} props.verdict the served {@code DisplayVerdict}
 * @param {?string} props.verdictLabel the served verdict word
 * @param {?number} props.bestRating the served whole-star best rating, which lifts a WORTH_IT word to the brightest tone
 * @param {?string} props.regionMean the formatted region mean, or null
 * @param {?{visible: string, spoken: string}} props.blankedWords the reason note's words, or null
 * @param {?string} props.blankedReason the served reason enum behind the note
 */
export default function HeatVerdictRow({
  verdict, verdictLabel, bestRating, regionMean, blankedWords, blankedReason,
}) {
  return (
    <span className="wf-hc-pv">
      <span
        data-testid="wf-heat-verdict"
        className="wf-hc-vd"
        data-verdict={verdict || 'AWAY'}
        data-tone={verdictWordTone(verdict || 'AWAY', bestRating)}
      >
        {shortVerdictLabel(verdict, verdictLabel)}
      </span>
      {regionMean && (
        <span data-testid="wf-heat-mean" className="wf-hc-mean">{regionMean}★</span>
      )}
      {blankedWords != null && (
        <span
          data-testid="wf-heat-blanked"
          className="wf-hc-mean wf-hc-note"
          data-reason={blankedReason}
          title={blankedWords.spoken}
        >
          {blankedWords.visible}
        </span>
      )}
    </span>
  );
}

HeatVerdictRow.propTypes = {
  verdict: PropTypes.string,
  verdictLabel: PropTypes.string,
  bestRating: PropTypes.number,
  regionMean: PropTypes.string,
  blankedWords: PropTypes.shape({ visible: PropTypes.string, spoken: PropTypes.string }),
  blankedReason: PropTypes.string,
};
