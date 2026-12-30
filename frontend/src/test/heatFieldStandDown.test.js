import { describe, it, expect } from 'vitest';
import { bbox, load } from '../utils/heatField.js';
import { STOOD_FIELD_SCORE } from '../utils/heatSpots.js';
import { rampFor } from '../utils/scoreRamp.js';
import { installCanvasStub } from './heatFieldCanvasStub.js';
import { drawGeo, drawTiles } from './heatHost.js';

/**
 * Ruled-out places carry no hatch (stood-down-is-poor-plan.md §3 C1): they are coloured at 1 star
 * ({@code stoodField}), and the "not rated yet" hatch, the only hatch left, yields to them as it does to rated places,
 * in all three mask calls: the tile host, the geo host's within tier and its beyond tier. The context is a local
 * recording stub (jsdom has no 2d context).
 */

const UNKNOWN_INK = 'rgba(237, 242, 247,.18)';

const stub = installCanvasStub((c) => ({ strokeStyle: c.strokeStyle, fillStyle: c.fillStyle }));

function canvasWithContext(w = 300, h = 200) {
  const cv = document.createElement('canvas');
  cv.width = w;
  cv.height = h;
  return { cv, ctx: cv.getContext('2d') };
}

/** The peak value of each mask the hatch built (the alpha channel of its `putImageData`), in paint order. */
const hatchMaskPeaks = () => stub.allContexts.flatMap((c) => c.calls)
  .filter((c) => c.name === 'putImageData')
  .map((c) => c.args[0])
  .map((img) => Math.max(...Array.from({ length: img.width * img.height }, (_, i) => img.data[i * 4 + 3])));

const hatched = () => stub.allContexts.flatMap((c) => c.calls)
  .some((c) => c.name === 'stroke' && c.strokeStyle === UNKNOWN_INK);

const fakeMap = (w, h) => ({
  getSize: () => ({ x: w, y: h }),
  latLngToContainerPoint: ([lat, lng]) => ({ x: (lng + 3) * 100, y: (56 - lat) * 100 }),
});

describe('drawTiles: the unrated hatch yields to ruled-out places', () => {
  const HERE = { lat: 54.5, lng: -2.5, r: [0], rid: 'north' };
  const FAR = { lat: 54.5, lng: -0.5, r: [0], rid: 'north' };
  const OPTS = { radius: 40, grid: 6 };

  it('draws no hatch where the unrated place is also ruled out', () => {
    drawTiles(canvasWithContext().cv, fakeMap(300, 200), [], 0, { ...OPTS, unrated: [HERE], stoodField: [HERE] });
    expect(Math.max(0, ...hatchMaskPeaks())).toBeLessThan(255);
  });

  it('still hatches the unrated ground beside ruled-out ground, on its own ground only', () => {
    drawTiles(canvasWithContext().cv, fakeMap(300, 200), [], 0, { ...OPTS, unrated: [FAR], stoodField: [HERE] });
    expect(Math.max(...hatchMaskPeaks())).toBe(255);
  });

  it('colours a wholly ruled-out window at 1 star with no hatch at all', () => {
    const scoreOpts = { ...OPTS, ramp: rampFor('dark').rgb };
    const painted = drawTiles(canvasWithContext().cv, fakeMap(300, 200), [], 0, { ...scoreOpts, stoodField: [HERE] });
    const at = fakeMap(300, 200).latLngToContainerPoint([HERE.lat, HERE.lng]);
    const k = (Math.round(at.y / painted.gp) * painted.cols + Math.round(at.x / painted.gp)) * 4;
    const rgb = [painted.img.data[k], painted.img.data[k + 1], painted.img.data[k + 2]];
    const target = rampFor('dark').rgb(STOOD_FIELD_SCORE);
    rgb.forEach((v, i) => expect(Math.abs(v - target[i])).toBeLessThanOrEqual(2));
    expect(hatched()).toBe(false);
  });
});

describe('drawGeo: the unrated hatch yields to ruled-out places in both tiers', () => {
  const HERE = { lat: 54.5, lng: -2.5, r: [0], rid: 'north', id: 1 };
  const ELSEWHERE = { lat: 55.4, lng: -1.4, r: [0], rid: 'north', id: 2 };
  const FIT = bbox([HERE, ELSEWHERE]);

  beforeEach(async () => {
    await load();
  });

  const peak = (opts) => {
    stub.allContexts.length = 0;
    drawGeo(canvasWithContext(200, 140).cv, 200, 140, [], 0, { fit: FIT, radius: 20, ...opts });
    return hatchMaskPeaks();
  };

  it('within the tier', () => {
    expect(Math.max(...peak({ unrated: [HERE] }))).toBe(255);
    expect(Math.max(0, ...peak({ unrated: [HERE], stoodField: [HERE] }))).toBeLessThan(255);
    expect(Math.max(...peak({ unrated: [HERE], stoodField: [ELSEWHERE] }))).toBe(255);
  });

  it('beyond the tier, against ruled-out places beyond it and within it', () => {
    const beyond = (extra = {}) => ({ points: [], unrated: [HERE], ...extra });
    expect(Math.max(...peak({ beyond: beyond() }))).toBe(255);
    expect(Math.max(0, ...peak({ beyond: beyond({ stoodField: [HERE] }) }))).toBeLessThan(255);
    expect(Math.max(0, ...peak({ beyond: beyond(), stoodField: [HERE] }))).toBeLessThan(255);
  });
});
