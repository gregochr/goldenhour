import React from 'react';
import {
  describe, it, expect, vi, afterEach,
} from 'vitest';
import {
  cleanup, fireEvent, render, screen,
} from '@testing-library/react';
import AskDock from '../components/ask/AskDock.jsx';

vi.mock('../components/ask/AskConversation.jsx', () => ({ default: () => null }));
vi.mock('../components/ask/AskInputRow.jsx', () => ({ default: () => null }));
vi.mock('../components/ask/AskClearAnswer.jsx', () => ({ default: () => null }));

/**
 * The dock's own Escape listener across renders: one subscription for the dock's life, removed with it,
 * and always calling the close it was last handed.
 */

const inputRef = { current: null };
const fallbackFocus = () => null;
const tree = (onClose) => (
  <AskDock
    band="wide"
    sticky={false}
    inert={false}
    view="plan"
    viewLabel="This week · all regions"
    contextLabel="on This week"
    inputRef={inputRef}
    onClose={onClose}
    fallbackFocus={fallbackFocus}
  />
);

/** The keydown calls made on the dock's own node (React listens at the root, never here). */
const onDock = (spy) => spy.mock.calls.filter(
  (call, i) => spy.mock.contexts[i]?.dataset?.testid === 'ask-dock' && call[0] === 'keydown',
);

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('the dock’s Escape listener', () => {
  it('calls the close it was last handed', () => {
    const first = vi.fn();
    const latest = vi.fn();
    const view = render(tree(first));
    view.rerender(tree(latest));

    fireEvent.keyDown(screen.getByTestId('ask-dock-close'), { key: 'Escape' });

    expect(latest).toHaveBeenCalledTimes(1);
    expect(first).not.toHaveBeenCalled();
  });

  it('is added once however often the dock renders, and removed with it', () => {
    const added = vi.spyOn(HTMLElement.prototype, 'addEventListener');
    const removed = vi.spyOn(HTMLElement.prototype, 'removeEventListener');
    const view = render(tree(vi.fn()));
    view.rerender(tree(vi.fn()));
    view.rerender(tree(vi.fn()));
    expect(onDock(added)).toHaveLength(1);
    expect(onDock(removed)).toHaveLength(0);
    const [[, listener]] = onDock(added);

    view.unmount();

    expect(onDock(removed)).toHaveLength(1);
    expect(onDock(removed)[0][1]).toBe(listener);
  });
});
