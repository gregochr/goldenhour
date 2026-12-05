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
});
