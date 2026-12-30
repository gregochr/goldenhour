/**
 * The window shapes the place card is drawn by, pure and DOM-free (docs/engineering/foldable-layout-plan.md §3 to §5).
 * The media queries in `utils/phoneLayout.js` state the same figures for the stylesheet; a test holds them together.
 * By shape, never by device.
 */

/** Whether a window of this size draws the phone layout. */
function isPhone(width, height) {
  return width < 640 || (height >= width && width < 760);
}

/**
 * The phone place sheet's shape: `'compact'` under 620px tall (F3 draws it), `'split'` upright and at least 600px wide
 * (the first view is the lower half), else `'plain'`. A window that is not a phone is `'plain'`.
 *
 * @param {number} width the window's width, px
 * @param {number} height the window's height, px
 * @returns {'split'|'compact'|'plain'}
 */
export function sheetShape(width, height) {
  if (!isPhone(width, height)) return 'plain';
  if (height >= width && width >= 600) return 'split';
  return height < 620 ? 'compact' : 'plain';
}

/**
 * Whether a window of this size is the book: not a phone, landscape, 900 to 1100px wide and 500 to 699px tall.
 *
 * @param {number} width the window's width, px
 * @param {number} height the window's height, px
 * @returns {boolean}
 */
export function isBookShape(width, height) {
  return !isPhone(width, height) && width > height && width >= 900 && width <= 1100 && height >= 500 && height <= 699;
}
