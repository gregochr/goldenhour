import { useRef, useState } from 'react';
import { markPressed } from '../utils/pressOrder.js';
import { doorFromTrigger } from '../utils/mapDoor.js';
import { inPlaceMapHandoff, planMapHandoff } from '../utils/mapHandoff.js';

/**
 * The three channels that carry a request from {@code App} to the Map pane and the shell (shell-app-split-plan.md,
 * step A8), with the three handlers that write them and the one counter that numbers every request. Called once, at
 * the slot of the Map handoff's state: that is below the date domain's hook and the lifted briefing scores, whose
 * values the door handler reads. The counter ({@code useRef}, no effect) used to be declared much higher; nothing
 * between the two places reads it.
 *
 * <p>The three handlers are plain functions, re-created every render exactly as before; no hook or callback in here
 * is memoised.
 *
 * @param {object} options
 * @param {?{focus: ?{date: string, eventType: string}}} options.rewind the admin's rewind, read once per mount for the
 *        seed of the map handoff
 * @param {function} options.selectDate the date domain's one writer of the selection
 * @param {Array<object>} options.visibleLocations the enabled locations a trigger resolves against
 * @param {Map} options.briefingScores the evaluation scores the shell lifted
 * @param {string} options.todayStr the UK civil today
 * @param {string} options.tomorrowStr the UK civil tomorrow
 * @returns {{
 *   mapTabHandoff: ?object, locationSheetHandoff: ?object, mapFindPick: ?object, mapFindOpen: boolean,
 *   setMapFindOpen: function, openMapTabFromPlan: function, openLocationSheet: function, openFindOnMap: function
 * }} the map handoff, the sheet request, Find's pick and open state (with its setter), and the three door handlers
 */
