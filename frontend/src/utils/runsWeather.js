/**
 * Pure view-model helpers for the Runs Weather calls view (open-meteo-savings-plan U2). The server works out every
 * figure ({@code GET /api/admin/runs/weather-calls}); what lives here is wording: number text, the chart groups'
 * names and colours, and the notes a day carries. Days are UTC days; times are shown on the UK clock.
 */
import { formatClockUk } from './runsView.js';

/** The ranges the server offers, in days, and the one it opens on. */
export const WEATHER_RANGES = [14, 30, 60];
export const DEFAULT_WEATHER_RANGE = 30;

/**
 * The five chart groups the server serves, bottom of the stack first, with their names and literal colour classes
 * (Tailwind scans for whole strings).
 */
export const WEATHER_GROUPS = [
  { key: 'overnight', label: 'Overnight cycle', fill: 'fill-run-overnight', swatch: 'bg-run-overnight' },
  { key: 'afternoon', label: 'Afternoon cycle', fill: 'fill-run-afternoon', swatch: 'bg-run-afternoon' },
  { key: 'evening', label: 'Evening cycle', fill: 'fill-run-evening', swatch: 'bg-run-evening' },
  { key: 'night_snow_wildlife', label: 'Night, snow and wildlife', fill: 'fill-run-ask', swatch: 'bg-run-ask' },
  { key: 'other', label: 'Other', fill: 'fill-run-other', swatch: 'bg-run-other' },
];

const WHOLE = new Intl.NumberFormat('en-GB', { maximumFractionDigits: 0 });

/** A served count of calls as "9,353", or an em dash when there is none. */
export function formatCalls(value) {
  return value == null ? '—' : WHOLE.format(value);
}

/** A served share (0 to 1) as "28%", "under 1%" for a small one, or an em dash when there is none. */
export function formatShare(share) {
  if (share == null) return '—';
  if (share === 0) return '0%';
  return share < 0.005 ? 'under 1%' : `${Math.round(share * 100)}%`;
}

/**
 * What a day of the chart and table says beside its figures.
 *
 * @param {object} day a served {@code daily} entry
 * @param {object} args
 * @param {boolean} args.isToday whether it is the last day served
 * @param {number} args.dailyLimit the served daily allowance
 * @returns {string[]} the notes, possibly none
 */
export function dayNotes(day, { isToday, dailyLimit }) {
  const notes = [];
  if (isToday) notes.push('today, part day');
  else if (day.partial) notes.push('first day counted, part day');
  if (day.limitReachedAt) notes.push(`limit reached ${formatClockUk(day.limitReachedAt)} UK time`);
  else if (day.total != null && day.total > dailyLimit) {
    notes.push(`above ${formatCalls(dailyLimit)}, no call refused`);
  }
  return notes;
}

/** A counted day's groups as "Overnight cycle 2,780 · Other 40", leaving out groups that made none. */
export function dayBreakdown(day) {
  return WEATHER_GROUPS.filter((group) => day.groups?.[group.key] > 0)
    .map((group) => `${group.label} ${formatCalls(day.groups[group.key])}`)
    .join(' · ');
}
