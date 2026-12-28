import React from 'react';
import PropTypes from 'prop-types';
import { ratingFace } from '../../utils/ratingFace.js';

/**
 * A sunrise or sunset rating as its one printed word: "Standout" at 5, and then a screen reader still hears
 * "Worth it" ahead of it (R2). It takes its colour and size from whatever holds it.
 *
 * @param {object} props
 * @param {number} props.rating 1 to 5
 * @returns {import('react').ReactElement}
 */
export default function RatingText({ rating }) {
  const { word, standout, text } = ratingFace(rating, true);
  return (
    <>
      {standout && (
        <>
          {/* The space is outside the hidden span, which a browser would trim it from. */}
          <span className="sr-only">{`${word},`}</span>
          {' '}
        </>
      )}
      {text}
    </>
  );
}

RatingText.propTypes = { rating: PropTypes.number.isRequired };
