import React from 'react';
import {
  describe, it, expect, vi, afterEach,
} from 'vitest';
import {
  act, fireEvent, render, renderHook, screen,
} from '@testing-library/react';
import MapTopicStrip from '../components/map/MapTopicStrip.jsx';
import { useStripPresses } from '../hooks/useTopicStrip.js';
import {
  AURORA, BIG_SEAS, HW_TICKS, KING, stripGrid,
} from './mapTopicStripFixtures.js';

vi.mock('../context/GuideContext.jsx', async () => (await import('./guideContextMock.js')).guideContextMock);

const KEY = 'mapTopicStripOpenSheet';

function renderStrip(over = {}) {
  const props = {
    grid: stripGrid(),
    currentTypes: ['KING_TIDE'],
    onToggleType: vi.fn(),
    onPick: vi.fn(),
    open: true,
    ...over,
  };
  return { ...render(<MapTopicStrip {...props} />), props };
}

const byId = (id) => screen.getByTestId(id);

/** Collects the errors a handler throws (they reach `window` as error events, not the test). */
function collectErrors() {
  const errors = [];
  const onError = (e) => { errors.push(e.message); e.preventDefault(); };
  window.addEventListener('error', onError);
  return { errors, stop: () => window.removeEventListener('error', onError) };
}

afterEach(() => {
  window.localStorage.clear();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  delete HTMLElement.prototype.scrollIntoView;
  delete window.matchMedia;
});

describe('label presses', () => {
  it('toggles a topic that is on the window on screen, leaving focus where it is', () => {
    const { props } = renderStrip();
    const focus = vi.spyOn(byId('wf-topic-strip'), 'focus');
    fireEvent.click(byId('wf-topic-strip-label-KING_TIDE'));
    expect(props.onToggleType).toHaveBeenCalledTimes(1);
    expect(props.onToggleType).toHaveBeenCalledWith('KING_TIDE');
    expect(props.onPick).not.toHaveBeenCalled();
    expect(focus).not.toHaveBeenCalled();
  });

  it('parks focus on the strip root and moves the window for a topic on another window', () => {
    const { props } = renderStrip();
    const focus = vi.spyOn(byId('wf-topic-strip'), 'focus');
    fireEvent.click(byId('wf-topic-strip-label-AURORA'));
    expect(focus).toHaveBeenCalledTimes(1);
    expect(focus).toHaveBeenCalledWith({ preventScroll: true });
    expect(props.onPick).toHaveBeenCalledTimes(1);
    expect(props.onPick).toHaveBeenCalledWith('AURORA', { id: 'row-5' }, 'Aurora selected; window moved to Saturday sunset');
    expect(props.onToggleType).not.toHaveBeenCalled();
  });

  it('does nothing for a topic with no window to open', () => {
    const grid = stripGrid();
    grid.columns.forEach((c) => { c.interactive = false; });
    const { props } = renderStrip({ grid });
    const focus = vi.spyOn(byId('wf-topic-strip'), 'focus');
    fireEvent.click(byId('wf-topic-strip-label-AURORA'));
    expect(props.onPick).not.toHaveBeenCalled();
    expect(props.onToggleType).not.toHaveBeenCalled();
    expect(focus).not.toHaveBeenCalled();
  });

  it('opens the upsell for a locked row: parks focus and hands the strip root to onToggleType', () => {
    const { props } = renderStrip({ lockedTopicTypes: ['KING_TIDE'] });
    const root = byId('wf-topic-strip');
    const focus = vi.spyOn(root, 'focus');
    fireEvent.click(byId('wf-topic-strip-label-KING_TIDE'));
    expect(focus).toHaveBeenCalledTimes(1);
    expect(focus).toHaveBeenCalledWith({ preventScroll: true });
    expect(props.onToggleType).toHaveBeenCalledTimes(1);
    expect(props.onToggleType.mock.calls[0][0]).toBe('KING_TIDE');
    expect(props.onToggleType.mock.calls[0][1]).toBe(root);
    expect(props.onToggleType.mock.calls[0].length).toBe(2);
    expect(props.onPick).not.toHaveBeenCalled();
  });
});

