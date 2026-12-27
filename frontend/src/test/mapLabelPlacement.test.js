import { describe, it, expect } from 'vitest';
import {
  bottomInsetRect, chipMeasurer, collectObstacles, fallbackChipsFor, measureFrame, measureItem, obstacleSelector,
  placeBadgesAlone, placeLabelFrame, placePickDots, placeStood, restoreBadgedBoxes,
} from '../utils/mapLabelPlacement.js';

/**
 * The measure-then-place pass's steps (code-quality-plan.md §4.1), one case per branch. The placer puts a box
 * centred on its anchor when the air is clear, and otherwise tries 14px steps up and down: a second box of the
 * same size on the same anchor lands 26px above the first. Expected values below are those rules written out.
 */

const node = (w, h) => ({ offsetWidth: w, offsetHeight: h });
const store = (entries = []) => ({ current: new Map(entries) });
const rect = (left, top, width, height) => () => ({
  left, top, width, height, right: left + width, bottom: top + height,
});

const emptyFrame = (over = {}) => ({
  width: 800,
  height: 500,
  homeItems: [],
  ringItems: [],
  regionItems: [],
  bigSeasItems: [],
  chips: [],
  fallbackChips: [],
  stood: [],
  ...over,
});
const emptyRefs = (over = {}) => ({
  homeRef: { current: null },
  ringRefs: store(),
  regionRefs: store(),
  chipRefs: store(),
  seasRefs: store(),
  stoodRefs: store(),
  ...over,
});
const spot = (name, over = {}) => ({ name, rid: 'R', rating: 3, ...over });
const chip = (name, x, y, over = {}) => ({ spot: spot(name, over), x, y });

describe('obstacleSelector', () => {
  it('lists every piece of chrome the label placer works around, joined for one query', () => {
    expect(obstacleSelector().split(', ')).toEqual([
      '[data-testid="wf-map-chrome-tl"] > *',
      '[data-testid="wf-map-chrome-bl"]',
      '[data-testid="wf-topics-column"]',
      '[data-testid="wf-tide-strip"]',
      '[data-testid="wf-tide-upsell"]',
      '[data-testid="wf-map-no-forecast"]',
      '[data-testid="wf-map-no-places"]',
      '[data-testid="wf-win-menu"]',
      '[data-testid="wf-jump-menu"]',
      '[data-testid="wf-filters-panel"]',
      '[data-testid="wf-legend-panel"]',
      '[data-testid="wf-win-panel"]',
      '[data-testid="wf-reg-panel"]',
      '[data-testid="viewline-upsell-chip"]',
      '[data-testid="viewline-upsell-popover"]',
      '[data-testid="photocast-scored-legend"]:not(.wf-map-scored-legend-gone)',
      '[data-testid="map-callout"][data-variant="panel"]',
    ]);
  });
});

describe('bottomInsetRect', () => {
  const container = {
    left: 10, top: 20, width: 400, height: 300,
  };

  it('stands a box of the sheet\'s height on the frame\'s bottom edge', () => {
    expect(bottomInsetRect(container, 100, 64)).toEqual({
      left: 10, top: 220, width: 400, height: 100,
    });
  });

  it('clamps the sheet to leave the top 64px clear for the window pill', () => {
    expect(bottomInsetRect(container, 500, 64)).toEqual({
      left: 10, top: 84, width: 400, height: 236,
    });
    expect(bottomInsetRect(container, 236, 64)).toEqual({
      left: 10, top: 84, width: 400, height: 236,
    });
  });

  it.each([
    ['no inset', container, 0],
    ['a negative inset', container, -20],
    ['a frame no taller than the pill clearance', { ...container, height: 64 }, 100],
    ['a frame shorter than the pill clearance', { ...container, height: 30 }, 100],
  ])('covers nothing for %s', (_label, from, inset) => {
    expect(bottomInsetRect(from, inset, 64)).toBeNull();
  });

  it('covers a single pixel', () => {
    expect(bottomInsetRect(container, 1, 64)).toEqual({
      left: 10, top: 319, width: 400, height: 1,
    });
  });
});

