/**
 * Pure logic of the admin location editor (Manage → Places → Locations): the option lists, the edit form's starting
 * values, the field-change rules, the validation and the save payloads. Lifted out of {@code LocationManagementView}
 * (data-tabs-redesign-plan.md §2, P6) so the view and its hooks share one copy; behaviour is unchanged.
 */
import { LOCATION_TYPE_META, DISPLAY_TYPES } from './locationTypes.js';
import { formatAliases } from './aliasText.js';
import { noAnswer } from './noAnswer.js';
import { UNANSWERED_SAVE } from './placeSentences.js';
import {
  NO_PASTE, parkingPayload, parseWalk, PASTE_PENDING_ERROR, pastePending, spotRowsError, spotsFromRows, storedParkingFields, WALK_ERROR,
} from './parkingSpots.js';
import {
  newSeasonPayload, savedSeasonBaselines, seasonPayload, storedSeasonFields,
} from './seasonFields.js';

/** Assignable types, derived so a new backend constant needs no edit here. */
export const LOCATION_TYPES = DISPLAY_TYPES.map((value) => ({ value, ...LOCATION_TYPE_META[value] }));

/** The tide states a seascape can be shot at. */
export const TIDE_TYPES = [
  { value: 'HIGH', label: 'H', fullLabel: 'High' },
  { value: 'MID', label: 'M', fullLabel: 'Mid' },
  { value: 'LOW', label: 'L', fullLabel: 'Low' },
];

/** All three tide states, the preselection when a location becomes a seascape. */
export const ALL_TIDE_TYPES = ['HIGH', 'MID', 'LOW'];

/** The default solar events of a new location. */
export const DEFAULT_SOLAR_EVENTS = ['SUNRISE', 'SUNSET'];

export const MIN_HEIGHT_M = -50;
export const MAX_HEIGHT_M = 1500;
/** Inversion scoring reads a site's own height from here up (InversionScoreCalculator.MIN_ELEVATION_METRES). */
export const INVERSION_MIN_ELEVATION_M = 200;

/**
 * Normalises a location's type set for editing, falling back to LANDSCAPE.
 *
 * <p>Deliberately keeps every value. The predecessor of this helper returned {@code set[0]},
 * which silently discarded the rest — and because the set arrives from a Java HashSet, which
 * element survived was not even stable between requests.
 *
 * @param {Array<string>} types - The stored type values.
 * @returns {Array<string>} A copy of the types, or ['LANDSCAPE'] when absent.
 */
export function typesOrDefault(types) {
  if (!Array.isArray(types) || types.length === 0) return ['LANDSCAPE'];
  return [...types];
}

/** Parses a whole-metre input: '' is null, a non-number is NaN, anything else is rounded. */
export function parseMetres(value) {
  if (value === '' || value == null) return null;
  const n = Number(value);
  return Number.isFinite(n) ? Math.round(n) : Number.NaN;
}

/** The tide point a form holds as the new server baseline after a save, or null when it holds none. */
export function tidePointBaseline(values) {
  const latText = String(values.tideLat ?? '').trim();
  const lngText = String(values.tideLng ?? '').trim();
  const lat = Number(latText);
  const lng = Number(lngText);
  const blank = latText === '' || lngText === '';
  return blank || !Number.isFinite(lat) || !Number.isFinite(lng) ? null : { lat, lng };
}

/** The drive point a stored location holds (reach-scoped-card-plan R1c), or null when it has none. */
export function storedDrivePoint(loc) {
  return loc.drivePointName != null && loc.drivePointLat != null && loc.drivePointLon != null
    ? { name: loc.drivePointName, lat: loc.drivePointLat, lon: loc.drivePointLon }
    : null;
}

/** The three drive-point request fields for a chosen point, or none. */
function drivePointFields(point) {
  return point ? { drivePointName: point.name, drivePointLat: point.lat, drivePointLon: point.lon } : {};
}

