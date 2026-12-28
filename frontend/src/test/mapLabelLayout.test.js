import { describe, it, expect, vi } from 'vitest';
import {
  aloneBadgeModel, buildLabelFrame, chromeRootOf, favouritesStarKey, forcedBox, forcedDot, inDomOrder, inViewNameSets,
  isBookmarked, topicAloneSize, topicNamesOf, TOPIC_ALONE_NUDGES,
  buttonBoxStyle, labelBoxStyle, labelProps, OUTSIDE_PICKS_WORDS, pickChipModel, placeChipModel, regionLabelModel, regionWarns,
  ringRadii, storeRef, stoodLabelText, tipPlaceLine, tipRatingLine, tipTideLine, visibleSpots, warnName, warnOf,
} from '../utils/mapLabelLayout.js';
import { NO_BIG_SEAS_CHIPS } from '../utils/mapLabels.js';
import { VERDICT_WORDS } from '../utils/verdictWords.js';

/**
 * The label layer's pure steps, one case per branch (code-quality-plan.md §4.1). Expected values are written out
 * from the rules each function documents, never computed with the function under test.
 */

const spot = (name, over = {}) => ({
  name, lat: 55, lng: -1, rid: 'North East', rating: 3, ...over,
});

describe('visibleSpots', () => {
  const rated = spot('Rated', { rating: 3 });
  const zero = spot('Zero', { rating: 0 });
  const unrated = spot('Unrated', { rating: null });
  const nan = spot('Nan', { rating: NaN });
  const pick = spot('Pick', { rating: null, askPick: { rank: 1 } });
  const ringed = spot('Marked', { rating: undefined, topicMarks: [{ type: 'MIST', name: 'Mist' }] });
  const all = [rated, zero, unrated, nan, pick, ringed];

  it('returns the very same array when unrated spots are kept', () => {
    expect(visibleSpots(all, false)).toBe(all);
  });

  it('drops the unrated, keeps a zero rating, a pick and a ringed place when omitting', () => {
    expect(visibleSpots(all, true)).toEqual([rated, zero, pick, ringed]);
  });
});

describe('inDomOrder', () => {
  const chip = (name, askPick) => ({ spot: spot(name, askPick ? { askPick } : {}), x: 0, y: 0 });

  it('puts the picks first in rank order, then the big-seas chips, then the other chips as offered', () => {
    const chips = [chip('plain1'), chip('pick2', { rank: 2 }), chip('plain2'), chip('pick1', { rank: 1 })];
    const result = inDomOrder(chips, [{ key: 'bs:1' }, { key: 'bs:2' }]);
    expect(result.map((e) => (e.seas ? e.seas.key : e.spot.name))).toEqual([
      'pick1', 'pick2', 'bs:1', 'bs:2', 'plain1', 'plain2',
    ]);
  });

  it('takes no big-seas chips by default', () => {
    expect(inDomOrder([chip('only')]).map((e) => e.spot.name)).toEqual(['only']);
  });

  it('leaves the placement order of its input alone', () => {
    const chips = [chip('b', { rank: 2 }), chip('a', { rank: 1 })];
    inDomOrder(chips);
    expect(chips.map((e) => e.spot.name)).toEqual(['b', 'a']);
  });
});

describe('forcedDot', () => {
  it('puts the 25px dot centred on a point well inside the frame', () => {
    expect(forcedDot(400, 250, 800, 500)).toEqual({
      x: 387.5, y: 237.5, w: 25, h: 25,
    });
  });

  it('clamps a dot near the top-left corner to 1px from the edges', () => {
    expect(forcedDot(5, 5, 800, 500)).toEqual({
      x: 1, y: 1, w: 25, h: 25,
    });
  });

  it('clamps a dot near the bottom-right corner so it ends 1px inside the frame', () => {
    expect(forcedDot(795, 495, 800, 500)).toEqual({
      x: 774, y: 474, w: 25, h: 25,
    });
  });

  it.each([
    ['left edge', 0, 250],
    ['right edge', 800, 250],
    ['top edge', 400, 0],
    ['bottom edge', 400, 500],
    ['past the left', -3, 250],
    ['past the right', 801, 250],
    ['above', 400, -3],
    ['below', 400, 501],
  ])('has nowhere to draw a point on or outside the %s', (_label, x, y) => {
    expect(forcedDot(x, y, 800, 500)).toBeNull();
  });

  it('draws a point one pixel inside the frame', () => {
    expect(forcedDot(1, 799, 800, 800)).toEqual({
      x: 1, y: 774, w: 25, h: 25,
    });
  });
});

describe('ringRadii', () => {
  const read = vi.fn();

  it('is empty, and never reads the scale, while rings are off', () => {
    read.mockReturnValue(2);
    expect(ringRadii(false, 800, 500, read)).toEqual([]);
    expect(read).not.toHaveBeenCalled();
  });

  it('gives each tier its pixel radius and drops one wider than 1.15 of the larger side', () => {
    // 25 mi = 40.2336 km and 50 mi = 80.4672 km; at 2 px/km: 80.4672 and 160.9344, against a limit of 115.
    expect(ringRadii(true, 100, 100, () => 2)).toEqual([
      { mi: 25, km: 40.2336, minutes: 45, r: 80.4672 },
    ]);
  });

  it('measures the limit against the larger side', () => {
    expect(ringRadii(true, 100, 150, () => 2).map((t) => t.mi)).toEqual([25, 50]);
    expect(ringRadii(true, 150, 100, () => 2).map((t) => t.mi)).toEqual([25, 50]);
  });

  it('keeps a ring of exactly 18px and one exactly 1.15 of the larger side, and drops what is past either', () => {
    // 25 mi = 40.2336 km: 18 / 40.2336 px per km makes the first ring exactly 18px; 161 / 40.2336 makes it exactly
    // 161px, which is 1.15 of a 140px side. The 50 mi ring is twice either figure.
    expect(ringRadii(true, 800, 500, () => 18 / 40.2336).map((t) => [t.mi, t.r])).toEqual([[25, 18], [50, 36]]);
    expect(ringRadii(true, 140, 100, () => 161 / 40.2336)).toEqual([
      { mi: 25, km: 40.2336, minutes: 45, r: 161 },
    ]);
  });

  it('drops a ring smaller than the 18px floor, which is not drawn on the canvas either', () => {
    expect(ringRadii(true, 800, 500, () => 0.2)).toEqual([]);
    expect(ringRadii(true, 800, 500, () => 0.25).map((t) => t.mi)).toEqual([50]);
  });
});