describe('collectObstacles', () => {
  function dom() {
    const wrap = document.createElement('div');
    const container = document.createElement('div');
    wrap.appendChild(container);
    container.getBoundingClientRect = rect(5, 7, 800, 500);
    return { wrap, container, map: { getContainer: () => container } };
  }
  const addChrome = (parent, testid, at) => {
    const el = document.createElement('div');
    el.setAttribute('data-testid', testid);
    el.getBoundingClientRect = at;
    parent.appendChild(el);
    return el;
  };

  it('has no obstacles without a map or a container', () => {
    expect(collectObstacles(null, 100, 64)).toEqual([]);
    expect(collectObstacles({}, 100, 64)).toEqual([]);
    expect(collectObstacles({ getContainer: () => null }, 100, 64)).toEqual([]);
  });

  it('pads each chrome rect by 5px, relative to the frame', () => {
    const { wrap, map } = dom();
    addChrome(wrap, 'wf-map-chrome-bl', rect(15, 17, 200, 40));
    expect(collectObstacles(map, 0, 64)).toEqual([{
      x: 5, y: 5, w: 210, h: 50,
    }]);
  });

  it('seeds the top-left group\'s CHILD ROWS, one obstacle each, never the group\'s own box (Fell F5j T3)', () => {
    const { wrap, map } = dom();
    const group = addChrome(wrap, 'wf-map-chrome-tl', rect(15, 17, 600, 100));
    const toolbar = document.createElement('div');
    toolbar.getBoundingClientRect = rect(15, 17, 600, 36);
    const warning = document.createElement('div');
    warning.getBoundingClientRect = rect(15, 61, 200, 28);
    group.append(toolbar, warning);
    expect(collectObstacles(map, 0, 64)).toEqual([
      {
        x: 5, y: 5, w: 610, h: 46,
      },
      {
        x: 5, y: 49, w: 210, h: 38,
      },
    ]);
  });

  it('seeds the phone\'s topic column, a frame-level sibling of the groups', () => {
    const { wrap, map } = dom();
    addChrome(wrap, 'wf-topics-column', rect(750, 17, 44, 120));
    expect(collectObstacles(map, 0, 64)).toEqual([{
      x: 740, y: 5, w: 54, h: 130,
    }]);
  });

  it('reads the siblings first, then Leaflet\'s own corner inside the container, then the sheet', () => {
    const { wrap, container, map } = dom();
    addChrome(wrap, 'wf-win-menu', rect(105, 107, 10, 20));
    addChrome(wrap, 'wf-map-chrome-bl', rect(15, 17, 200, 40));
    const corner = document.createElement('div');
    corner.className = 'leaflet-bottom leaflet-right';
    corner.getBoundingClientRect = rect(745, 417, 50, 80);
    container.appendChild(corner);
    expect(collectObstacles(map, 100, 64)).toEqual([
      {
        x: 95, y: 95, w: 20, h: 30,
      },
      {
        x: 5, y: 5, w: 210, h: 50,
      },
      {
        x: 735, y: 405, w: 60, h: 90,
      },
      {
        x: -5, y: 395, w: 810, h: 110,
      },
    ]);
  });

  it('ignores an element the selector does not name, and the phone\'s callout card but not the docked panel', () => {
    const { wrap, map } = dom();
    addChrome(wrap, 'some-other-thing', rect(15, 17, 200, 40));
    const card = addChrome(wrap, 'map-callout', rect(300, 300, 100, 100));
    card.setAttribute('data-variant', 'card');
    const panel = addChrome(wrap, 'map-callout', rect(600, 0, 200, 500));
    panel.setAttribute('data-variant', 'panel');
    expect(collectObstacles(map, 0, 64)).toEqual([{
      x: 590, y: -12, w: 210, h: 510,
    }]);
  });

  it('only finds a corner that is a child of the container, not of the wrapper', () => {
    const { wrap, map } = dom();
    const corner = document.createElement('div');
    corner.className = 'leaflet-bottom leaflet-right';
    corner.getBoundingClientRect = rect(745, 417, 50, 80);
    wrap.appendChild(corner);
    expect(collectObstacles(map, 0, 64)).toEqual([]);
  });

  it('works for a container with no parent, seeing only its own corner and the sheet', () => {
    const lone = document.createElement('div');
    lone.getBoundingClientRect = rect(0, 0, 300, 200);
    const corner = document.createElement('div');
    corner.className = 'leaflet-bottom leaflet-right';
    corner.getBoundingClientRect = rect(200, 100, 50, 50);
    lone.appendChild(corner);
    expect(collectObstacles({ getContainer: () => lone }, 40, 64)).toEqual([
      {
        x: 195, y: 95, w: 60, h: 60,
      },
      {
        x: -5, y: 155, w: 310, h: 50,
      },
    ]);
  });
});

describe('measureItem', () => {
  it('adds the node\'s width and height to the base item', () => {
    expect(measureItem({ key: 'k', x: 1, y: 2 }, node(30, 12))).toEqual({
      key: 'k', x: 1, y: 2, w: 30, h: 12,
    });
  });

  it.each([
    ['no node', null],
    ['an undefined node', undefined],
    ['a node with no size', {}],
    ['a zero width', node(0, 12)],
    ['a zero height', node(30, 0)],
    ['a negative width', node(-1, 12)],
    ['a negative height', node(30, -1)],
  ])('has no box for %s', (_label, n) => {
    expect(measureItem({ key: 'k', x: 1, y: 2 }, n)).toBeNull();
  });

  it('keeps a node one pixel across', () => {
    expect(measureItem({ key: 'k', x: 1, y: 2 }, node(1, 1))).toEqual({
      key: 'k', x: 1, y: 2, w: 1, h: 1,
    });
  });
});

