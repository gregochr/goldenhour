import ShellAskFields from '../components/shell/ShellAskFields.jsx';

/** What the Ask surfaces are handed, and the masthead's Ask field. */
export default function useShellAskDoor(input) {
  const {
    askLocked, askBlocked, askUpsellOpen, askUpsellId, askUpsellRootRef, askTriggerRef, onAskTriggerKeyDown,
    toggleAskUpsell, closeAskUpsell, isForeignDialogOpen, askViewSpec, askPickActions, askPlanActions, askEntry,
    askDockEntry, askEntryKind, askSurface, askFieldWidth, askSheetShown, askDockShown, openAskSheet, openAskDock,
  } = input;
  // Ask's JSX (shell-app-split-plan.md W10) is four components in `shell/`, mounted where its blocks were. The fields are
  // drawn in the masthead while the screen is showing and in the map view's header while the view is open. Never both.
  const askDoor = {
    askLocked, askBlocked, askUpsellOpen, askUpsellId, askUpsellRootRef, askTriggerRef, onAskTriggerKeyDown,
    toggleAskUpsell, closeAskUpsell, isForeignDialogOpen,
  };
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
  return { askFields, askContent, askDoor };
}
