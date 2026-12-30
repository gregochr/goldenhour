import React, { createRef, StrictMode } from 'react';
import {
  describe, it, expect, vi, beforeEach, afterEach,
} from 'vitest';
import {
  act, cleanup, fireEvent, render, screen,
} from '@testing-library/react';
import AskInputRow from '../components/ask/AskInputRow.jsx';
import { cancelAskTypeahead, startAskTypeahead } from '../utils/askTypeahead.js';
import { typeKeys, noneSwallowed, allSwallowed } from './askTypeaheadHelpers.js';

const askState = vi.hoisted(() => ({ value: {}, context: {} }));
vi.mock('../context/AskContext.jsx', () => ({ useAsk: () => askState.value }));
vi.mock('../hooks/useAskRequestContext.js', () => ({ default: () => askState.context }));

/**
 * What the input row keeps across renders and answers: the typed-ahead keys are taken once, the field
 * and the form are the same nodes while the "Next question" row comes and goes, a refused question comes
 * back only if nothing else was typed, and the chip's ✕ hands focus to the field before it unmounts.
 */

const NO_WINDOW = {
  regionIds: [], windowId: null, windowLabel: null, viewLabel: 'Plan',
};
const WINDOW = {
  regionIds: [3], windowId: '2026-10-10_sunrise', windowLabel: 'Saturday sunrise', viewLabel: 'Map',
};

const inputRef = createRef();

const askValue = (overrides) => ({
  phase: 'empty',
  asked: null,
  typedDisabled: false,
  removedWindow: null,
  askTyped: vi.fn(async () => 'answered'),
  removeContextWindow: vi.fn(),
  ...overrides,
});

// Only the map view ever has a window to send, so a context with one is rendered as the map view.
const tree = () => (
  <AskInputRow inputRef={inputRef} view={askState.context.windowId ? 'map' : 'plan'} viewLabel="Plan" />
);

function mount({ ask = {}, context = NO_WINDOW, wrapper } = {}) {
  askState.value = askValue(ask);
  askState.context = context;
  return render(tree(), wrapper ? { wrapper } : undefined);
}

function update(view, { ask = {}, context = askState.context } = {}) {
  askState.value = { ...askState.value, ...ask };
  askState.context = context;
  view.rerender(tree());
}

const field = () => screen.getByTestId('ask-input');
const send = async (text) => {
  fireEvent.change(field(), { target: { value: text } });
  await act(async () => { fireEvent.submit(screen.getByTestId('ask-input-row')); });
};

beforeEach(() => { cancelAskTypeahead(); });

afterEach(() => {
  cleanup();
  cancelAskTypeahead();
  vi.restoreAllMocks();
});

describe('keys typed before the box opened', () => {
  it('are taken once: a later render leaves a newer buffer alone', () => {
    startAskTypeahead();
    typeKeys('Best');
    const view = mount();
    expect(field()).toHaveValue('Best');

    startAskTypeahead();
    typeKeys('zz');
    update(view, { ask: { phase: 'busy' } });
    update(view, { ask: { phase: 'answer' } });

    expect(field()).toHaveValue('Best');
    expect(allSwallowed(typeKeys('x'))).toBe(true);
  });

  it('are kept once under StrictMode, which runs effects twice', () => {
    startAskTypeahead();
    typeKeys('Best');

    mount({ wrapper: StrictMode });

    expect(field()).toHaveValue('Best');
  });

  it('move the caret once, not again as the reader carries on', async () => {
    const caret = vi.spyOn(HTMLInputElement.prototype, 'setSelectionRange');
    startAskTypeahead();
    typeKeys('Best');
    mount();
    expect(caret).toHaveBeenCalledTimes(1);
    expect(caret).toHaveBeenCalledWith(4, 4);

    fireEvent.change(field(), { target: { value: 'Best sunset' } });
    fireEvent.change(field(), { target: { value: 'Best sunse' } });

    expect(caret).toHaveBeenCalledTimes(1);
  });

  it('leave a buffer started later alone when typed questions go off after it opened', () => {
    const view = mount();

    startAskTypeahead();
    update(view, { ask: { typedDisabled: true } });

    expect(allSwallowed(typeKeys('x'))).toBe(true);
    cancelAskTypeahead();
    expect(noneSwallowed(typeKeys('y'))).toBe(true);
  });
});

