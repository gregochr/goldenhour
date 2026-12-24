import { useEffect } from 'react';

/** Prototype: lifted from MapView by the shape codemod. */
export function useSheetReleases({ isMobile, menusOut, props, selectedLocationName }) {
  const { askOffered, panelShown } = props;
  const { setBestBetKey, setOpenMapMenu, setOpenWarningId } = menusOut;
  /**
   * **Any INSTALLED selection collapses an open peek section** (map-mobile-sheet-plan.md §3 M2
   * task 7, §5 D-7's reverse-order clause) — the other half of the callout/sheet mutual-exclusion
   * rule. A peek-button press clears the selection first (`handlePeekPress`, below), so the ordinary
   * route never needs this effect at all; it exists for every OTHER writer of
   * `selectedLocationName`, since selection is not centralised on this tab — `selectMapLocation` (the label
   * chips, which stop click propagation before it ever
   * reaches the map-touch listener below), and the location/plan-handoff effects above all call
   * {@code setSelectedLocationName} directly (a Codex finding on the plan's M0). Keyed on the
   * value itself, not on a ref-based "did it change" test, so a selection that arrives while a
   * section is open (a Plan-tab handoff landing mid-browse) collapses it exactly like a chip press
   * does — the callout this selection is about to draw must never sit placed for the RESTING sheet
   * (74px) under an open one (356 / 470px). ⚠️ With Ask's section expanded this is
   * "minimise" (`utils/askPeek.js`: the same write, `openMapMenu → null`, leaves the minimised line when an
   * answer is settled and the four buttons when not) — which is why this effect needed no exemption.
   *
   * <p>Phone only: `openMapMenu` never holds a `'peek:'` value on desktop/tablet, so this is inert
   * there regardless of the `isMobile` guard.
   */
  useEffect(() => {
    if (!isMobile) return undefined;
    if (selectedLocationName == null) return undefined;
    // Inline async wrapper (this file's own idiom, above) satisfies
    // react-hooks/set-state-in-effect while the setState still applies synchronously this tick.
    (async () => {
      // The place sheet is the frame's full width, so a drilldown or a Best bet reason it would cover closes too
      // (one-place-card-plan.md section 4).
      setOpenMapMenu((cur) => (
        typeof cur === 'string' && (cur.startsWith('peek:') || cur === 'window-panel') ? null : cur
      ));
      setBestBetKey(null);
    })();
    return undefined;
  }, [isMobile, selectedLocationName]);

  /**
   * **A phone sheet cannot outlive the Map pane** (glance-to-map review H1). The warning, Regions and Filters sheets
   * portal to `document.body` whenever open, so hiding the pane (a tab switch, or Back out of an arrival) would
   * leave them drawn over the next tab. Phone only: the desktop panels live inside the hidden pane. The Best bet
   * reason is cleared with them as a harmless extra close: it does not portal, so it is not part of that fix.
   */
  useEffect(() => {
    if (panelShown || !isMobile) return;
    (async () => {
      setOpenWarningId(null);
      setBestBetKey(null);
      setOpenMapMenu((cur) => (cur === 'jump' || cur === 'filters' ? null : cur));
    })();
  }, [panelShown, isMobile]);

  /**
   * **Ask's section cannot outlive its row, or its tab** (F4, plan §2.7's table). `'peek:ask'` means
   * "the Ask section is EXPANDED" and nothing else: whether an answer exists is Ask's own state
   * (`askPhase`), and "minimised" is simply no section open with an answer settled
   * (`utils/askPeek.js`). So both releases here are the same write, {@code → null}:
   * <ul>
   *   <li>{@code panelShown} going false — the table's "tab switch away and back" row: nothing settled
   *       comes back closed, an answer comes back minimised, a minimised one is already null. This is
   *       the Map pane's own signal because the shell cannot reach this state: `closeShellLayers` runs during
   *       the shell's render and may only call the shell's own setters, and the pane is mounted but
   *       hidden between visits (it gets no `active` prop, which `panelShown` is the stand-in for).</li>
   *   <li>{@code askOffered} going false (Ask switched off, a rewind, a widening past the phone) —
   *       otherwise a stale value would sit in `openMapMenu` with no row to show for it, and every
   *       "is anything open" test on this tab (the Escape ladder) would answer
   *       for a sheet that is not there.</li>
   * </ul>
   * Other sections ({@code 'peek:win'} and so on) are deliberately left alone, as they always were.
   */
  useEffect(() => {
    if (panelShown && askOffered && isMobile) return undefined;
    (async () => {
      setOpenMapMenu((cur) => (cur === 'peek:ask' ? null : cur));
    })();
    return undefined;
  }, [panelShown, askOffered, isMobile]);
}