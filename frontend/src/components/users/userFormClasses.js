/**
 * The class lists the admin Users screen's form controls share (the edit and add panels). Defined once and
 * applied at several sites, so the scan in `formFieldFocusRules.test.js` reads them here.
 */

/** A text input. */
export const inputClass = 'w-full bg-chip border border-edge rounded px-3 py-1.5 text-sm text-ink placeholder-ink-3 focus:outline-hidden focus:ring-1 focus:ring-focus max-[639px]:min-h-11';

/** A field label. */
export const labelClass = 'block text-xs text-ink-2 mb-1';

/** A select. */
export const selectClass = 'w-full bg-chip border border-edge rounded px-3 py-1.5 text-sm text-ink focus:outline-hidden focus:ring-1 focus:ring-focus max-[639px]:min-h-11';

/** A text button that reads as a link (Edit, Clear filters, Cancel). */
export const textButtonClass = 'text-sm text-ink-2 hover:text-ink rounded-sm px-1 py-0.5 focus-visible:outline-2 focus-visible:outline-focus cursor-pointer max-[639px]:min-h-11';

/** The sentence-case label that heads a panel section. */
export const sectionLabelClass = 'text-kicker text-ink-3 font-semibold';

/** A button that stays focusable while its request is out ({@code aria-disabled}, not {@code disabled}). */
export const busyClasses = 'aria-disabled:opacity-50 aria-disabled:cursor-default';
