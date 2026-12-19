import { describe, expect, it, vi } from 'vitest';

vi.mock('../utils/heatField.js', async (importOriginal) => {
  const real = await importOriginal();
  return { ...real, drawGeo: vi.fn() };
});

import { drawGeo } from '../utils/heatField.js';
import { POINT_SCORE_INDEX } from '../utils/heatSpots.js';
import { TIDE_STAND_DOWN_REASON } from '../utils/standDown.js';
import {
  beyondLayer,
  bloomLayer,
  buildFrame,
  drawThumb,
  firstPlacedKey,
  homeAnchor,
  outsideLayer,
  placeAllLabels,
  placeFrameLabels,
  regionAnchors,
  splitCardPlaces,
  thumbDrawOptions,
  withinLayers,
} from '../utils/heatThumbPaint.js';
import { PALETTE, paletteFor } from '../utils/palette.js';
import { rampFor } from '../utils/scoreRamp.js';

const DARK = paletteFor('dark');
const RAMP = rampFor('dark');

const CARD = { key: '2026-12-05:SUNRISE', date: '2026-12-05', verdict: 'GO', confidence: 'high' };
const REACH = new Map([
  [1, { driveMinutes: 10, driveStatus: 'OK' }],
  [2, { driveMinutes: 90, driveStatus: 'OK' }],
]);

describe('splitCardPlaces', () => {
  it('hands every list through whole when the tier is Any', () => {
    const points = [{ id: 1 }, { id: 2 }];
    const unrated = [{ id: 3 }];
    const stood = [{ id: 4, reason: 'FOG' }];
    const splits = splitCardPlaces(CARD, {
      pointSets: new Map([[CARD.key, points]]),
      stoodSets: new Map([[CARD.key, stood]]),
      fieldReachById: REACH,
      hatched: false,
      unrated,
    });
    expect(splits.points).toBe(points);
    expect(splits.unratedSplit.within).toBe(unrated);
    expect(splits.stoodSplit.within).toBe(stood);
    expect(splits.hasBeyond).toBe(false);
    expect(splits.beyondStoodField).toBeNull();
    expect(splits.hatched).toBe(false);
  });

  it('splits the point list by the drive tier and flags the beyond half', () => {
    const near = { id: 1 };
    const far = { id: 2 };
    const splits = splitCardPlaces({ ...CARD, reachLimitMinutes: 30, reachMeasured: true }, {
      pointSets: new Map([[CARD.key, [near, far]]]),
      stoodSets: new Map(),
      fieldReachById: REACH,
      hatched: false,
      unrated: null,
    });
    expect(splits.points).toEqual([near]);
    expect(splits.pointSplit.beyond).toEqual([far]);
    expect(splits.hasBeyond).toBe(true);
  });

  it('flags a beyond half that only the unrated list has', () => {
    const splits = splitCardPlaces({ ...CARD, reachLimitMinutes: 30, reachMeasured: true }, {
      pointSets: new Map(),
      stoodSets: new Map(),
      fieldReachById: REACH,
      hatched: false,
      unrated: [{ id: 1 }, { id: 2 }],
    });
    expect(splits.unratedSplit.within).toEqual([{ id: 1 }]);
    expect(splits.unratedSplit.beyond).toEqual([{ id: 2 }]);
    expect(splits.hasBeyond).toBe(true);
  });

  it('flags a beyond half that only the stood list has, and builds its weather-only field', () => {
    const tide = { id: 2, reason: TIDE_STAND_DOWN_REASON };
    const fog = { id: 5, reason: 'FOG' };
    const splits = splitCardPlaces({ ...CARD, reachLimitMinutes: 30, reachMeasured: true }, {
      pointSets: new Map(),
      stoodSets: new Map([[CARD.key, [{ id: 1, reason: 'FOG' }, tide, fog]]]),
      fieldReachById: new Map([...REACH, [5, { driveMinutes: 80, driveStatus: 'OK' }]]),
      hatched: false,
      unrated: null,
    });
    expect(splits.stoodSplit.beyond).toEqual([tide, fog]);
    expect(splits.beyondStoodField).toEqual([fog]);
    expect(splits.hasBeyond).toBe(true);
  });

  it('withholds the unrated list under a whole-plate hatch', () => {
    const splits = splitCardPlaces(CARD, {
      pointSets: new Map(), stoodSets: new Map(), fieldReachById: REACH, hatched: true, unrated: [{ id: 3 }],
    });
    expect(splits.hatched).toBe(true);
    expect(splits.unratedSplit.within).toBeNull();
  });

  it('withholds an empty or absent unrated list', () => {
    const base = {
      pointSets: new Map(), stoodSets: new Map(), fieldReachById: REACH, hatched: false,
    };
    expect(splitCardPlaces(CARD, { ...base, unrated: [] }).unratedSplit.within).toBeNull();
    expect(splitCardPlaces(CARD, { ...base, unrated: undefined }).unratedSplit.within).toBeNull();
  });

  it('withholds every per-place list on an away card but still takes its points', () => {
    const points = [{ id: 1 }];
    const splits = splitCardPlaces({ ...CARD, away: true }, {
      pointSets: new Map([[CARD.key, points]]),
      stoodSets: new Map([[CARD.key, [{ id: 4, reason: 'FOG' }]]]),
      fieldReachById: REACH,
      hatched: false,
      unrated: [{ id: 3 }],
    });
    expect(splits.points).toBe(points);
    expect(splits.unratedSplit.within).toBeNull();
    expect(splits.stoodSplit.within).toBeNull();
  });

  it('never splits an away card by the drive tier, even under a measured finite tier', () => {
    const points = [{ id: 1 }, { id: 2 }];
    const splits = splitCardPlaces({
      ...CARD, away: true, reachLimitMinutes: 30, reachMeasured: true,
    }, {
      pointSets: new Map([[CARD.key, points]]), stoodSets: new Map(), fieldReachById: REACH, hatched: false, unrated: null,
    });
    expect(splits.points).toBe(points);
    expect(splits.pointSplit.beyond).toEqual([]);
    expect(splits.hasBeyond).toBe(false);
  });

  it('takes an empty stood list as no stood ground', () => {
    const splits = splitCardPlaces(CARD, {
      pointSets: new Map(), stoodSets: new Map([[CARD.key, []]]), fieldReachById: REACH, hatched: false, unrated: null,
    });
    expect(splits.stoodSplit.within).toBeNull();
  });

  it('takes absent point and stood maps as empty', () => {
    const splits = splitCardPlaces(CARD, {
      pointSets: null, stoodSets: undefined, fieldReachById: REACH, hatched: false, unrated: null,
    });
    expect(splits.points).toEqual([]);
    expect(splits.stoodSplit.within).toBeNull();
  });
});

