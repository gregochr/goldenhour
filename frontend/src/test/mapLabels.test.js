import { describe, it, expect } from 'vitest';
import {
  chipBudget,
  hottestRegion, regionLabelItems, REGION_LABEL_MAX_ZOOM,
  homeLabelItems, HOME_LABEL_MAX_ZOOM,
  ringLabelItems, RING_LABEL_MAX_ZOOM,
  chipCandidates, fallbackChipSpots,
  placeLabelPass,
  BADGE_OVERHANG_X, BADGE_OVERHANG_Y, chipBoxWithinBadgedBox, hasRatedBadge, withBadgeOverhang,
  verdictWord, WORTH_IT_THRESHOLD, MAYBE_THRESHOLD,
  standDownRegionItems, withStandDownLabels,
  STOOD_PLACE_LABEL_MIN_ZOOM, stoodPlaceCandidates,
} from '../utils/mapLabels.js';
import { MAP_NUDGES, mapDxOffsets, placeWithNudges } from '../utils/labelPlacement.js';
import { withoutBigSeasDuplicates } from '../utils/bigSeasChips.js';
import * as verdictWordModule from '../utils/verdictWord.js';

const spot = (name, rid, rating, driveMinutes = null) => ({
  name, rid, rating, driveMinutes,
});

// The threshold/verdict behaviour itself is pinned once, at its canonical home, in
// `verdictWord.test.js` — `verdictWord` moved there (map-callout-d3-geo-leak fix) so
// `MapCallout.jsx` can import it without also reaching `heatField.js`'s `d3-geo` chain. What is
// still worth pinning HERE is the compatibility contract this file's own doc comment promises:
// `MapLabels.jsx` imports these three names from `mapLabels.js` and must keep
// resolving to the exact same bindings `verdictWord.js` exports — not a copy that could drift.
describe('mapLabels — re-exports verdictWord/WORTH_IT_THRESHOLD/MAYBE_THRESHOLD unchanged', () => {
  it('is the identical binding verdictWord.js exports, not a duplicate', () => {
    expect(verdictWord).toBe(verdictWordModule.verdictWord);
    expect(WORTH_IT_THRESHOLD).toBe(verdictWordModule.WORTH_IT_THRESHOLD);
    expect(MAYBE_THRESHOLD).toBe(verdictWordModule.MAYBE_THRESHOLD);
  });
});

describe('mapLabels — chipBudget (README "Density ramps with zoom")', () => {
  it('is exactly the README formula: round(clamp(6 + (zoom-8.6)*11, 6, 60))', () => {
    expect(chipBudget(8.6)).toBe(6);
    expect(chipBudget(9.6)).toBe(17); // 6 + 1*11 = 17
    expect(chipBudget(10.6)).toBe(28); // 6 + 2*11 = 28
  });

  it('floors at the minimum below the base zoom — never negative, never below 6', () => {
    expect(chipBudget(0)).toBe(6);
    expect(chipBudget(8)).toBe(6);
  });

  it('ceils at the maximum — the bundle\'s 60', () => {
    expect(chipBudget(13.51)).toBe(60); // 6 + 4.91*11 ≈ 60.0
    expect(chipBudget(20)).toBe(60);
  });

  it('pins the two named edges from the task brief: z8.6 and z13', () => {
    expect(chipBudget(8.6)).toBe(6);
    // z13 is below the ceiling (54, not yet 60) — the edge worth pinning here is that it is
    // MID-RAMP, not floored and not yet ceiled, which is what makes it a meaningful boundary to
    // test placement/density behaviour at rather than a degenerate min/max case.
    expect(chipBudget(13)).toBe(54);
  });

  it('rounds rather than truncates', () => {
    // 6 + (8.65 - 8.6) * 11 = 6.55 -> rounds to 7
    expect(chipBudget(8.65)).toBe(7);
  });
});

describe('mapLabels — hottestRegion', () => {
  it('picks the region with the highest MEAN rating', () => {
    const spots = [
      spot('a', 'North', 2), spot('b', 'North', 2),
      spot('c', 'South', 5),
    ];
    expect(hottestRegion(spots)).toBe('South');
  });

  it('ignores non-finite ratings when averaging — an unrated spot does not drag its region cold silently past a real one', () => {
    const spots = [
      spot('a', 'North', null), spot('b', 'North', null),
      spot('c', 'South', 1),
    ];
    // North's mean-of-finite is 0 (no finite readings at all); South's is 1. South wins.
    expect(hottestRegion(spots)).toBe('South');
  });

  it('returns null for an empty catalogue', () => {
    expect(hottestRegion([])).toBeNull();
  });
});

describe('mapLabels — regionLabelItems', () => {
  const project = (s) => [s.lng, s.lat];

  it('one item per distinct region, centred at the projected centroid', () => {
    const spots = [
      { name: 'a', rid: 'North', rating: 3, lat: 10, lng: 0 },
      { name: 'b', rid: 'North', rating: 5, lat: 20, lng: 0 },
      { name: 'c', rid: 'South', rating: 1, lat: 0, lng: 100 },
    ];
    const items = regionLabelItems(spots, project, 9);
    expect(items).toHaveLength(2);
    // project(s) = [lng, lat], so centroid's [x, y] is [mean(lng), mean(lat)] = [0, mean([10,20])].
    const north = items.find((i) => i.rid === 'North');
    expect(north.x).toBe(0);
    expect(north.y).toBe(15);
  });

  it('marks the hottest region and only the hottest region', () => {
    const spots = [
      { name: 'a', rid: 'North', rating: 2, lat: 0, lng: 0 },
      { name: 'b', rid: 'South', rating: 5, lat: 0, lng: 1 },
    ];
    const items = regionLabelItems(spots, project, 9);
    expect(items.find((i) => i.rid === 'South').hot).toBe(true);
    expect(items.find((i) => i.rid === 'North').hot).toBe(false);
  });

  it('is empty at/above REGION_LABEL_MAX_ZOOM (11.2) — self-gated', () => {
    const spots = [{
      name: 'a', rid: 'North', rating: 3, lat: 0, lng: 0,
    }];
    expect(regionLabelItems(spots, project, REGION_LABEL_MAX_ZOOM)).toEqual([]);
    expect(regionLabelItems(spots, project, 12)).toEqual([]);
    expect(regionLabelItems(spots, project, REGION_LABEL_MAX_ZOOM - 0.01)).toHaveLength(1);
  });

  it('is empty for an empty pool', () => {
    expect(regionLabelItems([], project, 9)).toEqual([]);
  });
});

