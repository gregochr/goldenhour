import { describe, it, expect, beforeAll } from 'vitest';
import * as barrel from '../utils/heatField.js';
import * as geometry from '../utils/heatGeometry.js';
import * as kernel from '../utils/heatFieldKernel.js';
import * as masks from '../utils/heatFieldMasks.js';
import * as contours from '../utils/heatFieldContours.js';
import * as draw from '../utils/heatFieldDraw.js';
import { rgb } from '../utils/scoreRamp.js';
import { installCanvasStub } from './heatFieldCanvasStub.js';
import { paletteFor } from '../utils/palette.js';
import { rampFor } from '../utils/scoreRamp.js';

const palette = paletteFor('dark');

/**
 * `heatField.js` is the public face of the heat field's four modules (code-quality plan, Phase 3):
 * every importer, and every test, reaches the field through it. This pins its API so a split can
 * never quietly drop a name, and the four wrappers that keep the long-standing six-argument
 * signatures.
 */

const stub = installCanvasStub((c) => ({ stroke: c.strokeStyle, fill: c.fillStyle }));

/** Every name `heatField.js` exported before it was split. */
const PUBLIC_API = [
  'BBOX', 'REACH_DESAT', 'REACH_FADE', 'aspect', 'bbox', 'centroid', 'clamp', 'contourLines', 'coverageGrid',
  'drawGeo', 'drawTiles', 'field', 'fit', 'land', 'latLngBounds', 'load', 'paint', 'paintOutline',
  'paintStandDown', 'paintUnknown', 'paintVeil', 'planOutsidePicks', 'proj', 'radiusFor', 'rgb',
  'unknownMask',
];

describe('heatField.js public API', () => {
  it('exports exactly the names it always did', () => {
    expect(Object.keys(barrel).sort()).toEqual([...PUBLIC_API].sort());
  });

  it('re-exports the moved definitions rather than copies of them', () => {
    expect(barrel.field).toBe(kernel.field);
    expect(barrel.paint).toBe(kernel.paint);
    expect(barrel.fit).toBe(kernel.fit);
    expect(barrel.load).toBe(kernel.load);
    expect(barrel.land).toBe(kernel.land);
    expect(barrel.proj).toBe(kernel.proj);
    expect(barrel.centroid).toBe(kernel.centroid);
    expect(barrel.unknownMask).toBe(masks.unknownMask);
    expect(barrel.contourLines).toBe(contours.contourLines);
    expect(barrel.planOutsidePicks).toBe(contours.planOutsidePicks);
    expect(barrel.paintVeil).toBe(contours.paintVeil);
    expect(barrel.paintOutline).toBe(contours.paintOutline);
    expect(barrel.drawTiles).toBe(draw.drawTiles);
    expect(barrel.radiusFor).toBe(draw.radiusFor);
    expect(barrel.REACH_FADE).toBe(draw.REACH_FADE);
    expect(barrel.REACH_DESAT).toBe(draw.REACH_DESAT);
    expect(barrel.rgb).toBe(rgb);
    expect(barrel.BBOX).toBe(geometry.BBOX);
    expect(barrel.clamp).toBe(geometry.clamp);
    expect(barrel.aspect).toBe(geometry.aspect);
    expect(barrel.bbox).toBe(geometry.bbox);
    expect(barrel.latLngBounds).toBe(geometry.latLngBounds);
  });

  it('keeps the six-argument signatures its callers use', () => {
    expect(barrel.paintUnknown).toHaveLength(6);
    expect(barrel.paintStandDown).toHaveLength(6);
    expect(barrel.coverageGrid).toHaveLength(6);
    expect(barrel.drawGeo).toHaveLength(6);
  });
});

describe('heatField.js wrappers', () => {
  const surface = () => document.createElement('canvas').getContext('2d');

  it('coverageGrid forwards its positional arguments as the area', () => {
    const pts = [{ x: 40, y: 40, rid: 'A' }];

    expect(barrel.coverageGrid(pts, 100, 80, 20, 4, 'A')).toEqual(
      contours.coverageOf(pts, {
        w: 100, h: 80, radius: 20, gp: 4,
      }, 'A'),
    );
  });

  it('paintUnknown paints the same calls as the layer it wraps', () => {
    const a = surface();
    const b = surface();
    const unrated = [{ x: 40, y: 20, rid: 'A' }];
    const rated = [{ x: 90, y: 20, rid: 'A', sc: 3 }];

    expect(barrel.paintUnknown(a, 100, 50, unrated, rated, { radius: 20, palette })).toBe(true);
    expect(masks.paintUnknownLayer({ ctx: b, w: 100, h: 50 }, unrated, rated, { radius: 20, palette })).toBe(true);

    const primitives = (ctx) => ctx.calls.map((c) => [c.name, c.args.filter((v) => typeof v !== 'object')]);
    expect(primitives(a)).toEqual(primitives(b));
    expect(a.calls.length).toBeGreaterThan(0);
  });

  it('paintStandDown paints the same calls as the layer it wraps', () => {
    const a = surface();
    const b = surface();
    const stood = [{ x: 40, y: 20, rid: 'A' }];

    expect(barrel.paintStandDown(a, 100, 50, stood, [], { radius: 20, palette })).toBe(true);
    expect(masks.paintStandDownLayer({ ctx: b, w: 100, h: 50 }, stood, [], { radius: 20, palette })).toBe(true);

    expect(a.calls.map((c) => c.name)).toEqual(b.calls.map((c) => c.name));
  });

  describe('drawGeo', () => {
    beforeAll(async () => { await barrel.load(); });

    it('hands its arguments to the host implementation, in order', () => {
      const spots = [{ lat: 54.5, lng: -2.5, r: [4, 1], rid: 'A' }];
      const a = document.createElement('canvas');
      const b = document.createElement('canvas');
      const opts = { radius: 30, palette, ramp: rampFor('dark').rgb };

      const pa = barrel.drawGeo(a, 200, 140, spots, 1, opts);
      const pb = draw.drawGeoOn({
        cv: b, w: 200, h: 140, spots, win: 1,
      }, opts);

      expect(typeof pa).toBe('function');
      expect(pa([-2.5, 54.5])).toEqual(pb([-2.5, 54.5]));
      const names = (cv) => stub.contexts.get(cv).calls.map((c) => c.name);
      expect(names(a)).toEqual(names(b));
    });

    it('declines for a null canvas, as it always did', () => {
      expect(barrel.drawGeo(null, 200, 140, [], 0)).toBeNull();
    });
  });
});
