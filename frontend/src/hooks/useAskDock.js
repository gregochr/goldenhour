import { useState } from 'react';
import { useAskPlaceSlotOffer } from '../context/AskPlaceSlotContext.jsx';
import useDockColumn from './useDockColumn.js';

/**
 * Ask PhotoCast's dock state (shell-app-split-plan.md W9c): whether the reader has it open, its release, which of it and
 * the docked guide holds the column and where that column begins, what it offers the Map's place panel, and whether it comes back quietly. The
 * handlers that open and close it are `useShellAskDockControls`', so the hook returns the setter.
 *
 * @param {object} options
 * @param {?string} options.askDockEntry the entry the dock hangs from now, or null
 * @param {boolean} options.askDocked the band is one the dock is drawn in (1024px and up)
 * @param {boolean} options.operationsShown
 * @param {{open: boolean, presentation: ?string, lastClose: {restoreFocus: boolean, doorInDock: boolean}}} options.guide
 *        the in-app guide
 * @param {string} options.askSurface the band by width
 * @param {boolean} options.mapOpen the map view is open, so it needs to know where the column begins
 * @param {{current: ?Element}} options.shellRef the shell root the column lives in
 * @returns {{guideDockShown: boolean, askDockShown: boolean, dockedRow: boolean, dockEdge: number, dockQuiet: boolean,
 *   askPlaceSlot: object, setAskDockOpen: function(boolean)}}
 */
export default function useAskDock({
  askDockEntry, askDocked, operationsShown, guide, askSurface, mapOpen, shellRef,
}) {
  /**
   * Whether Ask PhotoCast's DOCK is open (F2) — its own state, deliberately not a value of
   * {@code askSheetOpen}/{@code askEntry}. {@code askSheetShown} drives the app container's {@code inert}, and
   * the dock is not modal: folding it in would make the dock inert itself and the page beside it dead.
   *
   * <p>Not on {@code closeShellLayers}' list either, and that is the point of a dock: it survives a move
   * between the screen and the map view (the conversation chips and suggestions follow the view). It goes
   * when nothing can draw it any more — Operations, a band below 1024px, Ask switched off — through the
   * same render-time release {@code askSheetOpen} uses.
   */
  const [askDockOpen, setAskDockOpen] = useState(false);
  // The dock's twin: Operations, a window narrowed below 1024px and Ask switched off all take away what
  // the dock hangs from, and a state left true would bring it back unasked the next time one exists.
  // A move between the screen and the map view is NOT one of them — see `askDockOpen`.
  if (askDockOpen && !askDockEntry) setAskDockOpen(false);
  /**
   * The docked guide (G2, presentation 1) takes the Ask dock's slot, so the two are exclusive both
   * ways: while the guide is docked the dock is HIDDEN, not closed ({@code askDockOpen} is the
   * remembered {@code dockWasOpen}), and closing the guide brings it back. Opening the dock closes the
   * guide ({@code openAskDock}). On Operations there is no docked row, so the guide is not shown there
   * (GuideProvider closes it on entering the tab).
   */
  const guideDockShown = guide.open && guide.presentation === 'docked' && askDocked && !operationsShown;
  const askDockShown = askDockOpen && askDockEntry && !guideDockShown;
  /**
   * What the dock offers the Map's place panel (map-place-panel-plan.md K5): the slot a selected place stacks in, and the
   * doors between them. The panel stacks only while the dock is on screen; the docked guide, which takes the dock's
   * column, sends it back to the map's edge.
   */
  const askPlaceSlot = useAskPlaceSlotOffer({ dockShown: askDockShown, band: askSurface });
  // The dock returns, after the docked guide closed, WITHOUT stealing focus from the guide's door: the
  // reader asked to leave the guide, not to type. (A door that lived in the dock is gone with it; that
  // case, and the dock-field press that closed the guide, keep the dock's usual focus on its field.)
  // During render, with this hook's own setters, like the release above.
  const [seenGuideDock, setSeenGuideDock] = useState(false);
  const [dockQuiet, setDockQuiet] = useState(false);
  if (guideDockShown !== seenGuideDock) {
    setSeenGuideDock(guideDockShown);
    setDockQuiet(!guideDockShown && askDockOpen && askDockEntry
      && guide.lastClose.restoreFocus && !guide.lastClose.doorInDock);
  } else if (dockQuiet && !askDockShown) {
    setDockQuiet(false);
  }
  const { dockedRow, dockEdge } = useDockColumn({
    askDockShown, guideDockShown, mapOpen, shellRef,
  });
  return {
    guideDockShown, askDockShown, dockedRow, dockEdge, dockQuiet, askPlaceSlot, setAskDockOpen,
  };
}
