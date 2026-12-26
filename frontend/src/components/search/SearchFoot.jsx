import React from 'react';
import PropTypes from 'prop-types';

/**
 * What sits under the list: the empty message, the announced count and the keyboard hint.
 *
 * @param {object} props
 * @param {string} props.query what the field holds, trimmed here
 * @param {number} props.count how many rows are listed
 */
export default function SearchFoot({ query, count }) {
  return (
    <>
      {/* OUTSIDE the listbox: a paragraph is not a permitted child of `role="listbox"`, whose
          owned elements must be options or groups. */}
      {count === 0 && (
        <p className="wf-search-empty" data-testid="plan-search-empty">
          {`Nothing matches “${query.trim()}”.`}
        </p>
      )}

      {/* ALWAYS mounted, so the count changes inside a live region rather than the region itself
          appearing — the idiom `WindowSpotSheet` already records ("role=\"status\" on the ALWAYS
          mounted count, not on the conditional empty paragraph"). Without it a screen-reader
          reader filtering 24 rows down to none hears nothing at all: the visible message is a
          bare paragraph, and `aria-expanded` flipping to false says the popup collapsed rather
          than that it holds an explanation. */}
      <p role="status" className="sr-only" data-testid="plan-search-status">
        {count === 0
          ? `No results for ${query.trim()}`
          : `${count} result${count === 1 ? '' : 's'}`}
      </p>

      <p className="wf-search-foot" data-testid="plan-search-foot">
        {/* The glyphs are decorative and the words beside them carry the meaning — but `esc` is a
            WORD, not a glyph, so hiding it would remove information with no visual-only
            equivalent. The spoken form spells all three out; the drawn form keeps the glyphs. */}
        <span aria-hidden="true">
          ↑↓ move · ↵ open · esc close
        </span>
        <span className="sr-only">
          Up and down arrows move, Enter opens, Escape closes
        </span>
      </p>
    </>
  );
}

SearchFoot.propTypes = {
  query: PropTypes.string.isRequired,
  count: PropTypes.number.isRequired,
};
