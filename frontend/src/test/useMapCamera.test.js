/**
 * `useMapCamera` — the map view's camera state: fly/fit targets, the heat-fit nonce, the jump-fit sequence, the
 * in-flight flag and the own-move stamp.
 */
import {
  describe, it, expect, afterEach, vi,
} from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { useMapCamera } from '../hooks/useMapCamera.js';

afterEach(() => {
  vi.useRealTimers();
});

describe('useMapCamera', () => {
  it('starts with no targets, a zero nonce and quiet refs', () => {
    const { result } = renderHook(() => useMapCamera());

    expect(result.current.flyTarget).toBeNull();
    expect(result.current.fitBoundsTarget).toBeNull();
    expect(result.current.heatFitNonce).toBe(0);
    expect(result.current.flyInFlightRef.current).toBe(false);
    expect(result.current.ownCameraMoveRef.current).toBe(0);
  });

  it('holds the fly and fit targets it is given', () => {
    const { result } = renderHook(() => useMapCamera());

    act(() => result.current.setFlyTarget({ lat: 1, lon: 2 }));
    act(() => result.current.setFitBoundsTarget({ key: 'k', points: [[1, 2]] }));

    expect(result.current.flyTarget).toEqual({ lat: 1, lon: 2 });
    expect(result.current.fitBoundsTarget).toEqual({ key: 'k', points: [[1, 2]] });
  });

  it('bumpHeatFit advances the nonce by one each call, with a stable identity', () => {
    const { result } = renderHook(() => useMapCamera());
    const { bumpHeatFit } = result.current;

    act(() => bumpHeatFit());
    act(() => result.current.bumpHeatFit());

    expect(result.current.heatFitNonce).toBe(2);
    expect(result.current.bumpHeatFit).toBe(bumpHeatFit);
  });

  it('nextJumpFitNonce is monotonic and does not re-render', () => {
    let renders = 0;
    const { result } = renderHook(() => { renders += 1; return useMapCamera(); });
    const before = renders;

    const first = result.current.nextJumpFitNonce();
    const second = result.current.nextJumpFitNonce();

    expect(first).toBe(1);
    expect(second).toBe(2);
    expect(renders).toBe(before);
  });

  it('setFlyInFlight writes the ref', () => {
    const { result } = renderHook(() => useMapCamera());

    result.current.setFlyInFlight(true);
    expect(result.current.flyInFlightRef.current).toBe(true);
    result.current.setFlyInFlight(false);
    expect(result.current.flyInFlightRef.current).toBe(false);
  });

  it('stampOwnCameraMove writes now plus 1500 ms', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-04T10:00:00Z'));
    const { result } = renderHook(() => useMapCamera());

    result.current.stampOwnCameraMove();

    expect(result.current.ownCameraMoveRef.current).toBe(Date.now() + 1500);
  });
});

describe('useMapCamera — taking the view', () => {
  it('marks the place selected NOW, not the one (or none) selected at mount', () => {
    const { result, rerender } = renderHook(({ name }) => useMapCamera(name), { initialProps: { name: null } });
    rerender({ name: 'Bamburgh' });

    act(() => result.current.stampViewTaken());

    expect(result.current.viewTakenRef.current).toBe('Bamburgh');
  });
});
