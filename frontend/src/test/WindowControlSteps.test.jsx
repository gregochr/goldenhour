/**
 * The window control's hooks and parts, one behaviour per case (`components/map/useWindowControl.js`,
 * `WindowControlParts.jsx`, `WindowControlMenu.jsx`): the flash timers, controlled-to-uncontrolled open
 * state, the width observer, the webfont retry, the focus rescue and handoff, the scoped keys, and the
 * small pieces of markup a case at a time. Layout is stubbed (jsdom has none); the real numbers are the
 * Chromium measurements `WindowControlBetter.test.jsx` cites.
 */
import React from 'react';
import {
  describe, it, expect, vi, beforeEach, afterEach,
} from 'vitest';
import {
  act, cleanup, fireEvent, render, screen, within,
} from '@testing-library/react';
import WindowControl from '../components/map/WindowControl.jsx';
import { RatedCell, WindowRow } from '../components/map/WindowControlParts.jsx';
import { VERDICT_WORDS } from '../utils/verdictWords.js';

function solar(id, eventType, date, dayLabel, fields) {
  return {
    id, kind: 'solar', eventType, date, label: `${dayLabel} ${eventType.toLowerCase()}`, dayLabel,
    bestRating: 4, scored: true, served: true, badges: [], ...fields,
  };
}

const FIRST = solar('solar:2026-09-02:SUNSET', 'SUNSET', '2026-09-02', 'Today', { time: '19:45' });
const SECOND = solar('solar:2026-09-03:SUNRISE', 'SUNRISE', '2026-09-03', 'Tomorrow', { time: '06:32' });
const THIRD = solar('solar:2026-09-03:SUNSET', 'SUNSET', '2026-09-03', 'Tomorrow', { time: '19:43' });
const EVENTS = [FIRST, SECOND, THIRD];
const BETTER = { row: SECOND, text: 'Tomorrow sunrise is better', tier: 'WORTH_IT' };

/** What the stubbed layout answers: whether the pill overflows, and the observers the control created. */
let layout;
let observers;

function install() {
  layout = { pill: false };
  observers = [];
  Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, get: () => 200 });
  Object.defineProperty(HTMLElement.prototype, 'scrollWidth', {
    configurable: true,
    get() { return layout.pill && this.getAttribute('data-testid') === 'wf-win-pill' ? 260 : 200; },
  });
  globalThis.ResizeObserver = class {
    constructor(callback) {
      this.callback = callback;
      this.observe = vi.fn();
      this.disconnect = vi.fn();
      observers.push(this);
    }
  };
}

function uninstall() {
  delete HTMLElement.prototype.clientWidth;
  delete HTMLElement.prototype.scrollWidth;
  delete globalThis.ResizeObserver;
  delete document.fonts;
}

function controlElement(props = {}) {
  return (
    <WindowControl events={EVENTS} activeIndex={0} onSelect={() => {}} {...props} />
  );
}

const pill = () => screen.getByTestId('wf-win-pill');
const line = () => screen.queryByTestId('wf-win-better');

/** Reports the control's width through every observer the control created. */
const resize = (width) => act(() => {
  observers.forEach((observer) => observer.callback([{ contentRect: { width } }]));
});

beforeEach(install);
afterEach(() => {
  cleanup();
  uninstall();
  vi.useRealTimers();
  document.querySelectorAll('[data-test-extra]').forEach((node) => node.remove());
});

