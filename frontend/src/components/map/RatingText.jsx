import React from 'react';
import PropTypes from 'prop-types';
import { ratingFace } from '../../utils/ratingFace.js';

/**
 * A sunrise or sunset rating as its one printed word: "Standout" at 5, and then a screen reader hears "Worth it" as
 * well (R2). It takes its colour and size from whatever holds it.
 *
 * @param {object} props
 * @param {number} props.rating 1 to 5
 * @param {boolean} [props.printedFirst] say "Worth it" after the printed word, not ahead of it, where the visible
 *   words must lead a control's accessible name
 * @returns {import('react').ReactElement}
 */
export default function RatingText({ rating, printedFirst = false }) {
  const { word, standout, text } = ratingFace(rating, true);
  return (
    <>
      {standout && !printedFirst && (
        <>
          {/* The space is outside the hidden span, which a browser would trim it from. */}
          <span className="sr-only">{`${word},`}</span>
          {' '}
        </>
      )}
      {text}
      {standout && printedFirst && <span className="sr-only">{`, ${word}`}</span>}
    </>
  );
}

RatingText.propTypes = { rating: PropTypes.number.isRequired, printedFirst: PropTypes.bool };
