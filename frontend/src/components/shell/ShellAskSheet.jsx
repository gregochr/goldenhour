import React, { Suspense } from 'react';
import PropTypes from 'prop-types';
import ChunkErrorBoundary from '../shared/ChunkErrorBoundary.jsx';
import DialogFallback from '../shared/DialogFallback.jsx';
import { ASK_SHEET_LABEL } from '../ask/askIds.js';
import { askContentPropType } from './shellAskPropTypes.js';
import { AskSheet } from './shellChunks.js';

/**
 * Ask's sheet (below 1024px). Its chunk loads on the first opening, and the latch that keeps it mounted afterwards is
 * `useAskSheet`'s.
 *
 * @param {object} props
 * @param {?string} props.askEntry the entry that opens the sheet, or null
 * @param {boolean} props.askSheetShown
 * @param {boolean} props.askSheetLoaded it has been opened since the entry appeared
 * @param {function} props.closeAskSheet
 * @param {function} props.askRestoreFallback where focus goes as the sheet closes: the trigger if it is still usable,
 *        else the screen's own node
 * @param {object} props.askContent the view, pick actions and plan actions (`shellAskPropTypes.js`)
 */
export default function ShellAskSheet({
  askEntry, askSheetShown, askSheetLoaded, closeAskSheet, askRestoreFallback, askContent,
}) {
  const { askViewSpec, askPickActions, askPlanActions } = askContent;
  return (
    <>
      {/* The sheet's chunk is fetched the first time it opens; after that it stays mounted (closed) for as
          long as an entry exists, as it always has, so closing restores focus through the same instance.
          Its fallback is a stand-in dialog (`DialogFallback`), portalled past the inert app, only while the sheet is
          open: the latch keeps this mounted, closed, afterwards. */}
      {askEntry !== null && (askSheetShown || askSheetLoaded) && (
        <ChunkErrorBoundary
          variant="overlay"
          label="Ask PhotoCast"
          open={askSheetShown}
          onClose={closeAskSheet}
          restoreFocus={askRestoreFallback}
          backLayer={false}
        >
        <Suspense
          fallback={askSheetShown ? (
            <DialogFallback
              portal
              label={ASK_SHEET_LABEL}
              data-testid="ask-sheet-fallback"
              onClose={closeAskSheet}
              restoreFocus={askRestoreFallback}
            />
          ) : null}
        >
          <AskSheet
            open={askSheetShown}
            onClose={closeAskSheet}
            view={askViewSpec.view}
            viewLabel={askViewSpec.label}
            pickActions={askPickActions}
            planActions={askPlanActions}
            restoreFallback={askRestoreFallback}
          />
        </Suspense>
        </ChunkErrorBoundary>
      )}
    </>
  );
}

ShellAskSheet.propTypes = {
  askEntry: PropTypes.string,
  askSheetShown: PropTypes.bool.isRequired,
  askSheetLoaded: PropTypes.bool.isRequired,
  closeAskSheet: PropTypes.func.isRequired,
  askRestoreFallback: PropTypes.func.isRequired,
  askContent: askContentPropType.isRequired,
};
