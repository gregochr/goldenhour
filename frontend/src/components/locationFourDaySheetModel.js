// The location sheet's view-model steps, React-free. `LocationFourDaySheet.jsx` and its parts call these; each one is
// a block that used to sit inline in that component, moved unchanged (code-quality-plan.md §3). Nothing here derives a
// verdict or a pick: the rows, the ratings, the lead line and the tide facts are the served sheet's own.
import { lookupForWindow } from '../utils/locationSheet.js';
import { nextAlignedRow } from '../utils/mapTideFit.js';
import { EVENT_KIND } from '../utils/mapEvents.js';
import { isWildlifeOnly } from '../utils/locationTypes.js';
import { warningsForWindow } from '../utils/warnings.js';

/**
 * The star rating at or below which a row is de-emphasised — the design's "2★ or below".
 *
 * <p>Named rather than inlined because it is a <em>presentation</em> threshold and must not be
 * mistaken for one of the two the forecast owns: {@code STRONG_RATING} in {@code locationSheet.js},
 * which decides what the lead line counts, and the lens's own rating floor, which decides what
 * exists. This one hides nothing and counts nothing.
 */
export const DIM_AT_OR_BELOW = 2;

/**
 * The props the sheet defaults when the caller leaves them `undefined` — what the destructuring defaults used to do
 * (a `null` stays `null`, exactly as a destructuring default behaves). Built inside the function so the table is
 * re-made per call and a mutation of a default is visible to a test.
 *
 * @param {object} props the component's props
 * @returns {object} a copy of the props with every undefined default filled
 */
export function withDefaults(props) {
  const defaults = {
    scoreIndex: null,
    slotIndex: null,
    scoresKnown: false,
    reachById: null,
    scopeRegionNames: null,
    origin: null,
    originLabel: null,
    todayStr: '',
    planFrom: null,
    onPlanFrom: null,
    escapeEnabled: true,
    location: null,
    focusWindowKey: null,
    regionGlossIndex: null,
    tideAlignmentIndex: null,
    eclipseIndex: null,
    restoreFocusFallback: null,
    isPro: false,
    scoresLocked: false,
    outsidePicks: false,
    onOpenSubRegions: null,
  };
  const filled = { ...props };
  Object.keys(defaults).forEach((key) => {
    if (filled[key] === undefined) filled[key] = defaults[key];
  });
  return filled;
}

/**
 * The row key the sheet opens on arrival: the window the reader arrived on first, then (for a place outside the
 * reader's sub-regions, which has nothing rated, ever) the first row once the scores have loaded, else the best
 * window, else the first rated row.
 *
 * @param {{focusKey: ?string, bestKey: ?string, rows: Array<{key: string, rating: ?number}>}} sheet
 * @param {boolean} outsidePicks whether the place lies outside the reader's sub-regions
 * @param {boolean} scoresKnown whether the ratings response has arrived
 * @returns {?string} the key to open, or null when there is nothing to seed from
 */
export function seedKeyOf(sheet, outsidePicks, scoresKnown) {
  if (outsidePicks) {
    return sheet.focusKey ?? (scoresKnown ? (sheet.rows[0]?.key ?? null) : null);
  }
  return sheet.focusKey
    ?? sheet.bestKey
    ?? sheet.rows.find((row) => row.rating != null)?.key
    ?? null;
}

/**
 * A copy of the open-rows set with one key flipped.
 *
 * @param {Set<string>} current the keys now open
 * @param {string} key the row to flip
 * @returns {Set<string>} a new set
 */
export function toggledKeys(current, key) {
  const next = new Set(current);
  if (!next.delete(key)) next.add(key);
  return next;
}

/**
 * A copy of the open-rows set with one key added (never removed).
 *
 * @param {Set<string>} current the keys now open
 * @param {string} key the row to open
 * @returns {Set<string>} a new set
 */
export function withKeyOpen(current, key) {
  const next = new Set(current);
  next.add(key);
  return next;
}

