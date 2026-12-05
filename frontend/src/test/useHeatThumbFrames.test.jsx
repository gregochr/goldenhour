import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';

vi.mock('../utils/heatField.js', async (importOriginal) => {
  const real = await importOriginal();
  return { ...real, drawGeo: vi.fn() };
});

import { drawGeo } from '../utils/heatField.js';
import { POINT_SCORE_INDEX } from '../utils/heatSpots.js';
import { useHeatThumbFrames } from '../hooks/useHeatThumbFrames.js';

const AM = { key: '2026-12-05:SUNRISE', date: '2026-12-05', verdict: 'GO', confidence: 'high' };
const PM = { key: '2026-12-05:SUNSET', date: '2026-12-05', verdict: 'GO', confidence: 'high', hotRegionName: 'North' };
const MATRIX = { days: [{ date: '2026-12-05', am: AM, pm: PM }] };
const FITTO = { fit: true };

/** A well whose width the layout reports, optionally inside a hidden fold. */
function canvasIn(width, hidden = false) {
  return { parentElement: { clientWidth: width, closest: () => (hidden ? {} : null) } };
}

function inputs(overrides = {}) {
  return {
    cards: [AM, PM],
    pointSets: new Map([[AM.key, [{ id: 1 }]], [PM.key, [{ id: 2 }]]]),
    stoodSets: new Map(),
    fieldReachById: new Map(),
    plateHatched: () => false,
    unratedFor: () => null,
    fitTo: FITTO,
    todayStr: '2026-12-05',
    frameAspect: 0.8,
    colourMode: 'verdict',
    framed: [{ rid: 'North', lng: 1, lat: 2 }],
    scopeNames: ['North'],
    origin: null,
    homeCoords: { lat: 5, lon: 4 },
    shaped: false,
    groundSets: null,
    matrix: MATRIX,
    quietDates: new Set(),
    quietOpen: new Set(),
    ...overrides,
  };
}

const projection = ([x, y]) => [x * 10, y * 10];

beforeEach(() => {
  drawGeo.mockReset();
  drawGeo.mockReturnValue(projection);
});

