import { describe, it, expect, vi } from 'vitest';
import { renderHook } from '@testing-library/react';
import { useMapViewDoors } from '../hooks/useMapViewDoors.js';

const mount = () => {
  const mapScreen = { publishEscape: vi.fn(), publishStep: vi.fn() };
  return { mapScreen, ...renderHook(() => useMapViewDoors(mapScreen)) };
};

describe('useMapViewDoors', () => {
  it("answers the view's Escape with the ladder assigned last", () => {
    const { mapScreen, result } = mount();
    result.current.escapeCloseRef.current = () => true;
    expect(mapScreen.publishEscape.mock.calls[0][0]()).toBe(true);
  });

  it('closes nothing before a ladder is assigned', () => {
    const { mapScreen } = mount();
    expect(mapScreen.publishEscape.mock.calls[0][0]()).toBe(false);
  });

  it("steps through the window control's own step", () => {
    const { mapScreen, result } = mount();
    const step = vi.fn();
    result.current.stepControlRef.current = step;
    mapScreen.publishStep.mock.calls[0][0](-1);
    expect(step).toHaveBeenCalledWith(-1);
  });

  it('ignores a step with no control mounted', () => {
    const { mapScreen } = mount();
    expect(() => mapScreen.publishStep.mock.calls[0][0](1)).not.toThrow();
  });

  it('publishes each door once', () => {
    const { mapScreen, rerender } = mount();
    rerender();
    expect([mapScreen.publishEscape.mock.calls.length, mapScreen.publishStep.mock.calls.length]).toEqual([1, 1]);
  });

  it('mounts outside the view', () => {
    const { result } = renderHook(() => useMapViewDoors(null));
    expect(result.current.stepControlRef.current).toBeNull();
  });
});
