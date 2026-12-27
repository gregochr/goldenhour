import PropTypes from 'prop-types';
import BottomSheet from '../BottomSheet.jsx';

/**
 * The phone's picker sheet. The confirmation replaces its content, so the page never holds a third dialog.
 *
 * @param {object} props
 * @param {boolean} props.confirming show the confirmation in place of the picker
 * @param {() => void} props.onClose
 * @param {import('react').ReactNode} props.header pinned above the picker
 * @param {import('react').ReactNode} props.footer pinned below the picker
 * @param {import('react').ReactNode} props.error
 * @param {import('react').ReactNode} props.picker
 * @param {import('react').ReactNode} props.confirm the confirmation's content
 */
export default function SubRegionPickerSheet({ confirming, onClose, header, footer, error, picker, confirm }) {
  return (
    <BottomSheet
      open
      onClose={onClose}
      label="Your sub-regions"
      // The picker sheet is the house tall sheet (the viewport less 24px); the confirmation is a short
      // sheet sized to its content, at the bottom.
      size={confirming ? 'default' : 'tall'}
      closeOnEscape
      back="close"
      header={confirming ? null : header}
      footer={confirming ? null : footer}
    >
      {confirming ? (
        <div className="pt-2" data-testid="sub-regions-sheet-confirm">{confirm}</div>
      ) : (
        <div className="flex flex-col gap-3 pt-2" data-testid="sub-regions-sheet">
          {error}
          {picker}
        </div>
      )}
    </BottomSheet>
  );
}

SubRegionPickerSheet.propTypes = {
  confirming: PropTypes.bool.isRequired,
  onClose: PropTypes.func.isRequired,
  header: PropTypes.node.isRequired,
  footer: PropTypes.node.isRequired,
  error: PropTypes.node,
  picker: PropTypes.node.isRequired,
  confirm: PropTypes.node.isRequired,
};
