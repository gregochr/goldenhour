/** Pure decisions behind RegionManagementView: no React, no fetching, no new derivations. */

/** The optimistic toggle: flips {@code enabled} on the toggled region only. */
export function toggleRegionEnabled(current, toggledId) {
  return current.map((r) => (r.id === toggledId ? { ...r, enabled: !r.enabled } : r));
}

/** The decoration payload from the locations and areas fetches (null when either failed). */
export function decorationFrom(locs, ars) {
  return {
    locations: Array.isArray(locs) ? locs : [],
    areas: Array.isArray(ars) ? ars : [],
    decorationFailed: !Array.isArray(locs) || !Array.isArray(ars),
  };
}

/** The id of the selected region when it is stored as off, else null. */
export function offSelectedIdOf(regions, selectedId) {
  const storedSelected = regions.find((r) => r.id === selectedId);
  return storedSelected && !storedSelected.enabled ? storedSelected.id : null;
}

/** The region list with a just-saved region appended when the re-read has not brought it in yet. */
export function withSavedRegion(current, saved) {
  return current.some((r) => r.id === saved.id) ? current : [...current, saved];
}

/** The panel's accessible label. */
export function panelLabelOf(adding, selected) {
  if (adding) return 'Add region';
  if (selected) return `Region ${selected.name}`;
  return 'Region';
}

/** The key the layout uses to tell one panel selection from another. */
export function selectionKeyOf(adding, selected) {
  if (adding) return 'add';
  if (selected) return selected.id;
  return null;
}

/** True when a region's own form (Rename, Edit base) is open. */
export function isSubMode(adding, selected, mode) {
  return !adding && selected != null && mode !== 'view';
}

/** The refused toggle's sentence, only for the region it belongs to. */
export function toggleErrorFor(toggleError, selected) {
  return toggleError?.id === selected.id ? toggleError.message : '';
}
