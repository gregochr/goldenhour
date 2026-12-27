/**
 * The phone peek sheet's Windows section and button row, as pure view-model steps (the components keep
 * only the wiring and the markup). Every value here is a prop default, a class name, a join or filter of
 * served rows, or a lookup of the existing ramp colours and verdict words; nothing is derived that the
 * server did not already say (CLAUDE.md, "Backend-heavy").
 */
import { auroraRampHex } from '../../utils/auroraRamp.js';
import { VERDICT_LABEL } from '../../utils/windowFirstCards.js';
import { isNightRow } from '../../utils/mapPeek.js';
import { verdictsScope } from '../../utils/mapVerdict.js';
import { verdictScopeSpoken, verdictScopeText } from '../../utils/reachLens.js';
import { EVENT_KIND } from '../../utils/mapEvents.js';
import { noStoredForecast } from './outcomeRatingCopy.js';

/**
 * The sheet's optional props and what each stands in as when it is not passed (or is {@code undefined}).
 * Built per call so no mutable table is shared.
 *
 * @returns {object} prop name to default
 */
export function peekSheetDefaults() {
  return {
    onPressTide: null, tideVisible: false, tidePulse: false, onTidePulseEnd: null,
    otherWindowContent: null, tideButtonContent: null,
    windowsBody: null, tideBody: null, layersBody: null,
    layersButtonRef: null, windowsButtonRef: null, tideButtonRef: null,
    onTideButtonFocus: null, onTideButtonBlur: null,
    askMode: 'off', askButton: null, ask: null, fallbackFocusRef: null,
  };
}

/**
 * The Windows section's optional props and their stand-ins (see {@link peekSheetDefaults}).
 *
 * @returns {object} prop name to default
 */
export function windowsSectionDefaults() {
  return {
    verdicts: null, activeId: null, onOpenDrilldown: null, listDoor: null,
    canLoadOlder: false, olderDayLabel: null, olderDayLoadingLabel: null, onLoadOlderDay: null,
    emptyOlderDayLabel: null,
    ratedCounts: null, topics: null, auroraDoor: null, shaped: false,
    auroraAlertNight: null, auroraAlertLevel: null,
  };
}

/**
 * {@code props} with every key of {@code defaults} that is {@code undefined} in it replaced by the default
 * (a destructuring default's own rule: {@code null} is kept, only {@code undefined} is replaced).
 *
 * @param {object} props the component's props
 * @param {object} defaults prop name to default
 * @returns {object} a new object
 */
export function applyDefaults(props, defaults) {
  const resolved = { ...props };
  for (const key of Object.keys(defaults)) {
    if (props[key] === undefined) resolved[key] = defaults[key];
  }
  return resolved;
}

/**
 * Whether the button row is drawn: only the minimised answer's one line takes its place.
 *
 * @param {string} askMode the sheet's Ask state
 * @returns {boolean} true unless minimised
 */
export function buttonsShown(askMode) {
  return askMode !== 'minimised';
}

/**
 * Whether the Ask button and Ask body are drawn at all.
 *
 * @param {string} askMode the sheet's Ask state
 * @returns {boolean} true unless {@code 'off'}
 */
export function askShown(askMode) {
  return askMode !== 'off';
}

/**
 * Whether the Tide button is drawn: its gate and its handler must both be present.
 *
 * @param {*} tideVisible the gate
 * @param {*} onPressTide the press handler
 * @returns {*} the gate's own falsy value, or the handler (truthy), as the original `&&` chain gave
 */
export function tideButtonGate(tideVisible, onPressTide) {
  return tideVisible && onPressTide;
}

/**
 * The root's class name.
 *
 * @param {boolean} open whether a section is open
 * @returns {string} the class list
 */
export function sheetClass(open) {
  return `wf-map-peek${open ? ' wf-map-peek-open' : ''}`;
}

/**
 * A peek button's class list.
 *
 * @param {string} base the always-present classes
 * @param {boolean} on whether its section is the open one
 * @param {string} [extra] a further class fragment (leading space included), drawn after the on-state
 * @returns {string} the class list
 */
export function peekButtonClass(base, on, extra = '') {
  return `${base}${on ? ' wf-map-peek-btn-on' : ''}${extra}`;
}

/**
 * The Tide button's pulse fragment.
 *
 * @param {*} tidePulse the pulse flag
 * @returns {string} the class fragment
 */
export function tidePulseClass(tidePulse) {
  return tidePulse ? ' wf-map-peek-btn-pulse' : '';
}

/**
 * The windows' day label, falling back to the row's own label.
 *
 * @param {object} row an event row
 * @returns {*} {@code dayLabel ?? label}
 */
export function rowDayLabel(row) {
  return row.dayLabel ?? row.label;
}

/**
 * The windows split into the EARLIER group and the flat list, with the past rows grouped per date in order.
 *
 * @param {Array<object>} rows the event rows
 * @returns {{pastRows: Array<object>, laterRows: Array<object>, pastDays: Array<{date: *, rows: Array<object>}>}}
 *          the groups
 */
