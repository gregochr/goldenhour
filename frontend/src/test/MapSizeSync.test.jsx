/**
 * `MapSizeSync` — polls `invalidateSize` every 60ms for 340ms after mount or a `trigger` change, then stops; the
 * cleanup cancels both timers. Inert when the map has no `invalidateSize` (a harness stub).
 */
import React from 'react';
import {
  describe, it, expect, beforeEach, afterEach, vi,
} from 'vitest';
import { render } from '@testing-library/react';

let fakeMap;
vi.mock('react-leaflet', () => ({ useMap: () => fakeMap }));

import MapSizeSync from '../components/map/controllers/MapSizeSync.jsx';

let invalidateSize;

beforeEach(() => {
  vi.useFakeTimers();
  invalidateSize = vi.fn();
  fakeMap = { invalidateSize };
});

afterEach(() => {
  vi.useRealTimers();
});

describe('MapSizeSync', () => {
  it('invalidates every 60ms across the transition, without animation, then stops', () => {
    render(<MapSizeSync trigger={1} />);

    vi.advanceTimersByTime(59);
    expect(invalidateSize).not.toHaveBeenCalled();

    vi.advanceTimersByTime(1);
    expect(invalidateSize).toHaveBeenCalledWith({ animate: false });

    vi.advanceTimersByTime(340);
    const settled = invalidateSize.mock.calls.length;
    expect(settled).toBeGreaterThanOrEqual(5);

    vi.advanceTimersByTime(1_000);
    expect(invalidateSize).toHaveBeenCalledTimes(settled);
  });

  it('restarts the window when the trigger changes', () => {
    const view = render(<MapSizeSync trigger={1} />);
    vi.advanceTimersByTime(1_000);
    const first = invalidateSize.mock.calls.length;

    view.rerender(<MapSizeSync trigger={2} />);
    vi.advanceTimersByTime(60);

    expect(invalidateSize.mock.calls.length).toBe(first + 1);
  });

  it('stops polling on unmount', () => {
    const view = render(<MapSizeSync trigger={1} />);
    view.unmount();

    vi.advanceTimersByTime(1_000);

    expect(invalidateSize).not.toHaveBeenCalled();
  });

  it('is inert when the map has no invalidateSize, or is null', () => {
    fakeMap = {};
    render(<MapSizeSync trigger={1} />);
    fakeMap = null;
    render(<MapSizeSync trigger={1} />);

    vi.advanceTimersByTime(1_000);

    expect(invalidateSize).not.toHaveBeenCalled();
  });
});
