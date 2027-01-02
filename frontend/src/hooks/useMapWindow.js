import { useEffect, useRef, useState } from 'react';
import { useAuroraStatus } from './useAuroraStatus.js';
import { getNextEventType } from '../utils/mapViewHelpers.js';
import { isNightOver, resolveRunningNight, ukDateStr } from '../utils/mapDates.js';
import { EVENT_KIND, HIGH_WATER, isForwardableRow, isNightKind } from '../utils/mapEvents.js';

/**
 * The Map's window: which event and which night are on screen, and everything that writes them on its own or for the
 * reader. Several hooks rather than one, because each keeps the slot in `MapView` that decides when its effects run
 * (mapview-split-plan.md D4). The door, warning, Ask and Find writers stay with their own steps.
 */

/**
 * The door's window, adopted DURING render. `App` moves `date` in the same batch as the handoff, but `eventType`
 * used to follow in the door's landing effect (`usePlanDoor`), so the first committed paint was the new date with the
 * OLD event. Keyed on the nonce, like that effect; `null` to start, so a mount door is adopted (0 and -1 are real
 * nonces).
 *
 * <p>⚠️ Mirrors `applyDoorWindow`'s order: `keepWindow` and `night` adopt nothing, then the named event, else auto.
 * Event, override flag and kept night go TOGETHER: the event alone would let `useLiveOnlyNight` run in the door's
 * commit with a stale override flag and queue AURORA after the landing. The effect still runs and writes the same
 * values. No ref is written here, and the render pass that sets state is discarded by React before it commits.
 *
 * @param {object} args the handoff, the auto event, the stored event and the three setters
 * @returns {string} the event for this render
 */
function useDoorWindowAdoption({
  planHandoff, autoEventType, storedEvent, setEventType, setLocalNightDate, setUserHasOverriddenEvent,
}) {
  const [seenDoor, setSeenDoor] = useState(null);
  const nonce = planHandoff?.nonce ?? null;
  if (nonce === seenDoor) return storedEvent;
  setSeenDoor(nonce);
  if (!planHandoff || planHandoff.keepWindow || planHandoff.night) return storedEvent;
  const next = planHandoff.eventType || autoEventType;
  setLocalNightDate(null);
  setUserHasOverriddenEvent(Boolean(planHandoff.eventType));
  if (!next) return storedEvent;
  setEventType(next);
  return next;
}

/**
 * The window as state, with the night kept here when `App` would refuse its date.
 *
 * @param {object} args
 * @param {Array} args.locations the places, for the first event
 * @param {?string} [args.date] the date `App` holds
 * @param {?number} [args.dateChoice] how many times something has chosen `App`'s date; with none, every move is a choice
 * @param {boolean} [args.isLite] a Lite reader, who is never told the night in progress: the calendar answers
 * @param {?object} [args.planHandoff] the door's handoff, whose window is adopted here, during render
 * @param {?string} [args.autoEventType] the forecast's own event, for a door that names none
 * @param {?object} [args.served] the served night in progress ({@code mapSequences.servedRunningNight})
 * @param {boolean} [args.nightsReady] whether the served nights have answered
 * @param {boolean} [args.emptyNight] Night was switched to with nothing to show: no night is on screen
 * @returns {object} the event, the kept night, their setters, the forwarding ref and the night on screen
 */
