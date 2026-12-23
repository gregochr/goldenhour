import { useEffect, useRef, useState } from 'react';
import { getTodaysLight } from '../api/lightApi.js';
import { ukDateStr } from '../utils/mapDates.js';

/**
 * Today's light at the caller's home, for the masthead's light rule.
 *
 * <p>Sun times change once per day, so there is no poll. Two things move them, and both are events
 * rather than intervals. The home changing, which is what `settingsVersion` is for — `App`'s
 * `useReaderSettings` moves its home counter when a saved postcode, or the settings dialog's own
 * read, changes the home on record, so the rule lights up without a reload; a drive-time
 * recalculation, which cannot change the light, moves a separate counter. And the UK civil day
 * turning over: this is a planning dashboard, a tab left open from one evening to the next morning
 * is an ordinary way to use it, and a mount-only fetch left yesterday's gradient and yesterday's
 * clock times on screen under a label that names only the postcode — nothing on the band carries a
 * date, so there was no way to tell. Checked when the tab comes back to the foreground and only
 * when the date has actually changed, which keeps the "no polling" the design asks for.
 *
 * <p><b>Three states in one value.</b> `undefined` when there is no answer — not asked yet, or asked
 * and the request failed; `null` once the server has answered that there is no home saved; the day's
 * light otherwise. The masthead renders all three differently, and a separate `ready` flag would be
 * a second thing every call site has to remember to thread through — the reason the "set a postcode"
 * nudge would otherwise flash at every reader who already has one.
 *
 * <p>A failure resolving to `undefined` rather than `null` is deliberate: see the catch below.
 *
 * <p><b>Away.</b> `originRegionId` (default none, which is home) asks for that region base's light.
 * A change of origin refetches, and the answer is keyed on the origin it was fetched for: an answer
 * for a previous origin is never returned for the current one, so a slow reply for the old origin
 * cannot paint under the new one's name. The shell fetches the away light with it (Fell F5c), while `App` keeps the
 * home light for the heat strip's "Sunrise · gone" note: two values, never one hook switching between them.
 *
 * <p><b>Loading or failed.</b> Both are {@code undefined} above. {@link useTodaysLightState} also says which:
 * {@code pending} is true only while the answer for the current origin is outstanding, never after a failure. A card
 * holds its time blank while pending and falls back to another clock once the request has failed.
 *
 * @param {number} [settingsVersion] bumped when the caller's home settings may have changed
 * @param {number|null} [originRegionId] the away origin's region id, or null for home
 * @param {{enabled?: boolean}} [options] `enabled: false` asks for nothing at all (the shell's away light while at home)
 * @returns {object|null|undefined} the day's light, null when no home is saved, undefined while
 *   the answer is outstanding
 */
export default function useTodaysLight(settingsVersion = 0, originRegionId = null, options = {}) {
  return useTodaysLightState(settingsVersion, originRegionId, options).light;
}

/**
 * {@link useTodaysLight}'s answer beside whether it is still outstanding.
 *
 * @param {number} [settingsVersion] as above
 * @param {number|null} [originRegionId] as above
 * @param {{enabled?: boolean}} [options] as above
 * @returns {{light: (object|null|undefined), pending: boolean}}
 */
export function useTodaysLightState(settingsVersion = 0, originRegionId = null, { enabled = true } = {}) {
  const origin = originRegionId ?? null;
  // The answer travels with the origin it was fetched for; see the away note above.
  const [answer, setAnswer] = useState({ origin: null, light: undefined, settled: false });
  // Bumped when the tab returns on a later UK day; drives the refetch through the same effect.
  const [dayTick, setDayTick] = useState(0);
  // The UK civil date the current answer describes. A ref, not state: it is read inside an event
  // listener and must never itself cause a render.
  const answeredFor = useRef(null);

  useEffect(() => {
    if (!enabled) return undefined;
    let live = true;
    answeredFor.current = ukDateStr();
    getTodaysLight(origin ?? undefined)
      .then((result) => {
        if (live) setAnswer({ origin, light: result ?? null, settled: true });
      })
      // ⚠️ `undefined`, NOT `null`. A failed request and a 204 are different facts and the masthead
      // says different things about them: `null` renders "Set your home postcode…", which is a
      // positive claim about the reader's ACCOUNT that a 502 or a dropped connection is no evidence
      // for. `undefined` renders the unlit rule and a blank row — no claim at all, which is the
      // honest picture and needs no fourth state. This was `null` and an adversarial review caught
      // that it contradicted the principle stated two lines up.
      .catch(() => {
        if (live) setAnswer({ origin, light: undefined, settled: true });
      });
    return () => { live = false; };
  }, [settingsVersion, dayTick, origin, enabled]);

  useEffect(() => {
    const refetchIfTheDayTurned = () => {
      if (document.visibilityState !== 'visible') return;
      if (answeredFor.current && ukDateStr() !== answeredFor.current) {
        setDayTick((tick) => tick + 1);
      }
    };
    // Both events, because they answer different returns: `visibilitychange` covers a tab switched
    // back to, `focus` covers a window raised from behind another with the tab already visible.
    // The date guard makes the pair idempotent, so the double-fire costs nothing.
    document.addEventListener('visibilitychange', refetchIfTheDayTurned);
    window.addEventListener('focus', refetchIfTheDayTurned);
    return () => {
      document.removeEventListener('visibilitychange', refetchIfTheDayTurned);
      window.removeEventListener('focus', refetchIfTheDayTurned);
    };
  }, []);

  const current = answer.settled && answer.origin === origin;
  return { light: enabled && current ? answer.light : undefined, pending: enabled && !current };
}
