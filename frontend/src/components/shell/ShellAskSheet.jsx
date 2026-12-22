import React, { Suspense } from 'react';
import PropTypes from 'prop-types';
import ChunkErrorBoundary from '../shared/ChunkErrorBoundary.jsx';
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
 * @param {function} props.askRestoreFallback where focus goes when the trigger has gone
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
          Its fallback is null: the sheet is an overlay, so nothing in the page moves while it loads. */}
      {askEntry !== null && (askSheetShown || askSheetLoaded) && (
        <ChunkErrorBoundary variant="overlay" label="Ask PhotoCast" open={askSheetShown} onClose={closeAskSheet} backLayer={false}>
        <Suspense fallback={null}>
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
