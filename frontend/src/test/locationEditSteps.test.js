import { describe, it, expect } from 'vitest';
import {
  addCommonFields, aliasesText, coordinateError, editPayload, elevationPart, elevationText, enrichmentFields,
  heightOutOfRange, heightPayload, noTideTypes, planAdd, planManualAdd, regionIdText, storedFloorFields,
  storedTideFields, subRegionChange, tidePointOutOfRange, tidePointUnchanged, trimmedText, valleyFloorPart,
  valleyFloorUnchanged,
} from '../utils/locationEdit.js';

describe('regionIdText', () => {
  it('reads a region id as text', () => {
    expect(regionIdText({ region: { id: 4 } })).toBe('4');
  });
  it('reads no region as blank', () => {
    expect(regionIdText({})).toBe('');
    expect(regionIdText({ region: null })).toBe('');
  });
  it('reads a falsy region id (0) as blank', () => {
    expect(regionIdText({ region: { id: 0 } })).toBe('');
  });
});

describe('aliasesText', () => {
  it('joins the names stored for the location', () => {
    expect(aliasesText({ 7: ['Old Hall', 'The Ness'] }, 7)).toBe('Old Hall, The Ness');
  });
  it('is blank while the names are not loaded', () => {
    expect(aliasesText(null, 7)).toBe('');
    expect(aliasesText(undefined, 7)).toBe('');
  });
  it('is blank when the location has no entry', () => {
    expect(aliasesText({ 8: ['x'] }, 7)).toBe('');
  });
});

describe('elevationText', () => {
  it('reads a stored elevation as text, zero included', () => {
    expect(elevationText({ elevationMetres: 250 })).toBe('250');
    expect(elevationText({ elevationMetres: 0 })).toBe('0');
  });
  it('reads a missing elevation as blank', () => {
    expect(elevationText({ elevationMetres: null })).toBe('');
    expect(elevationText({})).toBe('');
  });
});

describe('storedFloorFields', () => {
  it('carries a complete stored floor as text, point and baseline', () => {
    expect(storedFloorFields({ valleyFloorMetres: 80, valleyFloorLat: 55.1, valleyFloorLng: -1.2 })).toStrictEqual({
      floorMetres: '80',
      floorLat: 55.1,
      floorLng: -1.2,
      floorBaseline: { metres: 80, lat: 55.1, lng: -1.2 },
    });
  });
  it('accepts a floor at sea level and on the equator', () => {
    expect(storedFloorFields({ valleyFloorMetres: 0, valleyFloorLat: 0, valleyFloorLng: 0 })).toStrictEqual({
      floorMetres: '0', floorLat: 0, floorLng: 0, floorBaseline: { metres: 0, lat: 0, lng: 0 },
    });
  });
  it.each([
    ['height', { valleyFloorLat: 55.1, valleyFloorLng: -1.2 }],
    ['latitude', { valleyFloorMetres: 80, valleyFloorLng: -1.2 }],
    ['longitude', { valleyFloorMetres: 80, valleyFloorLat: 55.1 }],
  ])('is blank when the stored floor lacks its %s', (_name, loc) => {
    expect(storedFloorFields(loc)).toStrictEqual({ floorMetres: '', floorLat: null, floorLng: null, floorBaseline: null });
  });
});

describe('storedTideFields', () => {
  it('carries a stored tide point as text and baseline', () => {
    expect(storedTideFields({ tideLat: 55.2, tideLng: -1.3 })).toStrictEqual({
      tideLat: '55.2', tideLng: '-1.3', tideBaseline: { lat: 55.2, lng: -1.3 },
    });
  });
  it('accepts a tide point at zero', () => {
    expect(storedTideFields({ tideLat: 0, tideLng: 0 })).toStrictEqual({
      tideLat: '0', tideLng: '0', tideBaseline: { lat: 0, lng: 0 },
    });
  });
  it.each([
    ['latitude', { tideLng: -1.3 }],
    ['longitude', { tideLat: 55.2 }],
  ])('is blank when the stored point lacks its %s', (_name, loc) => {
    expect(storedTideFields(loc)).toStrictEqual({ tideLat: '', tideLng: '', tideBaseline: null });
  });
});

