/**
 * `useMapMeasurements` and `useFooterLift` — the map view's layout measurements. jsdom lays out nothing,
 * so rects and heights are stubbed on real elements and `ResizeObserver` is a recording stub.
 */
import {
  describe, it, expect, beforeEach, afterEach, vi,
} from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { useMapMeasurements, useFooterLift } from '../hooks/useMapMeasurements.js';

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
  it('starts with no strip heights, a zero pane width and the rings on', () => {
    const { result } = renderHook(() => useMapMeasurements({ mapPaneRef: { current: null }, hasPane: false }));
    expect(result.current.tideStripHeight).toBeNull();
    expect(result.current.topicStripHeight).toBeNull();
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

  it('sets the strip heights through the setters', () => {
    const { result } = renderHook(() => useMapMeasurements({ mapPaneRef: { current: null }, hasPane: false }));
    act(() => {
      result.current.setTideStripHeight(120);
      result.current.setTopicStripHeight(80);
    });
    expect(result.current.tideStripHeight).toBe(120);
    expect(result.current.topicStripHeight).toBe(80);
  });
});

describe('useFooterLift', () => {
  function el(testid, { left, width, height = 0 }) {
    const node = document.createElement('div');
    node.dataset.testid = testid;
    vi.spyOn(node, 'getBoundingClientRect').mockImplementation(
      () => ({ left, right: left + width, width }),
    );
    Object.defineProperty(node, 'offsetHeight', { configurable: true, value: height });
    return node;
  }

  const footerAt = (left, width) => el('wf-map-counts-footer', { left, width });
  const topic = (opts = {}) => el('wf-topic-strip', { left: 0, width: 400, height: 60, ...opts });
  const tide = (opts = {}) => el('wf-tide-strip', { left: 0, width: 400, height: 40, ...opts });

  function lift(pane, overrides = {}) {
    const mapPaneRef = { current: pane };
    return renderHook((props) => useFooterLift({
      mapPaneRef,
      isMobile: false,
      heatOffered: true,
      topicStripMounted: true,
      topicStripHeight: null,
      tideStripHeight: null,
      ...props,
    }), { initialProps: overrides });
  }

  function paneWith(...children) {
    const pane = document.createElement('div');
    children.forEach((c) => pane.appendChild(c));
    return pane;
  }

  it('is null on the phone and observes nothing', () => {
    const pane = paneWith(footerAt(100, 200), topic());
    const { result } = lift(pane, { isMobile: true });
    expect(result.current).toBeNull();
    expect(observers).toHaveLength(0);
  });

  it('is null when there is no pane element', () => {
    const { result } = lift(null);
    expect(result.current).toBeNull();
  });

  it('is null when there is no footer', () => {
    const { result } = lift(paneWith(topic()));
    expect(result.current).toBeNull();
  });

  it('is null when no strip is mounted', () => {
    const { result } = lift(paneWith(footerAt(100, 200)));
    expect(result.current).toBeNull();
  });

  it('is null when the footer does not overlap the strips', () => {
    const { result } = lift(paneWith(footerAt(500, 200), topic()));
    expect(result.current).toBeNull();
  });

  it('lifts by one strip plus 16 when it overlaps it', () => {
    const { result } = lift(paneWith(footerAt(300, 200), topic()));
    expect(result.current).toBe(76);
  });

  it('lifts by both strips, the gap and 16 when it overlaps the stack', () => {
    const { result } = lift(paneWith(footerAt(300, 200), topic(), tide()));
    expect(result.current).toBe(60 + 40 + 6 + 16);
  });

  it('ignores a strip with no real width', () => {
    const { result } = lift(paneWith(footerAt(300, 200), topic({ width: 1 })));
    expect(result.current).toBeNull();
  });

  it('re-measures on a window resize', () => {
    const footer = footerAt(300, 200);
    const strip = topic();
    const { result } = lift(paneWith(footer, strip));
    expect(result.current).toBe(76);

    footer.getBoundingClientRect.mockReturnValue({ left: 700, right: 900, width: 200 });
    act(() => { window.dispatchEvent(new Event('resize')); });
    expect(result.current).toBeNull();
  });

  it('observes the pane and the elements present, re-measures on an observer callback, and cleans up', () => {
    const footer = footerAt(700, 200);
    const strip = topic();
    const pane = paneWith(footer, strip);
    const removeSpy = vi.spyOn(window, 'removeEventListener');
    const { result, unmount } = lift(pane);
    expect(result.current).toBeNull();
    expect(observers).toHaveLength(1);
    expect(observers[0].observed).toEqual([pane, footer, strip]);

    footer.getBoundingClientRect.mockReturnValue({ left: 300, right: 500, width: 200 });
    act(() => observers[0].trigger([]));
    expect(result.current).toBe(76);

    unmount();
    expect(observers[0].disconnected).toBe(true);
    expect(removeSpy).toHaveBeenCalledWith('resize', expect.any(Function));
  });

  it('works without a ResizeObserver', () => {
    globalThis.ResizeObserver = undefined;
    const { result, unmount } = lift(paneWith(footerAt(300, 200), topic()));
    expect(result.current).toBe(76);
    unmount();
  });

  it('re-measures when a strip height changes', () => {
    const pane = paneWith(footerAt(300, 200), topic());
    const { result, rerender } = lift(pane);
    expect(result.current).toBe(76);
    pane.appendChild(tide());
    rerender({ tideStripHeight: 40 });
    expect(result.current).toBe(60 + 40 + 6 + 16);
  });
});
