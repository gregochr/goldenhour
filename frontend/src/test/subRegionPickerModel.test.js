import { describe, it, expect } from 'vitest';
import {
  boxClass, chipClass, describedByFor, flipRegion, hintTextFor, indexOptions, initialOpenRegions, isRowBlocked,
  labelClass, limitLine, nameClass, rowMeta, toggleOutcome,
} from '../components/subregions/subRegionPickerModel.js';

const BASE = 'flex w-[18px] h-[18px] shrink-0 items-center justify-center rounded-badge border peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-plex-gold';

describe('subRegionPickerModel text', () => {
  it('limitLine names the limit', () => {
    expect(limitLine(3)).toBe('Choose up to 3 — remove one to swap.');
  });

  it('hintTextFor gives the removals-only line when over a lowered limit', () => {
    expect(hintTextFor(true, 3)).toBe('Remove sub-regions to get within the limit. You can add again after saving.');
  });

  it('hintTextFor gives the limit line otherwise', () => {
    expect(hintTextFor(false, 5)).toBe('Choose up to 5 — remove one to swap.');
  });

  it('rowMeta says "1 location" in the singular with no examples', () => {
    expect(rowMeta({ locationCount: 1 })).toBe('1 location');
  });

  it('rowMeta says "locations" in the plural and treats an empty examples list as none', () => {
    expect(rowMeta({ locationCount: 0, exampleLocations: [] })).toBe('0 locations');
  });

  it('rowMeta appends the examples after a middle dot', () => {
    expect(rowMeta({ locationCount: 12, exampleLocations: ['A', 'B'] })).toBe('12 locations · A, B');
  });
});

describe('subRegionPickerModel indexing', () => {
  const options = [
    { regionId: 1, subRegions: [{ areaId: 10, name: 'a' }, { areaId: 11, name: 'b' }] },
    { regionId: 2, subRegions: [{ areaId: 20, name: 'c' }] },
    { regionId: 3, subRegions: [] },
  ];

  it('initialOpenRegions opens only regions holding a chosen sub-region, in option order', () => {
    expect([...initialOpenRegions(options, new Set([20, 11]))]).toEqual([1, 2]);
  });

  it('initialOpenRegions opens nothing when nothing is chosen', () => {
    expect([...initialOpenRegions(options, new Set())]).toEqual([]);
  });

  it('indexOptions maps each area to its option and to its region', () => {
    const { byId, regionOf } = indexOptions(options);
    expect([...byId.entries()]).toEqual([
      [10, { areaId: 10, name: 'a' }], [11, { areaId: 11, name: 'b' }], [20, { areaId: 20, name: 'c' }],
    ]);
    expect([...regionOf.entries()]).toEqual([[10, 1], [11, 1], [20, 2]]);
  });

  it('flipRegion closes an open region without touching the original set', () => {
    const prev = new Set([1, 2]);
    expect([...flipRegion(prev, 1)]).toEqual([2]);
    expect([...prev]).toEqual([1, 2]);
  });

  it('flipRegion opens a closed region', () => {
    expect([...flipRegion(new Set([1]), 2)]).toEqual([1, 2]);
  });
});

describe('subRegionPickerModel toggleOutcome', () => {
  const ctx = {
    read: false, chosen: new Set([1, 2]), locked: new Set([2]), lockedReason: 'Locked for now',
    addsBlocked: false, hintText: 'At the limit', value: [1, 2],
  };

  it('does nothing in read mode', () => {
    expect(toggleOutcome(1, { ...ctx, read: true })).toEqual({ next: null, nudge: null });
  });

  it('removes a chosen, unlocked pick', () => {
    expect(toggleOutcome(1, ctx)).toEqual({ next: [2], nudge: null });
  });

  it('nudges with the locked reason when a locked pick is toggled', () => {
    expect(toggleOutcome(2, ctx)).toEqual({ next: null, nudge: { areaId: 2, text: 'Locked for now' } });
  });

  it('says nothing when a locked pick has no reason', () => {
    expect(toggleOutcome(2, { ...ctx, lockedReason: '' })).toEqual({ next: null, nudge: null });
  });

  it('nudges with the hint when adding is blocked', () => {
    expect(toggleOutcome(3, { ...ctx, addsBlocked: true })).toEqual({
      next: null, nudge: { areaId: 3, text: 'At the limit' },
    });
  });

  it('adds an unchosen pick at the end', () => {
    expect(toggleOutcome(3, ctx)).toEqual({ next: [1, 2, 3], nudge: null });
  });
});

