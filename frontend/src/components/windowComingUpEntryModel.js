// The pure, React-free steps behind WindowComingUpEntry: what its served entry view turns into at the render edge
// (class lists, DOM ids, chip names, door kind, hand-off objects). Nothing here derives a verdict, a peak day, a tide
// label or a Pro state: every value is read from the entry `buildEntryView` served, and only placed or joined.

import { BIG_RANGE_PERCENTILE } from '../utils/comingUpFeed.js';

const TIDE_RUN_TYPES = ['spring-tide', 'king-tide'];

/**
 * True for a tide-run card: hosted by the run itself, or by a supermoon that absorbed it (the merged card still carries
 * the run's high-water rows, and its coincidence lines name the run's type).
 *
 * @param {object} entry a view from buildEntryView
 * @returns {boolean}
 */
export function isTideRunEntry(entry) {
  return TIDE_RUN_TYPES.includes(entry.type)
    || (entry.coincidence ?? []).some((line) => TIDE_RUN_TYPES.includes(line.type));
}

/**
 * The tide run's lead figure, `+1.9 m vs avg`, from the served {@code tide.delta}. A negative delta reads with a true
 * minus sign.
 *
 * @param {?{delta: number}} tide the served tide figures, or null
 * @returns {?string}
 */
export function tideDeltaText(tide) {
  if (!tide || typeof tide.delta !== 'number') return null;
  const sign = tide.delta > 0 ? '+' : tide.delta < 0 ? '−' : '';
  return `${sign}${Math.abs(tide.delta).toFixed(1)} m vs avg`;
}

/**
 * Whether the tide sparkline draws for this entry's served tide figures: its label already carries the range and the
 * `vs avg` delta, so when it draws the facts line does not lead with the delta a second time.
 *
 * @param {?{range: number, delta: number, phase: string}} tide
 * @returns {boolean}
 */
export function sparklineDrawn(tide) {
  return Boolean(tide) && typeof tide.range === 'number' && typeof tide.delta === 'number'
    && (tide.phase === 'HW' || tide.phase === 'LW');
}

/**
 * A DOM id stem from an entry id like `spring-tide:2026-10-09:2026-10-14`.
 *
 * @param {string} entryId
 * @returns {string}
 */
function domIdStem(entryId) {
  return entryId.replace(/[^A-Za-z0-9_-]/g, '-');
}

/**
 * The id of the panel the row controls.
 *
 * @param {string} entryId
 * @returns {string}
 */
export function entryPanelId(entryId) {
  return `${domIdStem(entryId)}-panel`;
}

/**
 * The id of the day-chip row's lead word, which names the chip group.
 *
 * @param {string} entryId
 * @returns {string}
 */
export function dayChipsLeadId(entryId) {
  return `${domIdStem(entryId)}-days-lead`;
}

/**
 * The entry's class list: the base, then forecast, fresh and watched modifiers in that order.
 *
 * @param {object} entry
 * @param {boolean} watched
 * @returns {string}
 */
export function entryClassName(entry, watched) {
  return [
    'wf-cu-ent',
    entry.isForecast ? 'wf-cu-ent-fc' : null,
    entry.isNew ? 'wf-cu-ent-fresh' : null,
    watched ? 'wf-cu-ent-watched' : null,
  ].filter(Boolean).join(' ');
}

/**
 * Which door a panel carries (a warning entry has no panel of its own: its card owns it): chips, the withheld note,
 * the quiet button, else a plain label.
 *
 * @param {object} entry
 * @returns {'chips'|'withheld'|'button'|'static'}
 */
export function doorKind(entry) {
  if (entry.dayChips) return 'chips';
  if (entry.actionWithheld) return 'withheld';
  return entry.interactive ? 'button' : 'static';
}

/**
 * Where a single-action entry's quiet button goes, dispatched on the served kind.
 *
 * @param {object} entry
 * @returns {?{to: 'plan', date: *}|?{to: 'map', handoff: object}} null for any other kind
 */
