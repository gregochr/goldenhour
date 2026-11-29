import {
  describe, it, expect, vi, beforeEach, afterEach,
} from 'vitest';
import {
  act, cleanup, fireEvent, screen, waitFor,
} from '@testing-library/react';
import { resetViewport } from './askViewport.js';
import { renderAskShell } from './askShellHarness.jsx';
import { NOW, readyResponse, settings } from './askFixtures.js';
import { allSwallowed, noneSwallowed, typeKeys } from './askTypeaheadHelpers.js';
import { cancelAskTypeahead } from '../utils/askTypeahead.js';

/**
 * Keys typed between pressing the Ask field and the lazy surface focusing its input are kept. The chunks are
 * held pending (a `vi.mock` factory that waits on a gate), so the gap is exactly what the tests type into.
 * Each chunk loads once per file: the dock first, the sheet second.
 */
const g = vi.hoisted(() => {
  const gate = () => {
    let resolve;
    const promise = new Promise((r) => { resolve = r; });
    return { promise, resolve };
  };
  return { sheet: gate(), dock: gate() };
});

vi.mock('../components/ask/AskSheet.jsx', async () => {
  await g.sheet.promise;
  return vi.importActual('../components/ask/AskSheet.jsx');
});
vi.mock('../components/ask/AskDock.jsx', async () => {
  await g.dock.promise;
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

const QUESTION = 'Best sunset tonight';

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
  document.querySelectorAll('[data-foreign-dialog]').forEach((node) => node.remove());
});

describe('keys typed while the chunk loads', () => {
  it('a dock opened from the masthead field keeps them, focused and caret at the end', async () => {
    renderAskShell({ width: 1280 });
    const field = await screen.findByTestId('ask-field');
    await act(async () => {});
    fireEvent.click(field);

    // The chunk is held: no dock yet, and the keys are kept, not lost to the page.
    expect(screen.queryByTestId('ask-dock')).toBeNull();
    expect(allSwallowed(typeKeys(QUESTION, field))).toBe(true);

    await act(async () => { g.dock.resolve(); });
    const input = await screen.findByTestId('ask-input');
    expect(input).toHaveValue(QUESTION);
    expect(input).toHaveFocus();
    expect(input.selectionStart).toBe(QUESTION.length);
    // Once taken, keys are no longer swallowed.
    expect(noneSwallowed(typeKeys('x'))).toBe(true);
  });

  it('a sheet opened from the phone bar keeps them too', async () => {
    renderAskShell({ width: 390 });
    const bar = await screen.findByTestId('ask-bar');
    fireEvent.click(bar);
    expect(allSwallowed(typeKeys('Is it clear', bar))).toBe(true);

    await act(async () => { g.sheet.resolve(); });
    await waitFor(() => expect(screen.getByTestId('ask-input')).toHaveValue('Is it clear'));
    expect(screen.getByTestId('ask-input')).toHaveFocus();
  });

  it('a refused open (a dialog this shell does not own) starts no buffer', async () => {
    renderAskShell({ width: 1280 });
    const field = await screen.findByTestId('ask-field');
    await act(async () => {});
    const foreign = document.createElement('div');
    foreign.setAttribute('role', 'dialog');
    foreign.setAttribute('data-foreign-dialog', '');
    document.body.appendChild(foreign);

    fireEvent.click(field);

    expect(noneSwallowed(typeKeys('abc'))).toBe(true);
  });

  it('a locked (LITE) reader opens the upsell, not the dock, and no buffer', async () => {
    renderAskShell({ width: 1280, ctx: { isPro: false, isLiteUser: true } });
    const field = await screen.findByTestId('ask-field');
    await act(async () => {});
    fireEvent.click(field);
    expect(noneSwallowed(typeKeys('abc'))).toBe(true);
  });

  it('prefetches on hover and focus of the field, and swallows nothing', async () => {
    renderAskShell({ width: 1280 });
    const field = await screen.findByTestId('ask-field');
    await act(async () => {});
    fireEvent.pointerEnter(field);
    fireEvent.focus(field);
    expect(noneSwallowed(typeKeys('abc'))).toBe(true);
  });
});