describe('inViewNameSets', () => {
  it('is null for both without a way to read the bounds', () => {
    expect(inViewNameSets(null, [spot('A')], [spot('A')])).toEqual({ inViewNames: null, inViewAll: null });
  });

  it('names the in-view spots of the pool and of the whole list separately', () => {
    const a = spot('A', { lat: 50 });
    const b = spot('B', { lat: 60 });
    const c = spot('C', { lat: 51 });
    const contains = vi.fn(([lat]) => lat < 55);
    const result = inViewNameSets(() => ({ contains }), [b, c], [a, b, c]);
    expect(result).toEqual({ inViewNames: new Set(['C']), inViewAll: new Set(['A', 'C']) });
    expect(contains).toHaveBeenCalledWith([51, -1]);
  });
});

describe('buildLabelFrame', () => {
  // 100px per degree: x = (lng + 3) * 100, y = (56 - lat) * 100.
  const toPoint = ([lat, lng]) => ({ x: (lng + 3) * 100, y: (56 - lat) * 100 });
  const A = spot('A', {
    lat: 50, lng: -1, rid: 'R1', rating: 4,
  });
  const B = spot('B', {
    lat: 52, lng: 0, rid: 'R2', rating: 3,
  });
  const base = {
    width: 800,
    height: 500,
    zoom: 9,
    spots: [A, B],
    selectedName: null,
    bigSeasChips: NO_BIG_SEAS_CHIPS,
    standRegions: [],
    homeCoords: null,
    rings: false,
    reachMeasured: false,
    toPoint,
    getBounds: null,
    pxPerKm: () => 2,
    stoodPlaces: [],
    warnCovered: null,
  };

  it('projects the chips in rating order and carries the frame size', () => {
    const frame = buildLabelFrame(base);
    expect(frame.width).toBe(800);
    expect(frame.height).toBe(500);
    expect(frame.tiny).toBe(false);
    expect(frame.chips).toEqual([{ spot: A, x: 200, y: 600 }, { spot: B, x: 300, y: 400 }]);
    expect(frame.regionItems.map((it) => [it.key, it.rid, it.hot])).toEqual([
      ['region:R1', 'R1', true], ['region:R2', 'R2', false],
    ]);
    expect(frame.home).toBeNull();
    expect(frame.homeItems).toEqual([]);
    expect(frame.ringItems).toEqual([]);
    expect(frame.fallbackChips).toEqual([]);
    expect(frame.stood).toEqual([]);
    expect(frame.bigSeasItems).toEqual([]);
  });

  it('is tiny below 430px wide and not at 430', () => {
    expect(buildLabelFrame({ ...base, width: 429 }).tiny).toBe(true);
    expect(buildLabelFrame({ ...base, width: 430 }).tiny).toBe(false);
  });

  it('projects home and offers its marker', () => {
    const frame = buildLabelFrame({ ...base, homeCoords: { lat: 55, lon: -2 } });
    expect(frame.home).toEqual({ x: 100, y: 100 });
    expect(frame.homeItems).toEqual([{ key: 'home', x: 100, y: 100 }]);
    expect(frame.ringItems).toEqual([]);
  });

  it('takes a home at latitude 0 and longitude 0 as a home', () => {
    const frame = buildLabelFrame({ ...base, homeCoords: { lat: 0, lon: 0 } });
    expect(frame.home).toEqual({ x: 300, y: 5600 });
  });

  it.each([
    ['no latitude', { lon: -2 }],
    ['no longitude', { lat: 55 }],
    ['a null longitude', { lat: 55, lon: null }],
    ['a null latitude', { lat: null, lon: -2 }],
    ['nothing', null],
  ])('has no home for %s', (_label, homeCoords) => {
    const frame = buildLabelFrame({ ...base, homeCoords, rings: true });
    expect(frame.home).toBeNull();
    expect(frame.homeItems).toEqual([]);
    expect(frame.ringItems).toEqual([]);
  });

  it('labels the rings that fit with their distance, and with their duration once reach is measured', () => {
    const homeCoords = { lat: 55, lon: -2 };
    const miles = buildLabelFrame({ ...base, homeCoords, rings: true });
    expect(miles.ringItems).toHaveLength(1);
    expect(miles.ringItems[0].key).toBe('ring:25');
    expect(miles.ringItems[0].x).toBe(126);
    expect(miles.ringItems[0].y).toBeCloseTo(19.5328, 4);
    expect(miles.ringItems[0].text).toBe('25 mi');
    const minutes = buildLabelFrame({ ...base, homeCoords, rings: true, reachMeasured: true });
    expect(minutes.ringItems[0].text).toBe('45 min');
  });

  it('reads the scale at home once per tier when rings are on, and never when off', () => {
    const pxPerKm = vi.fn(() => 2);
    buildLabelFrame({
      ...base, homeCoords: { lat: 55, lon: -2 }, rings: false, pxPerKm,
    });
    expect(pxPerKm).not.toHaveBeenCalled();
    buildLabelFrame({
      ...base, homeCoords: { lat: 55, lon: -2 }, rings: true, pxPerKm,
    });
    expect(pxPerKm).toHaveBeenCalledTimes(2);
  });

  it('keeps a topic ring appended place out of the region labels', () => {
    const appended = spot('Appended', {
      lat: 51, lng: -2, rid: 'R3', rating: 5, topicMarks: [{ type: 'MIST', name: 'Mist' }], topicMarkAdded: true,
    });
    const frame = buildLabelFrame({ ...base, spots: [A, B, appended] });
    expect(frame.regionItems.map((it) => it.key)).toEqual(['region:R1', 'region:R2']);
    expect(frame.chips.map((c) => c.spot.name)).toEqual(['Appended', 'A', 'B']);
  });

  it('replaces a region label with its stood-down one', () => {
    const frame = buildLabelFrame({
      ...base,
      standRegions: [{ rid: 'R1', cause: 'rain', points: [{ lat: 50, lng: -1, rid: 'R1' }] }],
    });
    expect(frame.regionItems.map((it) => [it.key, it.standDown])).toEqual([
      ['region:R1', 'rain'], ['region:R2', undefined],
    ]);
  });

  it('leaves out of the ordinary chips a place a big-seas chip stands for, and offers it as a fallback', () => {
    const seas = {
      key: 'bs:9', locationId: 9, name: 'A', label: 'A pier', lat: 53, lng: -2, heightM: 4, ringed: false,
    };
    const frame = buildLabelFrame({ ...base, bigSeasChips: [seas] });
    expect(frame.chips.map((c) => c.spot.name)).toEqual(['B']);
    expect(frame.fallbackChips).toEqual([{ spot: A, x: 200, y: 600 }]);
    expect(frame.bigSeasItems).toEqual([{ ...seas, x: 100, y: 300 }]);
  });

  it('puts the selected big-seas chip first', () => {
    const one = {
      key: 'bs:1', locationId: 1, name: 'One', label: 'One', lat: 53, lng: -2, heightM: 4, ringed: false,
    };
    const two = { ...one, key: 'bs:2', locationId: 2, name: 'Two' };
    expect(buildLabelFrame({ ...base, bigSeasChips: [one, two], selectedName: 'Two' }).bigSeasItems
      .map((it) => it.key)).toEqual(['bs:2', 'bs:1']);
    expect(buildLabelFrame({ ...base, bigSeasChips: [one, two], selectedName: null }).bigSeasItems
      .map((it) => it.key)).toEqual(['bs:1', 'bs:2']);
  });

  describe('stood-down places', () => {
    const stoodAt = (n, lat = 50) => ({
      key: `@Stood${n}`, name: `Stood${n}`, lat, lng: -1, reason: 'LOW_VISIBILITY', driveMinutes: n,
    });
    const many = (count) => Array.from({ length: count }, (_, i) => stoodAt(i));
    const at12 = { ...base, zoom: 12 };

    it('names them from zoom 11.2, projected, and not below', () => {
      const stoodPlaces = [stoodAt(1)];
      expect(buildLabelFrame({ ...at12, stoodPlaces }).stood).toEqual([{ place: stoodPlaces[0], x: 200, y: 600 }]);
      expect(buildLabelFrame({ ...base, zoom: 11.1, stoodPlaces }).stood).toEqual([]);
    });

    it('spends only what the ordinary chips left of the 43-label budget at zoom 12', () => {
      // 2 ordinary chips, a topic-ringed place and a warning-covered place that do not spend the budget.
      const extra = [
        spot('Marked', { rid: 'R3', topicMarks: [{ type: 'MIST', name: 'Mist' }] }),
        spot('Covered', { rid: 'R4', warnIn: true }),
      ];
      const frame = buildLabelFrame({ ...at12, spots: [A, B, ...extra], stoodPlaces: many(60) });
      expect(frame.stood).toHaveLength(41);
      expect(frame.stood[40].place.name).toBe('Stood40');
    });

    it('offers none when the ordinary chips spent the whole budget', () => {
      const crowd = Array.from({ length: 50 }, (_, i) => spot(`C${i}`, { rid: `X${i}`, rating: 2 }));
      expect(buildLabelFrame({ ...at12, spots: crowd, stoodPlaces: many(5) }).stood).toEqual([]);
    });

    it('leaves out a place that already carries a chip, by id or by name', () => {
      const withId = spot('Idd', { id: 7, rid: 'R5' });
      const stoodPlaces = [
        { ...stoodAt(1), key: '#7', name: 'Idd' },
        { ...stoodAt(2), key: '@A', name: 'A' },
        { ...stoodAt(3), key: '@Free', name: 'Free' },
      ];
      const frame = buildLabelFrame({ ...at12, spots: [A, B, withId], stoodPlaces });
      expect(frame.stood.map((s) => s.place.key)).toEqual(['@Free']);
    });

    it('leaves out a place a big-seas chip stands for, by its location id', () => {
      const seas = {
        key: 'bs:7', locationId: 7, name: 'Pier', label: 'Pier', lat: 53, lng: -2, heightM: 4, ringed: false,
      };
      const stoodPlaces = [{ ...stoodAt(1), key: '#7' }, stoodAt(2)];
      const frame = buildLabelFrame({ ...at12, bigSeasChips: [seas], stoodPlaces });
      expect(frame.stood.map((s) => s.place.key)).toEqual(['@Stood2']);
    });

    it('counts only the in-view ordinary chips against the budget', () => {
      // 45 rated places, all out of view (above lat 51): none spends the budget, so every stood place in view fits.
      const far = Array.from({ length: 45 }, (_, i) => spot(`Far${i}`, { rid: `F${i}`, lat: 60 }));
      const getBounds = () => ({ contains: ([lat]) => lat < 51 });
      const frame = buildLabelFrame({
        ...at12, spots: far, getBounds, stoodPlaces: many(5),
      });
      expect(frame.stood.map((s) => s.place.key)).toEqual(['@Stood0', '@Stood1', '@Stood2', '@Stood3', '@Stood4']);
    });

    it('leaves out a place that is only a fallback chip', () => {
      const seas = {
        key: 'bs:9', locationId: 9, name: 'A', label: 'A pier', lat: 53, lng: -2, heightM: 4, ringed: false,
      };
      const stoodPlaces = [{ ...stoodAt(1), key: '@A', name: 'A' }, stoodAt(2)];
      const frame = buildLabelFrame({ ...at12, bigSeasChips: [seas], stoodPlaces });
      expect(frame.fallbackChips.map((c) => c.spot.name)).toEqual(['A']);
      expect(frame.stood.map((s) => s.place.key)).toEqual(['@Stood2']);
    });

    it('keeps the selected place even below the zoom gate', () => {
      const stoodPlaces = [stoodAt(1), stoodAt(2)];
      const frame = buildLabelFrame({
        ...base, zoom: 8, stoodPlaces, selectedName: 'Stood2',
      });
      expect(frame.stood.map((s) => s.place.key)).toEqual(['@Stood2']);
    });

    it('offers a place inside the picked-out warning beyond the budget', () => {
      const crowd = Array.from({ length: 50 }, (_, i) => spot(`C${i}`, { rid: `X${i}`, rating: 2 }));
      const frame = buildLabelFrame({
        ...at12, spots: crowd, stoodPlaces: many(3), warnCovered: new Set(['Stood1']),
      });
      expect(frame.stood.map((s) => s.place.key)).toEqual(['@Stood1']);
    });

    it('drops a place outside the bounds, and reads the bounds each time it needs them', () => {
      const getBounds = vi.fn(() => ({ contains: ([lat]) => lat > 49 }));
      const stoodPlaces = [stoodAt(1, 50), stoodAt(2, 40)];
      const frame = buildLabelFrame({ ...at12, stoodPlaces, getBounds });
      expect(frame.stood.map((s) => s.place.key)).toEqual(['@Stood1']);
      expect(getBounds).toHaveBeenCalledTimes(2);
    });
  });
});

