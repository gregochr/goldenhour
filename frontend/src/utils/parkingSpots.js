/**
 * Pure logic of the location form's parking fields (docs/engineering/parking-spots-plan.md): the walk from the drive
 * point, the other places to park, pasted coordinates and "make this the main spot". The server holds the rules that
 * need the location (25 km of the pin, different names, not on the main spot); this checks only what it can read.
 */

/** Most other spots a location may have, the server's cap. */
export const MAX_PARKING_SPOTS = 4;
export const MAX_WALK_MINUTES = 180;
export const MAX_SPOT_NAME = 120;
export const MAX_WHEN_TO_USE = 80;

export const WALK_ERROR = `The walk must be a whole number of minutes from 0 to ${MAX_WALK_MINUTES}.`;
export const COORDS_ERROR = 'Paste coordinates such as 55.1234, -1.5678.';
export const SPOT_NAME_ERROR = 'Give this parking spot a name.';
export const PASTE_PENDING_ERROR = 'Press Use to set this drive point, or clear these boxes.';

/** The "Or paste coordinates" boxes, empty. They live in the form so that a save can see what was never used. */
export const NO_PASTE = Object.freeze({ name: '', coords: '' });

/** True when something is typed in the paste boxes and "Use" has not taken it. */
export function pastePending(paste) {
  return Boolean(paste?.name.trim() || paste?.coords.trim());
}

const COORDS = /^\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*$/;

let rowKey = 0;
/** A key for a new row: rows are reordered and swapped, so their position cannot name them. */
function nextKey() {
  rowKey += 1;
  return `spot-${rowKey}`;
}

/**
 * Reads pasted coordinates, "55.1234, -1.5678".
 *
 * @param {string} text what was typed
 * @returns {?{lat: number, lon: number}} null when it is not a latitude then a longitude inside their ranges
 */
export function parseCoords(text) {
  const match = COORDS.exec(text ?? '');
  if (!match) return null;
  const lat = Number(match[1]);
  const lon = Number(match[2]);
  return Math.abs(lat) <= 90 && Math.abs(lon) <= 180 ? { lat, lon } : null;
}

/** A walk field's text as minutes: null when blank, NaN when it is not a whole number from 0 to 180. */
export function parseWalk(text) {
  const trimmed = String(text ?? '').trim();
  if (trimmed === '') return null;
  const minutes = /^\d+$/.test(trimmed) ? Number(trimmed) : Number.NaN;
  return minutes <= MAX_WALK_MINUTES ? minutes : Number.NaN;
}

const walkText = (minutes) => (minutes == null ? '' : String(minutes));

/** A new, empty row. */
export function emptySpotRow() {
  return { key: nextKey(), name: '', coords: '', whenToUse: '', walk: '' };
}

/** A stored spot in the shape a save sends, so that the two can be compared. */
function normalisedSpot(spot) {
  return {
    name: spot.name,
    lat: spot.lat,
    lon: spot.lon,
    whenToUse: spot.whenToUse ?? null,
    walkMinutes: spot.walkMinutes ?? null,
  };
}

/**
 * The form fields of a stored location's walk and other spots, with the baselines a save compares against.
 *
 * @param {object} loc the location as the API returns it
 * @returns {object} drivePointWalk, drivePointWalkBaseline, parkingSpots, parkingSpotsBaseline
 */
export function storedParkingFields(loc) {
  const spots = (loc.parkingSpots ?? []).map(normalisedSpot);
  return {
    drivePointWalk: walkText(loc.drivePointWalkMinutes),
    drivePointWalkBaseline: loc.drivePointWalkMinutes ?? null,
    parkingSpotsBaseline: spots,
    parkingSpots: spots.map((s) => ({
      key: nextKey(),
      name: s.name,
      coords: `${s.lat}, ${s.lon}`,
      whenToUse: s.whenToUse ?? '',
      walk: walkText(s.walkMinutes),
    })),
  };
}

/** Why a row cannot be sent, or null. */
export function spotRowError(row) {
  if (!row.name.trim()) return SPOT_NAME_ERROR;
  if (!parseCoords(row.coords)) return COORDS_ERROR;
  return Number.isNaN(parseWalk(row.walk)) ? WALK_ERROR : null;
}

/** The first row that cannot be sent, as an error on that row ({@code spot:N}), or null. */
export function spotRowsError(rows) {
  for (let i = 0; i < rows.length; i++) {
    const error = spotRowError(rows[i]);
    if (error) return { error, field: `spot:${i}` };
  }
  return null;
}

/**
 * Which field of a row an error message is about, the client's own or the server's: {@code name}, {@code coords},
 * {@code when} or {@code walk}. Null without a message. The server names the spot, so its name is left out first.
 */
