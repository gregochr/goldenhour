import React from 'react';
import PropTypes from 'prop-types';
import Caret from '../shared/Caret.jsx';

/**
 * The phone's origin on the map view, handed to {@code MapScreen} as its {@code originFact} node: a quiet text button
 * that opens Find (which lists the places to plan from). It is not the desktop's inert chip, so it carries the full
 * name for a screen reader. {@code ShellMapView} draws it only on a phone, and only with an origin base name or a home place; it
 * rides the window control's pull-down ({@code originSlot}), not the header (Fell F5e).
 *
 * @param {object} props
 * @param {?{baseName: ?string}} props.origin the away origin, or null at home
 * @param {?string} props.homePlace the reader's home place name
 * @param {function} props.openFind opens Find (the shell's own handler, re-created every render)
 */
export default function MapScreenOriginFact({ origin, homePlace, openFind }) {
  return (
    // The phone's origin: a quiet text button, drawn in the window control's pull-down, that opens Find (which lists
    // the places to plan from). It is not the desktop's inert chip, so it carries the full name for a screen reader.
    <button
      type="button"
      data-testid="map-screen-origin"
      className="relative inline-flex max-w-[170px] items-center gap-1 border-b border-dotted border-ink-3 text-ink after:absolute after:-inset-x-1 after:-inset-y-3 after:content-[''] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
      aria-label={origin?.baseName ? `Plan from: ${origin.baseName}. Change` : `Plan from: Home, ${homePlace}. Change`}
      onClick={openFind}
    >
      <span className="truncate">{origin?.baseName ? `from ${origin.baseName}` : 'from Home'}</span>
      <Caret className="flex-none" />
    </button>
  );
}

MapScreenOriginFact.propTypes = {
  origin: PropTypes.shape({ baseName: PropTypes.string }),
  homePlace: PropTypes.string,
  openFind: PropTypes.func.isRequired,
};
