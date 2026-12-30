import { regionsSpoken } from './warningWhere.js';
import {
  compareWarnings, instantMs, regionChipText, warningLabel, warningsForMapWindow,
} from './warnings.js';
import { shiftDateStr, ukDateStr } from './mapDates.js';
import { appNow } from './rewind.js';

/**
 * The warning lens: the places inside one Met Office warning, picked out on the Map by fading every other place
 * (weather-warnings-plan.md section 16.4 and 16.6, WW3). The warning's area is never drawn (section 12).
 *
 * <p>Everything here is a filter or a join over served facts: the served {@code locationIds} and {@code regions}
 * decide which places are inside, and the same {@code warningsForMapWindow} test the Map's warning row uses decides
 * which window a warning applies to. Nothing reads or writes a rating or a verdict.
 */

/** What the strip says when the warning is not in force at the window on screen (for example a night-only warning). */
export const NOT_IN_FORCE_LINE = 'Not in force at this sunrise or sunset';

/** How many days after today the Map's windows reach (today to T+3). */
export const MAP_HORIZON_DAYS = 3;

/** The accessible-name tail of a faded chip. "This", not "the": a faded place may be inside another warning. */
export const NOT_IN_WARNING_WORDS = 'not in this warning';

/**
 * The served region a lens is filtered to, or null for the whole warning (no region asked for, or one the served
 * warning does not name, which falls back to the whole warning rather than to nothing).
 *
 * @param {?object} warning a served {@code WarningDto}
 * @param {?(string|number)} regionId the region's served id
 * @returns {?{id: *, name: string, placeCount: ?number}}
 */
export function lensRegion(warning, regionId) {
  if (regionId == null || !Array.isArray(warning?.regions)) return null;
  return warning.regions.find((r) => r && String(r.id) === String(regionId)) ?? null;
}

/**
 * The places inside the lens, as the Map's two join keys. Read from the LIVE polled warning on every call, never
 * captured at entry, so a poll that moves the warning moves the lens.
 *
 * @param {object} args
 * @param {?object} args.warning the polled warning
 * @param {?(string|number)} [args.regionId] filter to one served region
 * @param {Array<object>} [args.locations] the client roster (its {@code regionName} joins a place to a region)
 * @returns {{ids: Set<number>, names: Set<string>, region: ?object}}
 */
export function lensCoverage({ warning, regionId = null, locations = [] }) {
  const served = new Set((Array.isArray(warning?.locationIds) ? warning.locationIds : []).map(Number));
  const region = lensRegion(warning, regionId);
  const ids = new Set();
  const names = new Set();
  for (const loc of Array.isArray(locations) ? locations : []) {
    if (!loc || !served.has(Number(loc.id))) continue;
    if (region && loc.regionName !== region.name) continue;
    ids.add(Number(loc.id));
    names.add(loc.name);
  }
  return { ids, names, region };
}

/**
 * Whether the warning's validity reaches the Map's windows (today to T+3, UK dates): the only warnings a door from
 * another view may offer, because the Map has nothing to show for a later one.
 *
 * @param {?object} warning a served {@code WarningDto}
 * @param {string} [today] the UK civil date, {@code YYYY-MM-DD}
 * @param {Date} [now] the app's clock (a warning already ended does not overlap)
 * @returns {boolean}
 */
export function warningOverlapsHorizon(warning, today = ukDateStr(), now = appNow()) {
  const from = instantMs(warning?.validFrom);
  const to = instantMs(warning?.validTo);
  if (Number.isNaN(from) || Number.isNaN(to)) return false;
  // A warning that has already ended has nothing left for the Map to show, whatever day it ended on.
  if (to < now.getTime()) return false;
  const last = shiftDateStr(today, MAP_HORIZON_DAYS);
  return ukDateStr(new Date(to)) >= today && ukDateStr(new Date(from)) <= last;
}

/**
 * The window a door from another view opens the Map on: the warning's first day inside the horizon, at sunset. A
 * starting point only: the Map's own entry step moves it to the first window the warning really applies to.
 *
 * @param {?object} warning a served {@code WarningDto}
 * @param {string} [today] the UK civil date
 * @returns {{date: string, eventType: string}}
 */
