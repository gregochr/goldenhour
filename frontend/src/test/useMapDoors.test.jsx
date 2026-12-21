import {
  describe, it, expect, vi, beforeEach, afterEach,
} from 'vitest';
import { useLayoutEffect } from 'react';
import { renderHook } from '@testing-library/react';
import useMapDoors from '../hooks/useMapDoors.js';
import { closeWithMotion, openWithMotion, thumbnailOf } from '../utils/mapMotion.js';
import { warmStackedChunks } from '../components/shell/shellChunks.js';

/**
 * The map view's doors hook (shell-app-split-plan.md W7b): the one opener and its body, the closers, the doors ref, the
 * Plan producers' `showOnMap` and the registration with `App`. The motion helpers and the chunk warmer are mocks, so
 * each test reads exactly what the hook handed them; the door table, the route table and `openMapDoor` are real, so
 * what reaches `onOpenMapTab` is the real payload.
 */
vi.mock('../utils/mapMotion.js', () => ({
  openWithMotion: vi.fn(),
  closeWithMotion: vi.fn(),
  thumbnailOf: vi.fn(),
}));
vi.mock('../components/shell/shellChunks.js', () => ({ warmStackedChunks: vi.fn() }));

const DATE = '2026-12-22';
const NIGHT = { kind: 'aurora', date: DATE };
const WHITBY = { id: 11, name: 'Whitby' };
/** A trigger that is its own door: the request's `trigger` wins and is sent whole. */
const TRIGGER = { kind: 'astro', date: DATE };
const THUMB = { thumb: true };

/** Every input the hook reads, with spies for what it writes. */
function makeInputs(overrides = {}) {
  return {
    hasMapPane: true,
    mapOpen: false,
    mapOpenRef: { current: false },
    mapFromRef: { current: null },
    mapFocusReturnRef: { current: 'restore' },
    mapTitleRef: { current: { focus: vi.fn() } },
    setMapView: vi.fn(),
    setMapRoute: vi.fn(),
    setMapNote: vi.fn(),
    locations: [WHITBY],
    outlierKeys: new Set(['Whitby|2026-12-22|SUNSET']),
    ratingLens: { minRating: 4 },
    reachLens: { tier: { limitMinutes: 60 } },
    onOpenMapTab: vi.fn(),
    closeShellLayers: vi.fn(),
    registerOpenMap: vi.fn(),
    ...overrides,
  };
}

function mountDoors(overrides = {}) {
  const inputs = makeInputs(overrides);
  const view = renderHook((props) => useMapDoors(props), { initialProps: inputs });
  return { ...view, inputs };
}

const opened = () => openWithMotion.mock.calls[0][0];
/** Presses `openMap` with this request on a fresh mount, and returns the inputs, so a test reads what was written. */
function openWith(request, overrides = {}) {
  const { result, inputs } = mountDoors(overrides);
  result.current.openMap(request);
  return inputs;
}
/** Presses `openMap`, lets the morph finish (its `onDone`), and returns the inputs. */
function finishMorph(overrides = {}) {
  const inputs = openWith(undefined, { mapOpenRef: { current: true }, ...overrides });
  opened().onDone();
  return inputs;
}
/** The one `inPlace` an `openMap` asks the motion for. */
const inPlaceOf = (overrides) => {
  openWith({ trigger: TRIGGER }, overrides);
  return opened().inPlace;
};
const holdMotion = () => openWithMotion.mockImplementation(() => {});
const elements = [];
function addElement(tag = 'button') {
  const node = document.createElement(tag);
  document.body.appendChild(node);
  elements.push(node);
  return node;
}

beforeEach(() => {
  openWithMotion.mockReset();
  openWithMotion.mockImplementation(({ update }) => update());
  closeWithMotion.mockReset();
  closeWithMotion.mockImplementation(({ update }) => update());
  thumbnailOf.mockReset();
  thumbnailOf.mockReturnValue(THUMB);
  warmStackedChunks.mockReset();
});

afterEach(() => {
  elements.splice(0).forEach((node) => node.remove());
  vi.restoreAllMocks();
});