/**
 * Drive-point fields of the save payload: present only when they differ from what the server holds. Clearing a stored
 * point sends {@code clearDrivePoint}; the server refuses (422) a clear whose pin has no road route.
 *
 * @param {object} values the form values
 * @returns {{fields: object}}
 */
export function drivePointPayload(values) {
  const current = values.drivePoint ?? null;
  const baseline = values.drivePointBaseline ?? null;
  if (!current) return { fields: baseline ? { clearDrivePoint: true } : {} };
  if (baseline && baseline.name === current.name && baseline.lat === current.lat && baseline.lon === current.lon) {
    return { fields: {} };
  }
  return { fields: drivePointFields(current) };
}

/** True when the edited lat/lon text is a valid coordinate pair. */
export function coordsValid(lat, lon) {
  const a = Number.parseFloat(lat);
  const b = Number.parseFloat(lon);
  return !Number.isNaN(a) && a >= -90 && a <= 90 && !Number.isNaN(b) && b >= -180 && b <= 180;
}

/** True when an elevation edit moves an overlooks-water site across the 200 m inversion threshold. */
export function crossesInversionThreshold(values) {
  if (!values.overlooksWater) return false;
  const next = parseMetres(values.elevation);
  if (next === null || Number.isNaN(next)) return false;
  const was = (values.elevationBaseline ?? -Infinity) >= INVERSION_MIN_ELEVATION_M;
  return was !== (next >= INVERSION_MIN_ELEVATION_M);
}

/** True when the edited lat/lon differ from the stored coordinates. */
export function coordinatesChanged(values) {
  const lat = Number.parseFloat(values.lat);
  const lon = Number.parseFloat(values.lon);
  if (Number.isNaN(lat) || Number.isNaN(lon)) return false;
  return lat !== values.latBaseline || lon !== values.lonBaseline;
}

/** The sub-region id (as a string) a location belongs to among the given SUB_REGION areas, or ''. */
export function currentSubRegionId(subRegions, locationId) {
  const current = subRegions.find((a) => a.locationIds.includes(locationId));
  return current ? String(current.id) : '';
}

/**
 * A stored location's region id as the form holds it (text), or '' when it has none.
 *
 * @internal Exported for tests; callers use buildEditValues.
 */
export function regionIdText(loc) {
  return loc.region?.id ? String(loc.region.id) : '';
}

/**
 * A stored location's other names as the form's alias text; '' while they are not loaded or it has none.
 *
 * @internal Exported for tests; callers use buildEditValues.
 */
export function aliasesText(aliasesByLocation, locationId) {
  return formatAliases(aliasesByLocation?.[locationId]);
}

/**
 * A stored location's elevation as the form's text, or '' when it has none.
 *
 * @internal Exported for tests; callers use buildEditValues.
 */
export function elevationText(loc) {
  return loc.elevationMetres != null ? String(loc.elevationMetres) : '';
}

/**
 * The valley-floor form fields (text, point and server baseline) for a stored location; blank when it has no floor.
 *
 * @internal Exported for tests; callers use buildEditValues.
 */
export function storedFloorFields(loc) {
  const hasStoredFloor = loc.valleyFloorMetres != null && loc.valleyFloorLat != null && loc.valleyFloorLng != null;
  return {
    floorMetres: hasStoredFloor ? String(loc.valleyFloorMetres) : '',
    floorLat: hasStoredFloor ? loc.valleyFloorLat : null,
    floorLng: hasStoredFloor ? loc.valleyFloorLng : null,
    floorBaseline: hasStoredFloor
      ? { metres: loc.valleyFloorMetres, lat: loc.valleyFloorLat, lng: loc.valleyFloorLng }
      : null,
  };
}

/**
 * The tide-point form fields (text and server baseline) for a stored location; blank when it has none.
 *
 * @internal Exported for tests; callers use buildEditValues.
 */
