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
    expect(SHEET_FIRST_VIEW_MIN).toBe(300);
    expect(sheetCover(454, 74)).toBe(74 + 300);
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

describe('newlyCovered', () => {
  const at = (y, before, after, x = 100) => newlyCovered({
    x, y, width: 390, height: 700, before, after,
  });

  it('is true only for a place the growth itself has just covered', () => {
    expect(at(300, 300, 450)).toBe(true);
    expect(at(600, 300, 450)).toBe(false); // already under before
    expect(at(100, 300, 450)).toBe(false); // still clear
  });

  it('is false for a place off either side of the frame: the reader put it there', () => {
    expect(at(300, 300, 450, -1)).toBe(false);
    expect(at(300, 300, 450, 391)).toBe(false);
    expect(at(300, 300, 450, 0)).toBe(true);
    expect(at(300, 300, 450, 390)).toBe(true);
  });

  it('is false for a sheet that shrank or did not move', () => {
    expect(at(300, 450, 300)).toBe(false);
    expect(at(300, 450, 450)).toBe(false);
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
