import { useEffect, useRef, useState } from 'react';
import { askWindowOf } from '../utils/askMapContext.js';
import { isNightType } from '../utils/askNights.js';
import { findWindowRow } from '../utils/mapSequences.js';
import { lookupForWindow } from '../utils/locationSheet.js';
import { keepsSelectionOverAsk } from '../utils/mapViewHelpers.js';
import { askPlaceName } from '../utils/mapAsk.js';

/**
 * Whether the briefing served this place a slot in a window ({@code askWindowOf}'s facts; a night has none, and a travel
 * day's does not count, as the server drops it).
 */
function hasSlot(slotIndex, place, window) {
  return window != null && !window.away && lookupForWindow(slotIndex, place.id, place.name, window.date, window.eventType) != null;
}

/**
 * The place a question button may name (ask-question-buttons-plan.md B4): the last one opened in this map visit, kept
 * when the selection is cleared by any route, replaced when another place opens, dropped when the map view closes. It is
 * resolved against the list on every render, so a place that has left it (disabled, renamed) is none, and so is one the
 * briefing serves no slot. Both slot answers go up: only the provider knows whether the reader has removed the window
 * chip, so it picks which applies ({@code useAskRequestContext}).
 *
 * @returns {{name: ?string, inWindow: boolean, inAny: boolean}} primitives, to key the publication on
 */
function useNamedPlace({ mapScreen, selectedLocationName, locations, slotIndex, mapEvents, window }) {
  const [opened, setOpened] = useState(null);
  const viewOpen = mapScreen?.open ?? true;
  const next = viewOpen ? (selectedLocationName ?? opened) : null;
  if (next !== opened) setOpened(next);
  const place = next === null ? undefined : locations.find((l) => l.name === next && l.enabled !== false);
  const inWindow = place != null && hasSlot(slotIndex, place, window);
  const inAny = place != null && mapEvents.some((row) => hasSlot(slotIndex, place, askWindowOf(row)));
  return { name: inWindow || inAny ? place.name : null, inWindow, inAny };
}

/**
 * Ask PhotoCast's side of the map: the newest choice and what a question asked from here carries. Call it below the
 * live-only night's effect and above the effect that runs {@link followAskChoice}, so the three keep their order.
 *
 * @param {object} args the choice, the window on screen and its rows, and what the context is made of
 * @returns {{askSuperseded: boolean, askRowFound: boolean, appliedAskNonceRef: {current: ?number},
 *     lastAskNonceRef: {current: ?number}, tappedOverAskNonceRef: {current: ?number}}} whether a later press has
 *     overtaken the choice, whether its row is in the list, and the refs a choice and a tap are tracked by
 */
