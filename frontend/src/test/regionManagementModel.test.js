import { describe, it, expect } from 'vitest';
import {
  toggleRegionEnabled, decorationFrom, offSelectedIdOf, withSavedRegion, panelLabelOf, selectionKeyOf, isSubMode,
  toggleErrorFor,
} from '../components/regionManagementModel.js';

describe('toggleRegionEnabled', () => {
  it('flips enabled on the toggled region only and keeps the others as they are', () => {
    const a = { id: 1, name: 'A', enabled: true };
    const b = { id: 2, name: 'B', enabled: false };
    const result = toggleRegionEnabled([a, b], 1);
    expect(result).toEqual([{ id: 1, name: 'A', enabled: false }, b]);
    expect(result[1]).toBe(b);
  });

  it('turns an off region on', () => {
    expect(toggleRegionEnabled([{ id: 2, enabled: false }], 2)).toEqual([{ id: 2, enabled: true }]);
  });

  it('leaves every region unchanged when the id matches none', () => {
    expect(toggleRegionEnabled([{ id: 1, enabled: true }], 9)).toEqual([{ id: 1, enabled: true }]);
  });
});

describe('decorationFrom', () => {
  it('passes both lists through and reports no failure when both arrived', () => {
    const locs = [{ id: 1 }];
    const ars = [{ id: 2 }];
    expect(decorationFrom(locs, ars)).toEqual({ locations: locs, areas: ars, decorationFailed: false });
  });

  it('empties the locations and flags the failure when the locations fetch failed', () => {
    expect(decorationFrom(null, [{ id: 2 }])).toEqual({ locations: [], areas: [{ id: 2 }], decorationFailed: true });
  });

  it('empties the areas and flags the failure when the areas fetch failed', () => {
    expect(decorationFrom([{ id: 1 }], null)).toEqual({ locations: [{ id: 1 }], areas: [], decorationFailed: true });
  });

  it('treats a non-array payload as a failure', () => {
    expect(decorationFrom({}, 'x')).toEqual({ locations: [], areas: [], decorationFailed: true });
  });
});

describe('offSelectedIdOf', () => {
  const regions = [{ id: 1, enabled: true }, { id: 2, enabled: false }];

  it('returns the id of a selected region that is off', () => {
    expect(offSelectedIdOf(regions, 2)).toBe(2);
  });

  it('returns null for a selected region that is on', () => {
    expect(offSelectedIdOf(regions, 1)).toBeNull();
  });

  it('returns null when the selection names no stored region', () => {
    expect(offSelectedIdOf(regions, 7)).toBeNull();
  });

  it('returns null when nothing is selected', () => {
    expect(offSelectedIdOf(regions, null)).toBeNull();
  });
});

describe('withSavedRegion', () => {
  it('appends a saved region the list does not hold yet', () => {
    expect(withSavedRegion([{ id: 1 }], { id: 2 })).toEqual([{ id: 1 }, { id: 2 }]);
  });

  it('returns the very same list when the saved region is already there', () => {
    const current = [{ id: 1 }, { id: 2 }];
    expect(withSavedRegion(current, { id: 2 })).toBe(current);
  });
});

describe('panelLabelOf', () => {
  it('names Add region while adding, even with a selection', () => {
    expect(panelLabelOf(true, { name: 'Lakes' })).toBe('Add region');
  });

  it('names the selected region', () => {
    expect(panelLabelOf(false, { name: 'Lakes' })).toBe('Region Lakes');
  });

  it('falls back to the bare word with no selection', () => {
    expect(panelLabelOf(false, null)).toBe('Region');
  });
});

describe('selectionKeyOf', () => {
  it('is add while adding, even with a selection', () => {
    expect(selectionKeyOf(true, { id: 4 })).toBe('add');
  });

  it('is the selected id', () => {
    expect(selectionKeyOf(false, { id: 4 })).toBe(4);
  });

  it('is null with neither', () => {
    expect(selectionKeyOf(false, null)).toBeNull();
  });
});

describe('isSubMode', () => {
  const selected = { id: 1 };

  it('is true for a selected region on a form mode', () => {
    expect(isSubMode(false, selected, 'rename')).toBe(true);
    expect(isSubMode(false, selected, 'base')).toBe(true);
  });

  it('is false on the region view', () => {
    expect(isSubMode(false, selected, 'view')).toBe(false);
  });

  it('is false while adding', () => {
    expect(isSubMode(true, selected, 'rename')).toBe(false);
  });

  it('is false with no selection', () => {
    expect(isSubMode(false, null, 'rename')).toBe(false);
  });
});

describe('toggleErrorFor', () => {
  it('gives the sentence when it belongs to the selected region', () => {
    expect(toggleErrorFor({ id: 3, message: 'Refused.' }, { id: 3 })).toBe('Refused.');
  });

  it('gives an empty string when it belongs to another region', () => {
    expect(toggleErrorFor({ id: 4, message: 'Refused.' }, { id: 3 })).toBe('');
  });

  it('gives an empty string when there is no error', () => {
    expect(toggleErrorFor(null, { id: 3 })).toBe('');
  });
});
