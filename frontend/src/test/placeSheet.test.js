/**
 * `utils/placeSheet.js`: the phone place sheet's geometry (one-place-card-plan.md section 4). A wrong answer here is a
 * selected place left under the sheet, or a map that pans when the place was already in view.
 */
import { describe, it, expect } from 'vitest';
import {
  SHEET_DRAG_PX, SHEET_FIRST_VIEW_MIN, SHEET_FIRST_VIEW_SHARE, dragIntent, newlyCovered, placeSheetPan, sheetCover,
} from '../utils/placeSheet.js';

describe('sheetCover', () => {
  it('is the peek bar plus the measured first view when a sheet is up', () => {
    expect(sheetCover(700, 74, 300)).toBe(374);
  });

  it('estimates the first view at its cap before there is a sheet to measure', () => {
    expect(SHEET_FIRST_VIEW_SHARE).toBe(0.55);
    expect(sheetCover(700, 74)).toBe(74 + 385);
    expect(sheetCover(700, 74, 0)).toBe(459);
  });

  it('keeps the cap\'s floor on a short frame', () => {
    expect(SHEET_FIRST_VIEW_MIN).toBe(340);
    expect(sheetCover(454, 74)).toBe(74 + 340);
  });

  it('is nothing for a frame with no height', () => {
    expect(sheetCover(0, 74, 300)).toBe(0);
    expect(sheetCover(undefined, 74)).toBe(0);
  });
});

describe('placeSheetPan', () => {
  const size = { x: 390, y: 700 };
  // The clear area: x 26..364, y from the chrome's lower edge (60) + 26 = 86 to 700 - 400 - 26 = 274.
  const pan = (point) => placeSheetPan({
    point, size, cover: 400, top: 60,
  });

  it('leaves a place already clear of the sheet and the chrome where it is', () => {
    expect(pan({ x: 26, y: 86 })).toBeNull();
    expect(pan({ x: 364, y: 274 })).toBeNull();
  });

  it('brings a place under the sheet to the middle of the clear area, keeping its column', () => {
    expect(pan({ x: 100, y: 600 })).toEqual([0, 600 - 180]);
  });

  it('centres a place off the side, and lifts one above the chrome', () => {
    expect(pan({ x: 500, y: 180 })).toEqual([500 - 195, 0]);
    expect(pan({ x: 100, y: 10 })).toEqual([0, 10 - 180]);
  });

  it('puts the place just above the sheet, never under it, when no clear area is left', () => {
    // bottom = 700 - 640 - 26 = 34, under the chrome's own 86: both edges are 34.
    expect(placeSheetPan({
      point: { x: 100, y: 600 }, size, cover: 640, top: 60,
    })).toEqual([0, 600 - 34]);
  });

  it('takes no top chrome when none is measured', () => {
    expect(placeSheetPan({ point: { x: 100, y: 26 }, size, cover: 400 })).toBeNull();
    expect(placeSheetPan({ point: { x: 100, y: 25 }, size, cover: 400 })).not.toBeNull();
  });
});

describe('placeSheetPan at the edges of the clear area', () => {
  const size = { x: 390, y: 700 };
  const pan = (point) => placeSheetPan({
    point, size, cover: 400, top: 60,
  });

  it.each([
    ['off the left', { x: 10, y: 180 }, [10 - 195, 0]],
    ['just off the right', { x: 380, y: 180 }, [380 - 195, 0]],
    ['under the sheet on the left edge', { x: 26, y: 600 }, [0, 420]],
    ['under the sheet on the right edge', { x: 364, y: 600 }, [0, 420]],
    ['under the sheet and off the left', { x: 10, y: 600 }, [10 - 195, 420]],
  ])('pans a place %s', (_name, point, offset) => {
    expect(pan(point)).toEqual(offset);
  });
});

