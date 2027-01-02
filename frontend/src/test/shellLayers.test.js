import { describe, it, expect } from 'vitest';
import shellLayersUp from '../utils/shellLayers.js';

const NONE = {
  sheetCard: null, areaSheet: null, searchSeed: null, guideModal: false,
};

describe('shellLayersUp', () => {
  it.each([
    ['nothing', {}, false, false],
    ['the spot list', { sheetCard: { key: 'k' } }, true, true],
    ['the area sheet', { areaSheet: { id: 1 } }, true, true],
    ['the plan page', { planPage: '2026-05-10-SUNRISE' }, true, true],
    ['the phone\'s filter sheet', { lensSheetOpen: true }, true, true],
    ['Find, seeded empty', { searchSeed: '' }, false, true],
    ['the guide as a dialog', { guideModal: true }, false, true],
  ])('with %s up', (_name, over, stackedOverLayer, modalOpenOverLayer) => {
    expect(shellLayersUp({ ...NONE, ...over })).toStrictEqual({ stackedOverLayer, modalOpenOverLayer });
  });
});
