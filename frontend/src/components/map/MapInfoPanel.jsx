import React from 'react';
import PropTypes from 'prop-types';
import CloseButton from '../shared/CloseButton.jsx';

/**
 * The frame of the Map's Best bet reason panel (glance-to-map-plan.md G1): a capped panel hung under the top-left
 * chrome group at the frame level (`.wf-bestbet-panel` in `index.css`) with the standard `CloseButton` floated top
 * right. The caller owns what it says and when it is open. (A warning no longer has a panel: it opens in place under
 * its row, map-warning-row-plan.md M2.)
 *
 * @param {object} props
 * @param {string} props.className the panel's placement class
 * @param {string} props.hostTestId the frame's test id
 * @param {string} props.closeTestId the Close button's test id
 * @param {string} props.closeLabel the Close button's accessible name ("Close Best bet")
 * @param {Function} props.onClose closes the panel
 * @param {React.ReactNode} props.children the panel's content
 */
export default function MapInfoPanel({
  className, hostTestId, closeTestId, closeLabel, onClose, children,
}) {
  return (
    <div className={className} data-testid={hostTestId}>
      <CloseButton label={closeLabel} testId={closeTestId} className="wf-bestbet-panel-x" onClick={onClose} />
      {children}
    </div>
  );
}

MapInfoPanel.propTypes = {
  className: PropTypes.string.isRequired,
  hostTestId: PropTypes.string.isRequired,
  closeTestId: PropTypes.string.isRequired,
  closeLabel: PropTypes.string.isRequired,
  onClose: PropTypes.func.isRequired,
  children: PropTypes.node,
};
