import React, { Suspense, useCallback, useState } from 'react';
import PropTypes from 'prop-types';
import { ASK_DOCK_CONTEXT } from '../../utils/shellTables.js';
import ChunkErrorBoundary from '../shared/ChunkErrorBoundary.jsx';
import GuideDock from '../guide/GuideDock.jsx';
import { ASK_DOCK_ID } from '../ask/askIds.js';
import AskDockFallback from './AskDockFallback.jsx';
import { askContentPropType } from './shellAskPropTypes.js';
import { AskDock } from './shellChunks.js';

/**
 * The docked column beside the shell: Ask's dock, or the guide's. Never both; `useAskDock` decides which.
 *
 * @param {object} props
 * @param {boolean} props.askDockShown
 * @param {boolean} props.guideDockShown
 * @param {string} props.askSurface the band by width
 * @param {boolean} props.askDialogOpen a shell dialog, search or settings is over the column
 * @param {boolean} props.mapOpen
 * @param {{current: ?HTMLElement}} props.askDockInputRef
 * @param {function} props.closeAskDock
 * @param {function} props.screenFocusNode
 * @param {boolean} props.dockQuiet the dock comes back without taking focus
 * @param {object} props.askContent the view, pick actions and plan actions (`shellAskPropTypes.js`)
 */
export default function ShellAskDocks({
  askDockShown, guideDockShown, askSurface, askDialogOpen, mapOpen, askDockInputRef, closeAskDock,
  screenFocusNode, dockQuiet, askContent,
}) {
  const { askViewSpec, askPickActions, askPlanActions } = askContent;
  // Whether the stand-in was drawn for this opening: it has already run the column's width-in, so the dock must not
  // (from 0 again, the page beside it jumped wide and narrowed). Forgotten once the dock is no longer shown.
  const [held, setHeld] = useState(false);
  const holdColumn = useCallback(() => setHeld(true), []);
  if (held && !askDockShown) setHeld(false);
  return (
    <>
      {/* Ask PhotoCast's DOCK — the second child of the root row, a sibling of the whole shell column
          (F2, plan §2.6/D-4). Mounted only while open and only from 1024px, on Plan, Coming up and the
          Map. NOT a dialog: the page beside it stays live, and it is `inert` (never the page) while
          a shell dialog, search or settings is open. Under a dead backend it is NOT inert — the field
          is disabled and `/` refused, but a dock already open must stay closable (an inert ✕ would
          pin it there, dimmed, for as long as the backend is down). On the Map the dock is the
          frame's own height and the map pane's `ResizeObserver` tells Leaflet about its new width;
          on Plan and Coming up it sticks to the viewport with the input row at its foot. */}
      {askDockShown && (
        <ChunkErrorBoundary variant="inline" label="Ask PhotoCast" id={ASK_DOCK_ID} onClose={closeAskDock}>
        <Suspense fallback={<AskDockFallback band={askSurface} sticky onShown={holdColumn} />}>
        <AskDock
          band={askSurface}
          sticky
          inert={askDialogOpen}
          view={askViewSpec.view}
          viewLabel={askViewSpec.label}
          contextLabel={mapOpen ? ASK_DOCK_CONTEXT.map : ASK_DOCK_CONTEXT.plan}
          inputRef={askDockInputRef}
          onClose={closeAskDock}
          fallbackFocus={screenFocusNode}
          pickActions={askPickActions}
          planActions={askPlanActions}
          focusOnMount={!dockQuiet}
          held={held}
        />
        </Suspense>
        </ChunkErrorBoundary>
      )}

      {/* The guide's docked column (G2, presentation 1): the Ask dock's slot, never both. Not a dialog,
          so it claims no modality; it is `inert` (never the page) under a shell dialog, search or
          settings, as the dock is. Closed on entering Operations and followed across tabs by
          `GuideProvider`. */}
      {guideDockShown && (
        <GuideDock
          band={askSurface}
          sticky
          inert={askDialogOpen}
        />
      )}
    </>
  );
}

ShellAskDocks.propTypes = {
  askDockShown: PropTypes.bool,
  guideDockShown: PropTypes.bool.isRequired,
  askSurface: PropTypes.string.isRequired,
  askDialogOpen: PropTypes.bool.isRequired,
  mapOpen: PropTypes.bool.isRequired,
  askDockInputRef: PropTypes.shape({ current: PropTypes.any }).isRequired,
  closeAskDock: PropTypes.func.isRequired,
  screenFocusNode: PropTypes.func.isRequired,
  dockQuiet: PropTypes.bool,
  askContent: askContentPropType.isRequired,
};