describe('labelBoxStyle', () => {
  it('places a label at its box', () => {
    expect(labelBoxStyle({ x: 12, y: 34 }, true)).toEqual({ left: '12px', top: '34px' });
    expect(labelBoxStyle({ x: 0, y: 0 }, false)).toEqual({ left: '0px', top: '0px' });
  });

  it('hides a measured label that has no box', () => {
    expect(labelBoxStyle(undefined, true)).toEqual({ display: 'none' });
  });

  it('parks an unmeasured label off-screen to be measured', () => {
    expect(labelBoxStyle(undefined, false)).toEqual({ left: '-9999px', top: '0px', visibility: 'hidden' });
  });
});

describe('the warning lens words', () => {
  it('is undefined while no lens is on', () => {
    expect(warnOf(null, 'A')).toBeUndefined();
  });

  it('says in or out by membership', () => {
    const covered = new Set(['A']);
    expect(warnOf(covered, 'A')).toBe('in');
    expect(warnOf(covered, 'B')).toBe('out');
  });

  it('adds why a faded chip is faded, and only to a faded one', () => {
    const covered = new Set(['A']);
    expect(warnName('A, 3 star', 'B', covered)).toBe('A, 3 star, not in this warning');
    expect(warnName('A, 3 star', 'A', covered)).toBe('A, 3 star');
    expect(warnName('A, 3 star', 'A', null)).toBe('A, 3 star');
  });
});

