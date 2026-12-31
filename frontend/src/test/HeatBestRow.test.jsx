import React from 'react';
import { describe, it, expect, afterEach } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import HeatBestRow from '../components/heatstrip/HeatBestRow.jsx';

afterEach(cleanup);

const best = (over = {}) => ({
  label: null, value: 'Place 1', muted: false, beyond: false, title: null, sky: null, tideGood: false, tideState: 'HIGH', ...over,
});

describe('HeatBestRow', () => {
  it('prints the place with no label, no glyph and no title for a plain pick', () => {
    const { container } = render(<HeatBestRow best={best()} bestStood={false} bestStarred={false} stoodUnrated={false} />);
    const row = screen.getByTestId('wf-heat-best');
    expect(row).toHaveTextContent('Place 1');
    expect(row).toHaveClass('wf-hc-best');
    expect(row).not.toHaveClass('none');
    expect(row).not.toHaveClass('beyond');
    expect(row).not.toHaveAttribute('title');
    expect(container.querySelector('.wf-hc-k')).toBeNull();
    expect(container.querySelector('svg')).toBeNull();
  });

  it('prints the label word in front of the place', () => {
    const { container } = render(<HeatBestRow best={best({ label: 'Nearest' })} />);
    expect(container.querySelector('.wf-hc-k')).toHaveTextContent('Nearest');
  });

  it('carries the muted and beyond classes and the title', () => {
    render(<HeatBestRow best={best({ muted: true, beyond: true, title: 'Lakes · 3 h' })} />);
    const row = screen.getByTestId('wf-heat-best');
    expect(row).toHaveClass('none', 'beyond');
    expect(row).toHaveAttribute('title', 'Lakes · 3 h');
  });

  it('draws the tide glyph only when the pick is tide-aligned', () => {
    const { rerender } = render(<HeatBestRow best={best({ tideGood: true, tideState: 'HIGH' })} />);
    expect(screen.getByTestId('wf-heat-best-tide')).toBeInTheDocument();
    rerender(<HeatBestRow best={best({ tideGood: false })} />);
    expect(screen.queryByTestId('wf-heat-best-tide')).toBeNull();
  });

  it('draws the pick\'s sky symbol only while it is shown as a place', () => {
    const { rerender } = render(<HeatBestRow best={best({ sky: 'CLEAR' })} />);
    expect(screen.getByTestId('wf-heat-best').querySelector('svg.wf-hc-best-sky')).toHaveAttribute('data-sky', 'CLEAR');
    rerender(<HeatBestRow best={best({ sky: 'CLEAR', muted: true })} />);
    expect(screen.getByTestId('wf-heat-best').querySelector('svg')).toBeNull();
    rerender(<HeatBestRow best={best({ sky: 'CLEAR', beyond: true })} />);
    expect(screen.getByTestId('wf-heat-best').querySelector('svg')).toBeNull();
    rerender(<HeatBestRow best={best({ sky: 'CLEAR' })} bestStood />);
    expect(screen.getByTestId('wf-heat-best').querySelector('svg')).toBeNull();
  });

  it('marks a bookmarked place, and not while the row says it was ruled out', () => {
    const { rerender } = render(<HeatBestRow best={best()} bestStarred />);
    expect(screen.getByTestId('wf-heat-best-fav')).toHaveAttribute('aria-hidden', 'true');
    rerender(<HeatBestRow best={best()} bestStarred bestStood />);
    expect(screen.queryByTestId('wf-heat-best-fav')).toBeNull();
    rerender(<HeatBestRow best={best()} />);
    expect(screen.queryByTestId('wf-heat-best-fav')).toBeNull();
  });

  it('says "ruled out by the weather" in place of the pick, or "some ruled out, none rated yet" with unrated ground', () => {
    const { rerender } = render(<HeatBestRow best={best()} bestStood stoodUnrated={false} />);
    expect(screen.getByTestId('wf-heat-best')).toHaveTextContent(/^ruled out by the weather$/);
    rerender(<HeatBestRow best={best()} bestStood stoodUnrated />);
    expect(screen.getByTestId('wf-heat-best')).toHaveTextContent(/^some ruled out, none rated yet$/);
  });
});

describe('HeatBestRow — a Standout pick', () => {
  it('names it ahead of the place, behind its mark', () => {
    const { container } = render(<HeatBestRow best={best({ standout: true, rating: 5 })} />);
    expect(screen.getByTestId('wf-heat-best').textContent.trim()).toBe('Standout: Place 1');
    expect(container.querySelector('.wf-rmark')).toHaveAttribute('data-mark', 'standout');
  });
});

describe('HeatBestRow — a place with its stars (This week)', () => {
  const text = () => screen.getByTestId('wf-heat-best').textContent.replace(/\s+/g, ' ').trim();

  it('leads with "Best:" and prints the stars, never a verdict word', () => {
    render(<HeatBestRow best={best({ value: 'Hasty Bank', stars: 4, rating: 4 })} />);
    expect(text()).toBe('Best: Hasty Bank 4★');
    expect(text()).not.toMatch(/Worth it|Maybe|Poor/);
  });

  it('keeps a Standout behind its mark, with its stars', () => {
    const { container } = render(<HeatBestRow best={best({ value: 'Bamburgh', standout: true, stars: 5, rating: 5 })} />);
    expect(text()).toBe('Standout: Bamburgh 5★');
    expect(container.querySelector('.wf-rmark')).toHaveAttribute('data-mark', 'standout');
  });

  it('never splits the stars from the name', () => {
    render(<HeatBestRow best={best({ value: 'Hasty Bank', stars: 4, rating: 4 })} />);
    expect(screen.getByTestId('wf-heat-best').textContent).toContain('Hasty Bank\u00a04★');
  });
});
