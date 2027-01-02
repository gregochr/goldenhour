import React from 'react';
import { describe, it, expect, afterEach } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import HeatPickLegend from '../components/heatstrip/HeatPickLegend.jsx';

afterEach(cleanup);

describe('HeatPickLegend', () => {
  it('reads "Best bet" for a best pick and carries the kind', () => {
    render(<HeatPickLegend pickKind="best" />);
    const legend = screen.getByTestId('wf-heat-legend');
    expect(legend).toHaveTextContent('Best bet');
    expect(legend).toHaveAttribute('data-pick', 'best');
    expect(legend).toHaveAttribute('aria-hidden', 'true');
    expect(legend).toHaveClass('wf-hc-lg');
  });

  it('reads "Also good" for any other pick kind', () => {
    render(<HeatPickLegend pickKind="also" />);
    const legend = screen.getByTestId('wf-heat-legend');
    expect(legend).toHaveTextContent('Also good');
    expect(legend).toHaveAttribute('data-pick', 'also');
  });

  it('reads "Best this week" on the week-best card, and marks it for the accent', () => {
    const { rerender } = render(<HeatPickLegend pickKind="best" />);
    expect(screen.getByTestId('wf-heat-legend')).not.toHaveAttribute('data-best-week');
    rerender(<HeatPickLegend pickKind="best" bestWeek ringed />);
    const legend = screen.getByTestId('wf-heat-legend');
    expect(legend).toHaveTextContent('Best this week');
    expect(legend).not.toHaveTextContent('Best bet');
    expect(legend).toHaveAttribute('data-best-week', 'true');
  });

  it('keeps the words quiet on a week-best card with no ring', () => {
    render(<HeatPickLegend pickKind="best" bestWeek />);
    const legend = screen.getByTestId('wf-heat-legend');
    expect(legend).toHaveTextContent('Best this week');
    expect(legend).toHaveAttribute('data-best-week', 'quiet');
  });
});