describe('chipMeasurer', () => {
  const measure = (chipRefs) => chipMeasurer({ current: chipRefs });

  it('measures a chip under its name', () => {
    expect(measure(new Map([['A', node(60, 17)]]))(chip('A', 100, 200))).toEqual({
      key: 'chip:A', x: 100, y: 200, w: 60, h: 17,
    });
  });

  it('has no box for a chip not rendered or not yet sized', () => {
    expect(measure(new Map())(chip('A', 100, 200))).toBeNull();
    expect(measure(new Map([['A', node(0, 17)]]))(chip('A', 100, 200))).toBeNull();
  });

  it('reserves the rated badge\'s 9px by 7px overhang, shifting the anchor by half of it', () => {
    expect(measure(new Map([['A', node(60, 17)]]))(chip('A', 100, 200, { myRating: 4 }))).toEqual({
      key: 'chip:A', x: 104.5, y: 196.5, w: 69, h: 24,
    });
  });

  it('reserves nothing for a pick, which speaks for no record of the reader\'s here', () => {
    expect(measure(new Map([['A', node(60, 17)]]))(chip('A', 100, 200, { myRating: 4, askPick: { rank: 1 } }))).toEqual({
      key: 'chip:A', x: 100, y: 200, w: 60, h: 17,
    });
  });
});

describe('measureFrame', () => {
  it('measures every tier from its nodes, sorting picks from ordinary chips', () => {
    const frame = emptyFrame({
      homeItems: [{ key: 'home', x: 10, y: 20 }],
      ringItems: [{ key: 'ring:25', x: 30, y: 40, text: '25 mi' }],
      regionItems: [{ key: 'region:R', x: 50, y: 60, rid: 'R' }],
      bigSeasItems: [{
        key: 'bs:9', locationId: 9, name: 'Pier', x: 70, y: 80,
      }],
      chips: [
        chip('Plain', 1, 2),
        chip('Pick', 3, 4, { askPick: { rank: 1 } }),
      ],
    });
    const refs = emptyRefs({
      homeRef: { current: node(40, 12) },
      ringRefs: store([['ring:25', node(41, 13)]]),
      regionRefs: store([['region:R', node(42, 14)]]),
      seasRefs: store([[9, node(43, 15)]]),
      chipRefs: store([['Plain', node(44, 16)], ['Pick', node(45, 17)]]),
    });
    const measured = measureFrame(frame, refs);
    expect(measured.home).toEqual([{
      key: 'home', x: 10, y: 20, w: 40, h: 12,
    }]);
    expect(measured.rings).toEqual([{
      key: 'ring:25', x: 30, y: 40, text: '25 mi', w: 41, h: 13,
    }]);
    expect(measured.regions).toEqual([{
      key: 'region:R', x: 50, y: 60, rid: 'R', w: 42, h: 14,
    }]);
    expect(measured.bigSeas).toEqual([{
      key: 'bs:9', x: 70, y: 80, w: 43, h: 15,
    }]);
    expect(measured.picks).toEqual([{
      key: 'chip:Pick', x: 3, y: 4, w: 45, h: 17,
    }]);
    expect(measured.chips).toEqual([{
      key: 'chip:Plain', x: 1, y: 2, w: 44, h: 16,
    }]);
  });

  it('drops what is not rendered or not sized, tier by tier', () => {
    const frame = emptyFrame({
      homeItems: [{ key: 'home', x: 10, y: 20 }],
      ringItems: [{ key: 'ring:25', x: 30, y: 40 }],
      regionItems: [{ key: 'region:R', x: 50, y: 60 }],
      bigSeasItems: [{
        key: 'bs:9', locationId: 9, name: 'Pier', x: 70, y: 80,
      }],
      chips: [chip('Plain', 1, 2), chip('Pick', 3, 4, { askPick: { rank: 1 } })],
    });
    const measured = measureFrame(frame, emptyRefs());
    expect(measured.home).toEqual([]);
    expect(measured.rings).toEqual([]);
    expect(measured.regions).toEqual([]);
    expect(measured.bigSeas).toEqual([]);
    expect(measured.picks).toEqual([]);
    expect(measured.chips).toEqual([]);
  });

  it('looks a big-seas chip up by its location id and a ring by its key, never by the other', () => {
    const frame = emptyFrame({
      ringItems: [{ key: 'ring:25', x: 30, y: 40 }],
      bigSeasItems: [{
        key: 'bs:9', locationId: 9, name: 'Pier', x: 70, y: 80,
      }],
    });
    const refs = emptyRefs({
      ringRefs: store([['ring:50', node(41, 13)]]),
      seasRefs: store([['bs:9', node(43, 15)]]),
    });
    const measured = measureFrame(frame, refs);
    expect(measured.rings).toEqual([]);
    expect(measured.bigSeas).toEqual([]);
  });

  it('hands back the measurer that placing the fallbacks reuses', () => {
    const refs = emptyRefs({ chipRefs: store([['F', node(10, 10)]]) });
    expect(measureFrame(emptyFrame(), refs).measuredChip(chip('F', 5, 6))).toEqual({
      key: 'chip:F', x: 5, y: 6, w: 10, h: 10,
    });
  });
});

