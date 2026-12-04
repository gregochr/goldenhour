/**
 * `BoundsTracker` — reports the viewport on mount and on `moveend`/`zoomend`. The mount read is guarded because
 * harness stubs carry no `getBounds`.
 */
import React from 'react';
import {
  describe, it, expect, beforeEach, vi,
} from 'vitest';
import { render } from '@testing-library/react';

let handlers;
let fakeMap;
vi.mock('react-leaflet', () => ({
  useMap: () => fakeMap,
  useMapEvents: (h) => { handlers = h; return null; },
}));

import BoundsTracker from '../components/map/controllers/BoundsTracker.jsx';

const BOUNDS = { south: 1 };

beforeEach(() => {
  handlers = null;
  fakeMap = { getBounds: () => BOUNDS };
});

describe('BoundsTracker', () => {
  it('reads the initial bounds on mount', () => {
    const onBounds = vi.fn();
    render(<BoundsTracker onBounds={onBounds} />);

    expect(onBounds).toHaveBeenCalledWith(BOUNDS);
  });

  it('reports the target bounds on moveend and zoomend', () => {
    const onBounds = vi.fn();
    render(<BoundsTracker onBounds={onBounds} />);
    onBounds.mockClear();
    const moved = { north: 2 };
    const zoomed = { north: 3 };

    handlers.moveend({ target: { getBounds: () => moved } });
    handlers.zoomend({ target: { getBounds: () => zoomed } });

    expect(onBounds).toHaveBeenNthCalledWith(1, moved);
    expect(onBounds).toHaveBeenNthCalledWith(2, zoomed);
  });

  it('skips the initial read when the map has no getBounds, or yields no bounds', () => {
    const onBounds = vi.fn();
    fakeMap = {};
    render(<BoundsTracker onBounds={onBounds} />);
    fakeMap = { getBounds: () => null };
    render(<BoundsTracker onBounds={onBounds} />);

    expect(onBounds).not.toHaveBeenCalled();
  });
});