describe('placeChipModel', () => {
  const model = (s, over = {}) => placeChipModel({
    spot: s, selectedName: null, askActive: false, warnCovered: null, bookmarked: false, ...over,
  });

  it('names a rated place with its stars and carries no data attributes', () => {
    expect(model(spot('Bamburgh', { rating: 5 }))).toEqual({
      hasRating: true,
      outside: false,
      tideTier: null,
      ariaLabel: 'Bamburgh, 5 star',
      dataSelected: undefined,
      dataGated: undefined,
      dataTide: undefined,
      dataTopicMark: undefined,
      dataAsk: undefined,
      dataWarn: undefined,
    });
  });

  it('names an unrated place by its name alone', () => {
    const m = model(spot('Whitby', { rating: null }));
    expect(m.hasRating).toBe(false);
    expect(m.ariaLabel).toBe('Whitby');
  });

  it('takes a zero rating as a rating', () => {
    expect(model(spot('Zero', { rating: 0 })).ariaLabel).toBe('Zero, 0 star');
  });

  it('says a place outside the reader\'s sub-regions is, without a star or a tide clause', () => {
    const m = model(spot('Far', { gated: true, tideTier: 'match', tideState: 'HIGH' }), { bookmarked: true });
    expect(OUTSIDE_PICKS_WORDS).toBe('outside your sub-regions');
    expect(m.outside).toBe(true);
    expect(m.ariaLabel).toBe('Far, outside your sub-regions');
    expect(m.dataGated).toBe('true');
  });

  it('only a gated of exactly true is outside', () => {
    expect(model(spot('X', { gated: 'yes' })).outside).toBe(false);
    expect(model(spot('X', { gated: false })).outside).toBe(false);
  });

  it('spells out the tide and the bookmark after the rating', () => {
    const m = model(spot('Whitby', { rating: 4, tideTier: 'match', tideState: 'HIGH' }), { bookmarked: true });
    expect(m.ariaLabel).toBe('Whitby, 4 star, high water, right here, bookmarked');
    expect(m.tideTier).toBe('match');
    expect(m.dataTide).toBe('match');
  });

  it('spells out a tide miss with its direction', () => {
    const m = model(spot('Whitby', { rating: 4, tideTier: 'miss', tideShortfall: 'HIGHER' }));
    expect(m.ariaLabel).toBe('Whitby, 4 star, wants the water higher');
    expect(m.dataTide).toBe('miss');
  });

  it('ends the name with the reader\'s own rating when the badge is drawn', () => {
    expect(model(spot('Seen', { rating: 2, myRating: 4 })).ariaLabel).toBe('Seen, 2 star, you rated 4 out of 5');
    expect(model(spot('Seen', { rating: 2, myRating: 'NOT_SEEN' })).ariaLabel)
      .toBe('Seen, 2 star, you marked this not seen');
  });

  it('adds no rating clause to a pick or an unrated record', () => {
    expect(model(spot('P', { rating: 2, myRating: 4, askPick: { rank: 1 } })).ariaLabel).toBe('P, 2 star');
    expect(model(spot('P', { rating: 2, myRating: null })).ariaLabel).toBe('P, 2 star');
  });

  it('puts the badge clause on an outside place only through its own words (none)', () => {
    expect(model(spot('Far', { gated: true, myRating: 4 })).ariaLabel).toBe('Far, outside your sub-regions');
  });

  it('marks the selection, the topics marking it and the answer fading the others', () => {
    const m = model(spot('Sel', { topicMarks: [{ type: 'MIST', name: 'Mist' }] }), { selectedName: 'Sel', askActive: true });
    expect(m.dataSelected).toBe('true');
    expect(m.dataTopicMark).toBe('true');
    expect(m.dataAsk).toBe('fade');
    expect(model(spot('Sel'), { selectedName: 'Other' }).dataSelected).toBeUndefined();
  });

  it('carries the warning lens: in, out, and the faded name', () => {
    const covered = new Set(['In']);
    expect(model(spot('In'), { warnCovered: covered }).dataWarn).toBe('in');
    const out = model(spot('Out', { rating: 1 }), { warnCovered: covered });
    expect(out.dataWarn).toBe('out');
    expect(out.ariaLabel).toBe('Out, 1 star, not in this warning');
  });
});

