import React from 'react';
import PropTypes from 'prop-types';
import { findKeyHint } from '../utils/findKey.js';

/**
 * The phone brand row's ⌕ Find button (screen-spec.md section 4: brand, today's light, ⌕ Find, ☰). NO `aria-label`: the
 * accessible name is the visible word (WCAG 2.5.3) and the glyph is decoration. {@code searchOpen} takes it out of the
 * Tab order while the anchored search panel covers it (WCAG 2.4.11). ⌘K / Ctrl K is live at every width whether or not
 * this button is drawn.
 *
 * @param {object} props
 * @param {Function} props.onOpen opens Find
 * @param {boolean} [props.searchOpen] whether the search panel is open over this control
 */
export function MastheadFind({ onOpen, searchOpen = false }) {
  return (
    <button
      type="button"
      onClick={onOpen}
      data-testid="window-first-search"
      className="wf-mast-find"
      tabIndex={searchOpen ? -1 : undefined}
      aria-keyshortcuts="Meta+K Control+K"
    >
      <span aria-hidden="true" className="wf-mast-glyph">⌕</span>
      <span>Find</span>
    </button>
  );
}

MastheadFind.propTypes = {
  onOpen: PropTypes.func.isRequired,
  searchOpen: PropTypes.bool,
};

/**
 * Desktop and tablet Find: a field in the masthead row beside the Ask field (Fell F5c; the drawing's `.dfind`). It is
 * still a button that opens the search panel, drawn as a field, as Ask's is. NO `aria-label`: the name is the visible
 * words (WCAG 2.5.3), and only the ⌕ is decoration. The key cap is drawn from `lg` up, where a keyboard is likely, and
 * goes again when the masthead's tools cluster is 259px wide or less (`wf-masttools`, `index.css`: a docked column), so
 * the words keep the room; the shortcut itself is live at every width.
 *
 * @param {object} props
 * @param {Function} props.onOpen opens Find
 * @param {boolean} [props.searchOpen] whether the search panel is open over this control
 */
export function MastheadFindField({ onOpen, searchOpen = false }) {
  return (
    <button
      type="button"
      onClick={onOpen}
      data-testid="window-first-search"
      className="wf-findfield"
      tabIndex={searchOpen ? -1 : undefined}
      aria-keyshortcuts="Meta+K Control+K"
    >
      <span aria-hidden="true" className="wf-mast-glyph">⌕</span>
      <span className="wf-findfield-q">Find a place, region or day</span>
      <kbd
        data-testid="window-first-search-key"
        className="hidden lg:inline tabular-nums text-kicker tracking-normal normal-case border border-edge rounded-badge px-1"
      >
        {findKeyHint()}
      </kbd>
    </button>
  );
}

MastheadFindField.propTypes = {
  onOpen: PropTypes.func.isRequired,
  searchOpen: PropTypes.bool,
};
