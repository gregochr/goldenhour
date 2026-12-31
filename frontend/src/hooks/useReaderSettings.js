import {
  useCallback, useEffect, useMemo, useReducer, useRef, useState,
} from 'react';
import { getSettings, markPlacesHintDismissed, saveMapTideMode } from '../api/settingsApi.js';
import useReaderInterests, { useShownInterests } from './useReaderInterests.js';
import { interestsRecordOf, mergeAnswer, patchInterests } from '../utils/interests.js';
import { createSettingSaveQueue, keepSettingSaveLineOpen, saveSettingInTurn } from '../utils/settingSaveQueue.js';

/** Nothing on record yet: the home is not known, and neither counter has moved. */
export const INITIAL_RECORD = { settings: undefined, homeSettingsVersion: 0, driveTimesVersion: 0 };

/** The fields of a settings response the page keeps about the home. */
function homeFieldsOf(settings) {
  return {
    homePostcode: settings?.homePostcode ?? null,
    homeLatitude: settings?.homeLatitude ?? null,
    homeLongitude: settings?.homeLongitude ?? null,
    homePlaceName: settings?.homePlaceName ?? null,
    driveTimesCalculatedAt: settings?.driveTimesCalculatedAt ?? null,
    // STRICT: only a literal `true` from the server prompts. A response without the field (an older
    // server, a mock) never does, so nothing that predates the flag changes behaviour.
    postcodePromptDue: settings?.postcodePromptDue === true,
    // STRICT, like the prompt's: only a literal `true` shows the one-time Bookmark hint (screen-spec.md D8).
    placesHintDue: settings?.placesHintDue === true,
    // What the reader shoots (night-nav-plan.md contract 3).
    ...interestsRecordOf(settings),
  };
}

/** The fields that make no counter move, but whose change must still make a new record. */
const PROMPT_FIELDS = ['postcodePromptDue', 'placesHintDue', 'nightSkyEvents', 'darkSkyNights', 'interestsAsked'];

/** The server's own "has the home moved" test (`UserSettingsService.originMoved`): exact equality. */
function sameHome(a, b) {
  return a.homePostcode === b.homePostcode
    && a.homeLatitude === b.homeLatitude
    && a.homeLongitude === b.homeLongitude;
}

/**
 * Whether two drive-time stamps name the same instant. Compared as instants, not as strings: the
 * server hands a recalculation's stamp back from its clock — nanoseconds on Linux — and stores it
 * to the microsecond, so every later answer spells the same instant differently. The millisecond
 * of slack covers the database's rounding into the next millisecond; two real recalculations are
 * minutes apart at the least.
 */
function sameStamp(a, b) {
  if (a === b) return true;
  if (a == null || b == null) return false;
  const at = Date.parse(a);
  const bt = Date.parse(b);
  if (Number.isNaN(at) || Number.isNaN(bt)) return false;
  return Math.abs(at - bt) <= 1;
}

/**
 * The record after a recalculation. The server measures from the home it has stored, which is the one
 * on record once any save has landed — never the settings dialog's own copy, which a save landing under
 * the spinner has overtaken. So only the stamp is taken, and only the drive-time counter moves.
 */
function recalculatedRecord(record, calculatedAt) {
  const prev = record.settings;
  if (prev !== undefined && sameStamp(prev.driveTimesCalculatedAt, calculatedAt)) return record;
  return {
    ...record,
    settings: prev === undefined ? prev : { ...prev, driveTimesCalculatedAt: calculatedAt },
    driveTimesVersion: record.driveTimesVersion + 1,
  };
}

/**
 * Applies an answer to the record, moving a counter only where it differs from what is on record:
 * the page's own mount read (`read`), a settings answer from the dialog (`answer`), or a
 * recalculation's new stamp (`recalculated`). Exported for its own tests: the rules are the whole
 * of what makes a counter move.
 */