export function useMapWindowState({
  locations, date, dateChoice = null, isLite = false, planHandoff = null, autoEventType = null,
  served = null, nightsReady = false, emptyNight = false,
}) {
  const [userHasOverriddenEvent, setUserHasOverriddenEvent] = useState(false);
  const [storedEvent, setEventType] = useState(() => getNextEventType(locations, date));
  /**
   * The EV-ownership forwarding rule's local half (map-tab-v2-plan.md §3 P6). A night (astro or
   * aurora) EV row `App` would reject cannot be forwarded through `onSelectDate` — one whose date is
   * not in `forecastDates` (`App`'s `allDates.includes` check), or whose night is over (the ended
   * night D-14 keeps on screen) — so this pane keeps it locally instead
   * (`utils/mapEvents.isForwardableRow`). Cleared the moment a forwardable row is picked, so a stale
   * override cannot survive past the selection that would have superseded it.
   */
  const [localNightDate, setLocalNightDate] = useState(null);
  const eventType = useDoorWindowAdoption({
    planHandoff, autoEventType, storedEvent, setEventType, setLocalNightDate, setUserHasOverriddenEvent,
  });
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
   * every OTHER reader of `date` in `MapView` is unaffected by this override.
   */
  const isNightEvent = eventType === 'ASTRO' || eventType === 'AURORA';
  const nightOfDate = isNightEvent ? (localNightDate ?? date) : date;
  const nightDate = isNightEvent && emptyNight ? null : nightOfDate;
  const { status: auroraStatus } = useAuroraStatus();
  const auroraNight = resolveRunningNight(served, auroraStatus);
  const seenRef = useRef({ date, dateChoice });
  /** The kept night last seen still to end, so that its end is acted on once. */
  const ranRef = useRef(null);
  // A null status is no answer: `resolveAuroraNight` then names the calendar day, which calls a running night over.
  const nightAnswered = auroraStatus != null || isLite || nightsReady;
  /**
   * ⚠️ Invalidates a kept-local night the moment something CHOOSES another `date`, other than this
   * component's own forwarding (adversarial review finding, BLOCKING). `localNightDate` is
   * written by the row writers and cleared by the resets below, but `eventType`/`date` also change through
   * other paths that never clear it: `autoEventType` and any external `onSelectDate` the reader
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
   *
   * <p><b>The clock moving `date` is not a choice.</b> `App`'s clamp moves it at midnight and at a
   * night's end, and that used to swap a night the reader chose days ahead for tonight's. A move
   * with no new {@code dateChoice} therefore keeps a night that is not over; one that is over goes
   * with the move, as before. A night that ends while kept, with no move, goes in the effect below.
   */
  useEffect(() => {
    const seen = seenRef.current;
    seenRef.current = { date, dateChoice };
    if (seen.date === date) return;
    if (forwardedDateRef.current !== null && forwardedDateRef.current === date) {
      forwardedDateRef.current = null;
      return;
    }
    const chosen = dateChoice == null || seen.dateChoice !== dateChoice;
    const over = (kept) => nightAnswered && isNightOver(kept, { todayStr: ukDateStr(), nightDate: auroraNight });
    setLocalNightDate((kept) => (!chosen && kept != null && !over(kept) ? kept : null));
  }, [date, dateChoice, auroraNight, nightAnswered]);
  // A kept night that ENDS goes, though `date` moved at midnight while it was still running and will not move again at
  // dawn. Only the change from running to over is acted on.
  useEffect(() => {
    if (localNightDate == null) {
      ranRef.current = null;
    } else if (auroraStatus != null || nightsReady) {
      if (!isNightOver(localNightDate, { todayStr: ukDateStr(), nightDate: auroraNight })) {
        ranRef.current = localNightDate;
      } else if (ranRef.current === localNightDate) {
        void (async () => setLocalNightDate(null))();
      }
    }
  }, [localNightDate, auroraStatus, auroraNight, nightsReady]);
  return {
    userHasOverriddenEvent, setUserHasOverriddenEvent, eventType, setEventType, localNightDate, setLocalNightDate,
    forwardedDateRef, nightDate,
  };
}

/**
 * The one reset no reader asked for: following the forecast's own event until the reader chooses a window.
 *
 * @param {object} args the auto-selected event, whether the reader has chosen, and the setters
 */
export function useMapWindowResets({
  autoEventType, userHasOverriddenEvent, setEventType, setLocalNightDate,
}) {
  // Apply the auto-selected event type when forecast data arrives, unless the user
  // has already manually chosen an event type this session.
  useEffect(() => {
    if (!userHasOverriddenEvent && autoEventType) {
      // Inline async wrapper satisfies react-hooks/set-state-in-effect while the
      // setState still applies synchronously this tick.
      void (async () => {
        setEventType(autoEventType);
        // A fresh auto-selection from a new forecast payload supersedes any night this pane was
        // previously keeping local on its own (adversarial review, BLOCKING).
        setLocalNightDate(null);
      })();
    }
  }, [autoEventType, userHasOverriddenEvent, setEventType, setLocalNightDate]);
}

/**
 * A map with NO solar row opens on the live aurora night (overlay convergence C3, plan §3 C3).
 * `hideDayCard` is the precedent for a tab that stands with no event; this is the same tab with
 * one night to offer — the night's row LIVE or STORED (a stored run is selected for the same reason:
 * the selected-night fetch that gives its row a best is made only in aurora mode). ⚠️ Only on the
 * aurora-only tab: a real alert, NO forecast row anywhere (`noForecastAtAll` — derived from the
 * locations, so a hides-only forecast, whose comfort card must stay, never enters aurora), no solar
 * row and no event named by the forecast (`autoEventType`). A map that has any solar window opens
 * exactly as it always did, and only until the reader makes a choice (`userHasOverriddenEvent`). The
 * effect runs on the row's arrival, not on mount: the night's row appears once the alert is known.
 */
export function useLiveOnlyNight({
  realAlert, noForecastAtAll, autoEventType, mapEvents, auroraNight, userHasOverriddenEvent, eventType, setEventType,
}) {
  const liveNightOnlyRow = realAlert && noForecastAtAll && !autoEventType
    && !mapEvents.some((row) => row.kind === EVENT_KIND.SOLAR)
    && mapEvents.some((row) => row.kind === EVENT_KIND.AURORA && row.date === auroraNight);
  useEffect(() => {
    if (!liveNightOnlyRow || userHasOverriddenEvent || eventType === 'AURORA') return;
    void (async () => setEventType('AURORA'))();
  }, [liveNightOnlyRow, userHasOverriddenEvent, eventType, setEventType]);
}

