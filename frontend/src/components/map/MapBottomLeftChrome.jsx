import { useState } from 'react';
import PropTypes from 'prop-types';
import ProUpsellDoor, { AURORA_UPSELL_BODY, AURORA_UPSELL_HEADING } from '../shared/ProUpsell.jsx';
import CloseButton from '../shared/CloseButton.jsx';
import MapLegendPanel from './MapLegendPanel.jsx';
import TideUpsellPopover from './TideUpsell.jsx';
import MapTideStrip from './MapTideStrip.jsx';

/** The LITE viewline-upsell chip: the Pro door and its dismiss cross. */
function ViewlineUpsellChip({ onDismiss, mapPaneRef }) {
  return (
    <div data-testid="viewline-upsell-chip" className="wf-viewline-upsell">
      {/* The door's popover opens UPWARD (this column hugs the map's bottom edge). If the alert
          ends while focus is inside the door, or the cross is pressed, focus goes to the map pane
          root (tabIndex -1), not <body>, where the pane's Escape handler would never hear it. */}
      <ProUpsellDoor
        label="Viewline"
        heading={AURORA_UPSELL_HEADING}
        body={AURORA_UPSELL_BODY}
        testIdPrefix="viewline-upsell"
        className="wf-pro-upsell-door--up"
        unmountFocusRef={mapPaneRef}
        guide={{ section: 'auroraMap' }}
      />
      <CloseButton
        size="s"
        label="Dismiss viewline offer"
        testId="viewline-upsell-close"
        onClick={() => {
          onDismiss();
          mapPaneRef.current?.focus({ preventScroll: true });
        }}
      />
    </div>
  );
}

ViewlineUpsellChip.propTypes = {
  onDismiss: PropTypes.func.isRequired,
  mapPaneRef: PropTypes.shape({ current: PropTypes.any }).isRequired,
};

/** The Legend chip. */
function BottomLeftLegend({ legend }) {
  return (
    <MapLegendPanel
      open={legend.open}
      onOpenChange={legend.onOpenChange}
      handoverFraction={legend.handoverFraction}
      ringsEnabled={legend.ringsEnabled}
      onToggleRings={legend.onToggleRings}
      hasHome={legend.hasHome}
      reachMeasured={legend.reachMeasured}
      variant={legend.variant}
      viewlineShown={legend.viewlineShown}
      groundKey={legend.groundKey}
      stoodKey={legend.stoodKey}
      seasKey={legend.seasKey}
      // Sub-regions S5a: the picks rows and note, for a shaped body only, and only while the veil and
      // outline are actually drawn (the land clip is live below LAND_CLIP_MAX_ZOOM).
      picks={legend.picks}
    />
  );
}

BottomLeftLegend.propTypes = {
  legend: PropTypes.shape({
    open: PropTypes.bool,
    onOpenChange: PropTypes.func,
    handoverFraction: PropTypes.number,
    ringsEnabled: PropTypes.bool,
    onToggleRings: PropTypes.func,
    hasHome: PropTypes.bool,
    reachMeasured: PropTypes.bool,
    variant: PropTypes.string,
    viewlineShown: PropTypes.bool,
    groundKey: PropTypes.bool,
    stoodKey: PropTypes.bool,
    seasKey: PropTypes.bool,
    picks: PropTypes.any,
  }).isRequired,
};

/** The tide strip mount, with its collapse toggle. */
function BottomLeftTideStrip({
  tideStrip, tideUpsell, mapPaneRef, collapsed, setCollapsed,
}) {
  return (
    <MapTideStrip
      model={tideStrip.model}
      locked={tideStrip.locked}
      onOpenUpsell={tideUpsell.onOpen}
      onTeaserGone={tideUpsell.onTeaserGone}
      upsellOpen={tideUpsell.open}
      upsellId={tideUpsell.open ? tideUpsell.id : undefined}
      tide={tideStrip.tide}
      activeRow={tideStrip.activeRow}
      sunriseTime={tideStrip.sunriseTime}
      sunsetTime={tideStrip.sunsetTime}
      collapsed={collapsed}
      onToggleCollapse={() => setCollapsed((v) => !v)}
      onSelectEv={tideStrip.onSelectEv}
      mapPaneRef={mapPaneRef}
      onHeightChange={tideStrip.onHeightChange}
    />
  );
}

BottomLeftTideStrip.propTypes = {
  tideStrip: PropTypes.shape({
    model: PropTypes.object,
    locked: PropTypes.bool,
    tide: PropTypes.any,
    activeRow: PropTypes.any,
    sunriseTime: PropTypes.any,
    sunsetTime: PropTypes.any,
    onSelectEv: PropTypes.func,
    onHeightChange: PropTypes.func,
  }).isRequired,
  tideUpsell: PropTypes.shape({
    open: PropTypes.bool,
    id: PropTypes.string,
    onOpen: PropTypes.func,
    onTeaserGone: PropTypes.func,
  }).isRequired,
  mapPaneRef: PropTypes.shape({ current: PropTypes.any }).isRequired,
  collapsed: PropTypes.bool.isRequired,
  setCollapsed: PropTypes.func.isRequired,
};

/** Whether any of the things that belong in the corner is showing. */
function cornerOccupied({
  isMobile, heatOffered, tideStrip, tideUpsell, viewlineUpsell,
}) {
  return viewlineUpsell.show || (heatOffered && !isMobile)
    || (!isMobile && tideStrip.model.visible) || tideUpsell.open;
}

