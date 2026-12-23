import { describe, it, expect } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import useSheetLayers from '../hooks/useSheetLayers.js';

const draw = () => renderHook(() => useSheetLayers()).result;
const state = (result) => {
  const { sheetKey, sheetScope } = result.current;
  return { sheetKey, sheetScope };
};
const CLOSED = { sheetKey: null, sheetScope: null };
const SCOPE = { tierId: '45' };

describe('useSheetLayers', () => {
  it('starts with nothing open', () => {
    expect(state(draw())).toEqual(CLOSED);
  });

  it('opens the spot list with its snapshot, and takes it down given nothing', () => {
    const result = draw();
    act(() => { result.current.openSheetLayer({ sheetKey: 'k', sheetScope: SCOPE }); });
    expect(state(result)).toEqual({ sheetKey: 'k', sheetScope: SCOPE });

    act(() => { result.current.openSheetLayer(null); });
    expect(state(result)).toEqual(CLOSED);
  });

  it('keeps one opener for the life of the shell', () => {
    const result = draw();
    const { openSheetLayer } = result.current;
    act(() => { openSheetLayer({ sheetKey: 'k' }); });
    expect(result.current.openSheetLayer).toBe(openSheetLayer);
  });
});
