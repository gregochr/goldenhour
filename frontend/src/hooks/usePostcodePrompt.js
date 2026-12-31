import {
  useState, useCallback, useEffect, useRef,
} from 'react';
import useModalPresent from './useModalPresent.js';
import { markInterestsDismissed, markPostcodePromptDismissed } from '../api/settingsApi.js';

/**
 * The first-visit prompt: the home postcode (login-registration plan §2 #3) and "What do you shoot?"
 * (night-nav-plan.md, B1). Raised by the server's {@code postcodePromptDue} or an unasked interests question on the
 * mount read, as one overlay over the app that is already mounted — never a gate — and only when nothing else is
 * claiming to be the modal: a slow first read lets the reader open Settings, a Plan dialog or Ask first, and a late
 * answer must not put a second {@code aria-modal} over (and the app {@code inert} under) any of
 * them. {@code useModalPresent} reads the DOM because the shell's and Ask's dialogs are not
 * {@code App} state; the prompt waits for the last one to close.
 *
 * <p>{@code promptDone} is set by Save and Not now and lives for one mount of this component (the
 * server's flags, and a reload, are the only durable state — never {@code localStorage}, so a second
 * account on this browser cannot inherit a dismissal). {@code postcodePromptSuppressed} is the
 * auth context's in-memory "said not now this page session", which covers the whole prompt, and also a
 * registration Skip whose PUT failed. A rewound admin is never prompted: a rewind is a read of the past, not a
 * sign-in. {@code sections} latches which questions the prompt holds when it first shows, so a flag that flips while
 * it is up (a save, a dismissal) cannot unmount it or drop a half mid-way.
 *
 * <p>Called once, at the slot where the prompt's state used to be declared, right after
 * {@code useReaderSettings}. The latch is a render-phase state adjustment ("storing information from
 * previous renders"), so it stays in the hook body, not in an effect: it sets {@code sections} during
 * the render in which the prompt first becomes eligible, which re-renders the component once.
 *
 * @param {object} options
 * @param {?boolean} options.postcodePromptDue the server's flag from the reader's settings read
 * @param {?boolean} options.interestsDue whether "What do you shoot?" has not been asked
 * @param {boolean} options.postcodePromptSuppressed the auth context's "said not now this page session"
 * @param {function} options.suppressPostcodePrompt records that dismissal in the auth context
 * @param {*} options.rewind the admin's rewind, or a falsy value when none is set
 * @param {function} options.homeSaved applies a saved home's settings answer to the reader's settings
 * @param {function} options.startSettingsRead numbers a settings read and returns the function that applies its answer
 * @returns {{
 *   showPostcodePrompt: (boolean|null|undefined), sections: ?{postcode: boolean, interests: boolean},
 *   handlePromptSaved: function, handlePromptNotNow: function, handlePromptDone: function, dismissPostcode: function
 * }} whether to render the overlay (truthy exactly when it shows; unknown flags pass through as undefined), which
 *   questions it holds, the home-only Save, Not now, the close after a combined Save, and the postcode half's
 *   dismissal (rejects when it fails)
 */
export function usePostcodePrompt({
  postcodePromptDue, interestsDue, postcodePromptSuppressed, suppressPostcodePrompt, rewind, homeSaved,
  startSettingsRead,
}) {
  const modalPresent = useModalPresent();
  const [promptDone, setPromptDone] = useState(false);
  const [sections, setSections] = useState(null);
  const promptEligible = (interestsDue === true || postcodePromptDue) && !promptDone && !postcodePromptSuppressed
    && !modalPresent && !rewind;
  if (promptEligible && !sections) {
    setSections({ postcode: postcodePromptDue === true, interests: interestsDue === true });
  }
  // Read by Not now through a ref, so the handler keeps its identity when the latch sets.
  const sectionsRef = useRef(null);
  useEffect(() => { sectionsRef.current = sections; }, [sections]);
  const showPostcodePrompt = !promptDone && (sections !== null || promptEligible);
  const handlePromptSaved = useCallback((updated) => {
    homeSaved(updated);
    setPromptDone(true);
  }, [homeSaved]);
  const handlePromptDone = useCallback(() => setPromptDone(true), []);
  // Numbered as asked, so the dismissal's answer is dropped if a newer one (the Settings dialog's
  // read, a saved home) has been applied by the time it lands.
  const dismiss = useCallback(async (request) => {
    const report = startSettingsRead();
    report(await request());
  }, [startSettingsRead]);
  const dismissPostcode = useCallback(() => dismiss(markPostcodePromptDismissed), [dismiss]);
  const handlePromptNotNow = useCallback(async () => {
    // Before the requests: a dismissal whose PUT fails must still keep the prompt away this session.
    suppressPostcodePrompt();
    // Each on its own, and the app opens either way. A failed dismissal means one more prompt at the
    // reader's next page load — the safe direction.
    await Promise.allSettled([
      sectionsRef.current?.postcode === false ? null : dismiss(markPostcodePromptDismissed),
      sectionsRef.current?.interests ? dismiss(markInterestsDismissed) : null,
    ]);
    setPromptDone(true);
  }, [dismiss, suppressPostcodePrompt]);
  return {
    showPostcodePrompt, sections, handlePromptSaved, handlePromptNotNow, handlePromptDone, dismissPostcode,
  };
}
