import React, { useLayoutEffect } from 'react';
import {
  describe, it, expect, vi, beforeEach, afterEach,
} from 'vitest';
import { act, render } from '@testing-library/react';
import { installFrameQueue } from './heatLayerHarness.js';
import { useHeatCanvas } from '../hooks/useHeatCanvas.js';

/**
 * What the canvas host must keep: identities, the order of its effects, its observer and window gates, the retry
 * budget and the clean-up.
 */

const spies = vi.hoisted(() => ({ log: [], land: null }));

vi.mock('../utils/heatField.js', () => ({
  load: () => {
    spies.log.push('load');
    return Promise.resolve({});
  },
  land: () => spies.land,
}));

let frames;
let originals;
let box;
let observers;

class FakeResizeObserver {
  constructor(callback) {
    this.callback = callback;
    this.live = true;
    observers.push(this);
  }

  observe(node) { this.node = node; }

  disconnect() {
    this.live = false;
    spies.log.push('disconnect');
  }
}

beforeEach(() => {
  vi.useFakeTimers();
  frames = installFrameQueue();
  observers = [];
  spies.log.length = 0;
  spies.land = {};
  box = { width: 400, height: 300 };
  originals = [
    HTMLCanvasElement.prototype.getContext,
    Object.getOwnPropertyDescriptor(Element.prototype, 'clientWidth'),
    Object.getOwnPropertyDescriptor(Element.prototype, 'clientHeight'),
    global.ResizeObserver,
  ];
  HTMLCanvasElement.prototype.getContext = () => ({});
  Object.defineProperty(Element.prototype, 'clientWidth', { configurable: true, get: () => box.width });
  Object.defineProperty(Element.prototype, 'clientHeight', { configurable: true, get: () => box.height });
  global.ResizeObserver = FakeResizeObserver;
});

afterEach(() => {
  frames.restore();
  const [context, width, height, observer] = originals;
  HTMLCanvasElement.prototype.getContext = context;
  if (width) Object.defineProperty(Element.prototype, 'clientWidth', width);
  else delete Element.prototype.clientWidth;
  if (height) Object.defineProperty(Element.prototype, 'clientHeight', height);
  else delete Element.prototype.clientHeight;
  global.ResizeObserver = observer;
  vi.useRealTimers();
  vi.restoreAllMocks();
});

let api;

function Host({
  paint, frame = 'a', mounted = true, repaintInCommit = false, ...options
}) {
  const hook = useHeatCanvas({
    enabled: true, measureKey: 'k', aspect: 0.5, paint, ...options,
  });
  const { attachFrame, canvasRef } = hook;
  useLayoutEffect(() => { api = hook; });
  const { repaintNow } = hook;
  // Runs after the hook's own layout effects, in the same commit: what `repaintNow` paints here is what a frame
  // booked before the change would paint.
  useLayoutEffect(() => { if (repaintInCommit) repaintNow(); }, [repaintInCommit, repaintNow]);
  return (
    <div key={frame} ref={attachFrame}>
      <span>{mounted && <canvas ref={canvasRef('k')} />}</span>
    </div>
  );
}

async function mount(props) {
  let view;
  await act(async () => { view = render(<Host {...props} />); });
  return { ...view, update: (more) => act(async () => { view.rerender(<Host {...props} {...more} />); }) };
}

const observe = () => act(async () => { observers.at(-1).callback(); });
const resizeWindow = () => act(async () => { window.dispatchEvent(new Event('resize')); });
const settle = () => act(async () => { vi.advanceTimersByTime(170); });

describe('identities', () => {
  it('keeps attachFrame, repaint and repaintNow across a changed paint and aspect', async () => {
    const view = await mount({ paint: vi.fn() });
    const first = api;
    await view.update({ paint: vi.fn(), aspect: 1, enabled: false });
    expect(api.attachFrame).toBe(first.attachFrame);
    expect(api.repaint).toBe(first.repaint);
    expect(api.repaintNow).toBe(first.repaintNow);
    expect(api.canvasRef).toBe(first.canvasRef);
  });

  it('repaints through the latest paint, whether it was booked before or after the change', async () => {
    const first = vi.fn();
    const second = vi.fn();
    const view = await mount({ paint: first });
    await act(async () => { api.repaint(); });
    await view.update({ paint: second });
    second.mockClear();
    first.mockClear();
    await act(async () => { frames.run(); });
    expect(second).toHaveBeenCalledTimes(1);
    await act(async () => { api.repaintNow(); });
    expect(second).toHaveBeenCalledTimes(2);
    expect(first).not.toHaveBeenCalled();
  });
});

describe('the latest paint', () => {
  it('is what repaintNow calls from a layout effect of the same commit', async () => {
    const first = vi.fn();
    const second = vi.fn();
    const view = await mount({ paint: first });
    first.mockClear();
    await view.update({ paint: second, repaintInCommit: true });
    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalled();
  });
});