describe('bar presses', () => {
  it('selects in place for a bar on the window on screen, without moving focus', () => {
    const { props } = renderStrip();
    const focus = vi.spyOn(byId('wf-topic-strip'), 'focus');
    fireEvent.click(byId('wf-topic-bar-KING_TIDE-3'));
    expect(props.onPick).toHaveBeenCalledTimes(1);
    expect(props.onPick).toHaveBeenCalledWith('KING_TIDE', null, null);
    expect(focus).not.toHaveBeenCalled();
  });

  it('parks focus and moves the window for a bar on another window', () => {
    const { props } = renderStrip();
    const focus = vi.spyOn(byId('wf-topic-strip'), 'focus');
    fireEvent.click(byId('wf-topic-bar-AURORA-5'));
    expect(focus).toHaveBeenCalledWith({ preventScroll: true });
    expect(props.onPick).toHaveBeenCalledWith('AURORA', { id: 'row-5' }, 'Aurora selected; window moved to Saturday sunset');
  });

  it('opens the upsell for a locked bar', () => {
    const { props } = renderStrip({ lockedTopicTypes: ['AURORA'] });
    const root = byId('wf-topic-strip');
    const focus = vi.spyOn(root, 'focus');
    fireEvent.click(byId('wf-topic-bar-AURORA-5'));
    expect(focus).toHaveBeenCalledWith({ preventScroll: true });
    expect(props.onToggleType.mock.calls).toEqual([['AURORA', root]]);
    expect(props.onPick).not.toHaveBeenCalled();
  });
});

describe('High-water tick presses', () => {
  const grid = () => stripGrid({ rows: [KING, BIG_SEAS], hwTicks: HW_TICKS });

  it('moves to the tick day, parking focus first', () => {
    const onSelectHw = vi.fn();
    renderStrip({ grid: grid(), onSelectHw });
    const focus = vi.spyOn(byId('wf-topic-strip'), 'focus');
    fireEvent.click(byId('wf-topic-strip-hw-tick-2026-12-11'));
    expect(focus).toHaveBeenCalledWith({ preventScroll: true });
    expect(onSelectHw).toHaveBeenCalledTimes(1);
    expect(onSelectHw).toHaveBeenCalledWith({ id: 'hw-fri' }, 'Window moved to Fri high water 12:40');
  });

  it('does nothing for the tick already on screen', () => {
    const onSelectHw = vi.fn();
    renderStrip({ grid: grid(), onSelectHw });
    const focus = vi.spyOn(byId('wf-topic-strip'), 'focus');
    fireEvent.click(byId('wf-topic-strip-hw-tick-2026-12-12'));
    expect(onSelectHw).not.toHaveBeenCalled();
    expect(focus).not.toHaveBeenCalled();
  });

  it('survives a press when no handler is given', () => {
    const { errors, stop } = collectErrors();
    renderStrip({ grid: grid() });
    fireEvent.click(byId('wf-topic-strip-hw-tick-2026-12-11'));
    stop();
    expect(errors).toEqual([]);
  });
});

describe('day presses on the collapsed row', () => {
  it('jumps to the day, parking focus first', () => {
    const onJumpToDay = vi.fn();
    renderStrip({ open: false, onJumpToDay });
    const focus = vi.spyOn(byId('wf-topic-strip'), 'focus');
    fireEvent.click(byId('wf-topic-day-2'));
    expect(focus).toHaveBeenCalledWith({ preventScroll: true });
    expect(onJumpToDay).toHaveBeenCalledTimes(1);
    expect(onJumpToDay).toHaveBeenCalledWith({ id: 'row-5' }, 'Window moved to Sat sunset');
  });

  it('does nothing for the current day', () => {
    const onJumpToDay = vi.fn();
    renderStrip({ open: false, onJumpToDay });
    fireEvent.click(byId('wf-topic-day-1'));
    expect(onJumpToDay).not.toHaveBeenCalled();
  });

  it('survives a press when no handler is given', () => {
    const { errors, stop } = collectErrors();
    renderStrip({ open: false });
    fireEvent.click(byId('wf-topic-day-2'));
    stop();
    expect(errors).toEqual([]);
  });
});