describe('mapLabels — homeLabelItems', () => {
  it('one item below HOME_LABEL_MAX_ZOOM (13), positioned at the home point', () => {
    const items = homeLabelItems({ x: 42, y: 7 }, 9);
    expect(items).toEqual([{ key: 'home', x: 42, y: 7 }]);
  });

  it('is empty at/above the zoom gate', () => {
    expect(homeLabelItems({ x: 0, y: 0 }, HOME_LABEL_MAX_ZOOM)).toEqual([]);
    expect(homeLabelItems({ x: 0, y: 0 }, 15)).toEqual([]);
    expect(homeLabelItems({ x: 0, y: 0 }, HOME_LABEL_MAX_ZOOM - 0.01)).toHaveLength(1);
  });
});

describe('mapLabels — ringLabelItems', () => {
  const base = {
    homePoint: { x: 100, y: 100 },
    zoom: 9,
    ringsWithRadius: [{ mi: 25, minutes: 45, r: 30 }, { mi: 50, minutes: 90, r: 60 }],
    frameHeight: 300,
  };

  it('positions x = home.x + 26, y = home.y - r', () => {
    const items = ringLabelItems({ ...base, reachMeasured: false });
    expect(items).toEqual([
      { key: 'ring:25', x: 126, y: 70, text: '25 mi' },
      { key: 'ring:50', x: 126, y: 40, text: '50 mi' },
    ]);
  });

  it('states DISTANCE by default and DURATION only under reachMeasured — reach-vocabulary honesty', () => {
    const distance = ringLabelItems({ ...base, reachMeasured: false });
    expect(distance.map((i) => i.text)).toEqual(['25 mi', '50 mi']);

    const duration = ringLabelItems({
      ...base, reachMeasured: true, formatDuration: (m) => `${m}min`,
    });
    expect(duration.map((i) => i.text)).toEqual(['45min', '90min']);
  });

  it('drops a ring label whose y falls outside the (10, frameHeight-10) keep-in', () => {
    const items = ringLabelItems({
      ...base,
      reachMeasured: false,
      ringsWithRadius: [{ mi: 25, minutes: 45, r: 95 }], // y = 100-95 = 5, <= 10
    });
    expect(items).toEqual([]);
  });

  it('is empty at/above RING_LABEL_MAX_ZOOM (10.6) — the same gate MapHeatLayer draws the rings at', () => {
    expect(ringLabelItems({ ...base, zoom: RING_LABEL_MAX_ZOOM, reachMeasured: false })).toEqual([]);
    expect(ringLabelItems({ ...base, zoom: 11, reachMeasured: false })).toEqual([]);
  });
});