describe('chipMeasurer, with a rated badge and no node', () => {
  it('gives back null, not a badge-grown nothing', () => {
    const measured = chipMeasurer(store());
    expect(measured(chip('Gone', 5, 6, { myRating: 4 }))).toBeNull();
    expect(measured(chip('Gone', 5, 6))).toBeNull();
  });
});

describe('fallbackChipsFor', () => {
  const measured = (c) => ({ key: `chip:${c.spot.name}`, x: c.x, y: c.y });

  it('brings back the ordinary chip of each place whose big-seas chip was not placed', () => {
    const frame = emptyFrame({
      bigSeasItems: [
        { key: 'bs:1', name: 'One' },
        { key: 'bs:2', name: 'Two' },
        { key: 'bs:3', name: 'Three' },
      ],
      fallbackChips: [chip('One', 1, 1), chip('Two', 2, 2), chip('Three', 3, 3)],
    });
    const bigPlaced = new Map([['bs:2', {}]]);
    expect(fallbackChipsFor(frame, bigPlaced, measured)).toEqual([
      { key: 'chip:One', x: 1, y: 1 },
      { key: 'chip:Three', x: 3, y: 3 },
    ]);
  });

  it('brings back none when every big-seas chip was placed, and drops a fallback that cannot be measured', () => {
    const frame = emptyFrame({
      bigSeasItems: [{ key: 'bs:1', name: 'One' }, { key: 'bs:2', name: 'Two' }],
      fallbackChips: [chip('One', 1, 1), chip('Two', 2, 2)],
    });
    expect(fallbackChipsFor(frame, new Map([['bs:1', {}], ['bs:2', {}]]), measured)).toEqual([]);
    expect(fallbackChipsFor(frame, new Map(), (c) => (c.spot.name === 'One' ? null : measured(c)))).toEqual([
      { key: 'chip:Two', x: 2, y: 2 },
    ]);
  });
});

describe('placePickDots', () => {
  const pick = (name, x, y) => chip(name, x, y, { askPick: { rank: 1 } });

  it('draws a pick the pass could not fit as a 25px circle centred on its point, and marks it compact', () => {
    const frame = emptyFrame({ chips: [pick('P', 400, 250)] });
    const placed = new Map();
    const compact = placePickDots(frame, placed, []);
    expect(placed.get('chip:P')).toEqual({
      x: 387.5, y: 237.5, w: 25, h: 25,
    });
    expect([...compact]).toEqual(['P']);
  });

  it('leaves a pick that was placed, and an ordinary chip that was not', () => {
    const frame = emptyFrame({ chips: [pick('Done', 100, 100), chip('Plain', 300, 300)] });
    const box = {
      x: 70, y: 90, w: 60, h: 20,
    };
    const placed = new Map([['chip:Done', box]]);
    const compact = placePickDots(frame, placed, []);
    expect(placed.get('chip:Done')).toBe(box);
    expect(placed.has('chip:Plain')).toBe(false);
    expect(compact.size).toBe(0);
  });

  it('finds clear air near the point when the circle\'s own spot is taken', () => {
    const frame = emptyFrame({ chips: [pick('P', 400, 250)] });
    const taken = {
      x: 380, y: 240, w: 40, h: 20,
    };
    const placed = new Map();
    placePickDots(frame, placed, [taken]);
    expect(placed.get('chip:P')).toEqual({
      x: 387.5, y: 211.5, w: 25, h: 25,
    });
  });

  it('puts the circle on its own point regardless when nothing is clear, clamped into the frame', () => {
    const frame = emptyFrame({ chips: [pick('P', 5, 5)] });
    const wall = {
      x: 0, y: 0, w: 800, h: 500,
    };
    const placed = new Map();
    const compact = placePickDots(frame, placed, [wall]);
    expect(placed.get('chip:P')).toEqual({
      x: 1, y: 1, w: 25, h: 25,
    });
    expect([...compact]).toEqual(['P']);
  });

  it('draws nothing for a pick whose point is outside the frame and has no clear air', () => {
    const frame = emptyFrame({ chips: [pick('P', 900, 250)] });
    const wall = {
      x: 0, y: 0, w: 2000, h: 2000,
    };
    const placed = new Map();
    const compact = placePickDots(frame, placed, [wall]);
    expect(placed.size).toBe(0);
    expect(compact.size).toBe(0);
  });

  it('places the next pick against the circle the last one took', () => {
    const frame = emptyFrame({ chips: [pick('P1', 400, 250), pick('P2', 400, 250)] });
    const placed = new Map();
    placePickDots(frame, placed, []);
    expect(placed.get('chip:P1')).toEqual({
      x: 387.5, y: 237.5, w: 25, h: 25,
    });
    expect(placed.get('chip:P2')).not.toEqual(placed.get('chip:P1'));
  });
});

