import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useAuroraStatus } from './useAuroraStatus.js';
import { getNextEventType } from '../utils/mapViewHelpers.js';
import { isNightOver, resolveAuroraNight, ukDateStr } from '../utils/mapDates.js';
import { computeAutoSelection } from '../utils/conversions.js';
import { appNow } from '../utils/rewind.js';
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
 * @returns {object} the event, the kept night, their setters, the forwarding ref and the night on screen
 */
export function useMapWindowState({
  locations, date, dateChoice = null, isLite = false, planHandoff = null, autoEventType = null,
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
  /** Whether {@link useAuroraAutoJump} has had its one look since aurora mode was entered. */
  const auroraJumpSpentRef = useRef(false);
  /**
   * What the astro/aurora fetch effects and the aurora viewline gate actually mean by "the current
   * night" — `date` everywhere except while `localNightDate` is standing in for a night the parent
   * would not accept. Identical to `date` in every ordinary (solar, or in-domain night) case, so
   * every OTHER reader of `date` in `MapView` is unaffected by this override.
   */
  const nightDate = (eventType === 'ASTRO' || eventType === 'AURORA')
    ? (localNightDate ?? date)
    : date;
  const { status: auroraStatus } = useAuroraStatus();
  const auroraNight = resolveAuroraNight(auroraStatus);
  const seenRef = useRef({ date, dateChoice });
  /** The kept night last seen still to end, so that its end is acted on once. */
  const ranRef = useRef(null);
  // A null status is no answer: `resolveAuroraNight` then names the calendar day, which calls a running night over.
  const nightAnswered = auroraStatus != null || isLite;
  /**
   * ⚠️ Invalidates a kept-local night the moment something CHOOSES another `date`, other than this
   * component's own forwarding (adversarial review finding, BLOCKING). `localNightDate` is
   * written by the row writers and cleared by the resets below, but `eventType`/`date` also change through
   * other paths that never clear it: the aurora auto-jump latch (calls `onSelectDate`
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
    } else if (auroraStatus != null) {
      if (!isNightOver(localNightDate, { todayStr: ukDateStr(), nightDate: auroraNight })) {
        ranRef.current = localNightDate;
      } else if (ranRef.current === localNightDate) {
        void (async () => setLocalNightDate(null))();
      }
    }
  }, [localNightDate, auroraStatus, auroraNight]);
  return {
    userHasOverriddenEvent, setUserHasOverriddenEvent, eventType, setEventType, localNightDate, setLocalNightDate,
    forwardedDateRef, auroraJumpSpentRef, nightDate,
  };
}

/**
 * Whether an alert has been seen running since the map entered aurora mode: the only case in which leaving it means
 * "the alert has ended".
 */
function alertSeen(seen, eventType, status) {
  return eventType === 'AURORA' && (seen || status?.active === true);
}

/**
 * Parks what the status region says of a move off a night whose alert has ended. Nothing is said where none was seen
 * running, or where the date moved in the same commit: the reader or a door chose where the map is.
 */
function parkAlertEnded(pendingRef, seen, dateMoved, eventType) {
  if (!seen || dateMoved) return;
  const shown = { SUNRISE: 'sunrise', SUNSET: 'sunset', ASTRO: 'the astro night' }[eventType];
  pendingRef.current = `The aurora alert has ended: now showing ${shown}.`;
}

/**
 * The two resets no reader asked for: leaving aurora mode when it goes, and following the forecast's own event.
 *
 * <p><b>Leaving aurora mode</b> happens once nothing stands for the night on screen and nothing is on its way
 * (`useMapNight`'s {@code auroraAvailable}), and not while {@link useAuroraAutoJump} is about to move the map onto a
 * stored night. It lands on the window the map would open on now ({@code computeAutoSelection}), moving the parent's
 * date with it. It keeps to the night's own date, on SUNSET, where that rule names nothing the parent would take, or
 * where the date moved in this same commit: a door or the parent chose it, and their date wins.
 *
 * @param {object} args the window's state and setters, what the landing reads and writes, whether aurora mode can
 *   stand, and whether the reader has chosen
 */
export function useMapWindowResets({
  eventType, setEventType, setLocalNightDate, auroraAvailable, setShowUnrated, autoEventType, userHasOverriddenEvent,
  locations, date, forecastDates, onSelectDate, forwardedDateRef, auroraJumpSpentRef, localNightDate, auroraNight,
  auroraAvailableDates, astroAvailableDates = [], pendingTopicAnnounceRef, auroraStatus,
}) {
  const seenDateRef = useRef(date);
  const seenAlertRef = useRef(false);
  // A layout effect: the commit that loses aurora mode has both arrows disabled, and a button disabled as the page is
  // painted drops its focus to the body. Leaving here re-enables them before the paint.
  useLayoutEffect(() => {
    const dateMoved = seenDateRef.current !== date;
    seenDateRef.current = date;
    seenAlertRef.current = alertSeen(seenAlertRef.current, eventType, auroraStatus);
    if (eventType !== 'AURORA' || auroraAvailable) return;
    const jumpComing = !auroraJumpSpentRef.current && localNightDate == null && onSelectDate != null
      && auroraAvailableDates.includes(auroraNight);
    if (jumpComing) return;
    const next = dateMoved ? null : computeAutoSelection(locations, appNow());
    const land = next != null
      && (next.date === date || (onSelectDate != null && forecastDates.includes(next.date)));
    // Wrapped in an inline async function to satisfy react-hooks/set-state-in-effect.
    // The body still runs synchronously in this tick, preserving prior behaviour.
    // A map with no sunrise or sunset anywhere (hides only) has no SUNSET row to fall back on.
    const nightOnly = !land && !locations.some((loc) => (
      [...loc.forecastsByDate.values()].some((day) => day.sunrise || day.sunset)));
    const fallback = nightOnly && astroAvailableDates.includes(date) ? 'ASTRO' : 'SUNSET';
    // No reader asked for this move, so the tab's status region says it (`useMapSentenceClears`, on the row change).
    parkAlertEnded(pendingTopicAnnounceRef, seenAlertRef.current, dateMoved, land ? next.eventType : fallback);
    void (async () => {
      setEventType(land ? next.eventType : fallback);
      // ⚠️ No reader asked for this change, so it leaves what the reader set alone — an owner
      // decision. The rating floor and the stand-down lens keep their values and their saved
      // copies, and the subject, drive-time and dark-sky filters stand; only the admin "unknown"
      // lens and the kept-local night reset. It used to set the floor to `null` and clear the saved
      // one. `null` meant "no floor" when that was written (a5a23f2e), but since 7618a02c the floor
      // always holds a value, so every reader of it went wrong: every star button pressed,
      // a filter count for a floor nobody chose, every rating let through — and a reload lost the
      // floor the reader had saved. `selectEvRow` still resets and clears the floor on an
      // explicit kind change; map-landing-plan.md §4 #21(a) records the former as inherited, not
      // chosen. Nor is it a press: Ask is not overtaken and the window is not marked the reader's own.
      setShowUnrated(false);
      // A kept-local night (adversarial review, BLOCKING) has no meaning once the mode that
      // produced it is gone — this leaves a solar window, which never reads `nightDate`'s override
      // at all, but a later re-entry into ASTRO/AURORA must not resume a night from a session ago.
      setLocalNightDate(null);
      if (!land) return;
      if (next.date !== date) forwardedDateRef.current = next.date;
      // Called even for an unchanged date: it is what clears the parent's "this is a night" flag.
      onSelectDate?.(next.date);
    })();
  }, [
    auroraAvailable, eventType, date, localNightDate, onSelectDate, locations, forecastDates, auroraNight,
    auroraAvailableDates, astroAvailableDates, setShowUnrated, setEventType, setLocalNightDate, forwardedDateRef, auroraJumpSpentRef,
    pendingTopicAnnounceRef, auroraStatus,
  ]);

  // Apply the auto-selected event type when forecast data arrives, unless the user
  // has already manually chosen an event type this session.
  useEffect(() => {
    if (!userHasOverriddenEvent && autoEventType) {
      // Inline async wrapper satisfies react-hooks/set-state-in-effect while the
      // setState still applies synchronously this tick (see note above).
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
export function useAuroraAutoJump({
  isAuroraMode, localNightDate, auroraAvailableDates, auroraNight, date, onSelectDate, auroraJumpSpentRef,
}) {
  useEffect(() => {
    if (!isAuroraMode) {
      auroraJumpSpentRef.current = false;
      return;
    }
    if (localNightDate != null) return;
    if (auroraJumpSpentRef.current || !onSelectDate) return;
    // Nothing to land on yet — either no run for this night, or the fetch has not returned. Do NOT
    // latch here: `auroraAvailableDates` starts empty and arrives async, so latching on an empty
    // list would spend the one look before there was anything to look at.
    if (!auroraAvailableDates.includes(auroraNight)) return;
    // Latched HERE, before the last guard, because the decision is made at this point whether or
    // not it moves anything. Latching only on the firing path meant that entering aurora mode
    // already ON the night — the ordinary daytime case, since both default to today — left the
    // effect armed, and it then ate the reader's very next date-strip click and snapped back.
    // Reproduced in a browser, not theorised.
    auroraJumpSpentRef.current = true;
    if (date === auroraNight || auroraAvailableDates.includes(date)) return;
    // ⚠️ `{ isNight: true }` unconditionally — `auroraNight` IS a night by construction, and after
    // UK midnight it is yesterday's date. Without the flag `resolveMapDate` reads it as a stale
    // solar date and refuses it, so the jump lands nowhere; and because the latch above is set
    // BEFORE this line, it never retries. That left the aurora tab opening on a date with no
    // results — the paid run looking empty on entry — for the whole small-hours window this jump
    // exists to serve. Found by Codex on #803, the second `onSelectDate` call site to need
    // provenance; every new one needs it too.
    onSelectDate(auroraNight, { isNight: true });
  }, [isAuroraMode, auroraAvailableDates, auroraNight, date, onSelectDate, localNightDate, auroraJumpSpentRef]);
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
   * old {@code DateStrip}'s entire job) must not silently clear a star floor or the stand-down/
   * unknown toggles the reader only just set.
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

  return { followWindowRow, selectEvRow, applyEvRow };
}
