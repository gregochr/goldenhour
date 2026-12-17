import React, { useRef } from 'react';
import { describe, it, expect, afterEach, vi } from 'vitest';
import { render, screen, fireEvent, act, cleanup } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import useScrollEndFade from '../hooks/useScrollEndFade.js';

/**
 * Your places' right-edge fade (Fell F5d): shown only while the row overflows AND is not scrolled to its end, and only
 * when the caller enables it (a phone). jsdom has no layout, so the scroller's metrics are stubbed per test.
 */
function Scroller({ enabled = true, contentKey = 'a', attached = true }) {
  const ref = useRef(null);
  const fade = useScrollEndFade(ref, enabled, contentKey);
  return <ul ref={attached ? ref : undefined} data-testid="row" data-fade={fade ? 'end' : undefined} />;
}

const metrics = (el, { scrollWidth, clientWidth, scrollLeft = 0 }) => {
  Object.defineProperty(el, 'scrollWidth', { configurable: true, value: scrollWidth });
  Object.defineProperty(el, 'clientWidth', { configurable: true, value: clientWidth });
  Object.defineProperty(el, 'scrollLeft', { configurable: true, writable: true, value: scrollLeft });
};

/** Renders, stubs the metrics, then changes the content key so the hook measures them. */
function mount(sizes, enabled = true) {
  const view = render(<Scroller enabled={enabled} contentKey="a" />);
  metrics(screen.getByTestId('row'), sizes);
  view.rerender(<Scroller enabled={enabled} contentKey="b" />);
  return view;
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('useScrollEndFade', () => {
  it('fades while the row overflows and is at its start', () => {
    mount({ scrollWidth: 800, clientWidth: 360 });
    expect(screen.getByTestId('row')).toHaveAttribute('data-fade', 'end');
  });

  it('does not fade a row that fits', () => {
    mount({ scrollWidth: 360, clientWidth: 360 });
    expect(screen.getByTestId('row')).not.toHaveAttribute('data-fade');
  });

  it('lets the fade go once scrolled to the end, and brings it back when scrolled away from it', () => {
    mount({ scrollWidth: 800, clientWidth: 360 });
    const row = screen.getByTestId('row');
    act(() => { row.scrollLeft = 440; fireEvent.scroll(row); });
    expect(row).not.toHaveAttribute('data-fade');
    act(() => { row.scrollLeft = 100; fireEvent.scroll(row); });
    expect(row).toHaveAttribute('data-fade', 'end');
  });

  it('treats a fraction of a pixel short of the end as the end', () => {
    mount({ scrollWidth: 800, clientWidth: 360 });
    const row = screen.getByTestId('row');
    act(() => { row.scrollLeft = 439.4; fireEvent.scroll(row); });
    expect(row).not.toHaveAttribute('data-fade');
  });

  it('still measures on mount and on scroll in an environment with no ResizeObserver', () => {
    vi.stubGlobal('ResizeObserver', undefined);
    mount({ scrollWidth: 800, clientWidth: 360 });
    expect(screen.getByTestId('row')).toHaveAttribute('data-fade', 'end');
  });

  it('does nothing while its scroller is not mounted', () => {
    render(<Scroller attached={false} />);
    expect(screen.getByTestId('row')).not.toHaveAttribute('data-fade');
  });

  it('never fades when not enabled (a desktop)', () => {
    mount({ scrollWidth: 800, clientWidth: 360 }, false);
    expect(screen.getByTestId('row')).not.toHaveAttribute('data-fade');
  });
});

describe('useScrollEndFade, with a ResizeObserver', () => {
  it('measures again when the scroller resizes, and lets the observer go on unmount', () => {
    const observers = [];
    vi.stubGlobal('ResizeObserver', class {
      constructor(callback) { this.callback = callback; this.disconnected = false; observers.push(this); }

      observe() {}

      disconnect() { this.disconnected = true; }
    });
    const view = mount({ scrollWidth: 360, clientWidth: 360 });
    const row = screen.getByTestId('row');
    expect(row).not.toHaveAttribute('data-fade');
    metrics(row, { scrollWidth: 800, clientWidth: 360 });
    act(() => observers.at(-1).callback());
    expect(row).toHaveAttribute('data-fade', 'end');
    view.unmount();
    expect(observers.every((o) => o.disconnected)).toBe(true);
  });
});

describe('the fade rule in the stylesheet', () => {
  const css = readFileSync(resolve(process.cwd(), 'src/index.css'), 'utf8');

  it('exists once, inside the phone query only, as a mask on the scroller', () => {
    const at = css.indexOf(".wf-yp-row[data-fade='end'] {");
    expect(at).toBeGreaterThan(-1);
    expect(css.indexOf(".wf-yp-row[data-fade='end'] {", at + 1)).toBe(-1);
    expect(css.slice(css.lastIndexOf('@media', at), at)).toContain('(max-width: 639px)');
    expect(css.slice(at, css.indexOf('}', at))).toContain('mask-image: linear-gradient(to right');
    // A keyboard-focused chip is never faded.
    const focus = css.indexOf(".wf-yp-row[data-fade='end']:focus-within {");
    expect(focus).toBeGreaterThan(at);
    expect(css.slice(focus, css.indexOf('}', focus))).toContain('mask-image: none');
  });
});