describe('placeStood', () => {
  const stoodAt = (key, x, y) => ({ place: { key, name: key }, x, y });

  it('places each measured stood label at its point', () => {
    const frame = emptyFrame({ stood: [stoodAt('@S1', 100, 100), stoodAt('@S2', 400, 300)] });
    const placed = new Map();
    placeStood(frame, placed, [], store([['@S1', node(60, 20)], ['@S2', node(80, 20)]]));
    expect([...placed]).toEqual([
      ['stood:@S1', {
        x: 70, y: 90, w: 60, h: 20,
      }],
      ['stood:@S2', {
        x: 360, y: 290, w: 80, h: 20,
      }],
    ]);
  });

  it('works around everything already committed', () => {
    const frame = emptyFrame({ stood: [stoodAt('@S1', 100, 100)] });
    const placed = new Map([['chip:A', {
      x: 70, y: 90, w: 60, h: 20,
    }]]);
    placeStood(frame, placed, [], store([['@S1', node(60, 20)]]));
    expect(placed.get('stood:@S1')).toEqual({
      x: 70, y: 64, w: 60, h: 20,
    });
  });

  it('works around the chrome obstacles', () => {
    const frame = emptyFrame({ stood: [stoodAt('@S1', 100, 100)] });
    const placed = new Map();
    placeStood(frame, placed, [{
      x: 70, y: 90, w: 60, h: 20,
    }], store([['@S1', node(60, 20)]]));
    expect(placed.get('stood:@S1')).toEqual({
      x: 70, y: 64, w: 60, h: 20,
    });
  });

  it('places nothing for a label that is not rendered or has no size', () => {
    const frame = emptyFrame({ stood: [stoodAt('@S1', 100, 100), stoodAt('@S2', 400, 300)] });
    const placed = new Map();
    placeStood(frame, placed, [], store([['@S2', node(0, 20)]]));
    expect(placed.size).toBe(0);
  });

  it('leaves the committed boxes alone when there is nothing to place', () => {
    const placed = new Map([['chip:A', { x: 1, y: 2, w: 3, h: 4 }]]);
    placeStood(emptyFrame(), placed, [], store());
    expect([...placed.keys()]).toEqual(['chip:A']);
  });
});

describe('restoreBadgedBoxes', () => {
  it('draws a badged chip back inside its reserved box: dropping the 7px above and the 9px right', () => {
    const frame = emptyFrame({
      chips: [chip('Badged', 0, 0, { myRating: 3 })],
      fallbackChips: [chip('FallBadged', 0, 0, { myRating: 'NOT_SEEN' })],
    });
    const placed = new Map([
      ['chip:Badged', { x: 100, y: 200, w: 69, h: 24 }],
      ['chip:FallBadged', { x: 10, y: 20, w: 59, h: 27 }],
    ]);
    restoreBadgedBoxes(frame, placed);
    expect(placed.get('chip:Badged')).toEqual({
      x: 100, y: 207, w: 60, h: 17,
    });
    expect(placed.get('chip:FallBadged')).toEqual({
      x: 10, y: 27, w: 50, h: 20,
    });
  });

  it('leaves an unbadged chip, a pick, an unplaced chip and a stood label', () => {
    const frame = emptyFrame({
      chips: [
        chip('Plain', 0, 0),
        chip('Pick', 0, 0, { myRating: 4, askPick: { rank: 1 } }),
        chip('Unplaced', 0, 0, { myRating: 4 }),
      ],
    });
    const plain = { x: 1, y: 2, w: 60, h: 17 };
    const pick = { x: 3, y: 4, w: 60, h: 17 };
    const stood = { x: 5, y: 6, w: 60, h: 17 };
    const placed = new Map([['chip:Plain', plain], ['chip:Pick', pick], ['stood:x', stood]]);
    restoreBadgedBoxes(frame, placed);
    expect(placed.get('chip:Plain')).toBe(plain);
    expect(placed.get('chip:Pick')).toBe(pick);
    expect(placed.get('stood:x')).toBe(stood);
    expect(placed.has('chip:Unplaced')).toBe(false);
  });
});