export function storedTideFields(loc) {
  const hasStoredTidePoint = loc.tideLat != null && loc.tideLng != null;
  return {
    tideLat: hasStoredTidePoint ? String(loc.tideLat) : '',
    tideLng: hasStoredTidePoint ? String(loc.tideLng) : '',
    tideBaseline: hasStoredTidePoint ? { lat: loc.tideLat, lng: loc.tideLng } : null,
  };
}

/**
 * The edit form's starting values for a location. The baselines are what the server holds; a save sends a height,
 * tide-point or sub-region field only when it differs from them.
 *
 * @param {object} loc the location as the API returns it
 * @param {object} context what was loaded alongside it
 * @param {Array<object>} context.subRegions the SUB_REGION areas read so far
 * @param {boolean} context.areasLoaded whether the areas have landed
 * @param {Object<number, string[]>|null} context.aliasesByLocation other names per location id, null until loaded
 * @returns {object} the form values
 */
export function buildEditValues(loc, { subRegions, areasLoaded, aliasesByLocation }) {
  const drivePoint = storedDrivePoint(loc);
  return {
    name: loc.name,
    lat: String(loc.lat),
    lon: String(loc.lon),
    solarEventTypes: Array.isArray(loc.solarEventType) ? [...loc.solarEventType] : [...DEFAULT_SOLAR_EVENTS],
    locationTypes: typesOrDefault(loc.locationType),
    tideTypes: Array.isArray(loc.tideType) ? [...loc.tideType] : [],
    regionId: regionIdText(loc),
    regionBaseline: regionIdText(loc),
    subRegionId: currentSubRegionId(subRegions, loc.id),
    subRegionBaseline: currentSubRegionId(subRegions, loc.id),
    subRegionsLoaded: areasLoaded,
    mistProne: loc.mistProne === true,
    locId: loc.id,
    aliases: aliasesText(aliasesByLocation, loc.id),
    aliasesBaseline: aliasesText(aliasesByLocation, loc.id),
    aliasesLoaded: aliasesByLocation != null,
    elevation: elevationText(loc),
    elevationBaseline: loc.elevationMetres ?? null,
    overlooksWater: loc.overlooksWater === true,
    latBaseline: loc.lat,
    lonBaseline: loc.lon,
    ...storedFloorFields(loc),
    floorCleared: false,
    // Tide point: where WorldTides is asked about instead of the pin. Held as text; baseline is what the
    // server holds, so a save sends the tide keys only when they differ.
    ...storedTideFields(loc),
    // Drive point: the named place drive times are measured to instead of the pin. A save sends it only when it
    // differs from the baseline; `drivePointRequired` turns on when the server refuses a save for want of a road route.
    drivePoint,
    drivePointBaseline: drivePoint ? { ...drivePoint } : null,
    drivePointRequired: false,
    paste: NO_PASTE,
    ...storedParkingFields(loc),
    ...storedSeasonFields(loc),
    floorCandidates: null,
    floorCell: null,
    floorStatus: '',
    floorBusy: false,
  };
}

/**
 * The form after one field changed, with the field-change rules applied.
 *
 * @param {object} prev the form values before
 * @param {string} field the field that changed
 * @param {*} value its new value
 * @param {Array<object>} subRegions the SUB_REGION areas read so far
 * @returns {object} the form values after
 */
export function applyEditChange(prev, field, value, subRegions) {
  const next = { ...prev, [field]: value };
  if (field === 'regionId') {
    // A sub-region belongs to one region: keep the pick only while it is still in the chosen region, and
    // put the location's own back when the region goes back to what it was.
    const stillInRegion = subRegions.some(
      (a) => String(a.id) === prev.subRegionId && String(a.regionId) === value,
    );
    if (value === prev.regionBaseline) next.subRegionId = prev.subRegionBaseline;
    else if (!stillInRegion) next.subRegionId = '';
  }
  if (field === 'lat' || field === 'lon') {
    // Candidates were fetched for the old coordinates: they must not be pickable for the new ones.
    next.floorCandidates = null;
    next.floorStatus = '';
  }
  if (field === 'locationTypes') {
    const wasCoastal = (prev.locationTypes || []).includes('SEASCAPE');
    const isCoastal = value.includes('SEASCAPE');
    // Only re-seed on an actual coastal transition. Rewriting on every change would wipe a
    // curated tide preference the moment an unrelated chip (say WOODLAND) was added to a
    // coastal site.
    if (isCoastal && !wasCoastal) next.tideTypes = [...ALL_TIDE_TYPES];
    else if (!isCoastal) next.tideTypes = [];
  }
  return next;
}