export function useMapAsk({
  askWindow, mapScreen, mapEvents, activeMapEvent, onAskContext, jumpFitOverride, heat, heatArea, regionsInScope,
  selectedLocationName, locations, slotIndex, rowEnv,
}) {
  /** The last `askWindow` nonce this map applied — see {@link followAskChoice}. */
  const appliedAskNonceRef = useRef(null);
  /**
   * The newest Ask choice seen, kept while {@code askWindow} is null (a typed follow-up out: a refusal brings the
   * same nonce back), and the one that stood when the reader last tapped a place ({@code selectMapLocation}).
   */
  const lastAskNonceRef = useRef(null);
  const tappedOverAskNonceRef = useRef(null);
  useEffect(() => {
    if (askWindow?.nonce != null) lastAskNonceRef.current = askWindow.nonce;
  }, [askWindow?.nonce]);
  /** A later press has overtaken the choice, so it is neither followed nor flown to (`useAskChoiceSuperseded`). */
  const askSuperseded = askWindow != null && mapScreen?.askOvertaken != null
    && askWindow.nonce <= mapScreen.askOvertaken;
  /**
   * Whether the EV list holds the row a chosen pick names — by (date, kind), never by the row's id (the Map's
   * night ids, `astro:DATE:ASTRO`, are not Ask's, and no door ever converts one to the other). A plain value
   * read at render so the effect that runs {@link followAskChoice} can WAIT for a night row and run again the moment it
   * arrives: a freshly mounted Map's astro/aurora rows come from two fetches still in flight when a "Show on
   * map ›" from the Plan tab fires its handoff (`docs/engineering/ask-night-plan.md` §2.1).
   */
  const askRowFound = askWindow != null
    && findWindowRow(mapEvents, askWindow.eventType, askWindow.date, rowEnv) != null;
  /**
   * What a question asked from this tab is sent with (F3, plan §2.6 "Scope follows the Map's scope,
   * never the camera") — published up whenever it changes, never read back. A focused region (a
   * Regions jump that still stands) is that region; otherwise "My area" is the regions the scope pool
   * holds — and only when the segment narrows anything (a home or an origin exists; with neither it is
   * the whole catalogue whatever the segment says, the rule {@code jumpResetArea} applies) — and
   * "Everywhere" is all of them. The window is the pill's, for a SOLAR row the briefing served only.
   * The CAMERA is never an input: a reader who pans away has not changed what they are asking about.
   *
   * <p>Keyed on primitives, not on a fresh facts object, so a render that changed none of them
   * publishes nothing. The pane turns names into region ids and words (`utils/askMapContext.js`).
   */
  const askWindowFacts = askWindowOf(activeMapEvent);
  const askFocusRegion = jumpFitOverride?.regionName ?? null;
  const askScoped = Boolean(heat?.hasHome) && heatArea;
  const askAreaLabel = heat?.areaLabel ?? null;
  const askAreaKey = regionsInScope.join('\u0000');
  const { name: placeName, inWindow: placeInWindow, inAny: placeInAny } = useNamedPlace({
    mapScreen, selectedLocationName, locations, slotIndex, mapEvents, window: askWindowFacts,
  });
  const askWindowKey = JSON.stringify(askWindowFacts);
  useEffect(() => {
    if (!onAskContext) return;
    onAskContext({
      focusRegion: askFocusRegion,
      scoped: askScoped,
      areaNames: askAreaKey === '' ? [] : askAreaKey.split('\u0000'),
      areaLabel: askAreaLabel,
      window: askWindowFacts,
      ...(placeName === null ? {} : { place: { name: placeName, inWindow: placeInWindow, inAny: placeInAny } }),
    });
    // `askWindowFacts` is a fresh object each render; its text is the key.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [onAskContext, askFocusRegion, askScoped, askAreaKey, askAreaLabel,
    askWindowKey, placeName, placeInWindow, placeInAny]);
  return { askSuperseded, askRowFound, appliedAskNonceRef, lastAskNonceRef, tappedOverAskNonceRef };
}

/**
 * A pick was chosen (a card, or its chip): clear the selection, and follow the pick's window.
 * Its own channel and its own effect — see the note on the {@code askWindow} prop in {@code MapView.jsx}
 * for why it is not {@code planHandoff} — and it does the smallest thing that is true: the window,
 * and nothing else. No lens (the rating floor, the reach tier and the scope are the reader's and
 * stay), no breadcrumb, no camera (`AskCameraController` owns that), and no callout of its own
 * choosing: the selected location is CLEARED, because a callout left open for another window would
 * contradict the window the map just moved to. The exception is a place the reader tapped AFTER the choice,
 * while it was still waiting (a night with no row yet): the window still follows, the place stays open.
 *
 * <p>The other exception is a choice that ASKED for its callout ({@code askWindow.callout}: a pick chip on
 * the phone, `handleSelectAskPick`). Once the pick's row has been found and followed (or kept local, for
 * a night), the pick's place is selected in the same batch, so the callout describes the pick's OWN
 * window and never the one the pill was on. A row that is missing or not forwardable opens none: the
 * tap chose the card and the camera flew. A card choice carries {@code callout: false}, so it can never
 * inherit a chip's intent.
 *
 * <p>Whichever the reader pressed later wins: a choice made before the latest door ({@code planHandoff}), or
 * before a window the reader picked on the map ({@code selectEvRow}, the ‹ load), is not applied if it is still
 * waiting here (hidden map, night row, follow-up in flight). The shell holds that order, so it survives a pane
 * that mounts later.
 *
 * <p>The row goes through the same forwarding rule {@code selectEvRow} applies ({@code
 * isForwardableRow}): a window {@code App} would refuse is not followed, so the map and its parent
 * can never name two different days. The rating-floor reset {@code selectEvRow} makes on a change of
 * event kind is deliberately NOT made — a reader moving between two picks has not asked for their
 * floor back at the default.
 *
 * @param {object} args the choice and what gates it, the picks, the selection and menu as they stand, the window rows
 *     with their follower, and the refs a choice, a step and a tap are tracked by
 */
