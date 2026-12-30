import React, { Suspense } from 'react';
import PropTypes from 'prop-types';
import ChunkErrorBoundary from '../shared/ChunkErrorBoundary.jsx';
import DialogFallback from '../shared/DialogFallback.jsx';
import { TripPlanPage } from './shellChunks.js';

/**
 * The shell's plan page: the lazy dialog with its stand-in. {@code useShellTripPlan} owns its state, its mount condition
 * and its Back layer, so Back closes it while the chunk is on its way or has failed, as it does once the page is up.
 */
export default function ShellTripPlan(props) {
  const { onClose, restoreFocusFallback, stacked } = props;
  const label = 'Your plan';
  // Outside the Suspense: a chunk that fails to load takes down this dialog only.
  return (
    <ChunkErrorBoundary
      variant="overlay"
      label={label}
      onClose={onClose}
      restoreFocus={restoreFocusFallback}
      backLayer={false}
      stacked={stacked}
      onlyChunkErrors
    >
      <Suspense
        fallback={(
          <DialogFallback
            label={label}
            data-testid="trip-plan-page-fallback"
            stacked={stacked}
            onClose={onClose}
            restoreFocus={restoreFocusFallback}
          />
        )}
      >
        <TripPlanPage {...props} />
      </Suspense>
    </ChunkErrorBoundary>
  );
}

ShellTripPlan.propTypes = {
  onClose: PropTypes.func.isRequired,
  restoreFocusFallback: PropTypes.func.isRequired,
  stacked: PropTypes.bool,
};