describe('placeLabelFrame', () => {
  const run = (frame, refs, extra = {}) => placeLabelFrame({
    frame, refs, selectedName: null, seedFor: () => [], ...extra,
  });

  it('places nothing for an empty frame', () => {
    const { placed, compact } = run(emptyFrame(), emptyRefs());
    expect(placed.size).toBe(0);
    expect(compact.size).toBe(0);
  });

  it('serves the tiers in priority order: home, rings, Ask picks, regions, big-seas chips, chips', () => {
    // Nothing contests the air here, so the order the boxes are committed in is the tier order.
    const frame = emptyFrame({
      homeItems: [{ key: 'home', x: 100, y: 50 }],
      ringItems: [{ key: 'ring:25', x: 200, y: 50 }],
      regionItems: [{ key: 'region:R', x: 300, y: 50 }],
      bigSeasItems: [{
        key: 'bs:9', locationId: 9, name: 'Pier', x: 400, y: 50,
      }],
      chips: [chip('Plain', 600, 50), chip('Pick', 500, 50, { askPick: { rank: 1 } })],
    });
    const refs = emptyRefs({
      homeRef: { current: node(60, 20) },
      ringRefs: store([['ring:25', node(60, 20)]]),
      regionRefs: store([['region:R', node(60, 20)]]),
      seasRefs: store([[9, node(60, 20)]]),
      chipRefs: store([['Plain', node(60, 20)], ['Pick', node(60, 20)]]),
    });
    const { placed } = run(frame, refs);
    expect([...placed.keys()]).toEqual(['home', 'ring:25', 'chip:Pick', 'region:R', 'bs:9', 'chip:Plain']);
    expect(placed.get('home')).toEqual({
      x: 70, y: 40, w: 60, h: 20,
    });
  });

  it('gives an earlier tier the anchor\'s own spot and moves the later one 26px up', () => {
    const frame = emptyFrame({
      regionItems: [{ key: 'region:R', x: 400, y: 250 }],
      chips: [chip('Pick', 400, 250, { askPick: { rank: 1 } })],
    });
    const refs = emptyRefs({
      regionRefs: store([['region:R', node(60, 20)]]),
      chipRefs: store([['Pick', node(60, 20)]]),
    });
    const { placed } = run(frame, refs);
    expect(placed.get('chip:Pick')).toEqual({
      x: 370, y: 240, w: 60, h: 20,
    });
    expect(placed.get('region:R')).toEqual({
      x: 370, y: 214, w: 60, h: 20,
    });
  });

  it('puts a fallback chip first when nothing is selected, even ahead of a place named null', () => {
    const frame = emptyFrame({
      bigSeasItems: [{
        key: 'bs:9', locationId: 9, name: 'F', x: 400, y: 250,
      }],
      fallbackChips: [chip('F', 100, 50)],
      chips: [chip('null', 300, 50)],
    });
    const refs = emptyRefs({
      chipRefs: store([['F', node(60, 20)], ['null', node(60, 20)]]),
    });
    const { placed } = run(frame, refs);
    expect([...placed.keys()]).toEqual(['chip:F', 'chip:null']);
  });

  it('gives a big-seas chip the spot before an ordinary chip', () => {
    const frame = emptyFrame({
      bigSeasItems: [{
        key: 'bs:9', locationId: 9, name: 'Pier', x: 400, y: 250,
      }],
      chips: [chip('Plain', 400, 250)],
    });
    const refs = emptyRefs({
      seasRefs: store([[9, node(60, 20)]]),
      chipRefs: store([['Plain', node(60, 20)]]),
    });
    const { placed } = run(frame, refs);
    expect(placed.get('bs:9')).toEqual({
      x: 370, y: 240, w: 60, h: 20,
    });
    expect(placed.get('chip:Plain')).toEqual({
      x: 370, y: 214, w: 60, h: 20,
    });
  });

  it('seeds the pass from the obstacles, reading them for each of its two placement passes', () => {
    const frame = emptyFrame({ chips: [chip('A', 100, 100)] });
    const refs = emptyRefs({ chipRefs: store([['A', node(60, 20)]]) });
    let reads = 0;
    const { placed } = run(frame, refs, {
      seedFor: () => {
        reads += 1;
        return [{
          x: 70, y: 90, w: 60, h: 20,
        }];
      },
    });
    expect(reads).toBe(2);
    expect(placed.get('chip:A')).toEqual({
      x: 70, y: 64, w: 60, h: 20,
    });
  });

  it('drops a label with no clear air, and leaves a pick as its bare circle', () => {
    const frame = emptyFrame({ chips: [chip('Plain', 100, 100), chip('Pick', 300, 300, { askPick: { rank: 1 } })] });
    const refs = emptyRefs({ chipRefs: store([['Plain', node(60, 20)], ['Pick', node(60, 20)]]) });
    const wall = {
      x: 0, y: 0, w: 800, h: 500,
    };
    const { placed, compact } = run(frame, refs, { seedFor: () => [wall] });
    expect(placed.has('chip:Plain')).toBe(false);
    expect(placed.get('chip:Pick')).toEqual({
      x: 287.5, y: 287.5, w: 25, h: 25,
    });
    expect([...compact]).toEqual(['Pick']);
  });

  it('brings back the ordinary chip of a place whose big-seas chip could not be placed', () => {
    const frame = emptyFrame({
      bigSeasItems: [{
        key: 'bs:9', locationId: 9, name: 'Pier', x: 100, y: 100,
      }],
      fallbackChips: [chip('Pier', 100, 100)],
    });
    const refs = emptyRefs({
      seasRefs: store([[9, node(60, 20)]]),
      chipRefs: store([['Pier', node(60, 20)]]),
    });
    // Only the big-seas chip's own spot is taken: the first pass fails it, so the fallback chip is offered.
    const taken = [{
      x: 0, y: 0, w: 800, h: 500,
    }];
    const none = run(frame, refs, { seedFor: () => taken });
    expect([...none.placed.keys()]).toEqual([]);
    const clear = run(frame, refs);
    expect([...clear.placed.keys()]).toEqual(['bs:9']);
  });

  it('offers the fallback chip when its big-seas chip is too wide for the frame', () => {
    const frame = emptyFrame({
      width: 100,
      height: 40,
      bigSeasItems: [{
        key: 'bs:9', locationId: 9, name: 'Pier', x: 50, y: 20,
      }],
      fallbackChips: [chip('Pier', 50, 20)],
    });
    const refs = emptyRefs({
      seasRefs: store([[9, node(120, 30)]]),
      chipRefs: store([['Pier', node(40, 10)]]),
    });
    const { placed } = run(frame, refs);
    expect([...placed.keys()]).toEqual(['chip:Pier']);
  });

  it('places stood-down labels after everything else, in the air nothing wanted', () => {
    const frame = emptyFrame({
      chips: [chip('A', 100, 100)],
      stood: [{ place: { key: '@S1', name: 'S1' }, x: 100, y: 100 }],
    });
    const refs = emptyRefs({
      chipRefs: store([['A', node(60, 20)]]),
      stoodRefs: store([['@S1', node(60, 20)]]),
    });
    const { placed } = run(frame, refs);
    expect(placed.get('chip:A')).toEqual({
      x: 70, y: 90, w: 60, h: 20,
    });
    expect(placed.get('stood:@S1')).toEqual({
      x: 70, y: 64, w: 60, h: 20,
    });
  });

  it('places a badged chip as its reserved box and draws it back inside', () => {
    const frame = emptyFrame({ chips: [chip('Badged', 100, 100, { myRating: 4 })] });
    const refs = emptyRefs({ chipRefs: store([['Badged', node(60, 20)]]) });
    const { placed } = run(frame, refs);
    // Reserved: anchor (104.5, 96.5), 69x27, centred -> (70, 83). Drawn: 7px lower, 9px narrower, 7px shorter.
    expect(placed.get('chip:Badged')).toEqual({
      x: 70, y: 90, w: 60, h: 20,
    });
  });

  it('keeps the selected chip ahead of the fallback chips in its tier', () => {
    const frame = emptyFrame({
      bigSeasItems: [{
        key: 'bs:9', locationId: 9, name: 'Pier', x: 400, y: 250,
      }],
      chips: [chip('Sel', 100, 100), chip('Other', 100, 100)],
      fallbackChips: [chip('Pier', 100, 100)],
    });
    const refs = emptyRefs({
      seasRefs: store([[9, node(60, 20)]]),
      chipRefs: store([['Sel', node(60, 20)], ['Other', node(60, 20)], ['Pier', node(60, 20)]]),
    });
    const wallAtSeas = {
      x: 300, y: 200, w: 200, h: 100,
    };
    const selected = run(frame, refs, { selectedName: 'Sel', seedFor: () => [wallAtSeas] });
    expect(selected.placed.get('chip:Sel')).toEqual({
      x: 70, y: 90, w: 60, h: 20,
    });
    expect(selected.placed.get('chip:Pier')).toEqual({
      x: 70, y: 64, w: 60, h: 20,
    });
    const none = run(frame, refs, { selectedName: null, seedFor: () => [wallAtSeas] });
    expect(none.placed.get('chip:Pier')).toEqual({
      x: 70, y: 90, w: 60, h: 20,
    });
  });
});

