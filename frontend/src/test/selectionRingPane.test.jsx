import { describe, it, expect, afterEach } from 'vitest';
import { render, renderHook, cleanup } from '@testing-library/react';
import L from 'leaflet';
import SelectionRing from '../components/map/SelectionRing.jsx';
import { useLabelPane } from '../components/map/mapLabelHooks.js';
import { useMapPoint } from '../hooks/useMapPoint.js';
import { ringPaneFor } from '../utils/selectionRingPane.js';

let map;
let host;

function realMap() {
  host = document.createElement('div');
  Object.defineProperty(host, 'clientWidth', { value: 800 });
  Object.defineProperty(host, 'clientHeight', { value: 500 });
  Object.defineProperty(host, 'offsetWidth', { value: 800 });
  document.body.appendChild(host);
  map = L.map(host, { center: [55, -2], zoom: 9 });
  return map;
}

afterEach(() => {
  cleanup();
  map?.remove();
  host?.remove();
  map = null;
  host = null;
});

describe('the selection ring paints under the place labels', () => {
  it('goes in a pane of its own, below the label pane and above the markers, as a child of the map pane', () => {
    realMap();
    const { result } = renderHook(() => useLabelPane(map));
    const { getByTestId } = render(<SelectionRing map={map} point={{ x: 100, y: 100 }} />);
    const pane = getByTestId('map-selection-ring').parentElement;

    expect(pane.parentElement).toBe(map.getPane('mapPane'));
    expect(Number(pane.style.zIndex)).toBeLessThan(Number(result.current.style.zIndex));
    expect(Number(pane.style.zIndex)).toBeGreaterThan(600);
    expect(pane.style.pointerEvents).toBe('none');
  });

  it('keeps the ring on its place after a pan, placed by the pane\'s layer pixel', () => {
    realMap();
    const at = [55.1, -2.1];
    const { result } = renderHook(() => useMapPoint(map, ...at));
    map.panBy([60, 40], { animate: false });
    map.fire('moveend');
    const { getByTestId, rerender } = render(<SelectionRing map={map} point={result.current} />);
    rerender(<SelectionRing map={map} point={result.current} />);
    const ring = getByTestId('map-selection-ring');
    const layer = map.latLngToLayerPoint(at);

    expect(ring.style.left).toBe(`${layer.x}px`);
    expect(ring.style.top).toBe(`${layer.y}px`);
  });
});

describe('a map that cannot make panes', () => {
  it('has no ring pane, and the ring is drawn in place at the container pixel', () => {
    expect(ringPaneFor(null)).toBeNull();
    expect(ringPaneFor({ createPane: () => undefined })).toBeNull();
    const { getByTestId, container } = render(
      <SelectionRing map={{}} point={{ x: 10, y: 20, layer: { x: 1, y: 2 } }} />,
    );
    const ring = getByTestId('map-selection-ring');

    expect(ring.parentElement).toBe(container);
    expect(ring.style.left).toBe('10px');
  });
});