describe('mapLabels — chipCandidates', () => {
  it('sorts best score first, then nearest', () => {
    const spots = [
      spot('low-far', 'A', 2, 100),
      spot('high', 'A', 5, 50),
      spot('low-near', 'A', 2, 10),
    ];
    const result = chipCandidates({ spots, zoom: 13 });
    expect(result.map((s) => s.name)).toEqual(['high', 'low-near', 'low-far']);
  });

  it('sorts a missing rating and a missing drive time LAST, never first', () => {
    const spots = [
      spot('unrated', 'A', null),
      spot('rated', 'A', 1),
    ];
    expect(chipCandidates({ spots, zoom: 13 }).map((s) => s.name)).toEqual(['rated', 'unrated']);
  });

  it('among equal stars, a served MATCH is the tiebreaker — it survives a budget of one (tide-window-plan.md §3 T4 item 3)', () => {
    // Two SAME-region spots, both out of view: the only slot either can reach is the region's own
    // single guaranteed "best" pick, so whichever the sort puts first is the ONLY one that survives
    // — a real budget-of-one, not merely a position within a longer list. Without the tiebreaker
    // the closer, unmatched spot (drive 5) would win on the sort's OLD final key.
    const notMatched = { ...spot('not-matched', 'A', 4, 5), tideTier: 'miss' };
    const matched = { ...spot('matched', 'A', 4, 50), tideTier: 'match' };
    const result = chipCandidates({
      spots: [notMatched, matched], zoom: 13, inViewNames: new Set(),
    });
    expect(result.map((s) => s.name)).toEqual(['matched']);
  });

  it('⚠️ a MISS is not demoted below a spot with no tide fact at all — the key only promotes a match', () => {
    // Same "budget of one" shape as the promotion test above (both spots share a region and are
    // out of view, so only ONE survives — `bestPerRegion`'s pick, whichever the sort puts first).
    // The loser here carries NO tide fact at all — a bare inland spot — rather than a served
    // miss. A `tideTier === 'match' ? 1 : 0` reads the same `0` for a MISS and for "no fact at
    // all", so this comparator's own "never demotes" claim (design §3) needs a fixture where the
    // two tie on every OTHER key and ONLY a wrongly-written negative score for 'miss' (e.g.
    // `'miss' ? -1 : (match?1:0)`) could move them apart.
    //
    // ⚠️ Order is load-bearing. `missed` is listed FIRST: `Array.prototype.sort` is spec-stable
    // (ES2019+), so the correct comparator (a genuine tie on every key) leaves this exact input
    // order untouched and `missed` survives the budget of one. A demotion mutant would instead
    // compare `ta=-1` (missed) against `tb=0` (inland) and swap them, so `inland` would survive
    // instead — the one difference this test exists to catch. The promotion test above (`matched`
    // last, `notMatched` first) could not also prove this: it already differs on the tide key BY
    // DESIGN, so a demotion mutant and the correct code agree on its answer too.
    const missed = { ...spot('missed', 'A', 4, 5), tideTier: 'miss' };
    const inland = { ...spot('inland', 'A', 4, 5) };
    const result = chipCandidates({ spots: [missed, inland], zoom: 13, inViewNames: new Set() });
    expect(result.map((s) => s.name)).toEqual(['missed']);
  });

  it('tide alignment never overrides a HIGHER star rating — score is still the first sort key', () => {
    const higherNotMatched = { ...spot('higher', 'A', 5, 5), tideTier: 'miss' };
    const lowerMatched = { ...spot('lower', 'A', 4, 5), tideTier: 'match' };
    const result = chipCandidates({ spots: [lowerMatched, higherNotMatched], zoom: 13 });
    expect(result.map((s) => s.name)).toEqual(['higher', 'lower']);
  });

  it('drive time still breaks a tie when neither spot is tide-aligned', () => {
    const spots = [spot('far', 'A', 3, 100), spot('near', 'A', 3, 10)];
    expect(chipCandidates({ spots, zoom: 13 }).map((s) => s.name)).toEqual(['near', 'far']);
  });

  it('always includes the best-in-region candidate, even when it is out of view', () => {
    const spots = [
      spot('best-of-region', 'Remote', 5, 5),
    ];
    const result = chipCandidates({ spots, zoom: 9, inViewNames: new Set() });
    expect(result.map((s) => s.name)).toEqual(['best-of-region']);
  });

  it('caps the in-view slice at chipBudget(zoom), on top of (not instead of) best-per-region', () => {
    // One region whose best is out of view (always included), plus a second region with more
    // in-view spots than the budget allows at this zoom.
    const outOfView = spot('region-best', 'Quiet', 4, 1);
    const inViewSpots = Array.from({ length: 10 }, (_, i) => spot(`v${i}`, 'Busy', 3, i));
    const spots = [outOfView, ...inViewSpots];
    const inViewNames = new Set(inViewSpots.map((s) => s.name));
    const result = chipCandidates({
      spots, zoom: 8.6, inViewNames,
    }); // budget = 6
    expect(result).toHaveLength(1 /* best-per-region */ + 6 /* budget */);
    expect(result.map((s) => s.name)).toContain('region-best');
  });

  it('never lists the same spot twice — the best-per-region pick and the in-view slice can overlap', () => {
    const spots = [spot('only', 'A', 5, 1)];
    const result = chipCandidates({ spots, zoom: 13, inViewNames: new Set(['only']) });
    expect(result).toHaveLength(1);
  });

  it('the selected location always appears, moved to the front, even if it lost every other test', () => {
    const selected = spot('selected', 'Faraway', 1, 999);
    const winners = Array.from({ length: 20 }, (_, i) => spot(`w${i}`, 'Busy', 5, i));
    const spots = [selected, ...winners];
    const result = chipCandidates({
      spots, zoom: 13, inViewNames: new Set(winners.map((s) => s.name)), selectedName: 'selected',
    });
    expect(result[0].name).toBe('selected');
    // And it is not ALSO present a second time further down the list.
    expect(result.filter((s) => s.name === 'selected')).toHaveLength(1);
  });

  it('a selected name absent from `spots` (filtered out) is simply not added — no phantom chip', () => {
    const spots = [spot('a', 'A', 3)];
    const result = chipCandidates({ spots, zoom: 13, selectedName: 'nowhere' });
    expect(result.map((s) => s.name)).toEqual(['a']);
  });

  it('with no inViewNames given, every spot counts as in view (the safe "offer more" default)', () => {
    const spots = Array.from({ length: 3 }, (_, i) => spot(`s${i}`, 'A', 5 - i, i));
    const result = chipCandidates({ spots, zoom: 13 });
    expect(result).toHaveLength(3);
  });

});

describe('mapLabels — chipCandidates: the places a selected topic rings (topic-ring-names-plan.md §5 A1)', () => {
  const ringedSpot = (name, rid, rating) => ({ ...spot(name, rid, rating), topicMarks: [{ type: 'MIST', name: 'Mist' }] });

  it('offers in-view ringed spots after the region bests and before the ordinary budget, outside it', () => {
    const crowd = Array.from({ length: 30 }, (_, i) => spot(`Crowd ${i}`, `R${i}`, 5));
    const ringed = Array.from({ length: 60 }, (_, i) => ringedSpot(`Ring ${i}`, 'Marked region', 1));
    const spots = [...crowd, ...ringed];
    const inViewNames = new Set(spots.map((s) => s.name));
    const names = chipCandidates({ spots, inViewNames, zoom: 8 }).map((s) => s.name);
    // Every ringed spot is offered, though the budget at zoom 8 is 6.
    expect(ringed.every((s) => names.includes(s.name))).toBe(true);
    // A region best survives with 60 ringed spots in play: all thirty R-regions' bests are present.
    expect(crowd.every((s) => names.includes(s.name))).toBe(true);
    // Order: the region bests lead, the ringed block follows.
    const firstRing = names.findIndex((n) => n.startsWith('Ring '));
    expect(names.slice(0, firstRing).every((n) => n.startsWith('Crowd '))).toBe(true);
  });

  it('puts ringed spots ahead of the ordinary spots and does not spend the ordinary budget', () => {
    const ordinary = Array.from({ length: 10 }, (_, i) => spot(`O${i}`, 'A', 5 - i * 0.1));
    const ring = ringedSpot('Stood down', 'A', null);
    const names = chipCandidates({ spots: [...ordinary, ring], zoom: 8 }).map((s) => s.name);
    expect(names.indexOf('Stood down')).toBeLessThan(names.indexOf('O1'));
    // The budget at zoom 8 is 6: O0..O5 are all still offered.
    expect(['O0', 'O1', 'O2', 'O3', 'O4', 'O5'].every((n) => names.includes(n))).toBe(true);
    expect(new Set(names).size).toBe(names.length);
  });

  it('does not offer an out-of-view ringed spot', () => {
    const inside = spot('Inside', 'A', 4);
    const outside = ringedSpot('Outside ring', 'B', 1);
    const keep = spot('B best', 'B', 5);
    const names = chipCandidates({
      spots: [inside, outside, keep], inViewNames: new Set(['Inside']), zoom: 13,
    }).map((s) => s.name);
    expect(names).not.toContain('Outside ring');
    expect(names).toContain('B best');
  });

  it('keeps picks first and the selected location before the ringed spots', () => {
    const pick = { ...spot('Pick', 'A', 2), askPick: { rank: 1, selected: false } };
    const sel = spot('Sel', 'B', 1);
    const ring = ringedSpot('Ring', 'C', 4);
    const names = chipCandidates({ spots: [ring, sel, pick], zoom: 13, selectedName: 'Sel' }).map((s) => s.name);
    expect(names.slice(0, 3)).toEqual(['Pick', 'Sel', 'Ring']);
  });

  it('without topicMarks the output is the same as before', () => {
    const spots = [spot('a', 'A', 5), spot('b', 'A', 3), spot('c', 'B', 4)];
    expect(chipCandidates({ spots, zoom: 13 }).map((s) => s.name)).toEqual(['a', 'c', 'b']);
  });

  it('a big-seas structure that is also ringed keeps its big-seas chip: the pool drops its ordinary chip', () => {
    const structure = ringedSpot('Bamburgh', 'North', 3);
    const all = [structure, spot('Other', 'North', 2)];
    const pool = withoutBigSeasDuplicates(all, [{ name: 'Bamburgh' }]);
    expect(chipCandidates({ spots: pool, zoom: 13 }).map((s) => s.name)).toEqual(['Other']);
    // As the fallback it is offered once, for the case its big-seas chip fails to place.
    expect(fallbackChipSpots({
      spots: all, suppressedNames: new Set(['Bamburgh']), zoom: 13,
    }).map((s) => s.name)).toEqual(['Bamburgh']);
  });
});

