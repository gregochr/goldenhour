import {
  createContext, useCallback, useContext, useMemo, useState,
} from 'react';

/**
 * What the shell offers between Ask's docked column and the Map's place panel (docs/engineering/map-place-panel-plan.md
 * section 3, K5, and section 6 #15 to #24). Null outside the shell: a {@code MapView} rendered on its own, and every
 * surface that is not the dock, draws exactly what it always did.
 *
 * <ul>
 *   <li>{@code node}: the DOM node of the dock's place slot (a layer over the dock's body, below Ask's header), or null
 *       while there is no dock, the dock is still its lazy fallback, or the docked guide holds its column. The place
 *       panel stacks over Ask only while this is set; otherwise it docks at the map's edge.</li>
 *   <li>{@code dockShown}, {@code band}: whether the dock is on screen and which band it is ({@code 'desktop'} 360px,
 *       {@code 'wide'} 380px), for the side-by-side decision.</li>
 *   <li>{@code publishNode}: the dock's callback ref for its slot.</li>
 *   <li>{@code cover}: a tiny store holding "a panel stands over the dock's body", which {@code AskDock} reads to make
 *       the body {@code inert} and {@code aria-hidden}. A store, not shell state, so covering Ask never re-renders the
 *       shell, and a synchronous one, so the body is inert in the very commit the panel mounts in.</li>
 *   <li>{@code backRef}: where the Map registers "Back to Ask" while a panel is stacked (null otherwise), for the shell's
 *       {@code /} and masthead field.</li>
 *   <li>{@code pickRef}: where the Map registers how a pick card opens its place while the Map is open beside the dock
 *       (null otherwise: a card then only chooses the pick, as it always did).</li>
 *   <li>{@code placeOpenRef}: whether the Map has a place selected, so a dock that mounts over one mounts quietly.</li>
 * </ul>
 */
export const AskPlaceSlotContext = createContext(null);

/** @returns {?object} the shell's offer, or null outside it */
export function useAskPlaceSlot() {
  return useContext(AskPlaceSlotContext);
}

/**
 * A synchronous boolean store, for {@code useSyncExternalStore}.
 *
 * @returns {{get: function(): boolean, set: function(boolean): void, subscribe: function(function(): void): function(): void}}
 */
export function createCoverStore() {
  let value = false;
  const listeners = new Set();
  return {
    get: () => value,
    set: (next) => {
      if (next === value) return;
      value = next;
      listeners.forEach((listener) => listener());
    },
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

/**
 * Builds the value {@link AskPlaceSlotContext} offers. A hook rather than a provider component because the shell itself
 * reads the registered refs ({@code /} and the masthead field do "Back to Ask" through {@code backRef}), and the shell
 * is the component that renders the provider.
 *
 * @param {object} args
 * @param {boolean} args.dockShown the Ask dock is on screen (not hidden by the docked guide)
 * @param {'phone'|'tablet'|'desktop'|'wide'} args.band
 * @returns {object} the context value
 */
export function useAskPlaceSlotOffer({ dockShown, band }) {
  const [node, setNode] = useState(null);
  const [cover] = useState(createCoverStore);
  const [refs] = useState(() => ({ back: { current: null }, pick: { current: null }, placeOpen: { current: false } }));
  const publishNode = useCallback((el) => setNode(el), []);
  return useMemo(() => ({
    node: dockShown ? node : null,
    dockShown,
    band,
    publishNode,
    cover,
    backRef: refs.back,
    pickRef: refs.pick,
    placeOpenRef: refs.placeOpen,
  }), [node, dockShown, band, publishNode, cover, refs]);
}
