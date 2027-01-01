import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import WeatherCallsChart from '../components/runs/weather/WeatherCallsChart.jsx';
import useMeasuredWidth from '../hooks/useMeasuredWidth.js';
import { noCountDay, weatherDay } from './runsWeatherFixtures.js';

// jsdom measures nothing, so the card's width is given by the test.
vi.mock('../hooks/useMeasuredWidth.js', () => ({ default: vi.fn() }));

beforeEach(() => useMeasuredWidth.mockReturnValue([() => {}, 0]));

// The charts add the year to a date from another year, and these fixtures are 2026 dates: pin the clock (Date only).
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-11-02T12:00:00Z'));
});
afterEach(() => vi.useRealTimers());

const days = (n) => Array.from({ length: n }, (_, i) => weatherDay(
  new Date(Date.UTC(2026, 9, 1 + i)).toISOString().slice(0, 10),
));
const draw = (daily) => render(<WeatherCallsChart daily={daily} dailyLimit={10000} />);
const viewBox = () => screen.getByTestId('runs-weather-svg').getAttribute('viewBox');
const axisDates = () => [...screen.getByTestId('runs-weather-svg').querySelectorAll('text')]
  .filter((node) => / (Oct|Nov)$/.test(node.textContent));
const bar = (date) => screen.getByTestId(`runs-weather-bar-${date}`);

describe('WeatherCallsChart drawing', () => {
  it('is as wide as its card once measured, and a default width until then', () => {
    const view = draw(days(3));
    expect(viewBox()).toBe('0 0 800 240');
    useMeasuredWidth.mockReturnValue([() => {}, 253]);
    view.rerender(<WeatherCallsChart daily={days(3)} dailyLimit={10000} />);
    expect(viewBox()).toBe('0 0 253 240');
  });

  it('ends the last date at the plot edge where the days are too narrow to centre it', () => {
    useMeasuredWidth.mockReturnValue([() => {}, 253]);
    draw(days(60));
    const last = axisDates().at(-1);
    expect(last).toHaveAttribute('text-anchor', 'end');
    expect(last).toHaveAttribute('x', String(253 - 8));
    expect(axisDates().length).toBeLessThan(8);
  });

  it('raises the axis for a day above the limit', () => {
    draw([weatherDay('2026-10-01', { total: 10240 })]);
    expect(screen.getByTestId('runs-weather-svg')).toHaveTextContent('12,500');
  });

  it('titles each bar with its total and notes', () => {
    draw([weatherDay('2026-10-01'), weatherDay('2026-10-02', { partial: true, total: 3120 })]);
    expect(bar('2026-10-01').querySelector('title')).toHaveTextContent('Thu 1 Oct: 8,510 calls');
    expect(bar('2026-10-02').querySelector('title')).toHaveTextContent('Fri 2 Oct: 3,120 calls, today, part day');
  });

  it('draws no segment for a counted day with no groups', () => {
    draw([weatherDay('2026-10-01', { total: 0, groups: null })]);
    expect(bar('2026-10-01').querySelectorAll('[data-group]')).toHaveLength(0);
  });

  it('marks a refused day that has no count, on the baseline', () => {
    draw([noCountDay('2026-10-01', { limitReachedAt: '2026-10-01T21:00:00Z' })]);
    // The baseline is 24px above the foot of the 240px drawing; the mark sits 8px above it.
    expect(screen.getByTestId('runs-weather-refused-2026-10-01').getAttribute('d')).toMatch(/^M[\d.]+ 208h/);
  });

  it('draws an empty frame for no days', () => {
    draw([]);
    expect(axisDates()).toHaveLength(0);
    expect(screen.getByTestId('runs-weather-limit-line')).toBeInTheDocument();
  });
});
