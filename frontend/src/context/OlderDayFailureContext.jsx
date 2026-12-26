import { createContext, useContext, useMemo } from 'react';
import PropTypes from 'prop-types';
import { dayName } from '../utils/dayNames.js';

/**
 * The older day whose load last failed, `{date, clear}`, offered round the map pane so the window control and the
 * phone sheet can say so without a prop passing through the pane. Null outside the offer.
 */
export const OlderDayFailureContext = createContext(null);

/** Offers {@link OlderDayFailureContext}; the value changes only when the failed day does. */
export function OlderDayFailureProvider({ date = null, onClear, children }) {
  const value = useMemo(() => ({ date, clear: onClear }), [date, onClear]);
  return <OlderDayFailureContext.Provider value={value}>{children}</OlderDayFailureContext.Provider>;
}

OlderDayFailureProvider.propTypes = {
  date: PropTypes.string,
  onClear: PropTypes.func,
  children: PropTypes.node.isRequired,
};

/** @returns {?{date: ?string, clear: function}} the offer, or null outside it */
export function useOlderDayFailure() {
  return useContext(OlderDayFailureContext);
}

/**
 * The sentence to draw, or null. It shows only while the day that failed is still the one on offer and nothing is
 * being fetched: a retry, a day since loaded and a rewind all silence it.
 *
 * @param {object} offer the control's or sheet's own older-day values
 * @returns {?string} {@code Couldn't load Tue 22. Try again.}
 */
export function useOlderDayFailureLine({ loadable, loading, olderDayLabel, todayStr = null }) {
  const failed = useOlderDayFailure()?.date;
  if (!failed || !loadable || loading || dayName(failed, todayStr).label !== olderDayLabel) return null;
  return `Couldn't load ${olderDayLabel}. Try again.`;
}
