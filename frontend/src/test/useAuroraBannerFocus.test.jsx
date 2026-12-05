import React from 'react';
import { describe, it, expect } from 'vitest';
import { render, renderHook, screen } from '@testing-library/react';
import { useAuroraBannerFocusRefs, useAuroraBannerFocusRestore } from '../hooks/useAuroraBannerFocus.js';

describe('useAuroraBannerFocusRefs', () => {
  it('starts with no pending press, no held button and empty button refs', () => {
    const { result } = renderHook(() => useAuroraBannerFocusRefs());
    expect(result.current.focusPendingRef.current).toBe(false);
    expect(result.current.heldFocusRef.current).toBeNull();
    expect(result.current.toggleRef.current).toBeNull();
    expect(result.current.dismissRef.current).toBeNull();
  });

  it('remembers which button took focus', () => {
    const { result } = renderHook(() => useAuroraBannerFocusRefs());
    result.current.hold('toggle').onFocus();
    expect(result.current.heldFocusRef.current).toBe('toggle');
    result.current.hold('dismiss').onFocus();
    expect(result.current.heldFocusRef.current).toBe('dismiss');
  });

  it('clears the held button when blur is a real focus loss on a connected element', () => {
    const { result } = renderHook(() => useAuroraBannerFocusRefs());
    result.current.hold('toggle').onFocus();
    result.current.hold('toggle').onBlur({ currentTarget: { isConnected: true } });
    expect(result.current.heldFocusRef.current).toBeNull();
  });

  it('keeps the held button when blur is only the element leaving the DOM', () => {
    const { result } = renderHook(() => useAuroraBannerFocusRefs());
    result.current.hold('toggle').onFocus();
    result.current.hold('toggle').onBlur({ currentTarget: { isConnected: false } });
    expect(result.current.heldFocusRef.current).toBe('toggle');
  });

  it('hands back the same tracker on every render', () => {
    const { result, rerender } = renderHook(() => useAuroraBannerFocusRefs());
    const first = result.current.hold;
    rerender();
    expect(result.current.hold).toBe(first);
  });
});

function Harness({ refs, expanded, rendering }) {
  useAuroraBannerFocusRestore(refs, expanded, rendering);
  const { toggleRef, dismissRef } = refs;
  return (
    <div>
      <button type="button" ref={toggleRef} data-testid="t">toggle</button>
      <button type="button" ref={dismissRef} data-testid="d">dismiss</button>
    </div>
  );
}

function makeRefs(overrides = {}) {
  return {
    focusPendingRef: { current: false },
    toggleRef: { current: null },
    dismissRef: { current: null },
    heldFocusRef: { current: null },
    ...overrides,
  };
}

describe('useAuroraBannerFocusRestore', () => {
  it('moves focus to the toggle after a reader\'s press and clears the pending flag', () => {
    const refs = makeRefs({ focusPendingRef: { current: true } });
    render(<Harness refs={refs} expanded rendering />);
    expect(document.activeElement).toBe(screen.getByTestId('t'));
    expect(refs.focusPendingRef.current).toBe(false);
  });

  it('restores focus to the dismiss button when it held focus and focus was lost', () => {
    const refs = makeRefs({ heldFocusRef: { current: 'dismiss' } });
    render(<Harness refs={refs} expanded rendering />);
    expect(document.activeElement).toBe(screen.getByTestId('d'));
  });

  it('restores focus to the toggle when it held focus and focus was lost', () => {
    const refs = makeRefs({ heldFocusRef: { current: 'toggle' } });
    render(<Harness refs={refs} expanded rendering />);
    expect(document.activeElement).toBe(screen.getByTestId('t'));
  });

  it('leaves focus alone when something else already holds it', () => {
    const refs = makeRefs({ heldFocusRef: { current: 'dismiss' } });
    const other = document.createElement('input');
    document.body.appendChild(other);
    try {
      other.focus();
      render(<Harness refs={refs} expanded rendering />);
      expect(document.activeElement).toBe(other);
    } finally {
      other.remove();
    }
  });

  it('does not move focus when nothing held it', () => {
    const refs = makeRefs();
    render(<Harness refs={refs} expanded rendering />);
    expect(document.activeElement).toBe(document.body);
  });

  it('forgets the held button while the banner is not rendering and moves no focus', () => {
    const refs = makeRefs({ heldFocusRef: { current: 'toggle' } });
    render(<Harness refs={refs} expanded={false} rendering={false} />);
    expect(refs.heldFocusRef.current).toBeNull();
    expect(document.activeElement).toBe(document.body);
  });

  it('re-runs when the card expands: restores the held button after the swap', () => {
    const refs = makeRefs();
    const { rerender } = render(<Harness refs={refs} expanded={false} rendering />);
    expect(document.activeElement).toBe(document.body);
    refs.heldFocusRef.current = 'dismiss';
    rerender(<Harness refs={refs} expanded rendering />);
    expect(document.activeElement).toBe(screen.getByTestId('d'));
  });

  it('re-runs when rendering flips off: forgets the held button', () => {
    const refs = makeRefs();
    const { rerender } = render(<Harness refs={refs} expanded rendering />);
    refs.heldFocusRef.current = 'toggle';
    rerender(<Harness refs={refs} expanded rendering={false} />);
    expect(refs.heldFocusRef.current).toBeNull();
    expect(document.activeElement).toBe(document.body);
  });

  it('re-runs when rendering flips on: restores the held button', () => {
    const refs = makeRefs();
    const { rerender } = render(<Harness refs={refs} expanded rendering={false} />);
    refs.heldFocusRef.current = 'toggle';
    rerender(<Harness refs={refs} expanded rendering />);
    expect(refs.heldFocusRef.current).toBe('toggle');
    expect(document.activeElement).toBe(screen.getByTestId('t'));
  });

  it('a reader\'s press lands on the toggle even when another element already has focus', () => {
    const refs = makeRefs({ focusPendingRef: { current: true } });
    const other = document.createElement('input');
    document.body.appendChild(other);
    try {
      other.focus();
      render(<Harness refs={refs} expanded rendering />);
      expect(document.activeElement).toBe(screen.getByTestId('t'));
      expect(refs.focusPendingRef.current).toBe(false);
    } finally {
      other.remove();
    }
  });

  it('a reader\'s press beats a held dismiss: focus goes to the toggle', () => {
    const refs = makeRefs({ focusPendingRef: { current: true }, heldFocusRef: { current: 'dismiss' } });
    render(<Harness refs={refs} expanded rendering />);
    expect(document.activeElement).toBe(screen.getByTestId('t'));
    expect(refs.focusPendingRef.current).toBe(false);
    expect(refs.heldFocusRef.current).toBe('dismiss');
  });
});
