import React, { useRef } from 'react';
import {
  afterEach, beforeEach, describe, expect, it, vi,
} from 'vitest';
import { act, cleanup, render } from '@testing-library/react';
import useLensReserve from '../hooks/useLensReserve.js';

/**
 * Fell F5h: the month bar pins under Further ahead's own bar, so the hook publishes that bar's height
 * (`--wf-ahead-bar-h`, where the month bar sticks) and counts the pinned month bar into `--wf-ahead-reserve`. This
 * week's variables are untouched by either.
 */
const HEIGHTS = { 'wf-lens': 41, 'wf-sec-bar-ahead': 42, 'wf-cu-mbar-pin': 52 };
let observers;

function Host({ withMonthBar = true, withAhead = true }) {
  const ref = useRef(null);
  useLensReserve(ref, { hidden: true });
  return (
    <div ref={ref} data-testid="root">
      <div className="wf-lens" />
      {withAhead && <div className="wf-sec-bar-ahead" />}
      <div className="wf-cu">{withMonthBar && <div className="wf-cu-mbar-pin" />}</div>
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

describe('useLensReserve and the month bar', () => {
  it('writes the Further ahead bar height and counts the pinned month bar into the reserve', () => {
    render(<Host />);
    expect(prop('--wf-ahead-bar-h')).toBe('42px');
    // lens term dropped (hidden) + bar 42 + month bar pin 52 + 6px ring allowance.
    expect(prop('--wf-ahead-reserve')).toBe('100px');
  });

  it('leaves This week\'s variables exactly as they were without the month bar', () => {
    render(<Host />);
    expect(prop('--wf-bar-h')).toBe('41px');
    expect(prop('--wf-lens-h')).toBe('41px');
    expect(prop('--wf-lens-reserve')).toBe('47px');
    expect(prop('--wf-ahead-top')).toBe('0px');
  });

  it('reserves only the bar while the month bar is not drawn, and observes the list so its arrival is measured', () => {
    render(<Host withMonthBar={false} />);
    expect(prop('--wf-ahead-reserve')).toBe('48px');
    const watched = observers.flatMap((o) => o.targets);
    expect(watched.some((el) => el.classList.contains('wf-cu'))).toBe(true);
  });

  it('clears the Further ahead bar height when that bar is gone, and everything on unmount', () => {
    const { rerender, unmount } = render(<Host />);
    rerender(<Host withAhead={false} />);
    act(() => observers.forEach((o) => o.callback()));
    expect(prop('--wf-ahead-bar-h')).toBe('');
    unmount();
    expect(document.querySelector('[data-testid="root"]')).toBeNull();
  });
});
