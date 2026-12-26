/**
 * The heat strip's parts on their own, for what the strip's own tests cannot see: guards the strip never trips (it
 * always hands a real section, a ResizeObserver and lanes built from real entries), and each part's effect
 * dependencies, which the strip's many other re-runs would hide.
 */
import { render, renderHook, act } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useDayTileHeight } from '../hooks/useDayTileHeight.js';
import { useWatchHome } from '../hooks/useHeatStripWatch.js';
import { useHeatStripPaint } from '../hooks/useHeatStripPaint.js';
import { useStripFocusRescue } from '../hooks/useStripFocusRescue.js';
import { useAskHighlightScroll } from '../hooks/useAskHighlightScroll.js';
import HeatCardShell from '../components/heatstrip/HeatCardShell.jsx';
import { buildWatchedLanes } from '../utils/watchedDates.js';

vi.mock('../utils/watchedDates.js', () => ({ buildWatchedLanes: vi.fn() }));

/** The canvas host's one call that matters here: the repaint the strip forces. */
const repaintNow = vi.fn();
vi.mock('../hooks/useHeatCanvas.js', () => ({
  useHeatCanvas: () => ({
    attachFrame: () => {}, canvasRef: () => () => {}, geoFailed: false, repaintNow,
  }),
}));

afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
  document.body.replaceChildren();
});

describe('useDayTileHeight', () => {
  /** A tile row, inside the strip's section or loose. */
  const tileRow = (inSection) => {
    const section = document.createElement('div');
    if (inSection) section.className = 'wf-hstrip-block';
    const row = section.appendChild(document.createElement('div'));
    return { section, row };
  };

  it('disconnects its observer and takes the height back on unmount', () => {
    const disconnect = vi.fn();
    vi.stubGlobal('ResizeObserver', class {
      observe() {}

      disconnect = disconnect;
    });
    const { section, row } = tileRow(true);
    const { result, unmount } = renderHook(() => useDayTileHeight());
    act(() => { result.current(row); });
    expect(section.style.getPropertyValue('--wf-dh-h')).toBe('0px');

    unmount();

    expect(disconnect).toHaveBeenCalledTimes(1);
    expect(section.style.getPropertyValue('--wf-dh-h')).toBe('');
  });

  it.each([
    ['the row has no strip section', false, undefined],
    ['there is no ResizeObserver', true, 'none'],
  ])('writes nothing when %s', (_name, inSection, observer) => {
    if (observer === 'none') vi.stubGlobal('ResizeObserver', undefined);
    const { section, row } = tileRow(inSection);
    const { result } = renderHook(() => useDayTileHeight());

    act(() => { result.current(row); });

    expect(section.style.getPropertyValue('--wf-dh-h')).toBe('');
  });
});

describe('useWatchHome', () => {
  const DAY = '2026-08-05';

  /** The resolver the hook registers, over one stubbed lane. */
  function resolver({ lanes, lanesDrawn = true, cards = [] }) {
    buildWatchedLanes.mockReturnValue(lanes);
    const registerWatchHome = vi.fn(() => () => {});
    renderHook(() => useWatchHome({
      registerWatchHome, lanesDrawn, cards, matrix: { days: [{ date: DAY }] },
    }));
    return registerWatchHome.mock.calls.at(-1)[0];
  }

  it.each([
    ['the lanes are not drawn', { lanes: [{ date: DAY }], lanesDrawn: false }, null],
    ['the watch has no lane', { lanes: [] }, null],
    ['its day is not in the strip', { lanes: [{ date: '2026-09-01' }] }, null],
    ['the plan names the day', { lanes: [{ date: DAY, plan: { dow: 'Wed' } }] }, { dow: 'Wed' }],
    ['only a card names the day', { lanes: [{ date: DAY, plan: null }], cards: [{ date: DAY, dow: 'Thu' }] }, { dow: 'Thu' }],
    ['nothing names the day', { lanes: [{ date: DAY, plan: null }] }, null],
  ])('answers when %s', (_name, setup, expected) => {
    expect(resolver(setup)('any-key')).toEqual(expected);
  });
});

