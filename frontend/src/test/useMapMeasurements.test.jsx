/**
 * `useMapMeasurements` — the map view's layout measurements (its `useFooterLift` went with the counts footer, Fell F5f). jsdom lays out nothing,
 * so rects and heights are stubbed on real elements and `ResizeObserver` is a recording stub.
 */
import {
  describe, it, expect, beforeEach, afterEach, vi,
} from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { useMapMeasurements } from '../hooks/useMapMeasurements.js';

const OriginalRO = globalThis.ResizeObserver;
let observers;

class StubResizeObserver {
  constructor(callback) {
    this.callback = callback;
    this.observed = [];
    this.disconnected = false;
    observers.push(this);
  }

  observe(node) { this.observed.push(node); }

  disconnect() { this.disconnected = true; }

  trigger(entries) { this.callback(entries); }
}

beforeEach(() => {
  observers = [];
  globalThis.ResizeObserver = StubResizeObserver;
});

afterEach(() => {
  globalThis.ResizeObserver = OriginalRO;
  vi.restoreAllMocks();
});

function makePane(width = 800) {
  const pane = document.createElement('div');
  vi.spyOn(pane, 'getBoundingClientRect').mockReturnValue({ width });
  return pane;
}

describe('useMapMeasurements', () => {
  it('starts with no sheet height, a zero pane width and the rings on', () => {
    const { result } = renderHook(() => useMapMeasurements({ mapPaneRef: { current: null }, hasPane: false }));
    expect(result.current.placeSheetHeight).toBe(0);
    expect(result.current.paneWidth).toBe(0);
    expect(result.current.ringsEnabled).toBe(true);
  });

  it('measures and observes nothing without a pane element', () => {
    renderHook(() => useMapMeasurements({ mapPaneRef: { current: null }, hasPane: true }));
    expect(observers).toHaveLength(0);
  });

  it('measures and observes nothing while hasPane is false', () => {
    const pane = makePane(640);
    const { result } = renderHook(() => useMapMeasurements({ mapPaneRef: { current: pane }, hasPane: false }));
    expect(result.current.paneWidth).toBe(0);
    expect(observers).toHaveLength(0);
  });

  it('reads the pane width, observes the pane, follows entries, ignores ones without a width, and disconnects', () => {
    const pane = makePane(640);
    const mapPaneRef = { current: pane };
    const { result, unmount } = renderHook(() => useMapMeasurements({ mapPaneRef, hasPane: true }));
    expect(result.current.paneWidth).toBe(640);
    expect(observers).toHaveLength(1);
    expect(observers[0].observed).toEqual([pane]);

    act(() => observers[0].trigger([{ contentRect: { width: 500 } }]));
    expect(result.current.paneWidth).toBe(500);

    act(() => observers[0].trigger([{}]));
    expect(result.current.paneWidth).toBe(500);

    act(() => observers[0].trigger(undefined));
    expect(result.current.paneWidth).toBe(500);

    unmount();
    expect(observers[0].disconnected).toBe(true);
  });

  it('still lands the first measurement when there is no ResizeObserver', () => {
    globalThis.ResizeObserver = undefined;
    const pane = makePane(321);
    const { result } = renderHook(() => useMapMeasurements({ mapPaneRef: { current: pane }, hasPane: true }));
    expect(result.current.paneWidth).toBe(321);
  });

  it('toggles the rings', () => {
    const { result } = renderHook(() => useMapMeasurements({ mapPaneRef: { current: null }, hasPane: false }));
    act(() => result.current.toggleRings());
    expect(result.current.ringsEnabled).toBe(false);
    act(() => result.current.toggleRings());
    expect(result.current.ringsEnabled).toBe(true);
  });

  it('sets the place sheet height through its setter', () => {
    const { result } = renderHook(() => useMapMeasurements({ mapPaneRef: { current: null }, hasPane: false }));
    act(() => {
      result.current.setPlaceSheetHeight(120);
    });
    expect(result.current.placeSheetHeight).toBe(120);
  });
});
