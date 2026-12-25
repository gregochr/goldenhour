import PropTypes from 'prop-types';
import SubRegionPickerSheet from './SubRegionPickerSheet.jsx';
import SubRegionSaveConfirm from './SubRegionSaveConfirm.jsx';
import SubRegionConfirmModal from './SubRegionConfirmModal.jsx';
import SubRegionSheetHeader from './SubRegionSheetHeader.jsx';
import SubRegionSheetFooter from './SubRegionSheetFooter.jsx';
import SubRegionError from './SubRegionError.jsx';
import useBackLayer from '../../hooks/useBackLayer.js';

/**
 * What the section draws over Settings: the phone's picker sheet, or the desktop's confirmation.
 *
 * <p>The sheet's confirmation is a step inside one dialog, but it takes its own Back layer: Back pops it and
 * leaves the sheet's history entry in place, so a second Back still closes only the sheet. While a save is out
 * neither confirmation has a layer, so Back goes to what is beneath.
 *
 * @param {object} props
 * @param {object} props.layout from {@code sectionLayout}
 * @param {boolean} props.confirming
 * @param {object} props.confirmProps the confirmation's own props, less {@code stacked}
 * @param {() => void} props.onClose closes the sheet
 * @param {object} props.header the sheet header's props
 * @param {object} props.footer the sheet footer's props
 * @param {string} props.error the error line, drawn in the sheet
 * @param {import('react').ReactNode} props.picker
 */
export default function SubRegionDialogs({
  layout, confirming, confirmProps, onClose, header, footer, error, picker,
}) {
  const { busy, onKeepEditing } = confirmProps;
  useBackLayer({ open: Boolean(layout.sheetOpen) && confirming && !busy, onBack: onKeepEditing });

  return (
    <>
      {layout.sheetOpen && (
        <SubRegionPickerSheet
          header={<SubRegionSheetHeader {...header} />}
          footer={<SubRegionSheetFooter {...footer} />}
          error={<SubRegionError message={error} testId="sub-regions-sheet-error" />}
          picker={picker}
          confirming={confirming}
          // On the confirmation, Escape, Back, ✕ and the backdrop step back to the picker. With the save out
          // there is no picker to step back to, so they close the sheet.
          onClose={confirming && !busy ? onKeepEditing : onClose}
          confirm={<SubRegionSaveConfirm {...confirmProps} stacked />}
        />
      )}

      {layout.confirmModal && (
        <SubRegionConfirmModal onClose={onKeepEditing} held={busy}>
          <SubRegionSaveConfirm {...confirmProps} stacked={false} />
        </SubRegionConfirmModal>
      )}
    </>
  );
}

SubRegionDialogs.propTypes = {
  layout: PropTypes.shape({ sheetOpen: PropTypes.bool, confirmModal: PropTypes.bool }).isRequired,
  confirming: PropTypes.bool.isRequired,
  confirmProps: PropTypes.shape({
    date: PropTypes.string,
    adding: PropTypes.arrayOf(PropTypes.string).isRequired,
    removing: PropTypes.arrayOf(PropTypes.string).isRequired,
    onConfirm: PropTypes.func.isRequired,
    onKeepEditing: PropTypes.func.isRequired,
    busy: PropTypes.bool.isRequired,
  }).isRequired,
  onClose: PropTypes.func.isRequired,
  header: PropTypes.object.isRequired,
  footer: PropTypes.object.isRequired,
  error: PropTypes.string,
  picker: PropTypes.node.isRequired,
};
