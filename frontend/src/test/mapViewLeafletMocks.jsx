/**
 * The inert Leaflet and react-leaflet stubs of the `MapView` suites that read nothing off the map (the night, star
 * filter and older-window suites, and {@code mapViewSpotMocks}). Import it before `MapView`; other mocks stay put.
 */
import React from 'react';
import { vi } from 'vitest';

const kit = vi.hoisted(() => ({ fakeMap: { extras: {}, events: null, containerTestId: 'map-container' } }));

/** `extras` is what a suite adds to, or replaces on, the fake map; `events` answers `useMapEvents`; `containerTestId` marks the map box. */
export const fakeMap = kit.fakeMap;

vi.mock('leaflet', () => {
  const icon = () => ({});
  const divIcon = (options) => ({ options });
  const point = (x, y) => ({ x, y });
  const svg = (options) => ({ options });
  return { default: { icon, divIcon, point, svg }, icon, divIcon, point, svg };
});
vi.mock('leaflet/dist/leaflet.css', () => ({}));
vi.mock('react-leaflet', () => ({
  MapContainer: ({ children }) => <div data-testid={kit.fakeMap.containerTestId}>{children}</div>,
  TileLayer: () => null,
  Popup: ({ children }) => <div>{children}</div>,
  Polyline: () => null,
  useMapEvents: (handlers) => kit.fakeMap.events?.(handlers) ?? null,
  useMap: () => ({
    eachLayer: () => {},
    getContainer: () => ({ clientHeight: 500, clientWidth: 800 }),
    getZoom: () => 9,
    once: () => {},
    off: () => {},
    flyTo: () => {},
    fitBounds: () => {},
    ...kit.fakeMap.extras,
  }),
}));
