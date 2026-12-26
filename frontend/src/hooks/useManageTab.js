import { useEffect, useState } from 'react';
import { GROUPS, groupOfTab } from '../components/manage/manageTabs.js';
import useSettledPress from './useSettledPress.js';
import { isSettled } from '../utils/dialogHistory.js';
import followAddress from '../utils/followAddress.js';

/**
 * Rewrites an old Runs hash to its new home, in place and without a history entry (runs-redesign-plan.md §4):
 * {@code #manage/metrics[/…][?…]} is now {@code #manage/runs[/…][?…]} (the Job Runs tab became Runs), and
 * {@code #manage/pipelineruns[/{id}][?…]} is now {@code #manage/runs[/cycle/{id}][?…]} (Pipeline Runs folded into
 * it; a non-numeric id names no cycle). It lives in
 * {@link manageTabFromHash} so mount and {@code hashchange} both see it, and runs before any child reads the hash.
 * {@code replaceState} fires no {@code hashchange}, so callers set their state directly.
 */
function redirectOldRunsHash() {
  const hash = window.location.hash;
  const metrics = /^#manage\/metrics(?=$|[/?])(.*)$/.exec(hash);
  if (metrics) {
    window.history.replaceState(window.history.state, '', `#manage/runs${metrics[1]}`);
    return true;
  }
  const pipeline = /^#manage\/pipelineruns(?=$|[/?])([^?]*)(\?.*)?$/.exec(hash);
  if (!pipeline) return false;
  const id = /^\/(\d+)\/?$/.exec(pipeline[1])?.[1];
  window.history.replaceState(window.history.state, '', `#manage/runs${id ? `/cycle/${id}` : ''}${pipeline[2] ?? ''}`);
  return true;
}

/**
 * Resolve group and tab from the current hash ("manage/skyeval", "manage/waitlist/12"), or null when it is not
 * {@code manage/<known tab>}. A hash that is not a Manage tab (a one-time token the app strips, another area's
 * fragment) must never move the tabs.
 */
function manageTabFromHash() {
  redirectOldRunsHash();
  const parts = window.location.hash.replace('#', '').split('/');
  if (parts[0] !== 'manage' || !parts[1]) return null;
  // A cross-tab link may carry a query (`manage/locations?region=3`); the tab is what precedes it.
  const tab = parts[1].split('?')[0];
  const group = groupOfTab(tab);
  return group ? { group: group.value, tab } : null;
}

/** The landing group and tab: the hash's, or Runs. */
function parseHash() {
  return manageTabFromHash() ?? { group: 'runs', tab: 'runs' };
}

/**
 * The Operations group and tab, started from the hash and written back to it when chosen. The hash is parsed on
 * every render, not only the first, so an old Runs address is rewritten before any child reads it.
 * {@link useFollowManageHash} takes the two setters to follow the hash afterwards.
 *
 * @returns {object} the chosen group and tab, the tab this render's hash names ({@code initialTab}; only the mount
 *   effect of {@code useManageCounts} uses it, so it sees the first render's), the three ways to choose and the two
 *   raw setters
 */
export function useManageTab() {
  const initial = parseHash();
  const [activeGroup, setActiveGroup] = useState(initial.group);
  const [activeTab, setActiveTabState] = useState(initial.tab);

  const press = useSettledPress();

  /**
   * Show a group and tab and sync the tab to the URL hash. One press: straight after a closed dialog all three wait
   * for the history together ({@code useSettledPress}), so the bar is never left half changed.
   */
  const show = (group, tab) => press(() => {
    setActiveGroup(group);
    setActiveTabState(tab);
    // Intentional browser navigation side effect in an event handler: sync the
    // selected tab to the URL hash so it survives reloads and back/forward.
    window.location.hash = `manage/${tab}`;
  });

  /** A sub-tab, or a tab from the sidebar or the menu. */
  const setActiveTab = (tab) => show(groupOfTab(tab).value, tab);

  function handleGroupChange(groupValue) {
    const group = GROUPS.find((g) => g.value === groupValue);
    show(groupValue, group.tabs[0].value);
  }

  return {
    initialTab: initial.tab,
    activeGroup,
    activeTab,
    setActiveTab,
    handleGroupChange,
    handleSelectTab: setActiveTab,
    setActiveGroup,
    setActiveTabState,
  };
}

/**
 * Follows the hash while Operations is mounted. A cross-tab link (Full tide stats, Open in Locations, Show them) sets
 * `#manage/{tab}[/{id}]`, so follow it. State is set DIRECTLY, never through `setActiveTab`: that rewrites the
 * hash to `manage/{tab}` and would strip the `/{id}` the tab's own `useHashSelection` reads. A hash that is not
 * `manage/<known tab>` is ignored (it never falls back to Pipeline Runs).
 *
 * @param {function} setActiveGroup the group's state setter
 * @param {function} setActiveTabState the tab's state setter
 */
export function useFollowManageHash(setActiveGroup, setActiveTabState) {
  // The hash as first rendered, so that a move made before the listening starts is still followed.
  const [seenHash] = useState(() => window.location.hash);
  useEffect(() => {
    const onHashChange = () => {
      const redirected = redirectOldRunsHash();
      const target = manageTabFromHash();
      if (!target) return;
      setActiveGroup(target.group);
      setActiveTabState(target.tab);
      // `replaceState` fires no hashchange, and the Runs view (listening before this handler) has just read the old
      // address as no selection. Tell it the address it now has.
      if (redirected) window.dispatchEvent(new HashChangeEvent('hashchange'));
    };
    return followAddress(seenHash, onHashChange);
  }, [setActiveGroup, setActiveTabState, seenHash]);
}

/**
 * A link to another tab stays a real link. Only while the history is still settling after a closed dialog is a plain
 * click held back and written afterwards; a modified or middle click is the browser's, as ever.
 *
 * @param {{current: HTMLElement|null}} rootRef Operations' root, whose {@code #manage} links are held
 */
export function useHeldManageLinks(rootRef) {
  const press = useSettledPress();
  useEffect(() => {
    const root = rootRef.current;
    const onClick = (event) => {
      if (event.defaultPrevented || event.button !== 0) return;
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const href = event.target.closest('a[href^="#manage"]')?.getAttribute('href');
      if (!href || isSettled()) return;
      event.preventDefault();
      press(() => { window.location.hash = href; });
    };
    root.addEventListener('click', onClick);
    return () => root.removeEventListener('click', onClick);
  }, [rootRef, press]);
}