describe('withinLayers', () => {
  it('adds no key when every within list is empty or absent', () => {
    expect(withinLayers({ unratedSplit: { within: null }, stoodSplit: { within: [] } })).toEqual({});
  });

  it('adds the unrated ground alone when only it is present', () => {
    const unrated = [{ id: 1 }];
    expect(withinLayers({ unratedSplit: { within: unrated }, stoodSplit: { within: null } })).toEqual({ unrated });
  });

  it('adds the stood ground and a weather-only stood field when stood places are present', () => {
    const fog = { id: 1, reason: 'FOG' };
    const tide = { id: 2, reason: TIDE_STAND_DOWN_REASON };
    const stood = [fog, tide];
    expect(withinLayers({ unratedSplit: { within: [] }, stoodSplit: { within: stood } }))
      .toEqual({ stood, stoodField: [fog] });
  });
});

describe('beyondLayer', () => {
  it('is null when nothing is beyond', () => {
    expect(beyondLayer({ hasBeyond: false })).toBeNull();
  });

  it('carries only the beyond points when no other beyond list is present', () => {
    const far = [{ id: 2 }];
    expect(beyondLayer({
      hasBeyond: true,
      pointSplit: { beyond: far },
      unratedSplit: { beyond: [] },
      stoodSplit: { beyond: [] },
      beyondStoodField: null,
    })).toEqual({ beyond: { points: far } });
  });

  it('carries the unrated, stood and stood-field lists when each has a beyond half', () => {
    const far = [{ id: 2 }];
    const unrated = [{ id: 3 }];
    const stood = [{ id: 4 }];
    const field = [{ id: 4 }];
    expect(beyondLayer({
      hasBeyond: true,
      pointSplit: { beyond: far },
      unratedSplit: { beyond: unrated },
      stoodSplit: { beyond: stood },
      beyondStoodField: field,
    })).toEqual({
      beyond: {
        points: far, unrated, stood, stoodField: field,
      },
    });
  });
});

