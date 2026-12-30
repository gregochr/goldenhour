/**
 * `components/map/TideWave.jsx` — the shared tide-alignment glyph.
 *
 * Pure-render coverage: the plain 14×8 wave when neither `shortfall` nor `state` is given, the
 * arrow variant (widened box, second path) for each shortfall direction, and the match-side letter
 * (tide-window-plan.md §4 #21) for each served state — including the rule that an arrow always
 * wins, so a caller that (incorrectly) hands both never draws two marks in one glyph.
 */
import React from 'react';
import { describe, it, expect } from 'vitest';
import { render } from '@testing-library/react';
import TideWave from '../components/map/TideWave.jsx';

describe('TideWave — the plain wave', () => {
  it('draws the 14×8 box with a single path and no data-wide when given neither shortfall nor state', () => {
    const { container } = render(<TideWave testId="tw" />);
    const svg = container.querySelector('[data-testid="tw"]');
    expect(svg).not.toHaveAttribute('data-wide');
    expect(svg).toHaveAttribute('viewBox', '0 0 14 8');
    expect(svg).toHaveAttribute('width', '14');
    expect(svg.querySelectorAll('path')).toHaveLength(1);
    expect(svg.querySelector('text')).toBeNull();
  });

  it('stays the plain wave when state is explicitly null — the same default as omitting it', () => {
    const { container } = render(<TideWave testId="tw" state={null} shortfall={null} />);
    const svg = container.querySelector('[data-testid="tw"]');
    expect(svg).not.toHaveAttribute('data-wide');
    expect(svg.querySelector('text')).toBeNull();
  });
});

describe('TideWave — the miss arrow', () => {
  it('draws the wide box, two paths and the up-arrow for HIGHER, with no letter even when state is also given', () => {
    const { container } = render(<TideWave testId="tw" shortfall="HIGHER" state="HIGH" />);
    const svg = container.querySelector('[data-testid="tw"]');
    expect(svg).toHaveAttribute('data-wide', 'true');
    expect(svg).toHaveAttribute('viewBox', '0 0 21 8');
    expect(svg.querySelectorAll('path')).toHaveLength(2);
    expect(svg.querySelectorAll('path')[1]).toHaveAttribute('d', expect.stringContaining('M17.5 6.8V1.2'));
    // The arrow always wins — a miss has nothing to letter (§4 #21).
    expect(svg.querySelector('text')).toBeNull();
    expect(svg.querySelector('[data-letter]')).toBeNull();
  });

  it('draws the down-arrow for LOWER, still with no letter', () => {
    const { container } = render(<TideWave testId="tw" shortfall="LOWER" state="LOW" />);
    const svg = container.querySelector('[data-testid="tw"]');
    expect(svg.querySelectorAll('path')[1]).toHaveAttribute('d', expect.stringContaining('M17.5 1.2V6.8'));
    expect(svg.querySelector('text')).toBeNull();
    expect(svg.querySelector('[data-letter]')).toBeNull();
  });
});

describe('TideWave — the match letter (tide-window-plan.md §4 #21)', () => {
  it.each([
    ['HIGH', 'H'],
    ['MID', 'M'],
    ['LOW', 'L'],
  ])('letters a %s match with "%s" in the arrow\'s wide box, drawing no arrow path', (state, letter) => {
    const { container } = render(<TideWave testId="tw" state={state} />);
    const svg = container.querySelector('[data-testid="tw"]');
    expect(svg).toHaveAttribute('data-wide', 'true');
    expect(svg).toHaveAttribute('viewBox', '0 0 21 8');
    // The wave path only — no arrow path alongside the letter.
    expect(svg.querySelectorAll('path:not([data-letter])')).toHaveLength(1);
    // The letter is a stroked path, never SVG text (axe reads text as visible label text).
    expect(svg.querySelector('text')).toBeNull();
    const glyph = svg.querySelectorAll('path[data-letter]');
    expect(glyph).toHaveLength(1);
    expect(glyph[0]).toHaveAttribute('data-letter', letter);
    expect(glyph[0]).toHaveAttribute('stroke', 'currentColor');
    expect(glyph[0]).toHaveAttribute('fill', 'none');
  });
});

describe('TideWave — always aria-hidden', () => {
  it('carries aria-hidden on every variant', () => {
    const { container: plain } = render(<TideWave testId="tw" />);
    const { container: letter } = render(<TideWave testId="tw" state="HIGH" />);
    const { container: arrow } = render(<TideWave testId="tw" shortfall="HIGHER" />);
    expect(plain.querySelector('[data-testid="tw"]')).toHaveAttribute('aria-hidden', 'true');
    expect(letter.querySelector('[data-testid="tw"]')).toHaveAttribute('aria-hidden', 'true');
    expect(arrow.querySelector('[data-testid="tw"]')).toHaveAttribute('aria-hidden', 'true');
  });

  it('a miss told its tier with no shortfall draws the up-and-down arrow, not the plain wave', () => {
    const { container } = render(<TideWave testId="tw" tier="miss" />);
    const svg = container.querySelector('svg');

    expect(svg).toHaveAttribute('data-wide', 'true');
    expect(svg.querySelectorAll('path')).toHaveLength(2);
    expect(svg.querySelectorAll('path')[1].getAttribute('d'))
      .toBe('M17.5 1.2V6.8M15.4 3.3L17.5 1.2L19.6 3.3M15.4 4.7L17.5 6.8L19.6 4.7');
  });

  it.each([['HIGHER', 'M17.5 6.8V1.2'], ['LOWER', 'M17.5 1.2V6.8M15.4 4.7']])(
    'a miss with a %s shortfall keeps its one-way arrow', (shortfall, start) => {
      const { container } = render(<TideWave testId="tw" tier="miss" shortfall={shortfall} />);

      expect(container.querySelectorAll('path')[1].getAttribute('d').startsWith(start)).toBe(true);
    },
  );

  it('a match told its tier with no state stays the plain wave', () => {
    const { container } = render(<TideWave testId="tw" tier="match" />);

    expect(container.querySelector('svg')).not.toHaveAttribute('data-wide');
  });
});