describe('effect order', () => {
  it('loads the land, listens to the window, then paints, and tears down in the same order', async () => {
    const add = vi.spyOn(window, 'addEventListener').mockImplementation((name) => { spies.log.push(`add ${name}`); });
    const remove = vi.spyOn(window, 'removeEventListener').mockImplementation((name) => { spies.log.push(`remove ${name}`); });
    const clear = vi.spyOn(global, 'clearTimeout').mockImplementation(() => { spies.log.push('clearTimeout'); });
    const view = await mount({ paint: () => spies.log.push('paint') });
    await observe();
    box = { width: 500, height: 300 };
    await observe();
    expect(spies.log.filter((entry) => entry !== 'remove error' && !entry.startsWith('add error')))
      .toStrictEqual(['load', 'add resize', 'paint', 'paint']);
    await act(async () => { api.repaint(); });
    spies.log.length = 0;
    frames.cancelled.length = 0;
    const cancel = global.cancelAnimationFrame;
    global.cancelAnimationFrame = (id) => {
      spies.log.push('cancelFrame');
      cancel(id);
    };
    view.unmount();
    expect(spies.log.filter((entry) => entry !== 'remove error')).toStrictEqual([
      // The frame's ref detaches first, so the observer effect's own clean-up finds nothing left to disconnect.
      'disconnect', 'cancelFrame', 'clearTimeout', 'remove resize',
    ]);
    add.mockRestore();
    remove.mockRestore();
    clear.mockRestore();
  });
});

describe('the observer and the window', () => {
  it('seeds the frame\'s box at attach, so an unchanged observation or resize paints nothing', async () => {
    const paint = vi.fn();
    await mount({ paint });
    await observe();
    await resizeWindow();
    expect(paint).toHaveBeenCalledTimes(1);
  });

  it('ignores a height change for a host that derives its height', async () => {
    const paint = vi.fn();
    await mount({ paint });
    box = { width: 400, height: 900 };
    await observe();
    await resizeWindow();
    expect(paint).toHaveBeenCalledTimes(1);
  });

  it('follows a height change, and ignores a zero one, for a host that measures itself', async () => {
    const paint = vi.fn();
    const measure = () => ({ width: box.width, height: box.height });
    await mount({ paint, measure });
    box = { width: 400, height: 900 };
    await observe();
    expect(paint).toHaveBeenCalledTimes(2);
    await settle();
    box = { width: 400, height: 0 };
    await observe();
    box = { width: 400, height: 800 };
    await resizeWindow();
    expect(paint).toHaveBeenCalledTimes(3);
  });

  it('a window resize repaints once for one change, and reads nothing when the width is zero', async () => {
    const paint = vi.fn();
    await mount({ paint });
    box = { width: 0, height: 300 };
    await resizeWindow();
    box = { width: 500, height: 300 };
    await resizeWindow();
    expect(paint).toHaveBeenCalledTimes(2);
  });

  it('keeps the window trigger, seeded, with no ResizeObserver', async () => {
    delete global.ResizeObserver;
    const paint = vi.fn();
    await mount({ paint });
    await resizeWindow();
    expect(paint).toHaveBeenCalledTimes(1);
    box = { width: 500, height: 300 };
    await resizeWindow();
    expect(paint).toHaveBeenCalledTimes(2);
  });

  it('a replaced frame disconnects the old observer and watches the new node', async () => {
    const paint = vi.fn();
    const view = await mount({ paint });
    const old = observers[0];
    await view.update({ frame: 'b' });
    expect(old.live).toBe(false);
    expect(observers.filter((observer) => observer.live)).toHaveLength(1);
    expect(observers.at(-1).node).toBe(view.container.firstChild);
    box = { width: 500, height: 300 };
    await observe();
    expect(paint.mock.calls.at(-1)[0].width).toBe(500);
  });
});

describe('the measure', () => {
  it('gives the host measurement whole and calls it once per pass', async () => {
    const paint = vi.fn();
    const measure = vi.fn(() => ({ width: 640, height: 480 }));
    await mount({ paint, measure });
    expect(measure).toHaveBeenCalledTimes(1);
    expect(paint.mock.calls[0][0]).toMatchObject({ width: 640, height: 480 });
  });

  it.each([
    ['a missing box', () => null],
    ['a canvas not yet mounted', () => ({ width: 640, height: 480 })],
  ])('spends exactly thirty retries on %s', async (label, measure) => {
    const spy = vi.fn(measure);
    await mount({ paint: vi.fn(), measure: spy, mounted: label !== 'a canvas not yet mounted' });
    let ran = 0;
    while (frames.pending() > 0) {
      await act(async () => { frames.run(); });
      ran += 1;
    }
    expect(ran).toBe(30);
    expect(spy).toHaveBeenCalledTimes(31);
  });

  it('does not retry a disabled, keyless or unanswerable host', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const paint = vi.fn();
    const view = await mount({ paint, enabled: false });
    await view.update({ enabled: true, measureKey: null });
    await view.update({ enabled: true, measureKey: 'k', aspect: 0 });
    await view.update({ enabled: true, measureKey: 'k', aspect: undefined });
    expect(paint).not.toHaveBeenCalled();
    expect(frames.pending()).toBe(0);
    expect(warn).toHaveBeenCalledTimes(1);
  });
});