describe('trimmedText', () => {
  it('trims padded text', () => {
    expect(trimmedText('  55.2 ')).toBe('55.2');
  });
  it('reads null, undefined and whitespace as blank', () => {
    expect(trimmedText(null)).toBe('');
    expect(trimmedText(undefined)).toBe('');
    expect(trimmedText('   ')).toBe('');
  });
  it('turns a number into its text', () => {
    expect(trimmedText(0)).toBe('0');
  });
});

describe('tidePointOutOfRange', () => {
  it.each([
    [90, 180], [-90, -180], [0, 0], [55.2, -1.3],
  ])('accepts %s, %s', (lat, lng) => {
    expect(tidePointOutOfRange(lat, lng)).toBe(false);
  });
  it.each([
    [90.01, 0], [-90.01, 0], [0, 180.01], [0, -180.01], [NaN, 0], [0, NaN], [Infinity, 0], [0, -Infinity],
  ])('refuses %s, %s', (lat, lng) => {
    expect(tidePointOutOfRange(lat, lng)).toBe(true);
  });
});

describe('tidePointUnchanged', () => {
  it('is true only for the same latitude and longitude', () => {
    expect(tidePointUnchanged({ lat: 1, lng: 2 }, 1, 2)).toBe(true);
    expect(tidePointUnchanged({ lat: 1, lng: 2 }, 1.5, 2)).toBe(false);
    expect(tidePointUnchanged({ lat: 1, lng: 2 }, 1, 2.5)).toBe(false);
  });
  it('is false with no baseline', () => {
    expect(tidePointUnchanged(null, 1, 2)).toBe(false);
    expect(tidePointUnchanged(undefined, 1, 2)).toBe(false);
  });
});

describe('heightOutOfRange', () => {
  it.each([-50, 0, 1500])('accepts %s', (m) => {
    expect(heightOutOfRange(m)).toBe(false);
  });
  it.each([-51, 1501, NaN])('refuses %s', (m) => {
    expect(heightOutOfRange(m)).toBe(true);
  });
});

describe('elevationPart', () => {
  it('lets a restated out-of-range stored elevation through, and refuses a changed one', () => {
    expect(elevationPart({ elevation: '2000', elevationBaseline: 2000 })).toStrictEqual({ fields: {} });
    expect(elevationPart({ elevation: '2001', elevationBaseline: 2000 }).field).toBe('elevation');
  });

  const clearError = { error: "Elevation can't be cleared; enter a value", field: 'elevation' };
  const rangeError = { error: 'Elevation must be a whole number between -50 and 1,500 m.', field: 'elevation' };

  it('refuses a blank elevation when the server holds one', () => {
    expect(elevationPart({ elevation: '', elevationBaseline: 12 })).toStrictEqual(clearError);
  });
  it('refuses a blank elevation when the baseline is not null (undefined counts)', () => {
    expect(elevationPart({ elevation: '' })).toStrictEqual(clearError);
  });
  it('sends nothing for a blank elevation when the server holds none', () => {
    expect(elevationPart({ elevation: '', elevationBaseline: null })).toStrictEqual({ fields: {} });
  });
  it('refuses text that is not a number', () => {
    expect(elevationPart({ elevation: 'abc', elevationBaseline: null })).toStrictEqual(rangeError);
  });
  it('refuses an elevation below the range and one above it', () => {
    expect(elevationPart({ elevation: '-51', elevationBaseline: null })).toStrictEqual(rangeError);
    expect(elevationPart({ elevation: '1501', elevationBaseline: null })).toStrictEqual(rangeError);
  });
  it('sends a changed elevation, rounded', () => {
    expect(elevationPart({ elevation: '12.6', elevationBaseline: 12 })).toStrictEqual({ fields: { elevationMetres: 13 } });
  });
  it('sends the range ends', () => {
    expect(elevationPart({ elevation: '-50', elevationBaseline: 0 })).toStrictEqual({ fields: { elevationMetres: -50 } });
    expect(elevationPart({ elevation: '1500', elevationBaseline: 0 })).toStrictEqual({ fields: { elevationMetres: 1500 } });
  });
  it('sends nothing for an unchanged elevation', () => {
    expect(elevationPart({ elevation: '12', elevationBaseline: 12 })).toStrictEqual({ fields: {} });
  });
});

