import { setLowCloudBlend } from '../api/lowCloudBlendApi.js';
import { noAnswer } from './noAnswer.js';

/**
 * The low-cloud blend save still on its way, and a refusal no screen has said, held outside the screen: a save goes
 * on when the reader leaves. Only one is out at a time. Sign-out forgets both.
 */
let out = null;
let unsaid = null;
// Counts the times the store was forgotten, so an answer can tell it was sent before the last.
let session = 0;

const HALF = { NEAR: 'today and tomorrow', FURTHER: 'two and three days ahead' };

/**
 * What a save that failed is said as, naming its half: no answer is no refusal, and a 409 carries the server's own
 * sentence.
 */
function failureOf(error, scope) {
  const setting = `the low-cloud setting for ${HALF[scope]}`;
  if (noAnswer(error)) return `No answer came back, so the change to ${setting} may have been made`;
  const said = error?.response?.status === 409 ? error.response.data?.error : null;
  return said || `The${setting.slice(3)} could not be saved`;
}

/**
 * Sends a save and keeps it until it settles.
 *
 * @returns {{scope: string, save: Promise<object>, failure: (string|null)}} the save; one answered after the store was forgotten
 *   never settles, so that nothing is said of it
 */
export function sendLowCloudBlendSave(scope, setting) {
  const born = session;
  const entry = { scope, failure: null };
  const forgotten = () => new Promise(() => {});
  // A new try answers the last refusal.
  unsaid = null;
  out = entry;
  entry.save = setLowCloudBlend(scope, setting).then(
    (answer) => {
      if (born !== session) return forgotten();
      out = null;
      return answer;
    },
    (error) => {
      if (born !== session) return forgotten();
      out = null;
      entry.failure = failureOf(error, scope);
      unsaid = entry;
      throw error;
    },
  );
  return entry;
}

/** @returns {?{save: Promise<object>, failure: (string|null)}} the save still out */
export function lowCloudBlendSaveOut() {
  return out;
}

/** Records that a screen has said this save failed. */
export function lowCloudBlendFailureSaid(entry) {
  if (unsaid === entry) unsaid = null;
}

/** @returns {?string} the failure nobody has said, which is now the caller's to say */
export function takeLowCloudBlendFailure() {
  const message = unsaid?.failure ?? null;
  unsaid = null;
  return message;
}

/** Forgets everything, at sign-out: the next account must not be told of this one's save. */
export function forgetLowCloudBlendSaves() {
  session += 1;
  out = null;
  unsaid = null;
}
