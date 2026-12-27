import React from 'react';
import PropTypes from 'prop-types';

/**
 * The map view's ⌕ Find control, handed to {@code MapScreen} as its {@code find} node. On a phone it is an icon button in
 * the header's action group (PT2): the name is "Find", the glyph is decoration. Off the phone it is the text button
 * (the glyph and the word) in the tools row.
 *
 * @param {object} props
 * @param {boolean} props.isMobile the phone arm
 * @param {function} props.openFind opens Find (the shell's own handler, re-created every render)
 */
export default function MapScreenFind({ isMobile, openFind }) {
  return isMobile ? (
    // The phone's Find is an icon button in the header's action group (PT2): the name is "Find", the glyph is
    // decoration.
    <button
      type="button"
      data-testid="map-screen-find"
      className="inline-flex h-11 w-11 flex-none items-center justify-center rounded-ctl border border-edge bg-surface tabular-nums text-xl leading-none text-ink hover:bg-chip focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
      aria-label="Find"
      onClick={openFind}
      aria-keyshortcuts="Meta+K Control+K"
    >
      <span aria-hidden="true">⌕</span>
    </button>
  ) : (
    <button
      type="button"
      data-testid="map-screen-find"
      className="wf-map-screen-btn tabular-nums"
      onClick={openFind}
      aria-keyshortcuts="Meta+K Control+K"
    >
      <span aria-hidden="true">⌕ </span>
      Find
    </button>
  );
}

MapScreenFind.propTypes = {
  isMobile: PropTypes.bool.isRequired,
  openFind: PropTypes.func.isRequired,
};