describe('valleyFloorUnchanged', () => {
  const baseline = { metres: 80, lat: 55.1, lng: -1.2 };
  it('is true when height and point all match', () => {
    expect(valleyFloorUnchanged(baseline, 80, { floorLat: 55.1, floorLng: -1.2 })).toBe(true);
  });
  it('is false when the height differs', () => {
    expect(valleyFloorUnchanged(baseline, 81, { floorLat: 55.1, floorLng: -1.2 })).toBe(false);
  });
  it('is false when the latitude differs', () => {
    expect(valleyFloorUnchanged(baseline, 80, { floorLat: 55.2, floorLng: -1.2 })).toBe(false);
  });
  it('is false when the longitude differs', () => {
    expect(valleyFloorUnchanged(baseline, 80, { floorLat: 55.1, floorLng: -1.3 })).toBe(false);
  });
  it('is false with no baseline', () => {
    expect(valleyFloorUnchanged(null, 80, { floorLat: 55.1, floorLng: -1.2 })).toBe(false);
  });
});

describe('valleyFloorPart', () => {
  const baseline = { metres: 80, lat: 55.1, lng: -1.2 };
  const rangeError = {
    error: 'Valley floor height must be a whole number between -50 and 1,500 m, or clear the floor.',
    field: 'floor',
  };
  const floor = (over) => ({
    floorCleared: false, floorLat: 55.1, floorLng: -1.2, floorMetres: '80', floorBaseline: baseline, ...over,
  });

  it('clears a stored floor', () => {
    expect(valleyFloorPart(floor({ floorCleared: true }))).toStrictEqual({ fields: { clearValleyFloor: true } });
  });
  it('sends nothing when a floor is cleared that was never stored', () => {
    expect(valleyFloorPart(floor({ floorCleared: true, floorBaseline: null }))).toStrictEqual({ fields: {} });
  });
  it('sends nothing when no cell is picked', () => {
    expect(valleyFloorPart(floor({ floorLat: null }))).toStrictEqual({ fields: {} });
    expect(valleyFloorPart(floor({ floorLng: null }))).toStrictEqual({ fields: {} });
  });
  it('runs the height check when the floor point is undefined rather than null', () => {
    expect(valleyFloorPart(floor({ floorLat: undefined, floorMetres: '' }))).toStrictEqual(rangeError);
    expect(valleyFloorPart(floor({ floorLng: undefined, floorMetres: '' }))).toStrictEqual(rangeError);
  });
  it('refuses a blank, non-numeric or out-of-range height', () => {
    expect(valleyFloorPart(floor({ floorMetres: '' }))).toStrictEqual(rangeError);
    expect(valleyFloorPart(floor({ floorMetres: 'x' }))).toStrictEqual(rangeError);
    expect(valleyFloorPart(floor({ floorMetres: '-51' }))).toStrictEqual(rangeError);
    expect(valleyFloorPart(floor({ floorMetres: '1501' }))).toStrictEqual(rangeError);
  });
  it('sends nothing for an unchanged floor', () => {
    expect(valleyFloorPart(floor())).toStrictEqual({ fields: {} });
  });
  it('sends a changed height with its point', () => {
    expect(valleyFloorPart(floor({ floorMetres: '90' }))).toStrictEqual({
      fields: { valleyFloorMetres: 90, valleyFloorLat: 55.1, valleyFloorLng: -1.2 },
    });
  });
  it('sends a floor when none was stored', () => {
    expect(valleyFloorPart(floor({ floorBaseline: null }))).toStrictEqual({
      fields: { valleyFloorMetres: 80, valleyFloorLat: 55.1, valleyFloorLng: -1.2 },
    });
  });
});

