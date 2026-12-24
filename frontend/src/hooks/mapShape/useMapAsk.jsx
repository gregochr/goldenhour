import { useEffect } from 'react';
import { findEvIndex } from '../../utils/mapEvents.js';
import { askWindowOf } from '../../utils/askMapContext.js';
import { isNightType } from '../../utils/askNights.js';
import { keepsSelectionOverAsk } from '../../utils/mapViewHelpers.js';

/** Prototype: lifted from MapView by the shape codemod. */
export function useMapAsk({
  appliedAskNonce, askMayOpenPlace, eventsOut, lastAskNonce, mapScreen, menusOut, props, ratingsOut,
  rowWritersOut, scopeOut, selectedLocationName, selectionOut, setSelectedLocationName, stepPlaceRef,
  tappedOverAskNonce,
}) {
  const { activeMapEvent, mapEvents } = eventsOut;
  const { askPicks, askSelectedRank, askWindow, heat, onAskContext, paneVisible } = props;
  const { askPlaceName } = selectionOut;
  const { followWindowRow } = rowWritersOut;
  const { heatArea, jumpFitOverride } = scopeOut;
  const { openMapMenu } = menusOut;
  const { regionsInScope } = ratingsOut;
  useEffect(() => {
    if (askWindow?.nonce != null) lastAskNonce.current = askWindow.nonce;
  }, [askWindow?.nonce]);
  /** A later press has overtaken the choice, so it is neither followed nor flown to (`useAskChoiceSuperseded`). */
  const askSuperseded = askWindow != null && mapScreen?.askOvertaken != null
    && askWindow.nonce <= mapScreen.askOvertaken;
  /**
   * Whether the EV list holds the row a chosen pick names — by (date, kind), never by the row's id (the Map's
   * night ids, `astro:DATE:ASTRO`, are not Ask's, and no door ever converts one to the other). A plain value
   * read at render so the window-follow effect below can WAIT for a night row and run again the moment it
   * arrives: a freshly mounted Map's astro/aurora rows come from two fetches still in flight when a "Show on
   * map ›" from the Plan tab fires its handoff (`docs/engineering/ask-night-plan.md` §2.1).
   */
  const askRowFound = askWindow != null
    && findEvIndex(mapEvents, askWindow.eventType, askWindow.date) >= 0;
  const askWindowFacts = askWindowOf(activeMapEvent);
  const askFocusRegion = jumpFitOverride?.regionName ?? null;
  const askScoped = Boolean(heat?.hasHome) && heatArea;
  const askAreaLabel = heat?.areaLabel ?? null;
  const askAreaKey = regionsInScope.join('\u0000');
  useEffect(() => {
    if (!onAskContext) return;
    onAskContext({
      focusRegion: askFocusRegion,
      scoped: askScoped,
      areaNames: askAreaKey === '' ? [] : askAreaKey.split('\u0000'),
      areaLabel: askAreaLabel,
      window: askWindowFacts,
    });
    // `askWindowFacts` is a fresh object each render; its three fields are the key.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [onAskContext, askFocusRegion, askScoped, askAreaKey, askAreaLabel,
    askWindowFacts?.date, askWindowFacts?.eventType, askWindowFacts?.label]);

  /**
   * A pick was chosen (a card, or its chip): clear the selection, and follow the pick's window.
   * Its own channel and its own effect — see the {@code askWindow} note at the top of this component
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
   */
  useEffect(() => {
    // ⚠️ Applied ONCE per choice, whatever re-renders around it. `askWindow` goes null while a typed
    // question is out (the busy conversation holds no answer) and comes back with the SAME nonce when a
    // refusal puts the earlier answer back — which, keyed on the nonce alone, was a second choice: the
    // map snapped back to a window the reader had since moved away from and dropped their callout.
    // And held until the pane is on screen with nothing modal over it (`paneVisible`, the camera's own
    // gate): a card chosen in the dock on Plan must not move the app's date behind the reader, and one
    // chosen in the tablet's sheet applies when the sheet closes, with the camera. A choice made while
    // the pane was never mounted applies on its first mount, which is what "Show on map ›" needs.
    if (!askWindow || !paneVisible || appliedAskNonce.current === askWindow.nonce) return;
    if (askSuperseded) {
      appliedAskNonce.current = askWindow.nonce;
      return;
    }
    // ⚠️ A NIGHT choice is not spent until its row exists. The astro and aurora rows arrive from fetches of
    // their own (the availability lists, then the nights), so on a Map that has only just mounted — "Show on
    // map ›" from the Plan tab is exactly that — the row is not there when the handoff fires, and marking the
    // nonce applied first consumed the choice with nothing to apply it to. Re-run on `askRowFound`, the moment
    // the row appears. A solar row has always been in the briefing the pick was joined to, so its choice is
    // spent at once, as it always was: a window the map never carries stays unfollowed, not pending forever.
    if (isNightType(askWindow.eventType) && !askRowFound) return;
    appliedAskNonce.current = askWindow.nonce;
    // The async wrapper is this file's own idiom for `react-hooks/set-state-in-effect` (see the
    // handoff effects above): the body still runs synchronously in this tick.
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
      tappedSince: tappedOverAskNonce.current === askWindow.nonce,
      wantsCallout,
      askSectionOpen: openMapMenu === 'peek:ask',
      place,
      freshStep,
    });
    (async () => {
      if (!keepSelection) setSelectedLocationName(null);
      const row = mapEvents[findEvIndex(mapEvents, askWindow.eventType, askWindow.date)];
      if (!followWindowRow(row)) return;
      if (wantsCallout && !keepSelection && place != null) setSelectedLocationName(place);
    })();
    // The nonce IS the trigger (every other handoff effect here reasons the same way), the pane
    // being on screen is the other, and a night row's arrival the third; the rest are read at the
    // moment it fires.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [askWindow?.nonce, paneVisible, askRowFound]);

  return { askSuperseded };
}