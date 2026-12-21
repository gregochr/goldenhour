import React, { Suspense } from 'react';
import {
  describe, it, expect, vi, beforeEach, afterEach,
} from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';

/**
 * The shell's lazy chunks and warmers. Each target module is mocked with a factory that counts how
 * many times it ran, so "imports exactly its targets" is a count of factory calls: a warmer that
 * reaches for one chunk too many (or too few) changes a count. `vi.resetModules()` between tests
 * plus `vi.doMock` makes every factory run again, so a count is that test's alone.
 */
const { calls, target } = vi.hoisted(() => {
  const state = {
    heat: 0, search: 0, area: 0, fourDay: 0, dock: 0, sheet: 0, failing: false,
  };
  const factory = (key, testId) => async () => {
    state[key] += 1;
    if (state.failing) throw new Error(`${key} chunk failed`);
    const { createElement } = await import('react');
    return { default: () => createElement('div', { 'data-testid': testId }, testId) };
  };
  return { calls: state, target: factory };
});

const MOCKS = [
  ['../components/WindowFirstHeatStrip.jsx', 'heat', 'chunk-heat'],
  ['../components/PlanSearch.jsx', 'search', 'chunk-search'],
  ['../components/AreaSheet.jsx', 'area', 'chunk-area'],
  ['../components/LocationFourDaySheet.jsx', 'fourDay', 'chunk-four-day'],
  ['../components/ask/AskDock.jsx', 'dock', 'chunk-dock'],
  ['../components/ask/AskSheet.jsx', 'sheet', 'chunk-sheet'],
];

const ZERO = {
  heat: 0, search: 0, area: 0, fourDay: 0, dock: 0, sheet: 0,
};
const counts = () => ({
  heat: calls.heat,
  search: calls.search,
  area: calls.area,
  fourDay: calls.fourDay,
  dock: calls.dock,
  sheet: calls.sheet,
});
const settle = () => new Promise((resolve) => { setTimeout(resolve, 20); });
/** Runs `warm` against a chunk that fails to load; resolves with every rejection nothing handled. */
const unhandledAfter = async (warm) => {
  const seen = [];
  const listener = (reason) => { seen.push(reason?.message ?? String(reason)); };
  process.on('unhandledRejection', listener);
  try {
    warm();
    await settle();
  } finally {
    process.off('unhandledRejection', listener);
  }
  return seen;
};

let chunks;
beforeEach(async () => {
  vi.resetModules();
  MOCKS.forEach(([path, key, testId]) => vi.doMock(path, target(key, testId)));
  Object.assign(calls, ZERO, { failing: false });
  chunks = await import('../components/shell/shellChunks.js');
});
afterEach(cleanup);

describe('importing the chunk module', () => {
  it('fetches nothing: every lazy() waits to be rendered', () => {
    expect(counts()).toEqual(ZERO);
  });
});

describe('warmStackedChunks', () => {
  it('imports the three stackable dialogs and nothing else', async () => {
    chunks.warmStackedChunks();
    await settle();
    expect(counts()).toEqual({ ...ZERO, fourDay: 1, search: 1, area: 1 });
  });

  it('swallows a failed fetch', async () => {
    calls.failing = true;
    expect(await unhandledAfter(() => chunks.warmStackedChunks())).toEqual([]);
    expect(counts()).toEqual({ ...ZERO, fourDay: 1, search: 1, area: 1 });
  });
});

describe('warmAskDock', () => {
  it('imports the dock only', async () => {
    chunks.warmAskDock();
    await settle();
    expect(counts()).toEqual({ ...ZERO, dock: 1 });
  });

  it('swallows a failed fetch', async () => {
    calls.failing = true;
    expect(await unhandledAfter(() => chunks.warmAskDock())).toEqual([]);
    expect(counts()).toEqual({ ...ZERO, dock: 1 });
  });
});

describe('warmAskSheet', () => {
  it('imports the sheet only', async () => {
    chunks.warmAskSheet();
    await settle();
    expect(counts()).toEqual({ ...ZERO, sheet: 1 });
  });

  it('swallows a failed fetch', async () => {
    calls.failing = true;
    expect(await unhandledAfter(() => chunks.warmAskSheet())).toEqual([]);
    expect(counts()).toEqual({ ...ZERO, sheet: 1 });
  });
});

describe('the lazy components', () => {
  const cases = [
    ['WindowFirstHeatStrip', 'heat', 'chunk-heat'],
    ['PlanSearch', 'search', 'chunk-search'],
    ['AreaSheet', 'area', 'chunk-area'],
    ['LocationFourDaySheet', 'fourDay', 'chunk-four-day'],
    ['AskDock', 'dock', 'chunk-dock'],
    ['AskSheet', 'sheet', 'chunk-sheet'],
  ];
  it.each(cases)('%s loads its own module, and only that one, when rendered', async (name, key, testId) => {
    const Lazy = chunks[name];
    render(React.createElement(Suspense, { fallback: null }, React.createElement(Lazy)));
    expect(await screen.findByTestId(testId)).toBeInTheDocument();
    expect(counts()).toEqual({ ...ZERO, [key]: 1 });
  });

  it('warming then rendering the dock fetches it once', async () => {
    chunks.warmAskDock();
    const { AskDock } = chunks;
    render(React.createElement(Suspense, { fallback: null }, React.createElement(AskDock)));
    expect(await screen.findByTestId('chunk-dock')).toBeInTheDocument();
    expect(counts()).toEqual({ ...ZERO, dock: 1 });
  });
});
