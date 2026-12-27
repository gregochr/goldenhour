import { useCallback, useEffect, useRef, useState } from 'react';
import { getWaitlist } from '../api/waitlistApi.js';
import { fetchLocations } from '../api/forecastApi.js';
import { fetchRuns } from '../api/runsApi.js';
import { useVisiblePoll } from './useVisiblePoll.js';
import { needsAttention } from '../utils/locationAdmin.js';

/** How often ManageView asks the server how many runs are in flight, so the count shows before Runs is opened. */
const LIVE_COUNT_POLL_MS = 60 * 1000;

/**
 * The three counts the Operations navigation shows (the waitlist, the locations needing attention and the runs in
 * flight), read here so they show before their tabs are opened, and replaced by each view's own report while it is.
 *
 * @param {object} inputs
 * @param {string} inputs.activeTab the tab showing
 * @param {string} inputs.initialTab the tab Operations mounted on
 * @param {{current: ?HTMLElement}} inputs.rootRef Operations' root, to know when it is hidden
 * @returns {object} {@code counts} by tab value (null is not read yet) and the three report callbacks, each stable
 */
export function useManageCounts({ activeTab, initialTab, rootRef }) {
  const [waitlistCount, setWaitlistCount] = useState(null);
  // How many runs are in flight (the server's runningCount, which follows no range or kind), for the Runs sub-tab.
  // Read here on a minute poll so the count shows before the tab is opened; the Runs view reports it on each of its
  // own refreshes while it is open.
  const [runningCount, setRunningCount] = useState(0);
  const activeTabRef = useRef(initialTab);
  useEffect(() => {
    activeTabRef.current = activeTab;
  }, [activeTab]);
  // Numbers each poll and each report of the view's own: a poll's answer is older than anything numbered since.
  const liveReports = useRef(0);
  const handleLiveCount = useCallback((count) => {
    liveReports.current += 1;
    setRunningCount(count);
  }, []);
  const liveCountLoaded = useRef(false);
  const pollLiveCount = useCallback(() => {
    // On the Runs tab the Runs view reports the count on its own refreshes: a second request would only race it.
    if (activeTabRef.current === 'runs') return;
    // The pane stays mounted, hidden, on the Map and Plan tabs: no polling there once a count is in hand.
    if (liveCountLoaded.current && rootRef.current?.closest('[hidden]')) return;
    liveReports.current += 1;
    const sentAt = liveReports.current;
    fetchRuns({ size: 1 })
      .then((page) => {
        liveCountLoaded.current = true;
        if (sentAt === liveReports.current) setRunningCount(page?.runningCount ?? 0);
      })
      .catch(() => { /* the count stays as it was */ });
  }, [rootRef]);
  useVisiblePoll(pollLiveCount, LIVE_COUNT_POLL_MS);
  // Once a view has reported its own count, the one asked for when Operations opened is older and is dropped.
  const waitlistReported = useRef(false);
  const attentionReported = useRef(false);
  const handleWaitlistCount = useCallback((count) => {
    waitlistReported.current = true;
    setWaitlistCount(count);
  }, []);
  // How many locations need attention (failing, or turned off by the failure tracking), for the Locations sub-tab.
  // Read once here so the count shows before the tab is opened; the Locations view keeps it current while it is open.
  const [attentionCount, setAttentionCount] = useState(null);
  const handleAttentionCount = useCallback((count) => {
    attentionReported.current = true;
    setAttentionCount(count);
  }, []);

  useEffect(() => {
    getWaitlist()
      .then((list) => { if (!waitlistReported.current) setWaitlistCount(list.length); })
      .catch(() => { /* badge stays hidden on failure */ });
    // On the Locations tab the view reports the count itself once it has read the list, so a second read would only
    // race it.
    if (initialTab !== 'locations') {
      fetchLocations()
        .then((list) => {
          if (!attentionReported.current) setAttentionCount(list.filter(needsAttention).length);
        })
        .catch(() => { /* badge stays hidden on failure */ });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return {
    counts: { waitlist: waitlistCount, locations: attentionCount, runs: runningCount },
    handleLiveCount,
    handleWaitlistCount,
    handleAttentionCount,
  };
}