export function recordReducer(record, action) {
  const prev = record.settings;
  if (action.type === 'recalculated') return recalculatedRecord(record, action.calculatedAt);
  if (action.type === 'interests') return patchInterests(record, action.settings);
  const next = mergeAnswer(homeFieldsOf(action.settings), prev, action.keepInterests);
  if (action.type === 'read') return { ...record, settings: next };
  // An answer while nothing is on record — the mount read unanswered or failed — counts as a
  // change, so the reads keyed on the counters are asked again rather than left as they were.
  const moved = prev === undefined || !sameHome(prev, next);
  // A save does not geocode, so its response carries no place name; for the same home, the one
  // on record still names it.
  if (!moved && next.homePlaceName == null) next.homePlaceName = prev.homePlaceName;
  const drivesChanged = prev === undefined
    || !sameStamp(prev.driveTimesCalculatedAt, next.driveTimesCalculatedAt);
  // The prompt flag is part of the record too: a dismissal's answer changes nothing else (same home,
  // same stamp, no place name), so without this test the early return would drop it.
  const promptChanged = prev !== undefined && PROMPT_FIELDS.some((field) => prev[field] !== next[field]);
  if (!moved && !drivesChanged && !promptChanged && prev.homePlaceName === next.homePlaceName) {
    return record;
  }
  return {
    settings: next,
    homeSettingsVersion: record.homeSettingsVersion + (moved ? 1 : 0),
    driveTimesVersion: record.driveTimesVersion + (drivesChanged ? 1 : 0),
  };
}

/**
 * The Map tab's tide mode: what is shown, the reader's line of saves, and how the mount read's answer is
 * taken. See {@link useReaderSettings}'s paragraph on it.
 *
 * @returns {{mapTideMode: ('auto'|'always'|'off'), saveTideMode: function, applyReadTideMode: function}}
 *          both functions keep their identity
 */
function useMapTideMode() {
  // The Map tab's persisted tide mode (map-mobile-sheet-plan.md M4). 'auto' is both the default
  // before the mount read answers and what a null (never-chosen) server value means.
  const [mapTideMode, setMapTideMode] = useState('auto');
  // The last mode the SERVER is known to hold — the rollback baseline `saveTideMode` reverts to on
  // a failed save. Never the pre-session value and never a choice that was itself queued but never
  // sent: only a landed save (the mount read, or a save's own success) moves it.
  const tideModeBaseline = useRef('auto');
  // The page's one line of tide-mode saves — see the paragraph on this in `useReaderSettings`' doc. Reuses
  // `settingSaveQueue.js`.
  const [tideSaveQueue] = useState(createSettingSaveQueue);
  useEffect(() => keepSettingSaveLineOpen(tideSaveQueue), [tideSaveQueue]);
  // The tide mode's OWN order, apart from the answers' order in `useReaderSettings` (a Codex finding on #925, the
  // second on this point): a tide save that took part in the shared order — at press time or at
  // landing — could outrank the mount read whichever of the two landed first, and the read's
  // OTHER answers (home, last-seen date) were dropped with it. So a tide choice never
  // touches `order`; it is ranked only against other tide choices. `chosen` counts presses (the
  // newest press is the only one allowed to move what is shown), `landed` counts saves that
  // reached the server (the mount read may set the baseline only while none has).
  const tideOrder = useRef({ chosen: 0, landed: 0 });

  /**
   * The mount read's tide mode, applied only while no choice has been made — a press during that read
   * is newer than anything the read can say about the tide, and the save that follows it owns the
   * baseline once it lands. The read's other answers are applied regardless: the tide never gates them
   * (see `tideOrder`). Kept one object, since the mount read depends on it.
   */
  const applyReadTideMode = useCallback((settings) => {
    const tideMode = settings?.mapTideMode ?? 'auto';
    if (tideOrder.current.landed === 0) tideModeBaseline.current = tideMode;
    if (tideOrder.current.chosen === 0) setMapTideMode(tideMode);
  }, []);

  /**
   * Saves a chosen Map tab tide mode (map-mobile-sheet-plan.md M4 task 4), through this hook's own
   * line of tide-mode saves — one save in flight at a time, a newer choice queued behind an
   * older, not-yet-started one superseding it (`settingSaveQueue.js`'s rules, reused unchanged).
   *
   * <p>Sets the mode at once — the newest choice is always what the reader sees while its save is
   * out — and takes <b>no part in the answers' order</b> {@code order}: the tide has an order of its
   * own ({@code tideOrder}), so neither a press nor a landing can outrank the mount read, and the
   * read applies everything it carries except a tide mode a press has already overtaken. ⚠️ Two
   * earlier cuts had it in the shared order — claimed at press time (M4's review: a press during
   * a slow read dropped the whole read), then at landing (Codex on #925: a save landing before
   * the read did the same) — and both dropped home and last-seen date with the tide mode.
   * Only the <b>newest</b> press moves what is shown (Codex on #925 again): an older choice landing
   * or failing after a newer press leaves the newer choice on screen. Reverts to
   * {@code tideModeBaseline.current} (the last mode the SERVER is known to hold) if this choice's
   * own turn ends in {@code 'failed'}; does nothing on {@code 'superseded'} or {@code 'ended'},
   * since a newer choice's own call already owns what is shown.
   *
   * @param {'auto'|'always'|'off'} mode the reader's choice
   * @returns {Promise<'saved'|'failed'|'superseded'|'ended'>} settles when this choice's turn ends
   */
  const saveTideMode = useCallback(async (mode) => {
    tideOrder.current.chosen += 1;
    const mine = tideOrder.current.chosen;
    const newest = () => tideOrder.current.chosen === mine;
    setMapTideMode(mode);
    const outcome = await saveSettingInTurn(tideSaveQueue, mode, {
      save: saveMapTideMode,
      onSaved: (updated, savedMode) => {
        const landed = updated?.mapTideMode ?? savedMode;
        tideOrder.current.landed += 1;
        tideModeBaseline.current = landed;
        // Shown only while this is still the newest press: an older choice landing after a newer
        // one was pressed must not put the older mode back for the newer save's whole flight.
        if (newest()) setMapTideMode(landed);
      },
    });
    if (outcome === 'failed' && newest()) {
      setMapTideMode(tideModeBaseline.current);
    }
    return outcome;
  }, [tideSaveQueue]);

  return { mapTideMode, saveTideMode, applyReadTideMode };
}

