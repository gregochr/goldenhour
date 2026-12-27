import { useEffect, useState } from 'react';
import { getReach } from '../api/settingsApi.js';

/** Identity-stable empty reach, so the provider's card memo does not re-run on mount. */
export const EMPTY_REACH = new Map();

/**
 * The reader's drive times from home, keyed by location id.
 *
 * @param {boolean} driveLocked a Lite reader: nothing is asked and nothing held is offered
 * @param {number} [homeSettingsVersion] moves when the home on record changes
 * @param {number} [driveTimesVersion] moves when the drive-time stamp on record changes
 * @returns {[Map<number, object>, boolean]} the reach entries ({@code EMPTY_REACH} while there are none), and whether
 *          the first answer (or failure) has arrived: an empty map before that is not "no drive times"
 */
export default function useHomeReach(driveLocked, homeSettingsVersion, driveTimesVersion) {
  const [fetchedReach, setReachById] = useState(EMPTY_REACH);
  const [settled, setSettled] = useState(false);
  // Derived, not cleared in an effect: a demotion inside the session drops whatever a Pro answer left.
  const reachById = driveLocked ? EMPTY_REACH : fetchedReach;
  /**
   * Per-user reach, keyed by location id — the other half of the spot strip's two-contract join.
   *
   * <p><b>Never written to the SWR cache, and that is the whole point of the separate endpoint.</b>
   * Plan §2.2 keeps drive times off `/api/briefing` because that path is ETag-revalidated, which
   * persists the body to a browser HTTP cache JavaScript cannot evict on logout. Parking the same
   * data in localStorage instead would re-create the problem in a store this app CAN clear but
   * currently would not: `swrCache` is keyed by role, not by user, so two accounts on one device
   * share a key. It is a small payload on a page that already fetches four things; fetch it.
   *
   * <p>A rejection empties the map — the same state as a user with no home postcode, which is the
   * normal first run — so the failure mode is a strip with no reach lines rather than a strip with
   * none, and the footer's own sentence stops naming drive time. <b>Emptied, not kept</b>: the
   * counters move only on a real change, so every refetch follows one, and the answer standing
   * from before it measures a journey that has changed — after a move, from the old house. An
   * empty map claims nothing; the old figures would claim a drive and a leave-by time the reader no
   * longer has. (An owner decision, taken 2026-09-15; it had kept them.) On the Map tab an empty map
   * is the same state a successful move gives until a recalculation, since a move clears the stored
   * drive times: "My area" widens to the whole catalogue and its scope row goes.
   *
   * <p><b>The two counters, not a bare {@code []}.</b> An empty dep list on a proximity fetch has
   * already cost this app once: a user who widened their radius saw the block keep its old contents
   * until a full reload, so the setting appeared to do nothing. The shape here is worse, because
   * the provider is mounted for the whole life of the Plan tab and {@code UserSettingsModal} is its
   * SIBLING in {@code App} — so saving a postcode re-renders but never remounts, and the first-run
   * user who sets one would watch every reach line stay absent indefinitely. `App`'s
   * `useReaderSettings` moves {@code homeSettingsVersion} when the home on record changes and
   * {@code driveTimesVersion} when its drive-time stamp does, from the settings dialog's answers — a
   * saved postcode, a recalculation, or the dialog's own read finding either changed elsewhere.
   * Opening the dialog retries a reach request that failed at page load only when the page's
   * settings read failed too — an answer while nothing was on record counts as a change; a reach
   * failure on its own waits for a real change or a reload.
   *
   * <p><b>Only the newest request may write, so the effect's cleanup drops the one it
   * supersedes.</b> The previous request — the mount's own, or the last change's — can still be out
   * when a counter moves: a postcode saved soon after the page loads, or drive times recalculated
   * soon after a new postcode, on a slow connection. It answers a question that has since changed
   * (drive times measured before the latest home or recalculation), so it is dropped wherever it
   * lands, first or last. Landing last, it used to win: a first-run reader who had just saved a
   * postcode got the pre-postcode answer back and every reach line went absent again — the "setting
   * appeared to do nothing" these counters exist to cure.
   *
   * <p>⚠️ <b>The counters move only on a real change, and that is what makes dropping right.</b>
   * The one counter this effect had used to move on every close of the dialog, saved or not, so a
   * superseded request was not always stale: save a new home, close, then reopen and dismiss the
   * dialog before the save's answer landed, and that correct answer was dropped — the old home's
   * figures stood until the newest request answered. Ordering by request number would have kept it,
   * but would also let a superseded answer fill in after the newest one failed — the old home's
   * figures, where nothing was on screen yet. A counter that moves only when the home or its drive
   * times change removes the case instead: `useReaderSettings` compares each answer with the record,
   * by the server's own `originMoved` test, so re-saving the same postcode moves nothing.
   *
   * <p>⚠️ <b>Which form a reader meets depends on the engine and on how long the older request stays
   * out</b> (measured 2026-09-14 with a local probe on these no-store headers). WebKit and Firefox
   * send a second request to the same URL at once, and it can overtake the first. Chromium 151's HTTP
   * cache lock holds the second back until the first is answered or the second has waited 20 s, so
   * in Chrome the superseded answer lands FIRST and stands in for a round trip, and past 20 s it can
   * land LAST as in the other two; with its cache disabled through the DevTools protocol, Chrome
   * sends both at once. A race you cannot reproduce in Chrome is not a guard with nothing to do.
   *
   * <p>Nothing is cleared when a counter merely moves: the previous answer stands until the newest
   * one replaces it — or fails, which empties the map (above). The move usually happens while the
   * dialog is still open, so the newest answer has usually landed before the reader is looking
   * again, and a clear on the move itself would blank every reach line for that round trip to no
   * purpose.
   */
  useEffect(() => {
    // A locked (LITE) reader is never asked: the endpoint answers 403 for them and the map stays
    // empty, the same state as a reader with no home postcode (`reachById` above is derived empty).
    if (driveLocked) return undefined;
    let cancelled = false;
    getReach()
      .then((entries) => {
        if (cancelled) return;
        setSettled(true);
        if (!entries || entries.length === 0) return;
        const next = new Map();
        for (const entry of entries) {
          if (entry?.locationId == null) continue;
          next.set(entry.locationId, {
            driveMinutes: entry.driveMinutes ?? null,
            distanceMiles: entry.distanceMiles ?? null,
            // MEASURED / PENDING / UNROUTABLE, served (reach-scoped-card-plan D1). Absent from an older
            // backend mid-deploy, which reads as unknown: nothing is dropped.
            driveStatus: entry.driveStatus ?? null,
            // The drive point the minutes are to ("Glenridding"), when the place has one (R1c). Only when served, so
            // an ordinary place's entry is shaped exactly as it was.
            ...(entry.driveTo ? { driveTo: entry.driveTo } : {}),
            // The walk from that point, which the leave-by allows for (parking-spots-plan). Served only beside it.
            ...(entry.walkMinutes != null ? { walkMinutes: entry.walkMinutes } : {}),
          });
        }
        setReachById(next);
      })
      // Guarded like the answer: a SUPERSEDED request's failure must not empty a map the newest
      // request has already filled.
      .catch(() => {
        if (cancelled) return;
        setSettled(true);
        setReachById(EMPTY_REACH);
      });
    return () => { cancelled = true; };
  }, [homeSettingsVersion, driveTimesVersion, driveLocked]);

  return [reachById, driveLocked || settled];
}
