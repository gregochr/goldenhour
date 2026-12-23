import {
  describe, it, expect, vi, afterEach,
} from 'vitest';
import { cleanup, renderHook } from '@testing-library/react';
import useLocationSheetHandoff from '../hooks/useLocationSheetHandoff.js';

const ASK = {
  id: 1, name: 'Whitby', regionName: 'North East', inPlan: false, date: '2026-10-05', targetType: 'SUNSET', nonce: 1,
};

/** The hook over recording stand-ins, mounted with no handoff; {@code arrive} then delivers one. */
function draw({ mounted = null, mapOpen = true } = {}) {
  const calls = [];
  const record = (name) => vi.fn((...args) => calls.push([name, ...args]));
  const input = {
    locationSheetHandoff: mounted, mapOpen, closeMap: record('closeMap'), closeShellLayers: record('closeLayers'),
    setSheetSpot: record('spot'), setSheetWindowKey: record('window'),
    screenHeadingNode: vi.fn(() => ({ focus: record('heading') })),
    askOpenerRef: { current: 'stale' }, sheetTabReturnRef: { current: false },
  };
  const view = renderHook((props) => useLocationSheetHandoff(props), { initialProps: input });
  return {
    calls, input, arrive: (handoff) => view.rerender({ ...input, locationSheetHandoff: handoff }),
  };
}

function control(inPlaceSlot) {
  const host = document.body.appendChild(document.createElement('div'));
  if (inPlaceSlot) host.setAttribute('data-place-slot', '');
  return host.appendChild(document.createElement('button'));
}

afterEach(() => {
  cleanup();
  document.body.innerHTML = '';
  vi.restoreAllMocks();
});

describe('useLocationSheetHandoff', () => {
  it('a peek closes the other layers, then opens the place on the map\'s window', () => {
    const hook = draw();
    hook.arrive(ASK);
    expect(hook.calls).toEqual([
      ['closeLayers'],
      ['spot', { id: 1, name: 'Whitby', regionName: 'North East' }],
      ['window', '2026-10-05:SUNSET'],
    ]);
    expect(hook.input.sheetTabReturnRef.current).toBe(false);
    expect(hook.input.askOpenerRef.current).toBeNull();
  });

  it('`inPlan` closes the map view first and marks the return to the screen', () => {
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((run) => { run(); return 0; });
    const hook = draw();
    hook.arrive({ ...ASK, inPlan: true });
    expect(hook.calls[0]).toEqual(['closeMap', { restoreFocus: false }]);
    expect(hook.calls[1]).toEqual(['closeLayers']);
    expect(hook.calls.at(-1)).toEqual(['heading']);
    expect(hook.input.sheetTabReturnRef.current).toBe(true);
  });

  it('`inPlan` with the view already shut closes no view', () => {
    const hook = draw({ mapOpen: false });
    hook.arrive({ ...ASK, inPlan: true });
    expect(hook.input.closeMap).not.toHaveBeenCalled();
  });

  it('fills what a place lacks, and focuses no window without both halves', () => {
    const hook = draw();
    hook.arrive({ date: null, targetType: null, nonce: 1 });
    expect(hook.calls).toContainEqual(['spot', { id: null, name: '', regionName: null }]);
    expect(hook.calls).toContainEqual(['window', null]);

    hook.arrive({ date: '2026-10-05', targetType: null, nonce: 2 });
    expect(hook.calls.filter(([name]) => name === 'window')).toEqual([['window', null], ['window', null]]);
  });

  it.each([
    ['inside the panel over Ask', true],
    ['anywhere else', false],
  ])('remembers an opener only from %s', (_where, inPlaceSlot) => {
    const hook = draw();
    const opener = control(inPlaceSlot);
    hook.arrive({ ...ASK, opener });
    expect(hook.input.askOpenerRef.current).toEqual(inPlaceSlot ? { node: opener, overView: true } : null);
  });

  it.each([
    ['the route that leaves the view (`inPlan`)', { inPlan: true }, true],
    ['a view that was not open', { inPlan: false }, false],
  ])('does not record the view as under the sheet for %s', (_route, extra, mapOpen) => {
    const hook = draw({ mapOpen });
    hook.arrive({ ...ASK, ...extra, opener: control(true) });
    expect(hook.input.askOpenerRef.current.overView).toBe(false);
  });

  it('acts once per nonce, and not on one already there at mount', () => {
    const hook = draw({ mounted: ASK });
    hook.arrive({ ...ASK });
    hook.arrive(null);
    expect(hook.calls).toEqual([]);

    hook.arrive({ ...ASK, nonce: 2 });
    const once = hook.calls.length;
    hook.arrive({ ...ASK, nonce: 2 });
    expect(hook.calls).toHaveLength(once);

    hook.arrive({ ...ASK, nonce: 3 });
    expect(hook.calls).toHaveLength(once * 2);
  });
});
