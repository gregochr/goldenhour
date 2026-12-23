import {
  describe, it, expect, vi,
} from 'vitest';
import { renderHook } from '@testing-library/react';
import useFindPicks from '../hooks/useFindPicks.js';

const CARDS = [{ date: '2026-10-05' }, { date: '2026-10-06' }];

/** The hook over recording stand-ins; {@code calls} keeps the order the picks act in. */
function draw(over = {}) {
  const calls = [];
  const record = (name) => vi.fn((...args) => calls.push([name, ...args]));
  const input = {
    heatStripCards: CARDS, forecastDates: null, mapOpen: false, overtake: record('overtake'),
    onFindOnMap: record('onMap'), sheetFromFindRef: { current: false }, areaFromFindRef: { current: false },
    openSheetLayer: record('layer'), openWindowOnMap: record('window'), setOrigin: record('origin'),
    setAreaSheet: record('area'), ...over,
  };
  const view = renderHook((props) => useFindPicks(props), { initialProps: input });
  return { ...view, calls, input, picks: () => view.result.current };
}

const SPOT = { id: 3, name: 'Whitby' };
const REGION = { id: 7, name: 'North York Moors & Coast' };
const AREA = { id: 1, name: "Hadrian's Wall", locationIds: [3, 4] };

describe('useFindPicks', () => {
  it('offers only the windows the map\'s control reaches, and follows both inputs', () => {
    const hook = draw();
    expect(hook.picks().mapFindWindows).toBe(CARDS);
    const dates = ['2026-10-06'];
    hook.rerender({ ...hook.input, forecastDates: dates });
    expect(hook.picks().mapFindWindows).toEqual([CARDS[1]]);
    const later = [{ date: '2026-10-06', key: 'new' }];
    hook.rerender({ ...hook.input, forecastDates: dates, heatStripCards: later });
    expect(hook.picks().mapFindWindows).toEqual(later);
  });

  it.each([
    ['a place', (p) => p.pickFindLocation(SPOT), { kind: 'location', id: 3, name: 'Whitby' }],
    ['a region', (p) => p.pickFindRegion(REGION), { kind: 'region', name: REGION.name }],
    ['an area', (p) => p.pickFindArea(AREA), { kind: 'area', id: 1, name: AREA.name, ids: [3, 4] }],
  ])('over the map, %s overtakes the Ask pick and then goes to the pane alone', (_what, pick, sent) => {
    const hook = draw({ mapOpen: true });
    pick(hook.picks());
    expect(hook.calls).toEqual([['overtake'], ['onMap', sent]]);
    expect(hook.input.sheetFromFindRef.current).toBe(false);
    expect(hook.input.areaFromFindRef.current).toBe(false);
  });

  it('sends a place with no id as null, and manages with no pane listening', () => {
    const hook = draw({ mapOpen: true });
    hook.picks().pickFindLocation({ name: 'Somewhere' });
    expect(hook.calls[1]).toEqual(['onMap', { kind: 'location', id: null, name: 'Somewhere' }]);
    const deaf = draw({ mapOpen: true, onFindOnMap: null });
    expect(() => deaf.picks().pickFindRegion(REGION)).not.toThrow();
  });

  it('on the screen, a place opens its sheet and remembers it came from Find', () => {
    const hook = draw();
    hook.picks().pickFindLocation(SPOT);
    expect(hook.calls).toEqual([['layer', { spot: SPOT }]]);
    expect(hook.input.sheetFromFindRef.current).toBe(true);
  });

  it('on the screen, a region clears the sheets and moves the origin, where there is one to move', () => {
    const hook = draw();
    hook.picks().pickFindRegion(REGION);
    expect(hook.calls).toEqual([['layer', null], ['origin', REGION]]);
    const rootless = draw({ setOrigin: undefined });
    expect(() => rootless.picks().pickFindRegion(REGION)).not.toThrow();
  });

  it('on the screen, an area clears the sheets, opens its own and remembers it came from Find', () => {
    const hook = draw();
    hook.picks().pickFindArea(AREA);
    expect(hook.calls).toEqual([['layer', null], ['area', AREA]]);
    expect(hook.input.areaFromFindRef.current).toBe(true);
  });

  it('a window goes to the map door from anywhere', () => {
    const hook = draw({ mapOpen: true });
    hook.picks().pickFindWindow('2026-10-05:SUNSET');
    expect(hook.calls).toEqual([['window', '2026-10-05:SUNSET']]);
  });
});
