import { describe, it, expect } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import useSheetLayers from '../hooks/useSheetLayers.js';

const card = (rating) => ({ key: 'night:2026-12-31', isNight: true, allSpots: [{ rating }] });

describe('useSheetLayers: an open night list follows its night', () => {
  it('takes a changed card for the open night only', () => {
    const { result } = renderHook(() => useSheetLayers());
    act(() => result.current.refreshSheetCard(card(3)));
    expect(result.current.sheetScope).toBeNull();

    act(() => result.current.openSheetLayer({ sheetKey: card(3).key, sheetScope: { card: card(3), tierId: '45' } }));
    const opened = result.current.sheetScope;
    act(() => result.current.refreshSheetCard(card(3)));
    expect(result.current.sheetScope).toBe(opened);
    act(() => result.current.refreshSheetCard({ ...card(5), key: 'night:2027-01-01' }));
    expect(result.current.sheetScope).toBe(opened);

    act(() => result.current.refreshSheetCard(card(5)));
    expect(result.current.sheetScope).toEqual({ card: card(5), tierId: '45' });
  });
});