describe('a question that did not go through', () => {
  it.each(['refused', 'ignored'])('%s: comes back into the empty field', async (outcome) => {
    mount({ ask: { askTyped: vi.fn(async () => outcome) } });

    await send('  Where tonight?  ');

    expect(field()).toHaveValue('Where tonight?');
  });

  it.each(['answered', 'failed', 'superseded'])('%s: leaves the field empty', async (outcome) => {
    mount({ ask: { askTyped: vi.fn(async () => outcome) } });

    await send('Where tonight?');

    expect(field()).toHaveValue('');
  });

  it('does not overwrite what the reader has typed meanwhile', async () => {
    let settle;
    const askTyped = vi.fn(() => new Promise((resolve) => { settle = resolve; }));
    mount({ ask: { askTyped } });
    await send('Where tonight?');
    expect(field()).toHaveValue('');

    fireEvent.change(field(), { target: { value: 'And Sunday?' } });
    await act(async () => { settle('refused'); });

    expect(field()).toHaveValue('And Sunday?');
  });

  it('sends the trimmed question with the surface\u2019s context of the moment', async () => {
    const askTyped = vi.fn(async () => 'answered');
    mount({ ask: { askTyped }, context: WINDOW });

    await send('Where tonight?');

    expect(askTyped).toHaveBeenCalledWith('Where tonight?', {
      regionIds: [3],
      windowId: '2026-10-10_sunrise',
      windowLabel: 'Saturday sunrise',
      view: 'map',
      viewLabel: 'Map',
    });
  });
});

describe('the "Next question" row coming and going', () => {
  it('is drawn when only the view differs: asked on This week, then the map with no window published', () => {
    askState.value = askValue({ phase: 'answer', asked: { windowId: null, viewLabel: 'This week' } });
    askState.context = { ...NO_WINDOW, viewLabel: 'Map \u00b7 all regions' };

    render(<AskInputRow inputRef={inputRef} view="map" viewLabel="Map \u00b7 all regions" />);

    expect(screen.getByTestId('ask-next-view')).toHaveTextContent('Map \u00b7 all regions');
    expect(screen.queryByTestId('ask-next-window')).toBeNull();
  });

  const asked = {
    phase: 'answer',
    asked: { windowId: '2026-10-10_sunrise', viewLabel: 'Map' },
  };

  it('keeps the same field and form, with their draft and focus', () => {
    const view = mount({ context: WINDOW });
    const node = field();
    const form = screen.getByTestId('ask-input-row');
    fireEvent.change(node, { target: { value: 'half typed' } });
    node.focus();

    update(view, { ask: asked });
    expect(screen.getByTestId('ask-next-context')).toBeInTheDocument();
    update(view, { ask: { phase: 'empty', asked: null } });
    expect(screen.queryByTestId('ask-next-context')).toBeNull();

    expect(field()).toBe(node);
    expect(screen.getByTestId('ask-input-row')).toBe(form);
    expect(node).toHaveValue('half typed');
    expect(document.activeElement).toBe(node);
  });

  it('puts focus on the field, without scrolling, before the window is taken out', () => {
    const order = [];
    const removeContextWindow = vi.fn((id) => {
      order.push(['remove', id, document.activeElement === field()]);
    });
    mount({ ask: { ...asked, removeContextWindow }, context: WINDOW });
    const focus = vi.spyOn(field(), 'focus');

    fireEvent.click(screen.getByTestId('ask-next-window-remove'));

    expect(focus).toHaveBeenCalledWith({ preventScroll: true });
    expect(order).toEqual([['remove', '2026-10-10_sunrise', true]]);
  });
});

describe('the words not yet sent', () => {
  it('come back when the row is mounted again, caret after them', () => {
    let words = '';
    const draft = { read: () => words, write: (next) => { words = next; } };
    const view = mount({ ask: { draft } });
    fireEvent.change(field(), { target: { value: 'half a question' } });
    view.unmount();
    mount({ ask: { draft } });
    expect(field()).toHaveValue('half a question');
    expect(field().selectionStart).toBe('half a question'.length);
  });
});
