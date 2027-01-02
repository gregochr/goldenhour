import { formatDayClockUk } from './conversions.js';
import { instantMs } from './warnings.js';

/*
 * The warning's issue line and which credit line to print (weather-warnings-plan.md sections 18.4 and 18.5). A module of
 * its own, outside `warnings.js`, so it stays out of the first load: only the lazy map, place panel and Ask use it.
 */

/**
 * When the Met Office issued a warning, and when it last changed one it has updated, in UK time: "Issued Thu 31 Dec,
 * 10:12 (UK time)". An updated warning keeps its first issue date in the feed, so both are said.
 *
 * @param {?object} warning a served {@code WarningDto}
 * @returns {string[]} the sentences to print, empty when the instants are missing or unreadable
 */
export function issuedLines(warning) {
  const line = (word, value) => (Number.isNaN(instantMs(value)) ? null : `${word} ${formatDayClockUk(value)} (UK time)`);
  return [
    line('Issued', warning?.issuedAt),
    warning?.updated === true ? line('Updated', warning.modifiedAt) : null,
  ].filter(Boolean);
}

/** Where a warning's credit line stands in time: its year (from the served line), then its issue instant. */
function creditRank(warning) {
  const year = Number(/(\d{4})\D*$/.exec(warning.attribution)?.[1] ?? 0);
  const at = instantMs(warning.issuedAt ?? warning.modifiedAt);
  return [year, Number.isNaN(at) ? 0 : at];
}

/**
 * The credit line for a set of warnings: the served line of the latest-issued one that carries a line of its own, else
 * the response's line (an older cached payload carries none).
 *
 * @param {?Array<object>} warnings the warnings on show
 * @param {string} served the response's {@code attribution}
 * @returns {string}
 */
export function creditFor(warnings, served) {
  let best = null;
  for (const warning of warnings ?? []) {
    if (typeof warning?.attribution !== 'string' || warning.attribution === '') continue;
    const rank = creditRank(warning);
    if (best === null || rank[0] > best.rank[0] || (rank[0] === best.rank[0] && rank[1] > best.rank[1])) {
      best = { line: warning.attribution, rank };
    }
  }
  return best?.line ?? served;
}
