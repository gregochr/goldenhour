import { useCallback, useEffect, useRef, useState } from 'react';
import { useMediaQuery } from './useMediaQuery.js';
import { COMPACT_QUERY } from '../utils/phoneLayout.js';
import { focusPill } from '../utils/focusPill.js';
import { foreignModalOver } from '../utils/mapForeignModal.js';
import { paneIsOffScreen } from '../utils/paneIsOffScreen.js';

/**
 * The map's menus and panels: which one is open, and the buttons focus goes back to. Called where `MapView`'s menu
 * switch always was, above `useMapScope`, which takes `setOpenMapMenu`.
 */
export function useMapDialogs() {
  /**
   * Which of the map tab's own popovers is open — map-tab-v2-plan.md §3 P7's exclusivity
   * rule ("opening one popover closes the others"). `'window'`, `'filters'`, `'legend'` (P10) and
   * `'jump'` (P11, the Regions jump list) are the four today, all on this ONE switch rather than a
   * separate state variable each.
   */
  const [openMapMenu, setOpenMapMenu] = useState(null);
  /**
   * The two "why" layers under the top-left group: the Met Office warning's popover under its chip (by its served
   * id; weather-warnings-plan.md section 18.2) and the Best bet reason panel (by the window card's key, so it closes when the
   * window moves). Exclusive with each other and with every menu in {@code openMapMenu}: opening one closes the rest,
   * and a menu opening lets them go (the render-time adjustment in this hook), so one Escape takes exactly one layer. A
   * warning the next poll withdraws simply stops matching and its popover prints nothing. The openers are kept so a
   * close can hand focus back to the button that opened it.
   */
  const [openWarningId, setOpenWarningId] = useState(null);
  const [bestBetKey, setBestBetKey] = useState(null);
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
  /**
   * The drilldown's LEVEL, while `openMapMenu === 'window-panel'` (map-landing-plan.md §3 L6) — a
   * region NAME for the region panel, null for the window panel above it.
   *
   * <p><b>Not a fifth value on {@code openMapMenu}.</b> The two levels are one panel with a back
   * arrow, and every exclusivity rule that switch enforces applies to the pair identically: the
   * drilldown is open or it is not.
   *
   * <p><b>A name, and deliberately not a {@code {window, name}} pair.</b> The first cut keyed it to
   * the EV row it was pressed on, on the L5 reasoning that a window can change under an open panel.
   * Mutation testing found that guard unkillable, and working out why changed the answer rather
   * than the test: {@code panelRegionRow} re-finds the row in `panelRows` every render, so a window
   * on which this region has no row already drops the reader back to the list — and in the only
   * case the key would have changed, where the region DOES have a row on the new window, following
   * it is what the level above already does. Stepping with the panel open moves the window panel;
   * the region panel now moves with it, header and figures together. A guard no test can assert
   * implies a protection that is not there, which is the note {@code buildPanelRegionRows} carries
   * about its own dead spot filter.
   *
   * <p>⚠️ A stale name survives a close (nothing clears it there, deliberately — chasing every
   * {@code setOpenMapMenu(null)} caller is how one gets missed). It is unobservable because the ONE
   * opener resets it, and because it is read only while the panel is open. That reset is
   * load-bearing, not belt-and-braces: opening another menu over the drilldown leaves this set.
   */
  const [panelRegion, setPanelRegion] = useState(null);
  /**
   * The region a reader has just stepped BACK from, so the window panel can return focus to its
   * row (map-landing-plan.md §3 L6).
   *
   * <p>⚠️ Focus management is not decoration here — it is what makes {@code Escape} reachable at
   * all. The back arrow unmounts itself, so without a target focus falls to {@code <body>}, which
   * is outside the React subtree of the pane's `handleMapPaneKeyDown`. Cleared by `openDrilldown`
   * (`utils/mapDialogActions.js`) so a fresh open leaves `WindowControl`'s own pill focus alone.
   */
  const [panelReturnTo, setPanelReturnTo] = useState(null);
  /**
   * The window pill — this tab's stable return address for a route that destroys its own trigger.
   *
   * <p>⚠️ Two of them do, and both stranded focus on {@code <body>} until the cross-phase review on
   * #792 measured it in Chromium and WebKit: the drilldown's ✕ (a button inside the panel it
   * unmounts) and the four-day-sheet handoff, since deleted (which closed the panel in the same commit the sheet
   * mounted, so {@code useDialogFocus} records {@code <body>} as the thing to restore to and the
   * peek cannot be backed out of). {@code MapCallout} already focuses its own trigger before
   * handing off for exactly this reason — its button survives, so it can; these cannot, and need a
   * survivor instead. The pill is the control the whole drilldown hangs from.
   */
  const winPillRef = useRef(null);
  /**
   * The peek sheet's Layers button — the phone Regions/Filters `BottomSheet` hosts' own restore
   * target (map-mobile-sheet-plan.md §3 M2 task 6). Both hosts stay mounted OUTSIDE the peek body
   * (their chip hidden, `chipHidden`), so the row that actually opened either sheet is a Layers
   * peek row that unmounts the instant `openMapMenu` leaves `'peek:lay'` — the very commit that
   * opens the sheet. Without an explicit fallback, `useDialogFocus` finds `<body>` as the opener on
   * close (a Codex finding on the plan's M0); this button stays mounted while the sheet is
   * collapsed, so it is always there to focus back onto.
   */
  const layersPeekBtnRef = useRef(null);
  const windowsPeekBtnRef = useRef(null);
  /**
   * The peek sheet's Other windows and Tide buttons — the LATTER's own close-and-rescue rule
   * (map-mobile-sheet-plan.md §3 M3 task 4) needs both: `tidePeekBtnRef` to test whether IT held
   * focus when its gate turned false, and `windowsPeekBtnRef` as the rescue target, since Other
   * windows is the one peek button guaranteed to stay mounted whatever the tide gate does.
   * `tidePeekBtnRef` is also `MapPeekTideSection`'s own next-fit jump's stable focus target (§3 M3
   * task 3) — the same button, one ref, two callers. (`windowsPeekBtnRef` is also what
   * `askEntryFocusRef` falls back to — now `MapPhonePeek`'s `useAskEntryFocusRef`, built from this ref.)
   */
  const tidePeekBtnRef = useRef(null);
  return {
    openMapMenu, setOpenMapMenu, openWarningId, setOpenWarningId, bestBetKey, setBestBetKey, warningOpenerRef,
    bestBetOpenerRef, toggleWarning, panelRegion, setPanelRegion, panelReturnTo, setPanelReturnTo, winPillRef,
    layersPeekBtnRef, windowsPeekBtnRef, tidePeekBtnRef,
  };
}