describe('outsideLayer', () => {
  const grounds = new Map([[CARD.key, { outside: ['o'], allowed: ['a'] }]]);

  it('carries both grounds and the 1px outline on a shaped body holding this window', () => {
    expect(outsideLayer(CARD, true, grounds)).toEqual({ outside: ['o'], allowed: ['a'], outlineWidth: 1 });
  });

  it('is null on an unshaped body', () => {
    expect(outsideLayer(CARD, false, grounds)).toBeNull();
  });

  it('is null on an away card', () => {
    expect(outsideLayer({ ...CARD, away: true }, true, grounds)).toBeNull();
  });

  it('is null when the window has no place states', () => {
    expect(outsideLayer(CARD, true, new Map())).toBeNull();
    expect(outsideLayer(CARD, true, null)).toBeNull();
  });
});

describe('bloomLayer', () => {
  it('carries the thumbnail bloom dials', () => {
    expect(bloomLayer(CARD, DARK)).toEqual({
      bloom: 1, bloomRGB: [255, 138, 66], bloomFrom: 3, bloomA: 155, bloomBlur: 0.9,
    });
  });

  it('is null for an UNRATED window', () => {
    expect(bloomLayer({ ...CARD, verdict: 'UNRATED' }, DARK)).toBeNull();
  });

  it('is null where the theme\'s palette carries no bloom, and subtractive ink in light', () => {
    expect(bloomLayer(CARD, { ...DARK, bloom: null })).toBeNull();
    expect(bloomLayer(CARD, PALETTE.light)).toEqual({
      bloom: 1, bloomRGB: [163, 58, 23], bloomComposite: 'multiply', bloomFrom: 3, bloomA: 255, bloomBlur: 0.9,
    });
  });

});

describe('thumbDrawOptions', () => {
  const splits = {
    hatched: true,
    pointSplit: { within: [], beyond: [] },
    unratedSplit: { within: [], beyond: [] },
    stoodSplit: { within: [], beyond: [] },
    hasBeyond: false,
  };
  const args = {
    cardWidth: 200, splits, todayStr: '2026-12-05', fitTo: { fit: 'x' }, shaped: false, groundSets: null,
    palette: DARK, ramp: RAMP,
  };

  it('scales the radius with the card width above the floor', () => {
    expect(thumbDrawOptions(CARD, args).radius).toBeCloseTo(31, 10);
  });

  it('holds the radius at its floor on a narrow card', () => {
    expect(thumbDrawOptions(CARD, { ...args, cardWidth: 50 }).radius).toBe(10);
  });

  it('carries the fixed dials, the hatch flag, the fit and the bloom through', () => {
    expect(thumbDrawOptions(CARD, args)).toEqual({
      palette: DARK, ramp: RAMP.rgb, localPeak: true,
      grid: 4, radius: expect.any(Number), blur: 2.4, line: 0.5, conf: 1, hatch: true, fit: { fit: 'x' },
      bloom: 1, bloomRGB: [255, 138, 66], bloomFrom: 3, bloomA: 155, bloomBlur: 0.9,
    });
  });

  it('carries the light theme\'s field alpha to the card, and leaves dark on the kernel default', () => {
    const light = thumbDrawOptions(CARD, { ...args, palette: paletteFor('light'), ramp: rampFor('light') });
    expect(light.alpha).toBe(paletteFor('light').fieldAlpha);
    expect(light.alpha).toBeGreaterThan(206);
    expect('alpha' in thumbDrawOptions(CARD, args)).toBe(false);
  });

  it('takes the confidence scalar from the served tier', () => {
    expect(thumbDrawOptions({ ...CARD, confidence: 'low' }, args).conf).toBe(0.5);
    expect(thumbDrawOptions({ ...CARD, confidence: 'medium' }, args).conf).toBe(0.82);
  });

  it('caps an UNRATED window at the low tier', () => {
    expect(thumbDrawOptions({ ...CARD, verdict: 'UNRATED' }, args).conf).toBe(0.5);
  });

  it('spreads the within, beyond, outside and bloom layers in that order after the hatch', () => {
    const rich = {
      ...splits,
      hatched: false,
      pointSplit: { within: [], beyond: [{ id: 2 }] },
      unratedSplit: { within: [{ id: 1 }], beyond: [] },
      stoodSplit: { within: [], beyond: [] },
      hasBeyond: true,
    };
    const options = thumbDrawOptions(CARD, {
      ...args, splits: rich, shaped: true, groundSets: new Map([[CARD.key, { outside: [1], allowed: [2] }]]),
    });
    expect(Object.keys(options)).toEqual([
      'palette', 'ramp', 'localPeak', 'grid', 'radius', 'blur', 'line', 'conf', 'hatch', 'unrated', 'beyond', 'fit',
      'outside', 'allowed', 'outlineWidth', 'bloom', 'bloomRGB', 'bloomFrom', 'bloomA', 'bloomBlur',
    ]);
  });
});