/**
 * The home as the page reads it, from the record's settings (see "Three states for the home" on
 * {@link useReaderSettings}).
 *
 * @param {object|undefined} settings the record's settings
 */
function useHomeValues(settings) {
  const known = settings !== undefined;
  const lat = settings?.homeLatitude;
  const lon = settings?.homeLongitude;
  // Memoised on the coordinates, so an answer that leaves them alone keeps the object — the map
  // is `React.memo`'d and its label and pin layers repaint on this object's identity.
  const homeCoords = useMemo(() => {
    if (!known) return undefined;
    return lat != null && lon != null ? { lat, lon } : null;
  }, [known, lat, lon]);
  const homePlace = known ? (settings.homePlaceName || settings.homePostcode || null) : undefined;
  return { homeCoords, homePlace };
}

/**
 * The one-time "Your places appear here" hint (screen-spec.md D8): due while the server says so, and hidden at once by
 * a dismissal here (the write follows). Unknown is false, as the postcode prompt's is.
 *
 * @param {boolean} serverDue whether the record says it is due
 */
function usePlacesHint(serverDue) {
  const [gone, setGone] = useState(false);
  /** The hint's ✕: hide it at once, then write the flag. A failed write leaves it hidden for this session only. */
  const dismissPlacesHint = useCallback(() => {
    setGone(true);
    markPlacesHintDismissed().catch(() => {});
  }, []);
  /**
   * The reader saved a favourite while the hint was due: the server has stamped the flag (the first favourite of any
   * kind does), so patch it down here with no write, and a remount of the shell can never bring the hint back.
   */
  const settlePlacesHint = useCallback(() => setGone(true), []);
  return { placesHintDue: serverDue && !gone, dismissPlacesHint, settlePlacesHint };
}

