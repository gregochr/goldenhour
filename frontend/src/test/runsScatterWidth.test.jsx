import { render, screen, fireEvent, act } from '@testing-library/react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import SlowerScatter from '../components/runs/timing/SlowerScatter.jsx';
import { timingResponse } from './runsCostTimingFixtures.js';

// A mounted "is it getting slower?" chart crossing the phone width, with the real useIsMobile: the dots change to
// their phone form and back, and the chart itself stays where it is.

/** A matchMedia whose phone query can be flipped, telling its listeners as a browser does. */
function stubWidth() {
  const listeners = new Set();
  let narrow = false;
  vi.stubGlobal('matchMedia', (query) => ({
    media: query,
    get matches() { return narrow; },
    addEventListener: (type, listener) => listeners.add(listener),
    removeEventListener: (type, listener) => listeners.delete(listener),
  }));
  return (next) => act(() => {
    narrow = next;
    listeners.forEach((listener) => listener({ matches: next }));
  });
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('SlowerScatter across the phone width', () => {
  it('gives each dot its press circle and takes it away again, on the same chart', () => {
    const setNarrow = stubWidth();
    render(<SlowerScatter timing={timingResponse()} onOpenDay={vi.fn()} now={new Date('2026-11-02T09:26:00Z')} />);
    const chart = screen.getByTestId('runs-scatter-svg');
    const dot = () => screen.getByTestId('runs-scatter-dot-cycle-100');
    fireEvent.mouseEnter(dot());
    expect(dot()).toHaveAttribute('r', '3');

    setNarrow(true);
    expect(dot()).toHaveAttribute('r', '10');
    expect(screen.getByTestId('runs-scatter-svg')).toBe(chart);
    expect(screen.getByTestId('runs-scatter-tooltip')).toBeInTheDocument();

    setNarrow(false);
    expect(dot()).toHaveAttribute('r', '3');
    expect(screen.getByTestId('runs-scatter-svg')).toBe(chart);
  });
});