describe('drawThumb', () => {
  it('hands the kernel the canvas, the size, the within points, the score index and the options', () => {
    const projection = () => [0, 0];
    drawGeo.mockReturnValueOnce(projection);
    const canvas = { id: 'canvas' };
    const points = [{ id: 1 }];
    const splits = {
      hatched: false,
      points,
      pointSplit: { within: points, beyond: [] },
      unratedSplit: { within: null, beyond: [] },
      stoodSplit: { within: null, beyond: [] },
      hasBeyond: false,
    };
    const result = drawThumb(CARD, canvas, {
      cardWidth: 120, cardHeight: 100, splits, todayStr: '2026-12-05', fitTo: { fit: 'y' }, shaped: false, groundSets: null,
      palette: DARK, ramp: RAMP,
    });
    expect(result).toBe(projection);
    const call = drawGeo.mock.calls.at(-1);
    expect(call.slice(0, 5)).toEqual([canvas, 120, 100, points, POINT_SCORE_INDEX]);
    expect(call[5]).toMatchObject({ grid: 4, hatch: false, fit: { fit: 'y' }, palette: DARK, ramp: RAMP.rgb });
  });

  it('returns null when the kernel declines', () => {
    drawGeo.mockReturnValueOnce(null);
    const splits = {
      hatched: false,
      points: [],
      pointSplit: { within: [], beyond: [] },
      unratedSplit: { within: null, beyond: [] },
      stoodSplit: { within: null, beyond: [] },
      hasBeyond: false,
    };
    expect(drawThumb(CARD, {}, {
      cardWidth: 10, cardHeight: 10, splits, todayStr: '2026-12-05', fitTo: null, shaped: false, groundSets: null,
      palette: DARK, ramp: RAMP,
    })).toBeNull();
  });
});

describe('homeAnchor', () => {
  const project = ([lon, lat]) => [lon * 10, lat * 10];

  it('projects the home as longitude then latitude', () => {
    expect(homeAnchor(project, null, { lat: 5, lon: 2 })).toEqual([20, 50]);
  });

  it('is null under an away origin', () => {
    expect(homeAnchor(project, { name: 'away' }, { lat: 5, lon: 2 })).toBeNull();
  });

  it('is null with no home saved', () => {
    expect(homeAnchor(project, null, null)).toBeNull();
  });

  it('is null when the projection has no answer', () => {
    expect(homeAnchor(() => null, null, { lat: 5, lon: 2 })).toBeNull();
  });

  it('is null when either coordinate is not finite', () => {
    expect(homeAnchor(() => [NaN, 1], null, { lat: 5, lon: 2 })).toBeNull();
    expect(homeAnchor(() => [1, Infinity], null, { lat: 5, lon: 2 })).toBeNull();
  });
});

