import React from 'react';
import { describe, it, expect, afterEach, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';

vi.mock('../components/subregions/SubRegionActions.jsx', () => ({
  SubRegionActionButton: ({ testId }) => <button type="button" data-testid={testId}>Choose</button>,
}));

import HeatStripFoot from '../components/heatstrip/HeatStripFoot.jsx';

afterEach(cleanup);

describe('HeatStripFoot', () => {
  it('is an empty footer for an unshaped body that is not locked', () => {
    render(<HeatStripFoot picksLocked={false} picks={null} />);
    const foot = screen.getByTestId('wf-heat-foot');
    expect(foot).toHaveClass('wf-hstrip-foot');
    expect(foot.children).toHaveLength(0);
  });

  it('carries the one best-bets door for a reader without best bets', () => {
    render(<HeatStripFoot picksLocked picks={null} />);
    const foot = screen.getByTestId('wf-heat-foot');
    expect(foot.children).toHaveLength(1);
    expect(screen.getByTestId('wf-heat-bestbets-upsell-door')).toBeInTheDocument();
    expect(screen.queryByTestId('wf-heat-picks')).toBeNull();
  });

  it('draws no door when the reader is not locked', () => {
    render(<HeatStripFoot picks={{ allowed: 1, total: 3 }} />);
    expect(screen.queryByTestId('wf-heat-bestbets-upsell-door')).toBeNull();
  });

  it('names both grounds and the note for a body shaped by the reader\'s picks', () => {
    const picks = { allowed: 2, total: 5 };
    render(<HeatStripFoot picks={picks} />);
    expect(screen.getByTestId('wf-heat-key-outside').textContent).toBe('outside your sub-regionsProWhat does this do?');
    expect(screen.getByTestId('wf-heat-key-outside').querySelector('.wf-lens-pro').textContent).toBe('Pro');
    expect(screen.getByTestId('wf-heat-key-picks').textContent).toBe('your sub-regions');
    expect(screen.getByTestId('wf-heat-picks-note').textContent)
      .toBe('Colour shows the 2 places in your sub-regions. Pro rates all 5.');
    expect(screen.queryByTestId('wf-heat-picks-action')).toBeNull();
  });

  it('offers the way in as a button, and no picks swatch, to a shaped reader who holds no pick yet', () => {
    const picks = { allowed: 0, total: 5 };
    render(<HeatStripFoot picks={picks} />);
    expect(screen.queryByTestId('wf-heat-key-picks')).toBeNull();
    expect(screen.getByTestId('wf-heat-key-outside')).toBeInTheDocument();
    expect(screen.getByTestId('wf-heat-picks-action')).toBeInTheDocument();
    expect(screen.getByTestId('wf-heat-picks-note').textContent).toBe('Choose your sub-regions in Settings to see ratings.');
  });

  it('draws the door above the picks group when a reader is both locked and shaped', () => {
    render(<HeatStripFoot picksLocked picks={{ allowed: 1, total: 3 }} />);
    const foot = screen.getByTestId('wf-heat-foot');
    expect([...foot.children].map((el) => el.getAttribute('data-testid'))).toEqual([
      'wf-heat-bestbets-upsell-door', 'wf-heat-picks',
    ]);
  });
});