describe('pickChipModel', () => {
  const pick = (over = {}) => ({
    rank: 2, label: 'Pick 2, Whitby, Sat AM', selected: false, ...over,
  });
  const model = (s, over = {}) => pickChipModel({
    spot: s, selectedName: null, warnCovered: null, ...over,
  });

  it('uses the card\'s own words as the name and sets nothing else for an ordinary pick', () => {
    expect(model(spot('Whitby', { askPick: pick() }))).toEqual({
      ariaLabel: 'Pick 2, Whitby, Sat AM',
      dataAskRanks: undefined,
      dataMulti: undefined,
      dataAskSelected: undefined,
      dataTopicMark: undefined,
      dataWarn: undefined,
      dataSelected: undefined,
      ariaCurrent: undefined,
    });
  });

  it('lists every rank a multi-rank pick won', () => {
    const m = model(spot('Whitby', { askPick: pick({ ranks: [1, 3] }) }));
    expect(m.dataAskRanks).toBe('1,3');
    expect(m.dataMulti).toBe('true');
  });

  it('marks the chosen pick, the selection and a topic ring', () => {
    const m = model(spot('Whitby', { topicMarks: [{ type: 'MIST', name: 'Mist' }], askPick: pick({ selected: true }) }), { selectedName: 'Whitby' });
    expect(m.dataAskSelected).toBe('true');
    expect(m.ariaCurrent).toBe('true');
    expect(m.dataSelected).toBe('true');
    expect(m.dataTopicMark).toBe('true');
  });

  it('carries the warning lens and the faded name', () => {
    const m = model(spot('Whitby', { askPick: pick() }), { warnCovered: new Set(['Other']) });
    expect(m.dataWarn).toBe('out');
    expect(m.ariaLabel).toBe('Pick 2, Whitby, Sat AM, not in this warning');
  });
});

describe('stoodLabelText', () => {
  it('names the cause when there is one', () => {
    expect(stoodLabelText({ reason: 'LOW_VISIBILITY' }, false)).toBe('stood down · visibility');
  });

  it('drops the cause on a tiny frame', () => {
    expect(stoodLabelText({ reason: 'LOW_VISIBILITY' }, true)).toBe('stood down');
  });

  it('drops a cause the words do not know', () => {
    expect(stoodLabelText({ reason: 'MYSTERY' }, false)).toBe('stood down');
    expect(stoodLabelText({ reason: null }, false)).toBe('stood down');
  });
});

describe('regionWarns', () => {
  it('reads the region\'s lines, or null without any', () => {
    const lines = [{ warningId: 'rain' }];
    expect(regionWarns(new Map([['North East', lines]]), 'North East')).toBe(lines);
    expect(regionWarns(new Map([['North East', lines]]), 'Skye')).toBeNull();
    expect(regionWarns(null, 'North East')).toBeNull();
  });
});

