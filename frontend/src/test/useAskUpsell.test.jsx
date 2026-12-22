import {
  describe, it, expect, vi, beforeEach, afterEach,
} from 'vitest';
import { act, cleanup, fireEvent, renderHook } from '@testing-library/react';
import useAskUpsell from '../hooks/useAskUpsell.js';

/**
 * `useAskUpsell` (shell-app-split-plan.md W9a) against real DOM nodes: the release, the two listeners and every
 * condition of the focus repair. The shell-level behaviour is `AskUpsell.test.jsx`.
 */
const nodes = {};

function makeNode(tag, parent = document.body) {
  const node = document.createElement(tag);
  node.tabIndex = -1;
  parent.appendChild(node);
  return node;
}

let screenNode;
let setAskUpsellFor;

beforeEach(() => {
  document.body.innerHTML = '';
  nodes.shell = makeNode('div');
  nodes.root = makeNode('div', nodes.shell);
  nodes.inside = makeNode('button', nodes.root);
  nodes.trigger = makeNode('button', nodes.shell);
  nodes.outside = makeNode('button', nodes.shell);
  nodes.screen = makeNode('h1', nodes.shell);
  screenNode = vi.fn(() => nodes.screen);
  setAskUpsellFor = vi.fn();
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const refs = () => ({
  shellRef: { current: nodes.shell },
  askUpsellRootRef: { current: nodes.root },
  askTriggerRef: { current: nodes.trigger },
});

const OPEN = {
  askUpsellFor: 'field',
  askUpsellOpen: true,
  askEntryKind: 'field',
  askLocked: true,
  askBlocked: false,
  askDialogOpen: false,
};
const CLOSED = { ...OPEN, askUpsellFor: null, askUpsellOpen: false };

/** Renders the hook over one set of nodes; `rerender(state)` changes the shell's values, never the refs. */
function mount(initial = OPEN) {
  const stable = refs();
  return renderHook(
    (state) => useAskUpsell({
      setAskUpsellFor, screenFocusNode: screenNode, ...stable, ...state,
    }),
    { initialProps: initial },
  );
}

const foreignDialog = () => {
  const dialog = makeNode('div');
  dialog.setAttribute('role', 'dialog');
  return dialog;
};

describe('the release', () => {
  it('lets the state go when it is held but not open', () => {
    mount({ ...OPEN, askUpsellOpen: false });

    expect(setAskUpsellFor).toHaveBeenCalledWith(null);
  });

  it('leaves an open upsell alone', () => {
    mount(OPEN);

    expect(setAskUpsellFor).not.toHaveBeenCalled();
  });

  it('does nothing when no state is held', () => {
    mount(CLOSED);

    expect(setAskUpsellFor).not.toHaveBeenCalled();
  });
});

describe.each([
  ['the outside press', (node) => fireEvent.pointerDown(node)],
  ['focus arriving elsewhere', (node) => act(() => node.focus())],
])('%s', (_name, arrive) => {
  it('closes for a node outside the popover', () => {
    mount();

    arrive(nodes.outside);

    expect(setAskUpsellFor).toHaveBeenCalledWith(null);
  });

  it.each([['inside the popover', 'inside'], ['on the trigger', 'trigger']])('stays open %s', (_where, key) => {
    mount();

    arrive(nodes[key]);

    expect(setAskUpsellFor).not.toHaveBeenCalled();
  });

  it('does not listen while closed', () => {
    mount(CLOSED);

    arrive(nodes.outside);

    expect(setAskUpsellFor).not.toHaveBeenCalled();
  });

  it('stops listening once it closes', () => {
    const { rerender } = mount();
    rerender(CLOSED);

    arrive(nodes.outside);

    expect(setAskUpsellFor).not.toHaveBeenCalled();
  });
});

describe('the press listener', () => {
  it('closes even when the pressed node stops the event, because it listens in capture', () => {
    mount();
    nodes.outside.addEventListener('pointerdown', (e) => e.stopPropagation());

    fireEvent.pointerDown(nodes.outside);

    expect(setAskUpsellFor).toHaveBeenCalledWith(null);
  });

  it('stands down over a dialog the shell does not own', () => {
    foreignDialog();
    mount();

    fireEvent.pointerDown(nodes.outside);

    expect(setAskUpsellFor).not.toHaveBeenCalled();
  });
});

describe('the focus listener', () => {
  it('closes for focus arriving inside a dialog the shell does not own', () => {
    const dialog = foreignDialog();
    mount();

    act(() => dialog.focus());

    expect(setAskUpsellFor).toHaveBeenCalledWith(null);
  });
});

/** Opens with focus on <body>, then lets the upsell go for the reason in `after`. */
function letGo(after, { focus } = {}) {
  const { rerender } = mount(OPEN);
  if (focus) act(() => focus.focus());
  else expect(document.activeElement).toBe(document.body);
  setAskUpsellFor.mockClear();
  rerender({
    ...OPEN, askUpsellOpen: false, askUpsellFor: null, ...after,
  });
}

describe('the focus repair', () => {
  it('sends stranded focus to the trigger when the entry changes kind', () => {
    letGo({ askEntryKind: 'dock-field' });

    expect(document.activeElement).toBe(nodes.trigger);
  });

  it('sends stranded focus to the trigger when the lock lifts', () => {
    letGo({ askLocked: false });

    expect(document.activeElement).toBe(nodes.trigger);
  });

  it('sends stranded focus to the screen when the backend blocks a disabled trigger', () => {
    nodes.trigger.disabled = true;
    letGo({ askBlocked: true });

    expect(document.activeElement).toBe(nodes.screen);
  });

  it('sends stranded focus to the screen when the trigger has gone', () => {
    nodes.trigger.remove();
    letGo({ askEntryKind: null });

    expect(document.activeElement).toBe(nodes.screen);
  });

  it('does nothing when the trigger has gone and the screen has no focus target', () => {
    nodes.trigger.remove();
    screenNode.mockReturnValue(null);

    letGo({ askEntryKind: null });

    expect(document.activeElement).toBe(document.body);
  });

  it('focuses without scrolling the page', () => {
    const spy = vi.spyOn(nodes.trigger, 'focus');

    letGo({ askLocked: false });

    expect(spy).toHaveBeenCalledWith({ preventScroll: true });
  });

  it('leaves focus alone after a plain close', () => {
    letGo({});

    expect(document.activeElement).toBe(document.body);
  });

  it('leaves focus alone when a dialog opened', () => {
    letGo({ askBlocked: true, askDialogOpen: true });

    expect(document.activeElement).toBe(document.body);
  });

  it('leaves focus on a connected element that holds it', () => {
    letGo({ askLocked: false }, { focus: nodes.outside });

    expect(document.activeElement).toBe(nodes.outside);
  });

  it('does nothing when the upsell was never open', () => {
    const { rerender } = mount(CLOSED);

    rerender({ ...CLOSED, askLocked: false });

    expect(document.activeElement).toBe(document.body);
    expect(screenNode).not.toHaveBeenCalled();
  });

  it('does nothing while it stays open', () => {
    const { rerender } = mount(OPEN);

    rerender({ ...OPEN, screenFocusNode: () => nodes.screen });

    expect(document.activeElement).toBe(document.body);
  });
});
