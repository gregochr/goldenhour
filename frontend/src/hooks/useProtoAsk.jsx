import React, { useCallback } from 'react';
import useBackLayer from './useBackLayer.js';
import useAskSheet from './useAskSheet.js';
import useAskDock from './useAskDock.js';
import useDockEdge from './useDockEdge.js';
import useAskUpsell from './useAskUpsell.js';
import useShellMapList from './useShellMapList.js';
import useShellAskRestore from './useShellAskRestore.js';
import useShellAreaSheetReturn from './useShellAreaSheetReturn.js';
import useShellAskActions from './useShellAskActions.jsx';
import useShellAskDockControls from './useShellAskDockControls.js';
import useAppInertWhile from './useAppInertWhile.js';
import { askEntryFor, askDockEntryFor, askEntryKindFor, isAskDocked, isAskUpsellOpen } from '../utils/askEntry.js';
import { ASK_VIEW, ASK_FIELD_WIDTH } from '../utils/shellTables.js';
import { SCREEN_GUIDE } from '../utils/guide.js';
import ShellAskFields from '../components/shell/ShellAskFields.jsx';

function useShellAskEntries({ layers, screen, host, shellRef }) {
  const { ask, askSurface, guide } = host;
  const askLocked = ask.availability === 'locked';
  const askEntry = askEntryFor({
    availability: ask.availability, askLocked, askSurface, operationsShown: screen.operationsShown,
    mapOpen: screen.mapOpen,
  });
  const askDocked = isAskDocked(askSurface);
  const askDockEntry = askDockEntryFor({
    availability: ask.availability, askLocked, askDocked, operationsShown: screen.operationsShown,
  });
  const sheet = useAskSheet({
    askSheetOpen: layers.askSheetOpen, setAskSheetOpen: layers.setAskSheetOpen, askEntry, askLocked, shellRef,
  });
  const dock = useAskDock({
    askDockEntry, askDocked, operationsShown: screen.operationsShown, guide, askSurface,
  });
  const dockedRow = dock.askDockShown || dock.guideDockShown;
  const dockEdge = useDockEdge(shellRef, screen.mapOpen && dockedRow);
  return { askLocked, askEntry, askDockEntry, ...sheet, ...dock, dockedRow, dockEdge };
}

