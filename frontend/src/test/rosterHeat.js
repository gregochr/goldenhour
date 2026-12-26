/**
 * The heat prop of the `MapView` suites that only need the roster drawn: no points, no windows. No mocks here.
 */
export function rosterHeat(locations) {
  const spots = locations.map((l) => ({
    id: l.id, name: l.name, lat: l.lat, lng: l.lon, rid: l.regionName ?? 'North East',
  }));
  return {
    enabled: true,
    hasHome: false,
    spots,
    areaSpots: spots,
    pointsByKey: new Map(),
    windows: [],
    areaBounds: [[54.3, -3.4], [55.7, -1.3]],
    catalogueBounds: [[54.3, -3.4], [56.4, -1.3]],
  };
}