describe('useHeatThumbFrames: paint', () => {
  it('starts with no frames and no placements', () => {
    const { result } = renderHook(() => useHeatThumbFrames(inputs()));
    expect(result.current.frames).toEqual(new Map());
    expect(result.current.labelPlacements).toEqual(new Map());
  });

  it('draws each card with a canvas, in card order, at its own well width', () => {
    const { result } = renderHook(() => useHeatThumbFrames(inputs()));
    const amCanvas = canvasIn(200);
    const pmCanvas = canvasIn(0);
    act(() => {
      result.current.paint({
        width: 150, canvases: new Map([[PM.key, pmCanvas], [AM.key, amCanvas]]),
      });
    });
    expect(drawGeo.mock.calls.map((c) => c.slice(0, 5))).toEqual([
      [amCanvas, 200, 160, [{ id: 1 }], POINT_SCORE_INDEX],
      [pmCanvas, 150, 120, [{ id: 2 }], POINT_SCORE_INDEX],
    ]);
    expect(drawGeo.mock.calls[0][5]).toMatchObject({ grid: 4, hatch: false, fit: FITTO, conf: 1 });
  });

  it('records one frame per card the kernel drew, with home and region anchors', () => {
    const { result } = renderHook(() => useHeatThumbFrames(inputs()));
    act(() => {
      result.current.paint({ width: 150, canvases: new Map([[AM.key, canvasIn(200)], [PM.key, canvasIn(100)]]) });
    });
    expect(result.current.frames).toEqual(new Map([
      [AM.key, {
        width: 200, height: 160, home: [40, 50], regions: [{ name: 'North', x: 10, y: 20 }], tiny: true, hot: null,
      }],
      [PM.key, {
        width: 100, height: 80, home: [40, 50], regions: [{ name: 'North', x: 10, y: 20 }], tiny: true, hot: 'North',
      }],
    ]));
  });

  it('skips a card with no canvas', () => {
    const { result } = renderHook(() => useHeatThumbFrames(inputs()));
    act(() => { result.current.paint({ width: 150, canvases: new Map([[PM.key, canvasIn(100)]]) }); });
    expect(drawGeo).toHaveBeenCalledTimes(1);
    expect([...result.current.frames.keys()]).toEqual([PM.key]);
  });

  it('skips a card whose well sits inside a hidden fold', () => {
    const { result } = renderHook(() => useHeatThumbFrames(inputs()));
    act(() => {
      result.current.paint({
        width: 150, canvases: new Map([[AM.key, canvasIn(200, true)], [PM.key, canvasIn(100)]]),
      });
    });
    expect(drawGeo).toHaveBeenCalledTimes(1);
    expect([...result.current.frames.keys()]).toEqual([PM.key]);
  });

  it('paints at the gate width when the canvas has no well', () => {
    const { result } = renderHook(() => useHeatThumbFrames(inputs({ cards: [AM] })));
    act(() => { result.current.paint({ width: 150, canvases: new Map([[AM.key, { parentElement: null }]]) }); });
    expect(drawGeo.mock.calls[0].slice(1, 3)).toEqual([150, 120]);
  });

  it('leaves a card the kernel declines out of the frames', () => {
    drawGeo.mockReturnValueOnce(null).mockReturnValueOnce(projection);
    const { result } = renderHook(() => useHeatThumbFrames(inputs()));
    act(() => {
      result.current.paint({ width: 150, canvases: new Map([[AM.key, canvasIn(200)], [PM.key, canvasIn(100)]]) });
    });
    expect([...result.current.frames.keys()]).toEqual([PM.key]);
  });

  it('replaces the frames wholesale on every paint', () => {
    const { result } = renderHook(() => useHeatThumbFrames(inputs()));
    act(() => { result.current.paint({ width: 150, canvases: new Map([[AM.key, canvasIn(200)]]) }); });
    expect([...result.current.frames.keys()]).toEqual([AM.key]);
    act(() => { result.current.paint({ width: 150, canvases: new Map([[PM.key, canvasIn(100)]]) }); });
    expect([...result.current.frames.keys()]).toEqual([PM.key]);
  });

  it('asks the plate-hatched and unrated-for predicates about the card being painted', () => {
    const plateHatched = vi.fn(() => true);
    const unratedFor = vi.fn(() => [{ id: 9 }]);
    const { result } = renderHook(() => useHeatThumbFrames(inputs({ cards: [AM], plateHatched, unratedFor })));
    act(() => { result.current.paint({ width: 150, canvases: new Map([[AM.key, canvasIn(200)]]) }); });
    expect(plateHatched).toHaveBeenCalledWith(AM);
    expect(unratedFor).toHaveBeenCalledWith(AM);
    const options = drawGeo.mock.calls[0][5];
    expect(options.hatch).toBe(true);
    expect(options).not.toHaveProperty('unrated');
  });
});

describe('useHeatThumbFrames: paint identity', () => {
  it('keeps the same paint across a rerender with the same inputs', () => {
    const fixed = inputs();
    const { result, rerender } = renderHook(() => useHeatThumbFrames(fixed));
    const first = result.current.paint;
    rerender();
    expect(result.current.paint).toBe(first);
  });

  it('makes a new paint when the colour mode changes, though nothing else does', () => {
    const fixed = inputs();
    const { result, rerender } = renderHook(({ colourMode }) => useHeatThumbFrames({ ...fixed, colourMode }), {
      initialProps: { colourMode: 'verdict' },
    });
    const first = result.current.paint;
    rerender({ colourMode: 'temp' });
    expect(result.current.paint).not.toBe(first);
  });

  it('makes a new paint when the cards change', () => {
    const fixed = inputs();
    const { result, rerender } = renderHook(({ cards }) => useHeatThumbFrames({ ...fixed, cards }), {
      initialProps: { cards: [AM] },
    });
    const first = result.current.paint;
    rerender({ cards: [AM, PM] });
    expect(result.current.paint).not.toBe(first);
  });
});