describe('mapLabels — chipCandidates: Ask PhotoCast\'s picks (F3)', () => {
  const pickOf = (name, rid, rating, rank, over = {}) => ({
    ...spot(name, rid, rating), askPick: { rank, selected: false, ...over },
  });

  it('⚠️ puts the picks FIRST, in rank order, ahead of better-rated chips', () => {
    const spots = [
      spot('Best', 'A', 5),
      pickOf('Low pick', 'A', 1, 2),
      spot('Good', 'B', 4),
      pickOf('Other pick', 'B', 2, 1),
    ];

    const names = chipCandidates({ spots, zoom: 13 }).map((s) => s.name);

    expect(names.slice(0, 2)).toEqual(['Other pick', 'Low pick']);
    expect(names).toEqual(expect.arrayContaining(['Best', 'Good']));
    expect(new Set(names).size).toBe(names.length);
  });

  it('the CHOSEN pick leads the other picks', () => {
    const spots = [
      pickOf('One', 'A', 3, 1),
      pickOf('Two', 'A', 3, 2, { selected: true }),
      pickOf('Three', 'A', 3, 3),
    ];

    expect(chipCandidates({ spots, zoom: 13 }).map((s) => s.name)).toEqual(['Two', 'One', 'Three']);
  });

  it('offers every pick however low the zoom budget is, in view or not', () => {
    // Zoom 8 gives a budget of 6; thirty better-rated chips fill it. The pick is still offered.
    const crowd = Array.from({ length: 30 }, (_, i) => spot(`Crowd ${i}`, `R${i}`, 5));
    const pick = pickOf('Quiet pick', 'Z', 1, 1);

    const names = chipCandidates({
      spots: [...crowd, pick], inViewNames: new Set(crowd.map((s) => s.name)), zoom: 8,
    }).map((s) => s.name);

    expect(names[0]).toBe('Quiet pick');
  });

  it('puts a pick ahead of the SELECTED location too — the one other thing the order promises', () => {
    const spots = [spot('Selected', 'A', 5), pickOf('The pick', 'B', 1, 1)];

    const names = chipCandidates({ spots, zoom: 13, selectedName: 'Selected' }).map((s) => s.name);

    expect(names).toEqual(['The pick', 'Selected']);
  });

  it('is exactly what it was when no spot is a pick', () => {
    const spots = [spot('B', 'A', 3), spot('A', 'A', 5), spot('C', 'B', 4)];

    expect(chipCandidates({ spots, zoom: 13, selectedName: 'B' }).map((s) => s.name))
      .toEqual(['B', 'A', 'C']);
  });
});

