import PropTypes from 'prop-types';
import AskCameraController from './AskCameraController.jsx';
import AttributionToggle from './AttributionToggle.jsx';
import MapCredit from './MapCredit.jsx';
import ZoomTracker from './controllers/ZoomTracker.jsx';
import ZoomControlPositioner from './controllers/ZoomControlPositioner.jsx';
import BoundsTracker from './controllers/BoundsTracker.jsx';
import FlyToController from './camera/FlyToController.jsx';
import FitBoundsController from './camera/FitBoundsController.jsx';
import SheetDismissOnMapTouch from './controllers/SheetDismissOnMapTouch.jsx';
import MapTouchWatch from './controllers/MapTouchWatch.jsx';
import TideUpsellDismissOnMapMove from './controllers/TideUpsellDismissOnMapMove.jsx';
import MapBackgroundClickController from './controllers/MapBackgroundClickController.jsx';
import MapSizeSync from './controllers/MapSizeSync.jsx';
import MapName from './controllers/MapName.jsx';
import CentreOnHomeControl from './controllers/CentreOnHomeControl.jsx';

// The map's non-drawing children (trackers, dismissals, cameras), split out of `MapCanvasLayers.jsx`
// (code-quality-plan.md Phase 2f-7a). Each is a fragment of siblings: the parent's render order is mount order.

/** The zoom, home, controls and viewport trackers, mounted straight after the basemap. */
export function ChromeControllers({ chrome, isMobile }) {
  return (
    <>
      <MapName />
      <ZoomTracker onZoom={chrome.setZoom} />
      <CentreOnHomeControl
        homeCoords={chrome.homeCoords}
        origin={chrome.origin}
        onResetScope={chrome.resetToMyArea}
        onOpenSettings={chrome.onOpenSettings}
      />
      <ZoomControlPositioner position="bottomright" />
      <AttributionToggle enabled={isMobile} />
      {/* The Met Office credit in that control, while any warning is on the map. */}
      <MapCredit credit={chrome.credit} onHeight={chrome.onCreditHeight} />
      {/* The tab's own viewport, for the tide strip's in-view coastal count (tide-window-plan.md
          T6). */}
      <BoundsTracker onBounds={chrome.handleTideBounds} />
    </>
  );
}

ChromeControllers.propTypes = {
  chrome: PropTypes.shape({
    setZoom: PropTypes.func,
    homeCoords: PropTypes.shape({ lat: PropTypes.number, lon: PropTypes.number }),
    origin: PropTypes.shape({
      id: PropTypes.oneOfType([PropTypes.string, PropTypes.number]),
      name: PropTypes.string,
      baseName: PropTypes.string,
    }),
    resetToMyArea: PropTypes.func,
    onOpenSettings: PropTypes.func,
    handleTideBounds: PropTypes.func,
    credit: PropTypes.shape({ line: PropTypes.string, url: PropTypes.string }),
    onCreditHeight: PropTypes.func,
  }).isRequired,
  isMobile: PropTypes.bool,
};

/**
 * The map-touch and map-move dismissals, and the size sync.
 *
 * <p>⚠️ **A ground press does exactly one thing now: it deselects** (map-landing-plan.md
 * §3 L3, `docs/design/map-landing/README.md` §5). It used to close the nearest open
 * layer instead — a popover first, the callout only on a second press — and that
 * ordering existed because one press could do two things. It no longer can: the week
 * menu, Regions, Filters and the Legend are all ABOUT the map, so a press on the map
 * leaves every one of them open, and the only thing left for this handler to do is the
 * one the design carves out ("tapping bare ground still deselects a location — that is
 * a selection, not a panel").
 *
 * <p>So the `mousedown` snapshot this controller used to take is gone with the branch that
 * read it. ⚠️ It was NOT redundant beforehand and must not be reintroduced casually:
 * the four panels close themselves on a `document`-level `mousedown` that fires — and
 * commits — before the `click` this handler answers, so a plain closure over
 * `openMapMenu` read at click time already saw them closed. That timeline is still real
 * (`MapBackgroundClickController`'s class doc records it); there is simply no longer a
 * decision here that depends on it. Escape still orders the two layers, in
 * `handleMapPaneKeyDown`, because one key press there genuinely does have two possible
 * targets.
 */