/**
 * The sheet's rows reshaped into the SOLAR-row shape `utils/mapTideFit.js#nextAlignedRow` expects
 * (`{kind, date, eventType}`), so a next-fit row is found through the same tested scan the map callout uses. An AWAY
 * row is given a kind that is NOT `EVENT_KIND.SOLAR`, which the scan's own kind guard then skips (a travel day's
 * tide extremes are collected but never evaluated, so it must never be offered as a "next fit").
 *
 * @param {Array<object>} rows `sheet.rows`
 * @returns {Array<{kind: string, date: string, eventType: string, key: string, dayLabel: string, time: ?string}>}
 */
export function scanRowsOf(rows) {
  return rows.map((row) => ({
    kind: row.away ? 'away' : EVENT_KIND.SOLAR, date: row.date, eventType: row.targetType,
    key: row.key, dayLabel: row.dow, time: row.time,
  }));
}

/**
 * The sheet's own wording for its horizon ("2 days"): a numeral, counted from the distinct dates of its own rows.
 *
 * @param {Array<{date: string}>} rows `sheet.rows`
 * @returns {string}
 */
export function horizonWordOf(rows) {
  const dayCount = new Set(rows.map((row) => row.date)).size;
  return `${dayCount} day${dayCount === 1 ? '' : 's'}`;
}

/**
 * "1h 20min to Glenridding" when the minutes are measured to a drive point; the bare duration otherwise.
 *
 * @param {?string} drive the formatted duration, or a falsy value
 * @param {?string} driveTo the drive point's name
 * @returns {?string}
 */
export function driveTextOf(drive, driveTo) {
  return drive && driveTo ? `${drive} to ${driveTo}` : drive;
}

/**
 * The place's own sub-region: the roster record's, else the heat spot's, else null.
 *
 * @param {?object} location the roster record
 * @param {?object} spot the heat spot
 * @returns {?string}
 */
export function placeSubRegionOf(location, spot) {
  return location?.subRegionName ?? spot?.subRegionName ?? null;
}

/**
 * The header's meta line parts: the region, the sub-region (only for a place outside the picks), and the drive named
 * from the base the lens bar names (a bare number there would be one the reader cannot place).
 *
 * @param {{regionName: ?string}} sheet
 * @param {boolean} outsidePicks
 * @param {?string} placeSubRegion
 * @param {?string} driveText
 * @param {?string} originLabel
 * @returns {string[]} the non-empty parts, in order
 */
export function headMetaOf(sheet, outsidePicks, placeSubRegion, driveText, originLabel) {
  return [
    sheet.regionName,
    outsidePicks ? placeSubRegion : null,
    driveText && originLabel ? `${driveText} from ${originLabel}` : driveText,
  ].filter(Boolean);
}

/**
 * Whether the sheet is a wildlife hide's hourly table instead of window rows. `isHide` is the roster record's own
 * type; `hidePending` is a heat spot flagged `skySubject: false` whose roster record has not joined yet (no record, no
 * rated row), so the sheet says it is loading rather than painting six "Not scored yet" rows to swap them later.
 *
 * @param {?object} location the roster record
 * @param {?object} spot the heat spot
 * @param {Array<{rating: ?number}>} rows `sheet.rows`
 * @returns {{isHide: boolean, hidePending: boolean, hourlyBody: boolean}}
 */
export function hideStateOf(location, spot, rows) {
  const isHide = isWildlifeOnly(location?.locationType);
  const hidePending = location == null && spot?.skySubject === false
    && rows.every((row) => row.rating == null);
  return { isHide, hidePending, hourlyBody: isHide || hidePending };
}

/**
 * The dialog's whole accessible name: counted, never asserted (a hide names what it shows instead).
 *
 * @param {boolean} hourlyBody
 * @param {string} name the place's name
 * @param {number} rowCount `sheet.rows.length`
 * @returns {string}
 */
export function modalLabelOf(hourlyBody, name, rowCount) {
  return hourlyBody
    ? `${name} — hourly comfort forecast`
    : `${name} — the next ${rowCount} window${rowCount === 1 ? '' : 's'}`;
}

/**
 * The place's slim forecast row for a window, off the roster record's per-date map; null with no record or no row.
 *
 * @param {?object} location the roster record
 * @param {{date: string, targetType: string}} row the sheet row
 * @returns {?object}
 */
export function forecastRowOf(location, row) {
  return location?.forecastsByDate?.get(row.date)?.[row.targetType.toLowerCase()] ?? null;
}