describe('openMap: the motion it asks for', () => {
  it('names the thumbnail of the element the door was pressed on as the source', () => {
    const button = addElement();
    const { result } = mountDoors();
    result.current.openMap({ from: button });
    expect(thumbnailOf).toHaveBeenCalledExactlyOnceWith(button);
    expect(opened().source).toBe(THUMB);
  });

  it('is not in place while the view is closed', () => {
    expect(inPlaceOf({})).toBe(false);
  });

  it('is in place while the view is open on this render', () => {
    expect(inPlaceOf({ mapOpen: true })).toBe(true);
  });

  it('is in place while only the ref says the view is open (an older closure)', () => {
    expect(inPlaceOf({ mapOpenRef: { current: true } })).toBe(true);
  });

  it('asks for a load-time open only for exactly true', () => {
    openWith({ loadTime: true });
    expect(opened().loadTime).toBe(true);
  });

  it('does not take a truthy loadTime for a load-time open', () => {
    openWith({ loadTime: 1 });
    expect(opened().loadTime).toBe(false);
  });

  it('is not a load-time open by default', () => {
    openWith();
    expect(opened().loadTime).toBe(false);
  });
});

describe('openMap: the element a door was pressed on', () => {
  const SVG = () => document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  const shownFrom = (from) => ({ loadTime: false, from });

  it('keeps an element the door passed', () => {
    const button = addElement();
    expect(openWith({ from: button }).setMapView).toHaveBeenCalledExactlyOnceWith(shownFrom(button));
  });

  it('falls back to the focused element when the door passed none', () => {
    const button = addElement();
    button.focus();
    expect(openWith().setMapView).toHaveBeenCalledExactlyOnceWith(shownFrom(button));
  });

  it('falls back to the focused element when the door passed a node that is not an HTML element', () => {
    const button = addElement();
    button.focus();
    expect(openWith({ from: SVG() }).setMapView).toHaveBeenCalledExactlyOnceWith(shownFrom(button));
  });

  it('has no element when nothing but the body holds focus', () => {
    expect(openWith().setMapView).toHaveBeenCalledExactlyOnceWith(shownFrom(null));
  });

  it('has no element when the document element holds focus', () => {
    vi.spyOn(document, 'activeElement', 'get').mockReturnValue(document.documentElement);
    expect(openWith().setMapView).toHaveBeenCalledExactlyOnceWith(shownFrom(null));
  });

  it('has no element when the focused node is not an HTML element', () => {
    vi.spyOn(document, 'activeElement', 'get').mockReturnValue(SVG());
    expect(openWith().setMapView).toHaveBeenCalledExactlyOnceWith(shownFrom(null));
  });

  it('reads the pressed element now, not when a deferred body runs', () => {
    const button = addElement();
    button.focus();
    holdMotion();
    const { result, inputs } = mountDoors();
    result.current.openMap();
    addElement().focus();
    opened().update();
    expect(inputs.setMapView).toHaveBeenCalledExactlyOnceWith({ loadTime: false, from: button });
  });
});

describe('openMap: focus after a morph', () => {
  const TITLE_FOCUS = { preventScroll: true };

  it('moves no focus while the view is not open', () => {
    const inputs = finishMorph({ mapOpenRef: { current: false } });
    expect(inputs.mapTitleRef.current.focus).not.toHaveBeenCalled();
  });

  it('puts focus on the title of an open view when nothing holds focus', () => {
    expect(finishMorph().mapTitleRef.current.focus).toHaveBeenCalledExactlyOnceWith(TITLE_FOCUS);
  });

  it('puts focus on the title when the document element holds focus', () => {
    vi.spyOn(document, 'activeElement', 'get').mockReturnValue(document.documentElement);
    expect(finishMorph().mapTitleRef.current.focus).toHaveBeenCalledExactlyOnceWith(TITLE_FOCUS);
  });

  it('puts focus on the title when the document has no active element', () => {
    vi.spyOn(document, 'activeElement', 'get').mockReturnValue(null);
    expect(finishMorph().mapTitleRef.current.focus).toHaveBeenCalledExactlyOnceWith(TITLE_FOCUS);
  });

  it('leaves focus alone when an element holds it', () => {
    addElement().focus();
    expect(finishMorph().mapTitleRef.current.focus).not.toHaveBeenCalled();
  });

  it('does not throw when the view has no title to focus', () => {
    expect(() => finishMorph({ mapTitleRef: { current: null } })).not.toThrow();
  });
});

