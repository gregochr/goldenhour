import React from 'react';
import { describe, it, expect, afterEach } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import HeatStripChange from '../components/heatstrip/HeatStripChange.jsx';

afterEach(cleanup);

const mover = (key, label, regionName, chip) => ({
  key, label, regionName, chip,
});
const UP = { tone: 'up', word: 'improving' };
const DOWN = { tone: 'down', word: 'slipping' };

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

  it('names each mover with its label, its direction word and its region', () => {
    render(
      <HeatStripChange
        movers={[mover('a', 'Today Sunrise', 'Cumbria', DOWN), mover('b', 'Tomorrow Sunset', 'Yorkshire', UP)]}
        runAge="6h ago"
      />,
    );
    const items = screen.getAllByTestId('wf-heat-change-item');
    expect(items.map((item) => item.textContent)).toEqual([
      ', Today Sunrise slipping in Cumbria',
      ', Tomorrow Sunset improving in Yorkshire',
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

  it('colours the word by its tone and leaves it readable', () => {
    render(<HeatStripChange movers={[mover('a', 'Today Sunrise', 'Cumbria', DOWN)]} />);
    const word = screen.getByTestId('wf-heat-change-mark');
    expect(word.tagName).toBe('B');
    expect(word).toHaveAttribute('data-tone', 'down');
    expect(word).not.toHaveAttribute('aria-hidden');
    expect(word.textContent).toBe('slipping');
  });

  it('draws no dot and speaks a comma instead', () => {
    render(<HeatStripChange movers={[mover('a', 'Today Sunrise', 'Cumbria', UP)]} />);
    const spans = [...screen.getByTestId('wf-heat-change-item').children];
    expect(spans).toHaveLength(2);
    expect(spans[0]).toHaveClass('sr-only');
    expect(spans[0].textContent).toBe(',');
    expect(spans[1]).toHaveClass('wf-hstrip-chg');
    expect(screen.getByTestId('wf-heat-change-item').textContent).not.toContain('·');
  });
});
