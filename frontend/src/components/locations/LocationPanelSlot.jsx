import PropTypes from 'prop-types';
import LocationPanel from './LocationPanel.jsx';
import LocationEditForm from './LocationEditForm.jsx';
import LocationAddForm from './LocationAddForm.jsx';
import { toggleErrorFor } from '../locationManagementModel.js';

/**
 * The location panel's body: the Add location form, the selected location's edit form, the location panel, or
 * nothing. Stateless; every hook result and callback comes from LocationManagementView.
 */
export default function LocationPanelSlot({
  adding, editing, selected = null, stored = null, editor, add, toggle, failureReset, unroutable,
  regions, subRegions, aliasesFailed, onSubmit, onClose, onCancelEdit,
  noteEditing = false, onNoteEditStart = undefined, onNoteEditEnd = undefined,
}) {
  if (adding) {
    return (
      <LocationAddForm
        add={add}
        regions={regions}
        subRegions={subRegions}
        onSubmit={onSubmit}
        onCancel={onClose}
      />
    );
  }
  if (editing) {
    return (
      <LocationEditForm
        key={selected.id}
        location={selected}
        editor={editor}
        regions={regions}
        subRegions={subRegions}
        aliasesFailed={aliasesFailed}
        onClose={onClose}
        onCancel={onCancelEdit}
      />
    );
  }
  if (selected) {
    return (
      <LocationPanel
        key={selected.id}
        location={selected}
        onClose={onClose}
        onEdit={() => editor.start(selected)}
        onToggle={toggle.toggle}
        toggling={toggle.pendingIds.has(selected.id)}
        failureLocation={stored}
        unroutable={unroutable.get(selected.id) ?? null}
        toggleError={toggleErrorFor(toggle.error, selected)}
        resetting={failureReset.pending.has(selected.name)}
        resetError={failureReset.errors[selected.name] ?? null}
        onReset={(fallback) => failureReset.reset(selected.name, fallback)}
        noteEditing={noteEditing}
        onNoteEditStart={onNoteEditStart}
        onNoteEditEnd={onNoteEditEnd}
      />
    );
  }
  return null;
}

LocationPanelSlot.propTypes = {
  adding: PropTypes.bool.isRequired,
  editing: PropTypes.bool.isRequired,
  selected: PropTypes.object,
  stored: PropTypes.object,
  editor: PropTypes.object.isRequired,
  add: PropTypes.object.isRequired,
  toggle: PropTypes.object.isRequired,
  failureReset: PropTypes.object.isRequired,
  unroutable: PropTypes.instanceOf(Map).isRequired,
  regions: PropTypes.arrayOf(PropTypes.object).isRequired,
  subRegions: PropTypes.arrayOf(PropTypes.object).isRequired,
  aliasesFailed: PropTypes.bool.isRequired,
  onSubmit: PropTypes.func.isRequired,
  onClose: PropTypes.func.isRequired,
  onCancelEdit: PropTypes.func.isRequired,
  noteEditing: PropTypes.bool,
  onNoteEditStart: PropTypes.func,
  onNoteEditEnd: PropTypes.func,
};