describe('useStripPresses on its own', () => {
  function presses(over = {}) {
    const p = {
      grid: stripGrid(),
      currentTypes: [],
      lockedTopicTypes: [],
      onToggleType: vi.fn(),
      onPick: vi.fn(),
      onSelectHw: vi.fn(),
      onJumpToDay: vi.fn(),
      ...over,
    };
    const { result } = renderHook(() => useStripPresses(p, null));
    return { p, result };
  }

  it('ignores a bar that covers no window it can open', () => {
    const grid = stripGrid();
    grid.columns.forEach((c) => { c.interactive = false; });
    const { p, result } = presses({ grid });
    result.current.bar(KING, { start: 0, end: 0 });
    expect(p.onPick).not.toHaveBeenCalled();
    expect(p.onToggleType).not.toHaveBeenCalled();
  });

  it('ignores a label that has no window to open', () => {
    const grid = stripGrid();
    grid.columns.forEach((c) => { c.interactive = false; });
    const { p, result } = presses({ grid });
    result.current.label(AURORA);
    expect(p.onPick).not.toHaveBeenCalled();
    expect(p.onToggleType).not.toHaveBeenCalled();
  });

  it('ignores the current day even when it carries a target', () => {
    const { p, result } = presses();
    result.current.day({ current: true, target: { row: 'r', word: 'Sat sunset' } });
    expect(p.onJumpToDay).not.toHaveBeenCalled();
  });

  it('ignores a day with no target even when it is not current', () => {
    const { p, result } = presses();
    result.current.day({ current: false, target: null });
    expect(p.onJumpToDay).not.toHaveBeenCalled();
  });

  it('jumps to another day with a target', () => {
    const { p, result } = presses();
    result.current.day({ current: false, target: { row: 'r', word: 'Sat sunset' } });
    expect(p.onJumpToDay.mock.calls).toEqual([['r', 'Window moved to Sat sunset']]);
  });

  it('survives presses with no node and no optional handlers', () => {
    const { result } = presses({ onSelectHw: undefined, onJumpToDay: undefined });
    expect(() => {
      result.current.tick({ current: false, row: 'r', dow: 'Fri', time: '12:40' });
      result.current.day({ current: false, target: { row: 'r', word: 'x' } });
    }).not.toThrow();
  });
});