/**
 * Tide-point fields of the save payload: present only when they differ from what the server holds.
 * Both blank clears a stored point; one blank is an error.
 *
 * @param {object} values the form values
 * @returns {{error: string}|{fields: object}}
 */
export function tidePointPayload(values) {
  // The pair is hidden unless the location is coastal: a hidden half-blanked point must not block a save.
  if (!values.locationTypes.includes('SEASCAPE')) return { fields: {} };
  const latText = trimmedText(values.tideLat);
  const lngText = trimmedText(values.tideLng);
  const baseline = values.tideBaseline;
  if (latText === '' && lngText === '') {
    return { fields: baseline ? { clearTidePoint: true } : {} };
  }
  if (latText === '' || lngText === '') {
    return { error: 'A tide point needs both latitude and longitude, or clear it.' };
  }
  const lat = Number(latText);
  const lng = Number(lngText);
  if (tidePointOutOfRange(lat, lng)) {
    return { error: 'Tide point latitude must be between -90 and 90 and longitude between -180 and 180.' };
  }
  if (tidePointUnchanged(baseline, lat, lng)) return { fields: {} };
  return { fields: { tideLat: lat, tideLng: lng } };
}

/**
 * A form value as trimmed text: null and undefined read as ''.
 *
 * @internal Exported for tests; callers use tidePointPayload.
 */
export function trimmedText(value) {
  return String(value ?? '').trim();
}

/**
 * True when a tide point's latitude or longitude is not a finite number inside its range.
 *
 * @internal Exported for tests; callers use tidePointPayload.
 */
export function tidePointOutOfRange(lat, lng) {
  return !Number.isFinite(lat) || lat < -90 || lat > 90 || !Number.isFinite(lng) || lng < -180 || lng > 180;
}

/**
 * True when the tide point is the one the server already holds.
 *
 * @internal Exported for tests; callers use tidePointPayload.
 */
export function tidePointUnchanged(baseline, lat, lng) {
  return Boolean(baseline) && lat === baseline.lat && lng === baseline.lng;
}

/**
 * Height fields of the save payload, each present only when it differs from what the server holds.
 *
 * @param {object} values the form values
 * @returns {{error: string, field: string}|{fields: object}} an error for a value that cannot be sent (with the form
 *   field it belongs to: 'elevation' or 'floor'), otherwise the fields
 */
export function heightPayload(values) {
  const elevation = elevationPart(values);
  if (elevation.error) return elevation;
  const floor = valleyFloorPart(values);
  if (floor.error) return floor;
  return { fields: { ...elevation.fields, ...floor.fields } };
}

/**
 * True when a whole-metre height is NaN or outside the range the server accepts.
 *
 * @internal Exported for tests; callers use heightPayload.
 */
export function heightOutOfRange(metres) {
  return Number.isNaN(metres) || metres < MIN_HEIGHT_M || metres > MAX_HEIGHT_M;
}

/**
 * The elevation half of {@link heightPayload}: an error with its field, or the field when it changed.
 *
 * @internal Exported for tests; callers use heightPayload.
 */
export function elevationPart(values) {
  const elevation = parseMetres(values.elevation);
  if (elevation === null) {
    return values.elevationBaseline !== null
      ? { error: "Elevation can't be cleared; enter a value", field: 'elevation' }
      : { fields: {} };
  }
  // A stored value that is restated is not re-checked (the server does the same), or it would block every edit.
  if (elevation === values.elevationBaseline) return { fields: {} };
  if (heightOutOfRange(elevation)) {
    return { error: 'Elevation must be a whole number between -50 and 1,500 m.', field: 'elevation' };
  }
  return { fields: { elevationMetres: elevation } };
}

