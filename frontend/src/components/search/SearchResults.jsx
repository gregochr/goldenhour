import React from 'react';
import PropTypes from 'prop-types';
import BookmarkMark from '../shared/BookmarkMark.jsx';
import MarkedRating from '../shared/MarkedRating.jsx';

/**
 * A label with the matched span in a {@code <mark>}, or the plain label when there is no range.
 *
 * <p>The range is an index pair into the ORIGINAL string, computed by {@code planSearch.matchRange}
 * against a fold that changes no character counts — so the slice below can be taken directly and
 * the mark can never land off by the width of an apostrophe. A row matched only by the wide fold
 * (an ampersand, a "saint", a query with the spaces left out) carries no range and renders plain,
 * which is the honest outcome: the row is still the answer, and a mark in the wrong place is worse
 * than none.
 */
function Highlight({ text, range }) {
  if (!range) return text;
  const [start, end] = range;
  return (
    <>
      {text.slice(0, start)}
      <mark data-testid="plan-search-mark" className="wf-search-mark">{text.slice(start, end)}</mark>
      {text.slice(end)}
    </>
  );
}

Highlight.propTypes = {
  text: PropTypes.string.isRequired,
  range: PropTypes.arrayOf(PropTypes.number),
};

/** The class of a sub-line clause, toned where the clause changes what the row means. */
function clauseClass(tone) {
  return tone ? `wf-search-cl on-${tone}` : 'wf-search-cl';
}

/**
 * One result: an option the field drives, never a tab stop.
 *
 * @param {object} props
 * @param {object} props.row the row from {@code buildSearchGroups}
 * @param {boolean} props.active whether the cursor is on it
 * @param {Function} props.onHover called when the pointer enters a row that can be chosen
 * @param {Function} props.onChoose called with the row on a press; refuses a disabled one itself
 */
function SearchRow({ row, active, onHover, onChoose }) {
  return (
    <button
      id={`plan-search-row-${row.key}`}
      type="button"
      role="option"
      // Out of the tab order, because the combobox above drives this list through
      // `aria-activedescendant` and focus never leaves the field. Natively tabbable
      // options let Tab walk 24 rows while the field still claimed a different one
      // was active — and past the last one, out through a non-trapping backdrop into
      // a page an `aria-modal` dialog has told assistive tech is inert.
      tabIndex={-1}
      aria-selected={active}
      aria-disabled={row.disabled ? 'true' : undefined}
      data-testid="plan-search-row"
      data-kind={row.kind}
      data-active={active ? 'true' : 'false'}
      // `aria-disabled` rather than `disabled`: the row still has to be readable and
      // its reason still has to be announced, and a `disabled` button is skipped by
      // some screen readers entirely. `choose` refuses it, so the click is inert.
      className={`wf-search-row${active ? ' on' : ''}${row.disabled ? ' off' : ''}`}
      onMouseEnter={() => { if (!row.disabled) onHover(); }}
      onClick={() => onChoose(row)}
    >
      {/* Decorative: the group heading above already names the kind, and a screen
          reader hearing "white diamond" learns nothing. */}
      <span aria-hidden="true" className="wf-search-glyph-col">
        {row.bookmarked ? <BookmarkMark /> : row.glyph}
      </span>
      <span className="wf-search-text">
        <span className="wf-search-label">
          <Highlight text={row.label} range={row.marks} />
          {row.bookmarked && <span className="sr-only">, bookmarked</span>}
        </span>
        {/* Clauses rather than one joined string, and the reason is truncation: the
            sub-line's LAST clause is the one that changes what the row means
            ("outside your 3h area"), and a single `nowrap` + ellipsis line is exactly
            where it dies. Wrapped, each clause survives; toned, the one that matters
            is findable. A `reason` (a row that cannot be chosen) replaces the whole
            line — it is about the row rather than about the place. */}
        <span data-testid="plan-search-sub" className="wf-search-sub">
          {row.reason || (row.subParts || []).map((part) => (
            <span key={part.text} className={clauseClass(part.tone)}>
              {part.text}
            </span>
          ))}
        </span>
      </span>
      {/* Both columns are omitted rather than blanked when there is nothing to put in
          them (Rule 6). The figure's caption names the window a location's rating came
          from, or whose rating a window's is, so the word is never bare. */}
      {row.figure && (
        <span className="wf-search-fig">
          <b className="wf-search-fig-v">
            {row.figure.rating == null ? row.figure.value : <MarkedRating rating={row.figure.rating} />}
          </b>
          {row.figure.reason && <span className="sr-only">{row.figure.reason}</span>}
          <span className="wf-search-fig-c">{row.figure.caption}</span>
        </span>
      )}
      {/* `aria-hidden`: it names what Enter does, which the footer already says once
          for the whole list — repeated on every row it would be 24 announcements of
          one keyboard rule. It is also hidden on a phone, where it does not fit. */}
      {row.action && (
        <span aria-hidden="true" className="wf-search-act">{row.action}</span>
      )}
    </button>
  );
}

SearchRow.propTypes = {
  row: PropTypes.shape({
    key: PropTypes.string,
    kind: PropTypes.string,
    label: PropTypes.string,
    marks: PropTypes.arrayOf(PropTypes.number),
    glyph: PropTypes.string,
    bookmarked: PropTypes.bool,
    disabled: PropTypes.bool,
    reason: PropTypes.string,
    subParts: PropTypes.arrayOf(PropTypes.shape({ text: PropTypes.string, tone: PropTypes.string })),
    figure: PropTypes.shape({
      rating: PropTypes.number, value: PropTypes.string, caption: PropTypes.string, reason: PropTypes.string,
    }),
    action: PropTypes.string,
  }).isRequired,
  active: PropTypes.bool.isRequired,
  onHover: PropTypes.func.isRequired,
  onChoose: PropTypes.func.isRequired,
};

/**
 * The listbox: a labelled group per kind, over one flat cursor.
 *
 * @param {object} props
 * @param {object[]} props.groups the result groups
 * @param {object[]} props.rows every row in order, which the cursor indexes
 * @param {number} props.selected the cursor
 * @param {Function} props.onHover called with a row's index when the pointer enters it
 * @param {Function} props.onChoose called with a row on a press
 */
export default function SearchResults({ groups, rows, selected, onHover, onChoose }) {
  return (
    <div id="plan-search-list" role="listbox" aria-label="Search results"
      className="wf-search-list" data-testid="plan-search-list">
      {groups.map((group) => (
        <div key={group.id} role="group" aria-label={group.title}>
          <p className="wf-search-head" data-testid="plan-search-group">
            {group.mark && <BookmarkMark className="wf-yp-mark" />}
            {group.title}
          </p>
          {group.rows.map((row) => {
            const index = rows.indexOf(row);
            return (
              <SearchRow
                key={row.key}
                row={row}
                active={index === selected}
                onHover={() => onHover(index)}
                onChoose={onChoose}
              />
            );
          })}
        </div>
      ))}
    </div>
  );
}

SearchResults.propTypes = {
  groups: PropTypes.arrayOf(PropTypes.shape({
    id: PropTypes.string,
    title: PropTypes.string,
    mark: PropTypes.oneOfType([PropTypes.bool, PropTypes.string]),
    rows: PropTypes.arrayOf(PropTypes.object),
  })).isRequired,
  rows: PropTypes.arrayOf(PropTypes.object).isRequired,
  selected: PropTypes.number.isRequired,
  onHover: PropTypes.func.isRequired,
  onChoose: PropTypes.func.isRequired,
};
