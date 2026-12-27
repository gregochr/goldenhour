import PropTypes from 'prop-types';

/**
 * What the Ask doors (the two fields, the bar and their upsell popover) share, grouped by the shell so each takes one
 * prop for it. The names inside are the shell's own.
 */
export const askDoorPropType = PropTypes.shape({
  askLocked: PropTypes.bool.isRequired,
  askBlocked: PropTypes.bool.isRequired,
  askUpsellOpen: PropTypes.bool.isRequired,
  askUpsellId: PropTypes.string.isRequired,
  askUpsellRootRef: PropTypes.shape({ current: PropTypes.any }).isRequired,
  askTriggerRef: PropTypes.shape({ current: PropTypes.any }).isRequired,
  onAskTriggerKeyDown: PropTypes.func.isRequired,
  toggleAskUpsell: PropTypes.func.isRequired,
  closeAskUpsell: PropTypes.func.isRequired,
  isForeignDialogOpen: PropTypes.func.isRequired,
});

/** What the dock and the sheet both answer with: the view asked about, and what a pick and a plan can do. */
export const askContentPropType = PropTypes.shape({
  askViewSpec: PropTypes.shape({ view: PropTypes.string.isRequired, label: PropTypes.string.isRequired }).isRequired,
  askPickActions: PropTypes.func.isRequired,
  askPlanActions: PropTypes.shape({
    showOnMap: PropTypes.func, canShow: PropTypes.func, setPostcode: PropTypes.func,
  }).isRequired,
});