export function warningDoorWindow(warning, today = ukDateStr()) {
  const from = instantMs(warning?.validFrom);
  const start = Number.isNaN(from) ? today : ukDateStr(new Date(from));
  const last = shiftDateStr(today, MAP_HORIZON_DAYS);
  let date = start < today ? today : start;
  if (date > last) date = last;
  return { date, eventType: 'SUNSET' };
}

/**
 * Whether one warning applies to one Map window: the very test the warning row uses.
 *
 * @param {object} served the warnings context value
 * @param {string} warningId the warning's served id
 * @param {object} scope {@code {event, locations, slotIndex, scoreIndex}} as {@code warningsForMapWindow} takes
 * @returns {boolean}
 */
export function warningAppliesTo(served, warningId, scope) {
  return warningsForMapWindow(served, scope).some((w) => w.warningId === warningId);
}

/**
 * Where the Map's window goes when the lens turns on: it stays when the warning applies to it, else it steps to the
 * first window of the list the warning applies to. A time-based choice of which served window to show; it picks no
 * rating and no verdict (architecture-decisions.md, "Backend-heavy" item 7).
 *
 * @param {object} args
 * @param {object} args.served the warnings context value
 * @param {string} args.warningId the warning's served id
 * @param {Array<object>} args.rows the Map's window rows, in order
 * @param {number} args.activeIndex the index of the row on screen, or -1
 * @param {Array<object>} args.locations the roster
 * @param {?object} [args.slotIndex] the callout's slot index
 * @param {?object} [args.scoreIndex] the callout's score index
 * @returns {{action: 'keep'|'step'|'none', row: ?object}} {@code none}: no window applies, so the window stays and
 *          the strip says so
 */
export function entryWindow({
  served, warningId, rows, activeIndex, locations, slotIndex = null, scoreIndex = null,
}) {
  const applies = (event) => warningAppliesTo(served, warningId, {
    event, locations, slotIndex, scoreIndex,
  });
  const active = activeIndex >= 0 ? rows[activeIndex] : null;
  if (active && applies(active)) return { action: 'keep', row: active };
  const first = rows.find((row) => row.kind === 'solar' && !row.past && applies(row));
  return first ? { action: 'step', row: first } : { action: 'none', row: null };
}

/**
 * The covered places the reader's own filters hide, for the strip's "M hidden by filters": covered places that
 * are rated and not stood down (so a place held back for the role, or not rated, is never counted and never called
 * a filter) yet are not drawn.
 *
 * @param {object} args
 * @param {Array<object>} args.locations the roster
 * @param {Set<number>} args.coveredIds the places inside the lens
 * @param {Set<string>} args.drawnNames the names the map draws (the filtered pool)
 * @param {function(object): ?number} args.ratingOf the place's rating for the window on screen
 * @param {function(object): boolean} args.isRuledOut whether the weather ruled the place out for the window
 * @param {function(object): boolean} [args.isGated] whether the place is outside the reader's picks
 * @returns {number}
 */
export function hiddenByFilters({
  locations, coveredIds, drawnNames, ratingOf, isRuledOut, isGated = () => false,
}) {
  let hidden = 0;
  for (const loc of locations) {
    if (!coveredIds.has(Number(loc.id)) || drawnNames.has(loc.name)) continue;
    // A place the weather ruled out has no rating and is still one the filters can hide, as a rated Poor is.
    if (isGated(loc) || (ratingOf(loc) == null && !isRuledOut(loc))) continue;
    hidden += 1;
  }
  return hidden;
}

/** "23 places" / "1 place". */
function placesText(count) {
  return `${count} ${count === 1 ? 'place' : 'places'}`;
}

/**
 * What the strip prints and says: the count of places inside (served: the warning's {@code locationIds}), the
 * region's served count when filtered, how many of the reader's own filters hide, and the night-only admission.
 *
 * @param {object} args
 * @param {object} args.warning the polled warning
 * @param {?(string|number)} [args.regionId] the region the lens is filtered to
 * @param {boolean} args.applies whether the warning applies to the window on screen
 * @param {number} [args.hidden] covered places the reader's filters hide
 * @returns {{text: string, regionText: ?string, hiddenText: ?string, announcement: string, count: number}}
 */
