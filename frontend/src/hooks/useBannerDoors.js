import useOperationsRoute from './useOperationsRoute.js';
import { normalizeMapTrigger } from '../utils/mapDoor.js';
import { whenSettled } from '../utils/dialogHistory.js';

/**
 * The aurora banner's two doors and Operations' route (shell-app-split-plan.md, step A8): "View on map", which takes
 * the Map's structured door, and "Operations", which a simulated alert's banner opens. Called once, right after
 * {@code useMapHandoffs}: its {@code useOperationsRoute} is the only effect-bearing hook of the run, so it keeps its
 * place among {@code AppInner}'s hooks.
 *
 * <p>Both handlers are plain functions, re-created every render exactly as before; nothing in here is memoised.
 *
 * @param {object} options
 * @param {boolean} options.isAdmin whether the reader may use Operations
 * @param {boolean} options.mapViewOpen whether the map view is open
 * @param {{current: ?function}} options.closeShellDialogs the shell's registered dialog closer
 * @param {{current: ?{open: function, close: function}}} options.mapViewDoors the shell's registered map-view openers
 * @param {?string} options.auroraNightStr the night the aurora banner names, as last rendered
 * @param {function} [options.auroraNightNow] the same night read at the press, which wins
 * @param {function} options.openMapTabFromPlan the Map handoffs' door handler
 * @returns {{operations: {isOpen: boolean, open: function, close: function}, handleAuroraViewOnMap: function,
 *   openOperations: function}} Operations' route, the banner's Map door and the banner's Operations door
 */
export function useBannerDoors({
  isAdmin, mapViewOpen, closeShellDialogs, mapViewDoors, auroraNightStr, auroraNightNow, openMapTabFromPlan,
}) {
  /**
   * Operations, the admin's full-screen view (one-screen-plan.md D9): open exactly while the page's address says
   * `#manage...`, for an admin only. A non-admin's `#manage` is cleared from the address and no `ManageView` is ever
   * imported for them. Never a Back layer: its own hashes already give Back, and registering a `#manage` panel with the
   * dialog history is banned (`docs/engineering/reference/plan-tab.md`, "Back").
   */
  const operations = useOperationsRoute({ allowed: isAdmin });

  /**
   * Operations, asked for from the aurora banner: a SIMULATED alert has no map to show (it has no scores and no stored
   * run - `utils/auroraTab.js`), and the place it is made and its scores generated is Operations -> Runs -> Start a run.
   * ADMIN only, because the pane is withheld from everyone else.
   *
   * <p>`ManageView` reads the `#manage/runs/start` hash when it mounts (the view mounts as the address changes), so it
   * lands on the Start a run panel. DEFENSIVE: the banner sits under the map view's inert block, so a reader cannot press
   * it with the view open, but a view that IS open goes first and the hash waits for the dialog-history engine to settle
   * (a hash set while the view's entry is still being unwound would be taken for the engine's own, D4, D9). Tested
   * against the real engine in `AppAuroraBannerDoor.test.jsx`.
   */
  const openOperations = async () => {
    closeShellDialogs.current?.();
    if (mapViewOpen) {
      mapViewDoors.current?.close({ restoreFocus: false });
      await new Promise((resolve) => { setTimeout(resolve, 0); });
      await whenSettled();
    }
    operations.open('manage/runs/start');
  };

  /**
   * Aurora banner "View on map" (overlay convergence C4, `docs/engineering/overlay-convergence-plan.md`
   * section 3 C4 and section 4 #4) - kept and rewritten rather than deleted: the banner is mounted
   * above `<main>` on EVERY tab, so it takes the structured door like every Plan producer - an
   * `aurora` trigger from {@link normalizeMapTrigger}, resolved by {@link openMapTabFromPlan} into a
   * `night` door for {@link resolveAuroraNight}'s night.
   *
   * <p>The banner hands over the Plan's live lens (it reads it from the briefing context it already
   * sits in), so the door imports the reader's rating floor and reach tier exactly as a Plan card's
   * does and does not silently reset them.
   *
   * <p>⚠️ <b>With the map view already open the press changes the window and leaves the lens alone</b>:
   * `inPlace` takes {@link openMapTabFromPlan}'s `source: 'map'` branch (no lens, floor, reach or scope write), which
   * carries the night so `MapView` selects the aurora row and leaves any standing door lens alone. (A map-sourced door
   * that names a place also selects it and flies to it; an aurora door names none.) The shell's own dialogs (a
   * Map-hosted sheet) are closed first, through the closer the shell registered. Pressed with the view closed
   * it hands the map its handoff and asks the shell to show the view (`registerOpenMap`; one-screen-plan.md D2). Only
   * offered when the map is.
   *
   * @param {{minRating: ?number, limitMinutes: ?number}} [lens] the Plan's live lens, from the banner
   */
  const handleAuroraViewOnMap = ({ minRating = null, limitMinutes = null } = {}) => {
    const trigger = {
      ...normalizeMapTrigger({ kind: 'aurora', date: auroraNightNow?.() ?? auroraNightStr }),
      minRating,
      limitMinutes,
    };
    if (mapViewOpen) {
      closeShellDialogs.current?.();
      openMapTabFromPlan({ ...trigger, inPlace: true });
    } else {
      openMapTabFromPlan(trigger);
      mapViewDoors.current?.open({});
    }
  };

  return { operations, handleAuroraViewOnMap, openOperations };
}
