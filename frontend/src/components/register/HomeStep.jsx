import React from 'react';
import PropTypes from 'prop-types';
import PostcodeCapture from '../auth/PostcodeCapture.jsx';

/**
 * The postcode step: the account exists and is signed in, and the postcode is optional. Both handlers
 * must go on returning their promises: {@code PostcodeCapture} holds its buttons until they settle.
 */
export default function HomeStep({ onSaved, onSkip }) {
  return (
    <div className="card" data-testid="home-step">
      <PostcodeCapture
        heading="Where's home?"
        sub="Your postcode sets the sunrise and sunset times shown at the top of the app."
        primaryLabel="Save and continue"
        secondaryLabel="Skip for now"
        onSaved={onSaved}
        onSkip={onSkip}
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
  onSaved: PropTypes.func.isRequired,
  onSkip: PropTypes.func.isRequired,
};
