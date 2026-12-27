/**
 * The viewport and zoom trackers on REAL react-leaflet and Leaflet, with a refit made by a controller mounted before
 * them, which is the order `MapCanvasLayers` draws them in.
 *
 * <p>`useMapEvents` unsubscribes and resubscribes whenever it is handed a new handlers object. A non-animated refit
 * fires `moveend` synchronously from an earlier sibling's effect, which falls between the two. What breaks if these
 * fail: after a scope switch or a region jump the Tide button is missing with coast on screen (or stays with none),
 * and the zoom-gated layers keep the old level, until the reader pans.
 */
import {
  describe, it, expect, vi, beforeAll, afterAll,
} from 'vitest';
import { render } from '@testing-library/react';
import { MapContainer } from 'react-leaflet';
import HeatBoundsController from '../components/map/camera/HeatBoundsController.jsx';
import BoundsTracker from '../components/map/controllers/BoundsTracker.jsx';
import ZoomTracker from '../components/map/controllers/ZoomTracker.jsx';

const SIZE = { clientWidth: 800, clientHeight: 600 };
const originals = {};
beforeAll(() => {
  for (const [name, value] of Object.entries(SIZE)) {
    originals[name] = Object.getOwnPropertyDescriptor(HTMLElement.prototype, name);
    Object.defineProperty(HTMLElement.prototype, name, { configurable: true, get: () => value });
  }
});
afterAll(() => {
  for (const name of Object.keys(SIZE)) {
    if (originals[name]) Object.defineProperty(HTMLElement.prototype, name, originals[name]);
    else delete HTMLElement.prototype[name];
  }
});

const COAST = [[55.2, -1.9], [55.7, -1.4]];
const FELLS = [[54.3, -3.4], [54.6, -2.9]];

function Trackers({ target, nonce, onBounds, onZoom }) {
  return (
    <MapContainer center={[55.45, -1.65]} zoom={7} zoomAnimation={false}>
      <HeatBoundsController bounds={target} nonce={nonce} />
      <ZoomTracker onZoom={onZoom} />
      <BoundsTracker onBounds={onBounds} />
    </MapContainer>
  );
}

function refit() {
  const onBounds = vi.fn();
  const onZoom = vi.fn();
  const props = { onBounds, onZoom };
  const view = render(<Trackers {...props} target={COAST} nonce={0} />);
  // The first fit of a map is the baseline; the second is a move.
  view.rerender(<Trackers {...props} target={FELLS} nonce={1} />);
  return { onBounds, onZoom };
}

describe('a refit made before the trackers in the tree', () => {
  it('reports the viewport it moved to', () => {
    const { onBounds } = refit();

    const seen = onBounds.mock.calls.at(-1)[0];
    expect(seen.contains([54.45, -3.15])).toBe(true);
    expect(seen.contains([55.45, -1.65])).toBe(false);
  });

  it('reports the zoom it moved to', () => {
    const { onZoom } = refit();

    expect(onZoom.mock.calls.at(-1)[0]).toBeGreaterThan(7);
  });
});
