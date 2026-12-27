import { useCallback, useEffect, useState } from 'react';
import { ukDateStr } from '../utils/mapDates.js';
import { DEFAULT_MEASURE, readRunsQuery, writeRunsQuery } from '../utils/runsQuery.js';
import useSettledPress from './useSettledPress.js';
import followAddress from '../utils/followAddress.js';

/** The keys of the address's query, for telling whether it moved. */
const QUERY_KEYS = ['view', 'date', 'filter', 'range', 'type', 'measure'];

/**
 * The Runs view's state in the address: the view, the Day's date and filter, and the Cost and Timing parameters,
 * followed when the address moves and written back when the reader changes one.
 *
 * <p>The reader's changes are presses ({@link useSettledPress}): straight after a dialog closes they wait for the
 * history. {@code handleDateChange} is the view's own correction of a date (the Day's clamp) and is made at once;
 * the reader's date goes through {@code handleDatePress}.
 *
 * @returns {{query: object, handleDateChange: Function, handleDatePress: Function, handleViewChange: Function,
 *   handleParams: Function, handleOpenDay: Function, handleFilterChange: Function}}
 */
export default function useRunsAddress() {
  // The view, the Day's date and its filter ride the hash query (F4); one helper reads and writes them.
  const [query, setQuery] = useState(readRunsQuery);
  // The hash as first rendered, so that a move made before the listening starts is still followed.
  const [seenHash] = useState(() => window.location.hash);
  // The address can move under the view: Back after a panel, an inbound link while mounted. Re-read it then (our
  // own writes use replaceState and fire neither event).
  useEffect(() => {
    const onAddressChange = () => {
      const [area, tab] = window.location.hash.replace('#', '').split('?')[0].split('/');
      if (area !== 'manage' || tab !== 'runs') return;
      const next = readRunsQuery();
      setQuery((prev) => (QUERY_KEYS.every((key) => prev[key] === next[key]) ? prev : next));
    };
    return followAddress(seenHash, onAddressChange, ['hashchange', 'popstate']);
  }, [seenHash]);
  const handleDateChange = useCallback((date) => {
    setQuery((q) => ({ ...q, date }));
    writeRunsQuery({ date });
  }, []);
  const press = useSettledPress();
  const handleDatePress = useCallback((date) => press(() => handleDateChange(date)), [handleDateChange, press]);
  const handleViewChange = useCallback((view) => press(() => {
    // The Cost and Timing parameters mean different things in each view, so a change of view clears them.
    setQuery((q) => ({ ...q, view, range: null, type: null, measure: DEFAULT_MEASURE }));
    writeRunsQuery({ view, range: null, type: null, measure: null });
  }), [press]);
  const handleParams = useCallback((patch) => press(() => {
    setQuery((q) => ({ ...q, ...patch }));
    writeRunsQuery(patch);
  }), [press]);
  // A day clicked in the Cost chart or the Timing scatter opens in the Day view (a day that is today is "today").
  const handleOpenDay = useCallback((date) => press(() => {
    const target = date >= ukDateStr(new Date()) ? null : date;
    setQuery((q) => ({ ...q, view: 'day', date: target, filter: 'all', range: null, type: null, measure: DEFAULT_MEASURE }));
    writeRunsQuery({ view: 'day', date: target, filter: 'all', range: null, type: null, measure: null });
  }), [press]);
  const handleFilterChange = useCallback((filter) => press(() => {
    setQuery((q) => ({ ...q, filter }));
    writeRunsQuery({ filter });
  }), [press]);
  return {
    query, handleDateChange, handleDatePress, handleViewChange, handleParams, handleOpenDay, handleFilterChange,
  };
}
