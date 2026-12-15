import { createPortal } from 'react-dom';
import PropTypes from 'prop-types';
import WindowControl from './WindowControl.jsx';
import MapBestBetWhy from './MapBestBetWhy.jsx';
import BigSeasLine from './BigSeasLine.jsx';
import MapTopicChips from './MapTopicChips.jsx';
import MapWarningChips from './MapWarningChips.jsx';
import MapWarningLens from './MapWarningLens.jsx';
import CloseButton from '../shared/CloseButton.jsx';

/**
 * What a Find pick relaxed so its place could be seen (find-and-favourites-plan.md F1): a row of its own
 * under the chips, shown while that place is the selection, with a way to dismiss it. The words are also
 * spoken through the tab's one status region (`topicAnnounce`), so this is the sighted half.
 */
function FindAreaRow({ area, onClear }) {
  return (
    <div data-testid="map-find-area" className="wf-map-key flex-wrap !rounded-xl leading-snug max-w-full">
      <span>{`Showing ${area.name}`}</span>
      <button
        type="button"
        data-testid="map-find-area-clear"
        className="tabular-nums px-1 text-plex-text-muted hover:text-plex-text"
        onClick={onClear}
      >
        · clear
      </button>
    </div>
  );
}

FindAreaRow.propTypes = {
  area: PropTypes.shape({ name: PropTypes.string }).isRequired,
  onClear: PropTypes.func.isRequired,
};

/** The Find note's row: its text and a ✕ that dismisses it. */
function FindNoteRow({ note, onDismiss }) {
  return (
    <div
      data-testid="map-find-note"
      className="wf-map-key flex-wrap !rounded-xl leading-snug max-w-full"
    >
      <span>{note.text}</span>
      <CloseButton
        size="s"
        label="Dismiss Find note"
        testId="map-find-note-dismiss"
        onClick={onDismiss}
      />
    </div>
  );
}

FindNoteRow.propTypes = {
  note: PropTypes.shape({ text: PropTypes.string }).isRequired,
  onDismiss: PropTypes.func.isRequired,
};

/**
 * The window control, controlled for menu exclusivity (map-tab-v2-plan.md §3 P7). MapView builds the props (and
 * owns every callback that writes its state); this adds the four older-day values and draws the control.
 */
function WindowControlHost({ windowControl, olderDay, windowSlot }) {
  const control = (
    <WindowControl
      {...windowControl}
      // The older-day fetch (outcome-rating-plan.md §2 #2, O3b): `‹` on the oldest window and the
      // Load row fetch the next older stored day; the pill says so while it is out.
      canLoadOlder={olderDay.canLoad}
      olderDayLabel={olderDay.label}
      emptyOlderDayLabel={olderDay.emptyLabel}
      olderDayLoadingLabel={olderDay.loadingLabel}
    />
  );
  // Inside the map view the ONE window control is portalled up into the view's header (one-screen-plan.md
  // D12); React events still bubble through the portal to this pane, and `foreignModalOverPaneOf` finds the
  // pane from the header through the view's root. Standing alone it draws here, as it always did.
  return windowSlot ? createPortal(control, windowSlot) : control;
}

WindowControlHost.propTypes = {
  windowControl: PropTypes.shape({}).isRequired,
  olderDay: PropTypes.shape({
    canLoad: PropTypes.bool,
    label: PropTypes.string,
    emptyLabel: PropTypes.string,
    loadingLabel: PropTypes.string,
  }).isRequired,
  windowSlot: PropTypes.any,
};

/**
 * MapView's top-left chrome group (code-quality-plan.md §4.1, Phase 2f-5): the window control, the Best bet line,
 * big seas, the topic and warning chips, the warning lens strip and the Find rows. It holds no state: every
 * callback that writes MapView's state is defined there and passed in. `chromeTlRef` is `useChromeTlHeight`'s
 * callback ref, measuring this div.
 */
export default function MapTopLeftChrome({
  chromeTlRef, windowSlot, windowControl, olderDay, bestBet, bigSeas, topics, warnings, lens, find,
}) {
  const { eventKey, ...warningProps } = warnings;
  const { stripRef, ...lensProps } = lens ?? {};
  return (
    <div ref={chromeTlRef} className="wf-map-chrome-tl" data-testid="wf-map-chrome-tl">
      <WindowControlHost windowControl={windowControl} olderDay={olderDay} windowSlot={windowSlot} />
      {/* "Best bet · why" (glance-to-map-plan.md G1): a row of its own, outside the control's flex row. The window
          card's served pick, nothing when it has none. Only the pill lives in the group; its reason is the panel below. */}
      <MapBestBetWhy pick={bestBet.pick} open={bestBet.open} onToggle={bestBet.onToggle} />
      {/* The big-seas line (big-seas plan F1): its own row under the control, inside the
          group so it shares the control's 504px bound and the label obstacle. All roles. */}
      <BigSeasLine {...bigSeas} />
      {/* The hot-topic chips (hot-topics-by-day-plan M1): the row under the big-seas line, so it
          shares the control's 504px bound and the group's label obstacle. */}
      <MapTopicChips {...topics} />
      {/* The Met Office warning chips (weather-warnings-plan.md W4): a row of their own under the topic
          chips, never inside that bar. Chips only: no outline, polygon or shading on the map (style guide
          v1.4). The group's height observer re-places the labels when this row appears or changes. */}
      <MapWarningChips key={eventKey} {...warningProps} />
      {/* The warning lens's strip (weather-warnings-plan.md section 16.6, WW3): one 36px row after the warning rows,
          which may stand with the Find-area row below it. It carries the attribution itself when the warning rows'
          box is not on screen (the warning does not apply to this window). */}
      {lens && <MapWarningLens ref={stripRef} {...lensProps} />}
      {find.area && <FindAreaRow area={find.area} onClear={find.onClearArea} />}
      {find.note && <FindNoteRow note={find.note} onDismiss={find.onDismissNote} />}
    </div>
  );
}

MapTopLeftChrome.propTypes = {
  chromeTlRef: PropTypes.oneOfType([PropTypes.func, PropTypes.shape({ current: PropTypes.any })]),
  windowSlot: PropTypes.any,
  windowControl: PropTypes.shape({}).isRequired,
  olderDay: PropTypes.shape({}).isRequired,
  bestBet: PropTypes.shape({
    pick: PropTypes.any, open: PropTypes.bool, onToggle: PropTypes.func,
  }).isRequired,
  bigSeas: PropTypes.shape({}).isRequired,
  topics: PropTypes.shape({}).isRequired,
  warnings: PropTypes.shape({ eventKey: PropTypes.string }).isRequired,
  lens: PropTypes.shape({}),
  find: PropTypes.shape({
    area: PropTypes.shape({}),
    onClearArea: PropTypes.func,
    note: PropTypes.shape({}),
    onDismissNote: PropTypes.func,
  }).isRequired,
};