describe('openMap: the body', () => {
  it('hands App the door as one payload', () => {
    const inputs = openWith({ trigger: TRIGGER });
    expect(inputs.onOpenMapTab).toHaveBeenCalledExactlyOnceWith({
      kind: 'astro',
      date: DATE,
      outlierKeys: inputs.outlierKeys,
      inPlace: false,
      minRating: 4,
      limitMinutes: 60,
    });
  });

  it('closes the layers under the door once', () => {
    const inputs = openWith({ trigger: TRIGGER });
    expect(inputs.closeShellLayers).toHaveBeenCalledTimes(1);
  });

  it('closes the layers before it hands the door over', () => {
    const calls = [];
    const { result } = mountDoors({
      closeShellLayers: () => calls.push('layers'), onOpenMapTab: () => calls.push('door'),
    });
    result.current.openMap({ trigger: TRIGGER });
    expect(calls).toEqual(['layers', 'door']);
  });

  it('marks the door in place when the view is already open', () => {
    const inputs = openWith({ trigger: TRIGGER }, { mapOpen: true });
    expect(inputs.onOpenMapTab.mock.calls[0][0].inPlace).toBe(true);
  });

  it('decides in place again when the body runs, from the ref', () => {
    holdMotion();
    const inputs = openWith({ trigger: TRIGGER });
    inputs.mapOpenRef.current = true;
    opened().update();
    expect(inputs.onOpenMapTab.mock.calls[0][0].inPlace).toBe(true);
  });

  it('adds the camera frame to the door when the request names one', () => {
    const inputs = openWith({ trigger: TRIGGER, frame: 'home-and-place' });
    expect(inputs.onOpenMapTab.mock.calls[0][0].frame).toBe('home-and-place');
  });

  it('resolves a place by id against the roster', () => {
    const inputs = openWith({ window: { date: DATE, eventType: 'SUNSET' }, focus: { kind: 'location', id: 11 } });
    expect(inputs.onOpenMapTab.mock.calls[0][0].locationName).toBe('Whitby');
  });

  it('only closes the layers when the request makes no door', () => {
    const inputs = openWith();
    expect(inputs.onOpenMapTab).not.toHaveBeenCalled();
    expect(inputs.closeShellLayers).toHaveBeenCalledTimes(1);
  });

  it('only closes the layers when App offers no Map door', () => {
    const inputs = openWith({ trigger: TRIGGER }, { onOpenMapTab: null });
    expect(inputs.closeShellLayers).toHaveBeenCalledTimes(1);
  });

  it('shows the view with the pressed element when it was closed', () => {
    const button = addElement();
    const inputs = openWith({ trigger: TRIGGER, from: button, loadTime: true });
    expect(inputs.setMapView).toHaveBeenCalledExactlyOnceWith({ loadTime: true, from: button });
  });

  it('seeds the address from the date, event and place of the window', () => {
    const { result, inputs } = mountDoors();
    result.current.openMap({
      window: { date: DATE, eventType: 'SUNSET' }, focus: { kind: 'location', id: 11, name: 'Whitby' },
    });
    expect(inputs.setMapRoute).toHaveBeenCalledExactlyOnceWith({ date: DATE, eventType: 'SUNSET', locationId: 11 });
  });

  it('seeds the address from the door when the request has no window', () => {
    const inputs = openWith({ trigger: NIGHT });
    expect(inputs.setMapRoute).toHaveBeenCalledExactlyOnceWith({ date: DATE, eventType: 'AURORA', locationId: null });
  });

  it('seeds no address when the request has no date', () => {
    const inputs = openWith();
    expect(inputs.setMapRoute).toHaveBeenCalledExactlyOnceWith(null);
  });

  it('warms the stacked chunks when the view opens', () => {
    openWith();
    expect(warmStackedChunks).toHaveBeenCalledTimes(1);
  });

  it('does not show the view again when it is already open', () => {
    const inputs = openWith({ trigger: TRIGGER }, { mapOpen: true });
    expect(inputs.setMapView).not.toHaveBeenCalled();
  });

  it('does not reseed the address when the view is already open', () => {
    const inputs = openWith({ trigger: TRIGGER }, { mapOpen: true });
    expect(inputs.setMapRoute).not.toHaveBeenCalled();
  });

  it('does not warm the chunks when the view is already open', () => {
    openWith({ trigger: TRIGGER }, { mapOpen: true });
    expect(warmStackedChunks).not.toHaveBeenCalled();
  });

  it('does not seed an address when there is no map pane', () => {
    const inputs = openWith({ trigger: NIGHT }, { hasMapPane: false });
    expect(inputs.setMapRoute).not.toHaveBeenCalled();
  });

  it('does not warm the chunks when there is no map pane', () => {
    openWith({ trigger: TRIGGER }, { hasMapPane: false });
    expect(warmStackedChunks).not.toHaveBeenCalled();
  });

  it('does not show the view when there is no map pane', () => {
    const inputs = openWith({ trigger: TRIGGER }, { hasMapPane: false });
    expect(inputs.setMapView).not.toHaveBeenCalled();
  });

  it('still hands the door over when there is no map pane', () => {
    const inputs = openWith({ trigger: TRIGGER }, { hasMapPane: false });
    expect(inputs.onOpenMapTab).toHaveBeenCalledTimes(1);
  });

  it('sets the note from the request', () => {
    const inputs = openWith({ note: 'Not forecast yet' });
    expect(inputs.setMapNote).toHaveBeenCalledExactlyOnceWith('Not forecast yet');
  });

  it('sets a null note when the request has none', () => {
    const inputs = openWith();
    expect(inputs.setMapNote).toHaveBeenCalledExactlyOnceWith(null);
  });

  it('sets the note even when the view is already open', () => {
    const inputs = openWith({ note: 'again' }, { mapOpen: true });
    expect(inputs.setMapNote).toHaveBeenCalledExactlyOnceWith('again');
  });
});