describe('heightPayload', () => {
  it('merges the elevation and floor fields, elevation first', () => {
    const result = heightPayload({
      elevation: '30', elevationBaseline: 12, floorCleared: false, floorLat: 1, floorLng: 2, floorMetres: '5',
      floorBaseline: null,
    });
    expect(result).toStrictEqual({ fields: { elevationMetres: 30, valleyFloorMetres: 5, valleyFloorLat: 1, valleyFloorLng: 2 } });
    expect(Object.keys(result.fields)).toStrictEqual(['elevationMetres', 'valleyFloorMetres', 'valleyFloorLat', 'valleyFloorLng']);
  });
  it('returns the elevation error before looking at the floor', () => {
    const result = heightPayload({ elevation: '9999', elevationBaseline: 12, floorLat: 1, floorLng: 2, floorMetres: 'x' });
    expect(result).toStrictEqual({ error: 'Elevation must be a whole number between -50 and 1,500 m.', field: 'elevation' });
  });
  it('returns the floor error when the elevation is fine', () => {
    const result = heightPayload({
      elevation: '12', elevationBaseline: 12, floorLat: 1, floorLng: 2, floorMetres: 'x', floorBaseline: null,
    });
    expect(result).toStrictEqual({
      error: 'Valley floor height must be a whole number between -50 and 1,500 m, or clear the floor.',
      field: 'floor',
    });
  });
});

describe('coordinateError', () => {
  const lat = { error: 'Latitude must be between -90 and 90.', field: 'lat' };
  const lon = { error: 'Longitude must be between -180 and 180.', field: 'lon' };

  it('is null for a valid pair, edges included', () => {
    expect(coordinateError('55.5', '-1.5')).toBeNull();
    expect(coordinateError('90', '180')).toBeNull();
    expect(coordinateError('-90', '-180')).toBeNull();
  });
  it('flags latitude that is blank, text or out of range', () => {
    expect(coordinateError('', '0')).toStrictEqual(lat);
    expect(coordinateError('abc', '0')).toStrictEqual(lat);
    expect(coordinateError('90.1', '0')).toStrictEqual(lat);
    expect(coordinateError('-90.1', '0')).toStrictEqual(lat);
  });
  it('flags longitude that is blank, text or out of range', () => {
    expect(coordinateError('0', '')).toStrictEqual(lon);
    expect(coordinateError('0', 'abc')).toStrictEqual(lon);
    expect(coordinateError('0', '180.1')).toStrictEqual(lon);
    expect(coordinateError('0', '-180.1')).toStrictEqual(lon);
  });
  it('reports latitude first when both are wrong', () => {
    expect(coordinateError('100', '200')).toStrictEqual(lat);
  });
});

describe('noTideTypes', () => {
  it('is true for absent and empty sets', () => {
    expect(noTideTypes(undefined)).toBe(true);
    expect(noTideTypes(null)).toBe(true);
    expect(noTideTypes([])).toBe(true);
  });
  it('is false for a set with a tide', () => {
    expect(noTideTypes(['HIGH'])).toBe(false);
  });
});

describe('subRegionChange', () => {
  it('sends the picked sub-region as a number when it differs from the baseline', () => {
    expect(subRegionChange({ subRegionId: '4', subRegionBaseline: '2' })).toStrictEqual({ subRegionId: 4 });
  });
  it('sends nothing when it matches the baseline', () => {
    expect(subRegionChange({ subRegionId: '4', subRegionBaseline: '4' })).toStrictEqual({});
  });
  it('sends nothing when none is picked', () => {
    expect(subRegionChange({ subRegionId: '', subRegionBaseline: '4' })).toStrictEqual({});
  });
  it('sends nothing when the sub-region is undefined', () => {
    expect(subRegionChange({ subRegionBaseline: '4' })).toStrictEqual({});
  });
});