/**
 * The valley-floor half of {@link heightPayload}: a clear, an error with its field, or the changed floor fields.
 *
 * @internal Exported for tests; callers use heightPayload.
 */
export function valleyFloorPart(values) {
  const baseline = values.floorBaseline;
  if (values.floorCleared) return { fields: baseline ? { clearValleyFloor: true } : {} };
  if (values.floorLat === null || values.floorLng === null) return { fields: {} };
  const metres = parseMetres(values.floorMetres);
  if (metres === null || heightOutOfRange(metres)) {
    return { error: 'Valley floor height must be a whole number between -50 and 1,500 m, or clear the floor.', field: 'floor' };
  }
  if (!valleyFloorUnchanged(baseline, metres, values)) {
    return {
      fields: { valleyFloorMetres: metres, valleyFloorLat: values.floorLat, valleyFloorLng: values.floorLng },
    };
  }
  return { fields: {} };
}

/**
 * True when the form's floor (height and point) is the one the server already holds.
 *
 * @internal Exported for tests; callers use heightPayload.
 */
export function valleyFloorUnchanged(baseline, metres, values) {
  return Boolean(baseline) && metres === baseline.metres
    && values.floorLat === baseline.lat && values.floorLng === baseline.lng;
}

/** The coordinate error messages, in the order the editor checks them. Keyed so a field can show its own. */
export const EDIT_ERROR_FIELDS = {
  name: 'Name cannot be blank.',
  lat: 'Latitude must be between -90 and 90.',
  lon: 'Longitude must be between -180 and 180.',
  tides: 'Coastal locations require at least one tide preference (High, Mid, or Low).',
  types: 'A location must have at least one type.',
};

/**
 * Validates the edit form, in the order the editor has always checked it, and builds the save payload.
 *
 * @param {object} values the form values
 * @returns {{error: string, field: string|null}|{payload: object}} the first problem (with the field it belongs
 *   to, or null for one that is not a single field), otherwise the {@code PUT /api/locations/{id}} body
 */
export function planEditSave(values) {
  if (!values.name.trim()) return { error: EDIT_ERROR_FIELDS.name, field: 'name' };
  const coordError = coordinateError(values.lat, values.lon);
  if (coordError) return coordError;
  const coastal = values.locationTypes.includes('SEASCAPE');
  if (coastal && noTideTypes(values.tideTypes)) return { error: EDIT_ERROR_FIELDS.tides, field: 'tides' };
  if (values.locationTypes.length === 0) return { error: EDIT_ERROR_FIELDS.types, field: 'types' };
  const heights = heightPayload(values);
  if (heights.error) return { error: heights.error, field: heights.field };
  const tidePoint = tidePointPayload(values);
  if (tidePoint.error) return { error: tidePoint.error, field: 'tidePoint' };
  if (pastePending(values.paste)) return { error: PASTE_PENDING_ERROR, field: 'paste' };
  const drivePoint = drivePointPayload(values);
  const parking = parkingPayload(values);
  if (parking.error) return parking;
  return {
    payload: editPayload(values, coastal, [
      heights.fields, tidePoint.fields, drivePoint.fields, parking.fields, seasonPayload(values),
    ]),
  };
}

/**
 * The first coordinate error of a lat/lon text pair (latitude checked first), or null when both are valid.
 *
 * @internal Exported for tests; callers use planEditSave / planAdd.
 */
export function coordinateError(latText, lonText) {
  const lat = Number.parseFloat(latText);
  const lon = Number.parseFloat(lonText);
  if (Number.isNaN(lat) || lat < -90 || lat > 90) return { error: EDIT_ERROR_FIELDS.lat, field: 'lat' };
  if (Number.isNaN(lon) || lon < -180 || lon > 180) return { error: EDIT_ERROR_FIELDS.lon, field: 'lon' };
  return null;
}