/**
 * The Met Office warnings of each shown row (weather-warnings-plan.md W2): matched against the polled served list at
 * the window's event time, so stood-down, unscored and travel-day rows keep theirs. One empty list per row while the
 * feed is off.
 *
 * @param {object} served `useWarnings()`'s value
 * @param {Array<object>} rows the shown rows
 * @param {?object} location the roster record
 * @param {?object} spot the heat spot
 * @returns {Array<Array<object>>}
 */
export function rowWarningsOf(served, rows, location, spot) {
  const warningsOfRow = (row) => warningsForWindow(served, {
    row: forecastRowOf(location, row), locationId: spot?.id ?? location?.id ?? null, eventIso: row.eventInstant,
  });
  return served.enabled ? rows.map(warningsOfRow) : rows.map(() => []);
}

/**
 * The facts one row reads beyond the served sheet: the tide-fit block's own fact (null on an away day), the "next
 * fit" row (read only on a served MISS), the eclipse spot line's fact (null on an away day) and the window's slim
 * forecast row for the detail block (null on an away day).
 *
 * @param {object} row the sheet row
 * @param {number} rowIndex its position among the shown rows
 * @param {{spot: ?object, location: ?object}} place
 * @param {{index: ?object, scanRows: Array<object>}} tide the tide-alignment index and the scan target
 * @param {?object} eclipseIndex `buildEclipseIndex`'s result
 * @returns {{tideFact: ?object, nextFitRow: (object|number), eclipseSight: ?object, forecastRow: ?object}}
 */
export function rowFactsOf(row, rowIndex, place, tide, eclipseIndex) {
  const { spot, location } = place;
  const tideFact = row.away
    ? null
    : lookupForWindow(tide.index, spot?.id, spot?.name, row.date, row.targetType);
  const nextFitRow = tideFact && tideFact.aligned === false
    ? nextAlignedRow(tide.scanRows, tide.index, { id: spot?.id, name: spot?.name }, rowIndex)
    : -1;
  const eclipseSight = row.away
    ? null
    : lookupForWindow(eclipseIndex, spot?.id, spot?.name, row.date, row.targetType);
  const forecastRow = row.away ? null : forecastRowOf(location, row);
  return { tideFact, nextFitRow, eclipseSight, forecastRow };
}

/**
 * The `data-dim` value of a row: 'true' for a rated row at or below the threshold that is not the row the sheet leads
 * with, else undefined (the attribute is then not drawn).
 *
 * @param {{rating: ?number, key: string}} row
 * @param {?string} bestKey `sheet.bestKey`
 * @returns {('true'|undefined)}
 */
export function dimOf(row, bestKey) {
  return row.rating != null && row.rating <= DIM_AT_OR_BELOW
    && row.key !== bestKey ? 'true' : undefined;
}

/**
 * The words of an unrated row: an away day says what its state label says; a forecast window says its own served
 * verdict once the ratings have arrived, and "Loading ratings…" until then.
 *
 * @param {{away: boolean, stateLabel: ?string, scoresKnown: boolean, unratedWord: ?string}} row
 * @returns {?string}
 */
export function stateTextOf(row) {
  return row.away
    ? row.stateLabel
    : (row.scoresKnown ? row.unratedWord : 'Loading ratings…');
}

/**
 * Whether a row with no written why says "nothing written": never for a locked reader's forecast window, and never
 * for a forecast window of a place outside the reader's sub-regions (an away day always does).
 *
 * @param {{away: boolean, scoresKnown: boolean}} row
 * @param {boolean} scoresLocked
 * @param {boolean} outsidePicks
 * @returns {boolean}
 */
export function showsNoWhy(row, scoresLocked, outsidePicks) {
  return !(scoresLocked && row.scoresKnown && !row.away) && !(outsidePicks && !row.away);
}

/**
 * The sentence of a row with no written why: an away day says nobody forecast it (impersonal on purpose), a forecast
 * window says nothing is written once the ratings are in, and "still loading" until then.
 *
 * @param {{away: boolean, scoresKnown: boolean}} row
 * @returns {string}
 */
export function noWhyTextOf(row) {
  return row.away
    ? 'Nothing was forecast for this day — away.'
    : (row.scoresKnown
      ? 'Nothing written about this one yet.'
      : 'Ratings are still loading.');
}
