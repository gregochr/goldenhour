import React from 'react';
import PropTypes from 'prop-types';
import ShellAskDocks from './ShellAskDocks.jsx';
import ShellAskBar, { ShellAskBarUpsell } from './ShellAskBar.jsx';
import ShellAskSheet from './ShellAskSheet.jsx';

/** Ask's docks, bar and sheet. */
export default function ShellAskSurfaces({
    askDockShown, guideDockShown, askSurface, askDialogOpen, mapOpen, askDockInputRef, closeAskDock, screenFocusNode,
    dockQuiet, askContent, askEntry, askDoor, askSheetShown, openAskSheet, askUpsellOpen, askEntryKind,
    askSheetLoaded, closeAskSheet, askRestoreFallback,
  }) {
  return (
    <>

      <ShellAskDocks
        askDockShown={askDockShown}
        guideDockShown={guideDockShown}
        askSurface={askSurface}
        askDialogOpen={askDialogOpen}
        mapOpen={mapOpen}
        askDockInputRef={askDockInputRef}
        closeAskDock={closeAskDock}
        screenFocusNode={screenFocusNode}
        dockQuiet={dockQuiet}
        askContent={askContent}
      />

      {/* Ask PhotoCast. The phone's bar is `position: fixed` and sits BELOW every `Modal` (z-50) and the sheet's
          scrim. Drawn only where `askEntry` says (plan §2.6). Both conditions stay HERE: the bar and its upsell leave the
          page with the shell's other children, before anything above them changes (shell-app-split-plan.md §4). */}
      {askEntry === 'bar' && (
        <ShellAskBar askDoor={askDoor} askSheetShown={askSheetShown} openAskSheet={openAskSheet} />
      )}
      {askUpsellOpen && askEntryKind === 'bar' && <ShellAskBarUpsell askDoor={askDoor} />}

      <ShellAskSheet
        askEntry={askEntry}
        askSheetShown={askSheetShown}
        askSheetLoaded={askSheetLoaded}
        closeAskSheet={closeAskSheet}
        askRestoreFallback={askRestoreFallback}
        askContent={askContent}
      />

      {/* The Map's spot list (glance-to-map-plan.md G1). Keyed on the window, so opening a different card's list mounts
          a fresh one rather than carrying the previous window's widening across. Both axes start from the Map's own
          tier and floor and are local from there on, so neither carries across: the sheet reads no storage at all. */}

    </>
  );
}

ShellAskSurfaces.propTypes = {
  askDockShown: PropTypes.any,
  guideDockShown: PropTypes.any,
  askSurface: PropTypes.any,
  askDialogOpen: PropTypes.any,
  mapOpen: PropTypes.any,
  askDockInputRef: PropTypes.any,
  closeAskDock: PropTypes.any,
  screenFocusNode: PropTypes.any,
  dockQuiet: PropTypes.any,
  askContent: PropTypes.any,
  askEntry: PropTypes.any,
  askDoor: PropTypes.any,
  askSheetShown: PropTypes.any,
  openAskSheet: PropTypes.any,
  askUpsellOpen: PropTypes.any,
  askEntryKind: PropTypes.any,
  askSheetLoaded: PropTypes.any,
  closeAskSheet: PropTypes.any,
  askRestoreFallback: PropTypes.any,
};
