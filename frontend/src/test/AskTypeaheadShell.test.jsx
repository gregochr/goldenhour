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
 * Keys typed between pressing the Ask field and the lazy surface focusing its input are kept. Each surface
 * is wrapped in a component that suspends on a gate re-armed per test, so the gap before the dock or sheet
 * mounts is exactly what the tests type into (a `vi.mock` chunk gate would only work once per file).
 */
const g = vi.hoisted(() => {
  const gate = () => {
    const held = { done: false };
    held.promise = new Promise((r) => { held.resolve = () => { held.done = true; r(); }; });
    return held;
  };
  return { gate, sheet: gate(), dock: gate() };
});

/** Wraps a real surface so it mounts only once its gate has resolved. */
async function gated(path, gateName) {
  const actual = await vi.importActual(path);
  const Actual = actual.default;
  function Gated(props) {
    // Throwing the promise is what `lazy` does: the surface is absent until the gate opens.
    if (!g[gateName].done) throw g[gateName].promise;
    return <Actual {...props} />;
  }
  return { ...actual, default: Gated };
}
vi.mock('../components/ask/AskSheet.jsx', () => gated('../components/ask/AskSheet.jsx', 'sheet'));
vi.mock('../components/ask/AskDock.jsx', () => gated('../components/ask/AskDock.jsx', 'dock'));
vi.mock('../api/almanacApi.js', () => import('./askTypeaheadHelpers.js').then((m) => m.almanacMock()));
vi.mock('../api/askApi.js', async (importOriginal) => (
  (await import('./askTypeaheadHelpers.js')).askApiMock(await importOriginal())
));
import { getAskSettings, getReady } from '../api/askApi.js';

const QUESTION = 'Best sunset tonight';

beforeEach(() => {
  g.sheet = g.gate();
  g.dock = g.gate();
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
  localStorage.clear();
  getReady.mockReset().mockResolvedValue(readyResponse());
  getAskSettings.mockReset().mockResolvedValue(settings());
});

afterEach(() => {
  cleanup();
  cancelAskTypeahead();
  vi.restoreAllMocks();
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

  it('the / shortcut keeps the keys typed after it while the dock loads', async () => {
    renderAskShell({ width: 1280 });
    await screen.findByTestId('ask-field');
    await act(async () => {});

    typeKeys('/');
    expect(screen.queryByTestId('ask-dock')).toBeNull();
    expect(allSwallowed(typeKeys(QUESTION))).toBe(true);

    await act(async () => { g.dock.resolve(); });
    const input = await screen.findByTestId('ask-input');
    expect(input).toHaveValue(QUESTION);
    expect(input).toHaveFocus();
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
