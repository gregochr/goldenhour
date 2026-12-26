/**
 * The guards of the heat strip's small hooks that the strip's own tests cannot reach: the strip always hands them a
 * real section, a browser with a ResizeObserver and lanes built from real entries.
 */
import { renderHook, act } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useDayTileHeight } from '../hooks/useDayTileHeight.js';
import { useWatchHome } from '../hooks/useHeatStripWatch.js';
import { buildWatchedLanes } from '../utils/watchedDates.js';

vi.mock('../utils/watchedDates.js', () => ({ buildWatchedLanes: vi.fn() }));

afterEach(() => { vi.unstubAllGlobals(); });

describe('useDayTileHeight', () => {
  /** A tile row, inside the strip's section or loose. */
  const tileRow = (inSection) => {
    const section = document.createElement('div');
    if (inSection) section.className = 'wf-hstrip-block';
    const row = section.appendChild(document.createElement('div'));
    return { section, row };
  };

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
