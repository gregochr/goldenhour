import { NO_QUIET_OPEN } from './quietDays.js';

/**
 * The defaults of the heat strip's optional props. Built inside a function so each call hands out a fresh table. A prop whose default is {@code undefined} (the handlers) needs no entry.
 *
 * @returns {object} the prop name to its default value
 */
function stripDefaults() {
  return {
    origin: null,
    homeCoords: null,
    highlightKeys: null,
    picksLocked: false,
    groundSets: null,
    picks: null,
    comingUpEntries: null,
    renderedEntryIds: null,
    openableKeys: null,
    forecastDates: null,
    quietOpen: NO_QUIET_OPEN,
    lanesOpen: NO_QUIET_OPEN,
    light: null,
  };
}

/**
 * The strip's props with its defaults applied, exactly as a destructuring default would: only an {@code undefined} prop
 * takes its default, so an explicit {@code null} (a Map the shell has not built yet, "no postcode saved") stays
 * {@code null}. A prop with no default passes through untouched.
 *
 * @param {object} props the props the strip was rendered with
 * @returns {object} the same props, with each optional one defaulted
 */
export function withStripDefaults(props) {
  const resolved = { ...props };
  Object.entries(stripDefaults()).forEach(([name, fallback]) => {
    if (resolved[name] === undefined) resolved[name] = fallback;
  });
  return resolved;
}
