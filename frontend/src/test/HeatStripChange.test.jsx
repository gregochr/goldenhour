import React from 'react';
import { describe, it, expect, afterEach } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import HeatStripChange from '../components/heatstrip/HeatStripChange.jsx';

afterEach(cleanup);

const mover = (key, label, regionName, chip) => ({
  key, label, regionName, chip,
});
const UP = { tone: 'up', mark: '▲0.6', shortSpoken: 'up 0.6 stars' };
const DOWN = { tone: 'down', mark: '▼0.9', shortSpoken: 'down 0.9 stars' };

describe('HeatStripChange', () => {
  it('draws nothing when nothing moved', () => {
    const { container } = render(<HeatStripChange movers={[]} runAge="6h ago" />);
    expect(container.firstChild).toBeNull();
  });

  it('opens with the run age when it is known', () => {
    render(<HeatStripChange movers={[mover('a', 'Today Sunrise', 'Cumbria', DOWN)]} runAge="6h ago" />);
    const line = screen.getByTestId('wf-heat-change');
    expect(line).toHaveClass('wf-hstrip-change');
    expect(line.firstChild.textContent).toBe('Changed at the last forecast run, 6h ago');
  });

  it('opens without it when the age is unknown', () => {
    render(<HeatStripChange movers={[mover('a', 'Today Sunrise', 'Cumbria', DOWN)]} />);
    expect(screen.getByTestId('wf-heat-change').firstChild.textContent).toBe('Changed at the last forecast run');
    render(<HeatStripChange movers={[mover('a', 'Today Sunrise', 'Cumbria', DOWN)]} runAge="" />);
    expect(screen.getAllByTestId('wf-heat-change')[1].firstChild.textContent).toBe('Changed at the last forecast run');
  });

  it('names each mover with its label, its mark, its spoken change and its region', () => {
    render(
      <HeatStripChange
        movers={[mover('a', 'Today Sunrise', 'Cumbria', DOWN), mover('b', 'Tomorrow Sunset', 'Yorkshire', UP)]}
        runAge="6h ago"
      />,
    );
    const items = screen.getAllByTestId('wf-heat-change-item');
    expect(items.map((item) => item.textContent)).toEqual([
      ', Today Sunrise ▼0.9 down 0.9 stars in Cumbria',
      ', Tomorrow Sunset ▲0.6 up 0.6 stars in Yorkshire',
    ]);
  });

  it('puts a real space between clauses so the paragraph can wrap', () => {
    render(
      <HeatStripChange
        movers={[mover('a', 'Today Sunrise', 'Cumbria', DOWN), mover('b', 'Tomorrow Sunset', 'Yorkshire', UP)]}
        runAge="6h ago"
      />,
    );
    const text = screen.getByTestId('wf-heat-change').textContent;
    expect(text).toContain('6h ago, Today Sunrise');
    expect(text).toContain('in Cumbria, Tomorrow Sunset');
  });

  it('colours the mark by its tone and hides it from the tree', () => {
    render(<HeatStripChange movers={[mover('a', 'Today Sunrise', 'Cumbria', DOWN)]} />);
    const mark = screen.getByTestId('wf-heat-change-mark');
    expect(mark.tagName).toBe('B');
    expect(mark).toHaveAttribute('data-tone', 'down');
    expect(mark).toHaveAttribute('aria-hidden', 'true');
    expect(mark.textContent).toBe('▼0.9');
  });

  it('draws no dot and speaks a comma and the change instead', () => {
    render(<HeatStripChange movers={[mover('a', 'Today Sunrise', 'Cumbria', UP)]} />);
    const spans = [...screen.getByTestId('wf-heat-change-item').children];
    expect(spans[0]).toHaveClass('sr-only');
    expect(spans[0].textContent).toBe(',');
    expect(spans[1]).toHaveClass('wf-hstrip-chg');
    expect(spans[2]).toHaveClass('sr-only');
    expect(spans[2].textContent).toBe(' up 0.6 stars');
    expect(screen.getByTestId('wf-heat-change-item').textContent).not.toContain('·');
  });
});