describe('editPayload', () => {
  const values = {
    name: '  Bamburgh ', lat: '55.6', lon: '-1.7', solarEventTypes: ['SUNRISE'], locationTypes: ['SEASCAPE'],
    tideTypes: ['HIGH', 'LOW'], regionId: '3', mistProne: true, subRegionId: '4', subRegionBaseline: '',
  };

  it('builds the body in key order with each part spread after the base keys', () => {
    const body = editPayload(values, true, [{ elevationMetres: 30 }, { tideLat: 1, tideLng: 2 }, { clearDrivePoint: true }]);
    expect(body).toStrictEqual({
      name: 'Bamburgh', lat: 55.6, lon: -1.7, solarEventTypes: ['SUNRISE'], locationTypes: ['SEASCAPE'],
      tideTypes: ['HIGH', 'LOW'], regionId: 3, mistProne: true, subRegionId: 4, elevationMetres: 30, tideLat: 1,
      tideLng: 2, clearDrivePoint: true,
    });
    expect(Object.keys(body)).toStrictEqual([
      'name', 'lat', 'lon', 'solarEventTypes', 'locationTypes', 'tideTypes', 'regionId', 'mistProne', 'subRegionId',
      'elevationMetres', 'tideLat', 'tideLng', 'clearDrivePoint',
    ]);
  });
  it('sends no tides for a non-coastal location, a null region and a false mist flag', () => {
    const body = editPayload(
      { ...values, regionId: '', mistProne: 'yes', subRegionId: '' }, false, [{}, {}, {}],
    );
    expect(body).toStrictEqual({
      name: 'Bamburgh', lat: 55.6, lon: -1.7, solarEventTypes: ['SUNRISE'], locationTypes: ['SEASCAPE'],
      tideTypes: [], regionId: null, mistProne: false,
    });
    expect(Object.keys(body)).toStrictEqual([
      'name', 'lat', 'lon', 'solarEventTypes', 'locationTypes', 'tideTypes', 'regionId', 'mistProne',
    ]);
  });
});

describe('addCommonFields', () => {
  const form = {
    solarEventTypes: ['SUNSET'], locationTypes: ['SEASCAPE'], tideTypes: ['MID'], regionId: '5',
    overlooksWater: true, coastalTidal: false, mistProne: true, subRegionId: '9',
    drivePoint: { name: 'Car park', lat: 1, lon: 2 },
  };

  it('collects the shared keys in order, with the drive point last', () => {
    const fields = addCommonFields(form, true);
    expect(fields).toStrictEqual({
      solarEventTypes: ['SUNSET'], locationTypes: ['SEASCAPE'], tideTypes: ['MID'], regionId: 5, overlooksWater: true,
      coastalTidal: false, mistProne: true, subRegionId: 9, drivePointName: 'Car park', drivePointLat: 1,
      drivePointLon: 2,
    });
    expect(Object.keys(fields)).toStrictEqual([
      'solarEventTypes', 'locationTypes', 'tideTypes', 'regionId', 'overlooksWater', 'coastalTidal', 'mistProne',
      'subRegionId', 'drivePointName', 'drivePointLat', 'drivePointLon',
    ]);
  });
  it('drops tides when not coastal, and sends a null region, no sub-region and no drive point when none are set', () => {
    const fields = addCommonFields({ ...form, regionId: '', subRegionId: '', drivePoint: null, mistProne: 1 }, false);
    expect(fields.tideTypes).toStrictEqual([]);
    expect(fields.regionId).toBeNull();
    expect(fields.mistProne).toBe(false);
    expect(Object.keys(fields)).toStrictEqual([
      'solarEventTypes', 'locationTypes', 'tideTypes', 'regionId', 'overlooksWater', 'coastalTidal', 'mistProne',
    ]);
  });
});

describe('enrichmentFields', () => {
  it('carries what the lookup found, zero included', () => {
    expect(enrichmentFields({
      bortleClass: 3, skyBrightnessSqm: 21.4, elevationMetres: 0, gridLat: 55, gridLng: -1,
    })).toStrictEqual({ bortleClass: 3, skyBrightnessSqm: 21.4, elevationMetres: 0, gridLat: 55, gridLng: -1 });
  });
  it('reads a missing lookup, and missing fields, as null', () => {
    const allNull = { bortleClass: null, skyBrightnessSqm: null, elevationMetres: null, gridLat: null, gridLng: null };
    expect(enrichmentFields(null)).toStrictEqual(allNull);
    expect(enrichmentFields(undefined)).toStrictEqual(allNull);
    expect(enrichmentFields({})).toStrictEqual(allNull);
  });
  it('reads each field on its own', () => {
    expect(enrichmentFields({ bortleClass: 4 })).toStrictEqual({
      bortleClass: 4, skyBrightnessSqm: null, elevationMetres: null, gridLat: null, gridLng: null,
    });
    expect(enrichmentFields({ gridLng: -2 })).toStrictEqual({
      bortleClass: null, skyBrightnessSqm: null, elevationMetres: null, gridLat: null, gridLng: -2,
    });
  });
});