describe('opening and closing', () => {
  it('opens an uncontrolled panel, then closes it and says the strip yielded', () => {
    const onCloseYielded = vi.fn();
    renderStrip({ open: undefined, onCloseYielded });
    expect(byId('wf-topic-strip').getAttribute('data-open')).toBe('false');
    fireEvent.click(byId('wf-topic-strip-toggle'));
    expect(byId('wf-topic-strip').getAttribute('data-open')).toBe('true');
    expect(onCloseYielded).not.toHaveBeenCalled();
    fireEvent.click(byId('wf-topic-strip-toggle'));
    expect(byId('wf-topic-strip').getAttribute('data-open')).toBe('false');
    expect(onCloseYielded).toHaveBeenCalledTimes(1);
  });

  it('survives opening and closing with no handlers', () => {
    const { errors, stop } = collectErrors();
    renderStrip({ open: undefined });
    fireEvent.click(byId('wf-topic-strip-toggle'));
    fireEvent.click(byId('wf-topic-strip-toggle'));
    stop();
    expect(errors).toEqual([]);
  });

  it('asks the owner of a controlled panel and does not open itself', () => {
    const onOpenChange = vi.fn();
    renderStrip({ open: false, onOpenChange });
    fireEvent.click(byId('wf-topic-strip-toggle'));
    expect(onOpenChange.mock.calls).toEqual([[true]]);
    expect(byId('wf-topic-strip').getAttribute('data-open')).toBe('false');
  });

  it('survives a controlled toggle with no owner handler', () => {
    const { errors, stop } = collectErrors();
    renderStrip({ open: false });
    fireEvent.click(byId('wf-topic-strip-toggle'));
    stop();
    expect(errors).toEqual([]);
  });

  it('does not call onCloseYielded when a controlled panel is opened', () => {
    const onCloseYielded = vi.fn();
    renderStrip({ open: false, onOpenChange: vi.fn(), onCloseYielded });
    fireEvent.click(byId('wf-topic-strip-toggle'));
    expect(onCloseYielded).not.toHaveBeenCalled();
  });

  it('a held panel is drawn closed; a press records the open state and tells the owner', () => {
    const onOpenHeld = vi.fn();
    const onOpenChange = vi.fn();
    renderStrip({ open: true, held: true, onOpenHeld, onOpenChange });
    expect(byId('wf-topic-strip').getAttribute('data-open')).toBe('false');
    fireEvent.click(byId('wf-topic-strip-toggle'));
    expect(onOpenChange.mock.calls).toEqual([[true]]);
    expect(onOpenHeld).toHaveBeenCalledTimes(1);
  });

  it('survives a held press with no handlers', () => {
    const { errors, stop } = collectErrors();
    renderStrip({ held: true });
    fireEvent.click(byId('wf-topic-strip-toggle'));
    stop();
    expect(errors).toEqual([]);
  });

  it('describes a held toggle by the reason, and only then', () => {
    const { rerender, props } = renderStrip({ held: true, heldReason: 'the tide strip' });
    const reason = byId('wf-topic-strip-held-reason');
    expect(reason.textContent).toBe('Opening it collapses the tide strip');
    expect(byId('wf-topic-strip-toggle').getAttribute('aria-describedby')).toBe(reason.id);
    rerender(<MapTopicStrip {...props} held={false} heldReason="the tide strip" />);
    expect(screen.queryByTestId('wf-topic-strip-held-reason')).toBeNull();
    expect(byId('wf-topic-strip-toggle').getAttribute('aria-describedby')).toBeNull();
    rerender(<MapTopicStrip {...props} held heldReason="" />);
    expect(screen.queryByTestId('wf-topic-strip-held-reason')).toBeNull();
    expect(byId('wf-topic-strip-toggle').getAttribute('aria-describedby')).toBeNull();
  });

  it('describes the sheet toggle by the reason too, but a sheet is never held', () => {
    renderStrip({ variant: 'sheet', held: true, heldReason: 'the tide strip' });
    expect(screen.queryByTestId('wf-topic-strip-held-reason')).toBeNull();
    expect(byId('wf-topic-strip-toggle').getAttribute('aria-describedby')).toBeNull();
  });
});

