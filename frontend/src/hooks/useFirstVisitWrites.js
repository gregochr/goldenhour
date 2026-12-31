import { useRef, useState } from 'react';
import { saveInterests } from '../api/settingsApi.js';
import { saveLookedUpHome } from './usePostcodeCapture.js';
import { sameInterests } from '../utils/interests.js';

/** Stands in the saved postcode half when the reader saved no postcode (the question was dismissed instead). */
const DISMISSED = Symbol('postcode dismissed');

/** The sentence for the halves that failed. */
function failureSentence(failed, hadPostcode) {
  const names = failed.map((half) => {
    if (half === 'interests') return 'what you shoot';
    return hadPostcode ? 'your home postcode' : 'your postcode choice';
  });
  return `Couldn't save ${names.join(' or ')}. Try again.`;
}

/**
 * Save for the two questions asked together (night-nav-plan.md, B1): the interests first, then the home if one was
 * looked up, else the postcode question's dismissal, in sequence. Both are tried; a failure says which half failed,
 * and pressing Save again sends only what has not landed (or has since been changed).
 *
 * <p>Save must be live whenever the boxes differ from the last <b>saved</b> pair, not only from the opening one: a
 * reader who unticks what an earlier Save stored has something to save. A caller whose step remounts (registration,
 * after Back) holds that pair itself and passes it as {@code savedState}.
 *
 * @param {object} options
 * @param {{nightSkyEvents: boolean, darkSkyNights: boolean}} options.interests the boxes as they stand
 * @param {function} [options.onInterestsSaved] told the interests answer
 * @param {function} [options.onHomeSaved] told the home answer, with the looked-up place name on it
 * @param {function} options.dismissPostcode records that no postcode is wanted; rejects when it fails
 * @param {{nightSkyEvents: boolean, darkSkyNights: boolean}} options.opened the pair the question opened with
 * @param {Array} [options.savedState] the last saved pair (or null) and its setter, when the caller holds them
 * @returns {{save: function(?object): Promise<void>, dirty: boolean}} {@code save} rejects with the sentence to
 *   show; {@code dirty} is true when Save has something to send without a postcode
 */
export default function useFirstVisitWrites({
  interests, onInterestsSaved, onHomeSaved, dismissPostcode, opened, savedState,
}) {
  const own = useState(null);
  const [saved, setSaved] = savedState ?? own;
  // A failed dismissal is retried by Save even though no box differs.
  const [dismissalFailed, setDismissalFailed] = useState(false);
  const savedRef = useRef(null);

  async function save(result) {
    const failed = [];
    if (!sameInterests(saved, interests)) {
      try {
        // The request is awaited on its own line: `onInterestsSaved?.(await …)` would never send it with no listener.
        const answer = await saveInterests(interests);
        onInterestsSaved?.(answer, interests);
        setSaved(interests);
      } catch {
        failed.push('interests');
      }
    }
    const wanted = result ?? DISMISSED;
    if (savedRef.current !== wanted) {
      try {
        if (result) {
          const home = await saveLookedUpHome(result);
          await onHomeSaved?.(home);
        } else {
          await dismissPostcode();
        }
        savedRef.current = wanted;
        setDismissalFailed(false);
      } catch {
        if (!result) setDismissalFailed(true);
        failed.push('postcode');
      }
    }
    if (failed.length > 0) throw new Error(failureSentence(failed, Boolean(result)));
  }

  return { save, dirty: dismissalFailed || !sameInterests(saved ?? opened, interests) };
}
