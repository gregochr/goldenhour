import { useEffect, useState, useSyncExternalStore } from 'react';
import { useMapScreen } from '../context/MapScreenContext.jsx';
import { foreignModalOver, mutationsMayChangeForeignModal } from '../utils/mapForeignModal.js';

/**
 * Subscribes to everything that can change whether this page is the one in front of the reader:
 * the document's visibility (a background browser tab) and the window's focus (another app raised
 * over a still-visible window). Module-level, so `useSyncExternalStore` sees one stable subscribe
 * and never resubscribes on a render.
 */
function subscribePagePresence(onChange) {
  document.addEventListener('visibilitychange', onChange);
  window.addEventListener('focus', onChange);
  window.addEventListener('blur', onChange);
  return () => {
    document.removeEventListener('visibilitychange', onChange);
    window.removeEventListener('focus', onChange);
    window.removeEventListener('blur', onChange);
  };
}

/** Whether this page is in front of the reader: its document visible, and its window focused. */
function isPageInFront() {
  return document.visibilityState === 'visible' && document.hasFocus();
}

/**
 * Subscribes to a foreign dialog mounting, unmounting, or toggling `aria-modal` anywhere in the
 * document — a `MutationObserver` on `document.body`'s whole subtree, because a dialog foreign to
 * this pane never arrives as this component's own descendant: `BottomSheet` portals straight to the
 * body, and `UserSettingsModal` is a plain sibling of the shell, high above this pane, in `App`. The
 * `attributes`/`attributeFilter` half catches the OTHER way a dialog changes without an add or a
 * remove: `Modal`'s `stacked` prop drops a covered dialog's `aria-modal` rather than unmounting it
 * (`Modal.jsx`), so a dialog stacking over — or coming out from under — another has to be seen too.
 * Module-level, so `useSyncExternalStore` sees one stable subscribe and never resubscribes on a
 * render, exactly like {@link subscribePagePresence} above.
 *
 * <p>The subtree stays (`Modal` renders inline in `#root`; the `stacked` toggle needs `attributes`
 * with `subtree`), but the callback filters (performance review F22): Leaflet's tile and pane churn,
 * and any child-list change that neither adds nor removes a dialog, never reaches
 * {@code onChange}, so React never re-asks {@link foreignModalOver} for them.
 */
function subscribeForeignModalDom(onChange) {
  if (typeof MutationObserver === 'undefined') return () => {};
  const observer = new MutationObserver((records) => {
    if (mutationsMayChangeForeignModal(records)) onChange();
  });
  observer.observe(document.body, {
    childList: true, subtree: true, attributes: true, attributeFilter: ['aria-modal'],
  });
  return () => observer.disconnect();
}

/**
 * Whether nothing stands between the reader and the Map pane: the page in front, and no foreign dialog over the
 * pane while the map view is open. The other half of {@code paneVisible}, {@code panelShown}, is
 * {@link usePaneBox}'s.
 *
 * <p>A dialog over the pane counts only while the map view is open: {@code panelShown} is reported by an observer a
 * frame later than the view's own state, so a dialog on the screen must not count against a view that has gone.
 *
 * @param {{current: ?HTMLElement}} wrapRef the pane's wrapper, the line a dialog must be inside of to be its own
 * @returns {boolean}
 */
