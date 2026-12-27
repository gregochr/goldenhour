/**
 * Shared, memoised {@link Intl.DateTimeFormat} instances for the dates a reader sees.
 *
 * <p>Every {@code toLocaleDateString / toLocaleTimeString / toLocaleString} call with options builds a new formatter
 * (~48 µs against ~0.5 µs for a cached one), which a throttled phone pays for hundreds of times on load. Callers pass
 * inline option literals, so the memo is keyed by the options' CONTENT, never their identity.
 *
 * <p>Two differences from {@code toLocale*} are handled here so output stays identical:
 * <ul>
 *   <li>{@code format()} throws on an invalid date; {@code toLocale*} returns {@code 'Invalid Date'}.</li>
 *   <li>The {@code toLocale*} methods add default fields the constructor does not, but only when the options name none
 *       of their own kind. Pass option sets that name the fields to render: date fields where
 *       {@code toLocaleDateString} was used, time fields where {@code toLocaleTimeString} was, and either for
 *       {@code toLocaleString}.</li>
 * </ul>
 *
 * <p>Always pass {@code timeZone}: a cached formatter without one keeps the zone it was built in.
 */

/** The memo's ceiling: the app has about a dozen option sets, so reaching this means something is wrong. */
const MAX_FORMATTERS = 64;

const formatters = new Map();

/**
 * The formatter for a locale and option set, built once.
 *
 * @param {string} locale
 * @param {Intl.DateTimeFormatOptions} options
 * @returns {Intl.DateTimeFormat}
 */
export function dateTimeFormat(locale, options) {
  const key = `${locale}${JSON.stringify(options)}`;
  let format = formatters.get(key);
  if (!format) {
    if (formatters.size >= MAX_FORMATTERS) formatters.clear();
    format = new Intl.DateTimeFormat(locale, options);
    formatters.set(key, format);
  }
  return format;
}

/**
 * {@code date.toLocale*(locale, options)} through a cached formatter.
 *
 * @param {Date} date
 * @param {string} locale
 * @param {Intl.DateTimeFormatOptions} options see the module notes on which fields must be named
 * @returns {string} the formatted text, or {@code 'Invalid Date'}
 */
export function formatDate(date, locale, options) {
  if (Number.isNaN(date.getTime())) return 'Invalid Date';
  return dateTimeFormat(locale, options).format(date);
}