export function splitWindowRows(rows) {
  const pastRows = rows.filter((row) => row.past === true);
  const laterRows = rows.filter((row) => row.past !== true);
  const pastDays = [];
  for (const row of pastRows) {
    if (pastDays.length === 0 || pastDays[pastDays.length - 1].date !== row.date) {
      pastDays.push({ date: row.date, rows: [] });
    }
    pastDays[pastDays.length - 1].rows.push(row);
  }
  return { pastRows, laterRows, pastDays };
}

/**
 * The sub-header of one EARLIER day.
 *
 * @param {{date: *, rows: Array<object>}} day a past day group
 * @returns {*} the first row's day label, else the date
 */
export function pastDayHeading(day) {
  return day.rows[0].dayLabel ?? day.date;
}

/**
 * The Load row's state.
 *
 * @param {object} props the section's resolved props
 * @returns {{loadable: boolean, loading: boolean}} whether the Load row shows, and whether it is disabled
 */
export function loadRowState({ canLoadOlder, onLoadOlderDay, olderDayLabel, olderDayLoadingLabel }) {
  return {
    loadable: Boolean(canLoadOlder && onLoadOlderDay && olderDayLabel),
    loading: Boolean(olderDayLoadingLabel),
  };
}

/**
 * The quiet line that stands in the Load row's place when the last older day returned no rows.
 *
 * @param {?string} emptyOlderDayLabel the day
 * @returns {?string} the line, or null
 */
export function noStoredLineFor(emptyOlderDayLabel) {
  return emptyOlderDayLabel ? noStoredForecast(emptyOlderDayLabel) : null;
}

/**
 * Whether the EARLIER header is drawn.
 *
 * @param {number} pastCount how many past rows
 * @param {boolean} loadable whether the Load row shows
 * @param {?string} noStoredLine the no-stored-forecast line
 * @returns {boolean} true when any of the three holds
 */
export function showEarlierHeader(pastCount, loadable, noStoredLine) {
  return pastCount > 0 || loadable || Boolean(noStoredLine);
}

/**
 * The drive-tier line over the verdict words: printed short, spoken long.
 *
 * @param {?Map<string, object>} verdicts row id to verdict
 * @returns {?{printed: string, spoken: string}} the two strings, or null when the scope says nothing
 */
export function verdictScopeLines(verdicts) {
  const scope = verdictsScope(verdicts);
  if (!verdictScopeText(scope)) return null;
  return {
    printed: `Verdicts ${verdictScopeText(scope)}`,
    spoken: `Verdicts ${verdictScopeSpoken(scope)}`,
  };
}

/**
 * The later (flat list) row's night flag and verdict.
 *
 * @param {object} row an event row
 * @param {?Map<string, object>} verdicts row id to verdict
 * @returns {{night: boolean, verdict: ?object}} night rows carry no verdict
 */
export function laterRowView(row, verdicts) {
  const night = isNightRow(row);
  const verdict = night ? null : (verdicts?.get(row.id) ?? null);
  return { night, verdict };
}

/**
 * Which cell a later row draws where its verdict goes.
 *
 * @param {object} row an event row
 * @param {boolean} night whether it is a night row
 * @param {?object} verdict its verdict
 * @param {boolean} shaped whether the body was shaped by the reader's picks
 * @returns {('best'|'none'|'dash'|'hw'|'verdict')} the cell kind
 */
export function laterCellKind(row, night, verdict, shaped) {
  if (night) {
    if (row.scored && row.bestRating != null) return 'best';
    return shaped ? 'none' : 'dash';
  }
  if (row.kind === EVENT_KIND.HW) return 'hw';
  return verdict ? 'verdict' : 'dash';
}

/**
 * The colour of a night row's best-of-night dot: the aurora ramp for aurora, the score ramp otherwise.
 *
 * @param {object} row a scored night row
 * @param {{hex: Function}} ramp the theme's score ramp (`rampFor(theme)`)
 * @returns {string} a hex colour
 */
export function bestDotHex(row, ramp) {
  return row.kind === EVENT_KIND.AURORA ? auroraRampHex(row.bestRating) : ramp.hex(row.bestRating);
}

/**
 * The word for a verdict tier.
 *
 * @param {string} tier the verdict tier
 * @returns {string} its label, or the awaiting label for an unknown tier
 */
export function verdictWord(tier) {
  return VERDICT_LABEL[tier] || VERDICT_LABEL.AWAITING;
}

/**
 * Whether a later row is the High-water row (it carries a spoken ", big seas").
 *
 * @param {object} row an event row
 * @returns {boolean} true for HW
 */
export function isHighWaterRow(row) {
  return row.kind === EVENT_KIND.HW;
}

/**
 * The ranked-spot list door's label.
 *
 * @param {{count: number}} listDoor the door
 * @returns {string} {@code See all N spot(s)}, or {@code Open the list} for none
 */
export function listDoorLabel(listDoor) {
  return listDoor.count > 0
    ? `See all ${listDoor.count} ${listDoor.count === 1 ? 'spot' : 'spots'}`
    : 'Open the list';
}
