/**
 * What the pieces of the warnings panel share: the button look, and how a served instant is written.
 */

export const BUTTON_CLASS = 'rounded border border-edge px-3 py-1.5 text-sm text-ink hover:border-on '
  + 'focus-visible:outline-2 focus-visible:outline-focus disabled:opacity-50 max-[639px]:min-h-11';

/**
 * An ISO instant as a UK date and time for the operator, or null when absent (the caller draws the dash). Display
 * only: it reads nothing from the clock.
 */
export function formatInstant(iso) {
  if (!iso) return null;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString('en-GB', {
    timeZone: 'Europe/London', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit',
  });
}
