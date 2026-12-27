/**
 * The two window-key formats the client uses, each defined once.
 *
 * <p>⚠️ <b>They are different on purpose and are NOT merged.</b> {@link windowKey} ({@code
 * date:targetType}) addresses a window as a value — a card's key, a point-set key, the tide
 * strip's per-window map. {@link windowTail} ({@code date|targetType}) is the tail of a per-location
 * index key ({@code `${locationId}|${tail}`}); the {@code |} form is baked into those keys and is
 * built by hand in a few tests, so it must not drift to the colon form.
 *
 * <p>{@link windowsOf}, the walk over a briefing's windows that yields that tail, sits here too, so that it is below
 * every module that indexes by window.
 */

/**
 * The key a solar window goes by wherever a window is addressed as a value
 * ({@code card.key}, {@code buildHeatPointSets}, {@code buildWindowTideIndex}, {@code tideByWindow}).
 *
 * @param {string} date       ISO date
 * @param {string} targetType 'SUNRISE' | 'SUNSET'
 * @returns {string} {@code date:targetType}
 */
export function windowKey(date, targetType) {
  return `${date}:${targetType}`;
}

/**
 * The window half of every per-location index key and of {@code latestSolarEventTimes}' keys.
 *
 * @param {string} date       ISO date
 * @param {string} targetType 'SUNRISE' | 'SUNSET'
 * @returns {string} {@code date|targetType}
 */
export function windowTail(date, targetType) {
  return `${date}|${targetType}`;
}

/**
 * Every served window of a briefing, in document order, as {@code {date, summary, tail}}.
 *
 * <p>The one walk the per-location, per-region and tide-window indexes share: a day with no date and a summary with no
 * {@code targetType} are skipped, and {@code tail} is the window half of every index key.
 *
 * @param {Array} days {@code briefing.days}
 * @returns {Array<{date: string, summary: object, tail: string}>}
 */
export function windowsOf(days) {
  const windows = [];
  for (const day of Array.isArray(days) ? days : []) {
    if (!day?.date) continue;
    for (const summary of day.eventSummaries ?? []) {
      if (!summary?.targetType) continue;
      windows.push({ date: day.date, summary, tail: windowTail(day.date, summary.targetType) });
    }
  }
  return windows;
}