/**
 * The map's bottom-left chrome column, moved verbatim out of {@code MapView} (code-quality-plan.md §4.1,
 * Phase 2f-2): the viewline offer, the Legend chip, the tide upsell popover and the tide strip.
 *
 * <p>Bottom-left chrome (map-tab-v2-plan.md §3 P10) — the LITE viewline-upsell chip and the Legend chip
 * STACK here rather than one suppressing the other. ⚠️ They are NOT mutually exclusive:
 * {@code showViewlineUpsell} is keyed on {@code liteAlert}'s ALERT LEVEL (a background poll, live
 * regardless of which event type is on screen), while the Legend chip is keyed on {@code heatOffered}
 * and, until A3, excludes AURORA MODE ({@code eventType === 'AURORA'}) by name — and a LITE reader can
 * never enter aurora mode in the first place ({@code viewlineEnabled} is PRO/ADMIN-only), so an alert can
 * fire while a LITE reader sits on an ordinary Heat-view sunset. An earlier revision of this comment
 * conflated those two different "aurora" axes and claimed the chips never coexist; a live browser pass
 * proved otherwise (adversarial review C1/C3). Both chips are plain flex children of ONE positioned
 * wrapper — neither carries its own {@code absolute} placement — so they can only ever stack with a gap,
 * never overlap.
 *
 * <p>⚠️ The tide strip (tide-window-plan.md T6) is a THIRD reason this wrapper renders — added to the
 * wrapper condition rather than left implicit, since a viewport holding coast on a solar window can be
 * true with NEITHER other chip showing (a LITE reader with no alert). It mounts as the LAST child so the
 * two chips above it clear it by flex order alone (§4 #6) — never {@code position: absolute} and never its
 * own entry in the obstacle list, since {@code .wf-map-chrome-bl} already carries that seed. It is
 * {@code !isMobile} because the phone gets its OWN mount in {@code MapView} (T7, full width, above the
 * bar, never nested in this column).
 *
 * <p>⚠️ This component is mounted UNCONDITIONALLY by {@code MapView} and evaluates the wrapper condition
 * itself (returning null when it is false), because it owns the tide strip's session state: were it
 * mounted only while the corner is occupied, a window change that empties the corner would unmount it and
 * reset both states on return.
 *
 * @param {object} props
 * @param {boolean} props.isMobile phone layout (legend and tide strip are panel-only)
 * @param {object} props.chromeBlRef ref for the wrapper div
 * @param {object} props.mapPaneRef the map pane root, for focus returns
 * @param {boolean} props.heatOffered the Legend chip is on offer
 * @param {object} props.legend Legend chip props
 * @param {object} props.tideStrip tide strip props
 * @param {object} props.tideUpsell tide upsell popover state and handlers
 * @param {object} props.viewlineUpsell {show, onDismiss} for the viewline offer chip
 * @returns {JSX.Element|null} the column, or null while nothing belongs in the corner
 */
export default function MapBottomLeftChrome({
  isMobile, chromeBlRef, mapPaneRef, heatOffered,
  legend, tideStrip, tideUpsell, viewlineUpsell,
}) {
  /**
   * The tide strip's own collapse state (tide-window-plan.md T6 §4 #12) — component state, not
   * `sessionStorage`: this component is always mounted (see the class doc) and the map pane is never
   * unmounted (`plan-to-map-doors-plan.md`'s D2 note), so "persists for the session" needs no storage and
   * no try/catch, and it must survive a window change on purpose (design §2's own "does not reset on
   * window change"). Starts COLLAPSED (collapse-and-topic-pips-plan.md §1): both bottom panels open as
   * one-line rows.
   */
  const [tideStripCollapsed, setTideStripCollapsed] = useState(true);
  if (!cornerOccupied({
    isMobile, heatOffered, tideStrip, tideUpsell, viewlineUpsell,
  })) {
    return null;
  }
  return (
    <div ref={chromeBlRef} className="wf-map-chrome-bl" data-testid="wf-map-chrome-bl">
      {viewlineUpsell.show && (
        <ViewlineUpsellChip onDismiss={viewlineUpsell.onDismiss} mapPaneRef={mapPaneRef} />
      )}
      {heatOffered && !isMobile && <BottomLeftLegend legend={legend} />}
      {tideUpsell.open && (
        <TideUpsellPopover
          id={tideUpsell.id}
          rootRef={tideUpsell.rootRef}
          onClose={tideUpsell.onClose}
          onFocusAway={tideUpsell.onFocusAway}
          doorSelector="[data-tide-door]"
          returnFocus={() => tideUpsell.openerRef.current}
        />
      )}
      {!isMobile && (
        <BottomLeftTideStrip
          tideStrip={tideStrip}
          tideUpsell={tideUpsell}
          mapPaneRef={mapPaneRef}
          collapsed={tideStripCollapsed}
          setCollapsed={setTideStripCollapsed}
        />
      )}
    </div>
  );
}

MapBottomLeftChrome.propTypes = {
  isMobile: PropTypes.bool.isRequired,
  chromeBlRef: PropTypes.oneOfType([PropTypes.func, PropTypes.shape({ current: PropTypes.any })]),
  mapPaneRef: PropTypes.shape({ current: PropTypes.any }).isRequired,
  heatOffered: PropTypes.bool,
  legend: PropTypes.shape({}).isRequired,
  tideStrip: PropTypes.shape({
    model: PropTypes.shape({ visible: PropTypes.bool }).isRequired,
  }).isRequired,
  tideUpsell: PropTypes.shape({
    open: PropTypes.bool,
    id: PropTypes.string,
    rootRef: PropTypes.shape({ current: PropTypes.any }),
    openerRef: PropTypes.shape({ current: PropTypes.any }),
    onClose: PropTypes.func,
    onFocusAway: PropTypes.func,
  }).isRequired,
  viewlineUpsell: PropTypes.shape({
    show: PropTypes.bool,
    onDismiss: PropTypes.func,
  }).isRequired,
};
