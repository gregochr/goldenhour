import React from 'react';
import { describe, it, expect, afterEach } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import HeatCardTop from '../components/heatstrip/HeatCardTop.jsx';

afterEach(cleanup);

describe('HeatCardTop', () => {
  it('prints SUNRISE with the am class for a sunrise and hides the row from the tree', () => {
    const { container } = render(<HeatCardTop sunrise warnings={[]} askRank={null} />);
    expect(container.firstChild).toHaveClass('wf-hc-top');
    expect(container.firstChild).toHaveAttribute('aria-hidden', 'true');
    const sun = screen.getByTestId('wf-heat-sun');
    expect(sun).toHaveTextContent('Sunrise');
    expect(sun).toHaveClass('wf-hc-sun', 'am');
  });

  it('prints SUNSET with the pm class for a sunset', () => {
    render(<HeatCardTop sunrise={false} warnings={[]} askRank={null} />);
    const sun = screen.getByTestId('wf-heat-sun');
    expect(sun).toHaveTextContent('Sunset');
    expect(sun).toHaveClass('pm');
    expect(sun).not.toHaveClass('am');
  });

  it('reads as a sunset when no sunrise flag is given', () => {
    render(<HeatCardTop warnings={[]} />);
    expect(screen.getByTestId('wf-heat-sun')).toHaveTextContent('Sunset');
  });

  it('draws no rank circle without an Ask rank, and one with it (rank zero included)', () => {
    const { rerender } = render(<HeatCardTop sunrise warnings={[]} askRank={null} />);
    expect(screen.queryByTestId('wf-heat-ask-rank')).toBeNull();
    rerender(<HeatCardTop sunrise warnings={[]} askRank={2} />);
    expect(screen.getByTestId('wf-heat-ask-rank')).toHaveTextContent('2');
    rerender(<HeatCardTop sunrise warnings={[]} askRank={0} />);
    expect(screen.getByTestId('wf-heat-ask-rank')).toHaveTextContent('0');
  });

  it('draws the top warning marker when the card has a warning, and none without', () => {
    const { rerender } = render(<HeatCardTop sunrise warnings={[]} />);
    expect(screen.queryByTestId('wf-heat-warning')).toBeNull();
    rerender(<HeatCardTop sunrise warnings={[{ level: 'YELLOW', weatherTypes: ['RAIN'] }]} />);
    expect(screen.getByTestId('wf-heat-warning')).toHaveAttribute('data-level', 'YELLOW');
  });

  it('draws the accent "Best this week" line only on the best window', () => {
    const { rerender } = render(<HeatCardTop sunrise warnings={[]} />);
    expect(screen.queryByTestId('wf-heat-best-week')).toBeNull();
    rerender(<HeatCardTop sunrise warnings={[]} bestWeek />);
    expect(screen.getByTestId('wf-heat-best-week')).toHaveTextContent('Best this week');
  });
});