export function spotErrorField(row, message) {
  if (!message) return null;
  const name = row.name.trim();
  const said = name ? message.split(`'${name}'`).join('') : message;
  if (said.includes("'when to use'")) return 'when';
  if (/\bname\b/.test(said)) return 'name';
  return /\bwalk\b/.test(said) ? 'walk' : 'coords';
}

/** The request entry of a valid row. */
function rowToSpot(row) {
  const { lat, lon } = parseCoords(row.coords);
  return {
    name: row.name.trim(),
    lat,
    lon,
    whenToUse: row.whenToUse.trim() || null,
    walkMinutes: parseWalk(row.walk),
  };
}

/** The request list of rows that have passed {@link spotRowsError}. */
export function spotsFromRows(rows) {
  return rows.map(rowToSpot);
}

/** True when two drive points are at the same coordinates (a rename keeps the walk). */
export function samePlace(a, b) {
  return Boolean(a && b) && a.lat === b.lat && a.lon === b.lon;
}

/**
 * The walk field's text after the drive point changes: kept while the coordinates are (a rename), the stored walk
 * again when the point goes back to the stored one, otherwise empty, since a walk belongs to where it was measured.
 *
 * @param {object} values the form values, before the change
 * @param {?object} next the drive point after it
 * @returns {string}
 */
export function walkAfterDrivePoint(values, next) {
  if (samePlace(values.drivePoint, next)) return values.drivePointWalk;
  if (samePlace(values.drivePointBaseline, next)) return walkText(values.drivePointWalkBaseline);
  return '';
}

/**
 * The walk and other-spots fields of the save payload, each present only when it differs from what the server holds.
 *
 * @param {object} values the form values
 * @returns {{error: string, field: string}|{fields: object}} the first row or walk that cannot be sent (its field),
 *   otherwise the fields
 */
export function parkingPayload(values) {
  const walk = walkPart(values);
  if (walk.error) return walk;
  const rows = values.parkingSpots ?? [];
  const rowError = spotRowsError(rows);
  if (rowError) return rowError;
  const spots = spotsFromRows(rows);
  const changed = JSON.stringify(spots) !== JSON.stringify(values.parkingSpotsBaseline ?? []);
  return { fields: { ...walk.fields, ...(changed ? { parkingSpots: spots } : {}) } };
}

/** The walk half: nothing without a drive point (the server drops the walk with a cleared one). */
function walkPart(values) {
  if (!values.drivePoint) return { fields: {} };
  const minutes = parseWalk(values.drivePointWalk);
  if (Number.isNaN(minutes)) return { error: WALK_ERROR, field: 'walk' };
  const held = values.drivePointWalkBaseline ?? null;
  if (minutes === null) return { fields: held === null ? {} : { clearDrivePointWalk: true } };
  const moved = !samePlace(values.drivePoint, values.drivePointBaseline);
  return { fields: moved || minutes !== held ? { drivePointWalkMinutes: minutes } : {} };
}

/**
 * The form after "Make this the main spot" on a row: its name, coordinates and walk become the drive point's, and the
 * old main spot (if there was one) takes the row's place with no "when to use".
 *
 * @param {object} values the form values
 * @param {number} index the row
 * @returns {object} the values after; the same values when the row cannot be sent
 */
export function makeMainSpot(values, index) {
  const row = values.parkingSpots[index];
  if (!row || spotRowError(row)) return values;
  const spot = rowToSpot(row);
  const main = values.drivePoint;
  const oldMain = main && {
    key: row.key,
    name: main.name,
    coords: `${main.lat}, ${main.lon}`,
    whenToUse: '',
    walk: values.drivePointWalk,
  };
  return {
    ...values,
    drivePoint: { name: spot.name, lat: spot.lat, lon: spot.lon },
    drivePointWalk: walkText(spot.walkMinutes),
    drivePointRequired: false,
    parkingSpots: oldMain
      ? values.parkingSpots.map((r, i) => (i === index ? oldMain : r))
      : values.parkingSpots.filter((_, i) => i !== index),
  };
}

/** The rows with one moved up ({@code -1}) or down ({@code 1}); unchanged at an end. */
export function moveRow(rows, index, by) {
  const to = index + by;
  if (to < 0 || to >= rows.length) return rows;
  const next = [...rows];
  [next[index], next[to]] = [next[to], next[index]];
  return next;
}

/** True when a form error belongs to the parking fields, so a change to them spends it. */
export function isParkingError(field) {
  return field === 'walk' || Boolean(field?.startsWith('spot:'));
}
