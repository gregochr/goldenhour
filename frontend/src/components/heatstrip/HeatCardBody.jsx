import React from 'react';
import PropTypes from 'prop-types';
import { clearLineText } from '../../utils/skyCondition.js';
import HeatCardTop from './HeatCardTop.jsx';
import HeatVerdictRow from './HeatVerdictRow.jsx';
import HeatSkyRow from './HeatSkyRow.jsx';
import HeatBestRow from './HeatBestRow.jsx';
import HeatTopicChips from './HeatTopicChips.jsx';
import HeatPickLegend from './HeatPickLegend.jsx';

/**
 * The inside of a window card: the top row (sun word, pick words, warning marker), the canvas well, the value rows and,
 * on the week's best window alone, the "Best this week" notch.
 * Stateless; the strip's card cell owns the element around it, its handlers and the well's canvas ref.
 *
 * @param {object} props
 * @param {object} props.card the thumbnail descriptor
 * @param {object} props.view what {@code heatCardView} derived for the card
 * @param {boolean} props.anySky whether any card in the strip has a sky, so the sky row is reserved
 * @param {React.ReactNode} [props.well] the canvas well, or nothing for an away card or a failed geometry
 */
export default function HeatCardBody({
  card, view, anySky, well,
}) {
  const {
    facts, askRank, strength, blankedWords, bestStood, bestStarred, stoodUnrated, warningsHere, accessibleName, nameId,
  } = view;
  return (
    <>
      {/* ⚠️ EVERY visible string here is aria-hidden, and the accessible name comes from the
          one `sr-only` sentence, which a control card holds in its own `.wf-hc-hit` button (the
          control element's note, below, says why it is not in this body). That is deliberate and
          it is not an `aria-label` in disguise — the sentence is real text built from the same
          values in the same render, so the two cannot drift, and WCAG 2.5.3 holds because it contains the visible time,
          the visible verdict word, the visible best-reach words and the visible pick words
          verbatim.

          Why not name-from-contents over the visible spans? Not because a browser would glue
          them: this comment used to say it would announce "Tonight Sunset21:11Worth it", and it
          does not. Half of that reasoning holds — `.wf-hc` and `.wf-hc-pls` are flex and grid
          containers, whose whitespace-only text runs are not rendered (Flexbox §4, Grid §6), so
          the separators an earlier cut relied on were inert outside jsdom (which computes no
          layout, so every span reads as `display: inline` there). But every engine spaces flex
          and grid items itself: measured 2026-09-11 by Playwright's accessible-name algorithm
          over Chromium's, WebKit's and Firefox's layout, the visible spans — which carry no
          separators at all — read "SUNSET 21:11 Worth it Spread Best nothing in reach" once
          un-hidden. That reading is the real
          case for the sentence below — it has no day word, no pauses, a stray `Spread` chart
          label and a shouted `SUNSET`, where the sentence gets all four right. */}
      {/* The sentence's span. A CONTROL card holds it inside its `.wf-hc-hit` button (below) and nowhere
          else: a second copy here would be read twice and put two elements on one id. An AWAY card has
          no button, so it keeps the span here, as it always has. */}
      {card.away && <span id={nameId} className="sr-only">{accessibleName}</span>}
      <HeatCardTop
        sunrise={card.sunrise}
        pickKind={view.bestWeek ? null : card.pickKind}
        earlyPromise={!view.bestWeek && card.earlyPromise}
        warnings={warningsHere}
        askRank={askRank}
      />
      {well}
      <span data-testid="wf-heat-value-grid" className="wf-hc-pls" aria-hidden="true">
        {/* Blank while the base's light loads: a non-breaking space holds the line, so nothing shifts. */}
        <span data-testid="wf-heat-time" className="wf-hc-t">{card.time || '\u00a0'}</span>
        <HeatVerdictRow
          verdict={card.verdict}
          verdictLabel={card.verdictLabel}
          strength={strength}
          blankedWords={blankedWords}
          blankedReason={card.blankedReason}
        />
        {/* An away window has no pool, so no sky row. */}
        {!card.away && anySky && <HeatSkyRow sky={facts.sky} />}
        {/* An away window draws none of the derived rows: there is no card behind it, so there is no pool, and a
            place line beside "Not forecast" would be a claim about a night nobody forecast. */}
        {!card.away && (
          <>
            {facts.best && (
              <HeatBestRow
                best={facts.best}
                bestStood={bestStood}
                bestStarred={bestStarred}
                stoodUnrated={stoodUnrated}
              />
            )}
            {/* The one friendly line (sky-symbols-plan.md, SK2): a rated Poor card whose places are clear and dry.
                Directly under the Best row, ahead of the reserved topics row (whose empty height would otherwise open a gap above it). */}
            {facts.clearLine && (
              <span data-testid="wf-heat-clear-line" className="wf-hc-clear-line" aria-hidden="true">
                {clearLineText(card.sunrise)}
              </span>
            )}
            <HeatTopicChips topics={facts.topics} />
          </>
        )}
      </span>
      {view.bestWeek && card.pickKind && (
        <HeatPickLegend pickKind={card.pickKind} bestWeek ringed={view.ringed} />
      )}
    </>
  );
}

HeatCardBody.propTypes = {
  card: PropTypes.object.isRequired,
  view: PropTypes.object.isRequired,
  anySky: PropTypes.bool,
  well: PropTypes.node,
};