describe('mapLabels — placeLabelPass (the whole greedy priority pass)', () => {
  it('places every item when nothing collides', () => {
    const items = [
      { key: 'a', x: 50, y: 50, w: 10, h: 10 },
      { key: 'b', x: 200, y: 200, w: 10, h: 10 },
    ];
    const placed = placeLabelPass(items, 300, 300);
    expect(placed.size).toBe(2);
    expect(placed.has('a')).toBe(true);
    expect(placed.has('b')).toBe(true);
  });

  it('an earlier item in the array wins the space; a later, colliding one is DROPPED, never stacked', () => {
    // 100×100 boxes at the SAME anchor, comfortably inside the frame (not edge-rejected on their
    // own) but far larger than the ladder's own reach (MAP_NUDGES maxes at ±38px, its dx fallback
    // at ±(50+9)=59px here) — so no nudge can ever separate two same-anchor copies of this size,
    // and the outcome is decided purely by priority order.
    const items = [
      { key: 'first', x: 150, y: 150, w: 100, h: 100 },
      { key: 'second', x: 150, y: 150, w: 100, h: 100 },
    ];
    const placed = placeLabelPass(items, 300, 300);
    expect(placed.has('first')).toBe(true);
    expect(placed.has('second')).toBe(false);
    expect(placed.size).toBe(1);
  });

  it('walks the Map tab\'s own ladder by default, and the ladder it is given when it is given one', () => {
    // A 10x10 box on a 20x20 wall: the default ladder (0, -14, -26 ...) clears it 26px up at dx 0; a ladder of [0, 30]
    // with no dx lands 30px down on the same meridian.
    const wall = [{
      x: 140, y: 140, w: 20, h: 20,
    }];
    const items = [{ key: 'a', x: 150, y: 150, w: 10, h: 10 }];
    expect(placeLabelPass(items, 300, 300, wall).get('a')).toEqual({
      x: 145, y: 119, w: 10, h: 10,
    });
    expect(placeLabelPass(items, 300, 300, wall, { dy: [0, 30], dx: () => [0] }).get('a')).toEqual({
      x: 145, y: 175, w: 10, h: 10,
    });
    // A ladder with one rung and no dx drops an item that rung cannot place.
    expect(placeLabelPass(items, 300, 300, wall, { dy: [0], dx: () => [0] }).size).toBe(0);
  });

  it('pre-seeded obstacles block a candidate exactly like an already-placed label would', () => {
    const obstacles = [{
      x: 0, y: 0, w: 300, h: 300,
    }]; // covers the whole frame
    const items = [{ key: 'a', x: 150, y: 150, w: 10, h: 10 }];
    const placed = placeLabelPass(items, 300, 300, obstacles);
    expect(placed.size).toBe(0);
  });

  it('priority order is the array order — home, then rings, then regions, then chips', () => {
    // Two candidates, named after two different label KINDS, that can only fit one at a time
    // (see the box-size note on the test above); the FIRST in priority order must win regardless
    // of which kind it represents — and reversing the array must reverse the winner, proving it
    // is the ORDER deciding, not anything about "ring" vs "chip" as a category.
    const bigBoxAt = (key) => ({
      key, x: 150, y: 150, w: 250, h: 250,
    });
    const ringFirst = [bigBoxAt('ring:25'), bigBoxAt('chip:somewhere')];
    const placedRingFirst = placeLabelPass(ringFirst, 300, 300);
    expect(placedRingFirst.has('ring:25')).toBe(true);
    expect(placedRingFirst.has('chip:somewhere')).toBe(false);

    const chipFirst = [...ringFirst].reverse();
    const placedChipFirst = placeLabelPass(chipFirst, 300, 300);
    expect(placedChipFirst.has('chip:somewhere')).toBe(true);
    expect(placedChipFirst.has('ring:25')).toBe(false);
  });

  it('does not mutate the obstacles array handed in', () => {
    const obstacles = [{
      x: 0, y: 0, w: 10, h: 10,
    }];
    const before = JSON.parse(JSON.stringify(obstacles));
    placeLabelPass([{
      key: 'a', x: 200, y: 200, w: 10, h: 10,
    }], 300, 300, obstacles);
    expect(obstacles).toEqual(before);
  });
});

describe('mapLabels — placeLabelPass: P4c copy-once equivalence', () => {
  // The pre-P4c algorithm, verbatim: a fresh spread per placement.
  const oldPass = (items, w, h, obstacles = []) => {
    let boxes = obstacles;
    const placed = new Map();
    for (const item of items) {
      const box = placeWithNudges(
        { x: item.x, y: item.y }, { w: item.w, h: item.h }, boxes, w, h,
        { dy: MAP_NUDGES, dx: mapDxOffsets },
      );
      if (box) { boxes = [...boxes, box]; placed.set(item.key, box); }
    }
    return placed;
  };
  const items = [
    { key: 'home', x: 200, y: 150, w: 40, h: 14 },
    { key: 'region:a', x: 210, y: 155, w: 80, h: 14 },
    { key: 'region:b', x: 60, y: 60, w: 70, h: 14 },
    ...Array.from({ length: 14 }, (_, i) => ({
      key: `chip:${i}`, x: 120 + (i % 4) * 22, y: 100 + Math.floor(i / 4) * 9, w: 60, h: 20,
    })),
    { key: 'edge', x: 2, y: 2, w: 60, h: 20 },
    { key: 'off', x: 500, y: 500, w: 60, h: 20 },
  ];
  const obstacles = [{ x: 0, y: 0, w: 120, h: 40 }, { x: 150, y: 90, w: 30, h: 30 }];

  it('produces the identical placement to the spread-per-item algorithm', () => {
    const now = placeLabelPass(items, 400, 300, obstacles);
    const before = oldPass(items, 400, 300, obstacles);
    expect([...now.entries()]).toEqual([...before.entries()]);
    expect(now.size).toBeGreaterThan(3);
    expect(now.size).toBeLessThan(items.length);
  });

  it('never mutates the caller\'s obstacles array', () => {
    const copy = obstacles.map((o) => ({ ...o }));
    const ref = [...obstacles];
    placeLabelPass(items, 400, 300, obstacles);
    expect(obstacles).toHaveLength(ref.length);
    expect(obstacles).toEqual(copy);
  });
});

