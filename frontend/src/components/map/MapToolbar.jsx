import { useEffect, useRef } from 'react';
import PropTypes from 'prop-types';
import RegionsJump from './RegionsJump.jsx';
import MapTopicChips from './MapTopicChips.jsx';
import FiltersPopover from './FiltersPopover.jsx';
import MapTideStrip, { useTeaserGone } from './MapTideStrip.jsx';
import TideUpsellPopover from './TideUpsell.jsx';
import { stripIsDrawn, teaserIsShown, lockedAriaLabel } from './mapTideStripModel.js';
import { useOutsideDismiss } from '../../hooks/useOutsideDismiss.js';

const REF_SHAPE = PropTypes.shape({ current: PropTypes.any });

/** The Tide button's whole input: the strip's served pieces, the open state and the LITE upsell's wiring. */
const TIDE_SHAPE = PropTypes.shape({
  model: PropTypes.shape({ visible: PropTypes.bool }),
  tide: PropTypes.shape({}),
  locked: PropTypes.bool,
  open: PropTypes.bool,
  onToggle: PropTypes.func.isRequired,
  onClose: PropTypes.func.isRequired,
  activeRow: PropTypes.shape({}),
  sunriseTime: PropTypes.string,
  sunsetTime: PropTypes.string,
  onSelectEv: PropTypes.func,
  upsell: PropTypes.shape({
    open: PropTypes.bool,
    id: PropTypes.string,
    rootRef: REF_SHAPE,
    openerRef: REF_SHAPE,
    onOpen: PropTypes.func.isRequired,
    onTeaserGone: PropTypes.func,
    onClose: PropTypes.func,
    onFocusAway: PropTypes.func,
  }).isRequired,
});

/**
 * The ranked spot list's button (glance-to-map-plan.md G1), the shell's own dialog. Drawn only with a shell to open
 * it; greyed (aria-disabled, never a dead hover) with the reason said where no card exists.
 */
function MapListButton({ reason, onPress }) {
  return (
    <>
      <button
        type="button"
        data-testid="map-list-button"
        className="wf-list-chip"
        aria-haspopup="dialog"
        aria-disabled={reason ? 'true' : undefined}
        aria-describedby={reason ? 'wf-map-list-why' : undefined}
        title={reason ?? undefined}
        onClick={reason ? undefined : onPress}
      >
        <span aria-hidden="true">&#9776; </span>
        List
      </button>
      {reason && <span id="wf-map-list-why" data-testid="map-list-why" className="sr-only">{reason}</span>}
    </>
  );
}

MapListButton.propTypes = {
  reason: PropTypes.string,
  onPress: PropTypes.func,
};

/**
 * The Tide button (Fell F5f, design D7: the desktop tide strip's new home). A reader with the curve gets a toggle for the
 * strip (`aria-expanded`); a LITE reader gets the worded upsell's door instead. Drawn only while the strip (or, locked,
 * its teaser) would be: no coast in view, or no served tide for the window, is no button, as on the phone's dock.
 */
function MapTideButton({
  locked, tide, open, upsellOpen, upsellId, onPress, buttonRef,
}) {
  const expanded = locked ? upsellOpen : open;
  const stripControl = open ? 'wf-map-tide-panel' : undefined;
  return (
    <button
      ref={buttonRef}
      type="button"
      data-testid="map-tide-button"
      className="wf-list-chip wf-tide-chip"
      aria-haspopup={locked ? 'dialog' : undefined}
      aria-expanded={expanded}
      aria-controls={locked ? upsellId : stripControl}
      // The locked teaser's own data-driven name, kept: the state in words, then Pro.
      aria-label={locked ? lockedAriaLabel(tide) : undefined}
      data-tide-door={locked ? '' : undefined}
      onClick={() => onPress(buttonRef.current)}
    >
      Tide
      {locked && <span className="wf-lens-pro" data-testid="map-tide-pro">Pro</span>}
    </button>
  );
}

MapTideButton.propTypes = {
  locked: PropTypes.bool,
  tide: PropTypes.shape({}),
  open: PropTypes.bool,
  upsellOpen: PropTypes.bool,
  upsellId: PropTypes.string,
  onPress: PropTypes.func.isRequired,
  buttonRef: PropTypes.shape({ current: PropTypes.any }).isRequired,
};

/**
 * What hangs under the Tide button: the strip while it is open (one MapTideStrip: this button opens it, and the strip's own
 * header control, "Close tide", closes it), or the LITE upsell popover.
 */
