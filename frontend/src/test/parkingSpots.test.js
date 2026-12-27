import { describe, it, expect } from 'vitest';
import {
  COORDS_ERROR, SPOT_NAME_ERROR, WALK_ERROR, emptySpotRow, isParkingError, makeMainSpot, moveRow, parkingPayload,
  parseCoords, parseWalk, pastePending, spotErrorField, spotRowsError, storedParkingFields, walkAfterDrivePoint,
} from '../utils/parkingSpots.js';

const SHORE = { name: 'Example Farm shore', lat: 55.1, lon: -1.5, whenToUse: 'At low water', walkMinutes: 5 };
const BAY = { name: 'Example Bay', lat: 55.2, lon: -1.6, whenToUse: null, walkMinutes: null };
const MAIN = { name: 'Example village', lat: 55.15, lon: -1.55 };

const stored = (overrides = {}) => ({
  ...storedParkingFields({ drivePointWalkMinutes: 10, parkingSpots: [SHORE, BAY] }),
  drivePoint: { ...MAIN },
  drivePointBaseline: { ...MAIN },
  ...overrides,
});

describe('parseCoords', () => {
  it('reads a latitude then a longitude', () => {
    expect(parseCoords('55.1234, -1.5678')).toEqual({ lat: 55.1234, lon: -1.5678 });
    expect(parseCoords(' 0,0 ')).toEqual({ lat: 0, lon: 0 });
  });

  it.each(['', '55.1', '55.1 -1.5', '91, 0', '0, 181', 'north, west', undefined])('refuses %s', (text) => {
    expect(parseCoords(text)).toBeNull();
  });
});

describe('parseWalk', () => {
  it('reads blank as none, and whole minutes from 0 to 180', () => {
    expect(parseWalk('')).toBeNull();
    expect(parseWalk('0')).toBe(0);
    expect(parseWalk('180')).toBe(180);
  });

  it.each(['181', '-1', '2.5', 'ten'])('refuses %s', (text) => {
    expect(parseWalk(text)).toBeNaN();
  });
});

describe('walkAfterDrivePoint', () => {
  const values = stored();

  it('keeps the walk through a rename', () => {
    expect(walkAfterDrivePoint(values, { ...MAIN, name: 'Renamed' })).toBe('10');
  });

  it('empties it when the point moves or goes, and brings it back with the stored point', () => {
    expect(walkAfterDrivePoint(values, { ...MAIN, lat: 55.3 })).toBe('');
    expect(walkAfterDrivePoint(values, null)).toBe('');
    expect(walkAfterDrivePoint({ ...values, drivePoint: null, drivePointWalk: '' }, MAIN)).toBe('10');
  });
});

describe('parkingPayload', () => {
  it('sends nothing when nothing changed, so an absent list leaves the spots alone', () => {
    expect(parkingPayload(stored())).toEqual({ fields: {} });
  });

  it('sends an empty list when every spot is removed', () => {
    expect(parkingPayload(stored({ parkingSpots: [] }))).toEqual({ fields: { parkingSpots: [] } });
  });

  it('sends the whole list in its new order', () => {
    const values = stored();
    const out = parkingPayload({ ...values, parkingSpots: moveRow(values.parkingSpots, 1, -1) });
    expect(out.fields.parkingSpots).toEqual([BAY, SHORE]);
  });

  it('sends a walk change alone, and clears a removed walk', () => {
    expect(parkingPayload(stored({ drivePointWalk: '12' }))).toEqual({ fields: { drivePointWalkMinutes: 12 } });
    expect(parkingPayload(stored({ drivePointWalk: ' ' }))).toEqual({ fields: { clearDrivePointWalk: true } });
  });

  it('sends the walk again with a moved point, since the server drops it otherwise', () => {
    expect(parkingPayload(stored({ drivePoint: { ...MAIN, lat: 55.3 } })))
      .toEqual({ fields: { drivePointWalkMinutes: 10 } });
  });

  it('sends no walk without a drive point', () => {
    expect(parkingPayload(stored({ drivePoint: null, drivePointWalk: '' }))).toEqual({ fields: {} });
  });

  it('names the field that cannot be sent', () => {
    expect(parkingPayload(stored({ drivePointWalk: '200' }))).toEqual({ error: WALK_ERROR, field: 'walk' });
    const rows = stored().parkingSpots;
    const bad = [rows[0], { ...rows[1], coords: 'nowhere' }];
    expect(parkingPayload(stored({ parkingSpots: bad }))).toEqual({ error: COORDS_ERROR, field: 'spot:1' });
  });

  it('puts a nameless row and a bad row walk on their row', () => {
    expect(spotRowsError([emptySpotRow()])).toEqual({ error: SPOT_NAME_ERROR, field: 'spot:0' });
    const [row] = stored().parkingSpots;
    expect(spotRowsError([{ ...row, walk: '999' }])).toEqual({ error: WALK_ERROR, field: 'spot:0' });
  });
});