describe('useHeatThumbFrames: label placement', () => {
  const node = (w, h) => ({ offsetWidth: w, offsetHeight: h });

  it('places a registered home label once a paint has produced its frame', () => {
    const { result } = renderHook(() => useHeatThumbFrames(inputs({ cards: [AM] })));
    act(() => { result.current.registerLabelNode(`${AM.key}::home`, node(20, 10)); });
    act(() => { result.current.paint({ width: 300, canvases: new Map([[AM.key, canvasIn(300)]]) }); });
    const placement = result.current.labelPlacements.get(AM.key);
    expect(placement.home).toEqual({ x: 30, y: 45, w: 20, h: 10 });
    expect(placement.frame).toBe(result.current.frames.get(AM.key));
    expect(placement.regions.size).toBe(0);
  });

  it('places a registered region label under its name', () => {
    const { result } = renderHook(() => useHeatThumbFrames(inputs({
      cards: [AM], homeCoords: null, framed: [{ rid: 'North', lng: 10, lat: 10 }],
    })));
    act(() => { result.current.registerLabelNode(`${AM.key}::region::North`, node(20, 10)); });
    act(() => { result.current.paint({ width: 300, canvases: new Map([[AM.key, canvasIn(300)]]) }); });
    expect(result.current.labelPlacements.get(AM.key).regions.get('North')).toEqual({ x: 90, y: 95, w: 20, h: 10 });
  });

  it('does not place a label whose node was unregistered', () => {
    const { result } = renderHook(() => useHeatThumbFrames(inputs({ cards: [AM] })));
    act(() => { result.current.registerLabelNode(`${AM.key}::home`, node(20, 10)); });
    act(() => { result.current.registerLabelNode(`${AM.key}::home`, null); });
    act(() => { result.current.paint({ width: 300, canvases: new Map([[AM.key, canvasIn(300)]]) }); });
    expect(result.current.labelPlacements.get(AM.key).home).toBeNull();
  });

  it('keeps a registered node when another key is unregistered', () => {
    const { result } = renderHook(() => useHeatThumbFrames(inputs({ cards: [AM] })));
    act(() => { result.current.registerLabelNode(`${AM.key}::home`, node(20, 10)); });
    act(() => { result.current.registerLabelNode('other', null); });
    act(() => { result.current.paint({ width: 300, canvases: new Map([[AM.key, canvasIn(300)]]) }); });
    expect(result.current.labelPlacements.get(AM.key).home).not.toBeNull();
  });

  it('clears a card’s placement when a later paint no longer draws it', () => {
    const { result } = renderHook(() => useHeatThumbFrames(inputs()));
    act(() => { result.current.paint({ width: 300, canvases: new Map([[AM.key, canvasIn(300)], [PM.key, canvasIn(300)]]) }); });
    expect([...result.current.labelPlacements.keys()]).toEqual([AM.key, PM.key]);
    act(() => { result.current.paint({ width: 300, canvases: new Map([[PM.key, canvasIn(300)]]) }); });
    expect([...result.current.labelPlacements.keys()]).toEqual([PM.key]);
  });
});

describe('useHeatThumbFrames: measureKey', () => {
  const folded = {
    days: [
      { date: 'd0', am: { key: 'd0a', away: false }, pm: null },
      { date: 'd1', am: { key: 'd1a', away: false }, pm: null },
    ],
  };

  it('is the first placed card of the matrix', () => {
    const { result } = renderHook(() => useHeatThumbFrames(inputs()));
    expect(result.current.measureKey).toBe(AM.key);
  });

  it('moves past a folded quiet day and back when the reader opens it', () => {
    const { result, rerender } = renderHook(
      ({ quietOpen }) => useHeatThumbFrames(inputs({ matrix: folded, quietDates: new Set(['d0']), quietOpen })),
      { initialProps: { quietOpen: new Set() } },
    );
    expect(result.current.measureKey).toBe('d1a');
    rerender({ quietOpen: new Set(['d0']) });
    expect(result.current.measureKey).toBe('d0a');
  });

  it('is null when the matrix places no card', () => {
    const { result } = renderHook(() => useHeatThumbFrames(inputs({ matrix: { days: [] } })));
    expect(result.current.measureKey).toBeNull();
  });

  it('does not change when an input it ignores changes', () => {
    const { result, rerender } = renderHook(({ todayStr }) => useHeatThumbFrames(inputs({ todayStr })), {
      initialProps: { todayStr: '2026-12-05' },
    });
    const first = result.current.measureKey;
    rerender({ todayStr: '2026-12-06' });
    expect(result.current.measureKey).toBe(first);
  });
});
