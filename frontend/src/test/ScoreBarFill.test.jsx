/**
 * Which colour `ScoreBar` fills with when there is no sky score to sample: the tide bar and the unscored bar. What
 * breaks if these fail: a tide match is painted as a sky score, or an unscored bar takes a colour it has not earned.
 */
import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import ScoreBar from '../components/ScoreBar.jsx';

/** The background of the popup markup's track for the given score and metric. */
function trackFill(score, metric) {
  render(<ScoreBar label="Bar" score={score} metric={metric} testId="bar" />);
  return screen.getByTestId('bar').lastElementChild.style.background;
}

describe('ScoreBar fill off the ramp', () => {
  it.each([
    ['a scored tide bar takes the tide token', 40, 'tide', 'var(--color-tide)'],
    ['a zero tide score still takes it', 0, 'tide', 'var(--color-tide)'],
    ['an unscored tide bar takes the chip colour', null, 'tide', 'var(--color-chip)'],
    ['an undefined tide score takes the chip colour', undefined, 'tide', 'var(--color-chip)'],
    ['an unscored sky bar takes the chip colour', null, 'golden', 'var(--color-chip)'],
  ])('%s', (_name, score, metric, expected) => {
    expect(trackFill(score, metric)).toBe(expected);
  });
});