describe('subRegionPickerModel row state', () => {
  const idle = { read: false, isLocked: false, isChosen: false, addsBlocked: false };

  it('a free row is not blocked', () => {
    expect(isRowBlocked(idle)).toBe(false);
  });

  it('every row is blocked in read mode', () => {
    expect(isRowBlocked({ ...idle, read: true })).toBe(true);
  });

  it('a locked row is blocked', () => {
    expect(isRowBlocked({ ...idle, isLocked: true, isChosen: true })).toBe(true);
  });

  it('an unchosen row is blocked at the limit but a chosen one is not', () => {
    expect(isRowBlocked({ ...idle, addsBlocked: true })).toBe(true);
    expect(isRowBlocked({ ...idle, addsBlocked: true, isChosen: true })).toBe(false);
  });

  const ids = { lockedReason: 'why', limitId: 'lim', lockedId: 'lck' };

  it('an unchosen row at the limit is described by the limit line', () => {
    expect(describedByFor({ ...idle, ...ids, addsBlocked: true })).toBe('lim');
  });

  it('a locked row with a reason is described by the locked line', () => {
    expect(describedByFor({ ...idle, ...ids, isLocked: true, isChosen: true })).toBe('lck');
  });

  it('a locked row without a reason has no description', () => {
    expect(describedByFor({ ...idle, ...ids, lockedReason: '', isLocked: true, isChosen: true })).toBeUndefined();
  });

  it('read mode never points at the limit line', () => {
    expect(describedByFor({ ...idle, ...ids, read: true, addsBlocked: true })).toBeUndefined();
  });

  it('a free row has no description', () => {
    expect(describedByFor({ ...idle, ...ids })).toBeUndefined();
  });
});

describe('subRegionPickerModel classes', () => {
  const chipBase = 'inline-flex items-center gap-1 rounded-full border border-plex-border bg-plex-surface-light py-1 text-xs text-plex-text ';

  it('chipClass pads a plain chip evenly', () => {
    expect(chipClass(true)).toBe(`${chipBase}px-3`);
  });

  it('chipClass leaves room on the right for the remove button', () => {
    expect(chipClass(false)).toBe(`${chipBase}pl-3 pr-1`);
  });

  it('boxClass fills a chosen, editable box in the strong colour', () => {
    expect(boxClass({ isChosen: true, read: false, isLocked: false, blocked: false }))
      .toBe(`${BASE} bg-plex-text border-plex-text text-plex-bg`);
  });

  it('boxClass fills a chosen box in the secondary colour in read mode', () => {
    expect(boxClass({ isChosen: true, read: true, isLocked: false, blocked: true }))
      .toBe(`${BASE} bg-plex-text-secondary border-plex-text-secondary text-plex-bg`);
  });

  it('boxClass fills a chosen locked box in the secondary colour', () => {
    expect(boxClass({ isChosen: true, read: false, isLocked: true, blocked: true }))
      .toBe(`${BASE} bg-plex-text-secondary border-plex-text-secondary text-plex-bg`);
  });

  it('boxClass dashes an unchosen blocked box', () => {
    expect(boxClass({ isChosen: false, read: false, isLocked: false, blocked: true }))
      .toBe(`${BASE} border-plex-border-light border-dashed`);
  });

  it('boxClass leaves an unchosen free box solid, with the trailing space', () => {
    expect(boxClass({ isChosen: false, read: false, isLocked: false, blocked: false }))
      .toBe(`${BASE} border-plex-border-light `);
  });

  it('labelClass shows a default cursor when blocked', () => {
    expect(labelClass(true)).toBe('flex min-h-14 items-center gap-3 px-3 py-2 cursor-default');
  });

  it('labelClass shows a pointer when free', () => {
    expect(labelClass(false)).toBe('flex min-h-14 items-center gap-3 px-3 py-2 cursor-pointer');
  });

  it('nameClass mutes an unchosen blocked name', () => {
    expect(nameClass(false, true)).toBe('text-sm text-plex-text-muted');
  });

  it('nameClass keeps a chosen blocked name strong', () => {
    expect(nameClass(true, true)).toBe('text-sm text-plex-text');
  });

  it('nameClass keeps an unchosen free name strong', () => {
    expect(nameClass(false, false)).toBe('text-sm text-plex-text');
  });
});