describe('planManualAdd', () => {
  const common = { solarEventTypes: ['SUNRISE'] };
  const form = { manualName: ' Hidden Cove ', manualLat: '56.25', manualLon: '-3.5' };

  it('builds a body with a trimmed name, parsed coordinates and no enrichment', () => {
    const result = planManualAdd(form, common);
    expect(result).toStrictEqual({
      payload: {
        name: 'Hidden Cove', lat: 56.25, lon: -3.5, solarEventTypes: ['SUNRISE'],
        bortleClass: null, skyBrightnessSqm: null, elevationMetres: null, gridLat: null, gridLng: null,
      },
    });
    expect(Object.keys(result.payload)).toStrictEqual([
      'name', 'lat', 'lon', 'solarEventTypes', 'bortleClass', 'skyBrightnessSqm', 'elevationMetres', 'gridLat', 'gridLng',
    ]);
  });
  it('asks for a name before it looks at the coordinates', () => {
    expect(planManualAdd({ ...form, manualName: '   ', manualLat: 'x' }, common)).toStrictEqual({
      error: 'Name is required.', field: 'name',
    });
  });
  it('reports a bad latitude, then a bad longitude', () => {
    expect(planManualAdd({ ...form, manualLat: '91', manualLon: '999' }, common)).toStrictEqual({
      error: 'Latitude must be between -90 and 90.', field: 'lat',
    });
    expect(planManualAdd({ ...form, manualLon: '181' }, common)).toStrictEqual({
      error: 'Longitude must be between -180 and 180.', field: 'lon',
    });
  });
});

describe('planAdd branches', () => {
  const base = {
    placeName: ' Craster ', geocodeResult: { lat: 55.47, lon: -1.59 }, manualEntry: false, manualName: '',
    manualLat: '', manualLon: '', solarEventTypes: ['SUNRISE'], locationTypes: ['LANDSCAPE'], tideTypes: [],
    regionId: '', subRegionId: '', enrichmentData: { bortleClass: 3 }, overlooksWater: false, coastalTidal: false,
    mistProne: false, drivePoint: null,
  };

  it('checks the tide selection before the name or coordinates', () => {
    expect(planAdd({ ...base, locationTypes: ['SEASCAPE'], manualEntry: true, manualName: '' })).toStrictEqual({
      error: 'Coastal locations require at least one tide preference (High, Mid, or Low).', field: 'tides',
    });
  });
  it('waits for a lookup when there is no geocode result', () => {
    expect(planAdd({ ...base, geocodeResult: null })).toStrictEqual({ pending: true });
  });
  it('builds a looked-up body with the enrichment after the shared fields', () => {
    const result = planAdd(base);
    expect(result).toStrictEqual({
      payload: {
        name: 'Craster', lat: 55.47, lon: -1.59, solarEventTypes: ['SUNRISE'], locationTypes: ['LANDSCAPE'],
        tideTypes: [], regionId: null, overlooksWater: false, coastalTidal: false, mistProne: false,
        bortleClass: 3, skyBrightnessSqm: null, elevationMetres: null, gridLat: null, gridLng: null,
      },
    });
    expect(Object.keys(result.payload)).toStrictEqual([
      'name', 'lat', 'lon', 'solarEventTypes', 'locationTypes', 'tideTypes', 'regionId', 'overlooksWater',
      'coastalTidal', 'mistProne', 'bortleClass', 'skyBrightnessSqm', 'elevationMetres', 'gridLat', 'gridLng',
    ]);
  });
  it('sends the manual branch through its own checks', () => {
    expect(planAdd({ ...base, manualEntry: true, manualName: 'Cove', manualLat: '56', manualLon: '-3' })).toStrictEqual({
      payload: {
        name: 'Cove', lat: 56, lon: -3, solarEventTypes: ['SUNRISE'], locationTypes: ['LANDSCAPE'], tideTypes: [],
        regionId: null, overlooksWater: false, coastalTidal: false, mistProne: false,
        bortleClass: null, skyBrightnessSqm: null, elevationMetres: null, gridLat: null, gridLng: null,
      },
    });
  });
});
