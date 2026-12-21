import { useState, useCallback } from 'react';
import useModalPresent from './useModalPresent.js';
import { markPostcodePromptDismissed } from '../api/settingsApi.js';

/**
 * The one-time "set your home postcode" prompt (login-registration plan §2 #3). Raised by the
 * server's {@code postcodePromptDue} on the mount read, as an overlay over the app that is already
 * mounted — never a gate — and only when nothing else is claiming to be the modal: a slow first
 * read lets the reader open Settings, a Plan dialog or Ask first, and a late
 * answer must not put a second {@code aria-modal} over (and the app {@code inert} under) any of
 * them. {@code useModalPresent} reads the DOM because the shell's and Ask's dialogs are not
 * {@code App} state; the prompt waits for the last one to close.
 *
 * <p>{@code promptDone} is set by Save and Not now and lives for one mount of this component (the
 * server's flag, and a reload, are the only durable state — never {@code localStorage}, so a second
 * account on this browser cannot inherit a dismissal). {@code postcodePromptSuppressed} is the
 * auth context's in-memory "said not now this page session", which also covers a registration
 * Skip whose PUT failed. A rewound admin is never prompted: a rewind is a read of the past, not a
 * sign-in. {@code promptShown} latches on the first mount so a condition that flips while the
 * prompt is up (the mount expression alone does not latch) cannot unmount it mid-lookup.
 *
 * <p>Called once, at the slot where the prompt's state used to be declared, right after
 * {@code useReaderSettings}. The latch is a render-phase state adjustment ("storing information from
 * previous renders"), so it stays in the hook body, not in an effect: it sets {@code promptShown} during
 * the render in which the prompt first becomes eligible, which re-renders the component once, as before.
 *
 * @param {object} options
 * @param {?boolean} options.postcodePromptDue the server's flag from the reader's settings read
 * @param {boolean} options.postcodePromptSuppressed the auth context's "said not now this page session"
 * @param {function} options.suppressPostcodePrompt records that dismissal in the auth context
 * @param {*} options.rewind the admin's rewind, or a falsy value when none is set
 * @param {function} options.homeSaved applies a saved home's settings answer to the reader's settings
 * @param {function} options.startSettingsRead numbers a settings read and returns the function that applies its answer
 * @returns {{
 *   showPostcodePrompt: (boolean|null|undefined), handlePromptSaved: function, handlePromptNotNow: function
 * }} whether to render the overlay (truthy exactly when it shows; an unknown {@code postcodePromptDue} passes through
 *   as undefined), and the overlay's Save and Not now handlers
 */
export function usePostcodePrompt({
  postcodePromptDue, postcodePromptSuppressed, suppressPostcodePrompt, rewind, homeSaved, startSettingsRead,
}) {
  const modalPresent = useModalPresent();
  const [promptDone, setPromptDone] = useState(false);
  const [promptShown, setPromptShown] = useState(false);
  const promptEligible = postcodePromptDue && !promptDone && !postcodePromptSuppressed
    && !modalPresent && !rewind;
  if (promptEligible && !promptShown) setPromptShown(true);
  const showPostcodePrompt = !promptDone && (promptShown || promptEligible);
  const handlePromptSaved = useCallback((updated) => {
    homeSaved(updated);
    setPromptDone(true);
  }, [homeSaved]);
  const handlePromptNotNow = useCallback(async () => {
    // Before the request: a dismissal whose PUT fails must still keep the prompt away this session.
    suppressPostcodePrompt();
    // Numbered as asked, so the dismissal's answer is dropped if a newer one (the Settings dialog's
    // read, a saved home) has been applied by the time it lands.
    const report = startSettingsRead();
    try {
      report(await markPostcodePromptDismissed());
    } catch {
      // The app must open either way. A failed dismissal means one more prompt at the reader's
      // next page load — the safe direction.
    }
    setPromptDone(true);
  }, [startSettingsRead, suppressPostcodePrompt]);
  return { showPostcodePrompt, handlePromptSaved, handlePromptNotNow };
}