describe('newlyCovered at the edges of the frame', () => {
  const at = (x, y, cover) => ({
    x, y, width: 390, height: 700, cover,
  });

  it.each([
    ['was off the left before', at(-1, 300, 300), at(100, 300, 450), false],
    ['was off the right before', at(391, 300, 300), at(100, 300, 450), false],
    ['was on the right edge', at(390, 300, 300), at(100, 300, 450), true],
    ['was just clear of the old sheet', at(100, 374, 300), at(100, 374, 450), true],
    ['was already just under the old sheet', at(100, 400, 300), at(100, 400, 450), false],
    ['is now on the right edge', at(100, 300, 300), at(390, 300, 450), true],
    ['is exactly on the new clear line', at(100, 224, 300), at(100, 224, 450), false],
  ])('judges a place that %s', (_name, was, now, expected) => {
    expect(newlyCovered(was, now)).toBe(expected);
  });
});

describe('newlyCovered', () => {
  // A 700px frame under a 300px cover: a place is clear down to y = 374.
  const was = (y, extra = {}) => ({
    x: 100, y, width: 390, height: 700, cover: 300, ...extra,
  });
  const now = (y, extra = {}) => was(y, { cover: 450, ...extra });

  it('is true only for a place the growth itself has just covered', () => {
    expect(newlyCovered(was(300), now(300))).toBe(true);
    expect(newlyCovered(was(600), now(600))).toBe(false); // already under before
    expect(newlyCovered(was(100), now(100))).toBe(false); // still clear
  });

  it('judges before with the frame as it was, when the map shortens in the same commit', () => {
    // y = 360 was clear (374); against the new 650px frame the old cover would already have covered it (324).
    expect(newlyCovered(was(360), now(360, { height: 650, cover: 316 }))).toBe(true);
  });

  it('is true for a map that shortened under an unchanged sheet', () => {
    expect(newlyCovered(was(360), was(360, { height: 650 }))).toBe(true);
  });

  it('is false for a place off either side of the frame: the reader put it there', () => {
    expect(newlyCovered(was(300, { x: -1 }), now(300, { x: -1 }))).toBe(false);
    expect(newlyCovered(was(300, { x: 391 }), now(300, { x: 391 }))).toBe(false);
    expect(newlyCovered(was(300, { x: 0 }), now(300, { x: 0 }))).toBe(true);
    expect(newlyCovered(was(300), now(300, { x: 400 }))).toBe(false);
  });

  it('is false for a sheet that shrank or did not move', () => {
    expect(newlyCovered(was(300, { cover: 450 }), was(300))).toBe(false);
    expect(newlyCovered(now(300), now(300))).toBe(false);
  });
});
describe('dragIntent', () => {
  it('pulls open going up, closed going down, and ignores a press or a wobble', () => {
    expect(dragIntent(-SHEET_DRAG_PX)).toBe(true);
    expect(dragIntent(SHEET_DRAG_PX)).toBe(false);
    expect(dragIntent(0)).toBeNull();
    expect(dragIntent(SHEET_DRAG_PX - 1)).toBeNull();
    expect(dragIntent(1 - SHEET_DRAG_PX)).toBeNull();
  });
});

describe('placeSheetPan in a gap too small for the margins', () => {
  const size = { x: 382, y: 500 };

  it('centres the place between the top chrome and the sheet, and leaves it there', () => {
    // The chrome ends at 143 and the sheet starts at 166: 23px, less than the two margins.
    const args = { size, cover: 500 - 166, top: 143 };
    expect(placeSheetPan({ ...args, point: { x: 100, y: 140 } })).toEqual([0, 140 - 154.5]);
    expect(placeSheetPan({ ...args, point: { x: 100, y: 154.2 } })).toBeNull();
  });

  it('brings a place that is off to the side back to the middle', () => {
    expect(placeSheetPan({
      point: { x: 900, y: 154.5 }, size, cover: 334, top: 143,
    })).toEqual([900 - 191, 0]);
  });
});