describe('makeMainSpot', () => {
  it('swaps the row with the main spot, the old main joining the list with no "when to use"', () => {
    const after = makeMainSpot(stored(), 0);

    expect(after.drivePoint).toEqual({ name: SHORE.name, lat: SHORE.lat, lon: SHORE.lon });
    expect(after.drivePointWalk).toBe('5');
    expect(parkingPayload(after).fields).toEqual({
      drivePointWalkMinutes: 5,
      parkingSpots: [{ ...MAIN, whenToUse: null, walkMinutes: 10 }, BAY],
    });
  });

  it('takes the row out when there was no main spot', () => {
    const after = makeMainSpot(stored({ drivePoint: null, drivePointWalk: '' }), 1);

    expect(after.drivePoint).toEqual({ name: BAY.name, lat: BAY.lat, lon: BAY.lon });
    expect(after.parkingSpots).toHaveLength(1);
  });

  it('does nothing with a row that cannot be sent', () => {
    const values = stored({ parkingSpots: [emptySpotRow()] });
    expect(makeMainSpot(values, 0)).toBe(values);
    expect(makeMainSpot(values, 3)).toBe(values);
  });
});

describe('isParkingError', () => {
  it('knows the walk and a spot row, not the other fields', () => {
    expect(isParkingError('walk')).toBe(true);
    expect(isParkingError('spot:2')).toBe(true);
    expect(isParkingError('drivePoint')).toBe(false);
    expect(isParkingError(null)).toBe(false);
  });
});

describe('pastePending', () => {
  it('is true while either box holds text', () => {
    expect(pastePending({ name: 'Example', coords: '' })).toBe(true);
    expect(pastePending({ name: '', coords: '55, -1' })).toBe(true);
    expect(pastePending({ name: ' ', coords: '' })).toBe(false);
    expect(pastePending(undefined)).toBe(false);
  });
});

describe('spotErrorField', () => {
  const row = { name: 'Walk name' };

  it.each([
    ["Parking spot 'Walk name' needs a name", 'name'],
    ["Parking spot 'Walk name': each parking spot needs a different name, and not the main spot's", 'name'],
    ["Parking spot 'Walk name': 'when to use' must be at most 80 characters", 'when'],
    ["Parking spot 'Walk name': the walk must be between 0 and 180 minutes", 'walk'],
    ["Parking spot 'Walk name' must be within 25 km of the location", 'coords'],
    ["No road route reaches the parking spot 'Walk name'. Choose a point on a road.", 'coords'],
  ])('reads %s', (message, field) => {
    expect(spotErrorField(row, message)).toBe(field);
  });

  it('has none without a message, and reads a nameless row', () => {
    expect(spotErrorField(row, '')).toBeNull();
    expect(spotErrorField({ name: ' ' }, 'Give this parking spot a name.')).toBe('name');
  });
});

