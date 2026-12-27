/**
 * The paid runs this page has asked for and not yet had an answer to, and the last answer a Start a run button has not
 * yet said. It lives outside React so that a view the reader has left, and come back to, still knows: the request is
 * still out, and a second one would be billed again. A key is claimed synchronously, so two presses in one tick make
 * one request.
 */

/** The aurora forecast run. */
export const AURORA_FORECAST_RUN = 'aurora-forecast';

/** A Sky Eval check. */
export const SKY_CHECK_RUN = 'sky-check';

/** A scheduler job's Run now, one key per job. */
export const schedulerRunKey = (jobKey) => `scheduler-run:${jobKey}`;

/** A Start a run option's request, one key per option. */
export const startRunKey = (option) => `start:${option}`;

const running = new Set();
const listeners = new Set();
let version = 0;
// The last answer of a Start a run button that no panel has said yet, and the sign-in it belongs to.
let answer = null;
let session = 0;

const notify = () => {
  version += 1;
  listeners.forEach((listener) => listener());
};

/** @returns {number} a number that changes with every claim and release, for a caller watching many keys */
export const paidRunsVersion = () => version;

/**
 * @param {string} key the run
 * @returns {boolean} false when that run is already out, in which case nothing may be sent
 */
export function claimPaidRun(key) {
  if (running.has(key)) return false;
  running.add(key);
  notify();
  return true;
}

/**
 * {@code onKeyDown} for a button that sends a paid run: a held Enter clicks once. Without it a quick failure frees the
 * button, which still has the focus, and the key's repeats send the run again.
 */
export const ignoreHeldKey = (event) => {
  if (event.repeat) event.preventDefault();
};

/** @param {string} key the run whose answer has come */
export function releasePaidRun(key) {
  if (running.delete(key)) notify();
}

/** @returns {boolean} whether that run is out */
export const isPaidRunOut = (key) => running.has(key);

/** @returns {string|null} the Start a run option whose request is out (the aurora forecast has its own key) */
export const startRunOut = () => [...running].find((key) => key.startsWith('start:'))?.slice('start:'.length) ?? null;

/** @returns {number} read when a request is sent, so that an answer that outlives the sign-in is dropped */
export const runSession = () => session;

/**
 * Keeps an answer for the Start a run panel to say, replacing any not yet said.
 *
 * @param {{option: string, type: ('error'|'success'), message: string, held: (boolean|undefined)}} line what to say,
 *     and by which option; {@code held} waits for a panel opened after this
 * @param {number} sentIn {@link runSession} as the request was sent
 */
export function keepRunAnswer(line, sentIn) {
  if (sentIn !== session) return;
  answer = line;
  notify();
}

/** @returns {{option: string, type: string, message: string}|null} the answer not yet said */
export const runAnswer = () => answer;

/** Drops the answer not yet said, once it has been said. */
export function dropRunAnswer() {
  if (answer === null) return;
  answer = null;
  notify();
}

/** Forgets the answer, and any still to come for this sign-in's requests. The requests still out stay claimed. */
export function forgetRunAnswers() {
  session += 1;
  dropRunAnswer();
}

/**
 * @param {() => void} listener called whenever a run is claimed or released
 * @returns {() => void} stops the calls
 */
export function subscribePaidRuns(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Forgets every run: for tests, whose unanswered requests would otherwise outlive them. */
export function resetPaidRunsForTests() {
  forgetRunAnswers();
  running.clear();
  notify();
}
