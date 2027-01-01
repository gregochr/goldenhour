import { createPortal } from 'react-dom';
import PropTypes from 'prop-types';
import { useOlderDayFailureLine } from '../../context/OlderDayFailureContext.jsx';
import WindowControl from './WindowControl.jsx';
import MapBestBetWhy from './MapBestBetWhy.jsx';
import MapPulldownBlock, { pulldownHasContent } from './MapPulldownBlock.jsx';
import MapWarningChips, { MapWarningStale } from './MapWarningChips.jsx';
import MapWarningLens from './MapWarningLens.jsx';
import CloseButton from '../shared/CloseButton.jsx';
import { MapTopicSkyLines } from './MapTopicChips.jsx';

/** No whole-sky topic is on: the sky lines draw nothing. */
const NO_SKY_CHIPS = [];

/**
 * What a Find pick relaxed so its place could be seen (find-and-favourites-plan.md F1): a row of its own
 * under the toolbar row, shown while that place is the selection, with a way to dismiss it. The words are also
 * spoken through the tab's one status region (`topicAnnounce`), so this is the sighted half.
 */
function FindAreaRow({ area, onClear }) {
  // The row goes with its button: if focus is on it, hand it to Find (which makes the row, as the Regions list can), else
  // the window control.
  const clear = (event) => {
    if (document.activeElement === event.currentTarget) {
      (document.querySelector('[data-testid="map-screen-find"]')
        ?? document.querySelector('[data-testid="wf-win-pull"]'))?.focus({ preventScroll: true });
    }
    onClear();
  };
  return (
    <div data-testid="map-find-area" className="wf-map-key flex-wrap !rounded-xl leading-snug max-w-full">
      <span>{`Showing ${area.name}`}</span>
      <button
        type="button"
        data-testid="map-find-area-clear"
        className="tabular-nums px-1 text-ink-3 hover:text-ink"
        onClick={clear}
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
 * The phone's copy of the failed older-day sentence, the LAST row of the group so that no line above it moves. Not a
 * live region: the window control's status region says it. A press goes through to the map (the stylesheet).
 */
function PhoneFailedRow({ olderDay }) {
  const line = useOlderDayFailureLine({
    loadable: olderDay.canLoad, loading: Boolean(olderDay.loadingLabel), olderDayLabel: olderDay.label,
  });
  return line ? <div data-testid="wf-map-older-failed" className="wf-map-older-failed">{line}</div> : null;
}

PhoneFailedRow.propTypes = {
  olderDay: PropTypes.shape({ canLoad: PropTypes.bool, label: PropTypes.string, loadingLabel: PropTypes.string })
    .isRequired,
};

/**
 * The window control, controlled for menu exclusivity (map-tab-v2-plan.md §3 P7). MapView builds the props (and
 * owns every callback that writes its state); this adds the four older-day values and draws the control.
 */
function WindowControlHost({ windowControl, olderDay, windowSlot, pulldown }) {
  const control = (
    <WindowControl
      {...windowControl}
      pulldown={pulldown}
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
  pulldown: PropTypes.shape({}),
};

/**
 * A press in the phone's origin row (it opens Find) ends the pull-down, whose button is about to unmount: focus goes to
 * the stepper's chevron FIRST, so Find's own return target (the element focused when it opened) is one that survives.
 *
 * @param {Function} onOpenChange the pull-down's open setter
 */
function closeAfterOriginPress(onOpenChange) {
  document.querySelector('[data-testid="wf-win-pull"]')?.focus({ preventScroll: true });
  onOpenChange(false);
}

/** The phone's warning chips in their own row, with the stale line under them. */
function WarningRow({ eventKey, warningProps }) {
  return (
    <>
      <MapWarningChips key={eventKey} {...warningProps} />
      <MapWarningStale {...warningProps} />
    </>
  );
}

WarningRow.propTypes = { eventKey: PropTypes.string, warningProps: PropTypes.shape({}).isRequired };

/** The desktop and tablet toolbar, handed the warning chips as its own items, with the stale line under it. */
function ToolbarRow({ toolbar, eventKey, warningProps }) {
  return (
    <>
      {toolbar(<MapWarningChips key={eventKey} {...warningProps} />)}
      <MapWarningStale {...warningProps} />
    </>
  );
}

ToolbarRow.propTypes = {
  toolbar: PropTypes.func.isRequired, eventKey: PropTypes.string, warningProps: PropTypes.shape({}).isRequired,
};

/**
 * MapView's top-left chrome group (code-quality-plan.md §4.1, Phase 2f-5): the toolbar (Fell F5f, desktop and tablet
 * only, the first row; the warning chips sit in it after Filters, and the hot-topic chips are its last items, Fell F5j),
 * the whole-sky topics' lines under it, the window control (with its pull-down: light and big seas, Fell F5e), the Best
 * bet line, on a phone the warning chips' own row, the warning lens strip and the Find rows. It holds no state: every
 * callback that writes MapView's state is defined there and passed in. `chromeTlRef` is `useChromeTlHeight`'s
 * callback ref, measuring this div.
 */
export default function MapTopLeftChrome({
  chromeTlRef, toolbar = null, topicSky = NO_SKY_CHIPS, windowSlot, windowControl, olderDay, bestBet, pulldown, warnings,
  lens, find, nightChrome = null,
}) {
  const { eventKey, ...warningProps } = warnings;
  const { stripRef, ...lensProps } = lens ?? {};
  const { phone, open, onOpenChange, ...parts } = pulldown;
  // The pull-down's one block (Fell F5e): the window's light, "Tide this window" and, on the phone, the origin.
  const hasBlock = pulldownHasContent(parts);
  const pulldownProp = hasBlock ? {
    phone,
    open,
    onOpenChange,
    content: <MapPulldownBlock {...parts} onOriginPress={() => closeAfterOriginPress(onOpenChange)} />,
  } : null;
  return (
    <div ref={chromeTlRef} className="wf-map-chrome-tl" data-testid="wf-map-chrome-tl" data-map-obstacle="rows">
      {/* The desktop/tablet toolbar (Fell F5f, D7) is the group's first row; the phone passes none. The warning chips are
          its own flex items there (weather-warnings-plan.md section 18). */}
      {toolbar && <ToolbarRow toolbar={toolbar} eventKey={eventKey} warningProps={warningProps} />}
      {/* The Sun / Night switch and the Night notes (night-nav-plan.md B0). */}
      {nightChrome}
      {/* The whole-sky topics that are on (Aurora ...): one line each, under the toolbar row, never a centred float. */}
      <MapTopicSkyLines chips={topicSky} />
      <WindowControlHost
        windowControl={windowControl}
        olderDay={olderDay}
        windowSlot={windowSlot}
        pulldown={pulldownProp}
      />
      {/* "Best bet · why" (glance-to-map-plan.md G1): a row of its own, outside the control's flex row. The window
          card's served pick, nothing when it has none. Only the pill lives in the group; its reason is the panel below. */}
      <MapBestBetWhy pick={bestBet.pick} open={bestBet.open} onToggle={bestBet.onToggle} />
      {/* The phone has no toolbar: the warning chips are a wrapping row of their own here. Chips only: no outline,
          polygon or shading on the map (style guide v1.4). The group's height observer re-places the labels when this
          row appears or changes. */}
      {!toolbar && <WarningRow eventKey={eventKey} warningProps={warningProps} />}
      {/* The warning lens's strip (weather-warnings-plan.md section 16.6, WW3): one 36px row after the warning chips,
          which may stand with the Find-area row below it. Its credit is the credit bar's; it says the feed is stale
          only where no chips row does. */}
      {lens && <MapWarningLens ref={stripRef} {...lensProps} />}
      {find.area && <FindAreaRow area={find.area} onClear={find.onClearArea} />}
      {find.note && <FindNoteRow note={find.note} onDismiss={find.onDismissNote} />}
      {/* The sheet's "Other windows" says it itself, so the row stands down while that is open. */}
      {phone && !windowControl.pillOverride?.expanded && <PhoneFailedRow olderDay={olderDay} />}
    </div>
  );
}

MapTopLeftChrome.propTypes = {
  chromeTlRef: PropTypes.oneOfType([PropTypes.func, PropTypes.shape({ current: PropTypes.any })]),
  toolbar: PropTypes.func,
  nightChrome: PropTypes.node,
  topicSky: PropTypes.arrayOf(PropTypes.shape({ type: PropTypes.string })),
  windowSlot: PropTypes.any,
  windowControl: PropTypes.shape({ pillOverride: PropTypes.shape({ expanded: PropTypes.bool }) }).isRequired,
  olderDay: PropTypes.shape({}).isRequired,
  bestBet: PropTypes.shape({
    pick: PropTypes.any, open: PropTypes.bool, onToggle: PropTypes.func,
  }).isRequired,
  pulldown: PropTypes.shape({
    phone: PropTypes.bool,
    open: PropTypes.bool,
    onOpenChange: PropTypes.func.isRequired,
    light: PropTypes.shape({}),
    bigSeas: PropTypes.shape({}).isRequired,
    origin: PropTypes.node,
  }).isRequired,
  warnings: PropTypes.shape({ eventKey: PropTypes.string }).isRequired,
  lens: PropTypes.shape({}),
  find: PropTypes.shape({
    area: PropTypes.shape({}),
    onClearArea: PropTypes.func,
    note: PropTypes.shape({}),
    onDismissNote: PropTypes.func,
  }).isRequired,
};
