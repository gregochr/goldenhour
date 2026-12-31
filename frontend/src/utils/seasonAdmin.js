/** Pure logic of Operations' Seasons panel (docs/engineering/place-highlights-plan.md S3). */
import { formatDate } from './intlFormat.js';
import { ukDateStr } from './mapDates.js';

export const MAX_SEASON_LABEL = 40;

/** The month names, January first. */
export const MONTHS = Array.from({ length: 12 }, (_, i) => (
  formatDate(new Date(Date.UTC(2001, i, 1)), 'en-GB', { month: 'long', timeZone: 'UTC' })
));

/** Days a month has in an ordinary year: a usual date must exist every year, so 29 February is not offered. */
const DAYS_IN_MONTH = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

/** How many days the 1-based month has. */
export const daysIn = (month) => DAYS_IN_MONTH[month - 1];

const two = (n) => String(n).padStart(2, '0');

/** An `MM-dd` from a 1-based month and day, the day pulled back into the month. */
export function monthDay(month, day) {
  return `${two(month)}-${two(Math.min(day, daysIn(month)))}`;
}

/** An `MM-dd`'s numbers. */
export function partsOf(value) {
  const [month, day] = value.split('-').map(Number);
  return { month, day };
}

/** A stored ISO date in words, "4 April 2026". */
export function dateInWords(iso) {
  return formatDate(new Date(`${iso}T12:00:00Z`), 'en-GB', {
    day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC',
  });
}

/** Today's UK date on the real clock: Operations does not follow Rewind. */
export const todayIso = () => ukDateStr(new Date());

/** A report counts only in its own year (the server ignores any other). */
export function reportThisYear(iso, today = todayIso()) {
  return iso && iso.slice(0, 4) === today.slice(0, 4) ? iso : null;
}

/** The form's starting values for a row, or for a new season. */
export function formValues(season) {
  return {
    label: season?.label ?? '',
    icon: season?.icon ?? 'flower',
    startDay: season?.startDay ?? '04-01',
    endDay: season?.endDay ?? '04-30',
    outOn: season?.outOn ?? '',
    overOn: season?.overOn ?? '',
    enabled: season?.enabled ?? true,
  };
}

/** The request body of a form, or of a row with some values changed. */
export function seasonBody(values) {
  return {
    label: values.label.trim(),
    icon: values.icon,
    startDay: values.startDay,
    endDay: values.endDay,
    outOn: values.outOn || null,
    overOn: values.overOn || null,
    enabled: values.enabled,
  };
}

/** Why the form cannot be saved, or ''. */
export function formError(values) {
  if (!values.label.trim()) return 'Give the season a name.';
  if (values.startDay > values.endDay) {
    return 'The first day must not come after the last: a season cannot run over New Year.';
  }
  return '';
}

/** The plain words for a refused delete while places still have the season. */
export function deleteRefused(label, placeCount) {
  const places = placeCount === 1 ? '1 place has' : `${placeCount > 0 ? placeCount : 'Some'} places have`;
  return `${label} can't be deleted while ${places} it. Untick it on those places first, or switch it off instead.`;
}