function MapTidePanels({ tide, onCloseStrip }) {
  const showStrip = tide.open && !tide.locked && stripIsDrawn(tide.model, tide.tide);
  return (
    <>
      {tide.upsell.open && (
        <TideUpsellPopover
          id={tide.upsell.id}
          rootRef={tide.upsell.rootRef}
          onClose={tide.upsell.onClose}
          onFocusAway={tide.upsell.onFocusAway}
          doorSelector="[data-tide-door]"
          returnFocus={() => tide.upsell.openerRef.current}
        />
      )}
      {showStrip && (
        <div id="wf-map-tide-panel" data-testid="wf-map-tide-panel" className="wf-map-toolbar-tide">
          <MapTideStrip
            model={tide.model}
            tide={tide.tide}
            activeRow={tide.activeRow}
            sunriseTime={tide.sunriseTime}
            sunsetTime={tide.sunsetTime}
            onToggleCollapse={onCloseStrip}
            onSelectEv={tide.onSelectEv}
          />
        </div>
      )}
    </>
  );
}

MapTidePanels.propTypes = {
  tide: TIDE_SHAPE.isRequired,
  onCloseStrip: PropTypes.func.isRequired,
};

/**
 * MapView's desktop/tablet toolbar, top-left of the map (Fell F5f, design D7): Regions, List, Tide and Filters, in that
 * order, then the Met Office warning chips and the hot-topic chips; the first row of the top-left chrome group (the Best
 * bet pill and Find rows stack under it).
 * MapView keeps the `!isMobile` gate at the call site; the phone replaces this bar with the peek sheet's Layers section
 * and mounts the two hosts itself. Every popover here is a value of MapView's one `openMapMenu`.
 *
 * @param {object} props
 * @param {object} props.regionsJumpProps the Regions control's props
 * @param {object} props.filtersPopoverProps the Filters control's props (its count is the badge)
 * @param {{offered: boolean, reason: ?string, onPress: function}} props.list the List button
 * @param {object} props.tide the Tide button and what opens from it
 * @param {?React.ReactNode} [props.warnings] the warning chips ({@code MapWarningChips}), after Filters
 * @param {?object} [props.topics] the hot-topic chips' props ({@code MapTopicChips}); they are the toolbar's last flex
 *        item, behind a 1px divider that is the chips' own left border, so the divider never ends a line alone and
 *        there is none when the window has no topic (Fell F5j T3)
 */
export default function MapToolbar({
  regionsJumpProps, filtersPopoverProps, list, tide, warnings = null, topics = null,
}) {
  const tideButtonRef = useRef(null);
  const rootRef = useRef(null);
  // A press outside the map frame closes the strip (the shared rule: a press on the map dismisses nothing).
  useOutsideDismiss({ open: Boolean(tide.open), rootRef, onDismiss: tide.onClose });
  const offered = stripIsDrawn(tide.model, tide.tide) || teaserIsShown(tide.locked, tide.model, tide.tide);
  // The upsell is anchored to the Tide button: when the button goes away (a window change, no coast in view) it goes too.
  useTeaserGone(teaserIsShown(tide.locked, tide.model, tide.tide), tide.upsell.onTeaserGone);
  // The button unmounting while its strip is open leaves a stale value: the owner closes it.
  const { open, onClose } = tide;
  useEffect(() => {
    if (open && !offered) onClose();
  }, [open, offered, onClose]);
  function press(button) {
    if (tide.locked) tide.upsell.onOpen(button);
    else tide.onToggle();
  }
  function closeStrip() {
    tide.onClose();
    tideButtonRef.current?.focus({ preventScroll: true });
  }
  return (
    <div ref={rootRef} className="wf-map-toolbar" data-testid="wf-map-toolbar" role="group" aria-label="Map tools">
      <RegionsJump {...regionsJumpProps} />
      {list.offered && <MapListButton reason={list.reason} onPress={list.onPress} />}
      {offered && (
        <MapTideButton
          locked={tide.locked}
          tide={tide.tide}
          open={tide.open}
          upsellOpen={tide.upsell.open}
          upsellId={tide.upsell.open ? tide.upsell.id : undefined}
          onPress={press}
          buttonRef={tideButtonRef}
        />
      )}
      {/* Straight after its button in DOM order, so Tab from the Tide button reaches the open strip next. */}
      <MapTidePanels tide={tide} onCloseStrip={closeStrip} />
      <FiltersPopover {...filtersPopoverProps} />
      {warnings}
      {topics && <MapTopicChips {...topics} layout="row" />}
    </div>
  );
}

MapToolbar.propTypes = {
  regionsJumpProps: PropTypes.shape({}).isRequired,
  filtersPopoverProps: PropTypes.shape({}).isRequired,
  list: PropTypes.shape({
    offered: PropTypes.bool,
    reason: PropTypes.string,
    onPress: PropTypes.func,
  }).isRequired,
  tide: TIDE_SHAPE.isRequired,
  warnings: PropTypes.node,
  topics: PropTypes.shape({ chips: PropTypes.array }),
};