describe('placeBadgesAlone', () => {
  const marks = (n) => Array.from({ length: n }, (_, i) => ({ type: `T${i}`, name: `Topic ${i}` }));
  const marked = (name, x, y, n = 1, over = {}) => ({ spot: spot(name, { topicMarks: marks(n), ...over }), x, y });
  const box = (x, y, w, h) => ({
    x, y, w, h,
  });

  it('puts the badges of a marked place with no label on its point, sized by arithmetic (n x 22 + gaps)', () => {
    const frame = emptyFrame({
      marked: [marked('One', 400, 250, 1), marked('Two', 200, 250, 2), marked('Three', 600, 250, 3)],
    });
    const placed = new Map();
    placeBadgesAlone(frame, placed, [], new Set());
    expect(placed.get('topic:One')).toEqual(box(389, 239, 22, 22));
    expect(placed.get('topic:Two')).toEqual(box(177, 239, 46, 22));
    expect(placed.get('topic:Three')).toEqual(box(565, 239, 70, 22));
  });

  it('writes nothing for a place whose ordinary chip was placed', () => {
    const frame = emptyFrame({ marked: [marked('Has', 400, 250)] });
    const placed = new Map([['chip:Has', box(370, 240, 60, 20)]]);
    placeBadgesAlone(frame, placed, [], new Set());
    expect(placed.has('topic:Has')).toBe(false);
  });

  it('writes nothing for a place whose big-seas chip was placed, but does for one whose big-seas chip was not', () => {
    const frame = emptyFrame({
      marked: [marked('Pier', 400, 250), marked('Jetty', 100, 100)],
      bigSeasItems: [{ key: 'bs:1', name: 'Pier' }, { key: 'bs:2', name: 'Jetty' }],
    });
    const placed = new Map([['bs:1', box(370, 240, 60, 20)]]);
    placeBadgesAlone(frame, placed, [], new Set());
    expect(placed.has('topic:Pier')).toBe(false);
    expect(placed.has('topic:Jetty')).toBe(true);
  });

  it('draws a compact pick\'s badges alone: its rank circle hides the inner ones', () => {
    const frame = emptyFrame({ marked: [marked('Pick', 400, 250, 1, { askPick: { rank: 1 } })] });
    const placed = new Map([['chip:Pick', box(387, 237, 25, 25)]]);
    placeBadgesAlone(frame, placed, [], new Set(['Pick']));
    expect(placed.has('topic:Pick')).toBe(true);
  });

  it('nudges up and down on its own ladder (0, -14, 14, -24, 24) and never sideways', () => {
    const at = (obstacles) => {
      const placed = new Map();
      placeBadgesAlone(emptyFrame({ marked: [marked('B', 400, 250)] }), placed, obstacles, new Set());
      return placed.get('topic:B');
    };
    // Boxes are 22 tall centred on y = 250: the rungs' tops are 239, 225, 253, 215 and 263. A 1px wall blocks the rungs it
    // overlaps (padded 2px): 256 blocks 0 and +14; 244 blocks 0 and -14; 232 blocks -14 and -24.
    const wall = (y) => box(300, y, 200, 1);
    expect(at([]).y).toBe(239);
    expect(at([wall(256)]).y).toBe(225);
    expect(at([wall(244)]).y).toBe(253);
    expect(at([wall(244), wall(256)]).y).toBe(215);
    expect(at([wall(244), wall(256), wall(232)]).y).toBe(263);
    // Every rung stays on the place's own meridian.
    expect(at([wall(244), wall(256)]).x).toBe(389);
    // Past the last rung the group is forced onto its own point, not moved further.
    expect(at([box(300, 150, 200, 200)])).toEqual(box(389, 239, 22, 22));
  });

  it('draws a group that fits nowhere anyway, clamped into the frame, and commits its box', () => {
    const frame = emptyFrame({ marked: [marked('Corner', 5, 5, 2)] });
    const placed = new Map();
    placeBadgesAlone(frame, placed, [box(0, 0, 800, 500)], new Set());
    expect(placed.get('topic:Corner')).toEqual(box(1, 1, 46, 22));
  });

  it('draws nothing for a place whose point is outside the frame', () => {
    const placed = new Map();
    placeBadgesAlone(emptyFrame({ marked: [marked('Off', 900, 250)] }), placed, [], new Set());
    expect(placed.has('topic:Off')).toBe(false);
  });

  it('keeps clear of what is already committed, and a frame with no marked list is untouched', () => {
    const placed = new Map([['chip:Other', box(380, 239, 60, 22)]]);
    placeBadgesAlone(emptyFrame({ marked: [marked('B', 400, 250)] }), placed, [], new Set());
    expect(placed.get('topic:B').y).toBe(215);
    const untouched = new Map();
    placeBadgesAlone(emptyFrame(), untouched, [], new Set());
    expect(untouched.size).toBe(0);
  });

  it('runs inside the whole pass before the stood labels, which then keep clear of the committed badges', () => {
    const frame = emptyFrame({
      marked: [marked('Lost', 400, 250)],
      stood: [{ place: { key: 'S', name: 'Stoodland' }, x: 400, y: 250 }],
    });
    const refs = emptyRefs({ stoodRefs: store([['S', node(60, 14)]]) });
    const { placed } = placeLabelFrame({
      frame, refs, selectedName: null, seedFor: () => [],
    });
    expect(placed.get('topic:Lost')).toEqual(box(389, 239, 22, 22));
    const stood = placed.get('stood:S');
    const badges = placed.get('topic:Lost');
    const overlap = stood.x < badges.x + badges.w && badges.x < stood.x + stood.w
      && stood.y < badges.y + badges.h && badges.y < stood.y + stood.h;
    expect(overlap).toBe(false);
  });
});
