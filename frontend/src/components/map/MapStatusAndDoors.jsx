import PropTypes from 'prop-types';
import AskPlaceDoors from './AskPlaceDoors.jsx';
import { NIGHT_RETRY_LINE } from '../../utils/mapCallout.js';

/**
 * The tab's status region and the Ask place doors, moved verbatim out of {@code MapView} (code-quality-plan.md
 * §4.1, Phase 2f-7b). The integrated behaviour is pinned by the {@code MapView*} suites that read {@code map-status}
 * (MapViewHeat, MapViewNightScoresLoading, MapTideLocked, MapViewFind, MapViewTopicStrip, MapViewTopics,
 * MapViewWarningLens, hwEventSweep, MapViewMobileTideRule) and the doors' suites (MapViewAsk, MapPlacePanelStacked,
 * AskShellPlaceSlot, AskPlaceDoors).
 */

/**
 * What the tab's status region says: {@code NIGHT_RETRY_LINE} whenever the tab is SHOWING it — in
 * the callout (a selected place with no rating, on a night whose own request has failed) or in
 * Heat view's key slot ({@code unscoredLineText}) — and nothing otherwise (review C1).
 *
 * <p>⚠️ <b>It also carries ONE hot-topic sentence at a time</b> (hot-topics-by-day M1: a chip toggled,
 * cleared by Escape, or ended by a window the topic is not on), and that sentence is ONE-SHOT:
 * {@code topicAnnounce} is cleared when the window row changes, when the pane is hidden, when the
 * retry line takes the region, and after {@code TOPIC_ANNOUNCE_MS}. A region that kept the text
 * re-spoke it on every pane re-show, foreign-modal close and retry-line drop. The retry line, a
 * failure the reader must hear, outranks it. Silenced by {@code paneVisible} like the rest.
 *
 * <p>⚠️ <b>Owned here, not by the callout</b> (Codex, #848). A live region announces a CHANGE, and
 * only one it was already in the tree for. The callout mounts when a place is selected, so in the
 * commonest order — the night fails, then the reader picks a place — a region inside the callout
 * arrived already holding the sentence, and said nothing. Mounted with the tab, this one is there
 * before either, and the pick is the change it announces. Silent for everything else: "Loading…",
 * "Not scored yet" and the stars are on screen to be read, and announcing them would chatter on
 * every step through the windows.
 *
 * <p>⚠️ <b>And only while the pane is on screen</b> ({@code paneVisible} — Codex, #848, again). The
 * shell keeps this map mounted under a `hidden` tab panel, and it goes on retrying there, so a
 * failure while the reader was on another tab filled the region outside the accessibility tree;
 * coming back only removes `hidden`, and a region revealed already full announces nothing. Empty
 * while hidden, it fills on the return — a change, announced — and a failure on another tab is
 * not read out on that tab. {@code paneVisible} is the pane's answer, and it covers more than the
 * panel: the document's visibility (a background browser tab — Codex's post-merge review of #848),
 * the window's focus (another app in front, since through both the panel keeps its box and the
 * screen reader is presenting something else), and a foreign dialog over the pane (the four-day
 * sheet opened as a peek, or settings — neither leaves this tab or is `inert` behind, O-20).
 * `WindowFirstMapPane.jsx`'s own doc on `paneVisible` has the detail; this file only consumes the
 * one boolean. ⚠️ Not this file's {@code paneIsOffScreen}, which asks only whether the pane's
 * panel is laid out, for focus and Escape handling.
 */
function statusLineFor({
  tideModeSaveFailed, paneVisible, ratingRetrying, unscoredLineShown, selectedLoc, activeMapEvent,
  getRatingForLocation, topicAnnounce,
}) {
  if (tideModeSaveFailed) return 'Could not save tide mode — kept the last saved choice.';
  if (paneVisible && ratingRetrying && (
    unscoredLineShown
    || (selectedLoc != null && activeMapEvent != null && getRatingForLocation(selectedLoc) == null)
  )) return NIGHT_RETRY_LINE;
  return paneVisible ? topicAnnounce : '';
}

/**
 * @param {object} props
 * @param {object} props.status the inputs of the status line (see {@code statusLineFor})
 * @param {object} props.doors the Ask doors: {@code pickOn, backOn, placeOpen, onPick, onBack}
 * @returns {JSX.Element} the status span and the (drawing-nothing) doors
 */
export default function MapStatusAndDoors({ status, doors }) {
  return (
    <>
      {/* The tab's one status region — see `statusLineFor`. ALWAYS mounted with the tab and
          empty unless the failure line is on screen, so the change that puts it there is
          announced, whichever surface shows it and whenever the place is picked. */}
      <span className="sr-only" role="status" data-testid="map-status">{statusLineFor(status)}</span>
      {/* The doors the shell and Ask's dock reach this map by (K5); draws nothing. */}
      <AskPlaceDoors
        pickOn={doors.pickOn}
        backOn={doors.backOn}
        placeOpen={doors.placeOpen}
        onPick={(rank, options) => doors.onPick(rank, options ?? undefined)}
        onBack={doors.onBack}
      />
    </>
  );
}

MapStatusAndDoors.propTypes = {
  status: PropTypes.shape({
    tideModeSaveFailed: PropTypes.bool,
    paneVisible: PropTypes.bool,
    ratingRetrying: PropTypes.bool,
    unscoredLineShown: PropTypes.bool,
    selectedLoc: PropTypes.oneOfType([PropTypes.object, PropTypes.number, PropTypes.string]),
    activeMapEvent: PropTypes.oneOfType([PropTypes.object, PropTypes.string]),
    getRatingForLocation: PropTypes.func.isRequired,
    topicAnnounce: PropTypes.string,
  }).isRequired,
  doors: PropTypes.shape({
    pickOn: PropTypes.bool.isRequired,
    backOn: PropTypes.bool.isRequired,
    placeOpen: PropTypes.bool.isRequired,
    onPick: PropTypes.func.isRequired,
    onBack: PropTypes.func.isRequired,
  }).isRequired,
};