export function followAskChoice({
  askWindow, paneVisible, askSuperseded, askRowFound, askMayOpenPlace, askPicks, askSelectedRank, askPlaceName,
  selectedLocationName, openMapMenu, mapEvents, followWindowRow, setSelectedLocationName, stepPlaceRef,
  appliedAskNonceRef, tappedOverAskNonceRef, rowEnv,
}) {
  // ⚠️ Applied ONCE per choice, whatever re-renders around it. `askWindow` goes null while a typed
  // question is out (the busy conversation holds no answer) and comes back with the SAME nonce when a
  // refusal puts the earlier answer back — which, keyed on the nonce alone, was a second choice: the
  // map snapped back to a window the reader had since moved away from and dropped their callout.
  // And held until the pane is on screen with nothing modal over it (`paneVisible`, the camera's own
  // gate): a card chosen in the dock on Plan must not move the app's date behind the reader, and one
  // chosen in the tablet's sheet applies when the sheet closes, with the camera. A choice made while
  // the pane was never mounted applies on its first mount, which is what "Show on map ›" needs.
  if (!askWindow || !paneVisible || appliedAskNonceRef.current === askWindow.nonce) return;
  if (askSuperseded) {
    appliedAskNonceRef.current = askWindow.nonce;
    return;
  }
  // ⚠️ A NIGHT choice is not spent until its row exists. The astro and aurora rows arrive from fetches of
  // their own (the availability lists, then the nights), so on a Map that has only just mounted — "Show on
  // map ›" from the Plan tab is exactly that — the row is not there when the handoff fires, and marking the
  // nonce applied first consumed the choice with nothing to apply it to. Re-run on `askRowFound`, the moment
  // the row appears. A solar row has always been in the briefing the pick was joined to, so its choice is
  // spent at once, as it always was: a window the map never carries stays unfollowed, not pending forever.
  if (isNightType(askWindow.eventType) && !askRowFound) return;
  appliedAskNonceRef.current = askWindow.nonce;
  // The async wrapper is `MapView`'s own idiom for `react-hooks/set-state-in-effect` (see its
  // handoff effects): the body still runs synchronously in this tick.
  // The pick's callout, if this choice asked for one (see the JSDoc).
  const wantsCallout = askWindow.callout && askMayOpenPlace;
  const place = wantsCallout
    ? askPlaceName(askWindow.locationId, askPicks.find((p) => p.rank === askSelectedRank)?.name)
    : null;
  // ⚠️ A DEFERRED choice (a night waiting for its row) can outlive its moment: a place the reader has tapped
  // since it was made stays selected, and for a choice that asked for its callout so does any other selected
  // place, or none is opened over the Ask section (`'peek:ask'`) reopened since. The window still follows;
  // only the selection is left alone. An immediate choice finds nothing to keep: its handler has already
  // cleared a different place and any open section, and a re-tap's own place is the selection already.
  // A Pick ‹ › step keeps the panel up (so focus stays on the arrow) and so leaves the old place selected: that place is
  // not "the reader's own other selection", it is the one the step is replacing.
  const freshStep = stepPlaceRef.current != null && stepPlaceRef.current === place;
  stepPlaceRef.current = null;
  const keepSelection = keepsSelectionOverAsk({
    selected: selectedLocationName,
    tappedSince: tappedOverAskNonceRef.current === askWindow.nonce,
    wantsCallout,
    askSectionOpen: openMapMenu === 'peek:ask',
    place,
    freshStep,
  });
  void (async () => {
    if (!keepSelection) setSelectedLocationName(null);
    const row = findWindowRow(mapEvents, askWindow.eventType, askWindow.date, rowEnv);
    if (!followWindowRow(row)) return;
    if (wantsCallout && !keepSelection && place != null) setSelectedLocationName(place);
  })();
}

