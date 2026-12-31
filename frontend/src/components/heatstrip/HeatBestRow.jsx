import React from 'react';
import PropTypes from 'prop-types';
import TideWave from '../map/TideWave.jsx';
import SkySymbol from '../shared/SkySymbol.jsx';
import BookmarkMark from '../shared/BookmarkMark.jsx';
import VerdictMark from '../shared/VerdictMark.jsx';
import { standoutLead } from '../../utils/verdictWords.js';

/**
 * The row's words: a place with its stars is led by "Best:", a Standout by "Standout:" behind its mark. A muted or
 * ruled-out row carries no stars and prints as it is. The stars are held to the name by a non-breaking space.
 */
function PlaceName({ best }) {
  const name = best.stars == null ? best.value : `${best.value}\u00a0${best.stars}\u2605`;
  if (!best.standout) return best.stars == null ? name : `Best: ${name}`;
  return (
    <>
      <VerdictMark rating={best.rating} />
      {' '}
      {standoutLead(name)}
    </>
  );
}

PlaceName.propTypes = {
  best: PropTypes.shape({
    standout: PropTypes.bool, rating: PropTypes.number, stars: PropTypes.number, value: PropTypes.node,
  }).isRequired,
};

/**
 * The place line (strip-back-plan.md SB1): "Best: <place> 4★" for the best place this reader could drive to, or the
 * nearest region when nothing is in reach. The star chip, the Spread row and the `N rated` counts
 * left the card; the map the card opens carries them. A muted state ("nothing in reach") keeps its
 * label word, so the words on screen are in the accessible name.
 *
 * <p>The preference-axis glyph (tide-plan-card-plan.md §3 C2 task 1) — the pick is chosen on score,
 * so a miss draws nothing here: no glyph, no recolour of the name. `.wf-hc-pls` is `aria-hidden`, so
 * the claim reaches a screen reader only through `best.spoken`'s own clause, never an `sr-only` span
 * in this subtree (§1 #2).
 *
 * @param {object} props
 * @param {object} props.best the card's best-reach descriptor
 * @param {boolean} props.bestStood whether the row says "stood down" instead of a place
 * @param {boolean} props.bestStarred whether the reader has bookmarked the place
 * @param {boolean} props.stoodUnrated whether some of the stood-down ground is also unrated
 */
export default function HeatBestRow({
  best, bestStood, bestStarred, stoodUnrated,
}) {
  return (
    <span className="wf-hc-pv2">
      {best.label && <span className="wf-hc-k">{best.label}</span>}
      <span
        data-testid="wf-heat-best"
        className={`wf-hc-best${best.muted ? ' none' : ''}${best.beyond ? ' beyond' : ''}`}
        title={best.title ?? undefined}
      >
        {best.tideGood && (
          <TideWave
            className="wf-hc-best-tw"
            testId="wf-heat-best-tide"
            state={best.tideState}
          />
        )}
        {best.sky && !bestStood && !best.muted && !best.beyond && (
          <SkySymbol sky={best.sky} size={14} className="wf-hc-best-sky" />
        )}
        {bestStarred && !bestStood && <span aria-hidden="true" className="wf-fav-mark" data-testid="wf-heat-best-fav"><BookmarkMark /></span>}
        {bestStood
          ? (stoodUnrated ? 'some ruled out, none rated yet' : 'ruled out by the weather')
          : <PlaceName best={best} />}
      </span>
    </span>
  );
}

HeatBestRow.propTypes = {
  best: PropTypes.shape({
    label: PropTypes.string,
    muted: PropTypes.bool,
    beyond: PropTypes.bool,
    title: PropTypes.string,
    tideGood: PropTypes.bool,
    tideState: PropTypes.string,
    sky: PropTypes.string,
    value: PropTypes.node,
    standout: PropTypes.bool,
    rating: PropTypes.number,
    stars: PropTypes.number,
  }).isRequired,
  bestStood: PropTypes.bool,
  bestStarred: PropTypes.bool,
  stoodUnrated: PropTypes.bool,
};
