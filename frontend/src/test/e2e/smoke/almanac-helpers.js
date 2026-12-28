import { pinnedUkToday } from './pinned-clock.js';

/**
 * Mocked almanacs for specs that need a known list length. The seeded almanac follows the calendar (a tide run, a meteor
 * shower or an eclipse coming into or leaving the 90-day window), so a spec about where the page can scroll to, or about the
 * space under Further ahead, cannot rely on it.
 */

const FAMILIES = ['coastal', 'aurora', 'air', 'night-sky', 'sun-moon', 'dust', 'eclipse'];

/** `YYYY-MM-DD` plus `days`, in UTC arithmetic (the pinned date is a civil date, not an instant). */
function plusDays(date, days) {
  const at = new Date(`${date}T12:00:00Z`);
  at.setUTCDate(at.getUTCDate() + days);
  return at.toISOString().slice(0, 10);
}

/**
 * A `ComingUpResponse`: `count` rows `step` days apart, cycling through `families`.
 *
 * @param {object} [options]
 * @param {number} [options.count] rows
 * @param {number} [options.step] days between rows
 * @param {boolean} [options.tall] the first entry has a long panel
 * @param {(i: number) => string} [options.familyOf] the family of row `i`
 */
export function almanac({
  count = 14, step = 6, tall = false, familyOf = (i) => FAMILIES[i % FAMILIES.length],
} = {}) {
  const today = pinnedUkToday();
  const byFamily = {};
  const entries = Array.from({ length: count }, (_, i) => {
    const start = plusDays(today, 6 + i * step);
    const family = familyOf(i);
    byFamily[family] = (byFamily[family] ?? 0) + 1;
    return {
      id: `${family}:${start}:${start}`,
      type: family === 'coastal' ? 'spring-tide' : 'meteor',
      startDate: start,
      endDate: start,
      kind: 'ALMANAC',
      family,
      title: `Fixture ${family} ${i + 1}`,
      superlative: null,
      metric: i % 2 === 0 ? `${i + 1}.5 m` : null,
      prose: tall && i === 0 ? 'A long run of tides. '.repeat(40) : `Prose for ${family} ${i + 1}.`,
      facts: tall && i === 0
        ? Array.from({ length: 30 }, (_, f) => ({ segments: [{ text: 'fact', tone: 'base' }, { text: `line ${f + 1}`, tone: 'strong' }] }))
        : [{ segments: [{ text: 'fact', tone: 'base' }, { text: `one ${i + 1}`, tone: 'strong' }] }],
      threshold: null,
      action: { label: 'Show spots →', kind: 'plan', date: start },
    };
  });
  return {
    builtFor: today,
    entries,
    counts: { fixed: entries.length, forecast: 0, byFamily },
    bands: { list: entries.length, announce: 0, interrupt: 0 },
    conditions: [],
  };
}

/** Enough rows to make Further ahead taller than any viewport these specs use, so it can scroll to the top. */
export const LONG = { count: 30, step: 3 };

/** Serves `almanac(options)` instead of the backend's, on every date the suite runs. Call before the app loads. */
export async function mockAlmanac(page, options) {
  const body = JSON.stringify(almanac(options));
  await page.route('**/api/almanac*', (route) => route.fulfill({ status: 200, contentType: 'application/json', body }));
}