/**
 * Focus and the menu switch put right after a close nobody pressed: the phone Tide section whose gate went false, and
 * a drilldown whose window was retired. `MapView` writes `tideCloseGateRef` and `drilldownOpenRef` below its early
 * return; the effects here read them after the commit.
 */
export function useMapDialogRescues({ mapPaneRef, winPillRef, windowsPeekBtnRef, setOpenMapMenu }) {
  /**
   * Whether the Tide peek button currently HOLDS focus — maintained by real `focus`/`blur` DOM
   * events on the button itself (wired through `MapPeekSheet`'s `onTideButtonFocus`/
   * `onTideButtonBlur` props), never by comparing `document.activeElement` after the fact.
   *
   * <p>⚠️ **This replaces a `document.activeElement === tidePeekBtnRef.current` comparison that
   * could never be true** (a defect found while wiring M5's own Auto rule, the first gate able to
   * flip false purely from a VERDICT change while the Tide button already holds focus — M3's own
   * close scenarios, a night row or a coast panned out of view, never happened to land on a
   * focused-and-unmounting button in its own browser pass, so this stayed latent, and a Codex
   * retrospective finding against #928 confirmed it live). The button that held focus is IN THE
   * SAME RENDER'S OWN JSX conditional (`tideVisible && onPressTide && (<button>…)`), so when the
   * gate goes false the button unmounts in the SAME commit; removing a focused element resets
   * `document.activeElement` to `<body>` SYNCHRONOUSLY as part of that commit, before even a
   * `useLayoutEffect` could read it — so a `useEffect` (which runs strictly after) always sees
   * `body`, never the removed button, and could never rescue focus at all (proven with a plain
   * jsdom `removeChild` call). A `blur` event, by contrast, is NOT fired when a focused element is
   * simply removed from the document — so a ref updated only by `focus`/`blur` retains its `true`
   * value straight through the unmount, and the close-and-rescue effect below can read it
   * regardless of render/commit timing. Reset to `false` the instant it is consumed (below) so a
   * later close, on a future mount of the button that was never refocused, cannot rescue on stale
   * state.
   */
  const tideButtonHadFocusRef = useRef(false);
  const handleTideButtonFocus = useCallback(() => { tideButtonHadFocusRef.current = true; }, []);
  const handleTideButtonBlur = useCallback(() => { tideButtonHadFocusRef.current = false; }, []);
  /**
   * The Tide section's close-and-rescue hand-off (map-mobile-sheet-plan.md §3 M3 task 4) —
   * `{active, tideVisible}`, written fresh by a plain (non-hook) assignment in `MapView`'s render,
   * right next to where `tideStripModel`/`sheetSection` are actually computed. The EFFECT
   * that reads it has to run ahead of `MapView`'s "no forecast data"
   * early return (`if (!date || locations.length === 0) return (...)`), so this hook is called above it:
   * every hook must run unconditionally (Rules of Hooks), while the values this rule needs are only
   * computable after that guard. There is no staleness window between the write and the read —
   * React finishes executing `MapView`'s whole render (including its ref write) before
   * committing, and only THEN runs effects, so by the time the effect below fires the ref already
   * holds this exact render's own `{active, tideVisible}`, never a prior one's. `hadFocus` is NOT
   * part of this hand-off — it lives in `tideButtonHadFocusRef` above, maintained independently by
   * DOM focus/blur events rather than by this render's own snapshot, for the reason that ref's own
   * doc explains.
   *
   * <p>⚠️ Deliberately NO dependency array — there is nothing available this early whose IDENTITY
   * tracks the ref's own contents (that is the whole reason the hand-off exists), so this runs
   * after every commit and re-reads the freshest values each time. Self-terminating, not an
   * infinite chain: `setOpenMapMenu(null)` only fires while `active` is true, and it immediately
   * makes the NEXT render's own hand-off write `active: false` (`sheetSection` follows
   * `openMapMenu`), so the guard fails on the very next pass.
   */
  const tideCloseGateRef = useRef({ active: false, tideVisible: true });
  useEffect(() => {
    const { active, tideVisible } = tideCloseGateRef.current;
    if (!active || tideVisible) return;
    const hadFocus = tideButtonHadFocusRef.current;
    tideButtonHadFocusRef.current = false;
    setOpenMapMenu(null);
    if (hadFocus) windowsPeekBtnRef.current?.focus();
  });
  /**
   * ⚠️ **The drilldown can close with nobody pressing anything, and that path has no handler to hang
   * a focus move on.** Every DELIBERATE exit — both ✕ buttons, the sheet handoff, `Zoom to region` —
   * moves focus to the pill itself, because each destroys its own trigger. The `served` gate on
   * {@code windowPanelOpen} adds a fifth exit that no press initiates: a briefing refresh retires the
   * active window and the panel unmounts under the reader, taking the focused subtree with it. Focus
   * then falls to {@code <body>}, outside the pane's React {@code onKeyDown}, and the next Tab
   * restarts at the top of the document. Raised by the cross-vendor review's THIRD round, against
   * the commit that added the gate.
   *
   * <p>It adopts an ORPHANED focus rather than duplicating each exit's own move: it fires only when
   * the drilldown has just closed AND focus actually ended up on {@code <body>}, which the four
   * deliberate exits have already prevented by then. Any exit added later inherits the recovery
   * without being enumerated — the lesson §4 #44 records, since "the exits" was never a written set.
   *
   * <p>⚠️ This hook is called above `MapView`'s {@code if (!date || locations.length === 0)} early return, and
   * the effect reads the open state through a ref `MapView` writes during render — a hook after that return is
   * conditional, which `MapView`'s comments record having paid for twice. No dependency array:
   * the value it watches is a ref, so there is nothing for React to compare.
   *
   * <p>Two guards: never while the pane is off screen (panes mount and stay, so a closed tab must
   * not steal focus), and never while a foreign modal is up — taking focus out of a dialog would be worse than losing it.
   */
  const drilldownOpenRef = useRef(false);
  const drilldownWasOpenRef = useRef(false);
  // ⚠️ No dependency array, and `setOpenMapMenu` is called inside. It cannot
  // chain: the write happens only on a true→false transition of `drilldownOpenRef`, and after it
  // `openMapMenu` is null, so the next render's `windowPanelOpen` is false, `was` is false, and the
  // effect returns at its first line. One step, then quiescent. An array is not available either —
  // the value it watches is derived below `MapView`'s early return, and a hook declared down there
  // would be a conditional one.
  useEffect(() => {
    const was = drilldownWasOpenRef.current;
    const now = drilldownOpenRef.current;
    drilldownWasOpenRef.current = now;
    if (!was || now) return;
    // ⚠️ **Clear the switch, not only the render.** When the close came from the `served` gate
    // rather than from a press, `openMapMenu` is still `'window-panel'` — a value with nothing
    // rendered behind it, which is not merely untidy: `onOpenWindowPanel` is withheld in the same
    // state so there is no control left to clear it. (A deliberate exit has already set it to null,
    // so this is a no-op there.) Raised twice — by the PR's cross-phase lens and by the review's
    // fourth round.
    setOpenMapMenu((cur) => (cur === 'window-panel' ? null : cur));
    const pane = mapPaneRef.current;
    if (!pane || paneIsOffScreen(pane) || foreignModalOver(pane)) return;
    if (document.activeElement && document.activeElement !== document.body) return;
    focusPill(winPillRef.current);
  });
  return {
    handleTideButtonFocus, handleTideButtonBlur, tideCloseGateRef, drilldownOpenRef,
  };
}

