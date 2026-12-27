/**
 * Shared fixtures for the place panel's tests (`MapPlacePanel*.test.jsx`): a stubbed Leaflet map, two places, a
 * sunset window and a score row. One copy, so the panel's host, stacked and pick tests build the same world.
 */
import { vi } from 'vitest';

/**
 * A Leaflet map stubbed to what the panel touches. `point` is where every place projects (mutable per test);
 * `panBy` and `flyTo` record their calls. The container sits in a wrapper, as the real chrome root does.
 */
export function makeMap({ size = { x: 1000, y: 600 }, offsetWidth = size.x } = {}) {
  const handlers = new Map();
  const wrap = document.createElement('div');
  const container = document.createElement('div');
  wrap.appendChild(container);
  document.body.appendChild(wrap);
  Object.defineProperty(container, 'offsetWidth', { value: offsetWidth, configurable: true });
  vi.spyOn(container, 'getBoundingClientRect').mockReturnValue({
    left: 0, top: 0, right: size.x, bottom: size.y, width: size.x, height: size.y,
  });
  const map = {
    zoom: 9,
    point: { x: 300, y: 300 },
    panByCalls: [],
    flyToCalls: [],
    container,
    getZoom() { return this.zoom; },
    getSize: () => size,
    getContainer: () => container,
    latLngToContainerPoint() { return { ...this.point }; },
    panBy(delta, opts) { this.panByCalls.push([delta, opts]); },
    flyTo(latlng, zoom) { this.flyToCalls.push([latlng, zoom]); },
    on(events, fn) { for (const e of events.split(' ')) handlers.set(e, [...(handlers.get(e) || []), fn]); },
    off(events, fn) {
      for (const e of events.split(' ')) {
        handlers.set(e, (handlers.get(e) || []).filter((h) => h !== fn));
      }
    },
    fire(event) { (handlers.get(event) || []).forEach((fn) => fn()); },
  };
  return map;
}

export const TODAY = '2026-06-15';

export const LOCATION = {
  id: 7,
  name: 'Bamburgh',
  lat: 55.6,
  lon: -1.7,
  regionName: 'North East',
  bortleClass: 3,
  tideType: ['HIGH'],
  locationType: ['SEASCAPE'],
};

export const OTHER = {
  id: 8,
  name: 'Saltburn-by-the-Sea',
  lat: 54.58,
  lon: -0.97,
  regionName: 'North York Moors & Coast',
  bortleClass: 5,
  tideType: [],
  locationType: ['SEASCAPE'],
};

export const SUNSET_EVENT = {
  id: `solar:${TODAY}:SUNSET`,
  kind: 'solar',
  eventType: 'SUNSET',
  date: TODAY,
  label: 'Tonight sunset',
  dayLabel: 'Tonight',
  time: '21:10',
  badges: [
    { type: 'KING_TIDE', label: 'King tide', rarityRank: 1 },
    { type: 'DUST', label: 'Saharan dust', rarityRank: 2 },
  ],
};

export function scoreRow(overrides = {}) {
  return {
    locationId: LOCATION.id,
    locationName: LOCATION.name,
    date: TODAY,
    targetType: 'SUNSET',
    rating: 4,
    summary: 'A warm, layered sky with a clean sea horizon.',
    fierySkyPotential: 70,
    goldenHourPotential: 65,
    goldenHourStart: `${TODAY}T19:30:00Z`,
    goldenHourEnd: `${TODAY}T20:10:00Z`,
    ...overrides,
  };
}
