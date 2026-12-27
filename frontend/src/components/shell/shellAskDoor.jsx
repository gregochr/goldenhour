import React from 'react';
import ShellAskFields from './ShellAskFields.jsx';
import { ASK_FIELD_WIDTH, ASK_VIEW } from '../../utils/shellTables.js';

/**
 * What `WindowFirstShell` hands Ask's surfaces, and the Ask field it places in the masthead or the map view's header
 * (`shell-app-split-plan.md` F6). Not a hook: the objects and the element are new each render.
 *
 * @param {object} input the shell's own names; see `ShellAskFields` for what each is
 * @returns {{askDoor: object, askContent: object, askFields: React.ReactElement}}
 */
export default function buildShellAskDoor({
  askLocked, askBlocked, askUpsellOpen, askUpsellId, askUpsellRootRef, askTriggerRef, onAskTriggerKeyDown,
  toggleAskUpsell, closeAskUpsell, isForeignDialogOpen, mapOpen, askPickActions, askPlanActions, askEntry,
  askDockEntry, askEntryKind, askSurface, askSheetShown, askDockShown, openAskSheet, openAskDock,
}) {
  // Ask's JSX (shell-app-split-plan.md W10) is four components in `shell/`, mounted where its blocks were. The fields are
  // drawn in the masthead while the screen is showing and in the map view's header while the view is open. Never both.
  const askDoor = {
    askLocked, askBlocked, askUpsellOpen, askUpsellId, askUpsellRootRef, askTriggerRef, onAskTriggerKeyDown,
    toggleAskUpsell, closeAskUpsell, isForeignDialogOpen,
  };
  // The view Ask answers about, and the field's width in this band.
  const askViewSpec = mapOpen ? ASK_VIEW.map : ASK_VIEW.plan;
  const askFieldWidth = ASK_FIELD_WIDTH[askSurface] ?? 260;
  const askContent = { askViewSpec, askPickActions, askPlanActions };
  const askFields = (
    <ShellAskFields
      askDoor={askDoor}
      askEntry={askEntry}
      askDockEntry={askDockEntry}
      askEntryKind={askEntryKind}
      askSurface={askSurface}
      askFieldWidth={askFieldWidth}
      askSheetShown={askSheetShown}
      askDockShown={askDockShown}
      openAskSheet={openAskSheet}
      openAskDock={openAskDock}
    />
  );
  return { askDoor, askContent, askFields };
}