export function usePaneInFront(wrapRef) {
  /**
   * Whether the page is the one in front of the reader — its document visible AND its window
   * focused ({@link isPageInFront}), kept current by {@link subscribePagePresence}. The other half of
   * `paneVisible`, because the panel keeps its box through both kinds of absence and the observer
   * reports nothing. ⚠️ `useSyncExternalStore`, not a `useState` read at render plus a listener added
   * in an effect (the first cut, review R3): this pane is `lazy()` behind a Suspense fallback, whose
   * commit React can hold back for a moment, and a change in that gap reached no listener. The store
   * reads the page again once it has subscribed.
   */
  const pageInFront = useSyncExternalStore(subscribePagePresence, isPageInFront);
  /**
   * Whether a dialog FOREIGN to this pane — outside {@code wrapRef.current} — is open anywhere in
   * the document: a dialog opened over the map (Find, settings). The fourth layer {@code paneVisible}'s own doc named as a residual
   * when #850 closed the third (the document and the window's focus): neither dialog leaves this
   * tab, and neither is `inert` behind (O-20 stands on arms A and B), so a failure filling the
   * region while one is open sits behind a dialog the reader is actually looking at — and WebKit is
   * understood to drop everything outside a visible `aria-modal` dialog from the accessibility tree
   * altogether, so a screen reader following that rule would never reach the region at all, only to
   * find it already full, unannounced, once the dialog closes.
   *
   * <p>Read through {@link foreignModalOver} — the SAME predicate every Escape rule and the
   * outside-press channel on this tab already use (`utils/mapForeignModal.js`'s own doc: "the
   * dismissal rules on this tab must never disagree") — against {@code wrapRef.current} rather than
   * `MapView`'s own `mapPaneRef`: this pane's wrapper contains everything `MapView` renders (neither
   * ever renders `aria-modal` inline — `mapForeignModal.js` verifies that by grep, not citation), and
   * it exists whether or not `MapView` itself has mounted anything yet.
   *
   * <p>A `MutationObserver` ({@link subscribeForeignModalDom}), not a React-state-and-effect pair,
   * for the identical reason {@link pageInFront} is one: it fires on the actual DOM write, wherever
   * in the tree a portalled or plain-sibling dialog lands, not on whichever render React gets around
   * to next — the same lazy-Suspense-commit-gap class of race a state-plus-effect pair already lost
   * once on this file's own `pageInFront`.
   */
  const foreignModalOverPane = useSyncExternalStore(
    subscribeForeignModalDom, () => foreignModalOver(wrapRef.current),
  );
  const viewOpen = useMapScreen()?.open ?? true;
  return pageInFront && !(viewOpen && foreignModalOverPane);
}

/**
 * Watches the pane's own box: whether the shell is showing its panel, and a nonce that moves each time the box is
 * real again, which is when Leaflet must re-measure.
 *
 * @param {{current: ?HTMLElement}} wrapRef the pane's wrapper
 * @returns {{resizeNonce: number, panelShown: boolean}}
 */
export function usePaneBox(wrapRef) {
  const [resizeNonce, setResizeNonce] = useState(0);
  /**
   * Whether the shell is showing this pane's panel — false while it hides the panel between visits,
   * read off the same observation as `resizeNonce` (the hide reports a 0×0 box). Starts true: the
   * shell mounts this pane's contents only when its tab is first selected. Half of `paneVisible`.
   */
  const [panelShown, setPanelShown] = useState(true);

  useEffect(() => {
    const el = wrapRef.current;
    // Guarded because an environment may not have one, and the map is then left exactly as it
    // behaved before this pane existed. (Not jsdom, despite the obvious guess: `test/setup.js`
    // installs a global stub for Recharts, so the suite has to DELETE it to exercise this branch.)
    if (!el || typeof ResizeObserver === 'undefined') return undefined;
    // `invalidateSize` does not change the container's own box, so this cannot feed itself.
    //
    // ⚠️ The ZERO box is skipped, and that is not an optimisation. Hiding the panel sets
    // `display: none`, which fires an observation at 0×0 — and `invalidateSize` against a 0×0
    // container makes Leaflet cache that size and prune its tiles, so the map the reader comes back
    // to is blank until the next tick corrects it. Ignoring the hide leaves Leaflet's state intact,
    // and the reveal is then a genuine no-op when nothing actually moved.
    //
    // The same zero box is also what `panelShown` reads, for the map's status region: see
    // `paneVisible`.
    const ro = new ResizeObserver(() => {
      const { width, height } = el.getBoundingClientRect();
      const shown = !(width === 0 && height === 0);
      setPanelShown(shown);
      if (!shown) return;
      setResizeNonce((n) => n + 1);
    });
    ro.observe(el);
    return () => ro.disconnect();
    // A ref object never changes identity: listed for the rules, not to re-run.
  }, [wrapRef]);

  return { resizeNonce, panelShown };
}