describe('regionLabelModel', () => {
  const view = (over = {}) => ({ regionPicks: null, warns: null, tiny: false, ...over });

  it('is the plain label for an ordinary region', () => {
    expect(regionLabelModel({ rid: 'R', hot: false }, view())).toEqual({
      warned: false,
      className: 'wf-maplab-region',
      dataHot: undefined,
      dataTiny: undefined,
      dataStandDown: undefined,
      dataPicks: undefined,
      dataWarn: undefined,
    });
  });

  it('marks the hottest region, a tiny frame and a region shaped by picks', () => {
    const m = regionLabelModel({ rid: 'R', hot: true }, view({ tiny: true, regionPicks: new Map() }));
    expect(m.dataHot).toBe('true');
    expect(m.dataTiny).toBe('true');
    expect(m.dataPicks).toBe('true');
  });

  it('gives a stood-down label its own class and carries the cause, with no picks mark', () => {
    const m = regionLabelModel({ rid: 'R', standDown: 'rain' }, view({ regionPicks: new Map() }));
    expect(m.className).toBe('wf-maplab-region wf-maplab-standdown');
    expect(m.dataStandDown).toBe('rain');
    expect(m.dataPicks).toBeUndefined();
  });

  it('marks a warned region, and stands the hot ink down for an Amber or Red warning only', () => {
    const yellow = regionLabelModel({ rid: 'R', hot: true }, view({ warns: [{ level: 'YELLOW' }] }));
    expect(yellow.warned).toBe(true);
    expect(yellow.dataWarn).toBe('true');
    expect(yellow.dataHot).toBe('true');
    const amber = regionLabelModel({ rid: 'R', hot: true }, view({ warns: [{ level: 'AMBER' }] }));
    expect(amber.dataHot).toBeUndefined();
    const red = regionLabelModel({ rid: 'R', hot: true }, view({ warns: [{ level: 'YELLOW' }, { level: 'RED' }] }));
    expect(red.dataHot).toBeUndefined();
  });

  it('is not warned with no lines or an empty list', () => {
    expect(regionLabelModel({ rid: 'R', hot: true }, view({ warns: [] })).warned).toBe(false);
    expect(regionLabelModel({ rid: 'R', hot: true }, view({ warns: null })).warned).toBe(false);
  });
});

describe('the tooltip lines', () => {
  it('reads the event and the rating word', () => {
    expect(tipRatingLine(spot('A', { rating: 4 }), 'Sunset · Tonight 19:58')).toBe(`Sunset · Tonight 19:58 · 4★ ${VERDICT_WORDS.WORTH_IT}`);
    expect(tipRatingLine(spot('A', { rating: 2 }), 'Sunset')).toBe(`Sunset · 2★ ${VERDICT_WORDS.STAND_DOWN}`);
  });

  it('reads the rating alone with no event, and the event alone with no rating', () => {
    expect(tipRatingLine(spot('A', { rating: 3 }), '')).toBe(`3★ ${VERDICT_WORDS.MAYBE}`);
    expect(tipRatingLine(spot('A', { rating: null }), 'Sunset')).toBe('Sunset');
    expect(tipRatingLine(spot('A', { rating: null }), '')).toBe('');
  });

  it('says a gated place is outside the sub-regions, with no rating', () => {
    expect(tipRatingLine(spot('A', { rating: 4, gated: true }), 'Sunset')).toBe('Sunset · Outside your sub-regions');
    expect(tipRatingLine(spot('A', { gated: true }), '')).toBe('Outside your sub-regions');
  });

  it('reads region, drive time and sky class', () => {
    expect(tipPlaceLine(spot('A', { driveMinutes: 75, bortleClass: 3 }))).toBe('North East · 1h 15min · sky 3');
  });

  it('leaves out an unknown drive time and sky class, and keeps a Bortle class of 0', () => {
    expect(tipPlaceLine(spot('A', { driveMinutes: null, bortleClass: null }))).toBe('North East');
    expect(tipPlaceLine(spot('A', { driveMinutes: undefined, bortleClass: 0 }))).toBe('North East · sky 0');
    expect(tipPlaceLine(spot('A', { driveMinutes: 0 }))).toBe('North East · 0 min');
  });

  it('heads the tide line with its tier\'s words', () => {
    expect(tipTideLine({ tideTier: 'match', tideAssessed: true, tideFitPhrase: 'HW 19:52' }))
      .toBe('Tide lands on the light — HW 19:52');
    expect(tipTideLine({ tideTier: 'miss', tideAssessed: true, tideFitPhrase: 'wants LW' }))
      .toBe('Wrong water, not wrong light — wants LW');
    expect(tipTideLine({ tideTier: 'miss', tideAssessed: false, tideFitPhrase: 'wants LW' }))
      .toBe('Tide misses the light here — wants LW');
  });
});

describe('storeRef', () => {
  it('files a node under its key, and forgets it when the node goes', () => {
    const store = { current: new Map() };
    const node = document.createElement('i');
    const ref = storeRef(store, 'k');
    ref(node);
    expect(store.current.get('k')).toBe(node);
    ref(null);
    expect(store.current.has('k')).toBe(false);
  });
});

describe('isBookmarked', () => {
  const favourites = (status) => ({ status, isPlaceStarred: (id) => id === 7 });

  it('is true for a starred place once the favourites are ready', () => {
    expect(isBookmarked(favourites('ready'), { id: 7 })).toBe(true);
  });

  it('is false for an unstarred place, a place with no id, and before the favourites load', () => {
    expect(isBookmarked(favourites('ready'), { id: 8 })).toBe(false);
    expect(isBookmarked(favourites('ready'), { id: null })).toBe(false);
    expect(isBookmarked(favourites('ready'), {})).toBe(false);
    expect(isBookmarked(favourites('loading'), { id: 7 })).toBe(false);
  });

  it('never asks the favourites about a place with no id', () => {
    const everything = { status: 'ready', isPlaceStarred: () => true };
    expect(isBookmarked(everything, { id: null })).toBe(false);
    expect(isBookmarked(everything, {})).toBe(false);
  });

  it('takes an id of 0 as an id', () => {
    expect(isBookmarked({ status: 'ready', isPlaceStarred: (id) => id === 0 }, { id: 0 })).toBe(true);
  });
});

