/**
 * The pure decisions behind the Locations view (LocationManagementView): which location is selected, what the panel
 * is called and how it is keyed, and when a pending selection or an add result is stale. Each takes what the view
 * already holds and returns the same value the view used to compute inline; nothing here derives new data.
 */

/** The location the hash selects, or null when none is selected or none in the (optimistic) list has that id. */
export function selectedLocation(shown, selectedId) {
  return shown.find((loc) => loc.id === selectedId) ?? null;
}

/** The stored place for the selection: the failure box reads this so an optimistic turn on never misleads it. */
export function storedLocation(locations, selectedId, selected) {
  return locations.find((loc) => loc.id === selectedId) ?? selected;
}

/** True when the selected location's edit form is open with its values loaded. */
export function isEditing(selected, editor) {
  return selected != null && editor.editingId === selected.id && editor.values != null;
}

/** The panel's accessible name: Add location, the selected location, or the bare noun. */
export function panelLabelOf(adding, selected) {
  if (adding) return 'Add location';
  if (selected) return `Location ${selected.name}`;
  return 'Location';
}

/** What the layout keys the panel's selection on: 'add', the selected id, or null. */
export function selectionKeyOf(adding, selected) {
  if (adding) return 'add';
  if (selected) return selected.id;
  return null;
}

/** The panel's mode: 'add', 'edit' or 'view'. */
export function panelModeOf(adding, editing) {
  if (adding) return 'add';
  if (editing) return 'edit';
  return 'view';
}

/** The phone back bar's label: the location's name from its edit form, otherwise the list's name. */
export function backLabelOf(editing, selected) {
  return editing ? selected.name : 'Locations';
}

/** The row to mark selected in the list, or null. */
export function selectedRowId(selected) {
  return selected ? selected.id : null;
}

/** The server sentence to show under the toggle, only when the failed toggle was this location's. */
export function toggleErrorFor(error, selected) {
  return error?.id === selected.id ? error.message : '';
}

/** True once loaded when the hash names a location the list does not hold (a pasted unknown id). */
export function isUnknownSelection(loading, loadError, selectedId, selected) {
  return !loading && !loadError && selectedId != null && selected == null;
}

/** True when the sub-tab's attention count should be reported: loaded cleanly, with someone listening. */
export function shouldReportAttention(loading, loadError, onAttentionCountChange) {
  return Boolean(!loading && !loadError && onAttentionCountChange);
}

/** True when an add that resolved is still the form the admin submitted from: still open, same selection. */
export function addStillCurrent(now, before) {
  return now.adding && now.selectedId === before.selectedId;
}

/** The list with the created location appended unless it is already there (the re-read may have failed). */
export function withCreatedLocation(current, created) {
  return current.some((loc) => loc.id === created.id) ? current : [...current, created];
}