describe('useHeatStripPaint', () => {
  const OPEN = new Set();
  const start = { quietOpen: OPEN, quietKey: '2026-08-05' };
  const mount = () => renderHook((props) => useHeatStripPaint({
    cards: [], measureKey: null, frameAspect: 1, paint: () => {}, isMobile: false, ...props,
  }), { initialProps: start });

  it('forces no repaint on mount, nor on a re-render that changed neither the open folds nor the quiet days', () => {
    const { rerender } = mount();
    rerender({ ...start });
    expect(repaintNow).not.toHaveBeenCalled();
  });

  // Either change alone gives a hidden card its box; missing one leaves the opened fold's maps blank.
  it.each([
    ['a fold is opened', { quietOpen: new Set(['2026-08-05']) }],
    ['the quiet days change', { quietKey: '' }],
  ])('repaints once when %s', (_name, change) => {
    const { rerender } = mount();
    rerender({ ...start, ...change });
    expect(repaintNow).toHaveBeenCalledTimes(1);
  });
});

describe('useStripFocusRescue', () => {
  const DATE = '2026-08-05';
  const OPEN = new Set();

  /** A strip holding one day's fold button and its card, with focus recorded on the card's button. */
  function focusedCard() {
    document.body.innerHTML = `<div>
      <button data-testid="wf-quiet-fold" data-date="${DATE}">fold</button>
      <div class="body"><div data-testid="wf-heat-card" data-date="${DATE}"><button class="wf-hc-hit">card</button></div></div>
    </div>`;
    const root = document.body.firstElementChild;
    const fold = root.querySelector('[data-testid="wf-quiet-fold"]');
    const focus = vi.spyOn(fold, 'focus');
    const stripRef = { current: root };
    const view = renderHook((quietKey) => useStripFocusRescue(stripRef, OPEN, quietKey), { initialProps: '' });
    act(() => { view.result.current.onFocus({ target: root.querySelector('.wf-hc-hit') }); });
    const hideBody = () => { root.querySelector('.body').hidden = true; };
    return { ...view, focus, hideBody };
  }

  it('moves focus to the fold, without scrolling, when the focused card\'s day turns quiet', () => {
    const { rerender, focus, hideBody } = focusedCard();
    hideBody();

    rerender(DATE);

    expect(focus).toHaveBeenCalledExactlyOnceWith({ preventScroll: true });
  });

  it('does not look again on a re-render that changed neither the open folds nor the quiet days', () => {
    const { rerender, focus, hideBody } = focusedCard();
    hideBody();

    rerender('');

    expect(focus).not.toHaveBeenCalled();
  });
});

describe('useAskHighlightScroll', () => {
  /** The hook over a strip holding one highlighted card whose scroll is recorded. */
  function highlighted() {
    document.body.innerHTML = '<div><div data-ask-highlight="true"></div></div>';
    const root = document.body.firstElementChild;
    const scrollIntoView = vi.fn();
    root.firstElementChild.scrollIntoView = scrollIntoView;
    const stripRef = { current: root };
    const view = renderHook((keys) => useAskHighlightScroll(stripRef, keys), { initialProps: new Map([['a', 1]]) });
    return { ...view, scrollIntoView };
  }

  it('scrolls only as far as the card needs', () => {
    const { scrollIntoView } = highlighted();
    expect(scrollIntoView).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ block: 'nearest' }));
  });

  it.each([
    ['the same pick arrives again', 1, 1],
    ['the pick changes rank', 2, 2],
  ])('after %s, counts every scroll', (_name, rank, times) => {
    const { rerender, scrollIntoView } = highlighted();
    rerender(new Map([['a', rank]]));
    expect(scrollIntoView).toHaveBeenCalledTimes(times);
  });
});

describe('HeatCardShell', () => {
  const card = (away) => render(
    <HeatCardShell date="2026-08-05" away={away} view={{ className: 'wf-hc', askRank: null }} place={{}} onOpen={() => {}}>
      <span>face</span>
    </HeatCardShell>,
  ).container.firstElementChild;

  // First in the card: an absolutely positioned box placed after the canvas would paint over it (see the component).
  it('puts the stretched button before the card\'s face', () => {
    expect([...card(false).children].map((child) => child.className || child.tagName)).toEqual(['wf-hc-hit', 'SPAN']);
  });

  it.each([
    ['an away', true, 'wf-hc wf-hc-away'],
    ['any other', false, 'wf-hc'],
  ])('gives %s card its classes', (_name, away, className) => {
    expect(card(away).className).toBe(className);
  });
});
