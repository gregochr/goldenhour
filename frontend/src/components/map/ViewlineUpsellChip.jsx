import PropTypes from 'prop-types';
import ProUpsellDoor, { AURORA_UPSELL_BODY, AURORA_UPSELL_HEADING } from '../shared/ProUpsell.jsx';
import CloseButton from '../shared/CloseButton.jsx';

/** The LITE viewline-upsell chip: the Pro door and its dismiss cross. */
export default function ViewlineUpsellChip({ onDismiss, mapPaneRef }) {
  return (
    <div data-testid="viewline-upsell-chip" data-map-obstacle="box" className="wf-viewline-upsell">
      {/* The door's popover opens UPWARD (this column hugs the map's bottom edge). If the alert
          ends while focus is inside the door, or the cross is pressed, focus goes to the map pane
          root (tabIndex -1), not <body>, where the pane's Escape handler would never hear it. */}
      <ProUpsellDoor
        label="Viewline"
        heading={AURORA_UPSELL_HEADING}
        body={AURORA_UPSELL_BODY}
        testIdPrefix="viewline-upsell"
        popoverIsMapObstacle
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