describe('regionAnchors', () => {
  const framed = [
    { rid: 'A', lng: 1, lat: 2 },
    { rid: 'A', lng: 3, lat: 4 },
    { rid: 'B', lng: 10, lat: 20 },
  ];
  const project = ([lng, lat]) => [lng * 2, lat * 2];

  it('anchors each scope region at the mean of its projected spots, in scope order', () => {
    expect(regionAnchors(project, framed, ['B', 'A'])).toEqual([
      { name: 'B', x: 20, y: 40 },
      { name: 'A', x: 4, y: 6 },
    ]);
  });

  it('skips a region with no framing spots', () => {
    expect(regionAnchors(project, framed, ['Z', 'A'])).toEqual([{ name: 'A', x: 4, y: 6 }]);
  });

  it('skips a region that projects off the plate', () => {
    expect(regionAnchors(([lng]) => (lng < 5 ? [NaN, 1] : [1, 1]), framed, ['A', 'B']))
      .toEqual([{ name: 'B', x: 1, y: 1 }]);
    expect(regionAnchors(([lng]) => (lng < 5 ? [1, NaN] : [1, 1]), framed, ['A', 'B']))
      .toEqual([{ name: 'B', x: 1, y: 1 }]);
  });

  it('is empty with no scope names', () => {
    expect(regionAnchors(project, framed, [])).toEqual([]);
  });
});

describe('buildFrame', () => {
  const base = {
    cardWidth: 300, cardHeight: 200, projection: ([lon, lat]) => [lon, lat], origin: null,
    homeCoords: { lat: 7, lon: 3 }, framed: [{ rid: 'A', lng: 4, lat: 5 }], scopeNames: ['A'],
  };

  it('carries the size, the home, the region anchors and the hot region', () => {
    expect(buildFrame({ ...CARD, hotRegionName: 'A' }, base)).toEqual({
      width: 300, height: 200, home: [3, 7], regions: [{ name: 'A', x: 4, y: 5 }], tiny: false, hot: 'A',
    });
  });

  it('has no hot region when the card names none', () => {
    expect(buildFrame(CARD, base).hot).toBeNull();
  });

  it('marks a frame narrower than the tiny-name width as tiny, and one at it as not', () => {
    expect(buildFrame(CARD, { ...base, cardWidth: 214 }).tiny).toBe(true);
    expect(buildFrame(CARD, { ...base, cardWidth: 215 }).tiny).toBe(false);
  });
});