describe('the sheet: stored preference and scroll into view', () => {
  const stubScroll = () => {
    const scrollIntoView = vi.fn();
    HTMLElement.prototype.scrollIntoView = scrollIntoView;
    return scrollIntoView;
  };

  it('starts open from a stored 1, never scrolls on mount, and stores each choice', () => {
    window.localStorage.setItem(KEY, '1');
    const scrollIntoView = stubScroll();
    renderStrip({ variant: 'sheet' });
    expect(byId('wf-topic-strip').getAttribute('data-open')).toBe('true');
    expect(scrollIntoView).not.toHaveBeenCalled();
    fireEvent.click(byId('wf-topic-strip-toggle'));
    expect(window.localStorage.getItem(KEY)).toBe('0');
    expect(byId('wf-topic-strip').getAttribute('data-open')).toBe('false');
    expect(scrollIntoView).not.toHaveBeenCalled();
    fireEvent.click(byId('wf-topic-strip-toggle'));
    expect(window.localStorage.getItem(KEY)).toBe('1');
    expect(scrollIntoView).toHaveBeenCalledTimes(1);
    expect(scrollIntoView.mock.contexts[0]).toBe(byId('wf-topic-strip-grid'));
    expect(scrollIntoView.mock.calls[0]).toEqual([{ block: 'nearest', behavior: 'smooth' }]);
  });

  it('scrolls instantly under prefers-reduced-motion', () => {
    window.localStorage.setItem(KEY, '0');
    const scrollIntoView = stubScroll();
    window.matchMedia = vi.fn(() => ({ matches: true }));
    renderStrip({ variant: 'sheet' });
    fireEvent.click(byId('wf-topic-strip-toggle'));
    expect(window.matchMedia).toHaveBeenCalledWith('(prefers-reduced-motion: reduce)');
    expect(scrollIntoView.mock.calls).toEqual([[{ block: 'nearest', behavior: 'auto' }]]);
  });

  it('scrolls smoothly when the browser has no matchMedia', () => {
    window.localStorage.setItem(KEY, '0');
    const scrollIntoView = stubScroll();
    renderStrip({ variant: 'sheet' });
    fireEvent.click(byId('wf-topic-strip-toggle'));
    expect(scrollIntoView.mock.calls).toEqual([[{ block: 'nearest', behavior: 'smooth' }]]);
  });

  it('opens by default with no stored preference and does not scroll for it', () => {
    const scrollIntoView = stubScroll();
    renderStrip({ variant: 'sheet', openByDefault: true });
    expect(byId('wf-topic-strip').getAttribute('data-open')).toBe('true');
    expect(scrollIntoView).not.toHaveBeenCalled();
  });

  it('does not scroll when the panel is opened', () => {
    const scrollIntoView = stubScroll();
    renderStrip({ open: undefined });
    fireEvent.click(byId('wf-topic-strip-toggle'));
    expect(scrollIntoView).not.toHaveBeenCalled();
  });

  it('survives a browser whose elements cannot scroll into view', () => {
    window.localStorage.setItem(KEY, '0');
    const { errors, stop } = collectErrors();
    renderStrip({ variant: 'sheet' });
    fireEvent.click(byId('wf-topic-strip-toggle'));
    stop();
    expect(errors).toEqual([]);
    expect(byId('wf-topic-strip').getAttribute('data-open')).toBe('true');
  });
});

describe('the height report', () => {
  function stubObserver() {
    const instances = [];
    class FakeObserver {
      constructor(callback) {
        this.callback = callback;
        this.observe = vi.fn();
        this.disconnect = vi.fn();
        instances.push(this);
      }
    }
    vi.stubGlobal('ResizeObserver', FakeObserver);
    return instances;
  }

  it('reports the height on mount, observes the root, and reports null on unmount', () => {
    const instances = stubObserver();
    const onHeightChange = vi.fn();
    const { unmount } = renderStrip({ onHeightChange });
    expect(onHeightChange.mock.calls).toEqual([[0]]);
    expect(instances.length).toBe(1);
    expect(instances[0].observe.mock.calls).toEqual([[byId('wf-topic-strip')]]);
    act(() => instances[0].callback());
    expect(onHeightChange.mock.calls).toEqual([[0], [0]]);
    unmount();
    expect(instances[0].disconnect).toHaveBeenCalledTimes(1);
    expect(onHeightChange.mock.calls).toEqual([[0], [0], [null]]);
  });

  it('reports nothing from the sheet and does not observe', () => {
    const instances = stubObserver();
    const onHeightChange = vi.fn();
    renderStrip({ variant: 'sheet', onHeightChange });
    expect(instances.length).toBe(0);
    expect(onHeightChange).not.toHaveBeenCalled();
  });

  it('reports nothing when the browser has no ResizeObserver', () => {
    vi.stubGlobal('ResizeObserver', undefined);
    const onHeightChange = vi.fn();
    const { errors, stop } = collectErrors();
    renderStrip({ onHeightChange });
    stop();
    expect(errors).toEqual([]);
    expect(onHeightChange).not.toHaveBeenCalled();
  });

  it('survives a height report with no handler', () => {
    stubObserver();
    const { errors, stop } = collectErrors();
    const { unmount } = renderStrip();
    unmount();
    stop();
    expect(errors).toEqual([]);
  });
});