/**
 * The reader's own settings as this page knows them — the home, the Coming up last-seen date and
 * the map's tide mode — and the two counters the reads derived from the home key on.
 *
 * <p><b>One read, then the settings dialog's answers.</b> `GET /api/user/settings` is asked once,
 * when the page mounts. After that the page learns of a change only from answers the settings
 * dialog already holds, never from a read of its own: the dialog's read on opening
 * ({@code startSettingsRead}), a saved home's response ({@code homeSaved}), a recalculation's new
 * stamp ({@code driveTimesRecalculated}). The
 * page used to read the settings twice — once in the Plan provider for the tick line's home and
 * the Coming up latch, once in `App` for the map's home — each on mount and on every
 * close of the dialog, and either could fail or land out of order on its own:
 * <ul>
 *   <li>The tick line's home, the map's HOME marker, reach rings and ⌂ control, and the Plan tab's
 *       home dot now read this one record, where the two reads could split them — one on the new
 *       home and one on the old, or one of them on none.</li>
 *   <li>A saved home is known the moment its save lands, because the answer is the save's own
 *       response. A read after it that failed used to blank the tick line's home.</li>
 *   <li>Opening the dialog reconciles the page with the server, so a home or its drive times changed
 *       elsewhere — on another device, by the nightly drive-time job, or by a save whose response was
 *       lost — are picked up there. Closing the dialog used to do that by re-reading everything,
 *       whether or not anything had changed.</li>
 * </ul>
 *
 * <p><b>The newest ASKED answer wins, whichever lands last.</b> Each read is numbered when it is
 * made — the page's own, and each opening of the dialog — and a save is numbered when it lands,
 * since its answer is the server's state from then. An answer numbered below the newest one applied
 * is dropped. That keeps the mount read from overwriting anything the dialog has said (the dialog
 * cannot open before the page has mounted), a dialog closed before its read answered — the server
 * geocodes on every GET, so a read can be slow — from putting back what a later opening or save
 * has said, and a dialog reopened while a save was out from undoing the save with a read the server
 * answered first. It also settles a React StrictMode remount, whose two mount reads are numbered in
 * turn. This is the order rule a poll uses, and for the same reason: every read asks the same
 * question — what the settings are now — so the newest asked is the best answer there is.
 *
 * <p><b>The counters move only on a real change</b>, which is what makes it right for the reads
 * keyed on them to drop a request a newer move supersedes. {@code homeSettingsVersion} moves when
 * an answer's home differs from the one on record — postcode or coordinates, by the exact test the
 * server's `originMoved` makes — and {@code driveTimesVersion} when its drive-time stamp names a
 * different instant. The Plan provider's reach fetch keys on both, the masthead's light on the
 * first. So re-saving the same postcode moves neither, and a recalculation moves only the second:
 * the light, which it cannot change, is not asked again. An answer that arrives while nothing is on
 * record moves both, so opening the dialog after a failed page-load read retries the reads keyed
 * on them.
 *
 * <p><b>Three states for the home.</b> {@code undefined} is "not known" — the mount read
 * unanswered or failed, with no answer from the dialog since; {@code null} is the server saying no
 * postcode is saved; otherwise the home. {@code homePlace} and {@code homeCoords} keep them apart,
 * and the map's ⌂ control depends on it: it tells a reader with {@code null} to set a postcode,
 * which a failed read is no evidence for, and makes no claim at all while the home is unknown.
 *
 * <p><b>The last-seen date</b> comes from the mount read and from the Coming up tab's own writes
 * ({@code setComingUpLastSeenDate}, handed to the Plan provider). The dialog's read fills it only
 * while it is unknown and never overwrites it, so an answer read before a `Mark seen` landed cannot
 * put an older date back.
 *
 * <p><b>The Map tab's tide mode</b> (map-mobile-sheet-plan.md M4 — Auto/Always/Off, no UI yet)
 * owns its OWN line of saves ({@code settingSaveQueue.js}'s mechanics): this phase has no settings
 * control for it, so this hook is the line's only owner, held open for as long as it is mounted
 * (one instance, owned by `App`), and the mode is threaded to the map as a prop. {@code saveTideMode}
 * sets the mode at once (optimistic), then reverts to the last mode the SERVER is known to hold —
 * never a queued choice that was itself never sent, and never the pre-session value — if that
 * choice's own turn ends in failure. A choice already sent cannot be recalled, so a later failure
 * can only ever mean the LATEST choice failed; the line still guarantees the newest queued choice
 * is the one sent.
 *
 * <p><b>What the reader shoots</b> ({@code interests}, {@code interestsDue}) rides the record too. A save's answer
 * ({@code interestsSaved}, from the first-visit prompt or {@code chooseInterests}) changes only those fields and takes
 * no part in the answers' order; an answer numbered before the newest such save keeps the pair on record, and a saved
 * home's never changes it. {@code interestsDue} is true only while the server says it has not asked.
 *
 * <p><b>The postcode prompt's flag</b> ({@code postcodePromptDue}, the server's own computation:
 * no postcode AND no dismissal) rides the same record and the same answer path, strictly
 * ({@code === true}). The page's mount read raises it; the prompt's Save ({@code homeSaved}) and Not
 * now ({@code startSettingsRead}'s reporter, fed the dismissal's response) lower it. ⚠️ A dismissal's
 * response carries no place name, which the reducer already keeps from the record for the same home.
 *
 * @returns {{homePlace: (?string|undefined), homeCoords: (?{lat: number, lon: number}|undefined),
 *           postcodePromptDue: boolean, placesHintDue: boolean, dismissPlacesHint: function, settlePlacesHint: function,
 *           comingUpLastSeenDate: (?string|undefined), setComingUpLastSeenDate: function,
 *           homeSettingsVersion: number, driveTimesVersion: number,
 *           startSettingsRead: function, homeSaved: function,
 *           driveTimesRecalculated: function,
 *           mapTideMode: ('auto'|'always'|'off'), saveTideMode: function, settingsPending: boolean,
 *           interests: {nightSkyEvents: boolean, darkSkyNights: boolean}, interestsDue: boolean,
 *           interestsSaved: function, chooseInterests: function}}
 */