export function lensStripModel({
  warning, regionId = null, applies, hidden = 0,
}) {
  const count = Array.isArray(warning?.locationIds) ? warning.locationIds.length : 0;
  const region = lensRegion(warning, regionId);
  const regionText = region && Number.isFinite(region.placeCount) ? `${region.placeCount} in ${region.name}` : null;
  const hiddenText = hidden > 0 ? `${hidden} hidden by filters` : null;
  const label = warningLabel(warning) ?? 'warning';
  return {
    count,
    text: applies ? `${placesText(count)} inside` : NOT_IN_FORCE_LINE,
    regionText: applies ? regionText : null,
    hiddenText: applies ? hiddenText : null,
    announcement: region
      ? `Showing ${placesText(region.placeCount ?? count)} inside the ${label}, in ${region.name}`
      : `Showing ${placesText(count)} inside the ${label}`,
  };
}

/**
 * What each PhotoCast region's map label says about the warnings on screen (weather-warnings-plan.md section 17, WG1):
 * one line per warning that covers places in the region, most severe first ({@code compareWarnings}), keyed by the
 * served region NAME (the roster's {@code regionName}, which is what the label's {@code rid} is). The counts are
 * served ({@code placeCount}, {@code totalPlaces}); nothing here counts a place.
 *
 * @param {?Array<object>} warnings the warnings that apply to the window on screen ({@code warningsForMapWindow})
 * @returns {Map<string, Array<{warningId: string, level: string, text: string, name: string, covered: number,
 *          total: ?number}>>} empty when no region has covered places
 */
export function regionWarningLines(warnings) {
  const lines = new Map();
  const ordered = (Array.isArray(warnings) ? warnings.filter(Boolean) : []).slice().sort(compareWarnings);
  for (const warning of ordered) {
    const text = regionChipText(warning);
    if (text == null || !Array.isArray(warning.regions)) continue;
    for (const region of warning.regions) {
      if (!region || typeof region.name !== 'string' || !(region.placeCount > 0)) continue;
      const list = lines.get(region.name) ?? [];
      list.push({
        warningId: warning.warningId,
        level: warning.level,
        text,
        name: warningLabel(warning),
        covered: region.placeCount,
        total: Number.isFinite(region.totalPlaces) && region.totalPlaces >= region.placeCount ? region.totalPlaces : null,
      });
      lines.set(region.name, list);
    }
  }
  return lines;
}

/**
 * The words one region-warning line speaks: "Yellow warning of rain covers 9 of its 31 places in The Lake District".
 *
 * @param {{name: string, covered: number, total: ?number}} line from {@link regionWarningLines}
 * @param {string} regionName the region's name
 * @returns {string}
 */
export function regionWarningSentence(line, regionName) {
  const places = line.total != null
    ? `${line.covered} of its ${line.total} places`
    : `${line.covered} ${line.covered === 1 ? 'place' : 'places'}`;
  return `${line.name} covers ${places} in ${regionName}`;
}

/** The "9 of 31 places" count a region label (and the Where row's sentence) prints; "9 places" with no served total. */
export function regionCountText(line, { short = false } = {}) {
  if (line.total == null) return `${line.covered} ${line.covered === 1 ? 'place' : 'places'}`;
  return short ? `${line.covered} of ${line.total}` : `${line.covered} of ${line.total} places`;
}

/** Whether any line on a region is Amber or Red (the "hottest region" ink stands down for it, plan 17.4 item 8). */
export function regionHasSevereWarning(lines) {
  return Array.isArray(lines) && lines.some((l) => ['AMBER', 'RED'].includes(String(l.level).toUpperCase()));
}

/**
 * What the Where row speaks for one warning: one sentence per covered region ("Yellow warning of rain covers 9 of its 31
 * places in The Lake District."). A warning with no level has no sentence to build, so it falls back to naming the
 * regions the plain way ("Covers A and B.").
 *
 * @param {?object} warning a served {@code WarningDto}
 * @returns {string} empty when the warning covers no named region
 */
export function whereSpoken(warning) {
  const sentences = [...regionWarningLines([warning]).entries()]
    .map(([name, lines]) => `${regionWarningSentence(lines[0], name)}.`).join(' ');
  if (sentences) return sentences;
  const plain = regionsSpoken(warning);
  return plain ? `${plain.replace(/^, /, '').replace(/^c/, 'C')}.` : '';
}
