import React, { lazy, Suspense } from 'react';
import PropTypes from 'prop-types';
import ChunkErrorBoundary from '../shared/ChunkErrorBoundary.jsx';
import SettingsFallback from '../SettingsFallback.jsx';
import { loadSettingsModal } from '../../utils/settingsModalChunk.js';

// The settings dialog, fetched the first time it opens. It carries the sub-region picker with it.
// While it loads, `SettingsFallback` stands in: an overlay that is already a modal dialog, so nothing on the page
// moves, and `settingsOpen` has already told the shell to take its own dialogs down, so the dialog rules hold
// whether or not the chunk has arrived.
const UserSettingsModal = lazy(loadSettingsModal);

/**
 * The settings dialog's mount: the lazy dialog behind its Suspense fallback and chunk-failure boundary
 * (shell-app-split-plan.md, step A6). `AppOverlays` renders it only while {@code settingsOpen}, so a mount is one opening
 * of the dialog and its chunk fetch is the first one.
 *
 * @param {object} props the component props
 * @param {?string} props.focusField the field to land on (`'postcode'` or `'subRegions'`), or null for none
 * @param {?function} props.restoreFocusFallback finds where focus goes on close if the opener has gone, or null
 * @param {function} props.onClose closes the dialog
 * @param {function} props.startSettingsRead numbers the dialog's own settings read and returns what reports its answer
 * @param {function} props.onHomeSaved applies a saved home's settings answer to the reader's settings
 * @param {function} props.onDriveTimesRecalculated reports a recalculation's new stamp
 * @param {function} props.onDriveTimesRefreshed reloads the forecasts after a drive-time refresh
 * @param {function} props.onSignOut ends the session (account deletion goes through the same sign-out)
 * @param {function} props.onSubRegionsSaved reports a successful sub-region save
 * @param {object} [props.interests] what the reader shoots, as the page holds it
 * @param {function} [props.onChooseInterests] saves a new pair
 * @returns {React.ReactElement} the boundary around the lazy dialog
 */
export default function SettingsDialogHost({
  focusField, restoreFocusFallback, onClose, startSettingsRead, onHomeSaved, onDriveTimesRecalculated,
  onDriveTimesRefreshed, onSignOut, onSubRegionsSaved, interests, onChooseInterests,
}) {
  return (
    <ChunkErrorBoundary
      variant="overlay"
      label="Settings"
      onClose={onClose}
      restoreFocus={restoreFocusFallback}
    >
    <Suspense fallback={<SettingsFallback onBack={onClose} />}>
    <UserSettingsModal
      focusField={focusField}
      restoreFocusFallback={restoreFocusFallback}
      onClose={onClose}
      // After mount the page hears of changes to the reader's home and colour only from the
      // dialog's answers — its own read on opening, a saved home, a recalculation, a saved
      // colour — and nothing moves on a close. Each save reports from its own continuation,
      // so one still in flight when the dialog closes reports when it lands. See
      // `useReaderSettings`.
      startSettingsRead={startSettingsRead}
      onHomeSaved={onHomeSaved}
      onDriveTimesRecalculated={onDriveTimesRecalculated}
      onDriveTimesRefreshed={onDriveTimesRefreshed}
      // Account deletion (the dialog's danger zone) ends the session through the same sign-out.
      onSignOut={onSignOut}
      onSubRegionsSaved={onSubRegionsSaved}
      interests={interests}
      onChooseInterests={onChooseInterests}
    />
    </Suspense>
    </ChunkErrorBoundary>
  );
}

SettingsDialogHost.propTypes = {
  focusField: PropTypes.string,
  restoreFocusFallback: PropTypes.func,
  onClose: PropTypes.func.isRequired,
  startSettingsRead: PropTypes.func.isRequired,
  onHomeSaved: PropTypes.func.isRequired,
  onDriveTimesRecalculated: PropTypes.func.isRequired,
  onDriveTimesRefreshed: PropTypes.func.isRequired,
  onSignOut: PropTypes.func.isRequired,
  onSubRegionsSaved: PropTypes.func.isRequired,
  interests: PropTypes.shape({
    nightSkyEvents: PropTypes.bool.isRequired,
    darkSkyNights: PropTypes.bool.isRequired,
  }),
  onChooseInterests: PropTypes.func,
};
