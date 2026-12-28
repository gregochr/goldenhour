/**
 * The phone's place sheet (one-place-card-plan.md section 4), pure and DOM-free: how tall its first view may be, where a
 * selected place must sit to stay visible above it, and what a drag on its grabber or head means.
 */

/** The first view's cap, as a share of the map frame's height (the stylesheet's `max-height` states the same figure). */
export const SHEET_FIRST_VIEW_SHARE = 0.55;

/** The cap's floor, px: on a short phone a 55% sheet would clip the go link and squeeze out the verdict row (the stylesheet states it too). */
export const SHEET_FIRST_VIEW_MIN = 340;

/** The split's floor, px, where the first view holds no weather warning (with one it is {@link SHEET_FIRST_VIEW_MIN}). */
export const SPLIT_FIRST_VIEW_MIN = 300;

/** How far a place keeps from the sheet's top, the frame's sides and the top chrome, px (its ring is 17px of radius). */
const CLEAR_MARGIN = 26;

/** A drag this far up or down on the grabber or head changes the view; shorter is a press. */
export const SHEET_DRAG_PX = 40;

/**
 * What a sheet of the first view's cap would cover of the frame's bottom, px: the estimate a door's fit uses before the
 * sheet exists to be measured.
 *
 * @param {number} frameHeight the map frame's height
 * @param {number} psh the peek bar's resting height, which the sheet stands on
 * @param {number} [measured] the first view's measured height, when a sheet is already up
 * @param {number} [splitHeight] the window's height when it is the split shape (`sheetShape`), whose first view reaches
 *        the middle of the window; 0 otherwise
 * @param {number} [splitFloor] that view's least height, where the card can be asked; the larger figure before it is drawn
 * @returns {number} px, or 0 for a frame with no height
 */
export function sheetCover(frameHeight, psh, measured = 0, splitHeight = 0, splitFloor = SHEET_FIRST_VIEW_MIN) {
  if (!(frameHeight > 0)) return 0;
  if (measured > 0) return psh + measured;
  if (splitHeight > 0) return Math.max(Math.round(splitHeight / 2), psh + splitFloor);
  return psh + Math.max(Math.round(frameHeight * SHEET_FIRST_VIEW_SHARE), SHEET_FIRST_VIEW_MIN);
}

/**
 * The pan that brings a selected place clear of the sheet, or none. The clear area is the frame below the top chrome and
 * above everything the sheet covers; a place already in it leaves the map where it is. When the frame is too short for
 * any clear area at all, the place goes just above the sheet, never under it. When there is a gap between the top chrome
 * and the sheet but too small for the usual margins, the place is centred in it.
 *
 * @param {object} args
 * @param {{x: number, y: number}} args.point the place's container pixel
 * @param {{x: number, y: number}} args.size the frame's size
 * @param {number} args.cover what the sheet and the peek bar cover of the frame's bottom, px
 * @param {number} [args.top] the top chrome's lower edge, px
 * @returns {?[number, number]} the offset for {@code map.panBy}, or null when the map should not move
 */
export function placeSheetPan({
  point, size, cover, top = 0,
}) {
  const left = CLEAR_MARGIN;
  const right = size.x - CLEAR_MARGIN;
  const bottom = size.y - cover - CLEAR_MARGIN;
  const across = point.x >= left && point.x <= right;
  const x = across ? point.x : size.x / 2;
  const floor = size.y - cover;
  if (top > 0 && floor > top && floor - top < 2 * CLEAR_MARGIN) {
    const middle = (top + floor) / 2;
    return across && Math.abs(point.y - middle) < 1 ? null : [point.x - x, point.y - middle];
  }
  const upper = Math.min(top + CLEAR_MARGIN, bottom);
  if (across && point.y >= upper && point.y <= bottom) return null;
  return [point.x - x, point.y - (upper + bottom) / 2];
}

/** Whether a place at {@code frame}'s position is on the frame and clear of what covers its bottom. */
function isClear({
  x, y, width, height, cover,
}) {
  return x >= 0 && x <= width && y <= height - cover - CLEAR_MARGIN;
}

/**
 * Whether a place that was clear of the sheet is now under it: the one case in which a place already on screen is panned
 * again (a warning or a score landing late, or the map shortening as the sheet grows). Each side is judged with its own
 * frame, so a place the reader had already panned off, to the side or behind the sheet, is left alone.
 *
 * @param {object} was the place's container pixel ({@code x}, {@code y}), the frame's {@code width} and {@code height}
 *        and the px {@code cover}ed at its bottom, as of the last measure
 * @param {object} now the same, as of this one
 * @returns {boolean}
 */
export function newlyCovered(was, now) {
  return isClear(was) && now.x >= 0 && now.x <= now.width && now.y > now.height - now.cover - CLEAR_MARGIN;
}

/**
 * What a finished drag asks for.
 *
 * @param {number} dy the pointer's travel down the screen, px (negative is up)
 * @returns {?boolean} true to show the full view, false the first view, null for a press or a short wobble
 */
export function dragIntent(dy) {
  if (dy <= -SHEET_DRAG_PX) return true;
  if (dy >= SHEET_DRAG_PX) return false;
  return null;
}
