import React from 'react';
import PropTypes from 'prop-types';
import { shortVerdictLabel } from '../../utils/windowFirstCards.js';
import { verdictWordTone } from '../../utils/heatCardView.js';

/**
 * The verdict row: the served verdict word, how many places are worth it behind it, and the reason note a window
 * nothing was scored in prints in the count's slot.
 *
 * <p>⚠️ ONE LINE, for every verdict, and no hook on the row for it to be otherwise: a wrapped row would push this
 * card's rows down against its neighbours'. A narrow card prints the short count ("23/38") beside "Worth it" alone, and
 * the UNRATED word its short form; the full words of both are in the card's spoken sentence, the grid being `aria-hidden`. The widths
 * are in `.wf-hc-count`'s comment (index.css).
 *
 * <p>The count is a SIBLING of the verdict word, never nested in it, so the word's text content stays exactly the
 * word.
 *
 * @param {object} props
 * @param {?string} props.verdict the served {@code DisplayVerdict}
 * @param {?string} props.verdictLabel the served verdict word
 * @param {?{full: string, brief: string, short: ?string}} props.strength how many places are worth it, or null
 * @param {?{visible: string, spoken: string}} props.blankedWords the reason note's words, or null
 * @param {?string} props.blankedReason the served reason enum behind the note
 */
export default function HeatVerdictRow({
  verdict, verdictLabel, strength, blankedWords, blankedReason,
}) {
  return (
    <span className="wf-hc-pv">
      <span
        data-testid="wf-heat-verdict"
        className="wf-hc-vd"
        data-verdict={verdict || 'AWAY'}
        data-tone={verdictWordTone(verdict || 'AWAY')}
      >
        {shortVerdictLabel(verdict, verdictLabel)}
      </span>
      {strength && (
        <span data-testid="wf-heat-count" className={`wf-hc-count${strength.short ? '' : ' wf-hc-count-wide'}`}>
          <span aria-hidden="true">·</span>
          <span className="wf-hc-count-full">{strength.full}</span>
          <span className="wf-hc-count-brief">{strength.brief}</span>
          {strength.short && <span className="wf-hc-count-short">{strength.short}</span>}
        </span>
      )}
      {blankedWords != null && (
        <span
          data-testid="wf-heat-blanked"
          className="wf-hc-count wf-hc-note"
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
  strength: PropTypes.shape({ full: PropTypes.string, brief: PropTypes.string, short: PropTypes.string }),
  blankedWords: PropTypes.shape({ visible: PropTypes.string, spoken: PropTypes.string }),
  blankedReason: PropTypes.string,
};