describe('the flash', () => {
  const flash = () => screen.getByTestId('wf-win-control').getAttribute('data-flash');

  it('never flashes for a zero key, or for a key already spent on mount', () => {
    vi.useFakeTimers();
    const { rerender } = render(controlElement({ flashKey: 0 }));
    expect(flash()).toBeNull();
    rerender(controlElement({ flashKey: 0 }));
    act(() => { vi.advanceTimersByTime(5000); });
    expect(flash()).toBeNull();
    cleanup();
    render(controlElement({ flashKey: 3 }));
    expect(flash()).toBeNull();
  });

  it('is lit for 700 ms after a new key, fades for 500 ms more, then clears', () => {
    vi.useFakeTimers();
    const { rerender } = render(controlElement({ flashKey: 1 }));
    expect(flash()).toBeNull();
    rerender(controlElement({ flashKey: 2 }));
    expect(flash()).toBe('true');
    act(() => { vi.advanceTimersByTime(699); });
    expect(flash()).toBe('true');
    act(() => { vi.advanceTimersByTime(1); });
    expect(flash()).toBe('fading');
    act(() => { vi.advanceTimersByTime(499); });
    expect(flash()).toBe('fading');
    act(() => { vi.advanceTimersByTime(1); });
    expect(flash()).toBeNull();
  });

  it('does nothing, and warns of nothing, when unmounted mid-flash', () => {
    vi.useFakeTimers();
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { rerender, unmount } = render(controlElement({ flashKey: 1 }));
    rerender(controlElement({ flashKey: 2 }));
    expect(flash()).toBe('true');
    unmount();
    act(() => { vi.advanceTimersByTime(5000); });
    expect(screen.queryByTestId('wf-win-control')).toBeNull();
    expect(errors).not.toHaveBeenCalled();
    errors.mockRestore();
  });
});

describe('the open state', () => {
  it('does not keep the local state of a press a controlling caller overrode', () => {
    const onOpenChange = vi.fn();
    const { rerender } = render(controlElement({ open: false, onOpenChange }));
    fireEvent.click(pill());
    expect(onOpenChange).toHaveBeenCalledTimes(1);
    expect(onOpenChange).toHaveBeenCalledWith(true);
    expect(screen.queryByTestId('wf-win-menu')).toBeNull();
    // Handing control back: the local state was never written, so the menu stays closed.
    rerender(controlElement({ open: undefined, onOpenChange }));
    expect(screen.queryByTestId('wf-win-menu')).toBeNull();
  });
});

describe('the control width observer', () => {
  it('observes the control root and disconnects on unmount', () => {
    const { unmount } = render(controlElement());
    expect(observers).toHaveLength(1);
    expect(observers[0].observe).toHaveBeenCalledTimes(1);
    expect(observers[0].observe).toHaveBeenCalledWith(screen.getByTestId('wf-win-control'));
    unmount();
    expect(observers[0].disconnect).toHaveBeenCalledTimes(1);
  });

  it('starts observing once an empty list gains a window (the root appears then)', () => {
    const { rerender } = render(controlElement({ events: [], activeIndex: -1 }));
    expect(observers).toHaveLength(0);
    rerender(controlElement());
    expect(observers).toHaveLength(1);
    expect(observers[0].observe).toHaveBeenCalledWith(screen.getByTestId('wf-win-control'));
  });

  it('draws the control when the browser has no ResizeObserver at all', () => {
    delete globalThis.ResizeObserver;
    render(controlElement({ betterNext: BETTER }));
    expect(screen.getByTestId('wf-win-control')).toBeInTheDocument();
    expect(line()).toBeInTheDocument();
  });

  it('retries the withheld line only on a new, finite width', () => {
    layout.pill = true;
    render(controlElement({ betterNext: BETTER }));
    expect(line()).toBeNull();
    layout.pill = false;
    // None of these carry a width: the key is unchanged and the line stays withheld.
    act(() => {
      observers[0].callback([{}]);
      observers[0].callback([{ contentRect: {} }]);
      observers[0].callback([]);
      observers[0].callback(undefined);
      observers[0].callback([{ contentRect: { width: Number.NaN } }]);
    });
    expect(line()).toBeNull();
    resize(300);
    expect(line()).toBeInTheDocument();
  });
});

describe('the webfont retry', () => {
  it('retries the withheld line once the webfonts arrive', async () => {
    let resolveReady;
    const ready = new Promise((resolve) => { resolveReady = resolve; });
    Object.defineProperty(document, 'fonts', { configurable: true, value: { status: 'loading', ready } });
    layout.pill = true;
    render(controlElement({ betterNext: BETTER }));
    expect(line()).toBeNull();
    layout.pill = false;
    expect(line()).toBeNull();
    await act(async () => { resolveReady(); await ready; });
    expect(line()).toBeInTheDocument();
  });

  it('does not wait for fonts that already loaded', () => {
    Object.defineProperty(document, 'fonts', { configurable: true, value: { status: 'loaded' } });
    render(controlElement({ betterNext: BETTER }));
    expect(line()).toBeInTheDocument();
  });
});

