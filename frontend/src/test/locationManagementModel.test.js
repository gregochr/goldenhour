import { describe, it, expect } from 'vitest';
import {
  addStillCurrent, backLabelOf, isEditing, isUnknownSelection, panelLabelOf, panelModeOf, selectedLocation,
  selectedRowId, selectionKeyOf, shouldReportAttention, storedLocation, toggleErrorFor, withCreatedLocation,
} from '../components/locationManagementModel.js';

const A = { id: 1, name: 'Alnmouth' };
const B = { id: 2, name: 'Bamburgh' };

describe('selectedLocation', () => {
  it('finds the location with the selected id', () => {
    expect(selectedLocation([A, B], 2)).toBe(B);
  });
  it('returns null for an id the list does not hold', () => {
    expect(selectedLocation([A, B], 9)).toBeNull();
  });
  it('returns null when nothing is selected', () => {
    expect(selectedLocation([A, B], null)).toBeNull();
  });
});

describe('storedLocation', () => {
  it('prefers the stored place over the optimistic one', () => {
    const stored = { id: 1, name: 'Alnmouth', enabled: false };
    expect(storedLocation([stored], 1, { ...stored, enabled: true })).toBe(stored);
  });
  it('falls back to the selected place when the stored list lacks it', () => {
    expect(storedLocation([B], 1, A)).toBe(A);
  });
  it('falls back to null when there is no selection either', () => {
    expect(storedLocation([B], null, null)).toBeNull();
  });
});

describe('isEditing', () => {
  it('is true when the selected location is being edited and its values are loaded', () => {
    expect(isEditing(A, { editingId: 1, values: {} })).toBe(true);
  });
  it('is false with no selection', () => {
    expect(isEditing(null, { editingId: 1, values: {} })).toBe(false);
  });
  it('is false when another location is being edited', () => {
    expect(isEditing(A, { editingId: 2, values: {} })).toBe(false);
  });
  it('is false while the edit values are not loaded', () => {
    expect(isEditing(A, { editingId: 1, values: null })).toBe(false);
  });
});

describe('panelLabelOf', () => {
  it('names Add location while adding, even with a selection', () => {
    expect(panelLabelOf(true, A)).toBe('Add location');
  });
  it('names the selected location', () => {
    expect(panelLabelOf(false, A)).toBe('Location Alnmouth');
  });
  it('names the bare noun with no selection', () => {
    expect(panelLabelOf(false, null)).toBe('Location');
  });
});

describe('selectionKeyOf', () => {
  it('is add while adding, even with a selection', () => {
    expect(selectionKeyOf(true, A)).toBe('add');
  });
  it('is the selected id', () => {
    expect(selectionKeyOf(false, B)).toBe(2);
  });
  it('is null with nothing open', () => {
    expect(selectionKeyOf(false, null)).toBeNull();
  });
});

describe('panelModeOf', () => {
  it('is add while adding, even when editing', () => {
    expect(panelModeOf(true, true)).toBe('add');
  });
  it('is edit when editing', () => {
    expect(panelModeOf(false, true)).toBe('edit');
  });
  it('is view otherwise', () => {
    expect(panelModeOf(false, false)).toBe('view');
  });
});

describe('backLabelOf', () => {
  it('is the location name from its edit form', () => {
    expect(backLabelOf(true, A)).toBe('Alnmouth');
  });
  it('is Locations otherwise, without reading the selection', () => {
    expect(backLabelOf(false, null)).toBe('Locations');
  });
});

describe('selectedRowId', () => {
  it('is the selected id', () => {
    expect(selectedRowId(B)).toBe(2);
  });
  it('is null with no selection', () => {
    expect(selectedRowId(null)).toBeNull();
  });
});

describe('toggleErrorFor', () => {
  it('is the message when the failed toggle was this location', () => {
    expect(toggleErrorFor({ id: 1, message: 'Boom' }, A)).toBe('Boom');
  });
  it('is empty when the failed toggle was another location', () => {
    expect(toggleErrorFor({ id: 2, message: 'Boom' }, A)).toBe('');
  });
  it('is empty when no toggle failed', () => {
    expect(toggleErrorFor(null, A)).toBe('');
  });
});

describe('isUnknownSelection', () => {
  it('is true once loaded when the hash names a location the list lacks', () => {
    expect(isUnknownSelection(false, false, 9, null)).toBe(true);
  });
  it('is false while loading', () => {
    expect(isUnknownSelection(true, false, 9, null)).toBe(false);
  });
  it('is false after a load error', () => {
    expect(isUnknownSelection(false, true, 9, null)).toBe(false);
  });
  it('is false with no id in the hash', () => {
    expect(isUnknownSelection(false, false, null, null)).toBe(false);
  });
  it('is false when the location is found', () => {
    expect(isUnknownSelection(false, false, 1, A)).toBe(false);
  });
});

describe('shouldReportAttention', () => {
  const listener = () => {};
  it('is true once loaded cleanly with a listener', () => {
    expect(shouldReportAttention(false, false, listener)).toBe(true);
  });
  it('is false while loading', () => {
    expect(shouldReportAttention(true, false, listener)).toBe(false);
  });
  it('is false after a load error', () => {
    expect(shouldReportAttention(false, true, listener)).toBe(false);
  });
  it('is false with no listener', () => {
    expect(shouldReportAttention(false, false, undefined)).toBe(false);
  });
});

describe('addStillCurrent', () => {
  it('is true while the form is open on the same selection', () => {
    expect(addStillCurrent({ adding: true, selectedId: 3 }, { adding: true, selectedId: 3 })).toBe(true);
  });
  it('is false once the form closed', () => {
    expect(addStillCurrent({ adding: false, selectedId: 3 }, { adding: true, selectedId: 3 })).toBe(false);
  });
  it('is false once the selection moved', () => {
    expect(addStillCurrent({ adding: true, selectedId: 4 }, { adding: true, selectedId: 3 })).toBe(false);
  });
});

describe('withCreatedLocation', () => {
  it('appends a created location the list lacks', () => {
    expect(withCreatedLocation([A], B)).toEqual([A, B]);
  });
  it('returns the very same list when it already holds the created location', () => {
    const current = [A, B];
    expect(withCreatedLocation(current, { id: 2, name: 'Bamburgh (re-read)' })).toBe(current);
  });
});