export function useMapHandoffs({ rewind, selectDate, visibleLocations, briefingScores, todayStr, tomorrowStr }) {
  /** Monotonic counter so repeat taps on the same location re-trigger the handoff. */
  // Nonce -1 is reserved for the rewind seed `mapTabHandoff` below is initialised with, so the
  // first live handoff (nonce 0) can never repeat the seed's nonce and be swallowed by the keyed
  // effect. Not "start at 1": `AppOpenMapTabFromPlan.test.jsx` proves the handoff and tab-request
  // nonces are separate refs by their inequality on the first door, and starting here at 1 made
  // them coincide.
  const handoffNonce = useRef(0);

  /**
   * The handoff the MAP VIEW should act on.
   *
   * <p>⚠️ Found by review and reproduced at 390px (when plan-card taps still opened an overlay). The
   * shell mounts a pane once and then hides it rather than unmounting it, so once the Map tab has
   * been visited its `MapView` is alive for the rest of the session. On a phone `MapView` answers a
   * location handoff with a `BottomSheet`, which is `createPortal(…, document.body)` at
   * `z-index: 10000`, so `display: none` on the panel cannot suppress it: a handoff the reader did
   * not ask for would raise a sheet from a map that is not on screen and lock body scroll.
   *
   * <p>So the view is handed a handoff only when the reader explicitly asks to be taken to it - a
   * door (`openMapTabFromPlan`) and nothing else.
   */
  const [mapTabHandoff, setMapTabHandoff] = useState(() => (rewind?.focus ? {
    // The rewind's window, as a map-sourced handoff: `source: 'map'` is the one shape that selects
    // a window as an EXPLICIT choice (so the auto-selection effect cannot replace it a tick later)
    // while carrying no lens — no floor, tier, scope or camera to overwrite. It opens nothing: every device opens on
    // This week.
    source: 'map',
    eventType: rewind.focus.eventType,
    date: rewind.focus.date,
    locationName: null,
    nonce: -1, // reserved for this seed — see `handoffNonce` above
  } : null));

  /**
   * The location a four-day sheet should be opened for, asked for from the Map tab's selection
   * callout (map-tab-v2-plan.md §3 P9) — the Map door's shape, in reverse. Kept SEPARATE from
   * `mapTabHandoff`, which is the forward direction, so a handoff that arrived on some OTHER channel must not be
   * mistaken for one the reader explicitly asked for.
   */
  const [locationSheetHandoff, setLocationSheetHandoff] = useState(null);

  /**
   * A place or region the reader picked in FIND while on the Map tab (find-and-favourites-plan.md F1): fly
   * there and open its callout, or pan and frame the region. Its own channel, for the reason the two above are
   * kept apart from the others: the Map pane is never unmounted, so only an explicit pick may reach it, and
   * it is nonce'd because the same place can be picked twice running and the second pick must move the map
   * back if the reader has moved it since. Not `mapTabHandoff`: that channel is a DOOR (it carries a window
   * and, from the Plan tab, the Plan's whole lens), and a Find pick keeps the reader's own window and filters.
   * `mapFindOpen` is the shell telling the pane Find is up, so the pane closes its menus (they are not dialogs).
   */
  const [mapFindPick, setMapFindPick] = useState(null);
  const [mapFindOpen, setMapFindOpen] = useState(false);
  const openFindOnMap = (pick) => setMapFindPick({ ...pick, nonce: handoffNonce.current++ });

  /**
   * Open one location's four-day sheet, asked for from the Map tab's selection callout.
   *
   * <p>⚠️ <b>The move off the map is the callout's choice, not this function's.</b> The callout has two routes into the same sheet and they differ only in where
   * the reader ends up: the clamped prose's `Four days here ›` opens it OVER the map, so closing it
   * puts the reader back on the callout they pressed it from (an owner ask — "I'd like it to stay
   * with the map behind, then I can back track on my user journey"), while the actions row's
   * `Open in Plan` names the screen and still goes there. `spot.inPlan` carries which, and
   * `WindowFirstShell`'s handoff effect performs the move ITSELF: it closes the layers and then writes
   * `sheetSpot` in the SAME synchronous body (i.e. the same React batch), which is the whole reason
   * the sheet survives the dialog-clearing. Two channels would put those two writes
   * in two effects and make the outcome depend on their declaration order.
   *
   * @param {{id: *, name: string, regionName: ?string, inPlan: boolean, date: ?string,
   *        targetType: ?string}} spot the sheet's own identity shape
   *        (`id`, `name`, `regionName`), the destination flag, and the window the map is
   *        on (which the shell turns into the sheet's `focusWindowKey`) — all built by
   *        `MapView.jsx`'s caller
   */
  const openLocationSheet = (spot) => {
    setLocationSheetHandoff({ ...spot, nonce: handoffNonce.current++ });
  };

  /**
   * A door from the Plan tab onto the Map tab (doors D2, `plan-to-map-doors-plan.md` §3 D2 task 1)
   * — `door = {date, targetType, region: ?string, minRating: ?number, limitMinutes: ?number,
   * locationName: ?string}`, already carrying the Plan's own lens values (read at the moment of the
   * tap by `WindowFirstShell`'s internal `openMapTab`, never re-read here).
   *
   * <p>Rides the `mapTabHandoff` channel documented above: the Map pane is never
   * unmounted, so a handoff on it must only ever arrive when the reader explicitly asked to be
   * taken there, which a door tap is. A door is told apart from a window change made in place by
   * `source: 'plan'` against `source: 'map'`.
   *
   * <p><b>Origin is deliberately NOT in the payload</b> (plan §2, §4 #1) — it is shared state the
   * Map tab already reads from the SAME `WindowFirstBriefingContext` the Plan tab does, so sending
   * it here would be the increment's own `org`-in-the-URL mistake in reverse: a parameter the map
   * never reads because it already has a truer answer to the same question.
   *
   * <p>⚠️ <b>`door.inPlace` is not a door at all</b> — it is the same footer pressed from a sheet
   * that is already OVER the map, and it takes the other branch below for the reasons stated there.
   */
  const openMapTabFromPlan = (doorOrTrigger) => {
    // Overlay convergence C1: a NORMALISED TRIGGER (`utils/mapDoor.normalizeMapTrigger`, the seven
    // producer shapes - it names its `kind`) is turned into the structured door here
    // (`utils/mapDoor.doorFromTrigger`); a plain door (no `kind`) passes through untouched.
    const door = doorOrTrigger?.kind
      ? doorFromTrigger(doorOrTrigger, {
        locations: visibleLocations,
        briefingScores,
        todayStr,
        tomorrowStr,
        // The served briefing's neighbour-outlier marks. `App` sits OUTSIDE the briefing provider, so
        // the shell (which reads it) rides them on the trigger; absent reads as none marked.
        outlierKeys: doorOrTrigger.outlierKeys,
      })
      : doorOrTrigger;
    // A night door names a night, which `resolveMapDate` (in `useMapDateDomain`) refuses as a solar date once past -
    // the `isNight` provenance every night selection records. Absent for
    // every solar door, so their call is unchanged.
    if (door.night) selectDate(door.date, { isNight: true });
    else selectDate(door.date);
    if (door.inPlace) {
      // ⚠️ The reader is ALREADY on the Map tab — the four-day sheet was opened over it by the
      // callout's `Four days here ›` peek, and this is its footer's `Show on map → <window>`. A
      // door PAYLOAD here would be actively destructive rather than merely redundant: `MapView`'s
      // landing effect writes `minRating` (and PERSISTS it to `mapFilterMinStars`), writes
      // `limitMinutes`, and — because a sheet door always carries `region: null` — calls
      // `resetToMyArea()`, which flips scope back to My area and refits the camera. So a reader who
      // had just set a 4★ floor and jumped to a region on this very map would have all three
      // silently undone by a press that only ever asked to change the WINDOW. The breadcrumb would
      // then appear over it reading "Where you came from · ← Plan", which is not where they came
      // from.
      //
      // ⚠️ `source: 'map'`, NOT an absent source. A source-less payload is no longer a handoff at
      // all (the overlay hatch's per-field effects, which set `userHasOverriddenEvent` to FALSE and
      // so let `autoEventType` replace the named window a tick later, were deleted in overlay
      // convergence C5, and the pane drops it). The payload rides the STRUCTURED channel, where the
      // event is treated as an explicit selection, and carries no lens fields at all — `MapView` skips the lens/scope/camera block
      // and the landing strip for a map-sourced one.
      setMapTabHandoff(markPressed({ ...inPlaceMapHandoff(door), nonce: handoffNonce.current++ }));
      return;
    }
    // The shell shows the view (`openMap`): this only hands the map its landing, and the view's own opener (the
    // shell's `openMap`, which called this) raises it in the same batch.
    setMapTabHandoff(markPressed({ ...planMapHandoff(door), nonce: handoffNonce.current++ }));
  };

  return {
    mapTabHandoff,
    locationSheetHandoff,
    mapFindPick,
    mapFindOpen,
    setMapFindOpen,
    openMapTabFromPlan,
    openLocationSheet,
    openFindOnMap,
  };
}