describe('closeMap', () => {
  it('sets the view to null', () => {
    const { result, inputs } = mountDoors();
    result.current.closeMap();
    expect(inputs.setMapView).toHaveBeenCalledExactlyOnceWith(null);
  });

  it('clears the note', () => {
    const { result, inputs } = mountDoors();
    result.current.closeMap();
    expect(inputs.setMapNote).toHaveBeenCalledExactlyOnceWith(null);
  });

  it('asks for focus to be restored by default', () => {
    const { result, inputs } = mountDoors({ mapFocusReturnRef: { current: 'skip' } });
    result.current.closeMap();
    expect(inputs.mapFocusReturnRef.current).toBe('restore');
  });

  it('asks for focus to be skipped when the route places it itself', () => {
    const { result, inputs } = mountDoors();
    result.current.closeMap({ restoreFocus: false });
    expect(inputs.mapFocusReturnRef.current).toBe('skip');
  });

  it('asks for focus to be restored when restoreFocus is true', () => {
    const { result, inputs } = mountDoors({ mapFocusReturnRef: { current: 'skip' } });
    result.current.closeMap({ restoreFocus: true });
    expect(inputs.mapFocusReturnRef.current).toBe('restore');
  });
});

describe('closeMapAnimated', () => {
  it('names the thumbnail of the element the view was opened from', () => {
    const from = addElement();
    const { result } = mountDoors({ mapFromRef: { current: from } });
    result.current.closeMapAnimated();
    expect(thumbnailOf).toHaveBeenCalledExactlyOnceWith(from);
    expect(closeWithMotion.mock.calls[0][0].source).toBe(THUMB);
  });

  it('names the view\'s own root as the frame', () => {
    const frame = addElement('div');
    frame.setAttribute('data-map-screen', '');
    const { result } = mountDoors();
    result.current.closeMapAnimated();
    expect(closeWithMotion.mock.calls[0][0].frame).toBe(frame);
  });

  it('has no frame when the view is not drawn', () => {
    const { result } = mountDoors();
    result.current.closeMapAnimated();
    expect(closeWithMotion.mock.calls[0][0].frame).toBeNull();
  });

  it('closes the view when the transition runs its update', () => {
    const { result, inputs } = mountDoors();
    result.current.closeMapAnimated();
    expect(inputs.setMapView).toHaveBeenCalledExactlyOnceWith(null);
  });

  it('asks for focus to be restored when the transition runs its update', () => {
    const { result, inputs } = mountDoors({ mapFocusReturnRef: { current: 'skip' } });
    result.current.closeMapAnimated();
    expect(inputs.mapFocusReturnRef.current).toBe('restore');
  });

  it('closes nothing until the transition runs its update', () => {
    closeWithMotion.mockImplementation(() => {});
    const { result, inputs } = mountDoors();
    result.current.closeMapAnimated();
    expect(inputs.setMapView).not.toHaveBeenCalled();
  });
});

