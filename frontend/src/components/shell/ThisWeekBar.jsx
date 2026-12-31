import React from 'react';
import PropTypes from 'prop-types';
import GuideLink from '../guide/GuideLink.jsx';
import BookmarkMark from '../shared/BookmarkMark.jsx';
import { areaLabel } from '../../utils/heatAreaLabel.js';
import { THIS_WEEK_HEADING, THIS_WEEK_HEADING_ID } from '../../utils/screenSections.js';

/** The place with its stars ("4★", said "4 stars"), or the area with its verdict word. Neither mark is ever cut. */
function Subject({ name, rating, word }) {
  return (
    <>
      <span className="wf-sec-best-n">{name}</span>
      {rating != null && ' '}
      {rating != null && (
        <span className="wf-sec-best-r">
          <span aria-hidden="true">{` ${rating}★`}</span>
          <span className="sr-only">{rating === 1 ? '1 star' : `${rating} stars`}</span>
        </span>
      )}
      {word && <span className="wf-sec-best-r">{`, ${word}`}</span>}
    </>
  );
}

Subject.propTypes = {
  name: PropTypes.string.isRequired,
  rating: PropTypes.number,
  word: PropTypes.string,
};

/** Desktop and tablet: "Best: tomorrow sunset · Hasty Bank 4★". The window gives way first, then the place. */
function WideLine({ weekBest }) {
  const { name, place, rating, region, word } = weekBest;
  return (
    <span className="wf-sec-best-t">
      <span className="wf-sec-best-w">{`Best: ${name}`}</span>
      {/* The bare spaces are for a text-only reading of the DOM; a flex row draws none. */}
      {' '}
      <span className="wf-sec-best-r">{' · '}</span>
      {' '}
      <Subject name={place ?? region} rating={rating} word={word} />
    </span>
  );
}

/**
 * The phone: "Hasty Bank 4★ · tomorrow sunset", the subject first and an area by its short name. The window is the
 * only part that shrinks: the event word down to a readable "sun…", else it goes; so does the day, separator and all.
 * Each goes by wrapping onto a second line the box clips, and only then may the place shrink.
 */
function PhoneLine({ weekBest }) {
  const { name, place, rating, region, word } = weekBest;
  const cut = name.lastIndexOf(' ');
  return (
    <span className="wf-sec-best-t wf-sec-best-ph">
      <span className="wf-sec-best-s">
        <Subject name={place ?? areaLabel(region, true)} rating={rating} word={word} />
      </span>
      {' '}
      <span className="wf-sec-best-r wf-sec-best-day">{` · ${name.slice(0, cut)}`}</span>
      {' '}
      <span className="wf-sec-best-n wf-sec-best-ev">{name.slice(cut)}</span>
    </span>
  );
}

const weekBestShape = PropTypes.shape({
  name: PropTypes.string.isRequired,
  place: PropTypes.string,
  rating: PropTypes.number,
  region: PropTypes.string,
  word: PropTypes.string,
});

WideLine.propTypes = { weekBest: weekBestShape.isRequired };
PhoneLine.propTypes = { weekBest: weekBestShape.isRequired };

/**
 * The week's best as one button. The accessible name STARTS with the visible words (WCAG 2.5.3), so there is no
 * aria-label: "4★" is hidden and said as "4 stars", and a screen-reader tail says what the press does (and, on a phone,
 * what the line is, its visible "Best: " being gone).
 */
function WeekBestButton({ weekBest, isMobile, onClick }) {
  const Line = isMobile ? PhoneLine : WideLine;
  return (
    <button type="button" className="wf-sec-best" data-testid="this-week-best" onClick={onClick}>
      <Line weekBest={weekBest} />
      <span aria-hidden="true" className="wf-sec-best-r">{' ›'}</span>
      <span className="sr-only">{isMobile ? ', the week’s best, opens the map' : ', opens the map'}</span>
    </button>
  );
}

WeekBestButton.propTypes = {
  weekBest: weekBestShape.isRequired,
  isMobile: PropTypes.bool.isRequired,
  onClick: PropTypes.func.isRequired,
};

/**
 * This week's sticky section bar (one-screen-plan.md O2, screen-spec.md D3): the heading (the section's focus
 * target; its accessible name is "This week" alone), the help `?`, the week's best and the Further ahead jump. It is
 * the element `useLensReserve` measures through `.wf-sec-bar-week`, so it renders its own root with no wrapper.
 *
 * @param {object} props
 * @param {boolean} props.isMobile the phone arm, which compacts the help `?`
 * @param {?string} props.age the forecast's age in words, the help panel's note
 * @param {?object} props.weekBest the week's best ({@code weekBestOf}), or null for none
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
      {/* The week's best (screen-spec.md D3): the served Best bet's window and its card's own place, a sibling button
          (never inside the heading, so the heading's name stays "This week"). Absent for a Lite reader, an away-scoped
          origin and a forecast with no Best bet. */}
      {weekBest && <WeekBestButton weekBest={weekBest} isMobile={isMobile} onClick={openWeekBest} />}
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
  weekBest: PropTypes.object,
  openWeekBest: PropTypes.func.isRequired,
  furtherAheadJumpLabel: PropTypes.string,
  openFurtherAhead: PropTypes.func.isRequired,
  watchingCount: PropTypes.number.isRequired,
  comingUpBadge: PropTypes.shape({
    band: PropTypes.string.isRequired,
    count: PropTypes.number,
  }),
};