describe('mapLabels — density integration: the mid-zoom "hole" the bundle recorded (README §6)', () => {
  // "An earlier build stepped straight from 'one name per region' to 'all of them', which left a
  // hole in the middle: 13 named spots in view at county scale and only 2 labelled." This suite
  // reproduces that fixture shape and asserts the continuous ramp does NOT collapse to ~2.
  const REGIONS = ['North', 'South'];
  function fixtureCatalogue() {
    // 13 spots spread widely enough that the placer's collision test never blocks one purely on
    // geometry — the density BUDGET is what this suite is isolating, not collision luck.
    return Array.from({ length: 13 }, (_, i) => ({
      name: `spot-${i}`,
      rid: REGIONS[i % 2],
      rating: 5 - (i % 5),
      driveMinutes: i,
      lat: i * 2,
      lng: i * 2,
    }));
  }

  it('at COUNTY zoom (~9.6), the budget offers well more than 2 of 13 in-view spots', () => {
    const spots = fixtureCatalogue();
    const inViewNames = new Set(spots.map((s) => s.name));
    const zoom = 9.6;
    const candidates = chipCandidates({
      spots, zoom, inViewNames,
    });
    // The bundle's own measured target: "the local set at county scale" — comfortably more than
    // the 2-of-13 the step function produced. chipBudget(9.6) = 17, well above 13, so every spot
    // is offered; the regression this guards is the BUDGET collapsing, not the placer's collision
    // arbitration (which is `placeLabelPass`'s job and tested on its own above).
    expect(candidates.length).toBeGreaterThan(2);
    expect(candidates).toHaveLength(13);
  });

  it('at the REGIONAL GLANCE (z8.6, the budget floor), still offers one candidate per region — never zero', () => {
    const spots = fixtureCatalogue();
    const candidates = chipCandidates({
      spots, zoom: 8.6, inViewNames: new Set(),
    });
    // budget(8.6) = 6, and inViewNames is empty, so only the best-per-region guarantee fires —
    // proving that guarantee alone still names a destination in every region even with nothing
    // "in view" yet (e.g. before the first `moveend`).
    expect(candidates.length).toBe(REGIONS.length);
    expect(new Set(candidates.map((s) => s.rid))).toEqual(new Set(REGIONS));
  });

  it('the budget itself ramps continuously across the county-scale range — no step from ~1 to "all"', () => {
    // Sample the formula at four points between the regional glance and county scale; each step
    // must be a small, gradual climb (never a jump from a tiny number straight to a huge one).
    const samples = [8.6, 9.2, 9.8, 10.4].map(chipBudget);
    for (let i = 1; i < samples.length; i += 1) {
      expect(samples[i]).toBeGreaterThan(samples[i - 1]);
      // Each 0.6-zoom step adds 0.6*11=6.6, rounding to 6 or 7 — nowhere near a "jump to 60".
      expect(samples[i] - samples[i - 1]).toBeLessThanOrEqual(7);
    }
  });

  // LIVE-MEASURED (map-tab-v2-plan.md §3 P8 adversarial review, orchestrator's browser pass): at
  // real DOM sizes on the real map, county zoom 10.5 rendered 8 chips + 4 region names — no hole.
  // At the regional glance (z8.6) the same run measured 4 regions + 7 chips (11 names), best-first,
  // and the z11.2 region gate was crossed cleanly both ways. That live run is the authoritative
  // proof for a real browser's font metrics and real geography; the test below reproduces the
  // SHAPE of the same claim through the real placement pipeline (selection AND collision, not
  // selection alone as the tests above isolate) so a regression is caught in the unit suite too,
  // without needing a browser.
  it('through the REAL placement pass (selection + collision) at county z10.5, final count stays well above 2', () => {
    const spots = fixtureCatalogue();
    const inViewNames = new Set(spots.map((s) => s.name));
    const zoom = 10.5;
    // Spread wide enough (matching the fixture's own "collision never decides this" comment,
    // scaled up) that the placer's own arbitration is not the thing being measured here — the
    // BUDGET collapsing is.
    const project = (s) => [s.lng * 50, s.lat * 50];
    const chips = chipCandidates({ spots, zoom, inViewNames }).map((s) => {
      const [x, y] = project(s);
      return {
        key: `chip:${s.name}`, x, y, w: 60, h: 14,
      };
    });
    const regions = regionLabelItems(spots, project, zoom).map((r) => ({ ...r, w: 70, h: 12 }));
    // Regions first — the README's own priority order (home, rings, regions, THEN chips).
    const placed = placeLabelPass([...regions, ...chips], 1200, 900);
    expect(placed.size).toBeGreaterThan(2);
  });
});

describe('the rated badge\'s overhang (outcome-rating-plan.md §1 #4, §2 #6)', () => {
  const chipAt = (key, x, y) => ({
    key, x, y, w: 30, h: 14,
  });

  it('is 9px right and 7px up — the numbers .wf-rated-badge hangs by', () => {
    expect(BADGE_OVERHANG_X).toBe(9);
    expect(BADGE_OVERHANG_Y).toBe(7);
  });

  it('grows the item by the overhang and shifts its anchor by half of it, so the chip keeps its own place', () => {
    expect(withBadgeOverhang(chipAt('chip:A', 100, 80))).toEqual({
      key: 'chip:A', x: 104.5, y: 76.5, w: 39, h: 21,
    });
  });

  it('chipBoxWithinBadgedBox is the exact inverse: the box the chip would have had without a badge', () => {
    const chip = chipAt('chip:A', 100, 80);
    const reserved = placeLabelPass([withBadgeOverhang(chip)], 800, 500).get('chip:A');
    const plain = placeLabelPass([chip], 800, 500).get('chip:A');
    expect(chipBoxWithinBadgedBox(reserved)).toEqual(plain);
  });

  it('a neighbour that would sit flush beside a bare chip is pushed clear of its badge', () => {
    const a = chipAt('chip:A', 30, 40);
    const b = chipAt('chip:B', 65, 40);
    const bare = placeLabelPass([a, b], 800, 500);
    const badged = placeLabelPass([withBadgeOverhang(a), b], 800, 500);
    // Bare: B sits at its anchor (x 50), flush right of A (A ends at 45).
    expect(bare.get('chip:B').x).toBe(50);
    // The badge hangs to A.right + 9 = 54: B may not start inside it, and was moved.
    const aRight = chipBoxWithinBadgedBox(badged.get('chip:A')).x + a.w;
    expect(badged.get('chip:B').x).toBeGreaterThanOrEqual(aRight + BADGE_OVERHANG_X);
  });

  it('a chip too close to the top edge for its badge is nudged down, never clipped', () => {
    const edge = chipAt('chip:A', 100, 10);
    const bare = placeLabelPass([edge], 800, 500).get('chip:A');
    const badged = placeLabelPass([withBadgeOverhang(edge)], 800, 500).get('chip:A');
    expect(bare.y).toBe(3);
    // The reserved box starts on screen, so the badge, 7px above the chip, is on screen too.
    expect(badged.y).toBeGreaterThanOrEqual(1);
    expect(chipBoxWithinBadgedBox(badged).y - BADGE_OVERHANG_Y).toBeGreaterThanOrEqual(1);
  });
});

describe('hasRatedBadge', () => {
  it('is true for a spot carrying 1..5 or NOT_SEEN, false for none', () => {
    expect(hasRatedBadge({ myRating: 4 })).toBe(true);
    expect(hasRatedBadge({ myRating: 'NOT_SEEN' })).toBe(true);
    expect(hasRatedBadge({ myRating: null })).toBe(false);
    expect(hasRatedBadge({})).toBe(false);
  });

  it('is false for an Ask pick, whatever the record — a pick speaks for its own window', () => {
    expect(hasRatedBadge({ myRating: 4, askPick: { rank: 1 } })).toBe(false);
  });
});