describe('showOnMap', () => {
  it('is undefined when App offers no Map door', () => {
    const { result } = mountDoors({ onOpenMapTab: null });
    expect(result.current.showOnMap).toBeUndefined();
  });

  it('is a function when App offers a Map door', () => {
    const { result } = mountDoors();
    expect(result.current.showOnMap).toBeTypeOf('function');
  });

  it('is the same function on every render', () => {
    const { result, rerender, inputs } = mountDoors();
    const first = result.current.showOnMap;
    rerender({ ...inputs, onOpenMapTab: vi.fn(), locations: [] });
    expect(result.current.showOnMap).toBe(first);
  });

  it('is the same function again after the door returns', () => {
    const { result, rerender, inputs } = mountDoors();
    const first = result.current.showOnMap;
    rerender({ ...inputs, onOpenMapTab: null });
    rerender({ ...inputs, onOpenMapTab: vi.fn() });
    expect(result.current.showOnMap).toBe(first);
  });

  it('sends a plain date as the event door', () => {
    const { result, inputs } = mountDoors();
    result.current.showOnMap(DATE, 'SUNRISE');
    expect(inputs.onOpenMapTab).toHaveBeenCalledExactlyOnceWith({
      kind: 'event',
      date: DATE,
      eventType: 'SUNRISE',
      outlierKeys: inputs.outlierKeys,
      inPlace: false,
      minRating: 4,
      limitMinutes: 60,
    });
  });

  it('sends a named place as the location door', () => {
    const { result, inputs } = mountDoors();
    result.current.showOnMap(DATE, 'SUNSET', 'Whitby');
    expect(inputs.onOpenMapTab.mock.calls[0][0].kind).toBe('location');
    expect(inputs.onOpenMapTab.mock.calls[0][0].locationName).toBe('Whitby');
  });

  it('sends a handoff object as its own kind of door', () => {
    const { result, inputs } = mountDoors();
    result.current.showOnMap({ kind: 'astro', date: DATE });
    expect(inputs.onOpenMapTab.mock.calls[0][0].kind).toBe('astro');
  });

  it('is a no-op when a layout effect calls it before the doors are refreshed', () => {
    const inputs = makeInputs();
    renderHook((props) => {
      const doors = useMapDoors(props);
      useLayoutEffect(() => { doors.showOnMap(DATE, 'SUNRISE'); }, [doors]);
      return doors;
    }, { initialProps: inputs });
    expect(inputs.onOpenMapTab).not.toHaveBeenCalled();
  });

  it('reaches the latest render\'s door, not the one it was first built with', () => {
    const { result, rerender, inputs } = mountDoors();
    const showOnMap = result.current.showOnMap;
    const later = vi.fn();
    rerender({ ...inputs, onOpenMapTab: later });
    showOnMap(DATE, 'SUNRISE');
    expect(later).toHaveBeenCalledTimes(1);
  });

  it('does not reach the door of the render it was first built with', () => {
    const { result, rerender, inputs } = mountDoors();
    const showOnMap = result.current.showOnMap;
    rerender({ ...inputs, onOpenMapTab: vi.fn() });
    showOnMap(DATE, 'SUNRISE');
    expect(inputs.onOpenMapTab).not.toHaveBeenCalled();
  });
});

