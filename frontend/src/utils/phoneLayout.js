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

/** The tablet band: not a phone, and narrower than 1024px. */
export const TABLET_QUERY = '(min-width: 760px) and (max-width: 1023px), (min-width: 640px) and (max-width: 1023px) and (orientation: landscape)';
