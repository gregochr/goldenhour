import { useCallback, useEffect, useState } from 'react';
import { warmSettingsModal } from '../utils/settingsModalChunk.js';

/**
 * The settings dialog's state (shell-app-split-plan.md, step A6): whether it is open, the field it was opened to
 * land on, where focus goes on close if the opener has gone, and the sub-region save counter. Called once, at the
 * slot where the page's idle flag is computed, so the warm-up effect keeps its place among {@code AppInner}'s effects.
 * Every reader of these values is below that slot.
 *
 * <p>{@code settingsReturnFocus} is a function returning an element, or null, held for the life of one dialog and
 * cleared on its close, so a later open from another route can never inherit it. A function in state, hence the
 * updater form wherever it is set. Four doors pass one: the ☰ menu's "Change postcode" row, the masthead's "set a
 * postcode" nudge, Ask's postcode nudge, and the Map's sub-region buttons.
 *
 * <p>{@code openSettings}, {@code openPostcodeSettings}, {@code openHomeSettings} and {@code closeSettings} are
 * re-created every render, as the inline handlers they replace were; {@code openSubRegionsSettings} and
 * {@code handleSubRegionsSaved} are memoised as before.
 *
 * @param {object} options
 * @param {boolean} options.streamsReady whether the page has painted and gone idle, so the dialog's chunk can be fetched
 * @param {function} options.refresh reloads the forecasts, so nothing shaped by the old sub-region picks outlives a save
 * @returns {{
 *   settingsOpen: boolean, settingsFocus: ?string, settingsReturnFocus: ?function, subRegionsVersion: number,
 *   openSettings: function, openPostcodeSettings: function, openHomeSettings: function,
 *   openSubRegionsSettings: function, closeSettings: function, handleSubRegionsSaved: function
 * }} the dialog's open flag (the one condition it mounts on, and what the Plan shell is told), the field and the
 *   focus fallback it is handed, the counter the briefing provider refetches on, the four door functions into the
 *   dialog (the ☰ Settings row, the postcode doors, the Map's ⌂, and the Map's sub-region buttons, which the
 *   briefing provider hands on), its close, and the sub-region save handler
 */
export function useSettingsDialog({ streamsReady, refresh }) {
  const [showSettings, setShowSettings] = useState(false);
  // Non-null when the settings dialog was opened to land on a particular field: the masthead's "set
  // a postcode" nudge and the map control's "you have no postcode" branch, which both exist to point
  // at exactly that input.
  const [settingsFocus, setSettingsFocus] = useState(null);
  /**
   * Where the settings dialog puts focus on close if the element that opened it has gone — a
   * function returning that element, or null. The ☰ "Change postcode" row, the masthead's nudge, Ask's
   * postcode nudge and the Map's sub-region buttons supply one; the nudge is the clearest case, because
   * its control is REPLACED by the save it exists for: on the Map tab a saved
   * home swaps the nudge for a non-interactive statement the moment `homeSaved` updates the record,
   * while the dialog is still open, so its recorded opener is detached by the time it closes and
   * focus fell to `<body>`. The cog and the map's ⌂ keep their node through a save (the ⌂ goes from
   * `null` to coordinates, never through the `undefined` that empties it), and their dialogs
   * restore exactly as before.
   *
   * <p>⚠️ That opener is the pressed control only when nothing was covered. Every route into
   * settings closes the dialogs it would open over, in the commit that opens it (`settingsOpen`,
   * below), and a closing dialog hands focus back to ITS opener — which settings then records as its
   * own. So on a covered route, the nudge's included, the close restores to that control, and this
   * is asked only if the control has gone by then. Where a dialog does stay open beneath — an
   * Operations-tab admin `Modal` — `useDialogFocus` declines a successor outside it; the nudge keeps
   * its node there anyway, since only the Map tab swaps it.
   *
   * <p>Held for the life of one dialog and cleared on its close, so a later open from another
   * route can never inherit it. A function in state, hence the updater form wherever it is set.
   */
  const [settingsReturnFocus, setSettingsReturnFocus] = useState(null);
  /**
   * Moved after a successful sub-region save (the sign-in prompt, or Settings): the briefing provider
   * refetches the briefing and ratings on the change, and `refresh` reloads the forecasts, so nothing
   * shaped by the old picks outlives the save. The SWR cache was already cleared by the save itself.
   */
  const [subRegionsVersion, setSubRegionsVersion] = useState(0);
  const handleSubRegionsSaved = useCallback(() => {
    setSubRegionsVersion((v) => v + 1);
    refresh();
  }, [refresh]);
  // The settings dialog's chunk, fetched once the page is idle so opening it is usually instant.
  useEffect(() => { if (streamsReady) warmSettingsModal(); }, [streamsReady]);
  const openSettings = () => setShowSettings(true);
  // The band's nudge exists to get a postcode saved, so it lands ON that field
  // rather than on the settings screen in general — the same field the map's
  // "you have no postcode" branch opens. It also hands over a way to find its own
  // successor, for the dialog's close (see `settingsReturnFocus`).
  const openPostcodeSettings = (returnFocus) => {
    setSettingsReturnFocus(() => (typeof returnFocus === 'function' ? returnFocus : null));
    setSettingsFocus('postcode');
  };
  // The Map's ⌂ in its no-postcode state: the same field, with no successor to find.
  const openHomeSettings = () => setSettingsFocus('postcode');
  // The Map's "Choose / Change / Add" sub-region buttons: Settings, scrolled to the picker and with it open.
  // `returnFocus` (optional) finds where focus goes on close when the opener has been taken down (the location sheet).
  const openSubRegionsSettings = useCallback((returnFocus) => {
    setSettingsReturnFocus(() => (typeof returnFocus === 'function' ? returnFocus : null));
    setSettingsFocus('subRegions');
  }, []);
  /**
   * Whether the settings dialog is open — the one condition `AppOverlays` mounts it on, and what the Plan
   * shell is told. The dialog is a sibling of the shell, so the shell cannot see it arrive;
   * six routes open it (the ☰ Settings and "Change postcode" rows, the masthead nudge, Ask's postcode
   * nudge, the Map's sub-region buttons, and the Map tab's ⌂ through the map pane),
   * and the ⌂ and the sub-region buttons never pass through the shell. Hearing this, the shell takes its own
   * dialogs down in the same commit.
   */
  const settingsOpen = Boolean(showSettings || settingsFocus);
  const closeSettings = () => {
    setShowSettings(false);
    setSettingsFocus(null);
    setSettingsReturnFocus(null);
  };
  return {
    settingsOpen,
    settingsFocus,
    settingsReturnFocus,
    subRegionsVersion,
    openSettings,
    openPostcodeSettings,
    openHomeSettings,
    openSubRegionsSettings,
    closeSettings,
    handleSubRegionsSaved,
  };
}
