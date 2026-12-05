import React from 'react';
import { describe, it, expect, afterEach, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import HeatStripBeyond from '../components/heatstrip/HeatStripBeyond.jsx';
import { GLANCE_MINUTES } from '../utils/planningArea.js';

afterEach(cleanup);

describe('HeatStripBeyond', () => {
  it('draws nothing when there is no region beyond the area', () => {
    const { container } = render(<HeatStripBeyond beyond={[]} onSearchRegion={() => {}} />);
    expect(container.firstChild).toBeNull();
  });

  it('names the regions, nearest first, joined by the middle dot, after the planning-area hours', () => {
    render(<HeatStripBeyond beyond={['The Highlands', 'Snowdonia']} />);
    const line = screen.getByTestId('wf-heat-beyond');
    expect(line).toHaveClass('wf-hstrip-beyond');
    expect(line.textContent).toBe(`Beyond ${GLANCE_MINUTES / 60}h from home: The Highlands · Snowdonia`);
  });

  it('names a single region with no separator', () => {
    render(<HeatStripBeyond beyond={['Snowdonia']} />);
    expect(screen.getByTestId('wf-heat-beyond').textContent).toBe(`Beyond ${GLANCE_MINUTES / 60}h from home: Snowdonia`);
  });

  it('offers no link without a search handler', () => {
    render(<HeatStripBeyond beyond={['Snowdonia']} />);
    expect(screen.queryByTestId('wf-heat-beyond-search')).toBeNull();
  });

  it('offers a link naming the first region, and hands that name to the handler', () => {
    const onSearchRegion = vi.fn();
    render(<HeatStripBeyond beyond={['The Highlands', 'Snowdonia']} onSearchRegion={onSearchRegion} />);
    const link = screen.getByTestId('wf-heat-beyond-search');
    expect(link.tagName).toBe('BUTTON');
    expect(link).toHaveAttribute('type', 'button');
    expect(link).toHaveClass('wf-hstrip-beyond-act');
    expect(link.textContent).toBe('Plan from The Highlands ›');
    fireEvent.click(link);
    expect(onSearchRegion.mock.calls).toEqual([['The Highlands']]);
  });

  it('hides the link\'s arrow from the tree', () => {
    render(<HeatStripBeyond beyond={['Snowdonia']} onSearchRegion={() => {}} />);
    const arrow = screen.getByTestId('wf-heat-beyond-search').querySelector('span');
    expect(arrow).toHaveAttribute('aria-hidden', 'true');
    expect(arrow.textContent).toBe(' ›');
  });
});