export function actionRoute(entry) {
  const { kind, date } = entry.action;
  if (kind === 'plan') return { to: 'plan', date };
  if (kind === 'coastal-spots') {
    return { to: 'map', handoff: { kind: 'further-ahead', filterAction: 'SEASCAPE', label: entry.title, date } };
  }
  if (kind === 'dark-sky-spots') {
    return { to: 'map', handoff: { kind: 'further-ahead', darkSky: true, label: entry.title, date } };
  }
  return null;
}

/**
 * Whether the facts block is drawn at all.
 *
 * @param {?string} delta the lead tide figure
 * @param {object} entry
 * @returns {boolean}
 */
export function hasFactsBlock(delta, entry) {
  return Boolean(delta) || sparklineDrawn(entry.tide) || entry.facts.length > 0 || entry.lightRowsWithheld === true;
}

/**
 * The text between two facts on the line (and between the lead tide figure and the first fact).
 *
 * @param {?string} delta
 * @param {number} index the fact's position
 * @returns {?string}
 */
export function factSeparator(delta, index) {
  return delta || index > 0 ? ' · ' : null;
}

/**
 * The one-line caption beside the chips: one note while any future day is dimmed, one while a shoulder is shown (a day
 * that has gone is dimmed too but is not news).
 *
 * @param {Array<object>} dayChips
 * @returns {string} empty when neither applies
 */
export function dayChipsNoteText(dayChips) {
  const anyDimmed = dayChips.filter((chip) => !chip.gone).some((chip) => !chip.live);
  const hasShoulder = dayChips.some((chip) => chip.shoulder);
  return [
    anyDimmed ? 'dimmed · no forecast yet' : null,
    hasShoulder ? 'outlined · just short of spring' : null,
  ].filter(Boolean).join(' — ');
}

/**
 * The lead word of the chip row. One chip is a one-day entry, so the lead is the bare door name.
 *
 * @param {string} doorNoun
 * @param {number} chipCount
 * @returns {string}
 */
export function dayChipsLeadText(doorNoun, chipCount) {
  return chipCount === 1 ? doorNoun : `${doorNoun} by day`;
}

/**
 * The handoff a live chip opens on the map. The kind decides only the subject filter: coastal sends the SEASCAPE type,
 * dark-sky the Bortle toggle, and plan (every spot) neither.
 *
 * @param {object} entry
 * @param {object} chip
 * @returns {object}
 */
export function dayChipHandoff(entry, chip) {
  return {
    kind: 'further-ahead',
    filterAction: entry.action.kind === 'coastal-spots' ? 'SEASCAPE' : null,
    darkSky: entry.action.kind === 'dark-sky-spots',
    // Names the day picked, so the crumb's headline says which day's map it is.
    label: `${entry.title} · ${chip.dateLabel}${chip.shoulder ? ' · just short of spring' : ''}`,
    date: chip.date,
  };
}

/**
 * The peak words in a chip's name. A merged entry names each served mark in order ("peak" as ", peak day" when it is the
 * last, so "peak" and the next mark stay contiguous as drawn); an unmerged one (marks null) keeps the served peak.
 *
 * @param {object} chip
 * @returns {string}
 */
function chipPeakWords(chip) {
  if (!chip.marks) return chip.peak ? ', peak day' : '';
  return chip.marks.map((m, i) => (m.label === 'peak' && i === chip.marks.length - 1
    ? ', peak day' : `, ${m.label}`)).join('');
}

/**
 * The served rank a chip shows: null for a shoulder (a near miss is not one of the run's days) and unless the whole run
 * serves percentiles.
 *
 * @param {object} chip
 * @param {?object} rangeScale
 * @returns {?number}
 */
export function chipPercentile(chip, rangeScale) {
  const served = chip.rangePercentile !== null && chip.rangePercentile !== undefined;
  return !chip.shoulder && Boolean(rangeScale?.hasPercentiles) && served ? chip.rangePercentile : null;
}