describe('labelProps, on a fresh load of the module', () => {
  it('defaults the stood-down regions and places to empty lists', async () => {
    vi.resetModules();
    const fresh = await import('../utils/mapLabelLayout.js');
    const got = fresh.labelProps({ spots: [] });
    expect(got.standRegions).toHaveLength(0);
    expect(got.stoodPlaces).toHaveLength(0);
    expect(Array.isArray(got.standRegions)).toBe(true);
    expect(Object.isFrozen(got.stoodPlaces)).toBe(true);
  });
});

describe('labelProps', () => {
  it('fills every optional prop a caller left out', () => {
    const given = { spots: [] };
    const got = labelProps(given);
    expect(got).toMatchObject({
      spots: given.spots,
      standRegions: [],
      homeCoords: null,
      rings: false,
      reachMeasured: false,
      selectedName: null,
      onSelect: null,
      onSelectAskPick: null,
      eventLabel: '',
      bottomInset: 0,
      chromeKey: '',
      omitUnrated: false,
      bigSeasChips: NO_BIG_SEAS_CHIPS,
      regionPicks: null,
      stoodPlaces: [],
      warnCovered: null,
      markOnlySpots: [],
      warnRegions: null,
      plannedNames: null,
    });
    expect(Object.keys(got)).toHaveLength(19);
  });

  it('keeps a given value, including null, 0, false and an empty string', () => {
    const got = labelProps({
      spots: [], rings: null, bottomInset: 0, eventLabel: '', selectedName: 'A', reachMeasured: false, homeCoords: undefined,
    });
    expect(got.rings).toBeNull();
    expect(got.selectedName).toBe('A');
    expect(got.homeCoords).toBeNull();
  });

  it('hands the same stable defaults on every call, so a default never repaints the pass', () => {
    const one = labelProps({ spots: [] });
    const two = labelProps({ spots: [] });
    expect(two.standRegions).toBe(one.standRegions);
    expect(two.stoodPlaces).toBe(one.stoodPlaces);
    expect(Object.isFrozen(one.stoodPlaces)).toBe(true);
    expect(one.bigSeasChips).toBe(NO_BIG_SEAS_CHIPS);
  });

  it('does not change the props it was given', () => {
    const given = { spots: [] };
    labelProps(given);
    expect(given).toEqual({ spots: [] });
  });
});

describe('favouritesStarKey', () => {
  it('is the ids sorted as numbers and comma-joined once the favourites are ready', () => {
    expect(favouritesStarKey({ status: 'ready', placeIds: new Set([10, 2, 33, 1]) })).toBe('1,2,10,33');
  });

  it('is empty before they are ready', () => {
    expect(favouritesStarKey({ status: 'loading', placeIds: new Set([1]) })).toBe('');
  });
});

describe('chromeRootOf', () => {
  it('is the container\'s parent', () => {
    const wrap = document.createElement('div');
    const container = document.createElement('div');
    wrap.appendChild(container);
    expect(chromeRootOf({ getContainer: () => container })).toBe(wrap);
  });

  it('is null without a map, a container or a parent', () => {
    expect(chromeRootOf(null)).toBeNull();
    expect(chromeRootOf({})).toBeNull();
    expect(chromeRootOf({ getContainer: () => null })).toBeNull();
    expect(chromeRootOf({ getContainer: () => document.createElement('div') })).toBeNull();
  });
});