describe('the focus rescue for a withdrawn "is better" line', () => {
  it('returns focus to the pill once, and not again after focus has left', () => {
    const { rerender } = render(controlElement({ betterNext: BETTER }));
    act(() => line().focus());
    rerender(controlElement({ betterNext: null }));
    expect(document.activeElement).toBe(pill());
    act(() => document.activeElement.blur());
    expect(document.activeElement).toBe(document.body);
    rerender(controlElement({ betterNext: null, shaped: true }));
    expect(document.activeElement).toBe(document.body);
  });

  it('keeps remembering that the line held focus across commits that leave it drawn', () => {
    const { rerender } = render(controlElement({ betterNext: BETTER }));
    act(() => line().focus());
    rerender(controlElement({ betterNext: BETTER, shaped: true }));
    expect(line()).toBeInTheDocument();
    rerender(controlElement({ betterNext: null }));
    expect(document.activeElement).toBe(pill());
  });

  it('leaves focus on another real element the reader moved to', () => {
    const outside = document.createElement('button');
    outside.setAttribute('data-test-extra', '1');
    document.body.appendChild(outside);
    const { rerender } = render(controlElement({ betterNext: BETTER }));
    act(() => line().focus());
    act(() => line().blur());
    act(() => outside.focus());
    rerender(controlElement({ betterNext: null }));
    expect(document.activeElement).toBe(outside);
  });

  it('forgets a line that lost focus to another element', () => {
    const outside = document.createElement('button');
    outside.setAttribute('data-test-extra', '1');
    document.body.appendChild(outside);
    const { rerender } = render(controlElement({ betterNext: BETTER }));
    act(() => line().focus());
    fireEvent.blur(line(), { relatedTarget: outside });
    act(() => line().blur());
    rerender(controlElement({ betterNext: null }));
    expect(document.activeElement).toBe(document.body);
  });

  it('remembers a line that lost focus to nowhere', () => {
    const { rerender } = render(controlElement({ betterNext: BETTER }));
    act(() => line().focus());
    act(() => line().blur());
    rerender(controlElement({ betterNext: null }));
    expect(document.activeElement).toBe(pill());
  });

  it('hands focus to the pill when the line is withheld for not fitting while it holds focus', () => {
    const { rerender } = render(controlElement({ betterNext: BETTER }));
    act(() => line().focus());
    layout.pill = true;
    rerender(controlElement({ betterNext: BETTER, thinCounts: new Map([[FIRST.id, 3]]) }));
    expect(line()).toBeNull();
    expect(document.activeElement).toBe(pill());
    // The handoff cleared the record: nothing takes focus back once it leaves.
    act(() => document.activeElement.blur());
    layout.pill = false;
    rerender(controlElement({ betterNext: null, shaped: true }));
    expect(document.activeElement).toBe(document.body);
  });
});

