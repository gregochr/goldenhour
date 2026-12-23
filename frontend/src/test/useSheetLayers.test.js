import { describe, it, expect } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import useSheetLayers from '../hooks/useSheetLayers.js';

const draw = () => renderHook(() => useSheetLayers()).result;
const state = (result) => {
  const {
    sheetKey, sheetScope, sheetSpot, sheetWindowKey,
  } = result.current;
  return {
    sheetKey, sheetScope, sheetSpot, sheetWindowKey,
  };
};
const CLOSED = {
  sheetKey: null, sheetScope: null, sheetSpot: null, sheetWindowKey: null,
};
const SPOT = { id: 1, name: 'Whitby' };
const SCOPE = { tierId: '45' };

describe('useSheetLayers', () => {
  it('starts with nothing open', () => {
    expect(state(draw())).toEqual(CLOSED);
  });

  it('opens one layer at a time, taking down whatever else was there', () => {
    const result = draw();
    act(() => { result.current.openSheetLayer({ sheetKey: 'k', sheetScope: SCOPE }); });
    expect(state(result)).toEqual({ ...CLOSED, sheetKey: 'k', sheetScope: SCOPE });

    act(() => { result.current.openSheetLayer({ spot: SPOT }); });
    expect(state(result)).toEqual({ ...CLOSED, sheetSpot: SPOT });

    act(() => { result.current.openSheetLayer(null); });
    expect(state(result)).toEqual(CLOSED);
  });

  it('drops a focused window that an earlier route left', () => {
    const result = draw();
    act(() => { result.current.setSheetWindowKey('2026-10-05:SUNSET'); });
    act(() => { result.current.openSheetLayer({ spot: SPOT }); });
    expect(result.current.sheetWindowKey).toBeNull();
  });

  it('keeps one opener for the life of the shell', () => {
    const result = draw();
    const { openSheetLayer } = result.current;
    act(() => { openSheetLayer({ spot: SPOT }); });
    expect(result.current.openSheetLayer).toBe(openSheetLayer);
  });
});