describe('the hot-topic symbols (map-topics-back-plan.md T2)', () => {
  const MIST = { type: 'MIST', name: 'Mist', where: null };
  const SNOW = { type: 'SNOW_FRESH', name: 'Fresh snow', where: '12 places' };
  const SEAS = { type: 'BIG_SEAS', name: 'Big seas', where: '1 structure' };
  const toPoint = ([lat, lng]) => ({ x: (lng + 3) * 100, y: (56 - lat) * 100 });
  const base = {
    width: 800,
    height: 500,
    zoom: 12,
    spots: [],
    selectedName: null,
    bigSeasChips: NO_BIG_SEAS_CHIPS,
    standRegions: [],
    homeCoords: null,
    rings: false,
    reachMeasured: false,
    toPoint,
    getBounds: null,
    pxPerKm: () => 2,
    stoodPlaces: [],
    warnCovered: null,
  };

  it('sizes badges alone by arithmetic: 22px each and 2px between', () => {
    expect(topicAloneSize(1)).toEqual({ w: 22, h: 22 });
    expect(topicAloneSize(2)).toEqual({ w: 46, h: 22 });
    expect(topicAloneSize(3)).toEqual({ w: 70, h: 22 });
    expect(TOPIC_ALONE_NUDGES).toEqual([0, -14, 14, -24, 24]);
  });

  it('names the topics, comma-joined, and nothing for none', () => {
    expect(topicNamesOf([SNOW, MIST])).toBe('Fresh snow, Mist');
    expect(topicNamesOf([])).toBe('');
    expect(topicNamesOf(null)).toBe('');
  });

  it('puts a box of any size on its own centre, clamped into the frame, or nothing outside it', () => {
    expect(forcedBox(400, 250, { w: 46, h: 22 }, 800, 500)).toEqual({
      x: 377, y: 239, w: 46, h: 22,
    });
    expect(forcedBox(5, 5, { w: 46, h: 22 }, 800, 500)).toEqual({
      x: 1, y: 1, w: 46, h: 22,
    });
    expect(forcedBox(799, 499, { w: 46, h: 22 }, 800, 500)).toEqual({
      x: 753, y: 477, w: 46, h: 22,
    });
    expect(forcedBox(900, 250, { w: 46, h: 22 }, 800, 500)).toBeNull();
    expect(forcedBox(0, 250, { w: 46, h: 22 }, 800, 500)).toBeNull();
  });

  it('writes the topic names into a chip\'s accessible name after the clauses and before the warning suffix', () => {
    const marked = spot('Castlerigg', { rating: 3, topicMarks: [SNOW, MIST] });
    expect(placeChipModel({ spot: marked, selectedName: null, askActive: false, warnCovered: null }).ariaLabel)
      .toBe('Castlerigg, 3 star, Fresh snow, Mist');
    expect(placeChipModel({
      spot: marked, selectedName: null, askActive: false, warnCovered: new Set(['Elsewhere']),
    }).ariaLabel).toBe('Castlerigg, 3 star, Fresh snow, Mist, not in this warning');
    expect(placeChipModel({
      spot: spot('Far', { gated: true, topicMarks: [MIST] }), selectedName: null, askActive: false, warnCovered: null,
    }).ariaLabel).toBe('Far, outside your sub-regions, Mist');
    expect(placeChipModel({
      spot: spot('Plain', { rating: 2 }), selectedName: null, askActive: false, warnCovered: null,
    }).ariaLabel).toBe('Plain, 2 star');
  });

  it('keeps an Ask pick chip\'s name the card\'s own', () => {
    const pickSpot = spot('Whitby', { askPick: { label: 'Pick 1', rank: 1 }, topicMarks: [MIST] });
    expect(pickChipModel({ spot: pickSpot, selectedName: null, warnCovered: null }).ariaLabel).toBe('Pick 1');
  });

  it('models badges alone: the place and its topics, the fade, the warning lens and the selection', () => {
    const lost = spot('Lost', { topicMarks: [SNOW, MIST] });
    expect(aloneBadgeModel({
      spot: lost, selectedName: 'Lost', askActive: true, warnCovered: new Set(['Lost']),
    })).toEqual({
      ariaLabel: 'Lost, Fresh snow, Mist', dataAsk: 'fade', dataWarn: 'in', dataSelected: 'true',
    });
    expect(aloneBadgeModel({
      spot: lost, selectedName: null, askActive: false, warnCovered: new Set(['Other']),
    })).toEqual({
      ariaLabel: 'Lost, Fresh snow, Mist, not in this warning',
      dataAsk: undefined,
      dataWarn: 'out',
      dataSelected: undefined,
    });
  });

  it('never fades a pick\'s badges alone', () => {
    const pickSpot = spot('P', { askPick: { rank: 1 }, topicMarks: [MIST] });
    expect(aloneBadgeModel({
      spot: pickSpot, selectedName: null, askActive: true, warnCovered: null,
    }).dataAsk).toBeUndefined();
  });

  it('lists the marked places in view on the frame, with their points, and none when nothing is marked', () => {
    const marked = spot('M', { lat: 55, lng: -1, topicMarks: [MIST] });
    const plain = spot('P', { lat: 54, lng: -1 });
    const frame = buildLabelFrame({ ...base, spots: [marked, plain] });
    expect(frame.marked).toEqual([{ spot: marked, x: 200, y: 100 }]);
    expect(buildLabelFrame({ ...base, spots: [plain] }).marked).toEqual([]);
  });

  it('leaves a marked place out of the list when it is outside the viewport', () => {
    const marked = spot('M', { lat: 55, lng: -1, topicMarks: [MIST] });
    const out = buildLabelFrame({ ...base, spots: [marked], getBounds: () => ({ contains: () => false }) });
    expect(out.marked).toEqual([]);
    const inside = buildLabelFrame({ ...base, spots: [marked], getBounds: () => ({ contains: () => true }) });
    expect(inside.marked).toHaveLength(1);
  });

  it('carries a big-seas chip\'s place\'s marks on its item, and none when the place is unmarked', () => {
    const chips = [
      {
        key: 'bs:1', locationId: 1, name: 'Pier', label: 'Pier', lat: 55, lng: -1, heightM: 4, ringed: false,
      },
      {
        key: 'bs:2', locationId: 2, name: 'Jetty', label: 'Jetty', lat: 54, lng: -1, heightM: 4, ringed: false,
      },
    ];
    const frame = buildLabelFrame({
      ...base,
      spots: [spot('Pier', { lat: 55, lng: -1, topicMarks: [SEAS, MIST] }), spot('Jetty', { lat: 54, lng: -1 })],
      bigSeasChips: chips,
    });
    expect(frame.bigSeasItems.map((it) => [it.name, it.topicMarks])).toEqual([
      ['Pier', [SEAS, MIST]], ['Jetty', undefined],
    ]);
  });
});

describe('the style of a label that can hold focus', () => {
  it('parks off-screen without hiding it while it is measured', () => {
    expect(buttonBoxStyle(undefined, false)).toEqual({ left: '-9999px', top: '0px' });
  });

  it('is dropped once measured with no box', () => {
    expect(buttonBoxStyle(undefined, true)).toEqual({ display: 'none' });
  });

  it('sits at its box once placed', () => {
    expect(buttonBoxStyle({ x: 12, y: 30 }, true)).toEqual({ left: '12px', top: '30px' });
  });
});