export default function useReaderSettings() {
  const [record, dispatch] = useReducer(recordReducer, INITIAL_RECORD);
  const [comingUpLastSeenDate, setComingUpLastSeenDate] = useState(undefined);
  const { mapTideMode, saveTideMode, applyReadTideMode } = useMapTideMode();
  // A failed mount read counts as an answer for anyone waiting on it: nothing waits on a dropped request.
  const [mountReadFailed, setMountReadFailed] = useState(false);
  // The answers' order (see above): how many have been numbered, and the newest number applied.
  const order = useRef({ numbered: 0, applied: 0 });

  /** Numbers an answer as the newest so far. */
  const number = useCallback(() => {
    order.current.numbered += 1;
    return order.current.numbered;
  }, []);
  const {
    pending, saidAfter, saved: interestsSaved, choose: chooseInterests,
  } = useReaderInterests(number, dispatch);

  /** Applies an answer numbered {@code n}, unless a newer one has been applied: whether it may. */
  const claim = useCallback((n) => {
    if (n < order.current.applied) return false;
    order.current.applied = n;
    return true;
  }, []);

  useEffect(() => {
    const n = number();
    getSettings()
      .then((settings) => {
        if (!claim(n)) return;
        dispatch({ type: 'read', settings, keepInterests: saidAfter(n) });
        setComingUpLastSeenDate(settings?.comingUpLastSeenDate ?? null);
        applyReadTideMode(settings);
      })
      // Nothing is written: the home and the date stay unknown until the dialog answers.
      .catch(() => setMountReadFailed(true));
  }, [number, claim, applyReadTideMode, saidAfter]);

  /**
   * The settings dialog starts its read on opening: numbered now, and applied — the home, the date
   * if unknown — through the reporter this returns, unless a newer answer has been
   * applied by the time it lands.
   */
  const startSettingsRead = useCallback(() => {
    const n = number();
    return (settings) => {
      if (!claim(n)) return;
      dispatch({ type: 'answer', settings, keepInterests: saidAfter(n) });
      setComingUpLastSeenDate((prev) => (
        prev === undefined ? (settings?.comingUpLastSeenDate ?? null) : prev));
    };
  }, [number, claim, saidAfter]);

  /** A saved home's response, named from the dialog's lookup. */
  const homeSaved = useCallback((settings) => {
    claim(number());
    dispatch({ type: 'answer', settings, keepInterests: true });
  }, [number, claim]);


  /**
   * A recalculation's new stamp, for the home on record. Numbered as it lands, like a save. No read
   * can be out to be ordered against it today — the dialog cannot be closed under a recalculation's
   * spinner, so no later opening is reading while it runs — but the order should not rest on that.
   */
  const driveTimesRecalculated = useCallback((calculatedAt) => {
    claim(number());
    dispatch({ type: 'recalculated', calculatedAt });
  }, [number, claim]);

  const { settings } = record;
  const known = settings !== undefined;
  const interests = useShownInterests(pending, settings);
  const { homeCoords, homePlace } = useHomeValues(settings);
  // True only while the server says this reader has neither a postcode nor a dismissal on record.
  // Unknown (the mount read unanswered or failed) is false: a prompt is raised on an answer, never
  // on silence.
  const postcodePromptDue = known && settings.postcodePromptDue === true;
  const { placesHintDue, dismissPlacesHint, settlePlacesHint } = usePlacesHint(
    known && settings.placesHintDue === true,
  );

  return {
    homePlace,
    homeCoords,
    comingUpLastSeenDate,
    setComingUpLastSeenDate,
    postcodePromptDue,
    placesHintDue,
    dismissPlacesHint,
    settlePlacesHint,
    homeSettingsVersion: record.homeSettingsVersion,
    driveTimesVersion: record.driveTimesVersion,
    startSettingsRead,
    homeSaved,
    driveTimesRecalculated,
    mapTideMode,
    saveTideMode,
    settingsPending: !known && !mountReadFailed,
    interests,
    interestsDue: known && settings.interestsAsked === false,
    interestsSaved,
    chooseInterests,
  };
}
