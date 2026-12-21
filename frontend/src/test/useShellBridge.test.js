import { describe, it, expect, vi } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { useShellBridge } from '../hooks/useShellBridge.js';

describe('useShellBridge', () => {
  it('starts on the plan screen with the map view closed', () => {
    const { result } = renderHook(() => useShellBridge());

    expect(result.current.activeScreen).toBe('plan');
    expect(result.current.mapViewOpen).toBe(false);
  });

  it('starts with no closer and no map-view doors registered', () => {
    const { result } = renderHook(() => useShellBridge());

    expect(result.current.closeShellDialogs.current).toBeNull();
    expect(result.current.mapViewDoors.current).toBeNull();
  });

  it('returns exactly the eight bridge members', () => {
    const { result } = renderHook(() => useShellBridge());

    expect(Object.keys(result.current).sort()).toEqual([
      'activeScreen', 'closeAllShellDialogs', 'closeShellDialogs', 'mapViewDoors', 'mapViewOpen',
      'registerCloseDialogs', 'registerOpenMap', 'setActiveScreen',
    ]);
  });

  it('reports the map view as open only while the shell says map', () => {
    const { result } = renderHook(() => useShellBridge());

    act(() => result.current.setActiveScreen('map'));
    expect(result.current.activeScreen).toBe('map');
    expect(result.current.mapViewOpen).toBe(true);

    act(() => result.current.setActiveScreen('operations'));
    expect(result.current.activeScreen).toBe('operations');
    expect(result.current.mapViewOpen).toBe(false);

    act(() => result.current.setActiveScreen('plan'));
    expect(result.current.mapViewOpen).toBe(false);
  });

  it('stores the registered closer in the closer ref', () => {
    const { result } = renderHook(() => useShellBridge());
    const closer = vi.fn();

    act(() => result.current.registerCloseDialogs(closer));

    expect(result.current.closeShellDialogs.current).toBe(closer);
  });

  it('calls the registered closer, with no arguments, through closeAllShellDialogs', () => {
    const { result } = renderHook(() => useShellBridge());
    const closer = vi.fn(() => 'closed');
    act(() => result.current.registerCloseDialogs(closer));

    expect(result.current.closeAllShellDialogs()).toBe('closed');
    expect(closer).toHaveBeenCalledTimes(1);
    expect(closer).toHaveBeenCalledWith();
  });

  it('closeAllShellDialogs is a no-op before a closer registers', () => {
    const { result } = renderHook(() => useShellBridge());

    expect(result.current.closeAllShellDialogs()).toBeUndefined();
  });

  it('closeAllShellDialogs is a no-op after the closer unregisters', () => {
    const { result } = renderHook(() => useShellBridge());
    const closer = vi.fn();
    act(() => result.current.registerCloseDialogs(closer));
    act(() => result.current.registerCloseDialogs(null));

    expect(result.current.closeAllShellDialogs()).toBeUndefined();
    expect(closer).not.toHaveBeenCalled();
  });

  it('closeAllShellDialogs reads the latest closer, not the one present when it was created', () => {
    const { result } = renderHook(() => useShellBridge());
    const first = vi.fn();
    const second = vi.fn();
    const closeAll = result.current.closeAllShellDialogs;

    act(() => result.current.registerCloseDialogs(first));
    act(() => result.current.registerCloseDialogs(second));
    closeAll();

    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledTimes(1);
  });

  it('stores the registered map-view doors', () => {
    const { result } = renderHook(() => useShellBridge());
    const doors = { open: vi.fn(), close: vi.fn() };

    act(() => result.current.registerOpenMap(doors));

    expect(result.current.mapViewDoors.current).toBe(doors);
  });

  it('clears the map-view doors when registered as null', () => {
    const { result } = renderHook(() => useShellBridge());
    act(() => result.current.registerOpenMap({ open: vi.fn(), close: vi.fn() }));

    act(() => result.current.registerOpenMap(null));

    expect(result.current.mapViewDoors.current).toBeNull();
  });

  it('keeps every ref and callback identity across renders and screen changes', () => {
    const { result, rerender } = renderHook(() => useShellBridge());
    const first = result.current;

    rerender();
    act(() => result.current.setActiveScreen('map'));
    rerender();

    expect(result.current).not.toBe(first);
    expect(result.current.closeShellDialogs).toBe(first.closeShellDialogs);
    expect(result.current.mapViewDoors).toBe(first.mapViewDoors);
    expect(result.current.registerCloseDialogs).toBe(first.registerCloseDialogs);
    expect(result.current.closeAllShellDialogs).toBe(first.closeAllShellDialogs);
    expect(result.current.registerOpenMap).toBe(first.registerOpenMap);
    expect(result.current.setActiveScreen).toBe(first.setActiveScreen);
  });

  it('keeps the two refs apart: a closer never lands in the doors ref and doors never land in the closer ref', () => {
    const { result } = renderHook(() => useShellBridge());
    const closer = vi.fn();
    const doors = { open: vi.fn(), close: vi.fn() };

    act(() => {
      result.current.registerCloseDialogs(closer);
      result.current.registerOpenMap(doors);
    });

    expect(result.current.closeShellDialogs.current).toBe(closer);
    expect(result.current.mapViewDoors.current).toBe(doors);
    expect(result.current.closeShellDialogs).not.toBe(result.current.mapViewDoors);
  });
});
