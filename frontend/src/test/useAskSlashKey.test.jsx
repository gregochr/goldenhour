import {
  describe, it, expect, vi, beforeEach, afterEach,
} from 'vitest';
import { cleanup, fireEvent, renderHook } from '@testing-library/react';
import useAskSlashKey from '../hooks/useAskSlashKey.js';

/**
 * `useAskSlashKey` (shell-app-split-plan.md W9c): when the listener is there, and each refusal. The shell-level
 * behaviour is `AskShellKey.test.jsx`.
 */
let shell;
let openAskDock;

beforeEach(() => {
  document.body.innerHTML = '';
  shell = document.body.appendChild(document.createElement('div'));
  openAskDock = vi.fn();
});

afterEach(cleanup);

function renderKey(initial = {}) {
  const hook = renderHook(
    (props) => useAskSlashKey({ shellRef: { current: shell }, openAskDock, ...props }),
    { initialProps: { askDockEntry: 'dock-field', askKeyRefused: false, ...initial } },
  );
  /** Re-renders with the given entry and refusal, then says whether a press is taken. */
  const takenWith = (askDockEntry, askKeyRefused = false) => {
    hook.rerender({ askDockEntry, askKeyRefused });
    return taken();
  };
  return { ...hook, takenWith };
}

/** A `/` press; returns false when the listener took it (preventDefault). */
const slash = (target = document.body, init = {}) => fireEvent.keyDown(target, { key: '/', ...init });

const taken = () => {
  openAskDock.mockClear();
  const passedThrough = slash();
  return !passedThrough && openAskDock.mock.calls.length === 1;
};

/** Asserts the press reached the page: not taken, and no dock. */
function expectLeftAlone(target, init) {
  expect(slash(target, init)).toBe(true);
  expect(openAskDock).not.toHaveBeenCalled();
}

describe('useAskSlashKey', () => {
  it('takes / and opens the dock while there is an entry', () => {
    renderKey();
    expect(taken()).toBe(true);
  });

  it('takes no other key', () => {
    renderKey();
    expect(fireEvent.keyDown(document.body, { key: 'a' })).toBe(true);
    expect(openAskDock).not.toHaveBeenCalled();
  });

  it('listens only while there is an entry: attached late, detached again, and gone on unmount', () => {
    const { takenWith, unmount } = renderKey({ askDockEntry: null });
    expect(taken()).toBe(false);
    expect(takenWith('dock-field')).toBe(true);
    expect(takenWith(null)).toBe(false);
    expect(takenWith('dock-field')).toBe(true);
    unmount();
    expect(taken()).toBe(false);
  });

  it('follows the refusal both ways', () => {
    const { takenWith } = renderKey({ askKeyRefused: true });
    expect(taken()).toBe(false);
    expect(takenWith('dock-field')).toBe(true);
    expect(takenWith('dock-field', true)).toBe(false);
  });

  it.each(['metaKey', 'ctrlKey', 'altKey'])('leaves / alone with %s held', (modifier) => {
    renderKey();
    expectLeftAlone(document.body, { [modifier]: true });
  });

  it.each(['input', 'textarea', 'select', 'contenteditable'])('leaves / to a %s', (kind) => {
    renderKey();
    const field = shell.appendChild(document.createElement(kind === 'contenteditable' ? 'div' : kind));
    // jsdom has no `isContentEditable`: the host is given the `true` a browser computes.
    if (kind === 'contenteditable') Object.defineProperty(field, 'isContentEditable', { value: true });
    expectLeftAlone(field);
  });

  it('refuses over a dialog outside the shell, and not over one inside it', () => {
    renderKey();
    const inside = shell.appendChild(document.createElement('div'));
    inside.setAttribute('role', 'dialog');
    expect(taken()).toBe(true);
    document.body.appendChild(inside);
    expect(taken()).toBe(false);
  });
});