/**
 * Whether a chip serves a range.
 *
 * @param {object} chip
 * @returns {boolean}
 */
export function chipHasRange(chip) {
  return chip.rangeMetres !== null && chip.rangeMetres !== undefined;
}

/** A chip name's range words: `, 5.0 metre range, top 4 percent of the year`. */
function chipRangeText(chip, rangeScale) {
  if (!rangeScale || !chipHasRange(chip)) return '';
  const pct = chipPercentile(chip, rangeScale);
  const ranked = pct === null ? '' : `, top ${pct} percent of the year`;
  return `, ${chip.rangeMetres.toFixed(1)} metre range${ranked}`;
}

/**
 * A range column's tier, from served facts only: shoulder first (it overrides peak and big), then the server's peak flag,
 * then the served percentile.
 *
 * @param {object} chip
 * @param {?number} pct from {@link chipPercentile}
 * @returns {'shoulder'|'peak'|'big'|'rest'}
 */
export function rangeTier(chip, pct) {
  if (chip.shoulder) return 'shoulder';
  if (chip.rangePeak) return 'peak';
  return pct !== null && pct <= BIG_RANGE_PERCENTILE ? 'big' : 'rest';
}

/**
 * The tooltip on a range column: the metres, then how many times the average, or what a shoulder is.
 *
 * @param {object} chip
 * @param {?number} rangeAverage
 * @returns {string}
 */
export function rangeTooltip(chip, rangeAverage) {
  const multiple = rangeAverage !== null && rangeAverage !== undefined && rangeAverage > 0
    ? ` · ${(chip.rangeMetres / rangeAverage).toFixed(1)}× average` : '';
  return `${chip.rangeMetres.toFixed(1)} m range${chip.shoulder ? ' · just short of spring size' : multiple}`;
}

/**
 * A chip's accessible name (WCAG 2.5.3): it opens with the chip's visible run, in visible order. Today's chip says
 * Today; a marked chip with no month on screen follows its marks with the month.
 *
 * @param {object} chip
 * @param {string} noun the lowercased door noun
 * @param {?object} rangeScale the entry's served range scale, or null when the run draws no bars
 * @returns {string}
 */
export function dayChipName(chip, noun, rangeScale = null) {
  const full = chip.today ? chip.dateLabel.replace(/^\S+/, 'Today') : chip.dateLabel;
  const peak = chipPeakWords(chip);
  // A shoulder is named by what it is: it is not one of the run's days.
  const nearMiss = chip.shoulder ? ', just short of spring size' : '';
  const monthLate = Boolean(peak) && !chip.monthWord;
  const label = monthLate ? full.replace(/ \S+$/, '') : full;
  const month = monthLate ? `, ${chip.dateLabel.split(' ').pop()}` : '';
  const dated = `${label}${peak}${month}${chipRangeText(chip, rangeScale)}${nearMiss}`;
  if (chip.gone) return `${dated} — gone`;
  if (!chip.live) return `${dated} — no forecast yet`;
  return `Show ${noun} for ${dated}`;
}

/**
 * What a chip's peak attributes and third line read from. Unmerged: the served action date. Merged: only a served
 * `peak` mark, in that mark's family.
 *
 * @param {object} chip
 * @returns {{peakMark: ?object, isPeak: *, third: ?string}}
 */
export function dayChipPeak(chip) {
  const peakMark = chip.marks ? chip.marks.find((m) => m.label === 'peak') : null;
  const isPeak = chip.marks ? Boolean(peakMark) : chip.peak;
  const third = !chip.marks
    ? [chip.monthWord, chip.peak ? 'peak' : null].filter(Boolean).join(' · ') : null;
  return { peakMark, isPeak, third };
}

/**
 * Whether a chip draws its small third line.
 *
 * @param {object} chip
 * @param {?string} third from {@link dayChipPeak}
 * @returns {boolean}
 */
export function dayChipHasSub(chip, third) {
  return !chip.marks ? Boolean(third) : Boolean(chip.monthWord) || chip.marks.length > 0;
}
