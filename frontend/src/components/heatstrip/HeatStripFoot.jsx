import React from 'react';
import PropTypes from 'prop-types';
import ProUpsellDoor, {
  BEST_BETS_UPSELL_BODY, BEST_BETS_UPSELL_HEADING, BEST_BETS_UPSELL_LABEL,
} from '../shared/ProUpsell.jsx';
import { picksNoteText } from '../../utils/pickGeography.js';
import { GuideWhy } from '../guide/GuideLink.jsx';
import { SubRegionActionButton } from '../subregions/SubRegionActions.jsx';

/**
 * The strip's footer: the one best-bets Pro door for a reader without best bets, and for a body shaped by the reader's
 * sub-region picks the two grounds and the note under which the colour is drawn.
 *
 * @param {object} props
 * @param {boolean} [props.picksLocked] true for a reader without best bets (LITE): the footer carries one Pro upsell
 *        door. The picks themselves are already absent from the cards (the context nulls them), so nothing here hides
 *        a chip
 * @param {?{allowed: number, total: number}} [props.picks] the sub-region picks a body was shaped by, or null for an
 *        unshaped body. Never the role: a shaped body is one the server shaped, and a reader with {@code allowed} 0
 *        holds no pick yet, so every place is outside
 */
export default function HeatStripFoot({ picksLocked, picks }) {
  const shaped = picks != null;
  const zeroPicks = shaped && picks.allowed === 0;
  return (
    <div data-testid="wf-heat-foot" className="wf-hstrip-foot">
      {picksLocked && (
        <ProUpsellDoor
          className="wf-pro-upsell-door--foot"
          label={BEST_BETS_UPSELL_LABEL}
          heading={BEST_BETS_UPSELL_HEADING}
          body={BEST_BETS_UPSELL_BODY}
          testIdPrefix="wf-heat-bestbets-upsell"
          guide={{ section: 'bestBet' }}
        />
      )}
      {/* The key (the colour ramp, "later days look hazier", the three grounds) is reference material, not furniture:
          it lives in the This week `?` (guide section "fixed"), strip-back-plan.md SB1. */}
      {/* Outside your sub-regions (S5b-1, handoff task 6): the two grounds of a body shaped by the reader's picks,
          and the note under which the colour is drawn. "Outside your sub-regions" carries a plain Pro pill — a
          label, not a door (the one door on this surface is the best-bets one above). The dashed swatch names the
          outline, which a reader with no pick does not have; they get the way in instead, once, as a button. On a
          phone the whole group takes its own wrapped line. */}
      {shaped && (
        <span data-testid="wf-heat-picks" className="wf-hstrip-picks">
          <span className="wf-hstrip-key" data-testid="wf-heat-key-outside">
            <span className="wf-hstrip-sw wf-hstrip-sw-outside" aria-hidden="true" />
            outside your sub-regions
            <span className="wf-lens-pro">Pro</span>
            <GuideWhy section="subRegions" testId="guide-why-outside" />
          </span>
          {!zeroPicks && (
            <span className="wf-hstrip-key" data-testid="wf-heat-key-picks">
              <span className="wf-hstrip-sw wf-hstrip-sw-picks" aria-hidden="true" />
              your sub-regions
            </span>
          )}
          <span data-testid="wf-heat-picks-note" className="wf-hstrip-picks-note">
            {picksNoteText(picks)}
          </span>
          {zeroPicks && (
            <SubRegionActionButton className="wf-btn wf-btn--secondary" testId="wf-heat-picks-action" />
          )}
        </span>
      )}
    </div>
  );
}

HeatStripFoot.propTypes = {
  picksLocked: PropTypes.bool,
  picks: PropTypes.shape({
    allowed: PropTypes.number.isRequired,
    total: PropTypes.number.isRequired,
  }),
};
