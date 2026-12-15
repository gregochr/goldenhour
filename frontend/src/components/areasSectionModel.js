import { formatAliases, errorText } from '../utils/aliasText.js';

/** The most uncovered locations the coverage line names before it says "and N more". */
export const UNCOVERED_NAMES_SHOWN = 12;

/** The SUB_REGION area kind: a partition of a region, one member per location, read-only here. */
const SUB_REGION = 'SUB_REGION';

/**
 * Whether the area is a sub-region (listed read-only; its members are set on the location itself).
 *
 * @param {{kind?: string}} area
 * @returns {boolean}
 */
export function isSubRegion(area) {
  return area.kind === SUB_REGION;
}

/**
 * Whether any listed area is a sub-region.
 *
 * @param {Array<{kind?: string}>} areas
 * @returns {boolean}
 */
export function hasSubRegionArea(areas) {
  return areas.some(isSubRegion);
}

/**
 * Location id to name, for the read-only member list.
 *
 * @param {Array<{id: number, name: string}>} locations
 * @returns {Map<number, string>}
 */
export function buildLocationNames(locations) {
  return new Map(locations.map((l) => [l.id, l.name]));
}

/**
 * Every location sorted by name, for the member picker.
 *
 * @param {Array<{name: string}>} locations
 * @returns {Array<{name: string}>} a new array
 */
export function sortLocationsByName(locations) {
  return [...locations].sort((a, b) => a.name.localeCompare(b.name));
}

/**
 * The picker's rows for the filter text: all of them when the trimmed text is empty, else those whose name
 * contains it, ignoring case.
 *
 * @param {Array<{name: string}>} sortedLocations
 * @param {string} memberFilter
 * @returns {Array<{name: string}>}
 */
export function filterLocationsByName(sortedLocations, memberFilter) {
  const needle = memberFilter.trim().toLowerCase();
  return needle ? sortedLocations.filter((l) => l.name.toLowerCase().includes(needle)) : sortedLocations;
}

/**
 * Which of the three coverage lines to show: the list of uncovered locations, the all-covered line, or none
 * (not read yet, the read failed, or nothing to say).
 *
 * @param {Array<object>|null} uncovered null until read
 * @param {boolean} hasSubRegions
 * @returns {'listed'|'allCovered'|'none'}
 */
export function coverageLine(uncovered, hasSubRegions) {
  if (uncovered !== null && uncovered.length > 0) return 'listed';
  if (uncovered !== null && uncovered.length === 0 && hasSubRegions) return 'allCovered';
  return 'none';
}

/**
 * "has" or "have", agreeing with the count of uncovered locations.
 *
 * @param {number} count
 * @returns {string}
 */
export function uncoveredNoun(count) {
  return count === 1 ? 'location has' : 'locations have';
}

/**
 * The first {@link UNCOVERED_NAMES_SHOWN} uncovered locations as "name (region)", comma-separated.
 *
 * @param {Array<{name: string, regionName: string}>} uncovered
 * @returns {string}
 */
export function uncoveredNames(uncovered) {
  return uncovered.slice(0, UNCOVERED_NAMES_SHOWN).map((l) => `${l.name} (${l.regionName})`).join(', ');
}

/**
 * The ", and N more" tail when more locations are uncovered than are named, else an empty string.
 *
 * @param {number} count
 * @returns {string}
 */
export function uncoveredMore(count) {
  return count > UNCOVERED_NAMES_SHOWN ? `, and ${count - UNCOVERED_NAMES_SHOWN} more` : '';
}

/**
 * Whether the "No areas yet." line shows.
 *
 * @param {{loading: boolean, loadError: string, areas: Array<object>, creating: boolean}} state
 * @returns {boolean}
 */
export function showEmptyLine({ loading, loadError, areas, creating }) {
  return !loading && !loadError && areas.length === 0 && !creating;
}

/**
 * The line saying what kind of area this is.
 *
 * @param {{kind?: string, regionName?: string|null}} area
 * @returns {string}
 */
export function kindLabel(area) {
  return isSubRegion(area) ? `Sub-region of ${area.regionName ?? 'its region'}` : 'Named area';
}

/**
 * The line listing the area's other names.
 *
 * @param {{aliases: string[]}} area
 * @returns {string}
 */
export function aliasesLabel(area) {
  return area.aliases.length > 0 ? `Also: ${formatAliases(area.aliases)}` : 'No other names';
}

/**
 * "N place" or "N places".
 *
 * @param {{locationIds: number[]}} area
 * @returns {string}
 */
export function placesLabel(area) {
  const count = area.locationIds.length;
  return `${count} ${count === 1 ? 'place' : 'places'}`;
}

/**
 * The delete confirmation's question, which says what survives the delete.
 *
 * @param {{kind?: string, name: string}} area
 * @returns {string}
 */
export function deleteQuestion(area) {
  return isSubRegion(area)
    ? `Delete ${area.name}? Only a sub-region with no locations can be deleted.`
    : `Delete ${area.name}? Its places stay; only the area goes.`;
}

/**
 * The label over the other-names field: a sub-region's names may be one word.
 *
 * @param {boolean} subRegion
 * @returns {string}
 */
export function aliasesFieldLabel(subRegion) {
  return subRegion
    ? 'Also known as (comma-separated, one word or more each)'
    : 'Also known as (comma-separated, each at least two words)';
}

/**
 * The member's name for the read-only list, falling back to its id when the location is not in the list.
 *
 * @param {Map<number, string>} locationNames
 * @param {number} id
 * @returns {string}
 */
export function readonlyMemberName(locationNames, id) {
  return locationNames.get(id) ?? `Location ${id}`;
}

/**
 * A picker row's text, marking a disabled location.
 *
 * @param {{name: string, enabled?: boolean}} loc
 * @returns {string}
 */
export function memberLabel(loc) {
  return `${loc.name}${loc.enabled === false ? ' (disabled)' : ''}`;
}

/**
 * The member set with the id added, or removed when it was there. The argument is not changed.
 *
 * @param {Set<number>} prev
 * @param {number} id
 * @returns {Set<number>}
 */
export function toggleMemberId(prev, id) {
  const next = new Set(prev);
  if (next.has(id)) next.delete(id);
  else next.add(id);
  return next;
}

/**
 * A failure scoped to the form it belongs to ('new', 'edit-<id>', 'delete-<id>'), with the server's own text.
 *
 * @param {string} key
 * @param {unknown} err
 * @param {string} fallback shown when the server sent no text
 * @returns {{key: string, message: string}}
 */
export function failureFor(key, err, fallback) {
  return { key, message: errorText(err, fallback) };
}

/**
 * Whether the failure belongs to the form with this key.
 *
 * @param {{key: string}|null} failure
 * @param {string} key
 * @returns {boolean}
 */
export function failureIsFor(failure, key) {
  return failure?.key === key;
}
