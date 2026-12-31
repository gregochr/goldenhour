import React, { useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import PropTypes from 'prop-types';
import AuthShell from './AuthShell.jsx';
import PostcodeCapture from './PostcodeCapture.jsx';
import InterestsPromptCard from './InterestsPromptCard.jsx';
import InterestsFields from '../interests/InterestsFields.jsx';
import useFirstVisitWrites from '../../hooks/useFirstVisitWrites.js';
import { DEFAULT_INTERESTS, sameInterests } from '../../utils/interests.js';
import useBackLayer from '../../hooks/useBackLayer.js';
import useModalPageHandover from '../../hooks/useModalPageHandover.js';

/** The home question's words, alone or with the interests under it. */
const HOME_COPY = {
  heading: 'Set your home postcode',
  sub: "You haven't saved one yet. It sets your light times, and you can change it any time in Settings.",
  primaryLabel: 'Save',
  secondaryLabel: 'Not now',
};

/** The home question with "What do you shoot?" under it: one Save for both, {@code useFirstVisitWrites}. */
function HomeAndInterests({ initialInterests, onInterestsSaved, onHomeSaved, dismissPostcode, onNotNow, onDone }) {
  const [opened] = useState(initialInterests);
  const [interests, setInterests] = useState(initialInterests);
  const save = useFirstVisitWrites({ interests, onInterestsSaved, onHomeSaved, dismissPostcode });
  return (
    <PostcodeCapture
      {...HOME_COPY}
      commit={async (result) => { await save(result); onDone(); }}
      onSkip={onNotNow}
      extraDirty={!sameInterests(interests, opened)}
      extra={(writing) => (
        <div>
          <InterestsFields value={interests} onChange={setInterests} busy={writing} testIdPrefix="prompt" />
          <p className="text-xs text-ink-2">You can change this in Settings.</p>
        </div>
      )}
      // eslint-disable-next-line jsx-a11y/no-autofocus
      autoFocus
      testIdPrefix="prompt"
    />
  );
}

HomeAndInterests.propTypes = {
  initialInterests: PropTypes.shape({
    nightSkyEvents: PropTypes.bool.isRequired,
    darkSkyNights: PropTypes.bool.isRequired,
  }).isRequired,
  onInterestsSaved: PropTypes.func,
  onHomeSaved: PropTypes.func,
  dismissPostcode: PropTypes.func,
  onNotNow: PropTypes.func.isRequired,
  onDone: PropTypes.func,
};

/**
 * The first-visit prompt (login-registration plan §2 #3, frame 4; night-nav-plan.md B1): the home postcode, "What do
 * you shoot?", or both, whichever {@code sections} says are still due, as a modal page over the app that is already
 * mounted.
 *
 * <p><b>An overlay, not a gate.</b> The answer that raises it ({@code postcodePromptDue} on the
 * settings read) arrives one request after the app has mounted, so the page is a
 * {@code role="dialog" aria-modal="true"} portalled to {@code <body>} — a sibling of {@code #root},
 * so it is NOT inside the subtree it makes {@code inert} — above the Map ({@code z-[1400]}, against
 * {@code MapView}'s {@code z-[1200]}). Escape does nothing: Save and Not now are its two exits.
 * The heading of whichever card shows is {@code prompt-heading}, which names the dialog.
 * {@code data-postcode-prompt} marks it for {@code useModalPresent}, which must not count it as a
 * foreign dialog.
 *
 * <p><b>The {@code inert} walk starts from a ref OUTSIDE the portal.</b> The hidden anchor span
 * renders in the app's own subtree; the walk climbs from it to the child of {@code <body>} that
 * holds the app (never {@code <body>} or {@code <html>} themselves, and never if something else —
 * Ask's sheet — already holds {@code inert}) and sets the attribute. Started from the dialog, a
 * {@code <body>} child, the walk would end on the dialog itself. This is the shape
 * {@code hooks/useAppInertWhile.js} uses for the Ask sheet, and for the same reason it is a LAYOUT effect
 * with a hand-set attribute: the cleanup removes {@code inert} in the same commit that hands focus
 * back, and a node inside an inert subtree cannot take it. jsdom has no {@code inert}; tests assert
 * the attribute.
 *
 * <p><b>Focus.</b> On mount it moves into the dialog (the dialog node, {@code tabIndex=-1}; the
 * postcode field then takes it under a fine pointer). On close it goes back to the control that held
 * it, or — at a fresh sign-in, where nothing did — to the first focusable in the app (the
 * masthead), never to {@code <body>}.
 */
export default function PostcodePromptOverlay({
  onSaved, onNotNow, onDone, onInterestsSaved, onHomeSaved, dismissPostcode, sections = null,
  initialInterests = DEFAULT_INTERESTS,
}) {
  const asksPostcode = sections?.postcode !== false;
  const asksInterests = sections?.interests === true;
  const anchorRef = useRef(null);
  const dialogRef = useRef(null);
  // First-run guard: Back is absorbed once the reader has interacted (back-closes-dialogs-plan.md, PR 3).
  useBackLayer({ open: true, mode: 'block', activationGated: true, ref: dialogRef });

  useModalPageHandover(anchorRef, dialogRef);

  return (
    <>
      <span ref={anchorRef} hidden data-testid="postcode-prompt-anchor" />
      {createPortal(
        <div
          ref={dialogRef}
          role="dialog"
          aria-modal="true"
          aria-labelledby="prompt-heading"
          tabIndex={-1}
          data-postcode-prompt
          data-testid="postcode-prompt"
          className="fixed inset-0 z-[1400] overflow-y-auto bg-bg focus:outline-hidden"
        >
          <AuthShell>
            <div className="card">
              {asksPostcode && !asksInterests && (
                <PostcodeCapture
                  {...HOME_COPY}
                  onSaved={onSaved}
                  onSkip={onNotNow}
                  // A component prop, not the DOM attribute: PostcodeCapture honours it only under a fine pointer
                  // (plan §5 #10), which is the very hazard the rule exists for.
                  // eslint-disable-next-line jsx-a11y/no-autofocus
                  autoFocus
                  testIdPrefix="prompt"
                />
              )}
              {asksPostcode && asksInterests && (
                <HomeAndInterests
                  initialInterests={initialInterests}
                  onInterestsSaved={onInterestsSaved}
                  onHomeSaved={onHomeSaved}
                  dismissPostcode={dismissPostcode}
                  onNotNow={onNotNow}
                  onDone={onDone}
                />
              )}
              {!asksPostcode && (
                <InterestsPromptCard
                  initialInterests={initialInterests}
                  onSaved={onInterestsSaved}
                  onDone={onDone}
                  onNotNow={onNotNow}
                />
              )}
            </div>
          </AuthShell>
        </div>,
        document.body,
      )}
    </>
  );
}

PostcodePromptOverlay.propTypes = {
  /** The postcode-only Save: the settings response (place name filled in). Closes the prompt. */
  onSaved: PropTypes.func.isRequired,
  /** Called when the reader presses Not now; may return a promise, and the buttons hold meanwhile. */
  onNotNow: PropTypes.func.isRequired,
  /** After a Save that holds the interests question has landed everything: closes the prompt. */
  onDone: PropTypes.func,
  onInterestsSaved: PropTypes.func,
  onHomeSaved: PropTypes.func,
  /** The postcode half's dismissal when Save is pressed with no postcode; rejects when it fails. */
  dismissPostcode: PropTypes.func,
  /** Which questions are due; the postcode alone when absent. */
  sections: PropTypes.shape({ postcode: PropTypes.bool.isRequired, interests: PropTypes.bool.isRequired }),
  initialInterests: PropTypes.shape({
    nightSkyEvents: PropTypes.bool.isRequired,
    darkSkyNights: PropTypes.bool.isRequired,
  }),
};
