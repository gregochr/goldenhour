import { useCallback, useEffect, useState } from 'react';
import { isSchedulerHash, readSchedulerQuery, writeSchedulerQuery } from '../utils/schedulerQuery.js';
import { dayInRange, dayWord as wordForDay } from '../utils/schedulerDay.js';
import { ukDateStr } from '../utils/mapDates.js';
import useSettledPress from './useSettledPress.js';
import followAddress from '../utils/followAddress.js';

/**
 * The Day tab's sub-label for the date in the address: "Today" with none, or one outside the reach of the navigation
 * (which the tab replaces with today), else the date's word ("Tomorrow", "Fri 30 Oct"). The real clock (R-D7).
 */
function dayWordFromHash() {
  const date = readSchedulerQuery().date;
  const today = ukDateStr(new Date());
  return date != null && date !== today && dayInRange(date, today) ? wordForDay(date, today) : 'Today';
}

/**
 * Which Scheduler tab is open, and the word beside the Day tab, both following the address.
 *
 * @returns {object} {@code {view, changeView, dayWord, setDayWord}}; {@code changeView} also writes the address, and
 *   {@code setDayWord} is for the mounted Day tab, which knows the served day
 */
export default function useSchedulerTab() {
  const [view, setView] = useState(() => readSchedulerQuery().view);
  const [dayWord, setDayWord] = useState(dayWordFromHash);
  // The hash as first rendered, so that a move made before the listening starts is still followed.
  const [seenHash] = useState(() => window.location.hash);

  // Back, Forward or a pasted link can change the tab in the address; follow it (only for this tab's own addresses).
  useEffect(() => {
    const onHashChange = () => {
      if (!isSchedulerHash()) return;
      setView(readSchedulerQuery().view);
      setDayWord(dayWordFromHash());
    };
    return followAddress(seenHash, onHashChange);
  }, [seenHash]);

  // A press: straight after a closed dialog it waits for the history ({@code useSettledPress}).
  const press = useSettledPress();
  const changeView = useCallback((next) => press(() => {
    setView(next);
    writeSchedulerQuery({ view: next });
  }), [press]);

  return { view, changeView, dayWord, setDayWord };
}
