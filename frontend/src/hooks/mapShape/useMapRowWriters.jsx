import { HIGH_WATER, isForwardableRow, isNightKind } from '../../utils/mapEvents.js';

/** Prototype: lifted from MapView by the shape codemod. */
export function useMapRowWriters({ datesOut, doorStateOut, nightOut, props, reachOut, windowStateOut }) {
  const { appliedPlanNightNonce, spendTopicDoor } = doorStateOut;
  const { auroraNight } = nightOut;
  const { date, onSelectDate, planHandoff } = props;
  const {
    eventType, forwardedDateRef, setEventType, setLocalNightDate, setUserHasOverriddenEvent,
  } = windowStateOut;
  const { filters, setShowUnrated } = reachOut;
  const { mapTodayStr } = datesOut;
  /**
   * Follows one EV row as an explicit choice that touches NOTHING but the window: the event, the
   * "reader chose" flag and the date forwarded to the parent. Shared by the `askWindow` effect above
   * and the night-follow effect below, which is where the rules it carries were first written down.
   * Returns false, having changed nothing, for a missing row or a solar row {@code App} would refuse.
   *
   * <p>The row goes through the same forwarding rule {@code selectEvRow} applies ({@code
   * isForwardableRow}), so the map and its parent can never name two different days. The rating-floor
   * reset {@code selectEvRow} makes on a change of event kind is deliberately NOT made: whoever calls
   * this has not asked for the reader's floor back at the default. A plain function (not a hook), like
   * {@code selectEvRow}: it reads this render's {@code mapEvents} at run time.
   *
   * @param {?object} row an EV row from {@code mapEvents}
   * @returns {boolean} whether the row was followed
   */
  function followWindowRow(row) {
    if (!row) return false;
    const forwardable = isForwardableRow(row, { todayStr: mapTodayStr, currentNightDate: auroraNight });
    // A NIGHT is astro or aurora. The daylight High-water row is dated like a solar window: it must be
    // forwardable, and it is not told to `App` as a night (`isNightKind`, never `!== SOLAR`).
    const night = isNightKind(row.kind);
    if (!night && !forwardable) return false;
    // A window followed on purpose, from ANY route (Ask, or the door's own night-follow), supersedes
    // a door night still waiting for its row: the row arriving later must not yank the map back.
    if (planHandoff) appliedPlanNightNonce.current = planHandoff.nonce;
    spendTopicDoor();
    setEventType(row.eventType);
    setUserHasOverriddenEvent(true);
    if (forwardable) {
      setLocalNightDate(null);
      if (row.date !== date) forwardedDateRef.current = row.date;
      // ⚠️ `isNight` is the ROW's kind, not a constant: `selectEvRow` and the aurora auto-jump both say a
      // night's provenance, and `App.resolveMapDate` refuses a night passed as a solar date once it is past —
      // which is every pick of the night in progress before nautical dawn, when `currentNightDate` is
      // YESTERDAY (`docs/engineering/ask-night-plan.md` §2.1). The third `onSelectDate` site to need it.
      // A past row is forwardable now (`isForwardableRow`) and `App` refuses its date without the flag.
      onSelectDate?.(row.date, { isNight: night, ...(row.past === true ? { isPast: true } : {}) });
    } else {
      // A night `App` would refuse (beyond the forecast's own dates, or the one on screen once it has
      // ended) is kept local, exactly as `selectEvRow` keeps it, so the fetches and the viewline gate land on it.
      setLocalNightDate(row.date);
    }
    return true;
  }
  /** {@link selectEvRow} without the press: the older day's landing. */
  function applyEvRow(row, { keepFilters = false } = {}) {
    // ⚠️ No reset when EITHER side is the daylight High-water row (hot-topics-by-day-plan §3 M3), in either
    // direction. Stepping sunrise -> HW -> sunset must not wipe the reader's saved star floor, and comparing
    // against "the last solar type" does not work: after sunrise -> HW the HW -> sunset step would compare
    // SUNSET with SUNRISE and reset anyway. A stop on the HW row reads as a choice to look at the same day,
    // not to change light. The accepted consequence: sunrise -> HW -> sunset keeps the filters, while
    // stepping directly from sunrise to sunset resets them, as it always did.
    // The exemption is for the High-water row's own neighbours in its day, the two solar windows; a step
    // between it and a night (astro, aurora) resets like any solar to night step.
    const isLight = (t) => t === 'SUNRISE' || t === 'SUNSET';
    const hwStep = (row.eventType === HIGH_WATER && isLight(eventType))
      || (eventType === HIGH_WATER && isLight(row.eventType));
    const typeChanged = row.eventType !== eventType && !hwStep;
    // A window the reader chose themselves spends any door night still waiting for its row.
    if (planHandoff) appliedPlanNightNonce.current = planHandoff.nonce;
    spendTopicDoor();
    setUserHasOverriddenEvent(true);
    setEventType(row.eventType);
    // The place card's own window row keeps the reader's saved star floor and toggles (one-place-card-plan.md §5):
    // stepping one place's windows is not a change of what the map is looking for.
    if (typeChanged && !keepFilters) {
      filters.resetMinStars();
      setShowUnrated(false);
      filters.resetShowStandDown();
    }
    // ⚠️ <b>`App`'s own acceptance rule, stated on the row — never a looser one.</b>
    // `localNightDate` exists for "a row whose date `App` would reject", and `App` rejects a date
    // outside the domain and one that is over (`utils/mapDates.resolveMapDate`). Forwarding a row
    // `App` refuses is the defect Codex found on #803: the pane's test lacked the parent's then-new
    // today-forward clause, so last night's astro row (offered, since the list then clipped no night,
    // and `inForecastDomain`, since `GET /api/forecast` serves `today-2` onward) cleared
    // `localNightDate`, had its forward refused, and went nowhere — a control that opens onto nothing.
    //
    // Two rows are still offered that `App` would refuse, and this keeps both local: a night beyond
    // the forecast's own dates, and the night on screen once it has ended (D-14's exception). The
    // night in progress, yesterday's date until dawn, is forwarded — `App` takes it as a night — so
    // it ends at dawn through `App`'s clamp like any other forwarded night. D-14 made that so: under
    // the calendar test this line used to be, a pick of it at 00:01 stayed on screen, ended, where the
    // same night picked at 23:59 moved on.
    //
    // For solar the arm WIDENS since the outcome-rating series (outcome-rating-plan.md §2 #2): a
    // served window and a D-13 filler are `date >= todayStr`, and a PAST row (an elapsed, unserved
    // window with forecast rows) is forwarded too — with the `isPast` flag below, because
    // `App.resolveMapDate` refuses a date before today without it.
    if (isForwardableRow(row, { todayStr: mapTodayStr, currentNightDate: auroraNight })) {
      setLocalNightDate(null);
      if (row.date !== date) {
        // Recorded so the `[date]` invalidation effect above can tell this forward apart from an
        // externally-driven `date` change (adversarial review, BLOCKING) — set immediately before
        // the call, never after, since the parent may (in a real app) re-render synchronously.
        // ⚠️ Still guarded on the date actually MOVING, unlike the call below: a ref left pointing
        // at a value `date` never took would make a later external change TO that value look like
        // an echo of this forward, which is the hazard that comment describes.
        forwardedDateRef.current = row.date;
      }
      // ⚠️ Called even when the date is UNCHANGED, and that is the whole point (Codex, #803).
      // This call now carries the row's PROVENANCE as well as its date, so "the parent already has
      // this date" stopped being a reason to stay silent. Picking tonight's aurora row is the
      // common case where they match — the map already sits on today — so the skip meant `App`
      // never learned the selection named a NIGHT. Come UK midnight, `resolveMapDate` saw an
      // unflagged, now-past date, refused it, and advanced the map to tomorrow while the night the
      // reader was watching ran on until dawn. It also leaves the flag correct in the other
      // direction: a SOLAR row picked on the date a night row already occupied clears it, so the
      // night licence stays per-pick rather than sticking to whatever came after it.
      //
      // A PAST solar row (outcome-rating-plan.md §2 #2) carries the second provenance flag,
      // `isPast`, on the same terms: `App.resolveMapDate` refuses a date before today unless the
      // pick names one, and the flag is set per pick (a later pick of a live window clears it).
      // Named only when true: every other pick's call is byte for byte what it was, and `App`'s
      // `isPast` default is the safe answer for a live window.
      onSelectDate?.(row.date, {
        // `isNightKind`, not `!== SOLAR`: the daylight High-water row is neither, and `App` would
        // otherwise license a night for a date that is a plain day (hot-topics-by-day M3).
        isNight: isNightKind(row.kind),
        ...(row.past === true ? { isPast: true } : {}),
      });
    } else {
      setLocalNightDate(row.date);
    }
  }

  return { applyEvRow, followWindowRow };
}