describe('placeFrameLabels', () => {
  const frame = {
    width: 100, height: 100, home: [50, 50], regions: [{ name: 'A', x: 50, y: 50 }], tiny: false, hot: null,
  };
  const node = (w, h) => ({ offsetWidth: w, offsetHeight: h });

  it('places home first and nudges a region that would overlap it', () => {
    const nodes = new Map([['k::home', node(20, 10)], ['k::region::A', node(20, 10)]]);
    expect(placeFrameLabels('k', frame, nodes)).toEqual({
      frame,
      home: { x: 40, y: 45, w: 20, h: 10 },
      regions: new Map([['A', { x: 40, y: 32, w: 20, h: 10 }]]),
    });
  });

  it('places a region with no home on the frame', () => {
    const nodes = new Map([['k::region::A', node(20, 10)]]);
    const placement = placeFrameLabels('k', { ...frame, home: null }, nodes);
    expect(placement.home).toBeNull();
    expect(placement.regions.get('A')).toEqual({ x: 40, y: 45, w: 20, h: 10 });
  });

  it('leaves home unplaced when its node is absent or unmeasured', () => {
    expect(placeFrameLabels('k', frame, new Map()).home).toBeNull();
    expect(placeFrameLabels('k', frame, new Map([['k::home', node(0, 10)]])).home).toBeNull();
    expect(placeFrameLabels('k', frame, new Map([['k::home', node(20, 0)]])).home).toBeNull();
  });

  it('leaves a region unplaced when its node is absent or has a zero side', () => {
    expect(placeFrameLabels('k', frame, new Map()).regions.size).toBe(0);
    expect(placeFrameLabels('k', frame, new Map([['k::region::A', node(0, 10)]])).regions.size).toBe(0);
    expect(placeFrameLabels('k', frame, new Map([['k::region::A', node(20, 0)]])).regions.size).toBe(0);
  });

  it('does not place a home label for a frame with no home, though its node is measured', () => {
    const nodes = new Map([['k::home', node(20, 10)]]);
    expect(placeFrameLabels('k', { ...frame, home: null, regions: [] }, nodes).home).toBeNull();
  });

  it('still places a region after a home that could not fit', () => {
    const nodes = new Map([['k::home', node(200, 10)], ['k::region::A', node(20, 10)]]);
    const placement = placeFrameLabels('k', frame, nodes);
    expect(placement.home).toBeNull();
    expect(placement.regions.get('A')).toEqual({ x: 40, y: 45, w: 20, h: 10 });
  });

  it('drops a home that cannot fit inside the frame', () => {
    const nodes = new Map([['k::home', node(200, 10)]]);
    expect(placeFrameLabels('k', frame, nodes).home).toBeNull();
  });

  it('drops a region that cannot fit inside the frame', () => {
    const nodes = new Map([['k::region::A', node(200, 10)]]);
    expect(placeFrameLabels('k', { ...frame, home: null }, nodes).regions.size).toBe(0);
  });
});

describe('placeAllLabels', () => {
  it('is empty with no frames', () => {
    expect(placeAllLabels(new Map(), new Map())).toEqual(new Map());
  });

  it('places each frame under its own card key', () => {
    const a = {
      width: 100, height: 100, home: [50, 50], regions: [], tiny: false, hot: null,
    };
    const b = { ...a, home: [30, 60] };
    const nodes = new Map([
      ['a::home', { offsetWidth: 10, offsetHeight: 10 }],
      ['b::home', { offsetWidth: 10, offsetHeight: 10 }],
    ]);
    const placed = placeAllLabels(new Map([['a', a], ['b', b]]), nodes);
    expect([...placed.keys()]).toEqual(['a', 'b']);
    expect(placed.get('a').home).toEqual({ x: 45, y: 45, w: 10, h: 10 });
    expect(placed.get('b').home).toEqual({ x: 25, y: 55, w: 10, h: 10 });
    expect(placed.get('a').frame).toBe(a);
  });
});

describe('firstPlacedKey', () => {
  const day = (date, am, pm) => ({ date, am, pm });
  const open = (key) => ({ key, away: false });
  const away = (key) => ({ key, away: true });

  it('is the first morning card of the first day', () => {
    expect(firstPlacedKey({ days: [day('d0', open('a0'), open('p0'))] }, new Set(), new Set())).toBe('a0');
  });

  it('falls to the evening card when the morning card is away or absent', () => {
    expect(firstPlacedKey({ days: [day('d0', away('a0'), open('p0'))] }, new Set(), new Set())).toBe('p0');
    expect(firstPlacedKey({ days: [day('d0', null, open('p0'))] }, new Set(), new Set())).toBe('p0');
  });

  it('moves to the next day when the first has no placed card', () => {
    expect(firstPlacedKey({ days: [day('d0', away('a0'), away('p0')), day('d1', open('a1'), null)] }, new Set(), new Set()))
      .toBe('a1');
  });

  it('skips a folded quiet day but not one the reader opened', () => {
    const days = [day('d0', open('a0'), null), day('d1', open('a1'), null)];
    expect(firstPlacedKey({ days }, new Set(['d0']), new Set())).toBe('a1');
    expect(firstPlacedKey({ days }, new Set(['d0']), new Set(['d0']))).toBe('a0');
  });

  it('is null when no day places a card', () => {
    expect(firstPlacedKey({ days: [] }, new Set(), new Set())).toBeNull();
    expect(firstPlacedKey({ days: [day('d0', away('a0'), null)] }, new Set(), new Set())).toBeNull();
  });
});
