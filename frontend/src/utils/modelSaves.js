import { setActiveModel } from '../api/modelsApi.js';
import { CONFIG_TABS } from '../components/modelSelection/modelConfig.js';
import { noAnswer } from './noAnswer.js';

/**
 * The model saves still on their way, and the refusals no screen has said, held outside the screen: a save goes on
 * when the reader leaves. Sign-out forgets all of it.
 */
const out = new Set();
let unsaid = [];
/** How many saves have been sent, so a read that a newer save overtook is not adopted. */
let sent = 0;
// Counts the times the store was forgotten, so an answer can tell it was sent before the last.
let session = 0;

/** What a save that failed is said as: no answer is no refusal, the switch may have been made. */
function failureOf(runType, error) {
  const name = CONFIG_TABS.find((tab) => tab.key === runType)?.label || runType;
  return noAnswer(error)
    ? `No answer came back, so the switch for ${name} may have been made`
    : `Failed to switch model for ${name}`;
}

/**
 * Sends a switch and keeps it until it settles.
 *
 * @returns {{runType: string, save: Promise<object>, failure: (string|null)}} the save; one answered after the store
 *   was forgotten never settles, so that nothing is said of it
 */
export function sendModelSave(runType, model) {
  const born = session;
  const entry = { runType, failure: null };
  const forgotten = () => new Promise(() => {});
  // A new try answers the last refusal of the same run type.
  unsaid = unsaid.filter((other) => other.runType !== runType);
  sent += 1;
  out.add(entry);
  entry.save = setActiveModel(runType, model).then(
    (answer) => {
      out.delete(entry);
      return born === session ? answer : forgotten();
    },
    (error) => {
      out.delete(entry);
      if (born !== session) return forgotten();
      entry.failure = failureOf(runType, error);
      unsaid = [...unsaid, entry];
      throw error;
    },
  );
  return entry;
}

/** @returns {Array<{runType: string, save: Promise<object>}>} the saves still out */
export function modelSavesOut() {
  return [...out];
}

/** @returns {number} how many saves have been sent */
export function modelSavesSent() {
  return sent;
}

/** Records that a screen has said this save failed. */
export function modelFailureSaid(entry) {
  unsaid = unsaid.filter((other) => other !== entry);
}

/** @returns {string[]} the failures nobody has said, which are now the caller's to say */
export function takeModelFailures() {
  const messages = unsaid.map((entry) => entry.failure);
  unsaid = [];
  return messages;
}

/** Forgets everything, at sign-out: the next account must not be told of this one's saves. */
export function forgetModelSaves() {
  session += 1;
  out.clear();
  unsaid = [];
}