describe('the registration with App', () => {
  it('registers the pair of doors once on mount', () => {
    const { inputs } = mountDoors();
    expect(inputs.registerOpenMap).toHaveBeenCalledExactlyOnceWith({
      open: expect.any(Function),
      close: expect.any(Function),
    });
  });

  it('opens the view through the registered open', () => {
    const { inputs } = mountDoors();
    inputs.registerOpenMap.mock.calls[0][0].open({ trigger: TRIGGER });
    expect(inputs.onOpenMapTab).toHaveBeenCalledTimes(1);
  });

  it('hands the registered open\'s request on whole', () => {
    const { inputs } = mountDoors();
    inputs.registerOpenMap.mock.calls[0][0].open({ note: 'from the banner' });
    expect(inputs.setMapNote).toHaveBeenCalledExactlyOnceWith('from the banner');
  });

  it('closes the view through the registered close', () => {
    const { inputs } = mountDoors();
    inputs.registerOpenMap.mock.calls[0][0].close();
    expect(inputs.setMapView).toHaveBeenCalledExactlyOnceWith(null);
  });

  it('hands the registered close\'s options on', () => {
    const { inputs } = mountDoors();
    inputs.registerOpenMap.mock.calls[0][0].close({ restoreFocus: false });
    expect(inputs.mapFocusReturnRef.current).toBe('skip');
  });

  it('is not made again when the same registrar renders again', () => {
    const { rerender, inputs } = mountDoors();
    rerender({ ...inputs, onOpenMapTab: vi.fn() });
    expect(inputs.registerOpenMap).toHaveBeenCalledTimes(1);
  });

  it('withdraws from the old registrar when it changes', () => {
    const { rerender, inputs } = mountDoors();
    rerender({ ...inputs, registerOpenMap: vi.fn() });
    expect(inputs.registerOpenMap).toHaveBeenLastCalledWith(null);
  });

  it('registers with the new registrar when it changes', () => {
    const { rerender, inputs } = mountDoors();
    const next = vi.fn();
    rerender({ ...inputs, registerOpenMap: next });
    expect(next).toHaveBeenCalledExactlyOnceWith({ open: expect.any(Function), close: expect.any(Function) });
  });

  it('withdraws on unmount', () => {
    const { unmount, inputs } = mountDoors();
    unmount();
    expect(inputs.registerOpenMap.mock.calls.map(([doors]) => doors === null)).toEqual([false, true]);
  });

  it('reaches this render\'s roster through the registered open', () => {
    const { rerender, inputs } = mountDoors({ locations: [] });
    rerender({ ...inputs, locations: [WHITBY] });
    inputs.registerOpenMap.mock.calls[0][0].open({
      window: { date: DATE, eventType: 'SUNSET' }, focus: { kind: 'location', id: 11 },
    });
    expect(inputs.onOpenMapTab.mock.calls[0][0].locationName).toBe('Whitby');
  });

  it('refreshes the doors before it registers, so a registrar that opens at once reaches them', () => {
    const register = vi.fn((doors) => doors?.open({ trigger: TRIGGER }));
    const { inputs } = mountDoors({ registerOpenMap: register });
    expect(inputs.onOpenMapTab).toHaveBeenCalledTimes(1);
  });

  it('tolerates having no registrar', () => {
    const { unmount } = mountDoors({ registerOpenMap: null });
    expect(() => unmount()).not.toThrow();
  });
});

describe('what the hook hands the shell', () => {
  it('returns exactly the four doors', () => {
    const { result } = mountDoors();
    expect(Object.keys(result.current).sort()).toEqual(['closeMap', 'closeMapAnimated', 'openMap', 'showOnMap']);
  });

  it('re-creates openMap on every render, as before', () => {
    const { result, rerender, inputs } = mountDoors();
    const first = result.current.openMap;
    rerender(inputs);
    expect(result.current.openMap).not.toBe(first);
  });

  it('re-creates closeMap on every render, as before', () => {
    const { result, rerender, inputs } = mountDoors();
    const first = result.current.closeMap;
    rerender(inputs);
    expect(result.current.closeMap).not.toBe(first);
  });

  it('re-creates closeMapAnimated on every render, as before', () => {
    const { result, rerender, inputs } = mountDoors();
    const first = result.current.closeMapAnimated;
    rerender(inputs);
    expect(result.current.closeMapAnimated).not.toBe(first);
  });
});
