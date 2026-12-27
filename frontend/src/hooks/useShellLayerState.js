import { useState } from 'react';
import useFindState from './useFindState.js';
import useSheetLayers from './useSheetLayers.js';

/**
 * The state of every layer `WindowFirstShell` closes, and {@code closeShellLayers}, the one list that closes them
 * (`shell-app-split-plan.md` §3.2, F3): the spot list, Find, the area sheet, Ask's sheet and upsell, the ☰ menu, the
 * phone's two popovers and the plan page.
 *
 * <p>State only: no effects, no refs, no release. The setters are React's own, so the closer may run during render, on
 * the settings and Operations edges. It must be called above those edges and above `useAreaFind`, which reads the Find
 * seed and the area sheet. The refs that go with these layers are elsewhere: the ☰ button's is
 * {@code useShellScreenState}'s, and the Ask trigger's is {@code useShellAskHost}'s.
 *
 * @returns {{searchSeed: ?string, setSearchSeed: function, areaSheet: ?object, setAreaSheet: function,
 *   mastMenuOpen: boolean, setMastMenuOpen: function, lightPopOpen: boolean, setLightPopOpen: function,
 *   lensPopover: ?string, setLensPopover: function, askSheetOpen: boolean, setAskSheetOpen: function,
 *   askUpsellFor: ?string, setAskUpsellFor: function, sheetKey: ?string, sheetScope: ?object,
 *   openSheetLayer: function, closeShellLayers: function, planPage: ?string, setPlanPage: function}} {@code openSheetLayer} and the setters are stable;
 *   {@code closeShellLayers} is new each render
 */
