import {
  useLayoutEffect, useMemo, useRef, useState,
} from 'react';
import { entryViewsOf, selectedEntryIdOf } from './furtherAheadModel.js';
import { useIsDesktop } from '../hooks/useIsDesktop.js';

/**
 * The desktop detail selection (Fell F5h, D12): the reader's own pick while that row is still drawn, else the first
 * watched row, else the first. A pick is a plain state write, so it moves no focus.
 *
 * @param {Array} monthGroups the month groups as drawn
 * @param {function} watchedKeysOf entry to its watch keys
 * @returns {{selectedId: ?string, select: function}} the selected entry's id and the setter a row press calls
 */
export function useDetailSelection(monthGroups, watchedKeysOf) {
  const [pickedId, setPickedId] = useState(null);
  const selectedId = useMemo(
    () => selectedEntryIdOf(monthGroups, watchedKeysOf, pickedId),
    [monthGroups, watchedKeysOf, pickedId],
  );
  return { selectedId, select: setPickedId };
}

/** The entry row's button for an entry id, in whichever layout is drawn. */
function rowOfEntry(section, entryId) {
  return [...section.querySelectorAll('[data-entry-id]')]
    .find((node) => node.getAttribute('data-entry-id') === entryId && node.matches('[data-testid="coming-up-entry"]'))
    ?.querySelector('[data-testid="coming-up-row"]') ?? null;
}

/**
 * Keeps focus on the thing the reader was on when the detail swaps under it: a watch loading, a refresh that removes the
 * entry, or the 1023 to 1024 px flip, each of which unmounts the focused node and would drop focus to the page. Focus
 * inside the detail goes to the new detail's heading, and focus on a row or in an opened phone row goes to that entry's
 * row in the layout now drawn. A focus the reader moved elsewhere (a blur onto a node that is still in the page) forgets it.
 *
 * @param {object} sectionRef ref to the Further ahead section element
 * @param {boolean} split whether the desktop layout is drawn
 * @returns {{onFocusCapture: function, onBlurCapture: function}} handlers for the list and detail wrapper
 */
export function useFocusKeep(sectionRef, split) {
  const memo = useRef(null);
  const onFocusCapture = (event) => {
    const node = event.target.closest?.('[data-entry-id]');
    memo.current = node ? {
      entryId: node.getAttribute('data-entry-id'),
      inDetail: Boolean(event.target.closest('[data-testid="further-ahead-detail"]')),
    } : null;
  };
  const onBlurCapture = (event) => { if (event.target.isConnected) memo.current = null; };
  useLayoutEffect(() => {
    const remembered = memo.current;
    // A node removed under focus leaves the page itself as the active element; anything else is where the reader is.
    if (!remembered || document.activeElement !== document.body) return;
    memo.current = null;
    const section = sectionRef.current;
    const title = section.querySelector('[data-testid="further-ahead-detail-title"]');
    const row = rowOfEntry(section, remembered.entryId);
    (split && remembered.inDetail ? title : row ?? title)?.focus({ preventScroll: true });
  });
  return { onFocusCapture, onBlurCapture };
}

/**
 * Everything the layout needs of Further ahead beyond the list itself (Fell F5h): whether the screen is wide enough for
 * the list and detail side by side, the selection and the selected entry.
 *
 * @param {object} view the view steps (monthGroups, watchedKeysOf)
 * @param {object} sectionRef ref to the section element
 * @returns {{split: boolean, selection: object, selected: (object|undefined), focusKeep: object}} the layout state
 */
export default function useFurtherAheadLayout(view, sectionRef) {
  const split = useIsDesktop();
  const selection = useDetailSelection(view.monthGroups, view.watchedKeysOf);
  const focusKeep = useFocusKeep(sectionRef, split);
  const selected = split && selection.selectedId
    ? entryViewsOf(view.monthGroups).find((entry) => entry.id === selection.selectedId)
    : null;
  return {
    split, selection, selected, focusKeep,
  };
}
