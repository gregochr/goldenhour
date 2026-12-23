import useAppInertWhile from './useAppInertWhile.js';
import { formatRelativeAge } from '../utils/relativeTime.js';
import useMapLoadRoute from './useMapLoadRoute.js';
import useShellMapActions from './useShellMapActions.js';
import useAskSlashKey from './useAskSlashKey.js';
import useShellLensPlan from './useShellLensPlan.js';
import useShellAskDoor from './useShellAskDoor.jsx';
import useShellPopoverReleases from './useShellPopoverReleases.js';

/** Last slice: the hooks after Ask. */
export default function useShellRestModel(input) {
  const {
    askModel, screen, contentDisabled, loadMapRoute, forecastDates, locations, sheets, onLoadMapRouteHandled,
    HOME_AND_PLACE, p,
  } = input;
  const {
    askSheetShown, stackedOverLayer, askDockEntry, askKeyRefused, openAskDock, entry, restore, askPickActions,
    controls,
  } = askModel;
  const {
    shellRef, briefing, hasMapPane, loading, todayStr, planWindowKeys, operationsShown, layers, guideModal, view,
    data, overtake, areaFind, windowCards, reachLens, ratingLens, reachMeasured, weekNode, isMobile, askUpsellId,
    askUpsellRootRef, askTriggerRef, askSurface } = screen;
  const { origin } = data;
  const { openMap, doors, sheetFromFindRef, areaFromFindRef } = sheets;
  // The page behind the sheet, dead while it is open. Here, between the layout effects either side of it.
  useAppInertWhile(askSheetShown, shellRef);
  const dimmed = contentDisabled ? ' opacity-50 pointer-events-none' : '';
  // The shared tiers, not a local copy: `generatedAt` is a zone-less UTC instant, and the one
  // formatter that already knows that is the one that appends the Z. Hand-rolling it here read an
  // hour young in BST — parsing bare takes the string as local, so a 34-minute-old forecast said
  // "1h ago". Caught by looking at the running app, not by a test.
  const age = formatRelativeAge(briefing?.generatedAt);
  // The map view at load, from the page's own `#map/...` address (`useMapLoadRoute`; one-screen-plan.md D4, D10).
  useMapLoadRoute({
    loadMapRoute, hasMapPane, loading, forecastDates, todayStr, planWindowKeys, locations, openMap,
    onLoadMapRouteHandled,
  });
  const map = useShellMapActions({
    doors, HOME_AND_PLACE, operationsShown, layers, stackedOverLayer, guideModal, shellRef, view, p, data, overtake,
    sheetFromFindRef, areaFromFindRef, areaFind,
  });
  // `/` opens or focuses the dock. Here, after Find's key listener and `openAskDock`.
  useAskSlashKey({
    askDockEntry, askKeyRefused, shellRef, openAskDock,
  });

  const lensPlan = useShellLensPlan({
    windowCards, origin, reachLens, ratingLens, reachMeasured, weekNode, isMobile, shellRef,
  });
  const { conflict, applyConflictAction, lensPast } = lensPlan;


  const askUi = useShellAskDoor({
    entry, askUpsellId, askUpsellRootRef, askTriggerRef, restore, askPickActions, controls, askSurface,
  });

  const { lightShown } = useShellPopoverReleases({ data, p, layers, isMobile, lensPlan });
  return { map, askUi, lightShown, lensPast, conflict, applyConflictAction, dimmed, age };
}