export default function useShellLayerState() {
  /**
   * The search dialog's open state, and the region it should be pre-filled with.
   *
   * <p>Two values in one, because "open with a query" and "open empty" are the same gesture from
   * two places: the ⌕ and the origin button open it empty (the {@code /} key did too until F2 gave it to
   * Ask), and the strip's beyond line opens it
   * on the first region beyond the planning area (the link P2 deferred to here). {@code null} is
   * closed; a string — possibly empty — is open.
   */
  const [searchSeed, setSearchSeed] = useFindState();
  /**
   * The area whose sheet is open (a directory entry), or null (find-and-favourites-plan.md F2). Reached only from an
   * Areas row in Find on Plan or Coming up; the place sheet may stack over it, so it is never more than two deep
   * (Find having closed on the pick).
   */
  const [areaSheet, setAreaSheet] = useState(null);
  // The masthead's ☰ menu (one-screen-plan.md D9, D14), at every width: whether it is open.
  const [mastMenuOpen, setMastMenuOpen] = useState(false);
  // The phone's light popover (Fell F5c): a non-modal disclosure like the ☰ menu, so SHELL state, cleared in
  // `closeShellLayers`. No history entry, no `useBackLayer`.
  const [lightPopOpen, setLightPopOpen] = useState(false);
  // The phone lens's two popovers (Fell F5d): `'drive'`, `'rating'` or null, one open at a time. The same shape: shell
  // state, cleared in `closeShellLayers`, no history entry, no `useBackLayer`.
  const [lensPopover, setLensPopover] = useState(null);
  /**
   * Whether Ask PhotoCast's sheet is open (plan §2.6: whether Ask is OPEN is SHELL state).
   *
   * <p>A {@code useState} of the shell's (through this hook), and it must stay one: {@link closeShellLayers} clears it,
   * and {@link closeShellLayers} runs during render on the settings edge, where it may call only the shell's own
   * setters. A context value could not be cleared from there. Never set from
   * {@code AskContext}, which holds the conversation and nothing about a surface.
   */
  const [askSheetOpen, setAskSheetOpen] = useState(false);
  // The plan page (plan-a-shoot-plan.md §4): the key of the plan it shows, or null. A dialog of the shell like the rest.
  const [planPage, setPlanPage] = useState(null);
  /**
   * The kind of Ask entry that opened the Ask UPSELL (a LITE reader's worded door, docs/engineering/
   * ask-upsell-plan.md §3.2): {@code 'bar'} (the phone's), {@code 'field'} (the tablet's) or
   * {@code 'dock-field'} (the field from 1024px), or null when it is closed. The KIND is recorded, not a
   * bare boolean, because a breakpoint change swaps one entry for another and a state that only asked
   * "is there an entry" would carry the popover across to the wrong one. Let go during render by
   * {@code useAskUpsell}, and cleared by {@link closeShellLayers}.
   */
  const [askUpsellFor, setAskUpsellFor] = useState(null);
  const {
    sheetKey, setSheetKey, sheetScope, setSheetScope, openSheetLayer,
  } = useSheetLayers();
  /**
   * Takes every dialog this shell owns down: the Map's spot list, the area sheet, search, Ask's
   * sheet and upsell, and the ☰ menu. The shell's ONE list of what a dialog is
   * (`docs/engineering/one-screen-plan.md` D17, which replaced the old tab selector): every caller — {@code openMap}, the menu's rows, the tick
   * line's nudge, the settings edge, the aurora banner's closer — calls this and never inlines the list, so a dialog
   * added later cannot reach one route and miss another. It does NOT close the map view: the view is the base layer
   * the dialogs stack over, and a route that wants it gone says so ({@code closeMap}).
   *
   * <p>Every dialog this shell owns is rendered outside the pane and its state is independent of the tab, so without
   * this a reader who opened a sheet and then moved on would be left with a modal about a place floating over the next
   * thing — and {@code useDialogFocus} is explicitly not a focus trap, so closing it would hand focus back to a
   * trigger that is no longer on screen. Arriving somewhere else ends the browsing.
   *
   * <p>⚠️ <b>Search is on the list since 2026-09-16, and was missing from it before.</b> A keyboard reader could Tab
   * out of the search box (it is not a trap) and arrow to another tab with search still open.
   *
   * <p>⚠️ <b>This runs DURING RENDER as well as in handlers and effects</b>: `useShellCloseEdges` calls it on the settings
   * and Operations edges. So the body must stay the shell's own state setters and nothing else. A focus move, a ref write, a parent callback or a
   * request added here would run inside the shell's render on every opening of settings — and only the ref write is
   * something lint catches.
   */
  const closeShellLayers = () => {
    setSheetKey(null);
    setSheetScope(null);
    setSearchSeed(null);
    // The area sheet is a dialog like the rest.
    setAreaSheet(null);
    // Ask's sheet is a layer like the rest: arriving anywhere ends it, and every route that only
    // wants the dialogs gone (the cog, the nudge, the settings edge) takes it down with them. The
    // CONVERSATION is not touched — it is context state, and this body may call only our own setters.
    setAskSheetOpen(false);
    // ...and so is the LITE reader's Ask upsell: from 640px its field is drawn on every screen, so a route
    // would otherwise leave the popover open over the next one.
    setAskUpsellFor(null);
    // The phone's ⋯ menu is a layer too (compact-chrome plan R4): every route out of the masthead
    // closes it, so settings never opens over it. Our own setter, as this body requires.
    setMastMenuOpen(false);
    // ...and the phone's light popover, on the same terms.
    setLightPopOpen(false);
    // ...and the phone lens's Drive and Rating popovers.
    setLensPopover(null);
    setPlanPage(null);
  };
  return {
    searchSeed, setSearchSeed, areaSheet, setAreaSheet, mastMenuOpen, setMastMenuOpen, lightPopOpen, setLightPopOpen,
    lensPopover, setLensPopover, askSheetOpen, setAskSheetOpen, askUpsellFor, setAskUpsellFor, sheetKey, sheetScope,
    openSheetLayer, closeShellLayers, planPage, setPlanPage,
  };
}
