import { useState } from 'react';

/**
 * Closes every layer of the shell when `App`'s settings dialog opens and when Operations does, during render
 * (`shell-app-split-plan.md` §3.2, F4).
 *
 * <p>Call it below the hook that owns the layers (`useShellLayerState`): {@code closeShellLayers} may run in this
 * render.
 *
 * @param {object} input
 * @param {boolean} input.settingsOpen whether `App`'s settings dialog is open
 * @param {boolean} input.operationsShown whether Operations is showing
 * @param {function} input.closeShellLayers the shell's one close list
 */
export default function useShellCloseEdges({ settingsOpen, operationsShown, closeShellLayers }) {
  /**
   * Takes every dialog this shell owns down when `App`'s settings dialog opens — by whichever route.
   *
   * <p>⚠️ {@code UserSettingsModal} is a SIBLING of this shell in `AppOverlays`: it is not a `Modal` rendered
   * here, {@code stackedOverLayer} cannot see it, and it takes no {@code stacked} opt-in. So it cannot
   * be ordered against a dialog of ours — it can only arrive with none of ours up, or two elements
   * claim {@code aria-modal="true"} and the lower one's Escape listener, still armed, closes the
   * dialog the reader cannot see. The cog and the tick line's nudge are this shell's own controls and
   * close first themselves. The Map tab's ⌂ is not: with no postcode saved it opens settings through
   * the map pane's own {@code onOpenSettings}, which `App` hands the pane directly — and it is
   * reachable while a dialog of ours is up, because a sheet of ours can open OVER the map (O-18) and
   * the map under it is a whole interactive pane a keyboard reader can Tab onto (O-20 arm A). So
   * `App` says when its dialog is open, and the rising edge takes ours down — through
   * {@link closeShellLayers}, which moves nothing: settings is not a destination, and
   * from the peek the reader must be left on the map they were back-tracking to.
   *
   * <p>During render rather than in an effect, which is what keeps it in the SAME commit as the
   * dialog it yields to — React re-renders this component before committing when it sets its own
   * state during render, so no commit holds both. An effect's close would land in a second commit:
   * the DOM would hold both claiming the modal in between, and the settings dialog would already
   * have recorded its return address, so this route would send focus back somewhere different from
   * the menu's and the nudge's, whose closes share a commit with the open. (Placed below every state
   * {@link closeShellLayers} writes, which calling it during render requires.)
   *
   * <p>Keyed on the edge, not the level. A dialog of ours opened WHILE settings stands — by Tabbing
   * out of it onto the page — is the reverse route, of the same family as the Tab-out residual
   * plan-matrix §11c records, and is not answered here: closing on the level would make every
   * control behind the settings backdrop a dead one instead.
   */
  const [settingsWasOpen, setSettingsWasOpen] = useState(settingsOpen);
  if (settingsOpen !== settingsWasOpen) {
    setSettingsWasOpen(settingsOpen);
    if (settingsOpen) closeShellLayers();
  }
  // Operations opening by ANY route (the menu, the aurora banner, a typed or pasted `#manage` address, Forward) takes
  // every dialog of the screen it covers down in the same commit (one-screen-plan.md D9). Same during-render edge.
  const [operationsWasShown, setOperationsWasShown] = useState(operationsShown);
  if (operationsShown !== operationsWasShown) {
    setOperationsWasShown(operationsShown);
    if (operationsShown) closeShellLayers();
  }
}
