import React from 'react';
import PropTypes from 'prop-types';
import SettingsDialogHost from './SettingsDialogHost.jsx';
import SubRegionSignInPrompt from '../subregions/SubRegionSignInPrompt.jsx';
import PostcodePromptOverlay from '../auth/PostcodePromptOverlay.jsx';

/**
 * What can stand over the page, outside the Plan's error boundary (shell-app-split-plan.md, step A10): the settings
 * dialog and the two sign-in prompts. It holds no state and calls no hook, and it adds no DOM node.
 *
 * @param {object} props the component props
 * @param {object} props.settings what {@code useSettingsDialog} returned
 * @param {object} props.reader what {@code useReaderSettings} returned
 * @param {object} props.prompt what {@code usePostcodePrompt} returned
 * @param {?string} props.role the signed-in reader's role
 * @param {?{to: string}} props.rewind the admin's rewind, if any
 * @param {function} props.onSignOut ends the session
 * @param {function} props.onDriveTimesRefreshed refetches the forecasts after a drive-time recalculation
 * @returns {React.ReactElement} the three, each mounted on its own condition
 */
export default function AppOverlays({ settings, reader, prompt, role, rewind, onSignOut, onDriveTimesRefreshed }) {
  return (
    <>
      {settings.settingsOpen && (
        <SettingsDialogHost
          focusField={settings.settingsFocus}
          restoreFocusFallback={settings.settingsReturnFocus}
          onClose={settings.closeSettings}
          startSettingsRead={reader.startSettingsRead}
          onHomeSaved={reader.homeSaved}
          onDriveTimesRecalculated={reader.driveTimesRecalculated}
          onDriveTimesRefreshed={onDriveTimesRefreshed}
          onSignOut={onSignOut}
          onSubRegionsSaved={settings.handleSubRegionsSaved}
          interests={reader.interests}
          onChooseInterests={reader.chooseInterests}
        />
      )}

      {/* The zero-picks prompt (sub-regions-plan §4.1): a Lite reader with enforcement on and no picks.
          Renders nothing, and asks nothing for Pro and Admin, while the flag is off. */}
      <SubRegionSignInPrompt userRole={role} suppressed={!!rewind} onSaved={settings.handleSubRegionsSaved} />

      {prompt.showPostcodePrompt && (
        <PostcodePromptOverlay
          sections={prompt.sections}
          initialInterests={reader.interests}
          onSaved={prompt.handlePromptSaved}
          onNotNow={prompt.handlePromptNotNow}
          onDone={prompt.handlePromptDone}
          onInterestsSaved={reader.interestsSaved}
          onHomeSaved={reader.homeSaved}
          dismissPostcode={prompt.dismissPostcode}
        />
      )}
    </>
  );
}

AppOverlays.propTypes = {
  settings: PropTypes.shape({
    settingsOpen: PropTypes.bool.isRequired,
    settingsFocus: PropTypes.string,
    settingsReturnFocus: PropTypes.func,
    closeSettings: PropTypes.func.isRequired,
    handleSubRegionsSaved: PropTypes.func.isRequired,
  }).isRequired,
  reader: PropTypes.shape({
    startSettingsRead: PropTypes.func.isRequired,
    homeSaved: PropTypes.func.isRequired,
    driveTimesRecalculated: PropTypes.func.isRequired,
    interests: PropTypes.shape({
      nightSkyEvents: PropTypes.bool.isRequired,
      darkSkyNights: PropTypes.bool.isRequired,
    }),
    interestsSaved: PropTypes.func,
    chooseInterests: PropTypes.func,
  }).isRequired,
  prompt: PropTypes.shape({
    showPostcodePrompt: PropTypes.bool.isRequired,
    handlePromptSaved: PropTypes.func.isRequired,
    handlePromptNotNow: PropTypes.func.isRequired,
    handlePromptDone: PropTypes.func,
    dismissPostcode: PropTypes.func,
    sections: PropTypes.shape({ postcode: PropTypes.bool, interests: PropTypes.bool }),
  }).isRequired,
  role: PropTypes.string,
  rewind: PropTypes.shape({ to: PropTypes.string.isRequired }),
  onSignOut: PropTypes.func.isRequired,
  onDriveTimesRefreshed: PropTypes.func.isRequired,
};
