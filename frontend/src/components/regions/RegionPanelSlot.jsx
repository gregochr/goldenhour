import PropTypes from 'prop-types';
import RegionPanel from './RegionPanel.jsx';
import RegionForm from './RegionForm.jsx';
import { toggleErrorFor } from '../regionManagementModel.js';

/**
 * The region panel's body: the Add region form, a region's Rename / Edit base form, the region panel, or nothing.
 * Stateless; every callback comes from RegionManagementView.
 */
export default function RegionPanelSlot({
  adding, selected = null, mode, toggling, toggleError = null,
  onClose, onSetMode, onSaved, onRefresh, onToggle,
}) {
  if (adding) {
    return (
      <RegionForm mode="add" onClose={onClose} onCancel={onClose} onSaved={onSaved} onRefresh={onRefresh} />
    );
  }
  if (selected && mode !== 'view') {
    return (
      <RegionForm
        key={`${selected.id}:${mode}`}
        mode={mode}
        region={selected}
        onClose={onClose}
        onCancel={() => onSetMode('view')}
        onSaved={onSaved}
        onRefresh={onRefresh}
      />
    );
  }
  if (selected) {
    return (
      <RegionPanel
        key={selected.id}
        region={selected}
        onClose={onClose}
        onRename={() => onSetMode('rename')}
        onEditBase={() => onSetMode('base')}
        onToggle={onToggle}
        toggling={toggling}
        toggleError={toggleErrorFor(toggleError, selected)}
      />
    );
  }
  return null;
}

RegionPanelSlot.propTypes = {
  adding: PropTypes.bool.isRequired,
  selected: PropTypes.object,
  mode: PropTypes.string.isRequired,
  toggling: PropTypes.bool.isRequired,
  toggleError: PropTypes.shape({ id: PropTypes.number, message: PropTypes.string }),
  onClose: PropTypes.func.isRequired,
  onSetMode: PropTypes.func.isRequired,
  onSaved: PropTypes.func.isRequired,
  onRefresh: PropTypes.func.isRequired,
  onToggle: PropTypes.func.isRequired,
};