/**
 * True when a selected tide set is absent or empty.
 *
 * @internal Exported for tests; callers use planEditSave / planAdd.
 */
export function noTideTypes(tideTypes) {
  return !tideTypes || tideTypes.length === 0;
}

/**
 * The sub-region key of an edit payload: present only when a different sub-region was picked.
 *
 * @internal Exported for tests; callers use planEditSave.
 */
export function subRegionChange(values) {
  return values.subRegionId && values.subRegionId !== values.subRegionBaseline
    ? { subRegionId: Number(values.subRegionId) }
    : {};
}

/**
 * The {@code PUT /api/locations/{id}} body of a validated edit form.
 *
 * @param {object} values the form values
 * @param {boolean} coastal whether the location is a seascape
 * @param {Array<object>} changedFields the height, tide-point, drive-point, parking and season fields, in that order
 * @returns {object} the body
 *
 * @internal Exported for tests; callers use planEditSave.
 */
export function editPayload(values, coastal, [
  heightFields, tideFields, driveFields, parkingFields = {}, seasonFields = {},
]) {
  return {
    name: values.name.trim(),
    lat: Number.parseFloat(values.lat),
    lon: Number.parseFloat(values.lon),
    solarEventTypes: values.solarEventTypes,
    locationTypes: values.locationTypes,
    tideTypes: coastal ? values.tideTypes : [],
    regionId: values.regionId ? Number(values.regionId) : null,
    mistProne: values.mistProne === true,
    ...subRegionChange(values),
    ...heightFields,
    ...tideFields,
    ...driveFields,
    ...parkingFields,
    ...seasonFields,
  };
}

/**
 * The form after a save whose other-names write failed: the location itself is saved, so what that save SENT for
 * region, sub-region, heights, tide point and coordinates is now the stored truth (a second save must resend none
 * of it). The baselines come from the values as sent, never from the form of the moment.
 *
 * @param {object} prev the form values now
 * @param {object} [sent] the values the save sent; the same as {@code prev} when the form has not moved
 * @returns {object} {@code prev} with every baseline moved to what was sent
 */
export function withSavedBaselines(prev, sent = prev) {
  const floorSet = !sent.floorCleared && sent.floorLat !== null && sent.floorLng !== null;
  return {
    ...prev,
    regionBaseline: sent.regionId,
    // A sub-region that had not loaded was not part of the save: what has landed since is its own baseline.
    subRegionBaseline: sent.subRegionsLoaded === false ? prev.subRegionBaseline : sent.subRegionId,
    elevationBaseline: parseMetres(sent.elevation),
    floorBaseline: floorSet
      ? { metres: parseMetres(sent.floorMetres), lat: sent.floorLat, lng: sent.floorLng }
      : null,
    floorCleared: false,
    tideBaseline: tidePointBaseline(sent),
    drivePointBaseline: sent.drivePoint ? { ...sent.drivePoint } : null,
    drivePointRequired: false,
    drivePointWalkBaseline: sent.drivePoint ? parseWalk(sent.drivePointWalk) : null,
    parkingSpotsBaseline: spotsFromRows(sent.parkingSpots ?? []),
    latBaseline: Number.parseFloat(sent.lat),
    lonBaseline: Number.parseFloat(sent.lon),
    ...savedSeasonBaselines(sent),
  };
}

/** Shown when an edit save timed out: no answer is not a refusal, and the server may still save it. */
export const EDIT_TIMED_OUT_MESSAGE = 'Saving took too long, so your changes may have been saved. '
  + 'Reload the page, then check the location before saving again.';

