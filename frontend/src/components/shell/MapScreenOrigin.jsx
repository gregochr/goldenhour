import React from 'react';
import PropTypes from 'prop-types';

/**
 * The map view's origin chip and its away-from-home button, handed to {@code MapScreen} as its {@code origin} node.
 * {@code ShellMapView} draws it only when there is an origin base name or a home place. Off the phone it is the inert chip naming
 * where every drive time is measured from; on the phone only the ⌂ button remains (the phone's origin is
 * {@link MapScreenOriginFact}), and it rides the window control's pull-down ({@code originSlot}), not the header.
 *
 * @param {object} props
 * @param {boolean} props.isMobile the phone arm
 * @param {?{baseName: ?string}} props.origin the away origin, or null at home
 * @param {?string} props.homePlace the reader's home place name
 * @param {function} [props.setOrigin] clears the origin back to home
 * @param {{current: ?HTMLElement}} props.mapTitleRef the view's title, which takes focus before the origin clears
 */
export default function MapScreenOrigin({
  isMobile, origin, homePlace, setOrigin, mapTitleRef,
}) {
  return (
    <>
      {!isMobile && (
        <span data-testid="map-screen-origin" className="wf-map-screen-btn wf-map-screen-origin tabular-nums">
          {origin?.baseName ? `From ${origin.baseName}` : `Home · ${homePlace}`}
          {/* True on the map, where every drive time and leave-by is measured from this place. */}
          <span className="hidden md:inline">{' · drive times from here'}</span>
        </span>
      )}
      {/* The masthead's ⌂ is inert behind the view, so an away origin is undone from here. Its press removes
          it, so focus goes to the title first (never <body>). On a phone it is a 44px icon button, handed on with the
          origin button for the window control's pull-down (Fell F5e). */}
      {origin?.baseName && (
        <button
          type="button"
          data-testid="map-screen-origin-home"
          className={isMobile ? 'inline-flex h-11 w-11 flex-none items-center justify-center rounded-ctl border border-edge bg-surface tabular-nums text-xl leading-none text-ink hover:bg-chip focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus' : 'wf-map-screen-btn tabular-nums'}
          aria-label="Plan from home again"
          onClick={() => {
            mapTitleRef.current?.focus({ preventScroll: true });
            setOrigin?.(null);
          }}
        >
          <span aria-hidden="true">⌂</span>
        </button>
      )}
    </>
  );
}

MapScreenOrigin.propTypes = {
  isMobile: PropTypes.bool.isRequired,
  origin: PropTypes.shape({ baseName: PropTypes.string }),
  homePlace: PropTypes.string,
  setOrigin: PropTypes.func,
  mapTitleRef: PropTypes.shape({ current: PropTypes.any }).isRequired,
};
