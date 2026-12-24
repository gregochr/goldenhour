import { useEffect, useRef } from 'react';

/** Prototype: lifted from MapView by the shape codemod. */
export function useAuroraJump({ fieldOut, nightOut, props, windowStateOut }) {
  const { auroraAvailableDates, auroraNight } = nightOut;
  const { date, onSelectDate } = props;
  const { isAuroraMode } = fieldOut;
  const { localNightDate } = windowStateOut;
  /**
   * Entering aurora mode lands on the night the results are stored under.
   *
   * <p>A night is not a day. Run a forecast at 02:00 and the backend scores the window in progress
   * and stores it under <em>yesterday</em>; the map's date is a calendar date, so it opened on
   * today with nothing on it. The results were reachable — the strip carries T−2 — but not where
   * anyone would look, which made a paid run appear to have produced nothing.
   *
   * <p>Three guards, and each one is the difference between a default and a component that fights
   * its reader:
   * <ul>
   *   <li><b>Once per entry into aurora mode.</b> The latch resets only on leaving, so after the
   *       jump the strip is the reader's again — including to a night with no results.</li>
   *   <li><b>Only when the night actually has results.</b> Otherwise this would move the date to
   *       land on an equally empty day.</li>
   *   <li><b>Only when the current date has none.</b> Someone who opened the map on a scored night
   *       is already looking at what they came for.</li>
   * </ul>
   *
   * <p>Fails soft in both directions: with no {@code onSelectDate} it does nothing, and the parent
   * ignores a date that is not on the strip, so a night with aurora results but no colour forecast
   * row simply does not move the map.
   *
   * <p>⚠️ <b>Suppressed outright while a night is kept local (PR #731 review).</b> Sequence that
   * used to reach the parent regardless: pick an out-of-domain aurora row (through the window
   * control) → `localNightDate` is set and `isAuroraMode` becomes true in the SAME render → this
   * effect reacts to `isAuroraMode` changing, reads the RAW `date` prop (untouched by the pick,
   * since it was kept local rather than forwarded) and calls `onSelectDate(auroraNight)` — jumping
   * the parent to the backend's "current night" regardless of what the reader just chose. If the
   * parent accepted it, the `[date]`-keyed invalidation effect above then read the resulting prop
   * change as EXTERNAL (which, from its own narrow view, it correctly was) and cleared the very
   * selection the reader had just made. The fix is at the SOURCE rather than in the invalidation
   * effect: a `localNightDate` already means "the reader explicitly chose a night", which is the
   * latch's whole purpose already satisfied, so the auto-jump has nothing left to do. A fresh entry
   * into aurora mode with NO local selection is unaffected and still auto-jumps exactly as before —
   * this guard is additional, not a replacement for the three bullets above.
   */
  const auroraNightRequested = useRef(false);
  useEffect(() => {
    if (!isAuroraMode) {
      auroraNightRequested.current = false;
      return;
    }
    if (localNightDate != null) return;
    if (auroraNightRequested.current || !onSelectDate) return;
    // Nothing to land on yet — either no run for this night, or the fetch has not returned. Do NOT
    // latch here: `auroraAvailableDates` starts empty and arrives async, so latching on an empty
    // list would spend the one look before there was anything to look at.
    if (!auroraAvailableDates.includes(auroraNight)) return;
    // Latched HERE, before the last guard, because the decision is made at this point whether or
    // not it moves anything. Latching only on the firing path meant that entering aurora mode
    // already ON the night — the ordinary daytime case, since both default to today — left the
    // effect armed, and it then ate the reader's very next date-strip click and snapped back.
    // Reproduced in a browser, not theorised.
    auroraNightRequested.current = true;
    if (date === auroraNight || auroraAvailableDates.includes(date)) return;
    // ⚠️ `{ isNight: true }` unconditionally — `auroraNight` IS a night by construction, and after
    // UK midnight it is yesterday's date. Without the flag `resolveMapDate` reads it as a stale
    // solar date and refuses it, so the jump lands nowhere; and because the latch above is set
    // BEFORE this line, it never retries. That left the aurora tab opening on a date with no
    // results — the paid run looking empty on entry — for the whole small-hours window this jump
    // exists to serve. Found by Codex on #803, the second of the TWO `onSelectDate` call sites in
    // this file to need provenance; if a third is ever added it needs it too.
    onSelectDate(auroraNight, { isNight: true });
  }, [isAuroraMode, auroraAvailableDates, auroraNight, date, onSelectDate, localNightDate]);
}