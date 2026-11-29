import {
  describe, it, expect, vi, beforeEach, afterEach,
} from 'vitest';
import { act, cleanup, screen } from '@testing-library/react';
import { resetViewport } from './askViewport.js';
import { renderAskShell } from './askShellHarness.jsx';
import { NOW, readyResponse, settings } from './askFixtures.js';
import { allSwallowed, typeKeys } from './askTypeaheadHelpers.js';
import { cancelAskTypeahead } from '../utils/askTypeahead.js';

/** The `/` key opens the dock like the field's press does, and keeps the keys typed after it. */
const g = vi.hoisted(() => {
  let resolve;
  const promise = new Promise((r) => { resolve = r; });
  return { promise, resolve };
});

vi.mock('../components/ask/AskDock.jsx', async () => {
  await g.promise;
  return vi.importActual('../components/ask/AskDock.jsx');
});
vi.mock('../api/almanacApi.js', () => ({
  getAlmanac: vi.fn(() => Promise.resolve({
    builtFor: '2026-10-05', bands: null, counts: null, conditions: [], entries: [],
  })),
  ALMANAC_DAYS: 90,
}));
vi.mock('../api/askApi.js', async (importOriginal) => ({
  ...(await importOriginal()),
  getReady: vi.fn(),
  ask: vi.fn(),
  getAskSettings: vi.fn(),
}));
import { getAskSettings, getReady } from '../api/askApi.js';

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
  localStorage.clear();
  getReady.mockReset().mockResolvedValue(readyResponse());
  getAskSettings.mockReset().mockResolvedValue(settings());
});

afterEach(() => {
  cleanup();
  cancelAskTypeahead();
  vi.useRealTimers();
  resetViewport();
});

describe('the / shortcut', () => {
  it('keeps the keys typed after it while the dock chunk loads', async () => {
    renderAskShell({ width: 1280 });
    await screen.findByTestId('ask-field');
    await act(async () => {});

    typeKeys('/');
    expect(screen.queryByTestId('ask-dock')).toBeNull();
    expect(allSwallowed(typeKeys('Best sunset tonight'))).toBe(true);

    await act(async () => { g.resolve(); });
    const input = await screen.findByTestId('ask-input');
    expect(input).toHaveValue('Best sunset tonight');
    expect(input).toHaveFocus();
  });
});
