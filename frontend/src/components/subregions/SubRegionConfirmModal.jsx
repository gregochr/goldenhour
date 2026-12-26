import { createPortal } from 'react-dom';
import PropTypes from 'prop-types';
import Modal from '../shared/Modal.jsx';

/**
 * The desktop confirmation dialog, stacked over Settings. Portalled to {@code <body>}: Settings goes inert while
 * this is up, and a dialog inside its subtree would go inert with it.
 *
 * @param {object} props
 * @param {() => void} props.onClose
 * @param {import('react').ReactNode} props.children
 * @param {boolean} props.held a save is out: nothing dismisses this, and Back goes to Settings beneath
 */
export default function SubRegionConfirmModal({ onClose, children, held }) {
  return createPortal(
    <Modal
      label="Save and lock"
      onClose={onClose}
      closeOnEscape
      back={held ? undefined : 'close'}
      maxWidth="md"
      data-testid="sub-regions-confirm-modal"
    >
      {children}
    </Modal>,
    document.body,
  );
}

SubRegionConfirmModal.propTypes = {
  onClose: PropTypes.func.isRequired,
  children: PropTypes.node.isRequired,
  held: PropTypes.bool.isRequired,
};