describe('mapLabels — the stood-down region labels (big-seas plan F3)', () => {
  const project = (s) => [s.lng * 10, s.lat * 10];
  const region = (rid, cause, ...pts) => ({
    rid, cause, points: pts.map(([lat, lng]) => ({ lat, lng, rid })),
  });

  it('sits at the centroid of the region\'s STOOD places, under the ordinary label\'s key', () => {
    const items = standDownRegionItems([region('North', 'rain', [54, 2], [56, 4])], project, 9);
    expect(items).toEqual([{
      key: 'region:North', rid: 'North', x: 30, y: 550, hot: false, standDown: 'rain',
    }]);
  });

  it('shares the regions tier zoom gate: nothing at or above 11.2', () => {
    const r = [region('North', 'rain', [54, 2])];
    expect(standDownRegionItems(r, project, REGION_LABEL_MAX_ZOOM - 0.01)).toHaveLength(1);
    expect(standDownRegionItems(r, project, REGION_LABEL_MAX_ZOOM)).toEqual([]);
  });

  it('tolerates no regions and skips a region with an unprojectable centroid', () => {
    expect(standDownRegionItems(undefined, project, 9)).toEqual([]);
    expect(standDownRegionItems([region('North', 'rain', [NaN, 2])], project, 9)).toEqual([]);
  });

  it('REPLACES the region\'s ordinary label and leaves the others alone', () => {
    const ordinary = regionLabelItems(
      [spot('a', 'North', 4), spot('b', 'South', 3)].map((s, i) => ({ ...s, lat: 50 + i, lng: 1 })),
      project,
      9,
    );
    const stood = standDownRegionItems([region('North', 'cloud', [54, 2])], project, 9);
    const merged = withStandDownLabels(ordinary, stood);
    expect(merged.map((m) => m.key).sort()).toEqual(['region:North', 'region:South']);
    expect(merged.find((m) => m.key === 'region:North').standDown).toBe('cloud');
    expect(merged.find((m) => m.key === 'region:South').standDown).toBeUndefined();
  });

  it('substitutes IN PLACE by key, so the region order (and the pass\'s priority) is unchanged', () => {
    const ordinary = [{ key: 'region:A' }, { key: 'region:B' }, { key: 'region:C' }];
    const stood = [{ key: 'region:B', standDown: 'rain' }, { key: 'region:Z', standDown: 'visibility' }];
    const merged = withStandDownLabels(ordinary, stood);
    expect(merged.map((m) => m.key)).toEqual(['region:A', 'region:B', 'region:C', 'region:Z']);
    expect(merged[1].standDown).toBe('rain');
  });

  it('adds the label for a region with no ordinary one (every place stood down)', () => {
    const merged = withStandDownLabels([], standDownRegionItems([region('North', 'visibility', [54, 2])], project, 9));
    expect(merged).toHaveLength(1);
  });

  it('returns the ordinary list untouched when nothing stood down', () => {
    const ordinary = [{ key: 'region:South' }];
    expect(withStandDownLabels(ordinary, [])).toBe(ordinary);
  });
});

describe('stood-down place labels (stood-down-place-labels-plan.md)', () => {
  const place = (key, name, over = {}) => ({
    key, name, lat: 55, lng: -1.5, reason: 'HIGH_CLOUD', driveMinutes: null, ...over,
  });
  const ALL_IN_VIEW = { contains: () => true };

  it('starts at exactly the zoom the region stand-down labels stop at', () => {
    expect(STOOD_PLACE_LABEL_MIN_ZOOM).toBe(REGION_LABEL_MAX_ZOOM);
    const project = () => [10, 10];
    const regions = [{ rid: 'North', cause: 'rain', points: [{ lat: 55, lng: -1.5, rid: 'North' }] }];
    const stood = [place('#1', 'A')];
    const args = (zoom) => ({ stoodPlaces: stood, zoom, bounds: ALL_IN_VIEW, budgetLeft: 5 });

    expect(standDownRegionItems(regions, project, 11.19)).toHaveLength(1);
    expect(stoodPlaceCandidates(args(11.19))).toHaveLength(0);
    expect(standDownRegionItems(regions, project, 11.2)).toHaveLength(0);
    expect(stoodPlaceCandidates(args(11.2))).toHaveLength(1);
  });

  it('keeps only places inside the (unpadded) bounds', () => {
    const inside = place('#1', 'In');
    const outside = place('#2', 'Out', { lat: 60 });
    const bounds = { contains: ([lat]) => lat < 58 };
    const result = stoodPlaceCandidates({
      stoodPlaces: [inside, outside], zoom: 12, bounds, budgetLeft: 9,
    });
    expect(result.map((p) => p.name)).toEqual(['In']);
  });

  it('drops a place that already has a chip, by join key: an id point and a name point', () => {
    const result = stoodPlaceCandidates({
      stoodPlaces: [place('#1', 'Same'), place('@Same', 'Same'), place('#2', 'Same')],
      zoom: 12,
      bounds: ALL_IN_VIEW,
      takenKeys: new Set(['#1', '@Same']),
      budgetLeft: 9,
    });
    // Two places that share a display name are told apart by key, not name.
    expect(result.map((p) => p.key)).toEqual(['#2']);
  });

  it('keeps the selected place first and outside the budget', () => {
    const result = stoodPlaceCandidates({
      stoodPlaces: [place('#1', 'A'), place('#2', 'B'), place('#3', 'C')],
      zoom: 12,
      bounds: ALL_IN_VIEW,
      budgetLeft: 1,
      selectedName: 'C',
    });
    expect(result.map((p) => p.name)).toEqual(['C', 'A']);
  });

  it('keeps the selected place at any zoom and outside the bounds, but still de-duplicated', () => {
    const stoodPlaces = [place('#1', 'A'), place('#2', 'B')];
    const none = { contains: () => false };
    const args = { stoodPlaces, bounds: none, budgetLeft: 0, selectedName: 'B' };
    expect(stoodPlaceCandidates({ ...args, zoom: 10 }).map((p) => p.name)).toEqual(['B']);
    expect(stoodPlaceCandidates({ ...args, zoom: 12 }).map((p) => p.name)).toEqual(['B']);
    expect(stoodPlaceCandidates({ ...args, zoom: 10, takenKeys: new Set(['#2']) })).toEqual([]);
  });

  it('takes at most budgetLeft, none at 0, in the order given (drive time, then name, set by the caller)', () => {
    const stoodPlaces = [place('#1', 'A'), place('#2', 'B'), place('#3', 'C')];
    const base = { stoodPlaces, zoom: 12, bounds: ALL_IN_VIEW };
    expect(stoodPlaceCandidates({ ...base, budgetLeft: 0 })).toEqual([]);
    expect(stoodPlaceCandidates({ ...base, budgetLeft: -3 })).toEqual([]);
    expect(stoodPlaceCandidates({ ...base, budgetLeft: 1 }).map((p) => p.name)).toEqual(['A']);
  });

  it('offers a place inside a picked-out warning once, outside the budget, and spends the budget on the others', () => {
    const stoodPlaces = [place('#1', 'A'), place('#2', 'B'), place('#3', 'C')];
    const result = stoodPlaceCandidates({
      stoodPlaces, zoom: 12, bounds: ALL_IN_VIEW, budgetLeft: 1, warnNames: new Set(['A']),
    });
    expect(result.map((p) => p.name)).toEqual(['A', 'B']);
  });

  it('tolerates no places and no bounds', () => {
    expect(stoodPlaceCandidates({ stoodPlaces: null, zoom: 12, budgetLeft: 3 })).toEqual([]);
    expect(stoodPlaceCandidates({ stoodPlaces: [place('#1', 'A')], zoom: 12, budgetLeft: 3 })).toHaveLength(1);
  });
});

