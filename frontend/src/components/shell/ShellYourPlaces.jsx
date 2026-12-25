import React from 'react';
import PropTypes from 'prop-types';
import YourPlacesRow from '../YourPlacesRow.jsx';
import { warmStackedChunks } from './shellChunks.js';

/**
 * Your places as the shell wires it (`shell-app-split-plan.md` F7): whether its chips are doors onto the map, and what
 * opening an area from one does (warm the sheet's chunk, remember the chip for focus, open the sheet).
 */
export default function ShellYourPlaces({
  hintDue, onDismissHint, onSettleHint, spots, windows, scoreIndex, reachById, allowedLocationIds, hasMapDoor,
  openYourPlace, openPlaceOnMap, areaOpenerRef, setAreaSheet,
}) {
  return (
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
};
