import { useRef } from 'react';
import { useMapMeasurements } from '../useMapMeasurements.js';
import usePlaceBesideAsk from '../usePlaceBesideAsk.js';
import { useMapMenuState } from '../mapShape/useMapMenuState.jsx';
import { useMapAskRefs } from '../mapShape/useMapAskRefs.jsx';
import { useMapDialogs } from '../mapShape/useMapDialogs.jsx';
import { useTideBounds } from '../mapShape/useTideBounds.jsx';
import { useMapClockState } from '../mapShape/useMapClockState.jsx';
import { useMapJumps } from '../mapShape/useMapJumps.jsx';
import { useMapNight } from '../mapShape/useMapNight.jsx';
import { useMapAutoEvent } from '../mapShape/useMapAutoEvent.jsx';
import { useMapDates } from '../mapShape/useMapDates.jsx';
import { usePlanDoor } from '../mapShape/usePlanDoor.jsx';
import { useSheetReleases } from '../mapShape/useSheetReleases.jsx';
import { useMapRowWriters } from '../mapShape/useMapRowWriters.jsx';

/** Prototype: lifted from MapView by the shape codemod. */
export function useMapFrame({ baseOut, props }) {
  const { date, locations } = props;
  const {
    doorStateOut, isMobile, placeSlot, reachOut, role, scopeOut, selectedLocationName, setSelectedLocationName,
    windowStateOut,
  } = baseOut;
  /**
   * This pane's own root, read by {@link handleMapPaneKeyDown} alone — see that function's ⚠️ for
   * why "is the open modal one of MINE" has to be answered by containment rather than by a flag.
   */
  const mapPaneRef = useRef(null);
  const hasPane = Boolean(date) && locations.length > 0;
  const mapMeasurementsOut = useMapMeasurements({ mapPaneRef, hasPane });
  const { placeSheetHeight, paneWidth } = mapMeasurementsOut;
  const placeBeside = usePlaceBesideAsk(placeSlot?.band ?? null, paneWidth);

  const menusOut = useMapMenuState();
  const { bestBetKey, openMapMenu, setBestBetKey, setOpenMapMenu, setOpenWarningId } = menusOut;

  const askRefsOut = useMapAskRefs({ scopeOut });
  

  const dialogsOut = useMapDialogs({ mapPaneRef, menusOut });
  const { drilldownOpenRef, panelRegion, tideCloseGateRef, winPillRef } = dialogsOut;

  const bounds_Out = useTideBounds();
  

  const clockStateOut = useMapClockState();

  const jumpsOut = useMapJumps({ doorStateOut, menusOut, props, reachOut, scopeOut });
  const {
    endDoorFilterLens, handleMinStarsClick, jumpToRegion, resetToMyArea, toggleDarkSky, toggleShowStandDown,
    toggleShowUnrated, toggleTypeFilter,
  } = jumpsOut;

  const nightOut = useMapNight({ role, windowStateOut });
  const { auroraAlertLevel, auroraAlertNight } = nightOut;

  useMapAutoEvent({ nightOut, props, reachOut, windowStateOut });

  const datesOut = useMapDates({ nightOut, props, windowStateOut });
  const { mapTodayStr } = datesOut;
  /**
   * The last door nonce whose arrival is SPENT (Fell F5g): the best bet opened, or the door named a place of its own, or
   * the reader chose something first. One chance per door.
   */
  /** The selection the last placeless door cleared, with that door's nonce. */
  const droppedSelection = useRef(null);

  usePlanDoor({
    datesOut, doorStateOut, droppedSelection, isMobile, jumpsOut, mapPaneRef, menusOut, placeSheetHeight, props,
    reachOut, scopeOut, selectedLocationName, setSelectedLocationName, windowStateOut,
  });

  useSheetReleases({ isMobile, menusOut, props, selectedLocationName });

  const rowWritersOut = useMapRowWriters({ datesOut, doorStateOut, nightOut, props, reachOut, windowStateOut });

  return {
    askRefsOut, auroraAlertLevel, auroraAlertNight, bestBetKey, bounds_Out, clockStateOut, datesOut, dialogsOut,
    drilldownOpenRef, droppedSelection, endDoorFilterLens, handleMinStarsClick, jumpToRegion, jumpsOut,
    mapMeasurementsOut, mapPaneRef, mapTodayStr, menusOut, nightOut, openMapMenu, paneWidth, panelRegion,
    placeBeside, placeSheetHeight, resetToMyArea, rowWritersOut, setBestBetKey, setOpenMapMenu, setOpenWarningId,
    tideCloseGateRef, toggleDarkSky, toggleShowStandDown, toggleShowUnrated, toggleTypeFilter, winPillRef,
  };
}