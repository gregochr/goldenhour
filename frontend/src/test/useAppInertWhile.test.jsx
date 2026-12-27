import {
  describe, it, expect, beforeEach, afterEach,
} from 'vitest';
import { cleanup, renderHook } from '@testing-library/react';
import useAppInertWhile from '../hooks/useAppInertWhile.js';

/**
 * `useAppInertWhile` (shell-app-split-plan.md W9b) against real DOM nodes: the walk up to the app's container and
 * every branch. The shell-level behaviour is `AskShellEntry.test.jsx`.
 */
let container;
let node;

const renderInert = (active, ref = { current: node }) => renderHook(
  ({ on }) => useAppInertWhile(on, ref),
  { initialProps: { on: active } },
);

beforeEach(() => {
  document.body.innerHTML = '';
  container = document.body.appendChild(document.createElement('div'));
  node = container.appendChild(document.createElement('div')).appendChild(document.createElement('div'));
});

afterEach(cleanup);

describe('useAppInertWhile', () => {
  it('leaves the page alone while it is not active', () => {
    renderInert(false);
    expect(container).not.toHaveAttribute('inert');
  });

  it("makes the node's ancestor directly under <body> inert, and nothing between", () => {
    renderInert(true);
    expect(container).toHaveAttribute('inert', '');
    expect(node).not.toHaveAttribute('inert');
    expect(node.parentElement).not.toHaveAttribute('inert');
    expect(document.body).not.toHaveAttribute('inert');
  });

  it('takes it off when it stops being active', () => {
    const { rerender } = renderInert(true);
    rerender({ on: false });
    expect(container).not.toHaveAttribute('inert');
  });

  it('sets it again the next time it becomes active', () => {
    const { rerender } = renderInert(true);
    rerender({ on: false });
    rerender({ on: true });
    expect(container).toHaveAttribute('inert', '');
  });

  it('takes it off on unmount', () => {
    const { unmount } = renderInert(true);
    unmount();
    expect(container).not.toHaveAttribute('inert');
  });

  it('neither sets nor clears a container something else already made inert', () => {
    container.setAttribute('inert', 'theirs');
    const { unmount } = renderInert(true);
    expect(container).toHaveAttribute('inert', 'theirs');
    unmount();
    expect(container).toHaveAttribute('inert', 'theirs');
  });

  it.each([
    ['<body>', () => document.body],
    ['<html>', () => document.documentElement],
    ['nothing', () => null],
  ])('never makes anything inert when the node is %s', (_name, target) => {
    renderInert(true, { current: target() });
    expect(document.querySelector('[inert]')).toBeNull();
  });
});
