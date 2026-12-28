/**
 * `MapScoredToast` in isolation (code-quality-plan.md §4.1, Phase 2f-1): the gate, and the
 * phone-only 3 s fade. The MapView-integration suites already pin the toast through a real map.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, act } from '@testing-library/react';
import MapScoredToast from '../components/map/MapScoredToast.jsx';

const SCORES = new Map([['loc-1|2026-12-05|SUNRISE|x', { score: 4 }]]);

function props(overrides = {}) {
  return {
    isMobile: false,
    briefingScores: SCORES,
    date: '2026-12-05',
    eventType: 'SUNRISE',
    isAuroraMode: false,
    isAstroMode: false,
    solarWindowOnScreen: () => true,
    ...overrides,
  };
}

afterEach(() => {
  vi.useRealTimers();
});

describe('MapScoredToast gate', () => {
  it('shows when a score key carries this window', () => {
    render(<MapScoredToast {...props()} />);
    expect(screen.getByTestId('photocast-scored-legend')).toHaveTextContent('PhotoCast-scored locations shown');
  });

  it('carries no star on a window that speaks words', () => {
    render(<MapScoredToast {...props({ words: true })} />);
    expect(screen.getByTestId('photocast-scored-legend').textContent).toBe('PhotoCast-scored locations shown');
  });

  it('is absent for a window no key carries', () => {
    render(<MapScoredToast {...props({ eventType: 'SUNSET' })} />);
    expect(screen.queryByTestId('photocast-scored-legend')).toBeNull();
  });

  it('is absent with no scores at all', () => {
    render(<MapScoredToast {...props({ briefingScores: new Map() })} />);
    expect(screen.queryByTestId('photocast-scored-legend')).toBeNull();
  });

  it('is absent in aurora and astro mode', () => {
    const { rerender } = render(<MapScoredToast {...props({ isAuroraMode: true })} />);
    expect(screen.queryByTestId('photocast-scored-legend')).toBeNull();
    rerender(<MapScoredToast {...props({ isAstroMode: true })} />);
    expect(screen.queryByTestId('photocast-scored-legend')).toBeNull();
  });

  it('is absent when the solar window is not on screen', () => {
    render(<MapScoredToast {...props({ solarWindowOnScreen: () => false })} />);
    expect(screen.queryByTestId('photocast-scored-legend')).toBeNull();
  });
});

describe('MapScoredToast phone fade', () => {
  it('fades after 3 s on a phone and resets when the date changes', () => {
    vi.useFakeTimers();
    const { rerender } = render(<MapScoredToast {...props({ isMobile: true })} />);
    const toast = () => screen.getByTestId('photocast-scored-legend');
    expect(toast().className).not.toContain('wf-map-scored-legend-gone');
    expect(toast().getAttribute('aria-hidden')).toBeNull();
    act(() => { vi.advanceTimersByTime(3000); });
    expect(toast().className).toContain('wf-map-scored-legend-gone');
    expect(toast().getAttribute('aria-hidden')).toBe('true');
    const next = new Map([['loc-1|2026-12-06|SUNRISE|x', { score: 3 }]]);
    rerender(<MapScoredToast {...props({ isMobile: true, date: '2026-12-06', briefingScores: next })} />);
    expect(toast().className).not.toContain('wf-map-scored-legend-gone');
    expect(toast().getAttribute('aria-hidden')).toBeNull();
  });

  it('never fades on desktop (the phone-only rule)', () => {
    vi.useFakeTimers();
    render(<MapScoredToast {...props({ isMobile: false })} />);
    act(() => { vi.advanceTimersByTime(10000); });
    const toast = screen.getByTestId('photocast-scored-legend');
    expect(toast.className).not.toContain('wf-map-scored-legend-gone');
    expect(toast.getAttribute('aria-hidden')).toBeNull();
  });

  it('starts no clock without a toast, and unmount clears a pending one', () => {
    vi.useFakeTimers();
    const hidden = render(<MapScoredToast {...props({ isMobile: true, solarWindowOnScreen: () => false })} />);
    expect(vi.getTimerCount()).toBe(0);
    hidden.unmount();
    const shown = render(<MapScoredToast {...props({ isMobile: true })} />);
    expect(vi.getTimerCount()).toBe(1);
    shown.unmount();
    expect(vi.getTimerCount()).toBe(0);
  });
});