/**
 * What the phone's sheets and Ask's section let go of when a place is selected, the pane is hidden or their row goes.
 */
export function useMapSheetReleases({
  isMobile, selectedLocationName, panelShown, askOffered, setOpenMapMenu, setOpenWarningId, setBestBetKey,
}) {
  /**
   * **Any INSTALLED selection collapses an open peek section** (map-mobile-sheet-plan.md §3 M2
   * task 7, §5 D-7's reverse-order clause) — the other half of the callout/sheet mutual-exclusion
   * rule. A peek-button press clears the selection first (`handlePeekPress`, in `useMapSelection.js`), so the ordinary
   * route never needs this effect at all; it exists for every OTHER writer of
   * `selectedLocationName`, since selection is not centralised on this tab — `selectMapLocation` (the label
   * chips, which stop click propagation before it ever
   * reaches `MapView`'s map-touch listener), and the location and plan-door effects `MapView` calls earlier all call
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
    // Inline async wrapper (`MapView`'s own idiom) satisfies
    // react-hooks/set-state-in-effect while the setState still applies synchronously this tick.
    void (async () => {
      // The place sheet is the frame's full width, so a drilldown or a Best bet reason it would cover closes too
      // (one-place-card-plan.md section 4).
      setOpenMapMenu((cur) => (
        typeof cur === 'string' && (cur.startsWith('peek:') || cur === 'window-panel') ? null : cur
      ));
      setBestBetKey(null);
    })();
    return undefined;
  }, [isMobile, selectedLocationName, setOpenMapMenu, setBestBetKey]);

  // The compact shape hides the picker row while a place is open: what hung from it closes as it goes.
  const compact = useMediaQuery(COMPACT_QUERY);
  useEffect(() => {
    if (!compact || selectedLocationName == null) return undefined;
    void (async () => {
      setOpenMapMenu((cur) => (cur === 'window' || cur === 'pulldown' ? null : cur));
    })();
    return undefined;
  }, [compact, selectedLocationName, setOpenMapMenu]);

  /**
   * **A phone sheet cannot outlive the Map pane** (glance-to-map review H1). The warning, Regions and Filters sheets
   * portal to `document.body` whenever open, so hiding the pane (a tab switch, or Back out of an arrival) would
   * leave them drawn over the next tab. Phone only: the desktop panels live inside the hidden pane. The Best bet
   * reason is cleared with them as a harmless extra close: it does not portal, so it is not part of that fix.
   */
  useEffect(() => {
    if (panelShown || !isMobile) return;
    void (async () => {
      setOpenWarningId(null);
      setBestBetKey(null);
      setOpenMapMenu((cur) => (cur === 'jump' || cur === 'filters' ? null : cur));
    })();
  }, [panelShown, isMobile, setOpenWarningId, setBestBetKey, setOpenMapMenu]);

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
    void (async () => {
      setOpenMapMenu((cur) => (cur === 'peek:ask' ? null : cur));
    })();
    return undefined;
  }, [panelShown, askOffered, isMobile, setOpenMapMenu]);
}
