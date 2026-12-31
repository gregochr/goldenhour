import React from 'react';
import PropTypes from 'prop-types';
import PostcodeCapture from '../auth/PostcodeCapture.jsx';
import InterestsFields from '../interests/InterestsFields.jsx';
import useFirstVisitWrites from '../../hooks/useFirstVisitWrites.js';
import { markPostcodePromptDismissed } from '../../api/settingsApi.js';
import { DEFAULT_INTERESTS } from '../../utils/interests.js';

/**
 * The home step: the account exists and is signed in, and the postcode is optional. It also asks what the reader
 * shoots, so a finished registration meets no first-visit prompt. Save writes the interests and then the home (or,
 * with none looked up, the postcode question's dismissal). The handlers must go on returning their promises:
 * {@code PostcodeCapture} holds its buttons until they settle.
 */
export default function HomeStep({
  interests, onInterestsChange, savedState, onSaved, onSkip,
}) {
  const { save, dirty } = useFirstVisitWrites({
    interests, opened: DEFAULT_INTERESTS, savedState, dismissPostcode: markPostcodePromptDismissed,
  });
  return (
    <div className="card" data-testid="home-step">
      <PostcodeCapture
        heading="Where's home?"
        sub="Your postcode sets the sunrise and sunset times shown at the top of the app."
        primaryLabel="Save and continue"
        secondaryLabel="Skip for now"
        commit={async (result) => { await save(result); await onSaved(); }}
        onSkip={onSkip}
        extraDirty={dirty}
        extra={(writing) => (
          <div>
            <InterestsFields value={interests} onChange={onInterestsChange} busy={writing} testIdPrefix="home" />
            <p className="text-xs text-ink-2">You can change this in Settings.</p>
          </div>
        )}
        // A component prop, not the DOM attribute: PostcodeCapture honours it only under a fine pointer
        // (plan §5 #10), which is the very hazard the rule exists for.
        // eslint-disable-next-line jsx-a11y/no-autofocus
        autoFocus
        testIdPrefix="home"
      />
    </div>
  );
}

HomeStep.propTypes = {
  interests: PropTypes.shape({
    nightSkyEvents: PropTypes.bool.isRequired,
    darkSkyNights: PropTypes.bool.isRequired,
  }).isRequired,
  onInterestsChange: PropTypes.func.isRequired,
  /** The last saved pair (or null) and its setter, held by the page so it survives Back. */
  savedState: PropTypes.array,
  onSaved: PropTypes.func.isRequired,
  onSkip: PropTypes.func.isRequired,
};
