/**
 * The one definition of "phone layout", by the window's shape and never by the device (no user-agent checks):
 * narrower than 640px, or upright and narrower than 760px (a folding phone open upright, about 669px wide, lays out as a
 * phone). Sideways, 640px and up is not a phone, as before.
 *
 * These strings are written out wherever a media query is needed: in `index.css`, `map.css` and `planPage.css`, and as the
 * `phone:` and `not-phone:` Tailwind variants in `index.css`. CSS cannot import them (`@custom-media` only resolves in
 * Tailwind's optimising pass, which `vite dev` does not run), so `src/test/phoneLayout.guard.test.js` holds every copy
 * to these. See docs/engineering/foldable-layout-plan.md §2.
 */

/** Matches a window that draws the phone layout. */
export const PHONE_QUERY = '(max-width: 639px), (orientation: portrait) and (max-width: 759px)';

/** The complement of {@link PHONE_QUERY} for whole CSS px widths. */
export const NOT_PHONE_QUERY = '(min-width: 760px), (min-width: 640px) and (orientation: landscape)';

/** The part of {@link PHONE_QUERY} from 640px up: upright windows 640 to 759px wide (a folding phone held open). */
export const UPRIGHT_WIDE_PHONE_QUERY = '(orientation: portrait) and (min-width: 640px) and (max-width: 759px)';

/**
 * The phone layout's split: upright and at least 600px wide, where the place sheet's first view is the lower half of the
 * window (`--fold-y`). `utils/sheetShape.js` states the same figures for scripts.
 */
export const SPLIT_SHEET_QUERY = '(orientation: portrait) and (min-width: 600px) and (max-width: 759px)';

/**
 * The compact shape: the phone layout under 620px tall and not split (a closed folding phone, a small phone, two apps
 * up), where the place card's first view is cut to what a reader decides by and the map's header is one line while a
 * place is open. `utils/sheetShape.js` states the same figures for scripts.
 */
export const COMPACT_QUERY = '(max-width: 599px) and (max-height: 619px), (min-width: 600px) and (max-width: 639px) and (max-height: 619px) and (orientation: landscape)';

/**
 * The book: a short landscape window 900 to 1100px wide (a folding phone held open sideways), where the place panel is
 * the right half of the window (`--fold-x`).
 */
export const BOOK_QUERY = '(orientation: landscape) and (min-width: 900px) and (max-width: 1100px) and (min-height: 500px) and (max-height: 699px)';

/** The tablet band: not a phone, and narrower than 1024px. */
export const TABLET_QUERY = '(min-width: 760px) and (max-width: 1023px), (min-width: 640px) and (max-width: 1023px) and (orientation: landscape)';
