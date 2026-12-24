import { useEffect, useRef } from 'react';
import { isFindKey, isTypingTarget } from '../utils/findKey.js';
import { foreignDialogOpen } from '../utils/shellForeignDialog.js';

/**
 * Find's door and keys — the labelled button, ⌘K / Ctrl K, what the map pane is told and where focus goes after it
 * closes (find-and-favourites-plan.md F1). What a pick does is `useFindPicks`.
 *
 * <h2>Where it is offered</h2>
 * <p>The screen and the map view: each gives a pick its own meaning (the table in the plan), and a pick that
 * needs the screen closes the layers first, the way {@code askOpenInPlan} does (decision D6). Operations has none,
 * and Find is not offered there (the masthead is hidden under it).
 *
 * <h2>The guards</h2>
 * <p>The button refuses while a sheet layer (the Map's spot list or the area sheet) or the
 * guide's modal is up (the two-deep rule: Find is never a third layer). The key is NOT a copy of {@code /}: it takes the
 * button's guard, any dialog this shell does not own ({@code foreignDialogOpen}, which covers settings and
 * Ask's sheet), and a field the reader is typing in, and it does NOT read {@code askKeyRefused}, which
 * would take ⌘K from a LITE reader, from a dead Ask backend, from a window narrower than 1024px and from
 * a reader with a sheet open. A second press while Find is open closes it, ahead of every
 * refusal (the focus is in Find's own field by then). {@code preventDefault} only when the key acts, so
 * a refused ⌘K still reaches the browser. The listener is mounted at every width and for every role.
 *
 * <p>Call it in the shell's slot above the {@code /} key's listener: its document listener and its two effects run
 * there.
 *
 * @param {object} input
 * @param {?string} input.searchSeed from `useFindState`
 * @param {function} input.setSearchSeed
 * @param {boolean} input.findOffered
 * @param {boolean} input.stackedOverLayer a sheet layer is up
 * @param {boolean} input.guideModal
 * @param {function} input.setLensPopover opening Find closes the phone lens's popover
 * @param {{current: ?Element}} input.shellRef
 * @param {boolean} input.mapOpen
 * @param {?function} input.onFindOpenChange
 * @param {?object} input.sheetCard with {@code areaSheet}: a dialog a pick left standing. The card the list shows, never
 *   its key: the key outlives the list when the window leaves the forecast
 * @param {?object} input.areaSheet
 * @returns {function(): void} opens Find, refusing where the button must
 */
export default function useFindKeys({
  searchSeed, setSearchSeed, findOffered, stackedOverLayer, guideModal, setLensPopover, shellRef, mapOpen,
  onFindOpenChange, sheetCard, areaSheet,
}) {
  // The Find button the reader came through: the view's own while it is open (the masthead's is inert behind it).
  const findNode = () => shellRef.current?.querySelector(
    mapOpen ? '[data-testid="map-screen-find"]' : '[data-testid="window-first-search"]',
  ) ?? null;
  const openFind = () => {
    if (!findOffered || stackedOverLayer || guideModal) return;
    setLensPopover(null);
    setSearchSeed('');
  };
  useEffect(() => {
    const onKeyDown = (event) => {
      if (!isFindKey(event)) return;
      // Held keys repeat: a long press must not open Find and close it again, or reopen it on a held chord.
      if (event.repeat) return;
      if (searchSeed != null) {
        // The guide's modal stacked over Find owns the key: closing the dialog under it would strand the guide.
        if (guideModal) return;
        event.preventDefault();
        setSearchSeed(null);
        return;
      }
      if (!findOffered || stackedOverLayer || guideModal) return;
      if (foreignDialogOpen(shellRef.current)) return;
      if (isTypingTarget(event.target)) return;
      event.preventDefault();
      setSearchSeed('');
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [searchSeed, setSearchSeed, findOffered, stackedOverLayer, guideModal, shellRef]);
  // The Map pane closes its own menus while Find is up: the Filters and Regions popovers and the phone's peek
  // sections are not dialogs, so Find's modal does not take them down, and one left open would sit under the
  // callout a pick is about to open.
  useEffect(() => { onFindOpenChange?.(searchSeed != null); }, [searchSeed, onFindOpenChange]);
  // Focus, when Find closes with nobody holding it: a ⌘K open has no focused trigger (and Safari and Firefox on
  // macOS do not focus a button on a click), so `Modal`'s own restore has nowhere to go. It goes back to the Find
  // button, unless a pick left a dialog standing, which holds focus itself.
  const findWasOpen = useRef(false);
  useEffect(() => {
    const was = findWasOpen.current;
    findWasOpen.current = searchSeed != null;
    if (!was || searchSeed != null) return;
    if (sheetCard != null || areaSheet != null) return;
    const focused = document.activeElement;
    if (focused && focused !== document.body && focused !== document.documentElement) return;
    findNode()?.focus({ preventScroll: true });
    // Closed-over `findNode` reads the ref only; the open flag is the trigger.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchSeed]);
  return openFind;
}
