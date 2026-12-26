import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import TideRangeBar from '../components/data/TideRangeBar.jsx';

/** Pins the drawn order and the exact band geometry and classes of the tide range bar. */

const BAND = 'absolute top-1/2 -translate-y-1/2 rounded-sm';

describe('TideRangeBar drawn parts', () => {
  it('draws the track, the wide band, the average band, the zero line and the tick, in that order', () => {
    render(<TideRangeBar minLow={-1.75} avgLow={0} avgHigh={1.75} maxHigh={3.5} p95High={0} />);
    const parts = [...screen.getByTestId('tide-range-bar').children];
    expect(parts.map((part) => part.dataset.testid)).toEqual([
      undefined,
      'tide-range-bar-full',
      'tide-range-bar-avg',
      'tide-range-bar-zero',
      'tide-range-bar-p95',
    ]);
    expect(parts.map((part) => part.getAttribute('aria-hidden'))).toEqual(Array(5).fill('true'));
    expect(parts[1].className).toBe(`${BAND} bg-tide/[.22] h-2`);
    expect(parts[1].getAttribute('style')).toBe('left: 25%; width: 75%;');
    expect(parts[2].className).toBe(`${BAND} bg-tide/[.62] h-2`);
    expect(parts[2].getAttribute('style')).toBe('left: 50%; width: 25%;');
    expect(parts[4].getAttribute('style')).toBe('left: 50%;');
  });

  it('draws no band of zero width', () => {
    render(<TideRangeBar minLow={1} maxHigh={1} avgLow={0} avgHigh={0} />);
    expect(screen.queryByTestId('tide-range-bar-full')).not.toBeInTheDocument();
    expect(screen.queryByTestId('tide-range-bar-avg')).not.toBeInTheDocument();
  });

  it('draws no band that has only one end', () => {
    render(<TideRangeBar minLow={-1} avgHigh={1} />);
    expect(screen.queryByTestId('tide-range-bar-full')).not.toBeInTheDocument();
    expect(screen.queryByTestId('tide-range-bar-avg')).not.toBeInTheDocument();
  });

  it('takes its test ids from testId', () => {
    render(<TideRangeBar minLow={-1} maxHigh={1} avgLow={-0.5} avgHigh={0.5} p95High={1} testId="t" />);
    expect([...screen.getByTestId('t').children].map((part) => part.dataset.testid)).toEqual([
      undefined, 't-full', 't-avg', 't-zero', 't-p95',
    ]);
  });
});
