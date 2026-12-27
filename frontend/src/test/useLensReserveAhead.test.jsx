import React, { useRef } from 'react';
import {
  afterEach, beforeEach, describe, expect, it, vi,
} from 'vitest';
import { act, cleanup, render } from '@testing-library/react';
import useLensReserve from '../hooks/useLensReserve.js';

/**
 * Further ahead's own pair: `--wf-ahead-reserve` is the lens term (dropped while hidden) plus Further ahead's own bar
 * plus the ring, and nothing else (it once also counted a month bar, since deleted). This week's variables are
 * untouched by it.
 */
const HEIGHTS = { 'wf-lens': 41, 'wf-sec-bar-ahead': 42 };
let observers;

function Host({ withAhead = true }) {
  const ref = useRef(null);
  useLensReserve(ref, { hidden: true });
  return (
    <div ref={ref} data-testid="root">
      <div className="wf-lens" />
      {withAhead && <div className="wf-sec-bar-ahead" />}
      <div className="wf-cu" />
    </div>
  );
}

beforeEach(() => {
  observers = [];
  vi.stubGlobal('ResizeObserver', class {
    constructor(callback) { this.callback = callback; this.targets = []; observers.push(this); }

    observe(el) { this.targets.push(el); }

    disconnect() {}
  });
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function rect() {
    const key = Object.keys(HEIGHTS).find((name) => this.classList?.contains(name));
    const h = key ? HEIGHTS[key] : 0;
    return { width: 390, height: h, top: 0, left: 0, right: 390, bottom: h, x: 0, y: 0, toJSON() {} };
  });
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const prop = (name) => document.querySelector('[data-testid="root"]').style.getPropertyValue(name);

describe('useLensReserve and Further ahead', () => {
  it('reserves Further ahead\'s own bar and the ring, and publishes no bar-height variable', () => {
    render(<Host />);
    // lens term dropped (hidden) + bar 42 + 6px ring allowance.
    expect(prop('--wf-ahead-reserve')).toBe('48px');
    expect(prop('--wf-ahead-bar-h')).toBe('');
  });

  it('leaves This week\'s variables exactly as they were', () => {
    render(<Host />);
    expect(prop('--wf-bar-h')).toBe('41px');
    expect(prop('--wf-lens-h')).toBe('41px');
    expect(prop('--wf-lens-reserve')).toBe('47px');
    expect(prop('--wf-ahead-top')).toBe('0px');
  });

  it('observes the list so the bar is measured when the feed lands', () => {
    render(<Host />);
    expect(observers.flatMap((o) => o.targets).some((el) => el.classList.contains('wf-cu'))).toBe(true);
  });

  it('clears the reserve when Further ahead\'s bar is gone, and everything on unmount', () => {
    const { rerender, unmount } = render(<Host />);
    rerender(<Host withAhead={false} />);
    act(() => observers.forEach((o) => o.callback()));
    expect(prop('--wf-ahead-reserve')).toBe('');
    unmount();
    expect(document.querySelector('[data-testid="root"]')).toBeNull();
  });
});
