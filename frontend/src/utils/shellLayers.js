/**
 * Which modal layers of the shell are up (`shell-app-split-plan.md` F7).
 *
 * @param {object} input
 * @param {?object} input.sheetCard the card the Map's spot list shows
 * @param {?object} input.areaSheet the area sheet's entry
 * @param {?string} input.searchSeed Find's seed, null while it is shut
 * @param {boolean} input.guideModal the guide is up as a dialog
 * @param {?string} [input.planPage] the plan page's key, null while it is shut
 * @param {boolean} [input.lensSheetOpen] the phone's filter sheet is up
 * @returns {{stackedOverLayer: boolean, modalOpenOverLayer: boolean}}
 */
export default function shellLayersUp({
  sheetCard, areaSheet, searchSeed, guideModal, planPage = null, lensSheetOpen = false,
}) {
  /**
   * Whether a sheet layer (the Map's spot list, the area sheet, the plan page or the phone's filter sheet) is up — the whole of the Escape order.
   *
   * <p>{@code Modal} installs one document-level Escape listener per instance, so two open dialogs
   * both close on a single press. The remedy is not a shared stack but a guard per layer: whichever
   * layer is not on top declines the key, so Escape takes exactly one layer per press (plan-matrix §6 M2.5).
   *
   * <p>⚠️ <b>The stack is TWO deep, never the bundle README's three.</b> Search over a sheet is refused: every route
   * into search is refused while this flag stands (plan-matrix §4 A22), so a sheet and search are alternatives, and the
   * {@code escapeEnabled} that `components/shell/ShellSpotList.jsx` passes the spot list is written for whichever one is up. (The window popup this order was written
   * around was deleted in glance-to-map-plan.md G2b, and the location sheet in one-place-card-plan.md §6.)
   */
  const stackedOverLayer = sheetCard != null || areaSheet != null || planPage != null || lensSheetOpen;
  /**
   * The same question with search and the guide folded in: whether any modal layer of the shell is up, which is what
   * disables Ask's entry points while one stands.
   */
  const modalOpenOverLayer = stackedOverLayer || searchSeed != null || guideModal;
  return { stackedOverLayer, modalOpenOverLayer };
}
