/**
 * The served shapes an away reader's drive lines come from: `GET /api/locations` rows (`LocationDto`, the fields the
 * app keeps and the drive ones), one region with a base, and the shared region-to-place drive matrix (not a test file).
 */
export const AWAY_REGION = {
  id: 3, name: 'North East', enabled: true, baseName: 'Alnwick', baseLat: 55.41, baseLon: -1.71,
  drivesMeasuredAt: '2026-01-10T02:00:00Z',
};

const served = ([id, name, lat, lon], extra = {}) => ({
  id, name, lat, lon, enabled: true, region: { id: 3, name: 'North East' }, locationType: ['LANDSCAPE'], tideType: [],
  solarEventType: ['SUNRISE', 'SUNSET'], bortleClass: 4, driveTargetChangedAt: '2025-06-01T12:00:00',
  drivePointName: null, drivePointLat: null, drivePointLon: null, ...extra,
});

/** Bamburgh has a drive point, Tynemouth none, Wastwater no route, Kelso moved since the base was measured. */
export const SERVED_LOCATIONS = [
  served([1, 'Bamburgh', 55.61, -1.71], {
    drivePointName: 'Mardale Head', drivePointLat: 54.49, drivePointLon: -2.82,
  }),
  served([2, 'Tynemouth', 55.02, -1.42]),
  served([3, 'Wastwater', 54.44, -3.3]),
  served([4, 'Kelso', 56.2, -2.43], { driveTargetChangedAt: '2026-01-12T09:00:00' }),
];

export const AWAY_MATRIX = { 3: { 1: 55, 2: 40 } };

/** A `GET /api/forecast` sunset row for each of them, so each has something to draw. */
export const SERVED_FORECASTS = SERVED_LOCATIONS.map((l) => ({
  locationName: l.name, locationLat: l.lat, locationLon: l.lon, targetDate: '2026-01-15', targetType: 'SUNSET',
  forecastRunAt: '2026-01-15T06:00:00', solarEventTime: '2026-01-15T16:12:00', rating: 4,
}));
