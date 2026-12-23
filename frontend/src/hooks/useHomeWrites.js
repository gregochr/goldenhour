import { useCallback, useMemo, useRef } from 'react';
import { saveHome } from '../api/settingsApi';

/** Who is signed in, as AuthContext stores it. Not the token, which an ordinary refresh replaces. */
const signedInReader = () => localStorage.getItem('goldenhour_username');

/**
 * The Settings dialog's two writes of the home record, the postcode and the radius, sent ONE AT A TIME.
 *
 * <p>Both go to the same endpoint, which takes the whole home with each call. Sent side by side, a radius change
 * during a postcode save carried the old home and could land last: the server stored the old home and cleared the
 * drive times. So each write waits for the one before it, and reads what to send when its turn comes: the radius
 * goes with the home the server last confirmed, and a home goes with the newest radius chosen.
 *
 * <p>A write that waits outlives the dialog, and would go out with whatever token is stored when its turn comes.
 * It is dropped, rejected, if the reader who pressed is no longer the one signed in.
 *
 * @param {number} defaultRadius what the slider shows when the server holds no radius
 * @returns {{load: Function, saveNewHome: Function, saveRadius: Function,
 *   saveRadiusOnLeave: Function}} stable for the life of the caller
 */
export default function useHomeWrites(defaultRadius) {
  // The last write sent, and how many are still unanswered: with none, a write goes out at once.
  const tail = useRef(Promise.resolve());
  const waiting = useRef(0);
  const home = useRef(null);
  // The radius the reader or the server chose; null = never, which the server must go on deciding.
  const chosen = useRef(null);
  // The value a release need not send again. Null after a failed save, so that the same value can be retried.
  const sent = useRef(defaultRadius);
  const latest = useRef(0);

  const inOrder = useCallback((write) => {
    const reader = signedInReader();
    const send = () => (signedInReader() === reader
      ? write() : Promise.reject(new Error('Not sent: no longer signed in as the reader who saved')));
    const run = waiting.current === 0 ? send() : tail.current.then(send);
    waiting.current += 1;
    tail.current = run.catch(() => {}).then(() => { waiting.current -= 1; });
    return run;
  }, []);

  /** Takes the dialog's read of the server. */
  const load = useCallback((data) => {
    home.current = data.homePostcode
      ? { postcode: data.homePostcode, latitude: data.homeLatitude, longitude: data.homeLongitude }
      : null;
    chosen.current = data.localRadiusMiles ?? null;
    sent.current = data.localRadiusMiles ?? defaultRadius;
  }, [defaultRadius]);

  /** Saves a looked-up postcode as home; resolves with the server's answer. */
  const saveNewHome = useCallback(({ postcode, latitude, longitude }) => inOrder(async () => {
    const radius = chosen.current;
    const updated = await saveHome(postcode, latitude, longitude, radius);
    home.current = { postcode, latitude, longitude };
    if (radius != null && radius === chosen.current) sent.current = radius;
    return updated;
  }), [inOrder]);

  /**
   * Saves a radius against the stored home. Null when there is nothing to send; otherwise `done`, the server's
   * answer (null if a newer radius overtook it
   * before its turn), and `isLatest`, false once a newer radius has been chosen (this answer must not move the slider).
   */
  const saveRadius = useCallback((next) => {
    // One gesture can end twice (touchend, then mouseup), and a press that moved nothing chose nothing.
    if (next === sent.current) return null;
    chosen.current = next;
    sent.current = next;
    latest.current += 1;
    const seq = latest.current;
    const isLatest = () => seq === latest.current;
    const done = inOrder(async () => {
      // A newer radius is waiting behind this one: several quick presses end in one save, not one each.
      if (!isLatest()) return null;
      const { postcode, latitude, longitude } = home.current;
      try {
        const updated = await saveHome(postcode, latitude, longitude, next);
        if (isLatest()) {
          chosen.current = updated?.localRadiusMiles ?? next;
          sent.current = chosen.current;
        }
        return updated;
      } catch (err) {
        if (isLatest()) sent.current = null;
        throw err;
      }
    });
    return { done, isLatest };
  }, [inOrder]);

  /**
   * For a slider losing focus: saves a value no release has sent (an arrow held, then Tab). A value already
   * chosen is left alone, so that leaving the slider never retries a save that has just failed.
   */
  const saveRadiusOnLeave = useCallback(
    (next) => (next === (chosen.current ?? defaultRadius) ? null : saveRadius(next)),
    [defaultRadius, saveRadius],
  );

  return useMemo(() => ({
    load, saveNewHome, saveRadius, saveRadiusOnLeave,
  }), [load, saveNewHome, saveRadius, saveRadiusOnLeave]);
}