/**
 * The sentence and the kind of a refused add or edit save. A 422 {@code NO_ROAD_ROUTE} means no road reaches the
 * place (a new one, a moved pin, a cleared drive point, or the drive point itself), so the sentence belongs to the
 * drive-point field, which becomes required (reach-scoped-card-plan R1c). A timed-out save ({@code ECONNABORTED}) is
 * not said to have failed; the add has its own sentence and never reaches here with one.
 *
 * @param {object} err what the save threw
 * @returns {{message: string, noRoute: boolean, spotIndex: (number|undefined), atDrivePoint: (boolean|undefined)}}
 *   {@code spotIndex} when the refusal belongs to one other parking spot, in the order they were sent;
 *   {@code atDrivePoint} when a 400 is about the drive point, which does not make it required
 */
export function locationSaveFailure(err) {
  if (err?.code === 'ECONNABORTED') return { message: EDIT_TIMED_OUT_MESSAGE, noRoute: false };
  if (noAnswer(err)) return { message: UNANSWERED_SAVE, noRoute: false };
  const data = err?.response?.data;
  const spotIndex = spotIndexOf(data);
  return {
    message: data?.error ?? err.message ?? 'Failed to save location.',
    noRoute: isNoRoute(err?.response?.status, data, spotIndex),
    ...fieldMarkers(err?.response?.status, data, spotIndex),
  };
}

/** True for a 422 saying no road reaches the drive point or pin (not one about a spot). */
function isNoRoute(status, data, spotIndex) {
  return spotIndex === undefined && status === 422 && data?.code === 'NO_ROAD_ROUTE';
}

/** Which field a refusal is marked as belonging to: a spot's row, or (on a 400) the drive point. */
function fieldMarkers(status, data, spotIndex) {
  if (spotIndex !== undefined) return { spotIndex };
  return status === 400 && data?.field === 'drivePoint' ? { atDrivePoint: true } : {};
}

/** The row of the parking spot a refusal is about, or undefined when it is about something else. */
function spotIndexOf(data) {
  return data?.field === 'parkingSpot' && Number.isInteger(data.spotIndex) ? data.spotIndex : undefined;
}

/** The form field a refused save belongs to: a parking spot's row, the drive point, or none. */
export function saveErrorField({ noRoute, spotIndex, atDrivePoint }) {
  if (spotIndex !== undefined) return `spot:${spotIndex}`;
  return noRoute || atDrivePoint ? 'drivePoint' : null;
}

/** The shape of the add form's starting state. */
export function emptyAddForm() {
  return {
    placeName: '',
    geocodeResult: null,
    geocodeError: '',
    manualEntry: false,
    manualName: '',
    manualLat: '',
    manualLon: '',
    solarEventTypes: [...DEFAULT_SOLAR_EVENTS],
    locationTypes: ['LANDSCAPE'],
    tideTypes: [],
    regionId: '',
    subRegionId: '',
    enrichmentData: null,
    overlooksWater: false,
    coastalTidal: false,
    mistProne: false,
    // The optional drive point, and whether a refused create has made it required (reach-scoped-card-plan R1c).
    drivePoint: null,
    drivePointRequired: false,
    paste: NO_PASTE,
    // The walk from the drive point and the other places to park (parking-spots-plan).
    drivePointWalk: '',
    parkingSpots: [],
    // Season ticks and "Known for" (place-highlights-plan).
    seasons: [],
    knownFor: '',
  };
}

/** What enrichment reads as when the lookup failed: every field absent. */
export const EMPTY_ENRICHMENT = {
  bortleClass: null, skyBrightnessSqm: null, elevationMetres: null, gridLat: null, gridLng: null,
};

/**
 * Validates the add form and builds the request body of {@code POST /api/locations}.
 *
 * <p>A looked-up place carries what enrichment found (Bortle, sky brightness, elevation, grid cell); manual
 * coordinates carry none of it (the fields are sent null). The three checkboxes (overlooks water, coastal tidal,
 * mist-prone) apply either way.
 *
 * @param {object} form the add form (see {@link emptyAddForm})
 * @returns {{error: string, field: string}|{pending: true}|{payload: object}} an error (with the field it belongs to), nothing to add yet (no lookup result), or
 *   the body to send
 */
