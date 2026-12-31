import { useRef } from 'react';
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
 * @param {object} options
 * @param {{nightSkyEvents: boolean, darkSkyNights: boolean}} options.interests the boxes as they stand
 * @param {function} [options.onInterestsSaved] told the interests answer
 * @param {function} [options.onHomeSaved] told the home answer, with the looked-up place name on it
 * @param {function} options.dismissPostcode records that no postcode is wanted; rejects when it fails
 * @returns {function(?object): Promise<void>} saves; rejects with the sentence to show
 */
export default function useFirstVisitWrites({
  interests, onInterestsSaved, onHomeSaved, dismissPostcode,
}) {
  const savedRef = useRef({ interests: null, postcode: null });

  return async function save(result) {
    const failed = [];
    if (!sameInterests(savedRef.current.interests, interests)) {
      try {
        // The request is awaited on its own line: `onInterestsSaved?.(await …)` would never send it with no listener.
        const answer = await saveInterests(interests);
        onInterestsSaved?.(answer, interests);
        savedRef.current.interests = interests;
      } catch {
        failed.push('interests');
      }
    }
    const wanted = result ?? DISMISSED;
    if (savedRef.current.postcode !== wanted) {
      try {
        if (result) {
          const home = await saveLookedUpHome(result);
          await onHomeSaved?.(home);
        } else {
          await dismissPostcode();
        }
        savedRef.current.postcode = wanted;
      } catch {
        failed.push('postcode');
      }
    }
    if (failed.length > 0) throw new Error(failureSentence(failed, Boolean(result)));
  };
}
