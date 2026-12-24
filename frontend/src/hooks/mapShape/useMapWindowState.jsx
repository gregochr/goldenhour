import { useEffect, useRef, useState } from 'react';
import { getNextEventType } from '../../utils/mapViewHelpers.js';

/** Prototype: lifted from MapView by the shape codemod. */
export function useMapWindowState({ props }) {
  const { date, locations } = props;
  const [userHasOverriddenEvent, setUserHasOverriddenEvent] = useState(false);
  const [eventType, setEventType] = useState(() => getNextEventType(locations, date));
  /**
   * The EV-ownership forwarding rule's local half (map-tab-v2-plan.md §3 P6). A night (astro or
   * aurora) EV row `App` would reject cannot be forwarded through `onSelectDate` — one whose date is
   * not in `forecastDates` (`App`'s `allDates.includes` check), or whose night is over (the ended
   * night D-14 keeps on screen) — so this pane keeps it locally instead
   * (`utils/mapEvents.isForwardableRow`). Cleared the moment a forwardable row is picked, so a stale
   * override cannot survive past the selection that would have superseded it.
   */
  const [localNightDate, setLocalNightDate] = useState(null);
  /**
   * The date value THIS component itself just asked the parent to adopt via `onSelectDate` —
   * distinguishes "the `date` prop changed because we forwarded a row" from "the `date` prop
   * changed for some other reason" in the invalidation effect below. A plain value, not state:
   * writing it must never itself trigger a render.
   */
  const forwardedDateRef = useRef(null);
  /**
   * What the astro/aurora fetch effects and the aurora viewline gate actually mean by "the current
   * night" — `date` everywhere except while `localNightDate` is standing in for a night the parent
   * would not accept. Identical to `date` in every ordinary (solar, or in-domain night) case, so
   * every OTHER reader of `date` in this file is unaffected by this override.
   */
  const nightDate = (eventType === 'ASTRO' || eventType === 'AURORA')
    ? (localNightDate ?? date)
    : date;
  /**
   * ⚠️ Invalidates a kept-local night the moment `date` moves for any reason OTHER than this
   * component's own forwarding (adversarial review finding, BLOCKING). `localNightDate` is
   * otherwise touched in exactly one place — `selectEvRow` — but `eventType`/`date` change through
   * other paths that never cleared it: the aurora auto-jump latch (calls `onSelectDate`
   * directly), `autoEventType`, and any external `onSelectDate` the reader
   * triggers from outside this component entirely (a Coming-up card, a Best Bet, another tab).
   * Left alone, `localNightDate ?? date` always prefers the stale override over a genuinely new
   * `date` prop, forever — a kept-local aurora night from ten minutes ago would silently keep
   * steering the astro/aurora fetch effects and the viewline gate after the reader browsed
   * somewhere else entirely.
   *
   * <p>`forwardedDateRef` is what tells the two cases apart: `selectEvRow` records the value it
   * is about to forward immediately before calling `onSelectDate`, and this effect — which fires
   * on every `date` change, including the one `selectEvRow` itself caused — only clears the
   * override when the NEW `date` does not match what was just forwarded. When it matches, the
   * marker is consumed (set back to `null`) rather than left armed, so a later EXTERNAL change to
   * that same value is not mistaken for an echo of this one.
   */
  useEffect(() => {
    if (forwardedDateRef.current !== null && forwardedDateRef.current === date) {
      forwardedDateRef.current = null;
      return;
    }
    setLocalNightDate(null);
  }, [date]);

  return {
    eventType, forwardedDateRef, localNightDate, nightDate, setEventType, setLocalNightDate,
    setUserHasOverriddenEvent, userHasOverriddenEvent,
  };
}