export function planAdd(form) {
  const coastal = form.locationTypes.includes('SEASCAPE');
  if (coastal && noTideTypes(form.tideTypes)) return { error: EDIT_ERROR_FIELDS.tides, field: 'tides' };
  const rows = form.parkingSpots ?? [];
  if (pastePending(form.paste)) return { error: PASTE_PENDING_ERROR, field: 'paste' };
  if (form.drivePoint && Number.isNaN(parseWalk(form.drivePointWalk))) return { error: WALK_ERROR, field: 'walk' };
  const rowError = spotRowsError(rows);
  if (rowError) return rowError;
  const common = addCommonFields(form, coastal);
  if (form.manualEntry) return planManualAdd(form, common);
  if (!form.geocodeResult) return { pending: true };
  return {
    payload: {
      name: form.placeName.trim(),
      lat: form.geocodeResult.lat,
      lon: form.geocodeResult.lon,
      ...common,
      ...enrichmentFields(form.enrichmentData),
    },
  };
}

/**
 * The add-body fields shared by a looked-up place and manual coordinates.
 *
 * @internal Exported for tests; callers use planAdd.
 */
export function addCommonFields(form, coastal) {
  return {
    solarEventTypes: form.solarEventTypes,
    locationTypes: form.locationTypes,
    tideTypes: coastal ? form.tideTypes : [],
    regionId: form.regionId ? Number(form.regionId) : null,
    overlooksWater: form.overlooksWater,
    coastalTidal: form.coastalTidal,
    mistProne: form.mistProne === true,
    ...(form.subRegionId ? { subRegionId: Number(form.subRegionId) } : {}),
    ...drivePointFields(form.drivePoint),
    ...addParkingFields(form),
    ...newSeasonPayload(form),
  };
}

/** The walk (only beside a drive point) and the other spots of an add body, each left out when there is none. */
function addParkingFields(form) {
  const walk = form.drivePoint ? parseWalk(form.drivePointWalk) : null;
  const spots = spotsFromRows(form.parkingSpots ?? []);
  return {
    ...(walk == null ? {} : { drivePointWalkMinutes: walk }),
    ...(spots.length > 0 ? { parkingSpots: spots } : {}),
  };
}

/**
 * The five enrichment fields of an add body; each null when the lookup found nothing (or there was no lookup).
 *
 * @internal Exported for tests; callers use planAdd.
 */
export function enrichmentFields(enrichment) {
  return {
    bortleClass: enrichment?.bortleClass ?? null,
    skyBrightnessSqm: enrichment?.skyBrightnessSqm ?? null,
    elevationMetres: enrichment?.elevationMetres ?? null,
    gridLat: enrichment?.gridLat ?? null,
    gridLng: enrichment?.gridLng ?? null,
  };
}

/**
 * The manual-coordinates branch of {@link planAdd}: its own name and coordinate checks, then a body with no enrichment.
 *
 * @internal Exported for tests; callers use planAdd.
 */
export function planManualAdd(form, common) {
  const name = form.manualName.trim();
  if (!name) return { error: 'Name is required.', field: 'name' };
  const coordError = coordinateError(form.manualLat, form.manualLon);
  if (coordError) return coordError;
  return {
    payload: {
      name,
      lat: Number.parseFloat(form.manualLat),
      lon: Number.parseFloat(form.manualLon),
      ...common,
      ...EMPTY_ENRICHMENT,
    },
  };
}

/**
 * Toggles one value in a multi-select where the last selected value is sticky (a location with no type routes to no
 * evaluation lane, with no solar event nothing is shot, with no tide a seascape is rejected).
 *
 * @param {Array<string>} selected the current values
 * @param {string} value the value pressed
 * @returns {Array<string>|null} the new values, or null when the press is refused (it would empty the set)
 */
export function toggleSticky(selected, value) {
  const isSelected = selected.includes(value);
  if (isSelected && selected.length <= 1) return null;
  return isSelected ? selected.filter((v) => v !== value) : [...selected, value];
}
