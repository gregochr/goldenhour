import React from 'react';
import PropTypes from 'prop-types';
import YourPlacesRow from '../YourPlacesRow.jsx';
import { warmStackedChunks } from './shellChunks.js';
import { useFavourites } from '../../context/FavouritesContext.jsx';
import useYourPlacesReserve from '../../hooks/useYourPlacesReserve.js';

/**
 * Your places as the shell wires it (`shell-app-split-plan.md` F7): whether its chips are doors onto the map, and what
 * opening an area from one does (warm the sheet's chunk, remember the chip for focus, open the sheet).
 */
export default function ShellYourPlaces({
  hintDue, onDismissHint, onSettleHint, spots, windows, scoreIndex, reachById, allowedLocationIds, hasMapDoor,
  openYourPlace, openPlaceOnMap, areaOpenerRef, setAreaSheet, phase, settingsPending = false,
}) {
  const { status, placeIds, areaIds, areasUnresolved } = useFavourites();
  // What the section draws from is in: the answers, and for a reader with bookmarks their places and area names too.
  const hasBookmarks = status === 'ready' && (placeIds.size > 0 || areaIds.size > 0);
  const placesIn = !hasBookmarks || (spots.length > 0 && areasUnresolved === 0);
  const drawn = phase === 'drawn';
  // The height last drawn is held until then, so the section does not push This week down when it lands.
  const { held, ref } = useYourPlacesReserve(drawn && !settingsPending && status !== 'loading' && placesIn, drawn);
  return (
    <div
      ref={ref}
      className="wf-yp-slot"
      data-testid="your-places-slot"
      data-held={held > 0 ? '' : undefined}
      style={held > 0 ? { minHeight: held } : undefined}
    >
    <YourPlacesRow
      hintDue={hintDue}
      onDismissHint={onDismissHint}
      onSettleHint={onSettleHint}
      spots={spots}
      windows={windows}
      scoreIndex={scoreIndex}
      reachById={reachById}
      allowedLocationIds={allowedLocationIds}
      onOpenWindow={hasMapDoor ? openYourPlace : null}
      onOpenPlace={hasMapDoor ? openPlaceOnMap : null}
      onOpenArea={(area, opener) => {
        warmStackedChunks();
        areaOpenerRef.current = opener;
        setAreaSheet(area);
      }}
    />
    </div>
  );
}

ShellYourPlaces.propTypes = {
  hintDue: PropTypes.bool,
  onDismissHint: PropTypes.func,
  onSettleHint: PropTypes.func,
  spots: PropTypes.arrayOf(PropTypes.object),
  windows: PropTypes.arrayOf(PropTypes.object),
  scoreIndex: PropTypes.shape({ byId: PropTypes.instanceOf(Map), byName: PropTypes.instanceOf(Map) }),
  reachById: PropTypes.instanceOf(Map),
  allowedLocationIds: PropTypes.arrayOf(PropTypes.number),
  hasMapDoor: PropTypes.bool.isRequired,
  openYourPlace: PropTypes.func.isRequired,
  openPlaceOnMap: PropTypes.func.isRequired,
  areaOpenerRef: PropTypes.shape({ current: PropTypes.any }).isRequired,
  setAreaSheet: PropTypes.func.isRequired,
  /** `useThisWeekDrawn`: at 'drawn' the places the section draws from are in. */
  phase: PropTypes.string,
  settingsPending: PropTypes.bool,
};