describe('mapLabels — the places inside a picked-out warning (weather-warnings-plan.md section 16.6)', () => {
  const warnSpot = (name, rid, rating) => ({ ...spot(name, rid, rating), warnIn: true });

  it('offers every in-view covered place outside the budget, as ringed places are', () => {
    const crowd = Array.from({ length: 30 }, (_, i) => spot(`Crowd ${i}`, `R${i}`, 5));
    const covered = Array.from({ length: 40 }, (_, i) => warnSpot(`Cover ${i}`, 'Wet region', 1));
    const spots = [...crowd, ...covered];
    const inViewNames = new Set(spots.map((s) => s.name));
    const names = chipCandidates({ spots, inViewNames, zoom: 8 }).map((s) => s.name);
    expect(covered.every((s) => names.includes(s.name))).toBe(true);
    // The region bests still lead, and the covered block follows them.
    const firstCover = names.findIndex((n) => n.startsWith('Cover '));
    expect(names.slice(0, firstCover).every((n) => n.startsWith('Crowd '))).toBe(true);
  });

  it('does not spend the ordinary budget on a covered place: the ordinary slice is still full', () => {
    const ordinary = Array.from({ length: 10 }, (_, i) => spot(`O${i}`, 'A', 5 - i * 0.1));
    const covered = warnSpot('Covered', 'A', null);
    const names = chipCandidates({ spots: [...ordinary, covered], zoom: 8 }).map((s) => s.name);
    expect(['O0', 'O1', 'O2', 'O3', 'O4', 'O5'].every((n) => names.includes(n))).toBe(true);
    expect(names.indexOf('Covered')).toBeLessThan(names.indexOf('O1'));
    expect(new Set(names).size).toBe(names.length);
  });

  it('does not offer an out-of-view covered place', () => {
    const names = chipCandidates({
      spots: [spot('Inside', 'A', 4), warnSpot('Elsewhere', 'B', 1), spot('B best', 'B', 5)],
      inViewNames: new Set(['Inside']),
      zoom: 13,
    }).map((s) => s.name);
    expect(names).not.toContain('Elsewhere');
  });

  it('keeps Ask picks first and the selection before the covered places', () => {
    const pick = { ...spot('Pick', 'A', 2), askPick: { rank: 1, selected: false } };
    const names = chipCandidates({
      spots: [warnSpot('Covered', 'C', 4), spot('Sel', 'B', 1), pick], zoom: 13, selectedName: 'Sel',
    }).map((s) => s.name);
    expect(names.slice(0, 3)).toEqual(['Pick', 'Sel', 'Covered']);
  });

  describe('stood places', () => {
    const stood = (key, name, over = {}) => ({
      key, name, lat: 55, lng: -1.5, reason: 'HIGH_CLOUD', driveMinutes: null, ...over,
    });
    const IN_VIEW = { contains: () => true };

    it('offers the covered ones outside the budget, ahead of the budgeted rest', () => {
      const result = stoodPlaceCandidates({
        stoodPlaces: [stood('#1', 'A'), stood('#2', 'B'), stood('#3', 'Wet'), stood('#4', 'Wet too')],
        zoom: 12,
        bounds: IN_VIEW,
        budgetLeft: 1,
        warnNames: new Set(['Wet', 'Wet too']),
      });
      expect(result.map((p) => p.name)).toEqual(['Wet', 'Wet too', 'A']);
    });

    it('still holds the zoom gate and the in-view test for a covered one', () => {
      const wet = stood('#3', 'Wet');
      expect(stoodPlaceCandidates({
        stoodPlaces: [wet], zoom: 11.19, bounds: IN_VIEW, budgetLeft: 0, warnNames: new Set(['Wet']),
      })).toEqual([]);
      expect(stoodPlaceCandidates({
        stoodPlaces: [wet], zoom: 12, bounds: { contains: () => false }, budgetLeft: 0, warnNames: new Set(['Wet']),
      })).toEqual([]);
    });

    it('is the same as ever with no lens', () => {
      const result = stoodPlaceCandidates({
        stoodPlaces: [stood('#1', 'A'), stood('#2', 'B')], zoom: 12, bounds: IN_VIEW, budgetLeft: 1,
      });
      expect(result.map((p) => p.name)).toEqual(['A']);
    });
  });
});