describe('the scoped keys', () => {
  it('stands down while a modal dialog from outside the map is open', () => {
    const onSelect = vi.fn();
    const dialog = document.createElement('div');
    dialog.setAttribute('role', 'dialog');
    dialog.setAttribute('aria-modal', 'true');
    dialog.setAttribute('data-test-extra', '1');
    document.body.appendChild(dialog);
    render(controlElement({ activeIndex: 1, onSelect }));
    fireEvent.keyDown(pill(), { key: 'ArrowRight' });
    expect(onSelect).not.toHaveBeenCalled();
    dialog.remove();
    fireEvent.keyDown(pill(), { key: 'ArrowRight' });
    expect(onSelect).toHaveBeenCalledTimes(1);
    expect(onSelect).toHaveBeenCalledWith(THIRD);
  });

  it('cancels the browser default for the arrows and for Escape on an open menu, and for nothing else', () => {
    render(controlElement({ activeIndex: 1 }));
    expect(fireEvent.keyDown(pill(), { key: 'ArrowLeft' })).toBe(false);
    expect(fireEvent.keyDown(pill(), { key: 'ArrowRight' })).toBe(false);
    expect(fireEvent.keyDown(pill(), { key: 'Escape' })).toBe(true);
    expect(fireEvent.keyDown(pill(), { key: 'Home' })).toBe(true);
    fireEvent.click(pill());
    expect(screen.getByTestId('wf-win-menu')).toBeInTheDocument();
    expect(fireEvent.keyDown(pill(), { key: 'Escape' })).toBe(false);
    expect(screen.queryByTestId('wf-win-menu')).toBeNull();
  });

  it('moves focus from the line to the pill on either arrow when there is somewhere to step', () => {
    render(controlElement({ activeIndex: 1, betterNext: BETTER }));
    act(() => line().focus());
    fireEvent.keyDown(line(), { key: 'ArrowRight' });
    expect(document.activeElement).toBe(pill());
    act(() => line().focus());
    fireEvent.keyDown(line(), { key: 'ArrowLeft' });
    expect(document.activeElement).toBe(pill());
  });

  it('keeps focus on the line when the step would leave the list', () => {
    render(controlElement({ activeIndex: 2, betterNext: BETTER }));
    act(() => line().focus());
    fireEvent.keyDown(line(), { key: 'ArrowRight' });
    expect(document.activeElement).toBe(line());
  });

  it('leaves focus on a stepper when an arrow is pressed there, in either direction', () => {
    // Mid-list: a step onto an end row disables the stepper, and focus moves to the pill instead.
    const events = [...EVENTS, { ...SECOND, id: 'fourth' }, { ...THIRD, id: 'fifth' }];
    render(controlElement({ events, activeIndex: 2, betterNext: BETTER }));
    const prev = screen.getByTestId('wf-win-prev');
    act(() => prev.focus());
    fireEvent.keyDown(prev, { key: 'ArrowLeft' });
    expect(document.activeElement).toBe(prev);
    const next = screen.getByTestId('wf-win-next');
    act(() => next.focus());
    fireEvent.keyDown(next, { key: 'ArrowRight' });
    expect(document.activeElement).toBe(next);
  });

  it('registers its own step with the caller and withdraws it on unmount', () => {
    const registerStep = vi.fn();
    const onSelect = vi.fn();
    const { unmount } = render(controlElement({ activeIndex: 1, registerStep, onSelect }));
    const step = registerStep.mock.calls.at(-1)[0];
    expect(typeof step).toBe('function');
    step(1);
    expect(onSelect).toHaveBeenCalledWith(THIRD);
    unmount();
    expect(registerStep.mock.calls.at(-1)).toEqual([null]);
  });
});

