import React from 'react';
import { describe, it, expect, afterEach } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import HeatRail from '../components/heatstrip/HeatRail.jsx';

afterEach(cleanup);

describe('HeatRail', () => {
  it('is the sunrise band for the sunrise row', () => {
    render(<HeatRail am />);
    const rail = screen.getByTestId('wf-heat-rail');
    expect(rail.className).toBe('wf-rail am');
    expect(rail.querySelector('span').textContent).toBe('Sunrise');
  });

  it('is the sunset band for the sunset row', () => {
    render(<HeatRail am={false} />);
    const rail = screen.getByTestId('wf-heat-rail');
    expect(rail.className).toBe('wf-rail pm');
    expect(rail.querySelector('span').textContent).toBe('Sunset');
  });

  it('is hidden from the tree and ends in its rule', () => {
    render(<HeatRail am />);
    const rail = screen.getByTestId('wf-heat-rail');
    expect(rail).toHaveAttribute('aria-hidden', 'true');
    expect(rail.tagName).toBe('DIV');
    expect(rail.lastChild).toHaveClass('wf-rail-rule');
  });
});
