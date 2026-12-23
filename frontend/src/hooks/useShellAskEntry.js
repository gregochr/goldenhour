import { askEntryFor, isAskDocked, askDockEntryFor, askEntryKindFor, isAskUpsellOpen } from '../utils/askEntry.js';
import useAskSheet from './useAskSheet.js';
import useAskDock from './useAskDock.js';
import useDockEdge from './useDockEdge.js';
import { useCallback } from 'react';
import { SCREEN_GUIDE } from '../utils/guide.js';
import useAskUpsell from './useAskUpsell.js';
import { ASK_VIEW, ASK_FIELD_WIDTH } from '../utils/shellTables.js';

/** Which Ask doors are offered, and the sheet, dock and upsell that hang off them. */
export default function useShellAskEntry(input) {
  const {
    ask, askSurface, operationsShown, view, layers, shellRef, guide, modalOpenOverLayer, p, askUpsellRootRef,
    askTriggerRef,
  } = input;
  const { mapOpen, setMapRoute, screenFocusNode } = view;
  const { askSheetOpen, setAskSheetOpen, menuBtnRef, askUpsellFor, setAskUpsellFor } = layers;
  const { settingsOpen, contentDisabled } = p;

  /**
   * Ask PhotoCast's entry and sheet (plan §2.6, F1b).
   *
   * <h2>Where each entry shows</h2>
   * <p>Below 640px the 48px bar, on the screen ONLY — the phone Map gets its entry in the peek
   * sheet (F4) and Operations gets none. From 640 to 1023px the 260px field beside the tab list on
   * those two tabs and on Map (on a tablet the Map's controls are not a peek sheet, so the sheet is
   * the surface). From 1024px the same field (340px with the {@code /} hint from 1180px) opens the
   * DOCK on Plan, Coming up and Map — {@code askDockEntry} below, which is deliberately not a value of
   * {@code askEntry}: {@code askEntry} says "a modal sheet can be drawn" and drives the app container's
   * {@code inert}, and the dock is not modal.
   * {@code availability} decides whether Ask exists at all: {@code pending} and {@code off} draw
   * nothing (a flash on a server with the flag off is the failure), {@code down} draws the entry
   * disabled. Under a rewind there is no provider, so the context's default {@code off} applies and
   * no surface exists — that rule is {@code App}'s, not a test made here.
   *
   * <h2>One modal, held by this component</h2>
   * <p>The sheet claims {@code aria-modal}, so while it is up nothing else may be a dialog. That is held
   * four ways, because {@code useDialogFocus} is deliberately not a focus trap: the entry is DISABLED
   * while any shell dialog or settings is open (opening Ask never closes one — a refusal, not a
   * take-down), and {@code openAskSheet} refuses over a dialog this shell does not own; the whole React app
   * container is {@code inert} while the sheet is open ({@code useAppInertWhile} below), so a keyboard
   * reader who Tabs out of the sheet reaches neither a card behind the scrim nor a banner above the
   * shell; and {@link closeShellLayers} closes the sheet on any route off the screen.
   */
  // A reader who is not PRO or ADMIN sees every entry LOCKED: a live trigger with a "Pro" pill inside it that
  // opens the worded upsell (docs/engineering/ask-upsell-plan.md). `locked` draws wherever `on` and `down` do;
  // the sheet and the dock openers and the `/` key still refuse it, so nothing of Ask itself is reachable.
  const askLocked = ask.availability === 'locked';
  const askEntry = askEntryFor({
    availability: ask.availability, askLocked, askSurface, operationsShown, mapOpen,
  });
  const askDocked = isAskDocked(askSurface);
  const askDockEntry = askDockEntryFor({
    availability: ask.availability, askLocked, askDocked, operationsShown,
  });
  // The sheet's releases, latch and open/close handlers (shell-app-split-plan.md W9b). `askSheetOpen` stays above:
  // `closeShellLayers` clears it.
  const {
    askSheetShown, askSheetLoaded, openAskSheet, closeAskSheet,
  } = useAskSheet({
    askSheetOpen, setAskSheetOpen, askEntry, askLocked, shellRef,
  });
  // The dock's state, release, offer to the Map and quiet return (shell-app-split-plan.md W9c). `openAskDock` and
  // `closeAskDock` stay below (`closeAskDock` reads `askRestoreFallback`, which is declared further down).
  const {
    guideDockShown, askDockShown, dockQuiet, askPlaceSlot, setAskDockOpen,
  } = useAskDock({
    askDockEntry, askDocked, operationsShown, guide, askSurface,
  });
  /** One flag for the layout: either docked occupant makes the shell root a row. */
  const dockedRow = askDockShown || guideDockShown;
  /** Where the dock column begins, so the map view ends there and leaves the dock beside it, interactive (D12). */
  const dockEdge = useDockEdge(shellRef, mapOpen && dockedRow);
  /** The pane's live `{date, eventType, locationId}`, kept as the same object while nothing changed. */
  const handleMapRoute = useCallback((route) => {
    setMapRoute((prev) => (prev && route
      && prev.date === route.date && prev.eventType === route.eventType && prev.locationId === route.locationId
      ? prev : route));
    // `setMapRoute` is a state setter from `useMapViewState`, stable for the shell's life, which the lint cannot see.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  /** The guide page the menu's Guide row opens for the screen in force; none on Operations. */
  const guideScreenPage = operationsShown ? null : (SCREEN_GUIDE[mapOpen ? 'map' : 'plan'] ?? null);
  /** The menu's Guide row: open the screen's page, or close the guide if it is already up. */
  const toggleGuide = () => {
    if (guide.open) guide.closeGuide();
    // Safari does not focus a button on click, so there may be no focused door to return to: name the menu's.
    else if (guideScreenPage) guide.openGuide(guideScreenPage, '', { returnFocus: () => menuBtnRef.current });
  };
  const askDialogOpen = modalOpenOverLayer || settingsOpen;
  // Two questions the old `askDisabled` answered at once. `askBlocked` is whether the CONTROL is really
  // `disabled`: the backend is down, the content is disabled, or a shell dialog or settings stands. A locked
  // reader's trigger is a live door, so the lock is not in it (`down` and `locked` cannot both hold). The
  // `/` key is refused for the lock as well, BEFORE its `preventDefault` (`askKeyRefused`), so the key is
  // never live where the control beside it is not, and a LITE reader's `/` still reaches the browser.
  const askBlocked = ask.availability === 'down' || Boolean(contentDisabled) || askDialogOpen;
  const askKeyRefused = askBlocked || askLocked;
  // The entry the upsell would hang from now, and whether it is open (`utils/askEntry.js` says when it is let go).
  const askEntryKind = askEntryKindFor(askEntry, askDockEntry);
  const askUpsellOpen = isAskUpsellOpen({
    askUpsellFor, askEntryKind, askLocked, askBlocked,
  });
  // The upsell's release, the two listeners that close it and its focus repair (shell-app-split-plan.md W9a).
  useAskUpsell({
    askUpsellFor, setAskUpsellFor, askUpsellOpen, askEntryKind, askLocked, askBlocked, askDialogOpen, shellRef,
    askUpsellRootRef, askTriggerRef, screenFocusNode,
  });
  const askViewSpec = mapOpen ? ASK_VIEW.map : ASK_VIEW.plan;
  const askFieldWidth = ASK_FIELD_WIDTH[askSurface] ?? 260;
  return {
    askSheetShown, closeAskSheet, askUpsellOpen, askEntryKind, askDockShown, askLocked, guideDockShown,
    setAskDockOpen, askPlaceSlot, askDockEntry, askKeyRefused, askBlocked, askViewSpec, askEntry, askFieldWidth,
    openAskSheet, dockedRow, guideScreenPage, toggleGuide, handleMapRoute, dockEdge, askDialogOpen, dockQuiet,
    askSheetLoaded,
  };
}
