/**
 * The react-leaflet stub of the `MapView` suites that sit on the corner container (MapViewMapScreen, PlanHandoff, Ask
 * and AskPeekStateTable), recording what is asked of the camera. Import it before `MapView`.
 */
import React from 'react';
import { vi } from 'vitest';
import { corner } from './mapViewCornerMocks.js';

const kit = vi.hoisted(() => ({
  camera: {
    flyTo: [], fitBounds: [], fitOptions: [], eventHandlers: [], extras: {},
  },
}));

/**
 * `flyTo` holds each call's arguments, `fitBounds` and `fitOptions` each call's two, `eventHandlers` every
 * `useMapEvents` handlers object; `extras` is what a suite adds to the fake map. Empty the lists in `beforeEach`.
 */
export const camera = kit.camera;

vi.mock('react-leaflet', () => ({
  MapContainer: ({ children }) => <div data-testid="map-container">{children}</div>,
  TileLayer: () => null,
  Popup: ({ children }) => <div>{children}</div>,
  Polyline: () => null,
  useMapEvents: (handlers) => { kit.camera.eventHandlers.push(handlers); return null; },
  useMap: () => ({
    eachLayer: () => {},
    getContainer: () => ({ clientHeight: 500 }),
    getZoom: () => 9,
    once: () => {},
    off: () => {},
    flyTo: (...args) => { kit.camera.flyTo.push(args); },
    fitBounds: (bounds, options) => { kit.camera.fitBounds.push(bounds); kit.camera.fitOptions.push(options); },
    addControl: () => {},
    _corner: corner.el,
    ...kit.camera.extras,
  }),
}));