describe('the focus guard', () => {
  it('moves focus to the header when the focused grid control goes away', () => {
    const { rerender, props } = renderStrip();
    const bar = byId('wf-topic-bar-AURORA-5');
    act(() => bar.focus());
    expect(document.activeElement).toBe(bar);
    const header = byId('wf-topic-strip-toggle');
    const focus = vi.spyOn(header, 'focus');
    rerender(<MapTopicStrip {...props} held />);
    expect(focus).toHaveBeenCalledTimes(1);
    expect(focus).toHaveBeenCalledWith({ preventScroll: true });
    expect(document.activeElement).toBe(header);
  });

  it('leaves focus alone when something else holds it after the grid goes away', () => {
    const { rerender, props } = renderStrip();
    act(() => byId('wf-topic-bar-AURORA-5').focus());
    const other = document.createElement('button');
    document.body.appendChild(other);
    const header = byId('wf-topic-strip-toggle');
    const focus = vi.spyOn(header, 'focus');
    const getter = vi.spyOn(Document.prototype, 'activeElement', 'get').mockReturnValue(other);
    rerender(<MapTopicStrip {...props} held />);
    getter.mockRestore();
    expect(focus).not.toHaveBeenCalled();
    other.remove();
  });

  it('does not take focus for a control that is still mounted', () => {
    const { rerender, props } = renderStrip();
    const header = byId('wf-topic-strip-toggle');
    act(() => byId('wf-topic-strip-label-KING_TIDE').focus());
    const focus = vi.spyOn(header, 'focus');
    rerender(<MapTopicStrip {...props} selectedType="KING_TIDE" />);
    expect(focus).not.toHaveBeenCalled();
  });

  it('does not remember a control from another strip', () => {
    const a = renderStrip();
    const b = render(<MapTopicStrip {...a.props} />);
    const barOfB = b.container.querySelector('[data-testid="wf-topic-bar-AURORA-5"]');
    act(() => barOfB.focus());
    b.unmount();
    expect(document.activeElement).toBe(document.body);
    const headerOfA = a.container.querySelector('[data-testid="wf-topic-strip-toggle"]');
    const focus = vi.spyOn(headerOfA, 'focus');
    a.rerender(<MapTopicStrip {...a.props} selectedType="AURORA" />);
    expect(focus).not.toHaveBeenCalled();
  });

  it('ignores focus events whose target cannot be searched', () => {
    const { errors, stop } = collectErrors();
    renderStrip();
    act(() => { document.dispatchEvent(new Event('focusin')); });
    stop();
    expect(errors).toEqual([]);
  });

  it('stops listening for focus when the strip unmounts', () => {
    const remove = vi.spyOn(document, 'removeEventListener');
    const { unmount } = renderStrip();
    unmount();
    const call = remove.mock.calls.find((c) => c[0] === 'focusin');
    expect(call[0]).toBe('focusin');
    expect(call[1]).toBeTypeOf('function');
  });

  it('sends focus to the latest fallback when the strip unmounts holding it', () => {
    const first = vi.fn();
    const second = vi.fn();
    const { rerender, props, unmount } = renderStrip({ fallbackFocus: first });
    rerender(<MapTopicStrip {...props} fallbackFocus={second} />);
    act(() => byId('wf-topic-strip-toggle').focus());
    unmount();
    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledTimes(1);
  });

  it('does not call the fallback when focus is elsewhere at unmount', () => {
    const fallback = vi.fn();
    const { unmount } = renderStrip({ fallbackFocus: fallback });
    unmount();
    expect(fallback).not.toHaveBeenCalled();
  });
});
