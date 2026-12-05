/**
 * `ZoomTracker` — reports the map's zoom on `zoomend` and once at mount (a construction-time fit lands before
 * its listener attaches). Harness stubs may hand back `null` from `useMapEvents`, which must stay inert.
 */
import React from 'react';
import {
  describe, it, expect, beforeEach, vi,
} from 'vitest';
import { render } from '@testing-library/react';

let handlers;
let mapStub;
vi.mock('react-leaflet', () => ({
  useMapEvents: (h) => { handlers = h; return mapStub; },
}));

import ZoomTracker from '../components/map/controllers/ZoomTracker.jsx';

beforeEach(() => {
  handlers = null;
  mapStub = { getZoom: () => 12 };
});

describe('ZoomTracker', () => {
  it('reports the real zoom once on mount', () => {
    const onZoom = vi.fn();
    render(<ZoomTracker onZoom={onZoom} />);

    expect(onZoom).toHaveBeenCalledTimes(1);
    expect(onZoom).toHaveBeenCalledWith(12);
  });

  it('reports the target zoom on zoomend', () => {
    const onZoom = vi.fn();
    render(<ZoomTracker onZoom={onZoom} />);
    onZoom.mockClear();

    handlers.zoomend({ target: { getZoom: () => 7 } });

    expect(onZoom).toHaveBeenCalledWith(7);
  });

  it('does nothing at mount when the map has no getZoom (a harness stub)', () => {
    mapStub = null;
    const onZoom = vi.fn();

    expect(() => render(<ZoomTracker onZoom={onZoom} />)).not.toThrow();
    expect(onZoom).not.toHaveBeenCalled();
  });
});