/**
 * The ways a row becomes the window: followed for the reader by a door, a warning or Ask, picked by them, or landed on
 * from an older day. Plain functions, new on every render, reading what that render holds.
 *
 * @param {object} args the window's state and setters, the two refs a choice spends, and what a pick resets
 * @returns {{followWindowRow: function, selectEvRow: function, applyEvRow: function}}
 */
export function useMapRowWriters({
  mapTodayStr, auroraNight, date, eventType, setEventType, setUserHasOverriddenEvent, setLocalNightDate, forwardedDateRef,
  appliedPlanNightNonceRef, planHandoff, spendTopicDoor, onSelectDate, mapScreen, filters, setShowUnrated,
  onRowChosen = () => {},
}) {
  /**
   * Follows one EV row as an explicit choice that touches NOTHING but the window: the event, the
   * "reader chose" flag and the date forwarded to the parent. Shared by `MapView`'s `askWindow` effect,
   * its night-follow effect (where the rules it carries were first written down) and the warning lens.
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
    const isNight = isNightKind(row.kind);
    if (!isNight && !forwardable) return false;
    // A window followed on purpose, from ANY route (Ask, or the door's own night-follow), supersedes
    // a door night still waiting for its row: the row arriving later must not yank the map back.
    if (planHandoff) appliedPlanNightNonceRef.current = planHandoff.nonce;
    spendTopicDoor();
    onRowChosen(row);
    setEventType(row.eventType);
    setUserHasOverriddenEvent(true);
    if (forwardable) {
      setLocalNightDate(null);
      if (row.date !== date) forwardedDateRef.current = row.date;
      // ⚠️ `isNight` is the ROW's kind, not a constant: `selectEvRow` says a
      // night's provenance, and `App.resolveMapDate` refuses a night passed as a solar date once it is past —
      // which is every pick of the night in progress before nautical dawn, when `currentNightDate` is
      // YESTERDAY (`docs/engineering/ask-night-plan.md` §2.1). The third `onSelectDate` site to need it.
      // A past row is forwardable now (`isForwardableRow`) and `App` refuses its date without the flag.
      onSelectDate?.(row.date, { isNight, ...(row.past === true ? { isPast: true } : {}) });
    } else {
      // A night `App` would refuse (beyond the forecast's own dates, or the one on screen once it has
      // ended) is kept local, exactly as `selectEvRow` keeps it, so the fetches and the viewline gate land on it.
      setLocalNightDate(row.date);
    }
    return true;
  }

  /**
   * Picking a row from the window control — map-tab-v2-plan.md §3 P6's EV-ownership paragraph.
   *
   * <p><b>`onSelectDate` is forwarded only for a row `App` will accept</b>
   * (`utils/mapEvents.isForwardableRow`): its date must be one the forecast endpoint actually
   * returned (`forecastDates`, D-13's own domain) and must not be over — by the calendar for a solar
   * row, by the night test for a night row. `App`'s `effectiveDate` guard rejects anything else, so
   * forwarding it would silently do nothing there while this component moved on regardless — the two
   * would then show different nights with nothing telling either of them so. A row that fails the
   * test keeps `localNightDate` instead, which every reader in `MapView` that needs "the current night"
   * (the astro/aurora fetch effects, the aurora viewline gate, `getContentProps`) consults
   * through {@code nightDate} rather than the raw prop.
   *
   * <p>Filters reset only when the KIND actually changes — the same condition
   * the removed {@code ForecastTypeSelector}'s {@code onChange} reset unconditionally on, since
   * every one of its presses IS a kind change. Stepping between two dates of the same kind (the
   * old {@code DateStrip}'s entire job) must not silently clear a star floor or the
   * unknown toggle the reader only just set.
   */
  function selectEvRow(row, options) {
    // The reader's own press: it overtakes any Ask choice made before it.
    mapScreen?.overtakeAsk?.();
    applyEvRow(row, options);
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
    if (planHandoff) appliedPlanNightNonceRef.current = planHandoff.nonce;
    spendTopicDoor();
    onRowChosen(row);
    setUserHasOverriddenEvent(true);
    setEventType(row.eventType);
    // The place card's own window row keeps the reader's saved star floor and toggles (one-place-card-plan.md §5):
    // stepping one place's windows is not a change of what the map is looking for.
    if (typeChanged && !keepFilters) {
      filters.resetMinStars();
      setShowUnrated(false);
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

  return { followWindowRow, selectEvRow, applyEvRow };
}
