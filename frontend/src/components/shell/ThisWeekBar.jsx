import React from 'react';
import PropTypes from 'prop-types';
import GuideLink from '../guide/GuideLink.jsx';
import BookmarkMark from '../shared/BookmarkMark.jsx';
import MarkedRating from '../shared/MarkedRating.jsx';
import { THIS_WEEK_HEADING, THIS_WEEK_HEADING_ID } from '../../utils/screenSections.js';

/**
 * This week's sticky section bar (one-screen-plan.md O2, screen-spec.md D3): the heading (the section's focus
 * target; its accessible name is "This week" alone), the help `?`, the week's best and the Further ahead jump. It is
 * the element `useLensReserve` measures through `.wf-sec-bar-week`, so it renders its own root with no wrapper.
 *
 * @param {object} props
 * @param {boolean} props.isMobile the phone arm, which compacts the help `?`
 * @param {?string} props.age the forecast's age in words, the help panel's note
 * @param {?object} props.weekBest the served Best bet (name, place, rating), or null for none
 * @param {function} props.openWeekBest opens the map on the week's best
 * @param {string} props.furtherAheadJumpLabel the jump's accessible name, which carries the badge's meaning
 * @param {function} props.openFurtherAhead jumps to the Further ahead section
 * @param {number} props.watchingCount the saved places the feed lists, 0 for none
 * @param {?{band: string, count: number}} props.comingUpBadge the NEW badge, or null for none
 */
export default function ThisWeekBar({
  isMobile, age, weekBest, openWeekBest, furtherAheadJumpLabel, openFurtherAhead, watchingCount, comingUpBadge,
}) {
  return (
    <div className="wf-sec-bar wf-sec-bar-week" data-testid="this-week-bar">
      <h2
        id={THIS_WEEK_HEADING_ID}
        tabIndex={-1}
        className="wf-sec-h"
        data-testid="this-week-heading"
      >
        {THIS_WEEK_HEADING}
      </h2>
      {/* The help `?` for the fixed/could-still-move words, moved here from the strip's retired heading. */}
      {/* The key under the cards (colours, hazier later days, the hatches) and the forecast's age live behind this `?`
          (strip-back-plan.md SB1): reference material, not furniture. The age rides in as the panel's note. */}
      <GuideLink
        section="fixed"
        size={isMobile ? 'compact' : 'default'}
        label="What the colours and outlines mean"
        note={age ? `Last forecast run ${age}` : undefined}
      />
      {/* The week's best (screen-spec.md D3): the served Best bet, a sibling button (never inside the heading, so the
          heading's name stays "This week"). Absent for a Lite reader, an away-scoped origin and a forecast with no
          Best bet. The glyphs are decoration; the name says it in words. */}
      {weekBest && (
        <button
          type="button"
          className="wf-sec-best"
          data-testid="this-week-best"
          onClick={openWeekBest}
        >
          {/* No aria-label: the accessible name STARTS with the visible words (WCAG 2.5.3), then a
              screen-reader-only tail naming what the button is and does. */}
          {/* Two flex items: the name and place truncate, the rating never does. The comma stays with the name. A flex
              row draws no space between items, so the visible space leads the rating; the bare one between them is
              for a text-only reading of the DOM. */}
          <span className="wf-sec-best-t">
            <span className="wf-sec-best-n">
              {`${weekBest.name}, ${weekBest.place}${weekBest.rating != null ? ',' : ''}`}
            </span>
            {weekBest.rating != null && ' '}
            {weekBest.rating != null && (
              <span className="wf-sec-best-r">
                {' '}
                <MarkedRating rating={weekBest.rating} />
              </span>
            )}
          </span>
          <span aria-hidden="true">{' ›'}</span>
          <span className="sr-only">, the week&apos;s best, opens the map</span>
        </button>
      )}
      <button
        type="button"
        className="wf-sec-jump"
        data-testid="further-ahead-jump"
        aria-label={furtherAheadJumpLabel}
        onClick={openFurtherAhead}
      >
        Further ahead
        <span aria-hidden="true">{' ↓'}</span>
        {watchingCount > 0 && (
          <span aria-hidden="true" data-testid="further-ahead-jump-watching" className="wf-jump-watching">
            <BookmarkMark className="wf-yp-mark" />
            {watchingCount}
          </span>
        )}
        {comingUpBadge && (
          <span
            aria-hidden="true"
            data-testid="further-ahead-jump-badge"
            className={comingUpBadge.band === 'interrupt' ? 'wf-jump-badge wf-jump-badge-rare' : 'wf-jump-badge'}
          >
            {comingUpBadge.band === 'interrupt' ? '◆' : comingUpBadge.count}
          </span>
        )}
      </button>
    </div>
  );
}

ThisWeekBar.propTypes = {
  isMobile: PropTypes.bool.isRequired,
  age: PropTypes.string,
  weekBest: PropTypes.shape({
    name: PropTypes.string.isRequired,
    place: PropTypes.string.isRequired,
    rating: PropTypes.number,
  }),
  openWeekBest: PropTypes.func.isRequired,
  furtherAheadJumpLabel: PropTypes.string,
  openFurtherAhead: PropTypes.func.isRequired,
  watchingCount: PropTypes.number.isRequired,
  comingUpBadge: PropTypes.shape({
    band: PropTypes.string.isRequired,
    count: PropTypes.number,
  }),
};