function useShellAskDoors({ p, layers, screen, sheets, host, entries, shellRef, menuBtnRef }) {
  const { ask, askSurface, guide } = host;
  const { askLocked, askEntry, askDockEntry, askSheetShown, closeAskSheet } = entries;
  const handleMapRoute = useCallback((route) => {
    screen.setMapRoute((prev) => (prev && route
      && prev.date === route.date && prev.eventType === route.eventType && prev.locationId === route.locationId
      ? prev : route));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const guideScreenPage = screen.operationsShown ? null : (SCREEN_GUIDE[screen.mapOpen ? 'map' : 'plan'] ?? null);
  const toggleGuide = () => {
    if (guide.open) guide.closeGuide();
    else if (guideScreenPage) guide.openGuide(guideScreenPage, '', { returnFocus: () => menuBtnRef.current });
  };
  const askDialogOpen = sheets.modalOpenOverLayer || guide.guideModal || p.settingsOpen;
  const askBlocked = ask.availability === 'down' || Boolean(p.contentDisabled) || askDialogOpen;
  const askKeyRefused = askBlocked || askLocked;
  const askEntryKind = askEntryKindFor(askEntry, askDockEntry);
  const askUpsellOpen = isAskUpsellOpen({
    askUpsellFor: layers.askUpsellFor, askEntryKind, askLocked, askBlocked,
  });
  useAskUpsell({
    askUpsellFor: layers.askUpsellFor, setAskUpsellFor: layers.setAskUpsellFor, askUpsellOpen, askEntryKind,
    askLocked, askBlocked, askDialogOpen, shellRef, askUpsellRootRef: host.askUpsellRootRef,
    askTriggerRef: host.askTriggerRef, screenFocusNode: screen.screenFocusNode,
  });
  const askViewSpec = screen.mapOpen ? ASK_VIEW.map : ASK_VIEW.plan;
  const askFieldWidth = ASK_FIELD_WIDTH[askSurface] ?? 260;
  useBackLayer({ open: askSheetShown, onBack: closeAskSheet });
  return {
    handleMapRoute, guideScreenPage, toggleGuide, askDialogOpen, askBlocked, askKeyRefused, askEntryKind,
    askUpsellOpen, askViewSpec, askFieldWidth,
  };
}

export default function useShellAsk(input) {
  const { p, brief, layers, screen, sheets, host, doors, shellRef } = input;
  const entries = useShellAskEntries(input);
  const gates = useShellAskDoors({ ...input, entries });
  const { ask, guide, askTriggerRef } = host;
  const { askSheetShown, closeAskSheet, askLocked, askDockShown, guideDockShown } = entries;
  const { mapListDoor } = useShellMapList({
    askSheetShown, stackedOverLayer: sheets.stackedOverLayer, searchSeed: layers.searchSeed,
    guideModal: guide.guideModal, settingsOpen: p.settingsOpen, shellRef, windowCards: brief.windowCards,
    openSheetLayer: layers.openSheetLayer,
  });
  const restore = useShellAskRestore({
    askTriggerRef, screenFocusNode: screen.screenFocusNode, setAskUpsellFor: layers.setAskUpsellFor,
    askUpsellOpen: gates.askUpsellOpen, askEntryKind: gates.askEntryKind, shellRef,
  });
  const areaSheetFallback = useShellAreaSheetReturn({
    areaSheet: layers.areaSheet, areaFromFindRef: sheets.areaFromFindRef, shellRef,
  });
  const actions = useShellAskActions({
    ask, mapOpen: screen.mapOpen, mapPane: p.mapPane, askSheetShown, closeAskSheet, openMap: doors.openMap,
    closeShellLayers: layers.closeShellLayers, onOpenMapTab: p.onOpenMapTab, onSetPostcode: p.onSetPostcode,
    onOpenSettings: p.onOpenSettings, askRestoreFallback: restore.askRestoreFallback, askTriggerRef, shellRef,
    locations: p.locations,
  });
  const controls = useShellAskDockControls({
    ask, operationsShown: screen.operationsShown, mapOpen: screen.mapOpen, askSheetShown, askLocked, shellRef,
    guideDockShown, guide, askDockShown, askPlaceSlot: entries.askPlaceSlot, askDockInputRef: host.askDockInputRef,
    setAskDockOpen: entries.setAskDockOpen, askRestoreFallback: restore.askRestoreFallback,
  });
  useAppInertWhile(askSheetShown, shellRef);
  const askDoor = {
    askLocked, askBlocked: gates.askBlocked, askUpsellOpen: gates.askUpsellOpen, askUpsellId: host.askUpsellId,
    askUpsellRootRef: host.askUpsellRootRef, askTriggerRef, onAskTriggerKeyDown: restore.onAskTriggerKeyDown,
    toggleAskUpsell: restore.toggleAskUpsell, closeAskUpsell: restore.closeAskUpsell,
    isForeignDialogOpen: restore.isForeignDialogOpen,
  };
  const askContent = {
    askViewSpec: gates.askViewSpec, askPickActions: actions.askPickActions, askPlanActions: actions.askPlanActions,
  };
  const askFields = (
    <ShellAskFields
      askDoor={askDoor} askEntry={entries.askEntry} askDockEntry={entries.askDockEntry}
      askEntryKind={gates.askEntryKind} askSurface={host.askSurface} askFieldWidth={gates.askFieldWidth}
      askSheetShown={askSheetShown} askDockShown={askDockShown} openAskSheet={entries.openAskSheet}
      openAskDock={controls.openAskDock}
    />
  );
  return {
    ...entries, ...gates, ...restore, ...controls, mapListDoor, areaSheetFallback, askDoor, askContent, askFields,
  };
}
