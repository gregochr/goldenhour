/**
 * The smoke suite's one pinned clock (docs/engineering/reference/dev-and-testing.md, "The E2E smoke gate").
 *
 * The seeded fixture is dated from the backend's UK "today" at boot, so a run that straddled UK midnight left the
 * fixture and the browser on different days (PR #2164's red run). The whole run therefore starts from ONE instant,
 * midday UTC on the UK date the run began (12:00 or 13:00 UK: far from UK midnight and from the 01:00 UTC DST
 * change), and every clock then ticks forward in real time from it:
 *
 *  - the backend reads it through `E2ePinnedClock` (`backend/src/local`, local profile only), handed the same two
 *    values by `scripts/e2e-smoke-backend.sh`;
 *  - the browser reads it through `page.clock.install` in the `context` fixture (`fixture.js`);
 *  - Node-side specs read it through `pinnedNow()`.
 *
 * `ensurePinnedClock` runs in the Playwright main process (`playwright.smoke.config.js`) and writes the two env
 * vars the workers inherit, so every process shares one instant however late a worker starts. An explicit
 * `E2E_FIXED_INSTANT` (an ISO instant) wins, which is how a developer reproduces an awkward hour.
 */

const FIXED_VAR = 'E2E_FIXED_INSTANT';
const REAL_START_VAR = 'E2E_PIN_REAL_START_MS';

/**
 * Sets the pin once for this process tree; later calls (and workers, which inherit the env) leave it alone.
 *
 * @returns {{ fixedInstant: string, realStartMs: number }} the pinned instant and the wall-clock ms it was pinned at
 */
export function ensurePinnedClock() {
  if (!process.env[FIXED_VAR] || !process.env[REAL_START_VAR]) {
    const now = new Date();
    const ukDate = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/London' }).format(now);
    if (!process.env[FIXED_VAR]) process.env[FIXED_VAR] = `${ukDate}T12:00:00Z`;
    process.env[REAL_START_VAR] = String(now.getTime());
  }
  return { fixedInstant: process.env[FIXED_VAR], realStartMs: Number(process.env[REAL_START_VAR]) };
}

/**
 * The pinned "now": the fixed instant plus the real time elapsed since the pin was taken.
 *
 * @returns {Date}
 */
export function pinnedNow() {
  const { fixedInstant, realStartMs } = ensurePinnedClock();
  return new Date(Date.parse(fixedInstant) + (Date.now() - realStartMs));
}

/**
 * The pinned UK civil date as YYYY-MM-DD.
 *
 * @returns {string}
 */
export function pinnedUkToday() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/London' }).format(pinnedNow());
}
