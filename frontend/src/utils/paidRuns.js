/**
 * The paid runs this page has asked for and not yet had an answer to. It lives outside React so that a view the reader
 * has left, and come back to, still knows: the request is still out, and a second one would be billed again. A key is
 * claimed synchronously, so two presses in one tick make one request.
 */

/** The aurora forecast run. */
export const AURORA_FORECAST_RUN = 'aurora-forecast';

/** A Sky Eval check. */
export const SKY_CHECK_RUN = 'sky-check';

/** A scheduler job's Run now, one key per job. */
export const schedulerRunKey = (jobKey) => `scheduler-run:${jobKey}`;

const running = new Set();
const listeners = new Set();
let version = 0;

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
  running.clear();
  notify();
}