describe('the pill and menu markup', () => {
  it('speaks one place for a count of one, and places for any other', () => {
    const verdicts = new Map([[FIRST.id, { tier: 'WORTH_IT', regionName: 'The Lakes' }]]);
    const { unmount } = render(controlElement({ verdicts, thinCounts: new Map([[FIRST.id, 1]]) }));
    expect(pill().querySelector('.sr-only')).toHaveTextContent(', 1 place rated');
    unmount();
    render(controlElement({ verdicts, thinCounts: new Map([[FIRST.id, 6]]) }));
    expect(pill().querySelector('.sr-only')).toHaveTextContent(', 6 places rated');
  });

  it('draws the scope separator only beside a region name', () => {
    const scope = { tierMinutes: 45 };
    const withRegion = new Map([[FIRST.id, { tier: 'WORTH_IT', regionName: 'The Lakes', scope }]]);
    const { unmount } = render(controlElement({ verdicts: withRegion }));
    expect(pill().querySelector('.wf-win-verdict-scope-sep')).toHaveTextContent('·');
    unmount();
    const withoutRegion = new Map([[FIRST.id, { tier: 'WORTH_IT', scope }]]);
    render(controlElement({ verdicts: withoutRegion }));
    expect(pill().querySelector('.wf-win-verdict-scope-sep')).toBeNull();
    expect(pill().querySelector('.wf-win-verdict-region')).toBeNull();
  });

  it('draws the line with no verdicts at all, untinted', () => {
    render(controlElement({ betterNext: BETTER, verdicts: null }));
    expect(line()).not.toHaveAttribute('data-tier');
    expect(screen.getByTestId('wf-win-better-why')).toHaveTextContent(VERDICT_WORDS.WORTH_IT);
  });

  it('closes the menu and calls out when the drilldown row is pressed', () => {
    const onOpenWindowPanel = vi.fn();
    render(controlElement({ onOpenWindowPanel }));
    fireEvent.click(pill());
    fireEvent.click(screen.getByTestId('wf-win-more'));
    expect(onOpenWindowPanel).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId('wf-win-menu')).toBeNull();
    expect(document.activeElement).toBe(pill());
  });

  it('marks only the row on screen as selected within the EARLIER group', () => {
    const pastA = solar('past:a', 'SUNRISE', '2026-09-01', 'Mon 1', { time: '06:30', past: true });
    const pastB = solar('past:b', 'SUNSET', '2026-09-01', 'Mon 1', { time: '19:50', past: true });
    render(controlElement({ events: [pastA, pastB, FIRST], activeIndex: 1 }));
    fireEvent.click(pill());
    const options = within(screen.getByTestId('wf-win-listbox')).getAllByRole('option');
    expect(options.map((option) => option.getAttribute('aria-selected'))).toEqual(['false', 'true', 'false']);
  });

  it('draws a menu row time in its own span, and no span for a row with no time', () => {
    const timeless = solar('solar:2026-09-04:SUNRISE', 'SUNRISE', '2026-09-04', 'Fri 4', { time: '' });
    render(controlElement({ events: [FIRST, timeless], activeIndex: 0 }));
    fireEvent.click(pill());
    const [timed, untimed] = within(screen.getByTestId('wf-win-listbox')).getAllByRole('option');
    expect(timed.querySelector('.wf-win-row-time')).toHaveTextContent('19:45');
    expect(untimed.querySelector('.wf-win-row-time')).toBeNull();
  });
});

describe('WindowRow on its own', () => {
  const night = {
    id: 'n', kind: 'night', eventType: 'ASTRO', date: '2026-09-03', label: 'Tomorrow', scored: false, badges: [],
  };

  it('draws the unscored dash for an unscored night when `shaped` is left out', () => {
    render(<WindowRow row={night} active={false} onSelect={() => {}} />);
    expect(screen.getByRole('option').querySelector('.wf-win-row-unscored')).toHaveTextContent('—');
  });

  it('draws nothing in the score cell for an unscored night on a shaped body', () => {
    render(<WindowRow row={night} active={false} onSelect={() => {}} shaped />);
    expect(screen.getByRole('option').querySelector('.wf-win-row-score')).toBeEmptyDOMElement();
  });

  it('redraws its topic icons when the badges change', () => {
    const tide = { ...night, badges: [{ type: 'KING_TIDE' }] };
    const aurora = { ...night, badges: [{ type: 'AURORA' }] };
    const { rerender } = render(<WindowRow row={tide} active={false} onSelect={() => {}} />);
    expect(screen.getByRole('option').querySelector('.wf-win-row-topics')).toHaveTextContent('\u{1F30A}');
    rerender(<WindowRow row={aurora} active={false} onSelect={() => {}} />);
    expect(screen.getByRole('option').querySelector('.wf-win-row-topics')).toHaveTextContent('\u{1F30C}');
  });
});

describe('RatedCell on its own', () => {
  it('draws nothing for an unknown count', () => {
    const { container } = render(<RatedCell />);
    expect(container).toBeEmptyDOMElement();
  });
});

describe('the pick vocabulary', () => {
  it('keeps its glyphs and words, one by one', async () => {
    // A module-level table: a fresh import is what reads it as written.
    vi.resetModules();
    const fresh = await import('../components/map/WindowControlParts.jsx');
    expect(Object.keys(fresh.PICK_TEXT)).toEqual(['best', 'also']);
    expect(fresh.PICK_TEXT.best.glyph).toBe('◎');
    expect(fresh.PICK_TEXT.best.words).toBe('Best bet');
    expect(fresh.PICK_TEXT.also.glyph).toBe('○');
    expect(fresh.PICK_TEXT.also.words).toBe('Also good');
  });
});