export function DismissControllers({ dismiss, isMobile }) {
  return (
    <>
      {/* The peek sheet's map-touch collapse (map-mobile-sheet-plan.md §3 M2 task 7) — phone
          only; the sheet itself is never mounted on desktop/tablet. */}
      {isMobile && <MapTouchWatch />}
      {isMobile && (
        <SheetDismissOnMapTouch
          open={dismiss.sheetSection != null
            || (dismiss.askMode === 'expanded' && dismiss.askPhase !== 'busy')}
          onCollapse={() => dismiss.setOpenMapMenu(null)}
          ownMoveUntil={dismiss.askMoveClockRef}
        />
      )}
      <MapBackgroundClickController
        onBackgroundClick={() => {
          // One layer per action, like Escape: with a warning's popover open the click closes ONLY it, and with the tide
          // upsell open, only that.
          if (dismiss.warningShown) {
            dismiss.closeWarning();
            return;
          }
          if (dismiss.tideUpsellOpen) {
            dismiss.closeTideUpsell();
            return;
          }
          dismiss.setSelectedLocationName(null);
        }}
      />
      {/* A hand pan or zoom closes the tide upsell (plan §6.1); programmatic moves do not. */}
      <TideUpsellDismissOnMapMove
        open={dismiss.tideUpsellOpen}
        onClose={dismiss.closeTideUpsell}
        ownMoveUntil={dismiss.tideUpsellMoveClocks}
      />
      <MapSizeSync trigger={dismiss.resizeNonce} />
    </>
  );
}

DismissControllers.propTypes = {
  dismiss: PropTypes.shape({
    sheetSection: PropTypes.any,
    askMode: PropTypes.string,
    askPhase: PropTypes.string,
    setOpenMapMenu: PropTypes.func,
    askMoveClockRef: PropTypes.shape({ current: PropTypes.any }),
    warningShown: PropTypes.bool,
    closeWarning: PropTypes.func,
    tideUpsellOpen: PropTypes.bool,
    closeTideUpsell: PropTypes.func,
    setSelectedLocationName: PropTypes.func,
    tideUpsellMoveClocks: PropTypes.arrayOf(PropTypes.shape({ current: PropTypes.any })),
    resizeNonce: PropTypes.number,
  }).isRequired,
  isMobile: PropTypes.bool,
};

/**
 * The door, fly-to, fit and Ask cameras. Door cameras hold while the Map pane is hidden (`panelShown`, not
 * `paneVisible`: only the former tracks the 0x0 box; the latter also folds in window focus and modals). Mount
 * order is load-bearing: when several held moves release in the same commit their effects run in this
 * order (heat bounds, fly, fit), so the door's fit lands last and wins.
 */
export function CameraControllers({ camera, panelShown, placePanelOpen }) {
  return (
    <>
      <FlyToController
        target={camera.flyTarget}
        active={panelShown}
        onProgrammaticMove={camera.stampOwnCameraMove}
        placePanelOpen={placePanelOpen}
        onFlightChange={camera.setFlyInFlight}
      />
      <FitBoundsController
        target={camera.fitBoundsTarget}
        active={panelShown}
        onProgrammaticMove={camera.stampOwnCameraMove}
        placePanelOpen={placePanelOpen}
        onTakeView={camera.stampViewTaken}
        chromeNonce={camera.chromeTlNonce}
        placeSelected={camera.placeSelected}
      />
      {/* Ask PhotoCast's camera (F3): fits the picks once per answer and flies to a chosen one.
          `active` is the pane's own "is this on screen with nothing modal over it"
          (`paneVisible`), which is what holds the fit while the tablet's Ask sheet stands over
          the map and releases it when the sheet closes. */}
      <AskCameraController
        active={camera.paneVisible}
        answerId={camera.askAnswerId}
        points={camera.askPickSpots}
        selection={camera.askSelection}
        inset={camera.askInset}
        placeCover={camera.placeCover}
        placeSelected={camera.placeSelected}
        onOwnMove={camera.stampAskMove}
        onTakeView={camera.stampViewTaken}
        doorNonce={camera.doorNonce}
        placePanelOpen={placePanelOpen}
        overtakenAnswerId={camera.overtakenAnswerId}
      />
    </>
  );
}

CameraControllers.propTypes = {
  camera: PropTypes.shape({
    flyTarget: PropTypes.any,
    stampOwnCameraMove: PropTypes.func,
    setFlyInFlight: PropTypes.func,
    stampViewTaken: PropTypes.func,
    fitBoundsTarget: PropTypes.any,
    chromeTlNonce: PropTypes.any,
    placeSelected: PropTypes.bool,
    paneVisible: PropTypes.bool,
    askAnswerId: PropTypes.any,
    askPickSpots: PropTypes.any,
    askSelection: PropTypes.any,
    askInset: PropTypes.any,
    placeCover: PropTypes.number,
    stampAskMove: PropTypes.func,
    doorNonce: PropTypes.number,
    overtakenAnswerId: PropTypes.number,
  }).isRequired,
  panelShown: PropTypes.bool,
  placePanelOpen: PropTypes.bool,
};
