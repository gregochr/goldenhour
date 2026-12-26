/**
 * The map pane's Escape rules: the key handler on the pane's root, and the ladder of rungs it walks, which the map view
 * around the pane also calls for an Escape pressed on its header. A plain function, not a hook: `MapView` calls it
 * below its early return, puts the handler on the pane and hands `closeInnerLayer` to the view. Both are new on every
 * render, so the ladder reads that render's state; the refs are read when the key is pressed.
 */
import { markEscapeAnswered } from './mapEscape.js';
import { foreignModalOver } from './mapForeignModal.js';
import { returnTideButtonFocus } from './mapViewHelpers.js';

export function buildEscapeLadder({
  panelRegionRow, setPanelReturnTo, setPanelRegion, warningShown, closeWarning, bestBetShown, closeBestBet,
  openMapMenu, setOpenMapMenu, returnTideUpsellFocus, mapPaneRef, selectedLocationName, setSelectedLocationName,
  arrivalOpenNameRef, placeOpenerRef, clearSelectionKeepingFocus, spendTopicDoor, selectedTopicTypes, topicSel,
  lensWarning, clearWarnLens,
}) {
  /**
   * `Esc` closes menus, THEN the callout (map-tab-v2-plan.md §3 P9, README "Interactions"
   * table) — never both on one press. `WindowControl`/`FiltersPopover` each close THEIR OWN open
   * menu locally on `Escape` (calling `onOpenChange`, which updates `openMapMenu`) without
   * `stopPropagation`, so the bubbled keydown still reaches this wrapper on the SAME press — and
   * `openMapMenu` here is read from the CLOSURE captured before that update commits, so it reads
   * the menu's PRE-press value on press 1 and its POST-press value (null) on press 2.
   *
   * <p>⚠️ Since map-landing L3 press 1 does not merely SKIP the callout — it also closes the panel
   * itself, rather than leaving that to the panel's own handler. That is not redundancy: a press on
   * the map no longer closes panels, so a reader can very ordinarily have one open with focus on the
   * map, where the panel's own subtree-scoped listener never fires at all. When the panel DOES have
   * focus its handler runs first and this is an idempotent second write. Either way the callout is
   * spared on press 1, which is the ordering this doc has always described.
   *
   * <p>⚠️ <b>AND it stands down entirely while a dialog from outside this pane is over the map</b>
   * — for instance Settings, opened from the card without leaving the map.
   * Such a dialog dismisses on a document-level Escape listener of its own, and until this guard the
   * two answered the SAME press: the sheet closed and the selection underneath it closed with it,
   * so the peek's whole point (back out to the callout you opened it from) was lost, and focus fell
   * to `<body>` because `useDialogFocus` found its captured trigger detached. Measured in a real
   * browser before and after, on the reachable path — the sheet is not a focus trap, so a keyboard
   * reader can Tab back onto this pane while it is open, and the callout button itself holds focus
   * for the frame between the press and `Modal` claiming it.
   *
   * <p>⚠️ <b>It stands down for EVERY foreign modal, including ones that do not dismiss on Escape</b>
   * — `UserSettingsModal` was the case that made the rule absolute (its spinner is deliberately
   * unclosable, and its sub-region layers dismiss on their own Escape). Settings itself now closes on
   * Escape; this stand-down is why that same press does not also deselect the callout behind it. That is the intended
   * reading rather than an overreach: a key pressed while a modal is up must not operate the page behind it, and silently
   * dropping a selection the reader cannot currently see was the worse of the two answers.
   *
   * <p>Containment, not "is any modal open": a dialog this pane renders INLINE is its own business
   * and must keep behaving exactly as it does — only a FOREIGN one suppresses the press. It is the
   * same test, for the same reason, that `WindowFirstShell`'s `/` shortcut (now Ask's) and `openAskSheet` apply to
   * `UserSettingsModal` (`utils/shellForeignDialog.js`). ⚠️ <b>It is DOM containment, so it protects no component
   * that exists today</b> — a first draft of this comment named the phone `BottomSheet` and was wrong:
   * `BottomSheet` portals to `document.body`, so it is foreign by this test whatever the React tree
   * says (unreachable either way — the tab's two callers pass `modal={false}`). The branch is kept
   * because it is the correct rule for the first inline dialog this pane ever grows, not because
   * something is behind it now.
   */
  function handleMapPaneKeyDown(mapPaneEvent) {
    if (mapPaneEvent.key !== 'Escape') return;
    // A control inside already answered it (the window control's menu closes and prevents default): that was this
    // press's one layer, and the bubble through the portal must not close a second.
    if (mapPaneEvent.defaultPrevented) return;
    if (foreignModalOver(mapPaneRef.current)) return;
    // Told to the map view around the pane, so the same press does not also close the view (one press, one layer).
    if (closeInnerLayer()) markEscapeAnswered(mapPaneEvent.nativeEvent);
  }

  /**
   * The Escape ladder's rungs, innermost first: closes ONE layer and answers whether it closed anything. Shared by the
   * pane's own key handler and by the map view, which calls it for an Escape pressed on its header (where this pane's
   * handler never hears the key); a press that finds nothing here closes the view itself.
   *
   * @returns {boolean} true when a layer was closed
   */
  function closeInnerLayer() {
    // ⚠️ **These rungs run after the key handler's foreign-modal stand-down, and an adversarial review is why.** The
    // first cut of that phase put the panel branch ahead of the stand-down, which made the stand-down unreachable
    // whenever any panel was open — and L3 is what makes "panel open behind a foreign modal" an ordinary state,
    // because a press on the map no longer closes the panel on the way to opening the sheet. One
    // Escape then closed a sheet over the map AND the panel behind it (`map-tab-v2-plan.md` O-20's
    // named defect), and with `UserSettingsModal` up it
    // silently closed a panel the reader could not even see (Settings now closes on Escape itself;
    // the `mapForeignModal` stand-down keeps the press from also acting on the map). The rule the key handler's own doc
    // states is absolute: a key pressed while a modal is up must not operate the page behind it.
    //
    // Escape CLOSES an open panel rather than standing down for it (map-landing-plan.md §3 L3).
    // Standing down was sufficient only while a press on the map closed panels: focus was then
    // necessarily still inside the panel, so its own subtree-scoped `onKeyDown` saw the key. Now a
    // reader can very ordinarily have a panel open with focus on the map, where that listener never
    // fires — leaving the panel closable only by re-finding its chip, which is the "something to be
    // got rid of" feeling the persistence rule exists to remove.
    //
    // Closing here and returning keeps the keyboard's own nearest-layer-first ordering (P9 — whose
    // own words are "Esc closes (after menus)"), the
    // same shape the ground-click controller gives the pointer: Escape closes the panel OR clears
    // the selection, never both. When the panel does have focus its own handler runs first and this
    // is an idempotent second write, not a double action.
    //
    // ⚠️ **The drilldown's back-stack, and it must be tested BEFORE the panel branch below**
    // (map-landing-plan.md §3 L6 step 0, deferred there from L5 with the reason recorded at §4
    // #28). `MapRegionPanel`'s own `onKeyDown` calls `preventDefault()` without
    // `stopPropagation()`, so a press with focus inside the panel runs BOTH handlers on one event;
    // ordered the other way this one would close the whole drilldown a frame after the panel's own
    // handler stepped back a level, and one Escape would collapse two levels. Both read the same
    // pre-update render, so as written they are the same idempotent write twice. The test is
    // `panelRegionRow`, the level's one derived value — "is the region panel on screen", which is
    // exactly the question a key press has to answer.
    if (panelRegionRow != null) {
      // ⚠️ **Set the return target here too, not only on the back arrow.** This branch and
      // `onBack` are the two ways up a level, and only one recorded where to put focus — so a
      // reader who entered The Lakes, backed out, entered North East, then pressed Escape with
      // focus on the map got the window panel focusing THE LAKES' row, pulled off whatever they
      // were using. Measured by a review lens in exactly the state L3 created (panel open, focus on
      // the map), which is the state this handler exists to cover.
      setPanelReturnTo(panelRegionRow.name);
      setPanelRegion(null);
      return true;
    }
    if (warningShown) {
      closeWarning();
      return true;
    }
    if (bestBetShown) {
      closeBestBet();
      return true;
    }
    if (openMapMenu != null) {
      // The tide upsell is closed by this rung too: focus returns to its opener when it would be stranded.
      if (openMapMenu === 'tideUpsell') returnTideUpsellFocus();
      if (openMapMenu === 'tide') returnTideButtonFocus(mapPaneRef.current);
      setOpenMapMenu(null);
      return true;
    }
    if (selectedLocationName != null && arrivalOpenNameRef.current?.name !== selectedLocationName) {
      // Escape closes the card the way its ✕ does: focus to the marker. But only when focus was inside the map pane:
      // an Escape pressed on the map view's own header (`publishEscape`) must keep the focus it has.
      placeOpenerRef.current = null;
      if (mapPaneRef.current?.contains(document.activeElement)) clearSelectionKeepingFocus();
      else setSelectedLocationName(null);
      return true;
    }
    // The selected hot topics are the LAST layer to go, after the callout: one press clears them all, one level.
    // Reaching this layer is the reader's own dismissal: a door still waiting for its data is spent by it.
    spendTopicDoor();
    if (selectedTopicTypes.length > 0) {
      topicSel.clear();
      return true;
    }
    // The warning lens is the last layer of all (it is a lens on the map, not a dialog): one press, one level.
    if (lensWarning != null) {
      clearWarnLens();
      return true;
    }
    return false;
  }

  return { closeInnerLayer, handleMapPaneKeyDown };
}