/**
 * The Ask camera's stamp and a pick's press. Plain functions, built below `MapView`'s early return, each reading the
 * render that made it.
 *
 * @param {object} args the pick's gate and host callback, the picks and places, the selection and menu writers, and
 *     the three refs they write
 * @returns {{stampAskMove: function(number): void, handleSelectAskPick: function}} the two handlers
 */
export function mapAskHandlers({
  askMayOpenPlace, onSelectAskPick, askPicks, locations, selectedLocationName, setSelectedLocationName,
  setOpenMapMenu, stepPlaceRef, placeOpenerRef, askMoveClockRef,
}) {
  /**
   * The Ask camera is about to make a move of its own, ending at {@code until}: stamped so the sheet's
   * map-touch listener can tell the zoom Leaflet fires for it from a hand (`SheetDismissOnMapTouch`).
   */
  function stampAskMove(until) {
    askMoveClockRef.current = until;
  }

  /**
   * A pick chip (or its pin) was pressed: choose the pick's card, and — on the phone — open the pick's own
   * callout over the minimised answer (docs/engineering/phone-pick-callout-plan.md §3 P1, which supersedes
   * the F4 rule that expanded the answer). Tablet and desktop choose the card and nothing else:
   * {@code onSelectAskPick(rank)}, no callout.
   *
   * <p>On the phone the press asks for the callout by {@code onSelectAskPick(rank, {callout: true})}: the
   * intent rides the choice (`AskContext.selectPick`, atomic with its nonce), and {@link followAskChoice},
   * run by `MapView`'s effect, opens the callout once the pick's row has been followed, so the card describes the pick's OWN
   * window. This handler does the other half, synchronously: it turns any open peek value (Windows, Tide,
   * Layers, or an EXPANDED answer) to null, so the sheet is already at its resting height when the camera
   * flies (`peekTarget` is then 74, not 470) and no commit holds a callout beside an open sheet. An
   * expanded answer is minimised on purpose: the callout opens and an expanded sheet never coexist, and
   * a reader who wants the cards back taps the line.
   *
   * <p>⚠️ **A drilldown, Regions or Filters stays open** — those are panels ABOUT the map that persist
   * under a press on it (map-landing L3), exactly as they do under an ordinary chip, which opens its
   * callout over them. ⚠️ **The standing selection is cleared only when the tapped place is a different
   * one**: a re-tap of a `1·2` place (one chip, two windows) steps to the other window and must not tear
   * its callout down and rebuild it. {@code followAskChoice} clears it too, then installs the place, in
   * one batch.
   */
  function handleSelectAskPick(rank, { opener = null, step = false } = {}) {
    if (!askMayOpenPlace) {
      onSelectAskPick?.(rank);
      return;
    }
    onSelectAskPick?.(rank, { callout: true });
    const pick = askPicks.find((p) => p.rank === rank);
    const place = askPlaceName(locations, pick?.locationId, pick?.name);
    // The panel's own ‹ › keep the panel (and the focus on the arrow) and let {@code followAskChoice} swap the place in
    // the same batch; a card or a marker clears a different place first, as the phone's chips do.
    if (step) {
      stepPlaceRef.current = place;
    } else {
      stepPlaceRef.current = null;
      placeOpenerRef.current = opener ? { opener, place } : null;
    }
    if (!step && place !== selectedLocationName) setSelectedLocationName(null);
    setOpenMapMenu((cur) => (typeof cur === 'string' && cur.startsWith('peek:') ? null : cur));
  }

  return { stampAskMove, handleSelectAskPick };
}
