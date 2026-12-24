import { useCallback, useRef, useState } from 'react';

/** Prototype: lifted from MapView by the shape codemod. */
export function useMapMenuState() {
  /**
   * Which of the map tab's own popovers is open — map-tab-v2-plan.md §3 P7's exclusivity
   * rule ("opening one popover closes the others"). `'window'`, `'filters'`, `'legend'` (P10) and
   * `'jump'` (P11, the Regions jump list) are the four today, all on this ONE switch rather than a
   * separate state variable each.
   */
  const [openMapMenu, setOpenMapMenu] = useState(null);
  /**
   * The two "why" layers under the top-left group: the Met Office warning open in place under its row (by its served
   * id; map-warning-row-plan.md M2) and the Best bet reason panel (by the window card's key, so it closes when the
   * window moves). Exclusive with each other and with every menu in {@code openMapMenu}: opening one closes the rest,
   * and a menu opening lets them go (the render-time adjustment below), so one Escape takes exactly one layer. A
   * warning the next poll withdraws simply stops matching and its region prints nothing. The openers are kept so a
   * close can hand focus back to the button that opened it.
   */
  const [openWarningId, setOpenWarningId] = useState(null);
  const [bestBetKey, setBestBetKey] = useState(null);
  /**
   * The warning lens (weather-warnings-plan.md section 16.6, WW3): the one Met Office warning whose places are picked out
   * on the map, as {@code {warningId, regionId, pending, targetId?, doorNonce?}}, or null. Its OWN state: never
   * {@code focusLensNames} (that lens narrows the heat field, unhides stand-down and unrated places, and is Find's),
   * and not a dialog (no Back layer, no url form, so one Back closes the map and the lens together). {@code pending}
   * holds the entry (the window step and the camera fit) until the window the warning applies to is on screen.
   */
  const [warnFilter, setWarnFilter] = useState(null);
  // Focus moves to the strip once, on the press that turned the lens on from the warning row.
  const warnFocusRef = useRef(false);
  const warnStripRef = useRef(null);
  const warningOpenerRef = useRef(null);
  const bestBetOpenerRef = useRef(null);
  if (openMapMenu != null && (openWarningId != null || bestBetKey != null)) {
    setOpenWarningId(null);
    setBestBetKey(null);
  }
  const toggleWarning = useCallback((id, opener) => {
    setOpenMapMenu(null);
    setBestBetKey(null);
    warningOpenerRef.current = opener ?? null;
    setOpenWarningId((cur) => (cur === id ? null : id));
  }, []);

  return {
    bestBetKey, bestBetOpenerRef, openMapMenu, openWarningId, setBestBetKey, setOpenMapMenu, setOpenWarningId,
    setWarnFilter, toggleWarning, warnFilter, warnFocusRef, warnStripRef, warningOpenerRef,
  };
}